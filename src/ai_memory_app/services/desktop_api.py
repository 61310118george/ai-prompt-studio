from __future__ import annotations

import hashlib
import os
import shutil
import tempfile
import difflib
import json
import secrets
import time
import zlib
from datetime import datetime, timezone
from pathlib import Path

from ai_memory_app.data.repository import MemoryRepository
from ai_memory_app.data.prompt_library import PromptLibrary
from ai_memory_app.platform_paths import get_backup_dir

from .agent_catalog import get_file_type, load_agent_catalog
from .memory_compiler import compile_memory_module, content_hash
from .memory_health import run_memory_health_check
from .project_scanner import scan_project
from .prompt_workbench import analyze_prompt, validate_text
from .cloud_advisor import CloudAdvisor
from .csv_import import CsvImport
from .social_data import SocialData
from .developer_mode import DeveloperMode
from .document_project import project_files, mcp_project_files, write_project, skill_name
from ..data.database import connect, utc_now

LOCAL_PROMPT_SCOPE = "__local_prompt_library__"
WINDOWS_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{number}" for number in range(1, 10)),
    *(f"LPT{number}" for number in range(1, 10)),
}


def safe_export_filename(title: str) -> str:
    forbidden = '<>:"/\\|?*'
    name = "".join("-" if char in forbidden or ord(char) < 32 else char for char in str(title))
    name = name.strip(". ")[:80].rstrip(". ")
    if name.upper() in WINDOWS_RESERVED_NAMES:
        name = f"_{name}"
    return name or "my-prompt"


class DesktopApi:
    def __init__(self, repository: MemoryRepository, window=None, backup_root: Path | None = None) -> None:
        self.repository = repository
        self._window = window
        self.allowed_root: Path | None = None
        self.backup_root = backup_root or get_backup_dir()
        self.prompts = PromptLibrary(repository.db_path)
        self._cloud_advisor = CloudAdvisor()
        self._csv_import = CsvImport(repository.db_path)
        self._social = SocialData(repository.db_path)
        self._marketing_previews = {}
        self._developer = DeveloperMode(repository.db_path)

    def get_developer_status(self):
        return self._safe_call(self._developer.status)

    def unlock_developer_mode(self, password):
        return self._safe_call(lambda: self._developer.unlock(password))

    def lock_developer_mode(self):
        self._marketing_previews.clear()
        return self._safe_call(self._developer.lock)

    def _developer_call(self, callback):
        def guarded():
            generation = self._developer.require()
            result = callback()
            self._developer.require(generation)
            return result
        return self._safe_call(guarded)

    @staticmethod
    def _uses_mcp(value):
        if not isinstance(value, dict):
            return False
        state = value.get('document_state', value)
        if isinstance(state, str):
            try:
                state = json.loads(state)
            except (TypeError, ValueError):
                return False
        return isinstance(state, dict) and state.get('mode') == 'mcp'

    def _developer_enabled(self):
        return self._developer.status()['enabled']

    def get_prompt_tag_catalog(self):
        return self._safe_call(self._csv_import.catalog)

    def get_document_profiles(self):
        from .document_profiles import load_document_profiles
        return self._safe_call(load_document_profiles)

    def preview_csv_import(self, kind, project_path):
        def choose():
            scope = self._prompt_scope(project_path)
            if self._window is None:
                raise ValueError("桌面視窗尚未就緒。")
            import webview
            selected = self._window.create_file_dialog(webview.OPEN_DIALOG, allow_multiple=False, file_types=("CSV (*.csv)",))
            if not selected:
                return None
            target = Path(selected[0] if isinstance(selected, (tuple, list)) else selected)
            if target.suffix.lower() != '.csv':
                raise ValueError("請選擇 CSV 檔案。")
            with target.open('rb') as handle:
                raw = handle.read(5_000_001)
            return {**self._csv_import.preview(raw, kind, scope), 'filename': target.name}
        return self._safe_call(choose)

    def commit_csv_import(self, request):
        return self._safe_call(lambda: self._csv_import.commit(request['preview_id'], self._prompt_scope(request['project_path']), request['indices'], request.get('update') is True))

    def export_csv_example(self, kind):
        def save():
            content = self._csv_import.example(kind)
            if self._window is None:
                raise ValueError("桌面視窗尚未就緒。")
            import webview
            selected = self._window.create_file_dialog(webview.SAVE_DIALOG, save_filename=f'{kind}-example.csv', file_types=("CSV (*.csv)",))
            if not selected:
                return None
            target = Path(selected[0] if isinstance(selected, (list, tuple)) else selected).with_suffix('.csv')
            self._atomic_write(target, content)
            return {'filename': target.name}
        return self._safe_call(save)

    def get_social_settings(self):
        return self._developer_call(self._social.settings)

    def configure_social(self, service_url, connection_code):
        return self._developer_call(lambda: self._social.configure(service_url, connection_code))

    def begin_social_login(self, provider):
        return self._developer_call(lambda: self._social.begin(provider))

    def poll_social_login(self):
        return self._developer_call(self._social.poll)

    def select_social_accounts(self, keys):
        return self._developer_call(lambda: self._social.select_accounts(keys))

    def disconnect_social(self, platform):
        return self._developer_call(lambda: self._social.disconnect(platform))

    def clear_social_data(self, platform):
        return self._developer_call(lambda: self._social.clear(platform))

    def sync_social(self, platform):
        return self._developer_call(lambda: self._social.sync(platform))

    def list_social_posts(self, platform):
        return self._developer_call(lambda: self._social.posts(platform))

    def preview_marketing(self, content, snapshot_ids):
        def preview():
            if not isinstance(content, str) or not 1 <= len(content.strip()) <= 20000:
                raise ValueError("請先輸入 1–20,000 字元的提示詞。")
            evidence = self._social.evidence(snapshot_ids)
            token = secrets.token_urlsafe(24)
            self._marketing_previews.clear()
            self._marketing_previews[token] = (time.monotonic(), content, evidence)
            return {'preview_id': token, 'content': content, 'evidence': evidence}
        return self._developer_call(preview)

    def optimize_marketing(self, preview_id, consent):
        def optimize():
            preview = self._marketing_previews.pop(preview_id, None)
            if not preview or time.monotonic() - preview[0] > 900:
                raise ValueError("預覽已過期，請重新選取數據。")
            _, content, evidence = preview
            result = self._cloud_advisor.marketing(content, evidence, consent)
            with connect(self.repository.db_path) as db:
                run_id = db.execute("INSERT INTO marketing_runs(created_at,source,evidence,result) VALUES(?,?,?,?)", (utc_now(), content, json.dumps(evidence, ensure_ascii=False), json.dumps(result, ensure_ascii=False))).lastrowid
            return {**result, 'run_id': run_id, 'evidence': evidence}
        return self._developer_call(optimize)

    def apply_marketing(self, run_id, content, snapshot_ids):
        def apply():
            with connect(self.repository.db_path) as db:
                row = db.execute("SELECT * FROM marketing_runs WHERE id=?", (run_id,)).fetchone()
                if not row or row['source'] != content:
                    raise ValueError("草稿已變更，請重新分析。")
                evidence = json.loads(row['evidence'])
                if sorted(snapshot_ids) != sorted(item['snapshot_id'] for item in evidence):
                    raise ValueError("參考貼文已變更，請重新分析。")
                for item in evidence:
                    latest = db.execute("SELECT MAX(id) FROM social_snapshots WHERE platform=? AND post_id=?", (item['platform'], item['post_id'])).fetchone()[0]
                    if latest != item['snapshot_id']:
                        raise ValueError("數據已更新或清除，請重新分析。")
            return {'content': json.loads(row['result'])['optimized']}
        return self._developer_call(apply)

    def get_cloud_settings(self):
        return self._safe_call(self._cloud_advisor.status)

    def configure_cloud_analysis(self, request):
        return self._safe_call(lambda: self._cloud_advisor.configure(request))

    def analyze_with_ai(self, request):
        return self._developer_call(lambda: self._cloud_advisor.analyze(request))

    def optimize_with_ai(self, request):
        return self._developer_call(lambda: self._cloud_advisor.optimize(request))

    def optimize_prompt_section(self, request):
        return self._safe_call(lambda: self._cloud_advisor.optimize_section(request))

    def draft_document_field(self, request):
        call = lambda: self._cloud_advisor.draft_document_field(request)
        return self._developer_call(call) if request.get('document_type') == 'mcp' else self._safe_call(call)

    def clarify_document(self, request):
        call = lambda: self._cloud_advisor.clarify_document(request)
        return self._developer_call(call) if request.get('document_type') == 'mcp' else self._safe_call(call)

    def generate_document_questions(self, request):
        call = lambda: self._cloud_advisor.generate_document_questions(request)
        return self._developer_call(call) if request.get('document_types') == ['mcp'] else self._safe_call(call)

    def compose_document(self, request):
        call = lambda: self._cloud_advisor.compose_document(request)
        return self._developer_call(call) if request.get('document_type') == 'mcp' else self._safe_call(call)

    def attach_window(self, window) -> None:
        self._window = window

    def _response(self, data=None, *, error: str | None = None) -> dict:
        return {"ok": error is None, "data": data, "error": error}

    def _safe_call(self, callback):
        try:
            return self._response(callback())
        except zlib.error:
            return self._response(error="程式模組解壓縮失敗，可能是 App 執行期間檔案已被更新。請先儲存草稿，完全結束 App 後重新開啟；若仍失敗，請重新解壓完整安裝包。")
        except (OSError, ValueError, KeyError) as exc:
            return self._response(error=str(exc))

    def _authorize_root(self, value: str) -> Path:
        root = Path(value).expanduser().resolve(strict=True)
        if not root.is_dir():
            raise ValueError("選擇的根目錄不存在。")
        self.allowed_root = root
        return root

    def _project_path(self, value: str) -> Path:
        if self.allowed_root is None:
            raise ValueError("請先選擇專案根目錄。")
        project = Path(value).expanduser().resolve(strict=True)
        if not project.is_dir() or not project.is_relative_to(self.allowed_root):
            raise ValueError("專案不在已授權的根目錄內。")
        return project

    def _prompt_scope(self, value: str) -> str:
        if value == LOCAL_PROMPT_SCOPE:
            return LOCAL_PROMPT_SCOPE
        return str(self._project_path(value))

    def _target_path(self, project: Path, relative_path: str, *, must_exist: bool = False) -> Path:
        if not relative_path or Path(relative_path).is_absolute() or Path(relative_path).suffix.lower() not in {".md", ".markdown"}:
            raise ValueError("只能操作專案內的相對 Markdown 路徑。")
        target = project / relative_path
        if ".." in Path(relative_path).parts or target.is_symlink():
            raise ValueError("不允許 .. 或 symlink 作為寫入目標。")
        resolved_parent = target.parent.resolve(strict=True) if target.parent.exists() else self._resolve_future_parent(project, target.parent)
        resolved = resolved_parent / target.name
        if not resolved.is_relative_to(project.resolve()):
            raise ValueError("檔案路徑超出專案範圍。")
        if target.exists():
            actual = target.resolve(strict=True)
            if not actual.is_relative_to(project.resolve()):
                raise ValueError("不允許透過 symlink 操作專案外檔案。")
            if not actual.is_file():
                raise ValueError("目標不是檔案。")
            return actual
        if must_exist:
            raise ValueError("找不到指定的 Markdown 檔案。")
        return resolved

    @staticmethod
    def _resolve_future_parent(project: Path, parent: Path) -> Path:
        missing: list[str] = []
        current = parent
        while not current.exists():
            missing.append(current.name)
            current = current.parent
        resolved = current.resolve(strict=True)
        for name in reversed(missing):
            resolved = resolved / name
        if not resolved.is_relative_to(project.resolve()):
            raise ValueError("新檔案路徑超出專案範圍。")
        return resolved

    def choose_project_root(self) -> dict:
        def choose():
            if self._window is None:
                raise ValueError("桌面視窗尚未就緒，請重新啟動 App。")
            import webview
            selected = self._window.create_file_dialog(webview.FOLDER_DIALOG)
            if not selected:
                return None
            raw = selected[0] if isinstance(selected, (list, tuple)) else selected
            return str(self._authorize_root(str(raw)))
        return self._safe_call(choose)

    def import_prompt_file(self) -> dict:
        def choose():
            if self._window is None:
                raise ValueError("本機檔案匯入僅提供桌面 App 使用。")
            import webview
            selected = self._window.create_file_dialog(
                webview.OPEN_DIALOG,
                allow_multiple=False,
                file_types=("Markdown (*.md)",),
            )
            if not selected:
                return None
            raw = selected[0] if isinstance(selected, (list, tuple)) else selected
            target = Path(str(raw)).expanduser().resolve(strict=True)
            if not target.is_file() or target.suffix.lower() != ".md":
                raise ValueError("請選擇 Markdown（.md）檔案。")
            if target.stat().st_size > 2_000_000:
                raise ValueError("檔案超過 2 MB，請先拆分後再匯入。")
            content = validate_text(target.read_text(encoding="utf-8"))
            return {"name": target.stem, "filename": target.name, "path": str(target), "content": content}
        return self._safe_call(choose)

    def export_prompt_file(self, title: str, content: str) -> dict:
        def choose():
            if self._window is None:
                raise ValueError("本機檔案匯出僅提供桌面 App 使用。")
            compiled = validate_text(content)
            if not compiled.strip():
                raise ValueError("不允許匯出空白提示詞。")
            filename = f"{safe_export_filename(title)}.md"
            import webview
            selected = self._window.create_file_dialog(
                webview.SAVE_DIALOG,
                allow_multiple=False,
                save_filename=filename,
                file_types=("Markdown (*.md)",),
            )
            if not selected:
                return None
            raw = selected[0] if isinstance(selected, (list, tuple)) else selected
            target = Path(str(raw)).expanduser()
            if target.suffix.lower() != ".md":
                target = target.with_suffix(".md")
            target = target.resolve(strict=False)
            if target.exists() and not target.is_file():
                raise ValueError("選擇的位置不是可寫入的檔案。")
            self._atomic_write(target, compiled)
            return {"filename": target.name, "path": str(target), "bytes": len(compiled.encode("utf-8"))}
        return self._safe_call(choose)

    def preview_document_project(self, documents):
        return self._safe_call(lambda: project_files(documents))

    def export_document_file(self, document_type, content):
        def export():
            names = {'core': 'AGENTS', 'memory': 'PROMPT', 'skill': 'SKILL'}
            if document_type not in names:
                raise ValueError('請選擇文件類型。')
            if document_type == 'skill':
                skill_name(content)
            return self.export_prompt_file(names[document_type], content)
        try:
            return export()
        except (ValueError, TypeError) as error:
            return {'ok': False, 'error': str(error)}

    def export_document_project(self, title, documents):
        def choose():
            files = project_files(documents)
            if self._window is None:
                raise ValueError('請在桌面 App 選擇輸出資料夾。')
            import webview
            selected = self._window.create_file_dialog(webview.FOLDER_DIALOG)
            if not selected:
                return None
            raw = selected[0] if isinstance(selected, (tuple, list)) else selected
            parent = Path(str(raw)).expanduser().resolve(strict=True)
            if not parent.is_dir():
                raise ValueError('請選擇有效資料夾。')
            return write_project(parent, safe_export_filename(str(title)), files)
        return self._safe_call(choose)

    def preview_mcp_project(self, project):
        return self._developer_call(lambda: mcp_project_files(project))

    def export_mcp_project(self, project):
        def choose():
            files = mcp_project_files(project)
            if self._window is None:
                raise ValueError('請在桌面 App 選擇輸出資料夾。')
            import webview
            selected = self._window.create_file_dialog(webview.FOLDER_DIALOG)
            if not selected:
                return None
            raw = selected[0] if isinstance(selected, (tuple, list)) else selected
            parent = Path(str(raw)).expanduser().resolve(strict=True)
            if not parent.is_dir():
                raise ValueError('請選擇有效資料夾。')
            return write_project(parent, safe_export_filename(str(project.get('title', 'MCP Server'))), files)
        return self._developer_call(choose)

    def set_project_root(self, root: str) -> dict:
        return self._safe_call(lambda: str(self._authorize_root(root)))

    def list_projects(self, root: str) -> dict:
        def load():
            root_path = self._authorize_root(root)
            projects = [{"name": f"{root_path.name}（根目錄）", "path": str(root_path)}]
            for path in sorted((item for item in root_path.iterdir() if item.is_dir() and not item.name.startswith(".")), key=lambda item: item.name.lower()):
                if path.resolve().is_relative_to(root_path):
                    projects.append({"name": path.name, "path": str(path)})
            return projects
        return self._safe_call(load)

    def scan_project(self, project_path: str) -> dict:
        def load():
            project = self._project_path(project_path)
            self.repository.remember_project_root(str(project), project.name)
            return scan_project(project)
        return self._safe_call(load)

    def read_memory_file(self, project_path: str, relative_path: str) -> dict:
        def load():
            project = self._project_path(project_path)
            target = self._target_path(project, relative_path)
            exists = target.exists()
            if exists and target.stat().st_size > 2_000_000:
                raise ValueError("檔案超過 2 MB，請先拆分後再編輯。")
            content = target.read_bytes().decode("utf-8") if exists else ""
            return {"relative_path": relative_path, "exists": exists, "content": content, "hash": content_hash(content)}
        return self._safe_call(load)

    def get_agent_catalog(self) -> dict:
        return self._response(load_agent_catalog())

    def list_prompts(self, project_path: str, query: str = "", category: str = "", archived: bool = False) -> dict:
        def load():
            items = self.prompts.list(self._prompt_scope(project_path), query, category, archived)
            return items if self._developer_enabled() else [item for item in items if not self._uses_mcp(item)]
        return self._safe_call(load)

    def save_prompt(self, request: dict) -> dict:
        call = lambda: self.prompts.save(self._prompt_scope(request["project_path"]), request)
        return self._developer_call(call) if self._uses_mcp(request) else self._safe_call(call)

    def load_prompt_draft(self, project_path: str) -> dict:
        def load():
            draft = self.prompts.load_draft(self._prompt_scope(project_path))
            return None if draft and self._uses_mcp(draft) and not self._developer_enabled() else draft
        return self._safe_call(load)

    def save_prompt_draft(self, request: dict) -> dict:
        call = lambda: self.prompts.save_draft(self._prompt_scope(request["project_path"]), request)
        return self._developer_call(call) if self._uses_mcp(request) else self._safe_call(call)

    def list_prompt_versions(self, project_path: str, prompt_id: int) -> dict:
        def load():
            items = self.prompts.history(self._prompt_scope(project_path), prompt_id)
            if not self._developer_enabled() and any(self._uses_mcp(item) for item in items):
                raise ValueError('此功能僅限開發人員，請先解鎖開發人員模式。')
            return items
        return self._safe_call(load)

    def list_prompt_groups(self, project_path: str) -> dict:
        return self._safe_call(lambda: self.prompts.groups(self._prompt_scope(project_path)))

    def create_prompt_group(self, project_path: str, name: str) -> dict:
        return self._safe_call(lambda: self.prompts.create_group(self._prompt_scope(project_path), name))

    def move_prompt_to_group(self, project_path: str, prompt_id: int, group_name: str) -> dict:
        return self._safe_call(lambda: self.prompts.move_to_group(self._prompt_scope(project_path), prompt_id, group_name))

    def list_prompt_template_preferences(self, project_path: str) -> dict:
        return self._safe_call(lambda: self.prompts.template_preferences(self._prompt_scope(project_path)))

    def list_prompt_card_order(self, project_path: str) -> dict:
        return self._safe_call(lambda: self.prompts.card_order(self._prompt_scope(project_path)))

    def place_prompt_card(self, project_path: str, card_key: str, group_name: str, ordered_card_keys: list[str]) -> dict:
        return self._safe_call(lambda: self.prompts.place_card(self._prompt_scope(project_path), card_key, group_name, ordered_card_keys))

    def set_prompt_template_preference(self, project_path: str, template_key: str, category: str, hidden: bool = False) -> dict:
        return self._safe_call(lambda: self.prompts.set_template_preference(self._prompt_scope(project_path), template_key, category, hidden))

    def reset_prompt_template_preferences(self, project_path: str) -> dict:
        return self._safe_call(lambda: self.prompts.reset_template_preferences(self._prompt_scope(project_path)))

    def delete_prompt_group(self, project_path: str, name: str, builtin_template_keys: list[str] | None = None) -> dict:
        return self._safe_call(lambda: self.prompts.delete_group(self._prompt_scope(project_path), name, builtin_template_keys))

    def delete_prompt(self, project_path: str, prompt_id: int) -> dict:
        return self._safe_call(lambda: self.prompts.delete(self._prompt_scope(project_path), prompt_id))

    def analyze_prompt(self, request: dict) -> dict:
        return self._safe_call(lambda: analyze_prompt(request))

    def preview_prompt_file(self, request: dict) -> dict:
        def preview():
            project = self._project_path(request["project_path"])
            target = self._target_path(project, request["relative_path"])
            original = target.read_bytes().decode("utf-8") if target.exists() else ""
            content = validate_text(request.get("content", ""))
            return {"original": original, "compiled": content, "exists": target.exists(),
                    "base_hash": content_hash(original), "relative_path": request["relative_path"],
                    "diff": "\n".join(difflib.unified_diff(original.splitlines(), content.splitlines(), fromfile="目前檔案", tofile="提示詞匯出", lineterm=""))}
        return self._safe_call(preview)

    def apply_prompt_file(self, request: dict) -> dict:
        def apply():
            project = self._project_path(request["project_path"])
            target = self._target_path(project, request["relative_path"])
            preview = self.preview_prompt_file(request)
            if not preview["ok"]:
                raise ValueError(preview["error"])
            result = preview["data"]
            if result["base_hash"] != request.get("base_hash") or result["exists"] != request.get("expected_exists"):
                raise ValueError("檔案已變更，請重新產生匯出預覽。")
            if not result["compiled"].strip():
                raise ValueError("不允許匯出空白提示詞。")
            if result["exists"] and not request.get("confirm_replace", False):
                raise ValueError("此操作會替換整個 Markdown 檔案，請先確認 Diff。")
            backup = None
            if result["exists"]:
                backup = self._backup_path(project, request["relative_path"])
                backup.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(target, backup)
            self._atomic_write(target, result["compiled"])
            change_id = self.repository.record_memory_file_change(
                project_path=str(project), relative_path=request["relative_path"], agent_id="generic", file_type_id="prompt",
                module_id="prompt_export", base_hash=result["base_hash"], output_hash=content_hash(result["compiled"]),
                diff_text=result["diff"], backup_path=str(backup) if backup else None, original_existed=result["exists"])
            return {"change_id": change_id, "relative_path": request["relative_path"]}
        return self._safe_call(apply)

    def compile_memory_module(self, request: dict) -> dict:
        def compile_request():
            project = self._project_path(request["project_path"])
            relative_path = request.get("relative_path") or get_file_type(request["agent_id"], request["file_type_id"])["path"]
            target = self._target_path(project, relative_path)
            original = target.read_text(encoding="utf-8") if target.exists() else ""
            result = compile_memory_module(
                original=original,
                filename=relative_path,
                agent_id=request["agent_id"],
                file_type_id=request["file_type_id"],
                module_id=request["module_id"],
                values=request.get("values", {}),
            )
            payload = result.to_dict()
            payload["relative_path"] = relative_path
            return payload
        return self._safe_call(compile_request)

    def _backup_path(self, project: Path, relative_path: str) -> Path:
        project_key = hashlib.sha256(str(project).encode("utf-8")).hexdigest()[:16]
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
        return self.backup_root / project_key / stamp / relative_path

    @staticmethod
    def _atomic_write(target: Path, content: str) -> None:
        target.parent.mkdir(parents=True, exist_ok=True)
        descriptor, temp_name = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".tmp", dir=target.parent)
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as handle:
                handle.write(content)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp_name, target)
        except Exception:
            try:
                os.unlink(temp_name)
            except FileNotFoundError:
                pass
            raise

    def apply_memory_change(self, request: dict) -> dict:
        def apply():
            project = self._project_path(request["project_path"])
            relative_path = request.get("relative_path") or get_file_type(request["agent_id"], request["file_type_id"])["path"]
            target = self._target_path(project, relative_path)
            existed = target.exists()
            original = target.read_text(encoding="utf-8") if existed else ""
            if content_hash(original) != request["base_hash"]:
                raise ValueError("檔案已在預覽後被其他程式修改，請重新產生預覽。")
            result = compile_memory_module(
                original=original,
                filename=relative_path,
                agent_id=request["agent_id"],
                file_type_id=request["file_type_id"],
                module_id=request["module_id"],
                values=request.get("values", {}),
            )
            if result.warnings and any(message.startswith("必填") for message in result.warnings):
                raise ValueError("仍有必填欄位未填寫，不能套用。")
            backup: Path | None = None
            if existed:
                backup = self._backup_path(project, relative_path)
                backup.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(target, backup)
            self._atomic_write(target, result.compiled)
            output_hash = content_hash(result.compiled)
            change_id = self.repository.record_memory_file_change(
                project_path=str(project), relative_path=relative_path,
                agent_id=request["agent_id"], file_type_id=request["file_type_id"], module_id=request["module_id"],
                base_hash=result.base_hash, output_hash=output_hash, diff_text=result.diff,
                backup_path=str(backup) if backup else None, original_existed=existed,
            )
            return {"change_id": change_id, "relative_path": relative_path, "output_hash": output_hash, "backup_path": str(backup) if backup else None}
        return self._safe_call(apply)

    def list_change_history(self, project_path: str) -> dict:
        return self._safe_call(lambda: self.repository.list_memory_file_changes(str(self._project_path(project_path))))

    def restore_change(self, change_id: int) -> dict:
        def restore():
            change = self.repository.get_memory_file_change(int(change_id))
            if not change:
                raise ValueError("找不到指定變更紀錄。")
            project = self._project_path(change["project_path"])
            target = self._target_path(project, change["relative_path"], must_exist=True)
            current = target.read_bytes().decode("utf-8")
            if content_hash(current) != change["output_hash"]:
                raise ValueError("檔案在套用後又有其他修改，為避免覆蓋新內容，無法直接復原。")
            if change["original_existed"]:
                backup = Path(change["backup_path"]).resolve(strict=True)
                backup_root = self.backup_root.resolve(strict=True)
                if not backup.is_relative_to(backup_root) or not backup.is_file():
                    raise ValueError("備份檔案不存在或位置不安全。")
                self._atomic_write(target, backup.read_bytes().decode("utf-8"))
            else:
                target.unlink()
            self.repository.mark_memory_file_change_restored(int(change_id))
            return {"change_id": int(change_id), "relative_path": change["relative_path"], "restored": True}
        return self._safe_call(restore)

    def run_memory_health_check(self, project_path: str, agent_id: str) -> dict:
        return self._developer_call(lambda: run_memory_health_check(self._project_path(project_path), agent_id))

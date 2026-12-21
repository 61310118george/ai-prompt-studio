from __future__ import annotations

import json
import sys

from .data.database import get_default_db_path, initialize_database
from .data.repository import MemoryRepository
from .services.agent_catalog import application_root
from .services.desktop_api import DesktopApi


def check_document_resources() -> dict[str, bool]:
    """Confirm the packaged app contains the editable document resources and topic-gated UI."""
    root = application_root()
    prompts_path = root / "resources" / "ai_prompts" / "document-builder.md"
    builder_path = root / "web-ui" / "document-builder.js"
    try:
        from .services.document_profiles import load_document_profiles
        load_document_profiles.cache_clear()
        profiles = load_document_profiles()
        intake = profiles["project_intake"]
        prompts = prompts_path.read_text(encoding="utf-8")
        builder = builder_path.read_text(encoding="utf-8")
        view = (root / "web-ui" / "document-builder-view.js").read_text(encoding="utf-8")
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError):
        return {"document_profiles": False, "document_ai_prompts": False, "topic_gate_ui": False}
    return {
        "document_profiles": {item.get("id") for item in intake} == {"role", "audience", "goal", "essentials", "examples", "constraints"}
        and all(item.get("question") and "reason" not in item for item in intake),
        "document_ai_prompts": "generate_document_questions" in prompts and "clarify_document" in prompts,
        "topic_gate_ui": "const topicReady=" in builder and 'id="documentQuestionArea" hidden' in view,
    }


def check_document_ai() -> int:
    """Exercise lazy imports and both AI flows inside the packaged interpreter, offline."""
    import io
    from types import SimpleNamespace
    from .services.cloud_advisor import CloudAdvisor
    from .services.document_profiles import profile_fields

    advisor = CloudAdvisor(SimpleNamespace(load=lambda: 'packaging-test-only'))

    def reply(request, **kwargs):
        payload = json.loads(request.data)
        data = json.loads(payload['contents'][0]['parts'][0]['text'])
        if 'document_types' in data:
            documents = {}
            for kind in data['document_types']:
                ids = ['trigger', 'steps', 'inputs', 'output'] if kind == 'skill' else ['purpose', 'environment', 'workflow', 'verification']
                documents[kind] = [{'id': field, 'group': '專屬問題', 'section': '專屬問題',
                                    'label': field, 'question': f'{kind} 的 {field}？', 'required': field == ids[0]} for field in ids]
            result = {'documents': documents}
        elif 'answers' in data:
            result = {'fields': {field: '保留已確認內容。' for field in data['field_schema']}}
        else:
            result = {'understanding': ['保留原意。'], 'questions': ['理解是否正確？']}
        return io.BytesIO(json.dumps({'candidates': [{'content': {'parts': [{'text': json.dumps(result)}]}}]}).encode())

    advisor._open = reply  # No network, user credentials, database, or paid requests.
    checked = 0
    for kind in ('core', 'memory', 'skill', 'mcp'):
        fields = {item['id']: item['label'] for item in profile_fields(kind, '開發程式', '寫網頁')}
        for mode in ('write', 'revise'):
            field = next(iter(fields))
            request = {'consent': True, 'mode': mode, 'document_type': kind, 'schema_version': 2,
                       'major': '開發程式', 'minor': '寫網頁',
                       'title': '打包檢查', 'field_id': field, 'content': '保留原意。'}
            review = advisor.clarify_document(request)
            result = advisor.compose_document({**request, 'clarification': review, 'answers': ['正確']})
            expected = set(fields) if mode == 'write' else {field}
            if set(result['fields']) != expected:
                raise RuntimeError('Packaged AI flow returned incorrect fields')
            checked += 1
    plan = advisor.generate_document_questions({
        'consent': True, 'title': '打包檢查', 'major': '其他', 'minor': '',
        'document_types': ['core', 'memory', 'skill'], 'additional_context': '- 保留限制',
    })
    if set(plan['documents']) != {'core', 'memory', 'skill'}:
        raise RuntimeError('Packaged question generation returned incorrect documents')
    checked += 1
    return checked


def main() -> int:
    """Launch the shared Web UI inside a native desktop window."""
    if "--self-test" in sys.argv:
        import ssl
        context = ssl.create_default_context()
        from .services.agent_catalog import load_agent_catalog
        from .services.prompt_workbench import count_tokens
        resource_checks = check_document_resources()
        report = {
            "tls": context.check_hostname and context.verify_mode == ssl.CERT_REQUIRED,
            "web_ui": (application_root() / "web-ui" / "prompt-workspace.js").exists(),
            **resource_checks,
            "agents": len(load_agent_catalog()["agents"]),
            "document_ai_flows": check_document_ai(),
            "tokenizers": {name: count_tokens("hello world", name) for name in ("o200k_base", "cl100k_base")},
        }
        if "--test-report" in sys.argv:
            from pathlib import Path
            Path(sys.argv[sys.argv.index("--test-report") + 1]).write_text(json.dumps(report), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False))
        return 0 if report["tls"] and report["web_ui"] and all(resource_checks.values()) and all(item["exact_text"] for item in report["tokenizers"].values()) else 1
    try:
        import webview
    except ModuleNotFoundError as exc:
        raise SystemExit("pywebview is not installed. Run: pip install -r requirements.txt") from exc

    desktop_check = "--desktop-self-test" in sys.argv
    report_path = None
    if desktop_check:
        from pathlib import Path
        import os
        if not os.environ.get("AI_PROMPT_STUDIO_DATA_DIR"):
            raise RuntimeError("Desktop self-test requires an isolated data directory")
        report_path = Path(sys.argv[sys.argv.index("--desktop-self-test") + 1])

    db_path = get_default_db_path()
    initialize_database(db_path)
    repository = MemoryRepository(db_path)
    api = DesktopApi(repository)
    entrypoint = application_root() / "web-ui" / "index.html"
    if not entrypoint.exists():
        raise SystemExit(f"Web UI entrypoint is missing: {entrypoint}")

    window = webview.create_window(
        "AI Prompt Studio · 提示詞視覺化管理",
        str(entrypoint),
        js_api=api,
        width=1440,
        height=900,
        min_size=(980, 680),
        text_select=True,
    )
    api.attach_window(window)
    if desktop_check:
        def verify_window():
            import time
            result = {"passed": False}
            try:
                for _ in range(120):
                    ready = window.evaluate_js("Boolean(document.getElementById('documentType-core'))")
                    if ready:
                        result = window.evaluate_js("""
                        (() => {
                          const fail = error => ({passed:false,error});
                          if(document.querySelector('.document-info-label'))return fail('Redundant explanation label is still visible');
                          document.getElementById('creationType-project')?.click();
                          const steps=[...document.querySelectorAll('#documentSteps .document-step')];
                          if(steps.length!==3||steps[0].disabled||!steps[1].disabled||!steps[2].disabled)return fail('Project steps do not enforce left-to-right order');
                          if(!document.getElementById('documentStageArea').hidden)return fail('Project steps appeared before topic selection');
                          const questionArea=document.getElementById('documentQuestionArea');
                          if(!questionArea?.hidden)return fail('Questions appeared before topic selection');
                          document.querySelector('#documentTopics input[value="開發程式"]')?.click();
                          if(!questionArea.hidden)return fail('Questions appeared before tag selection');
                          document.querySelector('#promptTagOptions input[value="開發 app"]')?.click();
                          if(questionArea.hidden)return fail('Questions did not appear after topic and tag selection');
                          if(document.getElementById('documentStageArea').hidden)return fail('Project steps did not appear after shared inputs');
                          if(!(document.getElementById('documentAiWrite').compareDocumentPosition(document.getElementById('documentSteps'))&Node.DOCUMENT_POSITION_FOLLOWING)||!(document.getElementById('documentSteps').compareDocumentPosition(document.getElementById('documentFields'))&Node.DOCUMENT_POSITION_FOLLOWING))return fail('Project steps are not between shared inputs and dedicated questions');
                          const fields=[...document.querySelectorAll('.project-intake-field')];
                          if(fields.length!==6||document.querySelector('.project-intake-reason'))return fail('Project intake should contain six simple questions without reasons');
                          if(!document.querySelector('label[for="projectIntake-essentials"]')?.textContent.includes('重要內容')||document.getElementById('projectIntake-flow'))return fail('Project intake still uses the operation-specific question');
                          if(fields.some((field,index)=>field.querySelector('.project-intake-number')?.textContent!==String(index+1)))return fail('Project intake question numbers are incorrect');
                          const left=fields[0].getBoundingClientRect().left,width=fields[0].getBoundingClientRect().width;
                          if(fields.some((field,index)=>Math.abs(field.getBoundingClientRect().left-left)>1||Math.abs(field.getBoundingClientRect().width-width)>1||(index&&field.getBoundingClientRect().top<=fields[index-1].getBoundingClientRect().top)))return fail('Project intake is not a single vertical form');
                          const root=document.documentElement,active=document.querySelector('.page.active');
                          if(root.scrollWidth>root.clientWidth+1||active.scrollWidth>active.clientWidth+1)return fail('Prompt workspace has horizontal overflow');
                          return {passed:true,native_window:true,document_tabs:true,topic_gate:true,project_intake_layout:true};
                        })()
                        """)
                        break
                    time.sleep(0.5)
                else:
                    result["error"] = "Document UI did not become ready"
            except Exception as exc:
                result["error"] = str(exc)
            finally:
                report_path.write_text(json.dumps(result), encoding="utf-8")
                window.destroy()
        webview.start(verify_window, debug=False, private_mode=True)
        return 0 if json.loads(report_path.read_text(encoding="utf-8"))["passed"] else 1
    webview.start(debug=False, private_mode=True)
    return 0

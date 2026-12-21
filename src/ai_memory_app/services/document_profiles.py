"""Shared, local question bank for desktop forms and AI request schemas."""
import json
from functools import lru_cache
from pathlib import Path

from .agent_catalog import application_root


TEMPLATE_DIRECTORY = Path('resources/document_templates')
REMOVED_PROFILE_FIELDS = {
    'core': {'role', 'task', 'ideas'},
    'memory': {'role', 'task', 'ideas'},
    'skill': {'role', 'task', 'ideas'},
}
BASE_ONLY_PROFILE_FIELDS = {
    'skill': {'inputs', 'output'},
}


def _read_json(path):
    with path.open(encoding='utf-8') as handle:
        return json.load(handle)


@lru_cache(maxsize=1)
def load_document_profiles():
    root = application_root() / TEMPLATE_DIRECTORY
    catalog = _read_json(root / 'catalog.json')
    files = catalog.pop('profile_files', None)
    if not isinstance(files, list) or not files:
        raise ValueError('文件模板目錄缺少 profile_files。')
    profiles = {}
    for relative in files:
        if not isinstance(relative, str):
            raise ValueError('文件模板路徑格式不正確。')
        relative_path = Path(relative)
        if relative_path.is_absolute() or '..' in relative_path.parts:
            raise ValueError('文件模板路徑不可離開模板目錄。')
        part = _read_json(root / relative_path)
        if not isinstance(part, dict) or set(profiles) & set(part):
            raise ValueError('文件模板內容重複或格式不正確。')
        profiles.update(part)
    catalog['project_intake'] = _read_json(root / 'project_intake.json')
    catalog['mcp'] = _read_json(root / 'mcp.json')
    catalog['profiles'] = profiles
    return catalog


def profile_fields(kind, major='', minor=''):
    catalog = load_document_profiles()
    if kind == 'mcp':
        return catalog['mcp']
    profiles = catalog['profiles']
    if kind not in profiles['']:
        raise ValueError('文件分類不正確，請重新選擇標籤。')
    keys = ['']
    if major:
        if major not in profiles:
            raise ValueError('文件分類不正確，請重新選擇標籤。')
        keys.append(major)
    if minor:
        leaf = f'{major}/{minor}'
        if leaf not in profiles:
            raise ValueError('文件分類不正確，請重新選擇標籤。')
        keys.append(leaf)
    merged = []
    positions = {}
    for key in keys:
        for field in profiles[key].get(kind, []):
            field = dict(field)
            if field['id'] in REMOVED_PROFILE_FIELDS.get(kind, set()):
                continue
            if key and field['id'] in BASE_ONLY_PROFILE_FIELDS.get(kind, set()):
                continue
            if field['id'] in positions:
                current = merged[positions[field['id']]]
                layout = {name: current[name] for name in ('group', 'section', 'label')}
                current.update(field)
                current.update(layout)
            else:
                positions[field['id']] = len(merged)
                merged.append(field)
    return merged

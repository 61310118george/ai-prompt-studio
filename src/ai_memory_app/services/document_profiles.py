"""Shared, local question bank for desktop forms and AI request schemas."""
import json
from functools import lru_cache

from .agent_catalog import application_root


@lru_cache(maxsize=1)
def load_document_profiles():
    path = application_root() / 'resources' / 'document_profiles.json'
    with path.open(encoding='utf-8') as handle:
        return json.load(handle)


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
            if field['id'] in positions:
                merged[positions[field['id']]].update(field)
            else:
                positions[field['id']] = len(merged)
                merged.append(field)
    return merged

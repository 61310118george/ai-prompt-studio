"""Load developer-editable AI instructions for the document builder."""
import re

from .agent_catalog import application_root


PROMPT_RESOURCE = 'resources/ai_prompts/document-builder.md'


def load_document_ai_prompts():
    path = application_root() / PROMPT_RESOURCE
    text = path.read_text(encoding='utf-8')
    sections = {}
    pattern = re.compile(r'^## ([a-z_]+)\s*\n(.*?)(?=^## [a-z_]+\s*$|\Z)', re.MULTILINE | re.DOTALL)
    for name, content in pattern.findall(text):
        sections[name] = content.strip()
    required = {'draft_document_field', 'generate_document_questions', 'clarify_document', 'compose_document'}
    if set(sections) != required or any(not sections[name] for name in required):
        raise ValueError(f'{PROMPT_RESOURCE} 的提示詞段落不完整。')
    return sections


def document_ai_prompt(name):
    try:
        return load_document_ai_prompts()[name]
    except KeyError:
        raise ValueError(f'找不到 AI 文件提示詞：{name}') from None

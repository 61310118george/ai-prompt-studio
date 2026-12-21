"""Bounded contracts for document clarification and confirmed drafting."""
import json
import re
import unicodedata

LEGACY_FIELDS = {
    'core': {'purpose': '專案目標與範圍', 'rules': '固定規則與禁止事項', 'workflow': '協作與確認流程', 'verification': '完成與驗收方式'},
    'memory': {'status': '舊版專案進度', 'sources': '舊版資料來源', 'background': '背景與已確認事實', 'audience': '使用對象與需求', 'preferences': '語氣與工作偏好', 'decisions': '既有決策與待確認事項'},
    'skill': {'trigger': '用途與使用時機', 'inputs': '需要提供的資料', 'steps': '執行步驟', 'output': '輸出格式與驗收'},
    'mcp': {},
}


FIELDS = {kind: {'role': '角色／場景', 'task': '任務／動作', 'ideas': '想法'} for kind in LEGACY_FIELDS}
DOCUMENT_TYPES = frozenset(FIELDS)

def bounded_text(value, limit, required=False):
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise ValueError('AI 問答欄位格式或長度不正確。')
    return value


def context(request):
    if not isinstance(request, dict) or request.get('consent') is not True:
        raise ValueError('請先確認傳送資料。')
    result = {key: bounded_text(request.get(key, ''), size) for key, size in
              {'title': 100, 'tags': 500, 'document_type': 20, 'field_id': 40,
               'content': 20000, 'guidance': 2000, 'project_context': 12000,
               'mode': 20}.items()}
    if not result['title'].strip() or result['document_type'] not in FIELDS or result['mode'] not in {'revise', 'write'}:
        raise ValueError('請填寫標題並選擇文件類型。')
    if request.get('schema_version') in {2, 3}:
        from .document_profiles import profile_fields
        schema_version = request.get('schema_version')
        result.update(schema_version=schema_version, major=bounded_text(request.get('major', ''), 100),
                      minor=bounded_text(request.get('minor', ''), 100))
        if schema_version == 3 and request.get('ai_schema') is not None:
            spec = question_plan({'documents': {result['document_type']: request.get('ai_schema')}}, [result['document_type']])['documents'][result['document_type']]
        else:
            spec = profile_fields(result['document_type'], result['major'], result['minor'])
        result['field_spec'] = spec
    else:
        spec = []
    if result['mode'] == 'revise':
        allowed = set(FIELDS[result['document_type']]) | set(LEGACY_FIELDS[result['document_type']]) | {field['id'] for field in spec}
        if result['field_id'] not in allowed or not result['content'].strip():
            raise ValueError('請先填寫要修正的欄位內容。')
    else:
        result['field_id'] = ''
        result['content'] = ''
    return result


def question_context(request):
    """Validate the minimal context used to design a tailored questionnaire."""
    if not isinstance(request, dict) or request.get('consent') is not True:
        raise ValueError('請先確認傳送資料。')
    result = {key: bounded_text(request.get(key, ''), size) for key, size in {
        'title': 100, 'tags': 500, 'guidance': 2000, 'project_context': 12000,
        'additional_context': 6000, 'major': 100, 'minor': 100,
    }.items()}
    kinds = request.get('document_types')
    if not result['title'].strip() or not isinstance(kinds, list) or not 1 <= len(kinds) <= 3:
        raise ValueError('請先填寫標題並選擇文件類型。')
    if len(set(kinds)) != len(kinds) or any(kind not in DOCUMENT_TYPES for kind in kinds):
        raise ValueError('文件類型不正確。')
    from .document_profiles import profile_fields
    result['document_types'] = kinds
    result['base_field_specs'] = {
        kind: profile_fields(kind, result['major'], result['minor']) for kind in kinds
    }
    if 'common' in request:
        result['shared_answers'] = shared_answers(request['common'])
        # Current clients send structured answers once; old clients retain text context.
        result.pop('project_context')
    return result


def shared_answers(common):
    """Attach server-owned questions to answers, including the optional AI role."""
    from .document_profiles import load_document_profiles
    intake = load_document_profiles()['project_intake']
    allowed = {field['id'] for field in intake}
    if not isinstance(common, dict) or set(common) - allowed:
        raise ValueError('共用資訊欄位不正確。')
    answers = []
    for field in intake:
        answer = bounded_text(common.get(field['id'], ''), 2000).strip()
        if answer:
            answers.append({
                'id': field['id'], 'label': field['label'],
                'question': field['question'], 'answer': answer,
            })
    return answers


def question_key(text):
    """Normalize punctuation, case and spacing, without guessing semantic similarity."""
    return ''.join(character for character in unicodedata.normalize('NFKC', text).casefold()
                   if character.isalnum())


def answered_question_keys(answered):
    return {question_key(item[key]) for item in answered for key in ('label', 'question')}


def check_question_repetition(field, seen_questions, answered_keys, kind, strict):
    question = bounded_text(field.get('question', ''), 600, True)
    key = question_key(question)
    label_key = question_key(bounded_text(field.get('label', ''), 100, True))
    if key in answered_keys or label_key in answered_keys:
        raise ValueError('AI 重複詢問已回答的共用資訊，原有內容未變更，請重試。')
    if key in seen_questions and (strict or seen_questions[key] != kind):
        raise ValueError('AI 產生的文件含有重複問題，原有內容未變更，請重試。')
    seen_questions[key] = kind
    return question


def question_plan(value, kinds, answered=None):
    """Turn untrusted model JSON into bounded, DOM-safe field schemas."""
    if not isinstance(value, dict) or not isinstance(value.get('documents'), dict):
        raise ValueError('AI 未回傳有效的專屬問題，請重試。')
    documents = value['documents']
    if set(documents) != set(kinds):
        raise ValueError('AI 回傳的文件類型不完整，請重試。')
    cleaned = {}
    seen_questions = {}
    answered_keys = answered_question_keys(answered or ())
    for kind in kinds:
        fields = documents[kind]
        if not isinstance(fields, list) or not 4 <= len(fields) <= 10:
            raise ValueError('每份文件應包含 4 至 10 個專屬問題。')
        seen = set()
        output = []
        for field in fields:
            if not isinstance(field, dict):
                raise ValueError('AI 問題格式不正確，請重試。')
            field_id = bounded_text(field.get('id', ''), 40, True)
            if not re.fullmatch(r'[a-z][a-z0-9_]{0,39}', field_id) or field_id in seen:
                raise ValueError('AI 問題識別碼不正確，請重試。')
            seen.add(field_id)
            question = check_question_repetition(field, seen_questions, answered_keys,
                                                 kind, strict=answered is not None)
            cleaned_field = {
                'id': field_id,
                'group': bounded_text(field.get('group', ''), 80, True),
                'section': bounded_text(field.get('section', ''), 80, True),
                'label': bounded_text(field.get('label', ''), 100, True),
                'question': question,
                'required': bool(field.get('required', False)),
                'maxLength': 20000,
                'aiGenerated': True,
            }
            if 'suggestions' in field:
                cleaned_field['suggestions'] = answer_suggestions(field['suggestions'])
            output.append(cleaned_field)
        if kind == 'skill' and not {'trigger', 'steps'} <= seen:
            raise ValueError('AI 產生的 Skill 問題缺少觸發時機或操作步驟，請重試。')
        cleaned[kind] = output
    return {'documents': cleaned}


def answer_suggestions(value):
    """Suggestions are optional proposals, never automatically confirmed answers."""
    if not isinstance(value, list) or len(value) > 3:
        raise ValueError('每題最多可提供三個建議答案。')
    result = []
    seen = set()
    for item in value:
        if not isinstance(item, dict):
            raise ValueError('AI 建議答案格式不正確。')
        label = bounded_text(item.get('label', ''), 30, True).strip()
        text = bounded_text(item.get('text', ''), 1000, True).strip()
        key = question_key(text)
        if key in seen:
            raise ValueError('AI 建議答案重複，請重試。')
        seen.add(key)
        result.append({'label': label, 'text': text})
    return result


def clarification(value):
    if not isinstance(value, dict):
        raise ValueError('AI 問答格式不正確，請重試。')
    result = {}
    for key, low, high in [('understanding', 1, 5), ('questions', 1, 6)]:
        items = value.get(key)
        if not isinstance(items, list) or not low <= len(items) <= high:
            raise ValueError('AI 未回傳有效的理解重點與問題，請重試。')
        result[key] = [bounded_text(text, 600, True) for text in items]
    return result


def parse_result(text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError('AI 沒有回傳可讀取的 JSON，原文未變更，請重試。')
    source = text.strip().lstrip('\ufeff')
    candidates = [source]
    candidates.extend(match.group(1).strip() for match in re.finditer(
        r'```(?:json)?\s*(.*?)```', source, re.IGNORECASE | re.DOTALL
    ))
    for candidate in candidates:
        try:
            value = json.loads(candidate)
            if isinstance(value, str):
                value = json.loads(value)
            return value
        except (ValueError, TypeError):
            pass
    decoder = json.JSONDecoder()
    for match in re.finditer(r'[\[{]', source):
        try:
            value, _ = decoder.raw_decode(source[match.start():])
            return value
        except (ValueError, TypeError):
            continue
    raise ValueError('AI 回應不是有效 JSON（可能包含未完成內容或格式說明），原文未變更，請重試。')

"""Verify the outbound AI payload and rejection of answered/repeated questions."""
import json

import pytest

from ai_memory_app.services.document_assistance import question_context, question_plan
from ai_memory_app.services.document_profiles import load_document_profiles
from test_cloud_advisor import generated_fields, json_reply, question_request, advisor

COMMON = {'role': '遊戲設計師', 'audience': '第一次遊玩的玩家', 'goal': '完成遊戲原型',
          'essentials': '角色與關卡', 'examples': '範例關卡資料', 'constraints': '必須支援手機'}


@pytest.mark.parametrize('kinds', [['core'], ['memory'], ['skill'], ['core', 'memory', 'skill']])
def test_transport_receives_every_shared_answer_and_role(advisor, kinds):
    def receive(request, **kwargs):
        payload = json.loads(request.data)
        data = json.loads(payload['contents'][0]['parts'][0]['text'])
        assert {item['id']: item['answer'] for item in data['shared_answers']} == COMMON
        intake = load_document_profiles()['project_intake']
        assert all(item['label'] == next(f['label'] for f in intake if f['id'] == item['id'])
                   for item in data['shared_answers'])
        assert data['additional_context'] == '- 不可捏造資訊'
        assert 'project_context' not in data  # Do not pay for a duplicate textual copy.
        instruction = payload['systemInstruction']['parts'][0]['text']
        assert '即使換句話說也不可以' in instruction
        assert 'role 是希望 AI 採用的專長' in instruction
        return json_reply({'documents': {kind: generated_fields(kind) for kind in kinds}})
    advisor._open = receive
    result = advisor.generate_document_questions(question_request(common=COMMON, document_types=kinds))
    assert set(result['documents']) == set(kinds)


@pytest.mark.parametrize('field_id', list(COMMON))
@pytest.mark.parametrize('attribute', ['label', 'question'])
def test_answered_shared_questions_are_rejected_even_with_different_punctuation(advisor, field_id, attribute):
    intake = load_document_profiles()['project_intake']
    field = next(field for field in intake if field['id'] == field_id)
    fields = generated_fields('core')
    fields[0][attribute] = field[attribute].replace('？', '?') + '  '
    advisor._open = lambda *args, **kwargs: json_reply({'documents': {'core': fields}})
    with pytest.raises(ValueError, match='已回答的共用資訊'):
        advisor.generate_document_questions(question_request(common=COMMON, document_types=['core']))


def test_unanswered_shared_fields_are_not_marked_answered():
    data = question_context(question_request(common={'role': '', 'goal': '完成原型'}))
    assert [item['id'] for item in data['shared_answers']] == ['goal']


def test_specific_followup_is_allowed_and_same_document_duplicates_are_rejected():
    data = question_context(question_request(common=COMMON))
    fields = generated_fields('core')
    fields[0]['question'] = '手機上需要用哪個瀏覽器驗收？'
    assert question_plan({'documents': {'core': fields}}, ['core'], data['shared_answers'])
    fields[1]['question'] = fields[0]['question'].replace('？', '?')
    with pytest.raises(ValueError, match='重複問題'):
        question_plan({'documents': {'core': fields}}, ['core'], data['shared_answers'])
    # Previously saved schemas remain readable; stronger same-document filtering is for new AI results.
    assert question_plan({'documents': {'core': fields}}, ['core'])


@pytest.mark.parametrize('common', [[], {'unexpected': 'answer'}, {'role': 42}, {'role': 'x' * 2001}])
def test_invalid_common_answers_never_reach_transport(advisor, common):
    advisor._open = lambda *a, **kw: pytest.fail('Must not send invalid input')
    with pytest.raises(ValueError):
        advisor.generate_document_questions(question_request(common=common))

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from ai_memory_app.services.document_assistance import question_plan
from ai_memory_app.services.document_project import validate_document_state
from test_cloud_advisor import generated_fields


def test_suggestions_survive_validation_and_draft_roundtrip():
    fields = generated_fields('core')
    fields[0]['suggestions'] = [{'label': '先確認', 'text': '修改前先確認需求。'}]
    clean = question_plan({'documents': {'core': fields}}, ['core'])['documents']['core']
    assert clean[0]['suggestions'] == fields[0]['suggestions']
    state = {'mode': 'core', 'documents': {'core': {'fields': {}, 'aiSchema': clean}}}
    assert validate_document_state(json.dumps(state)) == state
    assert 'suggestions' not in clean[1]  # Existing saved schemas remain compatible.


@pytest.mark.parametrize('suggestions', [None, {}, ['text'], [{}],
    [{'label':'x','text':'y'}]*4,
    [{'label':'','text':'y'}], [{'label':'x'*31,'text':'y'}],
    [{'label':'x','text':'y'*1001}], [{'label':'x','text':'  '}],
    [{'label':'a','text':'same'},{'label':'b','text':'same!'}]])
def test_malformed_suggestions_rejected(suggestions):
    fields = generated_fields('core')
    fields[0]['suggestions'] = suggestions
    with pytest.raises(ValueError):
        question_plan({'documents': {'core': fields}}, ['core'])


def test_local_selection_protects_manual_text_and_undoes_exactly():
    node = shutil.which('node')
    if not node:
        pytest.skip('Node required')
    script = r'''
import assert from 'node:assert/strict';
import {createAnswerHistory, canReplaceDirectly, applyAnswer, undoAnswer} from './web-ui/answer-suggestions.js';
const state=createAnswerHistory();
assert.ok(canReplaceDirectly(state,''));
let value=applyAnswer(state,'','第一個答案','replace',100);
assert.ok(canReplaceDirectly(state,value));
value=applyAnswer(state,value,'第二個答案','replace',100);
assert.equal(undoAnswer(state),'第一個答案');
assert.equal(undoAnswer(state),'');
assert.equal(undoAnswer(state),null);
assert.ok(!canReplaceDirectly(state,'我自己寫的'));
value=applyAnswer(state,'我自己寫的','建議','append',100);
assert.equal(value,'我自己寫的\n建議');
assert.ok(!canReplaceDirectly(state,value));
assert.equal(undoAnswer(state),'我自己寫的');
assert.throws(()=>applyAnswer(state,'原文','太長的建議','append',4));
assert.equal(state.history.length,0);
'''
    subprocess.run([node,'--input-type=module','--eval',script], cwd=Path(__file__).resolve().parents[1],
                   check=True, capture_output=True, text=True)

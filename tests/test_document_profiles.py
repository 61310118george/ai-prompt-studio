import json
from pathlib import Path
import shutil
import subprocess

import pytest

from ai_memory_app.services.document_profiles import TEMPLATE_DIRECTORY, load_document_profiles, profile_fields
from ai_memory_app.services.document_ai_prompts import PROMPT_RESOURCE, load_document_ai_prompts
from ai_memory_app.services.document_assistance import context
from ai_memory_app.services.document_project import validate_document_state


def test_catalog_covers_all_topics_and_document_specific_sections():
    catalog = load_document_profiles()
    assert {field['id'] for field in catalog['project_intake']} == {'role', 'audience', 'goal', 'essentials', 'examples', 'constraints'}
    assert all(field['question'] and field['placeholder'] for field in catalog['project_intake'])
    assert all('reason' not in field and '為什麼' not in field['question'] for field in catalog['project_intake'])
    assert all(len(field['label']) <= 20 and len(field['question']) <= 40 for field in catalog['project_intake'])
    assert {field['id'] for field in catalog['mcp']} == {
        'purpose', 'host', 'tools', 'resources', 'prompts', 'connection',
        'dependencies', 'security', 'verification'}
    assert profile_fields('mcp') == catalog['mcp']
    assert len(catalog['profiles']) == 13
    for key, variants in catalog['profiles'].items():
        assert set(variants) == {'core', 'memory', 'skill'}
        section_sets = []
        for kind, fields in variants.items():
            assert len({f['id'] for f in fields}) == len(fields)
            assert all(f['group'] == f['section'] for f in fields)
            assert not ({'角色／場景', '任務／動作', '想法'} & {f['group'] for f in fields})
            assert all(f['question'] and f['example'] and f['section'] for f in fields)
            section_sets.append(tuple(dict.fromkeys(f['section'] for f in fields)))
        assert len(set(section_sets)) == 3
    leaves = {key: value for key, value in catalog['profiles'].items() if '/' in key}
    assert len(leaves) == 8
    for kind in ('core', 'memory', 'skill'):
        questions = [tuple(f['question'] for f in value[kind]) for value in leaves.values()]
        assert len(set(questions)) == 8
    assert 'CTA' in str(leaves['推廣行銷/撰寫文案'])
    assert '競品' in str(leaves['推廣行銷/分析市場'])
    assert {'commands'} <= {field['id'] for field in profile_fields('core', '開發程式', '寫網頁')}
    assert {'use_cases', 'compatibility'} <= {field['id'] for field in profile_fields('skill', '開發程式', '寫網頁')}


def test_document_templates_are_split_into_a_developer_readable_directory():
    root = Path(__file__).resolve().parents[1]
    template_root = root / TEMPLATE_DIRECTORY
    manifest = json.loads((template_root / 'catalog.json').read_text(encoding='utf-8'))
    assert not (root / 'resources/document_profiles.json').exists()
    assert manifest['profile_files'] == [
        'profiles/base.json', 'profiles/development.json', 'profiles/planning.json',
        'profiles/marketing.json', 'profiles/other.json']
    assert all((template_root / name).is_file() for name in manifest['profile_files'])


def test_document_ai_instructions_are_in_one_developer_editable_markdown_file():
    prompts = load_document_ai_prompts()
    assert set(prompts) == {'draft_document_field', 'generate_document_questions',
                            'clarify_document', 'compose_document'}
    assert 'additional_context' in prompts['generate_document_questions']
    assert 'trigger' in prompts['generate_document_questions']
    assert 'project_context' in prompts['clarify_document']
    assert '角色、任務、想法' in prompts['clarify_document']
    assert PROMPT_RESOURCE.endswith('.md')


def test_profiles_are_server_owned_and_category_is_validated():
    request = dict(consent=True, mode='write', title='網頁', document_type='skill',
                   schema_version=2, major='開發程式', minor='寫網頁', field_spec=[{'id':'injected'}])
    result = context(request)
    assert result['field_spec'] == profile_fields('skill', '開發程式', '寫網頁')
    assert result['project_context'] == ''
    with pytest.raises(ValueError):
        context({**request, 'minor':'撰寫文案'})


def test_topic_drafts_roundtrip_and_reject_invalid_nested_fields():
    docs = {'core': {'fields': {'role':'網站工程師'}, 'content':'# 原稿'}}
    value = {'mode':'core', 'documents':{}, 'topicDrafts': {'開發程式/寫網頁':docs}}
    assert validate_document_state(json.dumps(value))['topicDrafts']['開發程式/寫網頁'] == docs
    with pytest.raises(ValueError):
        validate_document_state({'mode':'core','topicDrafts':{'bad':{'core':{'fields':{'role':42}}}}})


def test_ai_schema_and_completion_state_roundtrip_and_validation():
    schema = [
        {'id': 'purpose', 'group': '定位', 'section': '定位', 'label': '用途',
         'question': '這份文件要協助什麼？', 'required': True},
        {'id': 'rules', 'group': '規則', 'section': '規則', 'label': '規則',
         'question': '有哪些規則？', 'required': True},
        {'id': 'workflow', 'group': '流程', 'section': '流程', 'label': '流程',
         'question': '如何協作？', 'required': False},
        {'id': 'verification', 'group': '驗收', 'section': '驗收', 'label': '驗收',
         'question': '如何驗收？', 'required': True},
    ]
    state = {'schemaVersion': 5, 'mode': 'core', 'additionalContext': '- 不可捏造',
             'documents': {'core': {'fields': {'purpose': '協助開發'}, 'content': '# 文件',
                                    'completed': True, 'aiSchema': schema}}}
    assert validate_document_state(json.dumps(state)) == state
    with pytest.raises(ValueError):
        validate_document_state({**state, 'additionalContext': 'a' * 6001})
    with pytest.raises(ValueError):
        validate_document_state({'mode': 'core', 'documents': {'core': {
            'fields': {}, 'completed': 'yes', 'aiSchema': schema}}})
    with pytest.raises(ValueError):
        validate_document_state({'mode': 'core', 'documents': {'core': {
            'fields': {}, 'completed': False, 'aiSchema': schema[:3]}}})


def test_compiler_maps_answers_without_copying_examples(tmp_path):
    node = shutil.which('node')
    if not node:
        pytest.skip('Node is required for the shared frontend compiler test')
    root = Path(__file__).resolve().parents[1]
    catalog_path = tmp_path / 'document-profiles.json'
    catalog_path.write_text(json.dumps(load_document_profiles(), ensure_ascii=False), encoding='utf-8')
    script = r'''
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {configureDocumentProfiles,documentProfile,compileDocument} from './web-ui/document-catalog.js';
const data=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));
configureDocumentProfiles(data);
for(const [key,types] of Object.entries(data.profiles)){
 for(const kind of Object.keys(types)){
  const [major,minor]=key.split('/');
  const schema=documentProfile(kind,major||'',minor?[minor]:[]);
  const answers=Object.fromEntries(schema.map(f=>[f.id,`ANSWER_${kind}_${f.id}`]));
  const tags=key.includes('/')?`${key.split('/')[0]},${key}`:key;
  const md=compileDocument(kind,'測試',answers,tags,'test-workflow');
  assert.ok(md.includes('# 測試'));
  for(const f of schema){
   assert.ok(md.includes(`## ${f.section}`));
   assert.ok(md.includes(`### ${f.label}\n\n${answers[f.id]}`));
   assert.ok(!md.includes(f.example));
  }
  if(kind==='skill')assert.ok(md.includes('description: "ANSWER_skill_trigger"'));
 }
}
const partial=compileDocument('core','未完成',{role:'工程師'},'');
assert.ok(partial.includes('[待確認]'));
const mcp=compileDocument('mcp','社群資料 MCP',{purpose:'讀取成效',tools:'查詢貼文',connection:'本機 stdio',security:'禁止個資',verification:'Inspector 測試'},'推廣行銷,推廣行銷/分析市場');
assert.ok(mcp.includes('MCP Server 的實作藍圖'));
assert.ok(mcp.includes('## Tools（AI 可執行的動作）'));
assert.ok(mcp.includes('### 可執行的動作\n\n查詢貼文'));
assert.throws(()=>compileDocument('skill','未完成',{task:'執行'},''));
const old=compileDocument('core','舊稿',{purpose:'舊版不可遺失內容',role:'工程師'},'');
assert.ok(old.includes('舊版不可遺失內容'));
const custom=[
 {id:'scope',group:'專案邊界',section:'專案邊界',label:'範圍',question:'協助範圍？'},
 {id:'rules',group:'規則',section:'固定規則',label:'規則',question:'規則？'},
 {id:'workflow',group:'流程',section:'協作流程',label:'流程',question:'流程？'},
 {id:'verification',group:'驗收',section:'驗收',label:'驗收',question:'驗收？'},
];
const generated=compileDocument('core','AI 題目',{scope:'只改前端',rules:'不可破版',workflow:'先測試',verification:'smoke pass'},'其他','project-workflow',custom);
assert.ok(generated.includes('## 專案邊界'));
assert.ok(generated.includes('### 範圍\n\n只改前端'));
const common={role:'遊戲設計師',audience:'初次遊玩的玩家',goal:'完成遊戲原型',essentials:'第一關',examples:'範例資料',constraints:'支援手機'};
for(const kind of ['core','memory','skill']){
 const fields=kind==='skill'?{trigger:'要求設計關卡時',steps:'檢查素材後設計關卡'}:{[kind==='core'?'rules':'task_request']:'本文件的專屬內容'};
 const single=compileDocument(kind,'單份文件',fields,'','test-workflow',null,{common,additionalContext:'使用者補充'});
 for(const value of Object.values(common))assert.ok(single.includes(value));
 assert.ok(single.includes('使用者補充'));
 assert.ok(!single.includes('](AGENTS.md)'));
 const project=compileDocument(kind,'完整專案',fields,'','test-workflow',null,{common,project:true});
 if(kind==='core')for(const value of Object.values(common))assert.ok(project.includes(value));
 else {assert.ok(!project.includes(common.role));assert.ok(project.includes(kind==='skill'?'../../../AGENTS.md':'(AGENTS.md)'));}
}
const legacyPrompt=compileDocument('memory','舊背景',{background:'原有背景保留',status:'原有進度保留',sources:'原有來源保留'},'');
for(const value of ['原有背景保留','原有進度保留','原有來源保留'])assert.ok(legacyPrompt.includes(value));
assert.deepEqual(documentProfile('memory').map(f=>f.id),['task_request','input_data','output_format','acceptance','missing_info']);
'''
    subprocess.run([node, '--input-type=module', '--eval', script, str(catalog_path)], cwd=root, check=True, capture_output=True, text=True)

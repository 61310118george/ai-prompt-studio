import { documentBuilderMarkup } from './document-builder-view.js';
import { sharedContextText } from './document-ai-request.js';
import { CREATION_TYPES, DOCUMENT_TYPES, fieldsFor, profileNote, profileKey, projectIntake, TOPICS, topicContext, compileDocument } from './document-catalog.js';
import { mountDocumentAi } from './document-ai.js';
import { createAnswerHistory, mountAnswerSuggestions } from './answer-suggestions.js';
import { isDeveloper } from './developer-mode.js';

export function mountDocumentBuilder({root, bridge, esc, getTitle, getContent, setContent, onTags, onChange}) {
  const answerHistories = new WeakMap();
  const host=root.querySelector('#documentBuilder');
  host.innerHTML = documentBuilderMarkup();
  const $=id=>host.querySelector(`#${id}`), stages=['core','memory','skill'], singleTypes=new Set(stages);
  $('projectIntake').before(root.querySelector('#promptTitleField'));
  const empty=()=>({schemaVersion:7,creation:'',mode:'',active:'core',major:'',minors:[],common:{},additionalContext:'',documents:{},topicDrafts:{},skillName:'project-workflow'});
  let data=empty(), revision=0, catalog=[], aiBusy=false, aiQuestionBusy=false;
  const creation=()=>data.mode==='project'?'project':data.mode==='mcp'?'mcp':singleTypes.has(data.mode)||data.creation==='document'?'document':'';
  const active=()=>data.mode==='project'?data.active:data.mode;
  const doc=(key=active())=>data.documents[key]||(data.documents[key]={fields:{},content:'',completed:false});
  const stash=()=>{if(active())doc().content=getContent();};
  const signatureFor=(key)=>JSON.stringify([getTitle(),doc(key).fields,doc(key).aiSchema||null,tags(),key==='skill'?data.skillName:'',data.mode,data.common,data.additionalContext]);
  const signature=()=>signatureFor(active());
  const assertSynced=(key)=>{
    const item=data.documents[key];
    if(item&&(item.builtFields||Object.values(item.fields).some(value=>value.trim()))&&item.builtFields!==signatureFor(key))
      throw Error(`「${DOCUMENT_TYPES[key]}」表單已變更，請先更新預覽，再輸出。`);
  };
  const tags=()=>data.major?[data.major,...data.minors.map(minor=>`${data.major}/${minor}`)].join(','):'';
  const topicReady=()=>Boolean(data.major&&(!(TOPICS[data.major]||[]).length||data.minors.length));
  const requestedTypes=()=>data.mode==='project'?stages:[active()].filter(Boolean);
  const generatedReady=()=>requestedTypes().every(key=>Array.isArray(data.documents[key]?.aiSchema)&&data.documents[key].aiSchema.length);
  const questionsReady=()=>data.major!=='其他'||generatedReady();
  const projectContext=()=>sharedContextText(projectIntake(), data.common);
  const gate=()=>{
    const hasTitle=Boolean(getTitle().trim());
    host.querySelectorAll('[name="creationType"]').forEach(input=>{input.checked=input.value===creation();});
    host.querySelectorAll('[name="documentType"]').forEach(input=>{input.checked=input.value===data.mode;});
    $('documentTypeTabs').hidden=creation()!=='document';
    $('documentFormArea').hidden=!data.mode;
    $('documentPurpose').hidden=!creation();
    $('documentPurpose').textContent=profileNote(data.mode||creation());
    const readyForQuestions=topicReady();
    $('documentQuestionArea').hidden=!readyForQuestions;
    $('documentSubtopicGroup').hidden=!data.major||!(TOPICS[data.major]||[]).length;
    $('documentTopicHint').classList.toggle('is-ready',readyForQuestions);
    $('documentTopicHint').textContent=!data.major?'請先選擇一個主題。':!readyForQuestions?'請再選擇一個具體標籤，完成後才會顯示問題。':data.major==='其他'&&!questionsReady()?'請先填寫共用資訊，再點擊「AI 輔助撰寫」產生專屬問題。':`已套用「${data.minors[0]||data.major}」題目，可以開始填寫。`;
    $('documentAiWrite').textContent=data.major==='其他'?'AI 輔助撰寫（必要）':'AI 輔助撰寫（選填）';
    const showCommon=data.mode==='project'||singleTypes.has(data.mode)||data.major==='其他';
    $('projectIntake').hidden=!showCommon;
    $('projectIntakeTitle').textContent=data.mode==='project'?'三份文件共同資訊':'文件基本資訊';
    $('projectIntakeDescription').textContent=data.mode==='project'
      ?'填一次即可。共用設定會寫入核心文件，提示詞與 Skill 會引用它。'
      :'所有主題都可填寫；答案會直接寫入這份文件，方便獨立使用。角色可留白。';
    const showGenerated=hasTitle&&readyForQuestions&&questionsReady();
    $('documentQuestionLoading').hidden=!aiQuestionBusy;
    $('documentGeneratedArea').hidden=!showGenerated||aiQuestionBusy;
    $('documentFields').hidden=!showGenerated||aiQuestionBusy;
    $('documentStageArea').hidden=data.mode!=='project'||!readyForQuestions;
    $('documentSteps').querySelectorAll('[data-stage]').forEach(button=>{
      const index=stages.indexOf(button.dataset.stage);
      button.disabled=aiQuestionBusy||!questionsReady()||stages.slice(0,index).some(key=>!data.documents[key]?.completed);
      button.title=button.disabled?'請先完成前一份文件':'';
    });
    $('documentStepActions').hidden=!showGenerated||aiQuestionBusy||data.mode!=='project';
    root.querySelector('#documentEditor').hidden=!showGenerated||aiQuestionBusy||!data.mode;
    $('documentAiWrite').disabled=aiBusy||!hasTitle||!data.mode||!readyForQuestions;
    host.querySelectorAll('[data-field-ai]').forEach(button=>{button.disabled=aiBusy||!doc().fields[button.dataset.fieldAi]?.trim();});
  };
  const notify=()=>{revision++;gate();onChange();};
  const renderProjectIntake=()=>{
    data.common ||= {};
    $('projectIntakeFields').innerHTML=projectIntake().map((field,index)=>`<div class="project-intake-field"><div class="project-intake-copy"><span class="project-intake-number" aria-hidden="true">${index+1}</span><div><label for="projectIntake-${field.id}">${esc(field.label)}${field.required?'（必填）':''}</label><p class="document-question" id="projectQuestion-${field.id}">${esc(field.question)}</p></div></div><textarea id="projectIntake-${field.id}" data-project-field="${field.id}" rows="${field.rows||3}" maxlength="${field.maxLength||1200}" aria-describedby="projectQuestion-${field.id}" placeholder="${esc(field.placeholder||'請簡單填寫；還不確定可以留白。')}"></textarea></div>`).join('');
    $('projectIntakeFields').querySelectorAll('[data-project-field]').forEach(input=>{
      input.value=data.common[input.dataset.projectField]||'';
      input.oninput=()=>{data.common[input.dataset.projectField]=input.value;Object.values(data.documents).forEach(item=>{item.completed=false;});notify();};
    });
  };
  $('documentAdditionalContext').oninput=()=>{data.additionalContext=$('documentAdditionalContext').value;Object.values(data.documents).forEach(item=>{item.completed=false;});notify();};
  const renderTags=()=>{
    $('documentTopics').innerHTML=Object.keys(TOPICS).map(name=>`<label class="prompt-tag-chip"><input type="radio" name="documentTopic" value="${esc(name)}"><span>${esc(name)}</span></label>`).join('');
    $('documentTopics').querySelectorAll('input').forEach(input=>{
      input.checked=data.major===input.value;
      input.onclick=()=>{if(data.major===input.value)return;switchTopic(input.value,[]);};
    });
    $('promptTagOptions').innerHTML=(TOPICS[data.major]||[]).map(name=>`<label class="prompt-tag-chip"><input type="radio" name="documentSubtopic" value="${esc(name)}"><span>${esc(name)}</span></label>`).join('');
    $('promptTagOptions').querySelectorAll('input').forEach(input=>{
      input.checked=data.minors.includes(input.value);
      input.onchange=()=>switchTopic(data.major,[input.value]);
    });
  };
  function switchTopic(major,minors){
    stash();data.topicDrafts ||= {};
    data.topicDrafts[profileKey(data.major,data.minors)]=structuredClone(data.documents);
    data.major=major;data.minors=minors;
    data.documents=structuredClone(data.topicDrafts[profileKey(major,minors)]||{});
    if(data.mode==='project')data.active='core';
    setContent(active()?doc().content:'');onTags(tags());renderTags();renderFields();renderSteps();notify();
  }
  const ai=mountDocumentAi({bridge,status:$('documentAiMessage'),busyChanged:value=>{aiBusy=value;gate();},questionBusyChanged:value=>{aiQuestionBusy=value;gate();},
    snapshot:()=>({schema_version:doc().aiSchema?3:2,ai_schema:structuredClone(doc().aiSchema||null),major:data.major,minor:data.minors[0]||'',title:getTitle(),tags:tags(),document_type:active(),guidance:topicContext(data.major,data.minors),project_context:projectContext(),common:structuredClone(data.common),
      document_types:requestedTypes(),additional_context:data.additionalContext||'',fields:structuredClone(active()?doc().fields:{}),source:getContent(),revision,mode:data.mode}),
    onApply:fields=>{Object.assign(doc().fields,fields);doc().completed=false;renderFields();renderSteps();notify();},
    onQuestions:documents=>{
      for(const [key,schema] of Object.entries(documents)){
        const item=doc(key),previous=item.fields||{};
        item.aiSchema=structuredClone(schema);
        item.fields=Object.fromEntries(schema.map(field=>[field.id,previous[field.id]||'']));
        item.content='';item.completed=false;delete item.builtFields;
      }
      setContent(doc().content);renderFields();renderSteps();notify();
    },
  });
  $('documentAiWrite').onclick=()=>ai.generateQuestions();
  function renderFields(){
    if(!active()){$('documentFields').replaceChildren();return;}
    const fields=doc().fields;
    const schema=doc().aiSchema||fieldsFor(active(),fields,data.major,data.minors);
    const groups=[...new Set(schema.map(field=>field.group))];
    $('documentFields').innerHTML=(active()==='skill'?'<label>技能識別名稱<input id="documentSkillName" maxlength="64" spellcheck="false"></label>':'')+
      groups.map(group=>`<section class="document-question-group"><h4>${esc(group)}</h4>${schema.filter(field=>field.group===group).map(field=>`<div class="document-field"><div class="section-ai-heading"><label for="documentField-${field.id}">${esc(field.label)}${field.required?'（必填）':''}</label><button type="button" class="button secondary compact-button document-revise-button" data-field-ai="${field.id}">AI 修正</button></div><p class="document-question" id="question-${field.id}">${esc(field.question)}</p><textarea id="documentField-${field.id}" data-document-field="${field.id}" rows="2" maxlength="${field.maxLength||20000}" aria-describedby="question-${field.id}" placeholder="請填寫你的實際需求；未確認可填待確認。"></textarea></div>`).join('')}</section>`).join('');
    $('documentFields').querySelectorAll('[data-document-field]').forEach(input=>{
      input.value=fields[input.dataset.documentField]||'';
      input.oninput=()=>{fields[input.dataset.documentField]=input.value;doc().completed=false;renderSteps();notify();};
      if (!answerHistories.has(fields)) answerHistories.set(fields, new Map());
      const histories = answerHistories.get(fields);
      const fieldId = input.dataset.documentField;
      if (!histories.has(fieldId)) histories.set(fieldId, createAnswerHistory());
      mountAnswerSuggestions(input, schema.find(field=>field.id===fieldId)?.suggestions, histories.get(fieldId));
    });
    $('documentFields').querySelectorAll('[data-field-ai]').forEach(button=>button.onclick=()=>ai.start('revise',button.dataset.fieldAi));
    if($('documentSkillName')){$('documentSkillName').value=data.skillName;$('documentSkillName').oninput=()=>{data.skillName=$('documentSkillName').value;doc().completed=false;renderSteps();notify();};}
  }
  function renderSteps(){
    const project=data.mode==='project';$('documentStageArea').hidden=!project||!topicReady();
    $('documentSteps').innerHTML=project?stages.map((key,index)=>`<button type="button" class="document-step" data-stage="${key}" ${key===active()?'aria-current="step"':''}>${index+1}. ${DOCUMENT_TYPES[key]}${data.documents[key]?.completed?' ✓':''}</button>`).join(''):'';
    $('documentSteps').querySelectorAll('[data-stage]').forEach(button=>{
      const index=stages.indexOf(button.dataset.stage);
      button.disabled=stages.slice(0,index).some(key=>!data.documents[key]?.completed);
      if(button.disabled)button.title='請先完成前一份文件';
      button.onclick=()=>switchStage(button.dataset.stage);
    });
    $('documentPrevious').disabled=active()==='core';
    $('documentNext').textContent=active()==='skill'?'完成技能文件':'完成並繼續';
  }
  function switchStage(next){
    if(next===active())return;
    stash();data.active=next;doc().completed=false;setContent(doc().content);renderFields();renderSteps();notify();
  }
  function build(){
    if(data.mode==='mcp'&&!isDeveloper())throw Error('此功能僅限開發人員，請先解鎖開發人員模式。');
    if(!data.mode||!topicReady()||!questionsReady()||!getTitle().trim())throw Error('請先選擇建立類型、主題與標籤；「其他」需先使用 AI 產生專屬問題。');
    const next=compileDocument(active(),getTitle(),doc().fields,tags(),data.skillName,doc().aiSchema,{common:data.common,additionalContext:data.additionalContext,project:data.mode==='project'});
    if(getContent().trim()&&getContent()!==next&&!window.confirm('用表單內容更新目前文件的 Markdown 預覽？其他文件不會變更。'))return false;
    // User-imported CSV templates are opt-in additions for the selected, qualified topic.
    const additions=active()==='memory'?catalog.filter(item=>data.minors.some(minor=>item.tag===`${data.major}/${minor}`)):[];
    const extra=additions.map(item=>[item.role,item.task,item.requirements,item.output,item.acceptance].filter(Boolean).join('\n')).join('\n\n');
    setContent(next+(extra?`\n## 自訂模板補充\n\n${extra}\n`:''));stash();doc().builtFields=signature();renderSteps();notify();return true;
  }
  function renderTypeTabs(){
    const primary=[...Object.entries(CREATION_TYPES),...(isDeveloper()?[['mcp','MCP（開發者）']]:[])];
    $('documentCreationTabs').innerHTML=primary.map(([key,label])=>`<label><input type="radio" name="creationType" value="${key}" id="creationType-${key}"><span>${label}</span></label>`).join('');
    host.querySelectorAll('[name="creationType"]').forEach(input=>input.onchange=()=>{
      stash();data.creation=input.value;
      if(input.value==='project'){data.mode='project';data.active='core';}
      else if(input.value==='mcp')data.mode='mcp';
      else if(!singleTypes.has(data.mode))data.mode='';
      setContent(active()?doc().content:'');renderFields();renderSteps();renderProjectIntake();gate();notify();
    });
    $('documentTypeTabs').innerHTML=stages.map(key=>`<label><input type="radio" name="documentType" value="${key}" id="documentType-${key}"><span>${DOCUMENT_TYPES[key]}</span></label>`).join('');
    host.querySelectorAll('[name="documentType"]').forEach(input=>{
      input.checked=input.value===data.mode;
      input.onchange=()=>{
        stash();data.creation='document';data.mode=input.value;
        setContent(doc().content);renderFields();renderSteps();gate();notify();
      };
    });
  }
  document.addEventListener('developer-mode-changed',event=>{
    if(!event.detail?.enabled&&data.mode==='mcp'){
      stash();data.creation='';data.mode='';data.active='core';setContent('');onTags('');renderFields();renderSteps();notify();
    }
    renderTypeTabs();gate();
  });
  $('documentPrevious').onclick=()=>switchStage(stages[Math.max(0,stages.indexOf(active())-1)]);
  $('documentNext').onclick=()=>{
    try{
      $('documentBuilderError').textContent='';
      const changed=(doc().builtFields||Object.values(doc().fields).some(value=>value.trim()))&&doc().builtFields!==signature();
      if((!getContent().trim()||changed)&&!build())return;
      stash();doc().completed=true;
      if(active()==='skill'){renderSteps();notify();return;}
      switchStage(stages[stages.indexOf(active())+1]);
    }catch(error){root.querySelector('#documentBuilderError').textContent=error.message;}
  };
  const error=document.createElement('p');error.id='documentBuilderError';error.setAttribute('role','alert');host.append(error);
  renderTypeTabs();renderTags();renderProjectIntake();gate();
  return {
    build, gate, tags, active, assertSynced:()=>assertSynced(active()), isProject:()=>data.mode==='project', isMcp:()=>isDeveloper()&&data.mode==='mcp', ready:()=>Boolean(data.mode&&topicReady()&&questionsReady()&&getTitle().trim()),
    setCatalog:items=>{catalog=items;},
    snapshot:()=>{stash();return structuredClone(data);},
    restore:(value,legacy=false)=>{
      if(typeof value==='string'){try{value=JSON.parse(value);}catch{value=null;}}
      data=value?.mode?structuredClone(value):empty();
      data.documents ||= {};data.topicDrafts ||= {};data.common ||= {};data.additionalContext ||= '';
      const previousSchema=value?.schemaVersion;
      if(!Number.isInteger(previousSchema)||previousSchema<5){
        const legacy=data.common,notes=[];
        if(legacy.flow?.trim())notes.push(`舊版操作流程：${legacy.flow.trim()}`);
        if(legacy.audience?.trim())notes.push(`舊版服務對象與使用情境：${legacy.audience.trim()}`);
        if(legacy.status?.trim())notes.push(`舊版進度與已確認決策：${legacy.status.trim()}`);
        data.common={goal:legacy.goal||legacy.purpose||'',essentials:legacy.essentials||'',examples:legacy.examples||'',constraints:legacy.constraints||legacy.resources||''};
        if(notes.length)data.additionalContext=[data.additionalContext.trim(),...notes].filter(Boolean).join('\n');
      }
      data.schemaVersion=7;
      if(!value?.mode&&legacy){data.mode='memory';data.documents.memory={fields:{},content:getContent()};}
      if(!DOCUMENT_TYPES[data.mode]||(data.mode==='mcp'&&!isDeveloper()))data.mode='';
      data.creation=data.mode==='project'?'project':data.mode==='mcp'?'mcp':singleTypes.has(data.mode)?'document':'';
      if(!stages.includes(data.active))data.active='core';
      if(!TOPICS[data.major])data.major=legacy&&data.mode?'其他':'';
      const previousTags=[data.major,...(data.minors||[]).map(minor=>`${data.major}/${minor}`)].filter(Boolean).join(',');
      data.minors=(data.minors||[]).filter(minor=>TOPICS[data.major]?.includes(minor)).slice(0,1);
      if(previousTags!==tags()||previousSchema!==7)Object.values(data.documents).forEach(item=>{delete item.builtFields;item.completed=false;});
      onTags(tags());
      data.skillName ||= 'project-workflow';
      $('documentAdditionalContext').value=data.additionalContext;
      revision++;renderTags();renderFields();renderSteps();renderProjectIntake();gate();
    },
    documents:()=>{stash();if(stages.some(key=>!data.documents[key]?.completed))throw Error('請依序完成並確認三份文件後再輸出。');stages.forEach(assertSynced);return Object.fromEntries(stages.map(key=>[key,data.documents[key]?.content||'']));},
    mcpProject:()=>{if(!isDeveloper())throw Error('此功能僅限開發人員，請先解鎖開發人員模式。');stash();assertSynced('mcp');return {title:getTitle(),tags:tags(),fields:structuredClone(data.documents.mcp?.fields||{}),content:data.documents.mcp?.content||''};},
  };
}

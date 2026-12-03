import { CREATION_TYPES, DOCUMENT_TYPES, fieldsFor, profileNote, profileKey, projectIntake, TOPICS, topicContext, compileDocument } from './document-catalog.js';
import { mountDocumentAi } from './document-ai.js';
import { isDeveloper } from './developer-mode.js';

export function mountDocumentBuilder({root, bridge, esc, getTitle, getContent, setContent, onTags, onChange}) {
  const host=root.querySelector('#documentBuilder');
  host.innerHTML=`<fieldset id="documentCreationTabs" class="document-type-tabs creation-type-tabs" aria-label="建立方式"></fieldset>
    <fieldset id="documentTypeTabs" class="document-type-tabs document-subtype-tabs" aria-label="提示詞文件類型" hidden></fieldset>
    <p id="documentPurpose" class="document-purpose" hidden></p>
    <div id="documentFormArea" hidden>
    <fieldset class="prompt-tag-field" aria-describedby="documentTopicHelp documentTopicHint"><legend>1. 先選主題與標籤</legend><p class="field-help" id="documentTopicHelp">選擇完成後，App 才會顯示符合情境的問題；「其他」會使用通用題庫。</p>
      <div class="document-topic-choice"><strong>主題</strong><div id="documentTopics" class="prompt-tag-options"></div></div>
      <div id="documentSubtopicGroup" class="document-topic-choice document-subtopics" hidden><strong>標籤</strong><div id="promptTagOptions" class="prompt-tag-options"></div></div>
      <p id="documentTopicHint" class="document-topic-hint" role="status">請先選擇一個主題。</p>
    </fieldset>
    <div id="documentQuestionArea" hidden>
      <div class="document-section-heading document-answer-heading"><div><h4>2. 填寫內容</h4><p>以下問題已依文件用途、主題與標籤調整；不知道的內容可以填「待確認」。</p></div></div>
      <section id="projectIntake" class="project-intake" hidden><div class="document-section-heading"><div><h4>三份文件共用資訊</h4><p>完整專案會輸出三種文件。這四題只問一次，用來讓核心指引、專案背景與 Skill 對齊同一個目標，不會原封不動複製到每份文件。</p></div></div><div id="projectIntakeFields" class="project-intake-grid"></div></section>
      <button type="button" class="button secondary document-write-button" id="documentAiWrite" disabled>AI 輔助撰寫</button><p id="documentAiMessage" role="status"></p>
      <nav id="documentSteps" class="document-steps" aria-label="專案文件進度" hidden></nav>
      <div id="documentFields" class="document-fields"></div>
      <div id="documentStepActions" class="inline-actions" hidden><button type="button" class="button secondary" id="documentPrevious">上一步</button><button type="button" class="button primary" id="documentNext">完成並繼續</button></div>
    </div>
    </div>`;
  const $=id=>host.querySelector(`#${id}`), stages=['core','memory','skill'], singleTypes=new Set(stages);
  $('projectIntake').before(root.querySelector('#promptTitleField'));
  const empty=()=>({schemaVersion:2,creation:'',mode:'',active:'core',major:'',minors:[],common:{},documents:{},topicDrafts:{},skillName:'project-workflow'});
  let data=empty(), revision=0, catalog=[], aiBusy=false;
  const creation=()=>data.mode==='project'?'project':data.mode==='mcp'?'mcp':singleTypes.has(data.mode)||data.creation==='document'?'document':'';
  const active=()=>data.mode==='project'?data.active:data.mode;
  const doc=()=>data.documents[active()]||(data.documents[active()]={fields:{},content:''});
  const stash=()=>{if(active())doc().content=getContent();};
  const signature=()=>JSON.stringify([getTitle(),doc().fields,tags(),active()==='skill'?data.skillName:'']);
  const assertSynced=(key)=>{
    const item=data.documents[key];
    if(item&&Object.values(item.fields).some(value=>value.trim())&&item.builtFields!==JSON.stringify([getTitle(),item.fields,tags(),key==='skill'?data.skillName:'']))
      throw Error(`「${DOCUMENT_TYPES[key]}」表單已變更，請先更新預覽，再輸出。`);
  };
  const tags=()=>data.major?[data.major,...data.minors.map(minor=>`${data.major}/${minor}`)].join(','):'';
  const topicReady=()=>Boolean(data.major&&(!(TOPICS[data.major]||[]).length||data.minors.length));
  const projectContext=()=>projectIntake().map(field=>[field.label,(data.common||{})[field.id]?.trim()]).filter(([,value])=>value).map(([label,value])=>`${label}：${value}`).join('\n');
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
    $('documentTopicHint').textContent=!data.major?'請先選擇一個主題。':!readyForQuestions?'請再選擇一個具體標籤，完成後才會顯示問題。':`已套用「${data.minors[0]||data.major}」題庫，可以開始填寫。`;
    $('projectIntake').hidden=data.mode!=='project';
    $('documentFields').hidden=!hasTitle||!readyForQuestions;
    $('documentSteps').hidden=!hasTitle||!readyForQuestions||data.mode!=='project';
    $('documentStepActions').hidden=!hasTitle||!readyForQuestions||data.mode!=='project';
    root.querySelector('#documentEditor').hidden=!hasTitle||!data.mode||!readyForQuestions;
    $('documentAiWrite').disabled=aiBusy||!hasTitle||!data.mode||!readyForQuestions;
    host.querySelectorAll('[data-field-ai]').forEach(button=>{button.disabled=aiBusy||!doc().fields[button.dataset.fieldAi]?.trim();});
  };
  const notify=()=>{revision++;gate();onChange();};
  const renderProjectIntake=()=>{
    data.common ||= {};
    $('projectIntakeFields').innerHTML=projectIntake().map(field=>`<div class="document-field project-intake-field"><label for="projectIntake-${field.id}">${esc(field.label)}${field.required?'（必填）':''}</label><p class="document-question" id="projectQuestion-${field.id}">${esc(field.question)}</p><p class="project-intake-reason" id="projectReason-${field.id}"><strong>為什麼要問：</strong>${esc(field.reason||'讓三份文件使用一致的已確認資料。')}</p><textarea id="projectIntake-${field.id}" data-project-field="${field.id}" rows="3" maxlength="${field.maxLength||2000}" aria-describedby="projectQuestion-${field.id} projectReason-${field.id}" placeholder="請填寫已確認內容；未知可留白。"></textarea></div>`).join('');
    $('projectIntakeFields').querySelectorAll('[data-project-field]').forEach(input=>{
      input.value=data.common[input.dataset.projectField]||'';
      input.oninput=()=>{data.common[input.dataset.projectField]=input.value;notify();};
    });
  };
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
  const ai=mountDocumentAi({bridge,status:$('documentAiMessage'),busyChanged:value=>{aiBusy=value;gate();},
    snapshot:()=>({schema_version:2,major:data.major,minor:data.minors[0]||'',title:getTitle(),tags:tags(),document_type:active(),guidance:topicContext(data.major,data.minors),project_context:projectContext(),
      fields:structuredClone(active()?doc().fields:{}),source:getContent(),revision,mode:data.mode}),
    onApply:fields=>{Object.assign(doc().fields,fields);renderFields();notify();},
  });
  $('documentAiWrite').onclick=()=>ai.start('write');
  function renderFields(){
    if(!active()){$('documentFields').replaceChildren();return;}
    const fields=doc().fields;
    const schema=fieldsFor(active(),fields,data.major,data.minors);
    const groups=[...new Set(schema.map(field=>field.group))];
    $('documentFields').innerHTML=(active()==='skill'?'<label>技能識別名稱<input id="documentSkillName" maxlength="64" spellcheck="false"></label>':'')+
      groups.map(group=>`<section class="document-question-group"><h4>${esc(group)}</h4>${schema.filter(field=>field.group===group).map(field=>`<div class="document-field"><div class="section-ai-heading"><label for="documentField-${field.id}">${esc(field.label)}${field.required?'（必填）':''}</label><button type="button" class="button secondary compact-button document-revise-button" data-field-ai="${field.id}">AI 修正</button></div><p class="document-question" id="question-${field.id}">${esc(field.question)}</p><textarea id="documentField-${field.id}" data-document-field="${field.id}" rows="2" maxlength="${field.maxLength||20000}" aria-describedby="question-${field.id}" placeholder="請填寫你的實際需求；未確認可填待確認。"></textarea></div>`).join('')}</section>`).join('');
    $('documentFields').querySelectorAll('[data-document-field]').forEach(input=>{
      input.value=fields[input.dataset.documentField]||'';
      input.oninput=()=>{fields[input.dataset.documentField]=input.value;notify();};
    });
    $('documentFields').querySelectorAll('[data-field-ai]').forEach(button=>button.onclick=()=>ai.start('revise',button.dataset.fieldAi));
    if($('documentSkillName')){$('documentSkillName').value=data.skillName;$('documentSkillName').oninput=()=>{data.skillName=$('documentSkillName').value;notify();};}
  }
  function renderSteps(){
    const project=data.mode==='project';$('documentSteps').hidden=!project;$('documentStepActions').hidden=!project;
    $('documentSteps').innerHTML=project?stages.map((key,index)=>`<button type="button" class="document-step" data-stage="${key}" ${key===active()?'aria-current="step"':''}>${index+1}. ${DOCUMENT_TYPES[key]}${data.documents[key]?.content?.trim()?' ✓':''}</button>`).join(''):'';
    $('documentSteps').querySelectorAll('[data-stage]').forEach(button=>{
      const index=stages.indexOf(button.dataset.stage);
      button.disabled=stages.slice(0,index).some(key=>!data.documents[key]?.content?.trim());
      button.onclick=()=>switchStage(button.dataset.stage);
    });
    $('documentPrevious').disabled=active()==='core';
    $('documentNext').textContent=active()==='skill'?'完成技能文件':'完成並繼續';
  }
  function switchStage(next){stash();data.active=next;setContent(doc().content);renderFields();renderSteps();notify();}
  function build(){
    if(data.mode==='mcp'&&!isDeveloper())throw Error('此功能僅限開發人員，請先解鎖開發人員模式。');
    if(!data.mode||!topicReady()||!getTitle().trim())throw Error('請先選擇建立類型、主題與標籤，再填寫標題。');
    const next=compileDocument(active(),getTitle(),doc().fields,tags(),data.skillName);
    if(getContent().trim()&&getContent()!==next&&!window.confirm('用表單內容更新目前文件的 Markdown 預覽？其他文件不會變更。'))return false;
    // User-imported CSV templates are opt-in additions for the selected, qualified topic.
    const additions=active()==='mcp'?[]:catalog.filter(item=>data.minors.some(minor=>item.tag===`${data.major}/${minor}`));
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
      const changed=Object.values(doc().fields).some(value=>value.trim())&&doc().builtFields!==signature();
      if((!getContent().trim()||changed)&&!build())return;
      stash();
      if(active()==='skill'){renderSteps();notify();return;}
      switchStage(stages[stages.indexOf(active())+1]);
    }catch(error){root.querySelector('#documentBuilderError').textContent=error.message;}
  };
  const error=document.createElement('p');error.id='documentBuilderError';error.setAttribute('role','alert');host.append(error);
  renderTypeTabs();renderTags();renderProjectIntake();gate();
  return {
    build, gate, tags, active, assertSynced:()=>assertSynced(active()), isProject:()=>data.mode==='project', isMcp:()=>isDeveloper()&&data.mode==='mcp', ready:()=>Boolean(data.mode&&topicReady()&&getTitle().trim()),
    setCatalog:items=>{catalog=items;},
    snapshot:()=>{stash();return structuredClone(data);},
    restore:(value,legacy=false)=>{
      if(typeof value==='string'){try{value=JSON.parse(value);}catch{value=null;}}
      data=value?.mode?structuredClone(value):empty();
      data.documents ||= {};data.topicDrafts ||= {};data.common ||= {};data.schemaVersion=2;
      if(!value?.mode&&legacy){data.mode='memory';data.documents.memory={fields:{},content:getContent()};}
      if(!DOCUMENT_TYPES[data.mode]||(data.mode==='mcp'&&!isDeveloper()))data.mode='';
      data.creation=data.mode==='project'?'project':data.mode==='mcp'?'mcp':singleTypes.has(data.mode)?'document':'';
      if(!stages.includes(data.active))data.active='core';
      if(!TOPICS[data.major])data.major=legacy&&data.mode?'其他':'';
      const previousTags=[data.major,...(data.minors||[]).map(minor=>`${data.major}/${minor}`)].filter(Boolean).join(',');
      data.minors=(data.minors||[]).filter(minor=>TOPICS[data.major]?.includes(minor)).slice(0,1);
      if(previousTags!==tags()||value?.schemaVersion!==2)Object.values(data.documents).forEach(item=>{delete item.builtFields;});
      onTags(tags());
      data.skillName ||= 'project-workflow';
      revision++;renderTags();renderFields();renderSteps();renderProjectIntake();gate();
    },
    documents:()=>{stash();stages.forEach(assertSynced);return Object.fromEntries(stages.map(key=>[key,data.documents[key]?.content||'']));},
    mcpProject:()=>{if(!isDeveloper())throw Error('此功能僅限開發人員，請先解鎖開發人員模式。');stash();assertSynced('mcp');return {title:getTitle(),tags:tags(),fields:structuredClone(data.documents.mcp?.fields||{}),content:data.documents.mcp?.content||''};},
  };
}

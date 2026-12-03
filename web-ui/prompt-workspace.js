import { mountUsageGuide } from './usage-guide.js';
import { PROMPT_TEMPLATES } from './prompt-templates.js';
import { mountCloudAnalysis } from './cloud-analysis.js';
import { isDeveloper } from './developer-mode.js';
import { mountSectionOptimization } from './section-optimization.js';
import { mountCsvImport } from './csv-import.js';
import { mountSocialWorkspace } from './social-workspace.js';
import { configureDocumentProfiles } from './document-catalog.js';
import { mountDocumentBuilder } from './document-builder.js';
import { mountMarkdownEditor, parseMarkdownSections, updateMarkdownSection } from './prompt-builder.js';
export async function mountPromptWorkspace({ bridge, state, escapeHtml: esc, reportError, toast }) {
  const profiles = await bridge.call('get_document_profiles');
  if(!profiles?.ok)throw Error(profiles?.error||'文件題庫載入失敗');
  configureDocumentProfiles(profiles.data);
  const root = document.querySelector('#page-prompts');
  root.innerHTML = `
    <div class="page-intro"><div><h2>提示詞工作台</h2><p>建立完整專案、單份 AI 協作文件，或整理可重用的提示詞範本。</p></div><span class="agent-chip">預設離線 · AI 分析需確認</span></div>
    <section class="document-positioning" aria-labelledby="documentPositioningTitle">
      <div class="document-positioning-heading"><span class="document-info-label">使用前先看</span><h3 id="documentPositioningTitle">三種文件負責不同事情</h3><p>不再用「角色／任務／想法」硬套所有文件；先依文件用途決定骨架，再由主題標籤調整問題。</p></div>
      <div class="document-positioning-grid">
        <article><strong>核心指引 · AGENTS.md</strong><span>每次工作都要遵守的專案範圍、固定規則、確認邊界與驗收方式。</span></article>
        <article><strong>專案背景 · CONTEXT.md</strong><span>已確認事實、進度、決策、偏好與來源。需由核心指引引用或主動提供，不是系統自動記憶。</span></article>
        <article><strong>技能 · SKILL.md</strong><span>可重複使用的流程，包含觸發時機、輸入資源、步驟、輸出、例外與驗收。</span></article>
      </div>
      <details><summary>模板與 AI 如何一起運作？</summary><p>App 先套用可測試的通用文件骨架，再用標籤加入網頁、遊戲、App、企劃或行銷的主題問題。AI 只負責依標題與已填資料提出條件式追問並整理回答，不會把範例當成事實。開發者可在 <code>resources/ai_prompts/document-builder.md</code> 直接檢查及調整 AI 指令。</p></details>
    </section>
    <div class="prompt-layout">
      <section class="panel prompt-library"><div class="panel-heading library-panel-heading"><h3>提示詞範本庫</h3><button class="button secondary compact-button" id="promptGroupAdd">新增群組</button></div><div class="prompt-library-body template-library">
        <p class="library-help">按住卡片可跨群組或調整順序，拖移時會即時預覽位置。</p>
        <label class="template-search">搜尋範本<input id="promptSearch" type="search" placeholder="例如：客服、JSON、摘要"></label>
        <div id="templateGroups" class="template-groups"></div>
      </div>
      </section>
      <section class="panel"><div class="panel-heading prompt-editor-heading"><h3>文件建立與提示詞編輯</h3><div class="prompt-file-actions"><button class="button secondary compact-button" id="promptImportLocal" type="button">匯入本機提示詞</button></div></div>
        <div class="prompt-fields"><div id="documentBuilder"></div>
        <label id="promptTitleField">標題<input id="promptTitle" maxlength="20" placeholder="例如：產品需求審查"></label>
        <div id="documentEditor" hidden>
        <label>群組（若要加入提示詞範本庫請選擇）<select id="promptCategory"><option value="">（不選擇）</option></select></label>
        <div class="prompt-builder-action"><button class="button secondary" id="promptBuild" type="button" disabled>建立提示詞</button><span id="promptBuildHint">請先輸入標題，或匯入本機 Markdown。</span></div>
        <section class="prompt-structure-panel" id="promptStructurePanel" hidden aria-labelledby="promptStructureTitle"><div class="prompt-structure-heading"><strong id="promptStructureTitle">Markdown 項目</strong><span id="promptStructureCount"></span></div><div class="prompt-structure-grid"><label>選擇項目<select id="promptSectionSelect"></select></label><label>標題層級<select id="promptSectionLevel"><option value="1">H1</option><option value="2">H2</option><option value="3">H3</option><option value="4">H4</option><option value="5">H5</option><option value="6">H6</option></select></label><label class="wide">項目標題<input id="promptSectionTitle" maxlength="120"></label><label class="wide">項目內容<textarea id="promptSectionBody" rows="7"></textarea></label></div><button class="button secondary compact-button" id="promptSectionApply" type="button">套用此項目</button></section>
        <div class="prompt-content-heading"><label for="promptContent" id="promptContentLabel">預覽提示詞</label></div><pre id="promptContent" class="prompt-editor markdown-prompt-editor is-empty" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="預覽提示詞" data-placeholder="可直接輸入 Markdown，或先建立／匯入提示詞。" spellcheck="false"></pre>
        <div class="inline-actions prompt-actions"><button class="button primary" id="promptSave">儲存範本</button><button class="button secondary" id="promptClear">清除</button><button class="button secondary" id="promptSaveDraft">儲存草稿</button><button class="button secondary" id="promptExport">輸出提示詞</button></div>
      </div></div></section>
  </div>`;
  const $ = (id) => root.querySelector(`#${id}`);
  const markdownEditor = mountMarkdownEditor($('promptContent'), () => dirty());
  const usage = document.createElement('div'); usage.className = 'usage-guide';
  root.querySelector('.prompt-actions').after(usage);
  const syncUsageVisibility = () => { usage.hidden = !isDeveloper(); };
  syncUsageVisibility();
  document.addEventListener('developer-mode-changed', syncUsageVisibility);
  const updateUsage = mountUsageGuide(usage, state, () => root.querySelector('#promptContent').value);
  const updateCloud = mountCloudAnalysis({
    root:usage,
    bridge,
    content:()=>root.querySelector('#promptContent').value,
    onApply:value=>{root.querySelector('#promptContent').value=value;dirty();root.querySelector('#promptContent').focus();toast('AI 優化結果已帶回草稿，請儲存新版本。');},
  });
  let builder, current = null, entries = [], groups = [], templatePreferences = [], cardOrder = [], loadEpoch = 0, draftTags = '', importedPrompt = false, tagCatalog = [];
  const response = (r) => { if (!r?.ok) throw Error(r?.error || '本機操作失敗'); return r.data; };
  const personalLibraryScope = '__local_prompt_library__';
  const libraryProject = () => state.project?.path || personalLibraryScope;
  const run = (fn) => async () => { reportError(''); try { await fn(); } catch (error) { reportError(error.message); } };
  const dirty = () => {
    updateUsage();
    updateCloud();
    updateSocial();
  };
  const updateSocial = mountSocialWorkspace({root,bridge,esc,content:()=>$('promptContent').value,onApply:value=>{$('promptContent').value=value;dirty();toast('已套用社群優化結果，請儲存草稿。');}});
  const refreshCatalog = async () => {tagCatalog=response(await bridge.call('get_prompt_tag_catalog'));renderTagOptions();};
  mountCsvImport({root,bridge,scope:libraryProject,esc,toast,refreshed:async()=>{await refreshCatalog();await reload();}});
  const updateBuilderAction = () => {
    builder?.gate();
    const mcp=builder?.isMcp();
    $('promptBuild').textContent=importedPrompt?'修正提示詞':mcp?'建立 MCP 藍圖':'建立提示詞';
    $('promptBuild').disabled=!builder?.ready();
    $('promptExport').textContent=builder?.isProject()?'輸出專案資料夾':mcp?'輸出 MCP 專案':'輸出提示詞';
    $('promptContentLabel').textContent=mcp?'預覽 MCP 規格':'預覽提示詞';
    $('promptContent').setAttribute('aria-label',mcp?'預覽 MCP 規格':'預覽提示詞');
    $('promptBuildHint').textContent='';
  };
  const renderTagOptions = () => builder?.setCatalog(tagCatalog);
  const closeStructureEditor = () => { $('promptStructurePanel').hidden=true; };
  const loadStructureSection = () => {
    const sections=parseMarkdownSections($('promptContent').value),section=sections[Number($('promptSectionSelect').value)||0];
    if(!section)return;
    $('promptSectionTitle').value=section.level?section.title:'';
    $('promptSectionTitle').disabled=section.level===0;
    $('promptSectionLevel').value=String(section.level||1);
    $('promptSectionLevel').disabled=section.level===0;
    $('promptSectionBody').value=section.body;
  };
  const openStructureEditor = () => {
    const sections=parseMarkdownSections($('promptContent').value);
    $('promptSectionSelect').innerHTML=sections.map((section,index)=>`<option value="${index}">${section.level?`${'　'.repeat(Math.max(0,section.level-1))}H${section.level} `:''}${esc(section.title)}</option>`).join('');
    $('promptStructureCount').textContent=`${sections.length} 個項目`;
    $('promptStructurePanel').hidden=false;
    loadStructureSection();
    return sections.length;
  };
  const values = () => ({ title: $('promptTitle').value, category: $('promptCategory').value, tags: draftTags, content: $('promptContent').value, tool: $('usageTool').value, imported: importedPrompt, document_state:builder?.snapshot()||{} });
  let savedValues = null;
  const mayReplace = () => JSON.stringify(values()) === JSON.stringify(savedValues) || window.confirm('目前有尚未儲存的草稿，確定換成另一份？');
  const resolvedTemplates = () => PROMPT_TEMPLATES.map((item,index)=>{
    const preference=templatePreferences.find(entry=>entry.template_key===item.id);
    return {item,index,category:preference?.category||item.category,hidden:Boolean(preference?.hidden)};
  });
  const defaultGroups = () => [...new Set(resolvedTemplates().filter(item=>!item.hidden).map(item=>item.category))];
  const applyTemplate = async (index) => {
    if(!mayReplace())return;
    const template=PROMPT_TEMPLATES[Number(index)]; await select(null);
    for(const [key,id] of [['title','promptTitle'],['category','promptCategory'],['content','promptContent']])$(id).value=template[key];
    draftTags=template.tags||'';
    builder.restore(null,true);importedPrompt=true;
    renderTagOptions();updateBuilderAction();dirty();$('promptContent').focus();toast('範本已帶入草稿，可直接修改標題；儲存後會加入範本庫。');
  };
  async function select(item) {
    current = item;
    for (const [key, id] of [['title','promptTitle'],['content','promptContent'],['category','promptCategory']]) $(id).value = item?.[key] || '';
    draftTags=item?.tags||'';
    builder?.restore(item?.document_state,Boolean(item?.content));
    let metadata=item?.document_state;
    if(typeof metadata==='string'){try{metadata=JSON.parse(metadata);}catch{metadata=null;}}
    importedPrompt=Boolean(item?.imported || (item?.content&&!metadata?.mode));closeStructureEditor();renderTagOptions();updateBuilderAction();
    $('usageTool').value = 'codex';
    savedValues = values();
    dirty();
  }
  function renderLibrary() {
    const query = $('promptSearch').value.trim().toLocaleLowerCase();
    const visible = entries.filter(item => !query || [item.title,item.content,item.category,item.tags].join(' ').toLocaleLowerCase().includes(query));
    const names = [...new Set(defaultGroups().concat(groups.map(group=>group.name), visible.map(item=>item.category)).filter(Boolean))];
    const selectedCategory=$('promptCategory').value;
    $('promptCategory').innerHTML = `<option value="">（不選擇）</option>${names.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('')}`;
    $('promptCategory').value=names.includes(selectedCategory)?selectedCategory:'';
    const matchesTemplate = template => !query || [template.title,template.category,template.tags,template.content].join(' ').toLocaleLowerCase().includes(query);
    const templates = resolvedTemplates();
    $('templateGroups').innerHTML = names.map(name => {
      const builtins = templates.filter(({item,category,hidden})=>!hidden&&category===name&&matchesTemplate(item));
      const saved = visible.filter(item=>(item.category||'一般')===name);
      const totalCards = templates.filter(item=>!item.hidden&&item.category===name).length + entries.filter(item=>(item.category||'一般')===name).length;
      const positions = new Map(cardOrder.filter(item=>item.group_name===name).map(item=>[item.card_key,item.sort_order]));
      const cardItems = [
        ...builtins.map(({item,index})=>({key:`template:${item.id}`,markup:`<article class="template-card-frame builtin-template-frame" data-template-card="${esc(item.id)}" data-card-key="template:${esc(item.id)}" data-drag-kind="template" data-drag-id="${esc(item.id)}" data-drag-title="${esc(item.title)}"><span class="template-drag-grip" aria-hidden="true">⋮⋮</span><button class="template-card builtin-template" data-template="${index}" title="開啟範本；按住卡片可拖曳"><span class="template-card-title">${esc(item.title)}</span></button><button class="template-delete" type="button" data-delete-template="${esc(item.id)}" aria-label="刪除 ${esc(item.title)}">刪除</button></article>`})),
        ...saved.map(item=>({key:`prompt:${item.id}`,markup:`<article class="template-card-frame" data-prompt-card="${item.id}" data-card-key="prompt:${item.id}" data-drag-kind="prompt" data-drag-id="${item.id}" data-drag-title="${esc(item.title)}"><span class="template-drag-grip" aria-hidden="true">⋮⋮</span><button class="template-card saved-template" data-prompt-id="${item.id}" title="開啟範本；按住卡片可拖曳"><span class="template-card-title">${esc(item.title)}</span></button><button class="template-delete" type="button" data-delete-prompt="${item.id}" aria-label="刪除 ${esc(item.title)}">刪除</button></article>`})),
      ];
      cardItems.sort((a,b)=>{
        const aPosition=positions.get(a.key),bPosition=positions.get(b.key);
        if(aPosition!==undefined&&bPosition!==undefined)return aPosition-bPosition;
        if(aPosition!==undefined)return -1;if(bPosition!==undefined)return 1;return 0;
      });
      const cards = cardItems.map(item=>item.markup).join('') || '<p class="empty-state group-empty">把已儲存的範本拖到這裡。</p>';
      const deleteButton = `<button class="template-group-delete" type="button" data-delete-group="${esc(name)}" title="刪除群組" aria-label="刪除 ${esc(name)} 群組">×</button>`;
      return `<section class="template-group" data-group-name="${esc(name)}"><header><div class="template-group-title"><strong>${esc(name)}</strong><span class="template-group-count" aria-label="${totalCards} 個範本">${totalCards}</span></div>${deleteButton}</header><div class="template-group-items">${cards}</div></section>`;
    }).join('') || '<p class="empty-state">尚無範本。建立草稿並儲存後會出現在這裡。</p>';
    $('templateGroups').querySelectorAll('[data-template]').forEach(button=>button.addEventListener('click',event=>{
      if(button.closest('[data-drag-kind]')?.dataset.dragSuppress==='true'){event.preventDefault();return;}
      run(()=>applyTemplate(button.dataset.template))();
    }));
    $('templateGroups').querySelectorAll('[data-prompt-id]').forEach(button=>{
      button.addEventListener('click',event=>{
        if(button.closest('[data-drag-kind]')?.dataset.dragSuppress==='true'){event.preventDefault();return;}
        run(()=>mayReplace() && select(entries.find(item=>String(item.id)===button.dataset.promptId)))();
      });
    });
    $('templateGroups').querySelectorAll('[data-delete-group]').forEach(button=>button.addEventListener('click',run(()=>deleteGroup(button.dataset.deleteGroup))));
    $('templateGroups').querySelectorAll('[data-delete-prompt]').forEach(button=>button.addEventListener('click',run(()=>deletePrompt(button.dataset.deletePrompt))));
    $('templateGroups').querySelectorAll('[data-delete-template]').forEach(button=>button.addEventListener('click',run(()=>deleteBuiltinTemplate(button.dataset.deleteTemplate))));
    $('templateGroups').querySelectorAll('[data-drag-kind]').forEach(installCardDrag);
  }
  function installCardDrag(card) {
    card.addEventListener('pointerdown',event=>{
      if(event.button!==0||event.target.closest('[data-delete-prompt],[data-delete-template]'))return;
      event.preventDefault();document.getSelection()?.removeAllRanges();
      const pointerId=event.pointerId,startX=event.clientX,startY=event.clientY;
      const sourceGroup=card.closest('[data-group-name]')?.dataset.groupName||'';
      const sourceOrder=[...card.closest('.template-group-items')?.querySelectorAll('[data-card-key]')||[]].map(item=>item.dataset.cardKey);
      let dragging=false,ghost=null,placeholder=null,targetGroup=null,offsetX=0,offsetY=0;
      const clearTargets=()=>root.querySelectorAll('.template-group.drag-over').forEach(group=>group.classList.remove('drag-over'));
      const cleanup=()=>{
        window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',finish,true);window.removeEventListener('pointercancel',cancel,true);
        clearTargets();ghost?.remove();placeholder?.remove();card.classList.remove('drag-source');card.setAttribute('aria-grabbed','false');document.body.classList.remove('template-drag-active');
      };
      const begin=()=>{
        dragging=true;document.getSelection()?.removeAllRanges();const rect=card.getBoundingClientRect();offsetX=startX-rect.left;offsetY=startY-rect.top;
        placeholder=document.createElement('div');placeholder.className='template-card-placeholder';placeholder.style.height=`${rect.height}px`;placeholder.setAttribute('aria-hidden','true');card.before(placeholder);
        ghost=card.cloneNode(true);ghost.classList.add('template-drag-ghost');ghost.removeAttribute('data-prompt-card');ghost.removeAttribute('data-template-card');ghost.querySelectorAll('button').forEach(button=>button.tabIndex=-1);
        ghost.style.width=`${rect.width}px`;document.body.append(ghost);card.classList.add('drag-source');card.setAttribute('aria-grabbed','true');document.body.classList.add('template-drag-active');
      };
      const position=(x,y)=>{if(ghost)ghost.style.transform=`translate3d(${x-offsetX}px,${y-offsetY}px,0) rotate(1.2deg)`;};
      const move=moveEvent=>{
        if(moveEvent.pointerId!==pointerId)return;
        if(!dragging&&Math.hypot(moveEvent.clientX-startX,moveEvent.clientY-startY)<7)return;
        if(!dragging)begin();moveEvent.preventDefault();document.getSelection()?.removeAllRanges();position(moveEvent.clientX,moveEvent.clientY);clearTargets();
        const placeholderRect=placeholder.getBoundingClientRect();
        const overPlaceholder=moveEvent.clientX>=placeholderRect.left&&moveEvent.clientX<=placeholderRect.right&&moveEvent.clientY>=placeholderRect.top&&moveEvent.clientY<=placeholderRect.bottom;
        const element=document.elementFromPoint(moveEvent.clientX,moveEvent.clientY),hovered=element?.closest('[data-card-key]')||null;
        targetGroup=(overPlaceholder?placeholder.closest('[data-group-name]'):(hovered?.closest('[data-group-name]')||element?.closest('[data-group-name]')))||null;
        targetGroup?.classList.add('drag-over');
        if(targetGroup&&!overPlaceholder){
          const items=targetGroup.querySelector('.template-group-items');
          if(hovered&&hovered!==card){
            const rect=hovered.getBoundingClientRect(),after=moveEvent.clientY>rect.top+rect.height/2,reference=after?hovered.nextSibling:hovered;
            if(reference!==placeholder)items.insertBefore(placeholder,reference);
          }else if(!hovered&&placeholder.parentElement!==items){items.append(placeholder);}
          else if(!hovered&&element?.closest('.template-group-items')===items){items.append(placeholder);}
        }
        if(moveEvent.clientY<90)window.scrollBy(0,-12);else if(moveEvent.clientY>window.innerHeight-70)window.scrollBy(0,12);
      };
      const finish=upEvent=>{
        if(upEvent.pointerId!==pointerId)return;
        const destination=targetGroup?.dataset.groupName||'';
        const orderedKeys=targetGroup?[...targetGroup.querySelector('.template-group-items').children].filter(item=>item!==card).map(item=>item===placeholder?card.dataset.cardKey:item.dataset.cardKey).filter(Boolean):[];
        const changed=Boolean(dragging&&destination&&(destination!==sourceGroup||orderedKeys.join('|')!==sourceOrder.join('|')));
        if(dragging){card.dataset.dragSuppress='true';setTimeout(()=>{if(card.isConnected)delete card.dataset.dragSuppress;},80);}
        if(changed&&placeholder?.isConnected){placeholder.replaceWith(card);placeholder=null;}
        cleanup();
        if(changed)run(()=>moveDraggedCard(card.dataset.cardKey,destination,orderedKeys))();
      };
      const cancel=cancelEvent=>{if(cancelEvent.pointerId===pointerId)cleanup();};
      window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',finish,true);window.addEventListener('pointercancel',cancel,true);
    });
  }
  async function moveDraggedCard(cardKey,name,orderedKeys) {
    document.body.classList.add('template-order-saving');
    try {
      response(await bridge.call('place_prompt_card',libraryProject(),cardKey,name,orderedKeys));
      const [kind,id]=cardKey.split(':');
      if(kind==='prompt'&&String(current?.id)===id){$('promptCategory').value=name;current={...current,category:name};}
      toast(`已更新「${name}」群組的卡片順序。`);await reload();
    } finally {
      document.body.classList.remove('template-order-saving');
    }
  }
  async function deleteBuiltinTemplate(key) {
    const template=PROMPT_TEMPLATES.find(item=>item.id===key);if(!template)throw Error('找不到要刪除的內建範本。');
    if(!window.confirm(`從目前範本庫刪除「${template.title}」？`))return;
    const preference=templatePreferences.find(item=>item.template_key===key);
    response(await bridge.call('set_prompt_template_preference',libraryProject(),key,preference?.category||template.category,true));
    await playDeleteAnimation('template',key);await reload();toast(`已刪除「${template.title}」。`);
  }
  function playDeleteAnimation(type,id) {
    const attribute=type==='template'?'templateCard':'promptCard';
    const card=[...$('templateGroups').querySelectorAll(type==='template'?'[data-template-card]':'[data-prompt-card]')].find(item=>String(item.dataset[attribute])===String(id));
    if(!card)return Promise.resolve();
    card.classList.add('is-deleting');card.setAttribute('aria-busy','true');
    return new Promise(resolve=>{let settled=false;const finish=()=>{if(settled)return;settled=true;resolve();};card.addEventListener('animationend',finish,{once:true});setTimeout(finish,520);});
  }
  async function deleteGroup(name) {
    const fallback = name === '一般' ? '未分類' : '一般';
    const affected=entries.filter(item=>item.category===name).length;
    const builtinKeys=resolvedTemplates().filter(item=>item.category===name&&!item.hidden).map(item=>item.item.id);
    const totalAffected=affected+builtinKeys.length;
    if(!window.confirm(`刪除「${name}」群組？${totalAffected?`\n\n其中 ${totalAffected} 個範本會移至「${fallback}」，不會被刪除。`:''}`))return;
    response(await bridge.call('delete_prompt_group',libraryProject(),name,builtinKeys));
    const selected = $('promptCategory').value === name;
    if(current?.category===name)current={...current,category:fallback};
    await reload();if(selected)$('promptCategory').value=fallback;
    toast(`已刪除「${name}」群組${totalAffected?`，${totalAffected} 個範本已移至「${fallback}」`:''}。`);
  }
  async function deletePrompt(id) {
    const item=entries.find(entry=>String(entry.id)===String(id));if(!item)throw Error('找不到要刪除的範本。');
    if(!window.confirm(`刪除「${item.title}」？\n\n這會同時刪除該範本的版本紀錄，無法復原。`))return;
    response(await bridge.call('delete_prompt',libraryProject(),item.id));
    await playDeleteAnimation('prompt',item.id);
    if(String(current?.id)===String(item.id))await select(null);
    await reload();toast(`已刪除「${item.title}」。`);
  }
  async function reload(reset = false) {
    updateUsage();
    const epoch = ++loadEpoch;
    if (reset) await select(null);
    const query = '', category = '', archived = false;
    const result = response(await bridge.call('list_prompts', libraryProject(), query, category, archived));
    if (epoch !== loadEpoch) return;
    entries = result;
    groups = response(await bridge.call('list_prompt_groups', libraryProject()));
    if (epoch !== loadEpoch) return;
    templatePreferences = response(await bridge.call('list_prompt_template_preferences', libraryProject()));
    if (epoch !== loadEpoch) return;
    cardOrder = response(await bridge.call('list_prompt_card_order', libraryProject()));
    if (epoch !== loadEpoch) return;
    renderLibrary();
    if (reset) {
      const draft = response(await bridge.call('load_prompt_draft', libraryProject()));
      if (epoch !== loadEpoch || !draft) return;
      await select(draft);
      if (draft.category && ![...$('promptCategory').options].some(option=>option.value===draft.category)) {
        $('promptCategory').add(new Option(draft.category, draft.category));
      }
      $('promptCategory').value = draft.category || '';
      $('usageTool').value = draft.tool === 'claude' ? 'claude' : 'codex';
      importedPrompt = Boolean(draft.imported);
      savedValues = values(); updateBuilderAction(); dirty();
    }
  }
  async function save(archived = Boolean(current?.archived)) {
    const request = { ...values(), category: $('promptCategory').value || '一般', id: current?.id, version: current?.version, archived, project_path: libraryProject() };
    if (!request.title.trim() || !request.content.trim()) throw Error('請填寫標題與提示詞內容。');
    current = response(await bridge.call('save_prompt', request));
    await reload(); $('promptCategory').value=current.category; savedValues=values(); toast('已儲存至範本庫。');
  }
  $('promptSave').addEventListener('click',run(()=>save()));
  $('promptSaveDraft').addEventListener('click',run(async()=>{
    const snapshot=values();
    response(await bridge.call('save_prompt_draft',{...snapshot,project_path:libraryProject()}));
    savedValues=snapshot;toast('已儲存草稿，重新開啟時會恢復。');
  }));
  $('promptClear').addEventListener('click',run(async()=>{
    if(!window.confirm('確定清除目前編輯內容與設定？已儲存的範本及草稿不會刪除。'))return;
    await select(null);$('promptTitle').focus();toast('已清除編輯內容。');
  }));
  $('promptSearch').addEventListener('input',renderLibrary);
  $('promptGroupAdd').addEventListener('click',run(async()=>{
    const name=window.prompt('群組名稱（例如：畢業專題、客服、研究）');if(name===null)return;
    const value=name.trim();if(!value)throw Error('請填寫群組名稱。');
    response(await bridge.call('create_prompt_group',libraryProject(),value));
    await reload();toast(`已建立「${value}」群組。`);
  }));
  $('promptTitle').addEventListener('input',updateBuilderAction);
  $('promptSectionSelect').addEventListener('change',loadStructureSection);
  $('promptSectionApply').addEventListener('click',run(async()=>{
    $('promptContent').value=updateMarkdownSection($('promptContent').value,$('promptSectionSelect').value,{title:$('promptSectionTitle').value,level:$('promptSectionLevel').value,body:$('promptSectionBody').value});
    const selected=$('promptSectionSelect').value;openStructureEditor();$('promptSectionSelect').value=selected;loadStructureSection();dirty();toast('已更新預覽中的 Markdown 項目。');
  }));
  $('promptImportLocal').addEventListener('click',run(async()=>{
    if(!mayReplace())return;
    const file=response(await bridge.call('import_prompt_file'));if(!file)return;
    await select(null);$('promptTitle').value=String(file.name||'匯入提示詞').slice(0,20);$('promptContent').value=file.content;
    const filename=String(file.filename||file.name).toLowerCase();
    const mode=filename==='agents.md'?'core':filename==='skill.md'?'skill':filename==='mcp-plan.md'&&isDeveloper()?'mcp':'memory';
    builder.restore({mode,active:mode,major:'',minors:[],documents:{[mode]:{fields:{},content:file.content}}});
    importedPrompt=true;updateBuilderAction();dirty();$('promptBuild').focus();toast(`已匯入 ${file.filename||file.name}；點擊「修正提示詞」可依 Markdown 項目編輯。`);
  }));
  $('promptExport').addEventListener('click',run(async()=>{
    if(builder.isProject()){
      const documents=builder.documents();
      const files=response(await bridge.call('preview_document_project',documents));
      if(!window.confirm(`將輸出以下文件到新的專案資料夾：\n\n${Object.keys(files).join('\n')}\n\n接著請選擇存放位置。`))return;
      const result=response(await bridge.call('export_document_project',$('promptTitle').value,documents));
      if(result)toast(`已輸出專案：${result.path}`);
      return;
    }
    if(builder.isMcp()){
      const project=builder.mcpProject();
      const files=response(await bridge.call('preview_mcp_project',project));
      if(!window.confirm(`將輸出 MCP Server 起始專案：\n\n${Object.keys(files).join('\n')}\n\nserver.py 可直接啟動，但第三方 API 與實際業務邏輯仍須依藍圖完成。接著請選擇存放位置。`))return;
      const result=response(await bridge.call('export_mcp_project',project));
      if(result)toast(`已輸出 MCP 專案：${result.path}`);
      return;
    }
    const content=$('promptContent').value;if(!content.trim())throw Error('提示詞內容為空白，無法匯出。');
    builder.assertSynced();
    const file=response(await bridge.call('export_document_file',builder.active(),content));if(!file)return;
    toast(`已匯出 ${file.filename}。`);
  }));
  $('promptBuild').addEventListener('click',run(async()=>{
    if(importedPrompt){const count=openStructureEditor();toast(`已辨識 ${count} 個 Markdown 項目，可從下拉選單逐項修正。`);return;}
    if(builder.build()){const count=openStructureEditor();dirty();toast(builder.isMcp()?`已建立 MCP 規格與 ${count} 個 Markdown 項目。`:`已建立文件與 ${count} 個 Markdown 項目。`);}
  }));
  mountSectionOptimization({root, bridge, snapshot:()=>({
    title:$('promptTitle').value, tags:draftTags, section_title:$('promptSectionTitle').value,
    content:$('promptSectionBody').value, source:$('promptContent').value,
    section:$('promptSectionSelect').value, level:$('promptSectionLevel').value,
    scope:libraryProject(), hidden:$('promptStructurePanel').hidden,
  }), onApply:body=>{
    $('promptSectionBody').value=body;
    $('promptSectionApply').click();
  }});
  builder=mountDocumentBuilder({root,bridge,esc,getTitle:()=>$('promptTitle').value,getContent:()=>$('promptContent').value,
    setContent:value=>{$('promptContent').value=value;importedPrompt=false;closeStructureEditor();dirty();},
    onTags:tags=>{draftTags=tags;},onChange:()=>{updateBuilderAction();dirty();}});
  renderTagOptions();updateBuilderAction();
  refreshCatalog().catch(error=>reportError(error.message));
  reload(true).catch(error=>reportError(error.message));
  return {reload, async importDraft(draft){if(!mayReplace())return false;await select(null);for(const [key,id] of [['title','promptTitle'],['category','promptCategory'],['content','promptContent']])$(id).value=draft[key]||'';draftTags=draft.tags||'';builder.restore(draft.document_state,true);importedPrompt=true;renderTagOptions();updateBuilderAction();dirty();return true;}};
}

import { renderDocumentMarkdown } from './document-compiler.js';
export const DOCUMENT_TYPES = {project:'建立完整專案', core:'核心指引', memory:'提示詞 Prompt', skill:'技能 Skill', mcp:'MCP'};
export const CREATION_TYPES = {project:'建立完整專案', document:'提示詞文件'};
export const TOPICS = {
  '開發程式':['寫網頁','開發遊戲','開發 app'],
  '撰寫企劃':['撰寫文案','專案企劃'],
  '推廣行銷':['撰寫文案','分析市場','行銷顧問'],
  '其他':[],
};

// Topic IDs include their parent: planning copy and marketing copy are different tasks.
export const TOPIC_GUIDANCE = {
  '開發程式/寫網頁':'網站使用者、主要頁面、操作流程、裝置尺寸、現有技術與驗收方式',
  '開發程式/開發遊戲':'目標玩家、遊戲平台、核心玩法、操作、勝負條件與效能限制',
  '開發程式/開發 app':'使用者情境、主要流程、作業系統、資料儲存、權限與離線需求',
  '撰寫企劃/撰寫文案':'文件讀者、溝通目的、已確認素材、段落結構、語氣與篇幅',
  '撰寫企劃/專案企劃':'問題、目標、範圍、交付物、時程、預算、風險與驗收指標',
  '推廣行銷/撰寫文案':'品牌、受眾、發布平台、已確認賣點、行動呼籲與禁止宣稱',
  '推廣行銷/分析市場':'研究問題、地區、期間、受眾、競爭對象、來源與證據限制',
  '推廣行銷/行銷顧問':'商業目標、現況數據、渠道、預算、可用資源與成效衡量',
};
export const LEGACY_FIELDS = {
  core:[
    {id:'role',label:'舊版對象與情境',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'task',label:'舊版目標與範圍',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'ideas',label:'舊版限制與注意事項',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'purpose',label:'專案目標與範圍',question:'希望 AI 協助完成什麼？哪些工作不在這次範圍？'},
    {id:'rules',label:'固定規則與禁止事項',question:'每次工作都必須遵守什麼？哪些修改或宣稱不能做？'},
    {id:'workflow',label:'協作與確認流程',question:'AI 應先做什麼？遇到資料不足或重大變更時要如何確認？'},
    {id:'verification',label:'完成與驗收方式',question:'你會用哪些結果、測試或數據判斷工作完成？'},
  ],
  memory:[
    {id:'status',label:'舊版專案進度',question:'舊版背景內容，請確認是否適用於這次任務。'},
    {id:'sources',label:'舊版資料來源',question:'舊版背景內容，請確認是否仍有效。'},
    {id:'role',label:'舊版對象與情境',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'task',label:'舊版目標與進度',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'ideas',label:'舊版限制與注意事項',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'background',label:'背景與已確認事實',question:'有哪些真實背景、產品或服務資訊需要 AI 記住？'},
    {id:'audience',label:'使用對象與需求',question:'服務誰？他們目前遇到什麼問題或需求？'},
    {id:'preferences',label:'語氣與工作偏好',question:'喜歡什麼語氣、篇幅、格式或工作方式？'},
    {id:'decisions',label:'既有決策與待確認事項',question:'哪些事情已決定？哪些仍未知、不能當成事實？'},
  ],
  skill:[
    {id:'role',label:'舊版適用對象',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'task',label:'舊版操作步驟',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'ideas',label:'舊版限制與注意事項',question:'這是舊版模板留下的內容，請確認是否仍要保留。'},
    {id:'trigger',label:'用途與使用時機',question:'這項技能負責什麼？什麼情況該用、什麼情況不該用？'},
    {id:'inputs',label:'需要提供的資料',question:'執行前需要使用者提供哪些資料？缺少時如何處理？'},
    {id:'steps',label:'執行步驟',question:'請描述從開始到完成的步驟，以及需要停下來確認的地方。'},
    {id:'output',label:'輸出格式與驗收',question:'最終交付什麼格式？如何檢查是否符合要求？'},
  ],
};

const REMOVED_PROFILE_FIELDS = {
  core:new Set(['role','task','ideas']),
  memory:new Set(['role','task','ideas']),
  skill:new Set(['role','task','ideas']),
};
const BASE_ONLY_PROFILE_FIELDS = {
  skill:new Set(['inputs','output']),
};

let catalog=null;
export function configureDocumentProfiles(value) {
  if(value?.version!==2||!value.profiles?.['']?.core||!Array.isArray(value.project_intake)||!Array.isArray(value.mcp))throw Error('文件題庫格式不正確');
  catalog=value;
}
export function profileKey(major='', minors=[]) { return minors[0]?`${major}/${minors[0]}`:major; }
export function documentProfile(type,major='',minors=[]) {
  if(!catalog)throw Error('文件題庫尚未載入');
  if(type==='mcp')return catalog.mcp;
  const keys=[''];
  if(major){if(!catalog.profiles[major])throw Error('找不到對應文件分類');keys.push(major);}
  if(minors[0]){const leaf=`${major}/${minors[0]}`;if(!catalog.profiles[leaf])throw Error('找不到對應文件分類');keys.push(leaf);}
  const merged=[],positions=new Map();
  keys.forEach(key=>(catalog.profiles[key]?.[type]||[]).forEach(field=>{
    if(REMOVED_PROFILE_FIELDS[type]?.has(field.id))return;
    if(key&&BASE_ONLY_PROFILE_FIELDS[type]?.has(field.id))return;
    if(positions.has(field.id)){
      const current=merged[positions.get(field.id)],layout={group:current.group,section:current.section,label:current.label};
      Object.assign(current,field,layout);
    }
    else {positions.set(field.id,merged.length);merged.push({...field});}
  }));
  if(!merged.length)throw Error('找不到對應文件分類');
  return merged;
}
export function profileNote(type) { return catalog?.notes?.[type]||''; }
export function projectIntake() { return catalog?.project_intake||[]; }
export function fieldsFor(type, fields={},major='',minors=[]) {
  const schema=documentProfile(type,major,minors), ids=new Set(schema.map(field=>field.id));
  return [...schema,...(LEGACY_FIELDS[type]||[]).filter(field=>!ids.has(field.id)&&fields[field.id]?.trim())
    .map(field=>({...field,group:'舊版補充',section:'舊版保留內容',example:'原有答案會保留，不會自動轉成新題目的事實。'}))];
}
export function topicContext(major, minors) {
  return minors.map(minor=>TOPIC_GUIDANCE[`${major}/${minor}`]).filter(Boolean).join('；');
}
export function compileDocument(type, title, fields, tags, skillName='project-workflow', customSchema=null, context={}) {
  const parts=(tags||'').split(','), major=TOPICS[parts[0]]?parts[0]:'', minor=parts.find(part=>part.startsWith(major+'/'))?.slice(major.length+1);
  const schema=Array.isArray(customSchema)&&customSchema.length?customSchema:fieldsFor(type,fields,major,minor?[minor]:[]);
  return renderDocumentMarkdown({type, title, fields, tags, skillName, schema, context, intake:projectIntake()});
}

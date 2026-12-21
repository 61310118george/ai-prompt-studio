// Pure Markdown output. No DOM, network or draft-state mutation.
function validateAnswers(title, fields, schema, context) {
  if (!title.trim()) throw Error('請先填寫標題。');
  const hasAnswers = schema.some(field => fields[field.id]?.trim());
  const hasSharedAnswers = Object.values(context.common || {}).some(value => value?.trim());
  if (!hasAnswers && !hasSharedAnswers && !context.additionalContext?.trim()) {
    throw Error('請先回答需求問題，或使用 AI 輔助撰寫。');
  }
}

function skillFrontmatter(skillName, fields) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName) || skillName.length > 64) {
    throw Error('技能識別名稱限 1–64 字的小寫英數與單一連字號。');
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(skillName)) {
    throw Error('技能識別名稱不可使用 Windows 保留名稱。');
  }
  if (!fields.trigger?.trim() || !(fields.task || fields.steps)?.trim()) {
    throw Error('技能必須填寫「用途與觸發時機」和「可重複的操作步驟」。');
  }
  if (fields.trigger.trim().length > 1024) {
    throw Error('技能用途與觸發時機請保持在 1,024 字以內。');
  }
  return `---\nname: ${JSON.stringify(skillName)}\ndescription: ${JSON.stringify(fields.trigger.trim())}\n---\n\n`;
}

function answerSections(schema, fields) {
  const sections = new Map();
  for (const field of schema) {
    if (!sections.has(field.section)) sections.set(field.section, []);
    const text = fields[field.id]?.trim() || '[待確認]';
    sections.get(field.section).push(`### ${field.label}\n\n${text}`);
  }
  return [...sections]
    .map(([heading, items]) => `## ${heading}\n\n${items.join('\n\n')}`)
    .join('\n\n');
}

function sharedSection(type, context, intake) {
  if (context.project && type !== 'core') {
    const path = type === 'skill' ? '../../../AGENTS.md' : 'AGENTS.md';
    return `## 共用設定\n\n使用前先閱讀 [專案核心文件](${path})，沿用角色、對象、目標與限制；找不到時請使用者提供。\n\n`;
  }
  const answers = intake
    .filter(field => context.common?.[field.id]?.trim())
    .map(field => `### ${field.label}\n\n${context.common[field.id].trim()}`);
  if (context.additionalContext?.trim()) {
    answers.push(`### 補充資訊\n\n${context.additionalContext.trim()}`);
  }
  if (!answers.length) return '';
  return `## ${context.project ? '專案共用設定' : '基本資訊'}\n\n${answers.join('\n\n')}\n\n`;
}

export function renderDocumentMarkdown({type, title, fields, tags, skillName, schema, context, intake}) {
  validateAnswers(title, fields, schema, context);
  const prefix = type === 'skill' ? skillFrontmatter(skillName, fields) : '';
  const introduction = type === 'mcp'
    ? '此文件是 MCP Server 的實作藍圖。MCP 負責連接 AI 與外部資料／功能，不會取代提示詞；輸出專案中的 server.py 是可執行起點，第三方服務邏輯仍須依此藍圖實作與測試。\n\n'
    : '';
  const shared = sharedSection(type, context, intake);
  const body = answerSections(schema, fields);
  return `${prefix}# ${title.trim()}\n\n${introduction}${tags ? `用途：${tags}\n\n` : ''}${shared}${body}\n`;
}

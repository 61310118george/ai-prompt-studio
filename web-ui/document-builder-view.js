// Static form shell. Keep IDs and classes stable for event bindings and layout.
export function documentBuilderMarkup() {
  return `<fieldset id="documentCreationTabs" class="document-type-tabs creation-type-tabs" aria-label="建立方式"></fieldset>
    <fieldset id="documentTypeTabs" class="document-type-tabs document-subtype-tabs" aria-label="提示詞文件類型" hidden></fieldset>
    <p id="documentPurpose" class="document-purpose" hidden></p>
    <div id="documentFormArea" hidden>
    <fieldset class="prompt-tag-field" aria-describedby="documentTopicHint"><legend>1. 先選主題與標籤</legend>
      <div class="document-topic-choice"><strong>主題</strong><div id="documentTopics" class="prompt-tag-options"></div></div>
      <div id="documentSubtopicGroup" class="document-topic-choice document-subtopics" hidden><strong>標籤</strong><div id="promptTagOptions" class="prompt-tag-options"></div></div>
      <p id="documentTopicHint" class="document-topic-hint" role="status">請先選擇一個主題。</p>
    </fieldset>
    <div id="documentQuestionArea" hidden>
      <div class="document-section-heading document-answer-heading"><div><h4>2. 填寫內容</h4><p>以下問題已依文件用途、主題與標籤調整；不知道的內容可以填「待確認」。</p></div></div>
      <section id="projectIntake" class="project-intake" hidden><div class="document-section-heading"><div><h4 id="projectIntakeTitle">三份文件共同資訊</h4><p id="projectIntakeDescription">先填寫基本資訊，AI 可再依內容詢問細節。</p></div></div><div id="projectIntakeFields" class="project-intake-grid"></div></section>
      <label class="document-additional-context">你想讓 AI 知道的事情<span class="field-help">（非必填；建議使用條列式）</span><textarea id="documentAdditionalContext" rows="5" maxlength="6000" placeholder="- 還有哪些重要背景？&#10;- 有沒有不能忽略的限制？&#10;- AI 還沒問到但必須知道什麼？"></textarea></label>
      <p class="field-help document-ai-disclosure">點擊後會將標題、標籤、共用資訊與上述補充傳送至 Gemini，直接產生專屬問題；不傳送其他文件。可能產生 API 費用，請勿填入個資、密碼或金鑰。</p>
      <button type="button" class="button secondary document-write-button" id="documentAiWrite" disabled>AI 輔助撰寫</button><p id="documentAiMessage" role="status"></p>
      <div id="documentQuestionLoading" class="document-question-loading" role="status" hidden><span class="document-loading-dot" aria-hidden="true"></span><div><strong>AI 正在設計專屬問題</strong><p>完成後會直接顯示新的問題，請稍候。</p></div></div>
      <section id="documentStageArea" class="document-stage-area" hidden>
        <div class="document-section-heading"><div><h4>3. 分別完成三份文件</h4><p>共用資訊只需填一次；下方會依核心指引、提示詞與 Skill 的用途詢問不同問題。</p></div></div>
        <nav id="documentSteps" class="document-steps" aria-label="專案文件進度"></nav>
      </section>
      <div id="documentGeneratedArea">
        <div id="documentFields" class="document-fields"></div>
        <div id="documentStepActions" class="inline-actions" hidden><button type="button" class="button secondary" id="documentPrevious">上一步</button><button type="button" class="button primary" id="documentNext">完成並繼續</button></div>
      </div>
    </div>
    </div>`;
}

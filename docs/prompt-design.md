# 三種文件與共用資訊

查核日期：2026-12-18。以下區分官方機制與本 App 的設計選擇。

## 官方依據

- [OpenAI：AGENTS.md](https://developers.openai.com/codex/guides/agents-md)：Codex 依作用範圍載入指引；同資料夾的任意 Markdown 不會全部自動載入。
- [OpenAI：Agent Skills](https://developers.openai.com/codex/skills)：Skill 以 name、description 描述能力與適用時機，完整指令按需載入；正文可描述流程與參考資源。
- [OpenAI：Prompt engineering](https://developers.openai.com/api/docs/guides/prompt-engineering)：提示詞可組織為 Identity、Instructions、Examples、Context，並提供任務需要的情境。

## App 的設計選擇

所有主題及三種文件皆顯示六項基本資訊：協助角色（選填）、成果對象、最終目標、重要內容、參考範例、限制。角色寫專長與工作角度即可，不要求空泛的專家人設。另保留自由補充欄位。這是本 App 的表單設計，不是官方規定的固定六題。

完整專案只填一次。共用答案與自由補充寫入根目錄 AGENTS.md；PROMPT.md 與 .agents/skills/<name>/SKILL.md 明確引用核心文件，缺檔時要求使用者提供。只有讀取該文件、且工具支援此使用方式時，引用才有作用。若想拿到其他專案獨立使用，請使用單份文件模式。

單份文件會把已填基本資訊與補充直接寫入文件，不依賴旁邊存在 AGENTS.md。空白欄位不捏造內容；角色可以留白。

| 文件 | 專屬問題 | 輸出 |
| --- | --- | --- |
| 核心指引 | 工作環境、固定規則、授權邊界、通用檢查 | AGENTS.md |
| 提示詞 Prompt | 本次任務、輸入資料、交付格式、完成條件、缺漏處理 | PROMPT.md |
| 技能 Skill | 使用時機、輸入與工具、步驟、輸出、例外及範例 | SKILL.md |

PROMPT.md 是本 App 的命名慣例，不是 Codex 自動執行的特殊檔名。必須貼上內容或明確要求 AI 讀取；核心文件索引也不要求 AI 自動執行其中任務。

## 程式閱讀入口

- `resources/document_templates/project_intake.json`：六項基本資訊。
- `resources/document_templates/profiles/`：三種文件及主題模板。
- `resources/ai_prompts/document-builder.md`：AI 設計專屬問題、修正欄位的指令。
- `web-ui/document-catalog.js`：題庫合併與舊欄位相容。
- `web-ui/document-compiler.js`：本機 Markdown 編譯、共用資訊或引用。
- `web-ui/document-builder.js`：表單、草稿與依序完成流程。
- `src/ai_memory_app/services/document_project.py`：三份文件的輸出位置與索引。

內部鍵 `memory` 保留以相容既有草稿，對外意義已改為任務提示詞。舊背景答案會顯示為保留內容，不會自動轉成新的任務事實。舊版完成狀態會取消，須重新確認輸出；既有專案檔案不會被自動改名或覆寫。

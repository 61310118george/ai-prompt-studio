# 固定文件題目模板

這個資料夾是「既有主題／標籤」的固定題庫來源。選好標籤後，App 會立即載入這些題目，不需要 Gemini。

只有選擇「其他」時，畫面會強制先使用 AI 產生專屬問題。既有標籤旁的「AI 輔助撰寫（選填）」只有在使用者主動點擊後，才會以 AI 題目取代目前固定題目。

## 檔案

- `catalog.json`：版本、文件用途說明、來源，以及 profile 載入順序。
- `project_intake.json`：各種文件都可填寫的六個簡短問題，畫面以單欄表單呈現。
- `mcp.json`：開發者模式的 MCP 固定題目。
- `profiles/base.json`：核心指引、提示詞 Prompt、Skill 的共用骨架。
- `profiles/development.json`：開發程式及其標籤。
- `profiles/planning.json`：撰寫企劃及其標籤。
- `profiles/marketing.json`：推廣行銷及其標籤。
- `profiles/other.json`：「其他」的 AI 參考骨架；不會在 AI 產生問題前直接顯示。

## 欄位規則

- `id`：同一文件中的穩定欄位識別碼，也是分層覆寫依據。
- `group`：畫面上的問題群組標題。
- `section`：輸出 Markdown 的 H2。
- `label`：欄位名稱與輸出 Markdown 的 H3。
- `question`：使用者實際看到的問題。
- `example`：只供模板與 AI 參考，不會自動當成使用者答案。
- `required`、`maxLength`：欄位限制。
- `placeholder`、`rows`：簡短範例與輸入框初始高度。

新增 profile 檔後，必須把相對路徑加入 `catalog.json` 的 `profile_files`。同一 profile key 不可出現在兩個檔案；載入器會拒絕重複內容。

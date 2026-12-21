# AI Prompt Studio 最新程式閱讀方式

本文件對應目前尚未發佈的本機開發版。建議先理解一條完整資料流，再依需要深入個別模組。

## 1. 先看啟動與桌面橋接

1. `run_app.py`：桌面程式入口。
2. `src/ai_memory_app/app.py`：建立 pywebview 視窗、初始化資料庫、執行打包自測。
3. `src/ai_memory_app/services/desktop_api.py`：JavaScript 呼叫 Python 的統一橋接層。
4. `web-ui/app.js`：載入各頁面模組與啟動前端。

先記住分工：畫面與即時狀態在 `web-ui/`，本機檔案、SQLite、AI 呼叫與驗證在 `src/ai_memory_app/`。

## 2. 閱讀提示詞文件建立主流程

依序閱讀：

1. `web-ui/prompt-workspace.js`：提示詞工作台外框、範本庫、儲存、匯入與輸出。
2. `web-ui/document-builder.js`：建立方式、主題／標籤、三份文件步驟、完成勾選與草稿狀態。
3. `web-ui/document-builder-view.js`：靜態表單 HTML；不讀寫草稿、不呼叫 AI。
4. `web-ui/document-catalog.js`：合併題庫與相容舊欄位；選好 schema 後交給 `document-compiler.js`。
5. `web-ui/document-compiler.js`：純函式驗證並輸出 Markdown；不操作 DOM、不連網、不修改草稿。
6. `resources/document_templates/README.md`：題庫拆分與欄位規則。
7. `src/ai_memory_app/services/document_profiles.py`：把資料夾內的模板組裝成前端使用的 catalog。

### 既有標籤資料流

```text
選擇主題與標籤
→ document-builder.js
→ document-catalog.js 的 fieldsFor()
→ base profile + 大分類 profile + 小分類 profile
→ 立即顯示固定題目
→ compileDocument() 產生 Markdown
```

這條流程不需要 Gemini。「AI 輔助撰寫（選填）」只有在使用者點擊後才進入下一節的 AI 流程。

### 「其他」資料流

```text
選擇「其他」
→ 顯示共用資訊與「你想讓 AI 知道的事情」
→ 固定文件題目區保持隱藏
→ 使用者點擊「AI 輔助撰寫（必要）」
→ AI 回傳題目後才顯示文件分頁與問題
```

## 3. 閱讀 AI 動態問題流程

1. `web-ui/document-ai.js`：直接要求產生動態題目，以及單欄 AI 修正 popup。
   `web-ui/document-ai-request.js` 負責純資料組裝；畫面控制器負責等待、取消、過期結果及套用。
2. `src/ai_memory_app/services/desktop_api.py`：`generate_document_questions` 橋接方法。
3. `src/ai_memory_app/services/cloud_advisor.py`：組裝 Gemini request 與解析回應。
4. `resources/ai_prompts/document-builder.md`：開發者可直接修改的 AI 指令。
5. `src/ai_memory_app/services/document_assistance.py`：輸入長度、安全檢查與 AI schema 驗證。

主要動態題目資料流：

```text
document-builder.js snapshot
→ document-ai.js
→ desktop_api.py
→ cloud_advisor.py
→ resources/ai_prompts/document-builder.md
→ Gemini
→ document_assistance.py 驗證
→ document-builder.js 以 aiSchema 取代目前固定題目
```

產生題目時送出 `common`（六項答案）及 `additional_context`。後端依本機題庫補上可信的題目與標籤，轉為 `shared_answers` 傳給 Gemini；不再重複傳一份相同的文字情境，減少 token。舊客戶端仍可用 `project_context`。

AI 指令要求沿用角色與已答資訊，不得換句話重問。後端會拒絕與已答共用題目／標籤相同的問題，以及同一份或跨文件重複的問題（忽略空白、大小寫、全半形與標點）。不同措辭的語意重複仍依賴模型遵守指令，不能宣稱程式已完全理解語意。拒絕回應時不套用、不自動多花一次 API 費用。

## 4. 閱讀完成、儲存與輸出

- `web-ui/document-builder.js`：只有「完成並繼續」會設定 `completed=true`；返回已完成文件會取消該文件勾選並重新鎖定後續步驟。
- `src/ai_memory_app/services/document_project.py`：草稿 schema、三文件完整性、Skill YAML 與跨平台檔名驗證。
- `src/ai_memory_app/data/prompt_library.py`：提示詞與草稿的 SQLite 儲存。
- `src/ai_memory_app/platform_paths.py`：macOS 與 Windows 的使用者資料位置。

## 5. 想修改功能時從哪裡開始

- 改固定問題：先修改 `resources/document_templates/profiles/*.json`。
- 改共同六題：修改 `resources/document_templates/project_intake.json`；角色、對象、目標、重要內容、範例與限制適用全部主題。
- 改 AI 如何設計問題：修改 `resources/ai_prompts/document-builder.md` 的 `generate_document_questions`。
- 改「其他」或既有標籤的顯示門檻：修改 `web-ui/document-builder.js` 的 `questionsReady()` 與 `gate()`。
- 改輸出 Markdown 結構：修改 `web-ui/document-compiler.js`；catalog 的 `compileDocument()` 保留為既有呼叫入口。
- 改 Gemini 傳輸或回應契約：修改 `cloud_advisor.py` 與 `document_assistance.py`。

## 6. 驗證順序

```bash
PYTHONPATH=src .venv/bin/python -m pytest -q tests/test_document_profiles.py
PYTHONPATH=src .venv/bin/python -m pytest -q
PYTHONPATH=src .venv/bin/python scripts/smoke_desktop.py
bash scripts/build_macos_app.sh --desktop-only
```

`smoke_desktop.py` 的 Gemini 是離線替身，不會讀取使用者 Key 或消耗 API 額度。macOS 測試不能取代 Windows 11 實機驗證；Windows 發佈前仍需執行 Windows workflow／實機檢查。

## 7. 建議答案

- `resources/ai_prompts/document-builder.md`：產生問題時，同一次請求附帶每題最多三個 `suggestions`（`label`、`text`）；不適合猜測的事實可不提供選項。
- `document_assistance.py` 的 `answer_suggestions()`：限制數量、長度與重複值，支援舊稿沒有建議答案的情況。
- `web-ui/answer-suggestions.js`：處理直接填入、手動內容確認、追加、復原；點擊不呼叫 AI。
- `document-builder.js`：把選取結果送入原本欄位更新流程，取消完成勾選並標示預覽待更新。

建議答案隨草稿保存；復原歷史僅保留於本次編輯階段，重新開啟或切換主題後不保留。既有 AI 題目沒有建議時仍正常顯示，須重新產生問題才會取得新建議；請先儲存舊稿。未選取的建議不進入 Markdown。

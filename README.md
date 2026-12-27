# AskPage (頁問) 擴充功能

使用 Gemini、OpenAI、Azure OpenAI、Anthropic、DeepSeek、OpenRouter、Groq、Mistral、Meta AI、Ollama 或 OpenAI Compatible API 詢問關於目前頁面的問題。支援 **Chrome**、**Microsoft Edge** 與 **macOS Safari**（共用核心架構），讓您可以快速與頁面內容互動，支援多種 AI 提供者。

## ✨ 功能特色

- 🤖 **多 AI 提供者支援** - 整合 Google Gemini、OpenAI、Azure OpenAI、Anthropic、DeepSeek、OpenRouter、Groq、Mistral、Meta AI、Ollama Local、Ollama Cloud 與 OpenAI Compatible，可自由切換
- **Gemini Google Search Grounding** - Gemini 提供者設定可選啟用 Google Search Grounding（預設關閉）；啟用後詢問模式與 Gemini 3 代理模式可使用網路搜尋（代理模式可同時使用頁面工具），勾選時會顯示免費方案不支援的警示
- **Anthropic 原生 Web Search** - Anthropic 提供者設定可選啟用原生 Web search（預設關閉）；由 Anthropic 伺服器執行搜尋並回傳附來源的回答，詢問模式與代理模式皆可使用，代理模式可同時呼叫頁面工具
- **完整詢問上下文** - 詢問模式會建立近似無障礙樹並固定第一問的頁面快照，完整保留後續文字、圖片與多輪對話
- 💬 **多輪對話脈絡延續** - 追問時會自動帶入前文，切換不同 AI Provider 也能延續同一段對話
- 🗂️ **依網域保存對話紀錄** - 詢問與代理模式的完整對話（含工具呼叫軌跡、推理摘要與截圖）依網域保存在本機，重新整理頁面後自動還原，直到您清除對話；在標題列「🧹 清除」按右鍵可匯出／匯入 JSON
- 🛠️ **單頁面 Tool Calling** - 模型可直接讀取頁面標題、選取範圍、表單欄位，並可填表、點擊元素、替換部分 DOM、執行 JavaScript
- 🧭 **豐富頁面 metadata 讀取** - 代理模式可抓取 title、URL、SEO metadata、OpenGraph、Twitter Card、canonical/alternate links、JSON-LD 與頁面統計作為上下文
- 🌊 **依 Provider 支援的串流回應** - 詢問模式與代理模式都會即時顯示可取得的 reasoning / thinking 文字與回答內容，減少等待空白感
- 📸 **截圖與畫面標注** - 按輸入框的「📷 截圖」可附帶目前可視範圍，也可先標注 DOM 元素或手繪線條，讓模型更精準理解目標區域；截圖只套用在當次提問
- 🖼️ **手動附圖上下文** - 在代理模式下，可直接貼上或拖曳最多 4 張圖片到提問框，縮圖會顯示在輸入框內頂端，支援 hover 放大與點擊開新頁籤看原圖
- 🟠 **代理模式網頁背光提示** - 代理模式從送出問題到回覆完成期間，網頁四周會顯示琥珀色背光動畫，讓您一眼就能看出 AskPage 正在頁面上工作；可在設定頁「進階設定」分頁關閉，並遵循系統減少動態效果偏好
- 🌀 **代理執行中指示器** - 只有每頁第一次代理提問可能自動縮小對話框。縮小後會顯示旋轉小圓鈕，讓您繼續操作網頁。圓鈕可拖曳並記住位置，若記住的位置已不在視窗內會回到右下角
- 🔐 **加密安全儲存** - API 金鑰使用 AES-256-GCM 加密保護
- 🎯 **智慧模型選擇** - 支援 Gemini 全系列模型、多種 OpenAI 模型和 Azure OpenAI 部署
- 📝 支援選取文字進行針對性提問
- 支援用[快速鍵](#快速鍵)開關對話框、切換代理與詢問模式、切換 AI 提供者或清除對話
- 🎨 黑藍高對比的深色對話與偏好設定介面，搭配武打意象品牌圖示，標題列會即時顯示目前使用的 AI 提供者與模型
- ⚡ 技能系統 - 新增、編輯、刪除個人專屬技能
- 📚 技能快速提示 - 內建與自訂技能的自動完成功能
- 💾 提問歷史記錄

## 🚀 安裝方式

### 從 Chrome Web Store 安裝 (推薦)

你現在已經可以直接從 Chrome Web Store 安裝 [頁問 AskPage](https://chromewebstore.google.com/detail/lehmnfefdojedijepclonkbajnjonnji) 擴充功能。

這個擴充套件預設會綁定 `Ctrl+Shift+Y` 快速鍵，你可以在任意網頁按下這個快速鍵以啟用「頁問」的對話框，並對目前網頁詢問任何問題。

如果你按下 `Ctrl+Shift+Y` 無法啟動對話框的話，那就代表這個 `Ctrl+Shift+Y` 快速鍵可能與其他 Chrome 擴充套件的快速鍵衝突，你要開啟 `chrome://extensions/shortcuts` 頁面，並手動重新指派你希望設定的快速鍵。

### 手動安裝與從原始碼建置（Chrome / MS Edge / Safari）

#### 使用 Release 套件安裝
1. 下載最新的 [Release](https://github.com/doggy8088/ask-page-extension/releases)，依瀏覽器挑選對應檔案：
   - Chrome：`AskPageExtension-chrome_v*.zip`
   - Microsoft Edge：`AskPageExtension-edge_v*.zip`
2. 解壓縮 ZIP 檔案
3. **Chrome** 前往 `chrome://extensions/`、**MS Edge** 前往 `edge://extensions/`
4. 開啟「開發人員模式 / 開發者模式」
5. 點擊「載入未封裝項目」並選擇解壓縮後的資料夾

#### 從原始碼建置各瀏覽器版本

```bash
npm install
npm run build        # 檢查 ESLint 並輸出至 dist/chrome、dist/edge、dist/safari
npm run package      # 同步產出三平台 ZIP 套件於 dist/
```

- **Chrome**：載入 `dist/chrome/`
- **MS Edge**：載入 `dist/edge/`
- **macOS Safari**：
  1. 執行 `npm run build:safari`
  2. 開啟 `platforms/safari/xcode/AskPage/AskPage.xcodeproj` 並在 Xcode 中建置執行 **AskPage** App
  3. 若執行未簽署開發版本，請在 Safari 勾選「開發」→「允許未簽署的延伸功能」，再到 Safari「設定 → 延伸功能」啟用 **AskPage**，並點擊 **「永遠允許於每個網站…」(Always Allow on Every Website…)**，以免跨網域呼叫 AI API（例如 Ollama Cloud、Gemini、Anthropic）時被 Safari 權限阻擋

> [!NOTE]
> Safari 擴充功能環境不支援 Chrome 的 `userScripts` API，因此 Agent 模式的 `run_js` 在 Safari 上會安全降級並提示不支援；其餘問答、頁面摘要、Page Tools 與多 Provider 串流等功能皆可在三平台正常使用。

## 📖 使用指南

### 基本使用

1. 在任何網頁上點擊擴充功能圖示或使用快速鍵 `Ctrl+Shift+Y` 開啟對話框
2. 在對話框中輸入您的問題；若已切換到代理模式，也可貼上或拖曳圖片作為上下文；啟用截圖後也可使用「標注畫面」
3. 按下 Enter 或點擊 Ask 按鈕獲得 AI 回答

### 代理模式的對話框何時會縮小

每次載入網頁後，頁問只在第一次代理提問時決定是否自動縮小對話框。

- **先送出一般提示詞或自訂技能**。對話框預設會縮成小圓鈕。點擊圓鈕或擴充功能圖示可立即展開，任務結束時也會自動還原。
- **先執行 `/summary` 或 `/learn`**。這兩個內建技能也算第一次提問，但對話框會保持開啟。即使看完回覆後點空白處關閉對話框，再從擴充功能圖示開啟，接著提問也不會自動縮小。
- **後續提問一律保持展開**。執行中追加指示或清除對話都不會重設。各分頁獨立計算，重新整理網頁後才會重新計算。
- 如要一直保持開啟，請到「進階設定」的「介面提示效果」取消勾選「代理模式下，首次送出提示詞時自動縮小對話框」。任務執行中仍可點擊擴充功能圖示手動縮小或展開。

### 選取文字提問

1. 在網頁上選取您想詢問的文字內容
2. 開啟對話框
3. 直接提問，AI 會專注於您選取的內容

### 在代理模式貼上 / 拖曳圖片作為上下文

1. 開啟 AskPage 對話框後，若標題列顯示「詢問」，點擊該按鈕或按 `Alt+M`（macOS 為 `Control+Shift+M`）切換到代理模式
2. 直接按 `Ctrl+V`（macOS 為 `Cmd+V`）貼上剪貼簿圖片、把圖片拖曳到輸入框，或按輸入框左下角的 📎 選取圖片
3. AskPage 會把圖片顯示在輸入框內頂端的縮圖列，送出鍵旁會顯示目前張數，單次提問最多可附加 4 張
4. 滑鼠移到縮圖上可放大預覽，點擊縮圖可在新頁籤開啟原圖；若貼錯，也可以先移除再送出
5. 送出提問後，這些圖片會和文字問題一起傳給目前選擇的 AI 提供者

> [!NOTE]
> 詢問模式不接受手動貼上、拖曳或 📎 附圖，操作時輸入框下方會提示先切換到代理模式。截圖與畫面標注在兩種模式都能使用。

### Tool calling 使用方式

當您直接下達需要操作頁面的自然語言指令時，AskPage 會讓支援的模型自動呼叫頁面工具。例如：

- `幫我翻譯選取範圍`：模型可先讀取目前選取內容，再把翻譯結果回填到選取範圍
- `幫我將所有欄位寫入假資料`：模型可先檢查表單欄位，再逐一填入假資料
- `幫我點擊送出按鈕`：模型可直接呼叫 `run_js` 尋找並點擊目標元素
- `這個頁面的版面有沒有跑掉？`：模型可自行呼叫 `take_screenshot` 查看畫面，再回答您的問題
- `幫我執行一段 JavaScript 找出所有必填欄位`：模型可直接呼叫 `run_js` 在目前頁面主世界執行程式碼

目前內建的頁面工具包括：

- `inspect_selection`
- `get_page_metadata`
- `inspect_form_fields`
- `fill_form_fields`
- `take_screenshot`
- `run_js`

> [!IMPORTANT]
> 在代理模式中，模型可自行決定擷取目前畫面、整頁、指定元素或捲動區，截圖會傳送給您選擇的 AI 供應商。詢問模式不提供這個工具，但送出提問時仍會傳送頁面內容。參數與限制請參閱 [TOOLS.md](docs/TOOLS.md)。

> [!NOTE]
> 頁面工具可由 Gemini、OpenAI、Azure OpenAI、Anthropic 與 OpenAI Compatible 供應商使用。Anthropic 會把工具定義改寫成 `input_schema`，並在工具回合保留模型的思考區塊，確保擴充思考不會被 API 拒絕。OpenAI 相容端點若不支援 tool calling，會自動退回一般文字模式。
>
> [!NOTE]
> AskPage 會在多步驟工具調用期間以時間軸即時顯示執行過程：開始時以小字標示規劃狀態；每一輪的思考過程預設收合成一行摘要；每個工具的呼叫與回傳合併為同一列，依序呈現執行中、成功、失敗或已中止狀態、結果摘要與耗時。點開該列即可檢視完整的思考內容或參數與結果 JSON。變更型工具會直接執行，若失敗則錯誤會回傳給模型繼續處理。
>
> AskPage 會先依 Provider 與模型的已確認能力選擇串流 API。Gemini、OpenAI、Azure OpenAI、Anthropic、DeepSeek、OpenRouter、Groq、Mistral 與 Ollama 的已支援模型在詢問模式與代理模式都會即時顯示可取得的 reasoning / thinking 文字與最後回答內容；若模型或端點不提供思考文字，仍會串流顯示一般回答。任意 OpenAI Compatible 端點因無法安全推定串流能力，會保留非串流請求。
>
> 完整的 Provider 判定範圍、API 端點、模型清單與限制請參閱[目前串流回應邏輯與 Provider 支援狀態](<docs/目前串流回應邏輯與 Provider 支援狀態.md>)。
>
> 串流輸出期間，對話框會預設跟著最新的 thinking / answer 內容自動捲動到底部；如果您手動捲動對話內容，自動捲動會暫停，直到下一次送出提示才恢復。

> Gemini 使用 Interactions API（`Api-Revision: 2026-05-20`），詢問與代理模式皆啟用可用的思考摘要。對話採 `store: false`，在本機保留並重送完整 thought、內建工具與 function steps，包含原始 signature；`/clear` 會一併清除。Gemini 2.5 改用 `low`／`medium`／`high` 等級，Flash-Lite 另有「模型預設」（省略等級，官方預設 Off）；Gemini 3.8／3.7 Flash 不提供 `minimal`。
>
> `run_js` 現在會透過 `chrome.userScripts.execute(..., { world: 'MAIN' })` 在頁面主世界執行任意 JavaScript（支援 Chrome 與 Microsoft Edge），專門用來處理 GitHub 這類會阻擋 `unsafe-eval` 與 `data:` script 的網站。這項功能需要：
>
> 1. Chrome 135 以上或 Microsoft Edge 135 以上版本（Safari 不支援 `userScripts` API，將安全降級提示）
> 2. 擴充功能已取得網站 `host_permissions`
> 3. 啟用 User Scripts（Chrome 138+ / Edge 138+ 為擴充功能詳細資料頁的 **Allow User Scripts**；較舊版本則需開啟 **開發人員模式**）

### 內建技能

- `/clear` - 一次清除對話與提問紀錄。若要保留提問紀錄，請按一下標題列的「清除」或使用下方快速鍵。
- `/summary` - 總結整個頁面內容（可在設定中自訂提示語，也可在技能管理頁停用；停用後不會出現在 `/` 自動完成與使用說明中，輸入 `/summary` 只會顯示「技能已停用」）
- `/learn` - 讀取這次頁面工作階段的工具呼叫軌跡，請模型找出剛才的錯誤並整理成一份可重用的技能草稿。草稿以卡片顯示，按下「建立技能」才會寫進技能管理，詳見[用 `/learn` 從這次工作階段建立技能](#用-learn-從這次工作階段建立技能)

> [!NOTE]
> 原本的 `/screenshot`、`/agent` 斜線技能已移除，直接輸入會當成一般提問送出。請用標題列的模式切換按鈕或[快速鍵](#快速鍵)切換模式，用輸入框的「截圖」按鈕擷取畫面。

### 對話紀錄保存與匯出／匯入

送出提問後，頁問會把目前網域的完整對話保存在瀏覽器本機（`chrome.storage.local`），重新整理頁面或換到同網域的其他頁面後，再開啟對話框就會看到原本的對話，可以直接接著追問：

- 保存內容包含使用者訊息、回答、工具呼叫軌跡（參數與結果）、推理摘要、截圖與附加圖片，以及上下文壓縮摘要。
- 以完整 hostname 區分網域：`www.example.com`、`example.com`、`a.example.com` 各自獨立，不會互相混用；`file://` 頁面共用一份。
- 紀錄會一直保留，直到您清除對話（標題列「🧹 清除」、`/clear` 或自訂清除快速鍵）。
- 第一次開啟對話框時才讀取保存的紀錄，不影響一般瀏覽的頁面載入。
- 代理任務執行到一半就重新整理、換頁（包含代理自己點擊連結造成的跳轉）或關閉分頁時，已完成的步驟會保留，未完成的工具呼叫顯示為已中止，並附上一則中斷說明；接著追問時，模型會知道上一輪沒有完成。正在串流中的回答文字不會保存。同網域另一個分頁的任務還在執行時，不會被當成中斷。
- 同一網域開多個分頁時共用同一份紀錄：開啟對話框、送出提問、編輯重送、清除或匯入前，會先載入其他分頁的最新紀錄；若因此換成了新的內容，會先提示您確認，再操作一次。
- 同一網域的另一個分頁正在執行任務時，這個分頁的提問、編輯、清除與匯入會先擋下。您可以等它完成，或選擇「在此分頁提問但不保存」：這個分頁改為不保存模式，對話只留在這個分頁，不會覆蓋另一個分頁的紀錄，重新整理後恢復保存。
- 萬一兩個分頁幾乎同時寫入，較晚發現衝突的分頁會自動改為不保存模式並提示，不會覆蓋或復活另一個分頁的紀錄。
- 輸入框裡尚未送出的草稿與 `/learn` 的工具軌跡不會保存。
- 無痕視窗的對話不會保存，也不會讀取一般視窗的紀錄（兩者共用擴充功能的本機儲存空間）；重新整理或關閉分頁後就會消失，需要時可先匯出。

在標題列的「🧹 清除」按鈕上按右鍵，可開啟選單：

- **匯出對話**：把目前網域的完整對話下載成 `askpage-conversation-<hostname>-<時間>.json`。沒有對話時停用。
- **匯入對話**：選擇先前匯出的 JSON 檔，取代目前對話框的全部內容，並保存為目前網域的紀錄。代理任務執行中無法匯入。匯入的內容會經過格式驗證與 HTML 消毒，訊息裡的斜線指令等可點擊的動作也會移除；格式不符的檔案不會改動目前的對話。

> [!WARNING]
> 只匯入您自己匯出或信任來源的對話檔。HTML 會被消毒，但對話檔裡也有畫面上看不到、會直接送給模型的上下文（例如工具回合資料與壓縮摘要），代理模式會依這些內容操作網頁。

設定頁的「匯出設定」不包含各網域的對話紀錄；「重設設定」會清除擴充功能的所有本機資料，包含各網域的對話紀錄。

### 截圖與畫面標注

預設不附帶截圖，也不會記憶任何截圖狀態。需要時按輸入框左下角的「📷 截圖」，會跳出三個選項：

- **直接截圖**：對話框會暫時隱藏並擷取目前可視範圍，截圖以縮圖顯示在輸入框內（左下角有 📷 標記）。
- **標注畫面**：對話框會暫時隱藏，滑鼠移到頁面元素上會顯示明顯框線；您可以點擊選取該 DOM 元素，或按住滑鼠左鍵拖曳畫線標注。完成後，含選取框或手繪線條的畫面會以縮圖加入輸入框（帶 ✏️ 標記）。
- **取消**：關閉選單（也可按 `Esc`）。

截圖只套用在這一次提問，送出後就會清掉；下一題若還需要，再按一次即可。送出後截圖會附加在使用者訊息右上角，滑鼠移到縮圖上可放大預覽，點擊縮圖可在新視窗檢視完整圖片。技能若勾選「附帶截圖」，執行該技能時會自動附帶一張目前畫面的截圖；您已手動附上截圖時就不會再額外擷取。

除了截圖之外，您也可以在 **代理模式** 下手動貼上或拖曳自己的圖片。手動附加的圖片同樣會送給 Gemini、OpenAI、Azure OpenAI、Anthropic 與 OpenAI Compatible 作為本次提問的視覺上下文。

### 技能

技能採用 [Agent Skills](https://agentskills.io) 開放格式：每個技能就是一份 `SKILL.md`（YAML frontmatter + Markdown 本文）。使用者可以在設定頁面中：

- 新增技能，並設定技能名稱（在對話框輸入 `/技能名稱` 執行，可使用中文，例如：`翻譯`、`解釋`、`重點整理`；設定頁不用輸入 `/`）、描述與本文。Agent Skills 需要的 `name` 由技能名稱自動產生
- 為每個技能選擇調用方式：
  - **自動調用**：系統提示只列出技能的 `name` 與描述，模型判斷問題符合描述時會呼叫唯讀工具 `load_skill` 載入本文再回答；也可以輸入 `/技能名稱` 直接執行。詢問模式與代理模式都有效，詢問模式仍不會開放頁面工具。
  - **僅明確調用**：不會出現在模型的技能清單中，模型也無法載入，只能輸入 `/技能名稱` 執行。
- 在清單上直接切換技能的啟用開關：停用的技能不會出現在模型的技能清單、`/` 自動完成與使用說明中，輸入 `/技能名稱` 只會顯示「技能已停用」
- 匯入其他工具建立的 `SKILL.md`
- 編輯或刪除已建立的技能

升級前建立的技能會自動轉成「僅明確調用」的技能，技能名稱、提示內容、模式與截圖設定都保持不變。格式細節、欄位對照與限制請參閱 [Agent Skills 技能格式說明](docs/AGENT_SKILLS.md)。

> [!TIP]
> 自動調用是否觸發取決於描述寫得好不好。描述請同時寫出「做什麼」與「什麼時候用」，例如：「將文字翻譯成自然的英文。當使用者要求翻譯成英文時使用。」

#### 在對話框執行技能

輸入 `/` 會列出可用的技能，可以用方向鍵選擇：

- **按 Tab 或用滑鼠點選**：只補上技能名稱與一個空白，例如輸入 `/su` 按 Tab 會變成 `/summary `，可以接著輸入補充文字。
  - 技能沒有變數時，補充文字會接在技能提示詞全文的最後面；提示詞不是以換行結尾時，會先補兩個換行。例如 `/summary 重點放在價格`。
  - 技能有變數時，名稱後方會以灰字顯示 `[變數名]` 提示，依序輸入各變數的值，以空白分隔。值中間有空白時用引號包住，最後一個變數會接收剩下的全部文字。例如提示內容 `Restyle ${site} so that ${what}`，輸入 `/stylebot example.com make the header blue` 會得到 `Restyle example.com so that make the header blue`。沒有輸入的變數使用預設值，必填變數沒有值時不會送出，並顯示用法。
- **按 Enter**：直接執行技能；技能有變數時會展開成可填寫的範本（見下方）。

也可以不用選單，直接輸入完整的 `/技能名稱 補充文字` 送出，規則與按 Tab 後相同。灰字的 `[變數名]` 提示只在按 Tab 或點選後出現。

#### 提示內容的變數填空

在提示內容中以 `${變數名}` 即可產生填空欄位。在 `/` 選單選取技能後按 Enter 展開，游標會停在第一個變數上，填寫後按 Tab 跳到下一個變數，全部填完按 Enter 送出。例如提示內容 `Hi, I'm ${name} from ${country:TW}`，執行時會展開成可填寫的範本，`${country:TW}` 的 `TW` 會作為預設值並被選取，可直接覆寫或保留。

- `${變數名}`：產生填空欄位，無預設值。
- `${變數名:預設值}`：產生填空欄位並帶預設值，預設值會被選取供直接覆寫。
- 同名變數會同步填寫，例如 `${name}` 出現多次時，改一個全部一起改。
- 變數名稱會先進行 Unicode NFC 正規化，因此 `é` 與由 `e` 加組合重音構成的等價形式會視為同一個變數。
- 同名變數最多只能有一組預設值，若兩個同名變數設了不同的預設值，儲存時會擋下。
- 變數內容以第一個 `}` 關閉，其餘的 `}` 視為字面文字；變數名與預設值以第一個 `:` 分隔，其餘的 `:` 屬於預設值的一部分。
- 編輯技能時可勾選「展開提示詞時顯示變數名稱」：預設不勾選時，尚未填寫的變數只會以變數名稱本身作為暫時提示顯示，一旦輸入內容提示就會消失；勾選後則維持「變數名稱：」的標籤持續顯示。此設定同時適用於內建的 `/summary` 提示編輯。

#### 用 `/learn` 從這次工作階段建立技能

代理任務跑完一輪後，常會發現模型重複踩同一個坑（元素定位方式不對、欄位填錯、忘了先讀頁面）。輸入 `/learn` 會把**這次頁面工作階段**的工具呼叫軌跡交給模型檢視，整理成一份可重用的技能草稿：

1. 模型先讀取軌跡摘要，必要時再逐頁讀取單一任務的每一筆工具呼叫與結果。
2. 找到具體根據後提出技能草稿；沒有可用素材時會直接說明，不會硬湊。
3. 對話框貼出草稿卡，顯示技能名稱、描述、模式、適用範圍與依據的任務。

草稿卡上有三個動作：

- **建立技能**：寫入技能管理，之後就能用 `/技能名稱` 執行，也會出現在 `/` 自動完成中。
- **在設定頁編輯**：跳到設定頁的技能頁籤自行調整。若同名或同觸發名稱的技能已存在，草稿不會覆蓋既有技能，只會提示衝突。
- **捨棄**：丟掉這份草稿。

也可以在 `/learn` 後面加一句補充，例如 `/learn 專注在表單欄位定位`，把模型的注意力集中在某個面向。

> [!IMPORTANT]
> 模型只會產生草稿，**不會自己建立技能**。AskPage 沒有提供任何「寫入技能管理」的工具給模型，只有您按下「建立技能」才會真的儲存。

工具軌跡只存在內容腳本的記憶體中，刻意不寫入 `chrome.storage.session` 或 `local`：

- 換頁、重新整理、重新載入擴充功能或清除對話（`/clear`、自訂清除快速鍵、標題列「🧹 清除」）之後就消失，`/learn` 會提示目前還沒有可學習的軌跡。
- 有界保存：最多 20 個任務、每個任務 60 筆事件、總量約 120k 字元；額滿時優先保留失敗事件。
- 記錄前會先脫敏（例如 API Key），參數過長會截斷，工具回傳的頁面內容、截圖只記長度不記內容。
- `/learn` 執行時只開放兩個唯讀工具：讀取軌跡與提出草稿。頁面操作、網頁搜尋與技能載入在該回合全部關閉，結束後再回到原本的模式。
- 內嵌訊息編輯（鉛筆圖示改寫既有提問）不支援 `/learn`，但那次呼叫的工具軌跡仍會照常記錄。

#### 內建變數 `${SELECTED_TEXT}`

`${SELECTED_TEXT}` 是系統保留變數，執行技能時會自動替換成開啟對話框當下在頁面選取的文字。它不是填空欄位：技能提示詞只含 `${SELECTED_TEXT}` 時，在 `/` 選單按 Enter 會直接送出替換後的提示詞，不會進入填空流程。例如提示內容 `請解釋 ${SELECTED_TEXT} 這個名詞`，選取 `Hyrum's Law` 後執行，實際送出的是 `請解釋 Hyrum's Law 這個名詞`。

- `${SELECTED_TEXT}`：替換成選取文字。沒有選取文字時，技能會被擋下並顯示提示，請先選取文字並重新開啟對話框。
- `${SELECTED_TEXT:備用文字}`：沒有選取文字時改用備用文字送出，不會被擋下。
- 可以和一般填空變數混用，例如 `把 ${SELECTED_TEXT} 翻譯成 ${lang:英文}`：展開後只有 `lang` 需要填寫，選取文字會直接內嵌在提示詞中。
- 選取文字含有 `${...}` 字樣時會原文送出，不會被當成變數解析。
- 變數名稱區分大小寫，`${selected_text}` 仍是一般填空變數。
- 自訂的 `/summary` 提示詞同樣適用。
- 選取文字仍會照原本方式附在頁面上下文中提供給模型；此變數只是額外讓提示詞可以直接引用它。

### 快速鍵

- `Ctrl+Shift+Y` (Windows/Linux) / `Command+Shift+Y` (Mac) - 開啟 / 關閉對話框
- `Alt+M` (Windows/Linux) / `Control+Shift+M` (macOS) - 切換代理與詢問模式。只在對話框展開時生效，保留輸入焦點和文字草稿。切回詢問模式會移除手動附圖，保留截圖。
- `Ctrl+Shift+S` (Windows/Linux) / `MacCtrl+Shift+S` (Mac) - 切換 AI 提供者
- 清除對話（預設未設定）- 對話框開啟且未最小化時，按一次只清除目前對話，仍可用 ↑、↓ 回溯提問。500 毫秒內連按兩次同一組快速鍵，或在同樣時間內連按兩次「清除」，會一併清除提問紀錄。
- `Escape` - 關閉對話框
- `↑/↓` 方向鍵 - 瀏覽提問歷史

若要重新指派快速鍵，請開啟 Chrome 的 `chrome://extensions/shortcuts` 或 Edge 的 `edge://extensions/shortcuts`，在頁問下方找到「切換代理與詢問模式」或「清除對話」，按下編輯按鈕後輸入新的按鍵組合。

## ⚙️ 設定

### 第一次使用

1. 點擊擴充功能圖示（第一次使用時會先開啟設定頁面完成設定）
2. 在「AI 提供者」頁籤中選擇您偏好的 AI 提供者（包含 Gemini、OpenAI、Azure OpenAI、Anthropic、DeepSeek、OpenRouter、Groq、Mistral、Ollama Local、Ollama Cloud 與 OpenAI Compatible）
3. 輸入對應的 API Key 和相關設定
4. 選擇想要使用的模型或部署
5. 點擊「儲存設定」

### 技能設定

1. 在設定頁面切換到「技能」頁籤
2. 點擊「新增技能」，或點擊「匯入 SKILL.md」匯入既有檔案
3. 輸入技能名稱（不用輸入 `/`，不可包含空白，例如：`翻譯`；之後在對話框輸入 `/翻譯` 執行）
4. 輸入描述（說明技能做什麼、何時使用；自動調用時模型依此判斷是否載入）
5. 選擇調用方式：「自動調用」或「僅明確調用」
6. 輸入提示內容（執行此技能時要傳送給 AI 的提示詞；可在提示中以 `${變數名}` 產生填空，例如 `Hi, I'm ${name} from ${country:TW}`）
7. 點擊「儲存」完成新增
8. 已建立的技能可以隨時切換啟用開關、編輯或刪除

### 取得 API Key

#### Gemini API Key

1. 前往 [Google AI Studio](https://makersuite.google.com/app/apikey)
2. 建立新的 API Key
3. 複製 API Key 並貼到擴充功能設定中

#### OpenAI API Key

1. 前往 [OpenAI Platform](https://platform.openai.com/api-keys)
2. 建立新的 API Key
3. 複製 API Key 並貼到擴充功能設定中

#### Azure OpenAI API Key

1. 前往 [Azure Portal](https://portal.azure.com/)
2. 導航到您的 Azure OpenAI 資源
3. 在「Keys and Endpoint」頁面中取得：
   - API Key (Key 1 或 Key 2)
   - Endpoint URL (例如：`https://your-resource.openai.azure.com`)
4. 在「Model deployments」中查看您的部署名稱
5. 將這些資訊填入擴充功能設定中

#### Ollama Cloud API Key

1. 前往 [Ollama API Keys](https://ollama.com/settings/keys)
2. 建立並複製 API Key
3. 在提供者類型選擇「Ollama Cloud」，貼上 API Key 並勾選要啟用的雲端模型
4. 如需同步最新清單，可點擊「載入最新雲端模型」

#### OpenAI Compatible

1. 準備相容於 OpenAI Chat Completions 的 endpoint（例如支援 `/v1/chat/completions` 的服務）
2. 視服務需求填入 API Key（部分端點可省略）
3. 輸入 endpoint URL 與 model 名稱
4. 儲存設定後即可切換使用
5. 安全注意事項：
   - 遠端 endpoint 必須使用 `https://`；`http://` 僅允許 `localhost` 或私有網路位址（例如本機 Ollama）。
   - API Key 會傳送到您設定的 endpoint。請只匯入來自可信任來源的設定檔，並確認 endpoint 主機正確。
   - Gemini、OpenAI、Anthropic、DeepSeek、OpenRouter、Groq、Mistral、Meta 與 Ollama Cloud 固定使用官方 endpoint；Azure、Ollama（本機）與 OpenAI Compatible 使用您設定的 endpoint。

### 支援的模型

#### Gemini 模型

- gemini-4-carbon
- gemini-4-argon
- gemini-4-hydrogen
- gemini-4-neon
- gemini-3.8-flash
- gemini-3.6-flash
- gemini-3.5-flash-lite
- gemini-3.1-pro-preview
- gemini-3.1-flash-lite
- gemini-2.5-pro
- gemini-2.5-flash
- gemini-2.5-flash-lite
- gemini-flash-lite-latest (預設)
- gemma-4-31b-it
- gemma-4-26b-a4b-it

#### OpenAI 模型

- gpt-6-astra
- gpt-6-sol
- gpt-6-luna
- gpt-5.2
- gpt-5.1
- gpt-5
- gpt-5-chat-latest
- gpt-5-mini
- gpt-5-nano
- gpt-4o
- gpt-4o-mini
- gpt-4.1
- gpt-4.1-mini
- o4-mini
- o3
- o3-mini
- o3-pro

#### Azure OpenAI

- 支援所有 Azure OpenAI 部署的模型
- 需要提供：
  - API Key
  - Endpoint URL (例如：`https://your-resource.openai.azure.com`)
  - Deployment Name (您在 Azure 中建立的部署名稱)
  - API Version (預設：`2024-10-21`)

#### Meta AI

- muse-spark-1.3-contributor
- muse-spark-1.3
- muse-spark-1.2-contributor
- muse-spark-1.2
- muse-spark-1.1

#### Ollama Cloud

- 使用固定端點 `https://ollama.com/v1`
- 需要 Ollama Cloud API Key
- 設定頁內建 11 個精選的 [Ollama Cloud 模型](https://ollama.com/search?c=cloud) ID，支援 Checkbox 複選
- 可透過「載入最新雲端模型」從 Ollama API 更新模型清單

#### OpenAI Compatible

- 支援相容於 OpenAI Chat Completions API 的自訂 endpoint
- 需要提供：
  - Endpoint URL
  - Model 名稱（如端點需要）
  - API Key（部分端點可省略）
- Tool calling 採 best-effort 模式；若端點不支援，AskPage 會退回一般文字對話

支援的 API 版本：

- 2024-10-21
- 2024-12-01-preview
- 2025-01-01-preview
- 2025-02-01-preview
- 2025-03-01-preview
- 2025-04-01-preview

### 提示詞快取與命中率

AskPage 會盡量讓同一個對話重複使用供應商端的提示詞快取，但命中與否取決於供應商：

- **Gemini**：使用 Interactions API 的隱式快取，固定頁面上下文放在歷史前綴。命中數量依 `usage.total_cached_tokens` 顯示；此 API 不支援 explicit `cachedContents`。
- **OpenAI、Azure、OpenRouter、OpenAI 相容端點（含 DeepSeek）**：送出 `prompt_cache_key` 親和鍵，鍵值為「系統提示＋頁面內容＋供應商＋模型」的內容雜湊，同一頁面重新整理後仍沿用同一條路由。供應商若拒收這個欄位，AskPage 會自動拔掉欄位重送一次。
- **Anthropic**：使用 `cache_control` 自動快取。
- 各家快取壽命不同：OpenAI 約 5～10 分鐘、Anthropic 預設 5 分鐘；Gemini 隱式快取由供應商管理，沒有 AskPage 可設定的 TTL。
- 若 endpoint 是會在多個帳號／後端之間輪替的閘道（例如 LiteLLM），相同前綴可能每次落到不同後端，命中率由供應商路由決定，AskPage 無法保證。
- 統計中的「快取」讀數取供應商回報欄位的最大值，避免部分閘道同時回傳 `cached_tokens: 0` 時，把實際命中顯示成 0。

## 🛠️ 開發

### 本機開發環境設定

```bash
# 複製儲存庫
git clone https://github.com/doggy8088/ask-page-extension.git
cd ask-page-extension

# 安裝開發相依套件
npm install

# 執行行程式碼檢查
npm run lint

```

### 建構和測試

```bash
# 進行基本檢查（lint）
npm run build

# 執行行品質檢查
npm test
```

### 偵錯紀錄

在偏好設定的進階設定中啟用偵錯模式，再於發生問題的網頁重現操作。
開啟該網頁的 F12 Console，執行以下指令即可下載 JSON 紀錄：

```js
askpageDebug.download()
```

偵錯模式預設關閉。每個分頁分開記錄，只保留記憶體中的最近 500 筆事件，
序列化紀錄容量上限為 1 MiB；關閉模式或重新整理網頁會清除紀錄。
啟用與關閉設定會套用至已載入新版內容腳本的分頁。

紀錄包含提供者、模型、工具呼叫 ID、輪次、參數結構、結果摘要、工具耗時、
API 回應狀態與錯誤堆疊。不收錄完整對話、網頁文字、圖片、原始工具程式碼、
請求本文或授權標頭。工具程式碼僅記錄長度與 `fetch`、`.json()`、`JSON.parse`
等行為標記；結果中的字串僅保留型別與長度。

紀錄在收集與匯出時遮蔽已知 API Key、常見憑證格式及網址查詢參數與片段。
Console 入口只觸發下載，不向網頁提供讀取紀錄的介面；下載不會上傳任何資料。
此紀錄涵蓋目前分頁的 AskPage 任務，不包含網站的一般 Console 或獨立的背景
服務工作者 Console。更新擴充功能後，須重新載入擴充功能並重新整理測試網頁。

## 📦 CI/CD

本專案包含完整的 CI/CD 自動化流程：

### 自動化功能

- ✅ 程式碼品質檢查 (ESLint)
- ✅ 擴充功能驗證
- ✅ 自動建構套件
- ✅ GitHub Release 發布
- ✅ Chrome Web Store 自動上傳 (可選)

### 發布流程

1. 建立標籤

    ```sh
    git tag v0.9.1 && git push origin v0.9.1
    ```

2. GitHub Actions 自動執行建置和發布

3. 套件自動上傳至 Chrome Web Store (如已設定)

詳細設定請參考 [PUBLISH.md](./PUBLISH.md)

若要重新發佈標籤，可以參考以下 `git` 命令：

```sh
git tag -d v0.9.1 && git push origin :refs/tags/v0.9.1 && git tag v0.9.1 && git push origin v0.9.1
```

## 📄 許可證

MIT License - 詳見 [LICENSE](LICENSE) 檔案

## 🤝 貢獻

歡迎提交 Issue 和 Pull Request！

### 貢獻指南

1. Fork 本儲存庫
2. 建立功能分支 (`git checkout -b feature/amazing-feature`)
3. 提交變更 (`git commit -m 'Add amazing feature'`)
4. 推送到分支 (`git push origin feature/amazing-feature`)
5. 開啟 Pull Request

## 📞 支援

如有問題或建議，請：

- 開啟 [GitHub Issue](https://github.com/doggy8088/ask-page-extension/issues)

## 🔄 更新日誌

查看 [CHANGELOG.md](CHANGELOG.md) 了解版本更新內容。

## 🙏 致謝

- [marked.js](https://marked.js.org/) - Markdown 解析
- [DOMPurify](https://github.com/cure53/DOMPurify) - HTML 清理
- [Google Gemini API](https://ai.google.dev/) - AI 服務
- [OpenAI API](https://platform.openai.com/) - AI 服務
- [Azure OpenAI Service](https://azure.microsoft.com/products/ai-services/openai-service) - AI 服務

---

**⭐ 如果這個專案對您有幫助，請給我們一個 Star！**

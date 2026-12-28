# AskPage 工具清單

本文整理 AskPage 目前程式中**已知且固定存在**的工具與指令，分成兩大類：

1. 使用者可直接在對話框輸入的**斜線指令**
2. 提供給大語言模型多步驟代理使用的**頁面工具**

本文以 `content.js` 與 `settings.js` 的實作為準。

## 一、斜線指令（使用者可直接輸入）

### 1. 內建斜線指令

以下三個指令是程式內建、固定存在的指令（原本的 `/screenshot`、`/agent` 已移除，改用對話框的截圖按鈕與模式切換按鈕）：

| 指令 | 說明 | 是否送到 LLM | 備註 |
| --- | --- | --- | --- |
| `/clear` | 清除提問歷史紀錄 | 否 | 會清掉目前對話狀態、歷史與 `/learn` 的工具軌跡 |
| `/summary` | 總結本頁內容 | 是 | 實際會展開成摘要提示詞送給模型；可在技能管理頁停用 |
| `/learn` | 從這次工作階段學習並建立技能 | 是 | 實際會展開成「檢視軌跡」提示詞送給模型；沒有軌跡時直接回覆、不呼叫模型 |

### 2. 自訂斜線指令

AskPage 也支援使用者在設定頁建立自訂斜線指令。每筆資料包含：

```js
{
    cmd: '/example',
    prompt: '真正送給 AI 的提示內容'
}
```

重點如下：

- 自訂指令名稱不是固定清單，因此**無法在文件中列出所有實例**
- 使用者在對話框輸入自訂指令後，系統會先把它展開成對應的 `prompt`，再送給 LLM
- 若找不到對應命令，系統只會回覆「未知命令」，不會送到 provider

## 二、頁面工具（提供給模型的 tool calling）

以下工具由 `getToolDefinitions()` 定義，提供給 Gemini、OpenAI、Azure OpenAI、OpenAI Compatible 與 Anthropic 使用。  
用途是讓模型在多步驟代理流程中能讀取或操作目前頁面。

> 注意：OpenAI Compatible 採 best-effort 模式，若端點不支援 tool calling，會自動退回一般文字模式。  
> Anthropic 供應商使用 `input_schema` 描述工具，並在 `stop_reason: "tool_use"` 時把 `tool_use` 區塊與 thinking 區塊一起帶回下一輪。

### 工具呼叫輪數與停止條件

設定頁的「工具呼叫輪數上限」限制每次任務向模型往返的輪數。一輪可以要求多筆工具呼叫。例如，模型在同一輪要求搜尋兩個關鍵字，會用掉一輪，產生兩筆工具要求。單次 HTTP 請求的重試不會另計一輪。

- 頁問每輪最多接受 32 筆本機執行的工具要求。超過時中止任務，該輪整批不執行。Chat Completions 串流在辨識到第 33 筆時就會中斷。
- 同一組工具、參數與結果連續出現三次後，若模型又要開始相同操作，頁問會在執行前中止。檢查範圍包含單一操作及最長 32 筆的交替操作。收到使用者追加的指令後會重新判斷。
- Ollama Cloud 的 `web_search` 在同一輪收到相同的查詢和 `max_results` 時，只搜尋一次。跨輪判斷重複搜尋時只比較查詢、結果筆數設定與成敗，避免搜尋排名變動讓循環持續。若服務明確回報每小時額度用完，立即中止。暫時限流仍會重試，重試後仍收到 HTTP 429 就停止。

「執行過程」在尚有未完成或略過的工具時，會顯示已回報結果數與排入數。成功與失敗都算有結果。除錯紀錄的 `task-completion.toolStats` 分別記錄有工具排入的輪數 `rounds`、排入數 `queued`、結果數 `results` 與略過的重複搜尋數 `duplicates`。在排入前被擋下的過大批次另記為 `tool-batch-blocked`。

### 代理模式的頁面上下文與 ref

代理模式預設把頁面轉成「帶 ref 的精簡 Accessibility 快照」放進系統訊息，而不是整包 HTML。每一行格式為 `role "name" [property="value"] eN`：

- 行尾的 `eN`（例如 `e12`）是 **ref**，只有可操作或可定位的節點（連結、按鈕、表單控制項、heading、landmark、table/list 容器）才有；純文字行沒有。
- `[collapsed="…"]` 表示該 landmark、區段或重複清單為了節省 Token 被折疊，可用 `read_page` 帶該 ref 展開。
- 連結 URL 預設不在快照中，需要時對該連結 ref 呼叫 `read_page`。
- ref 在元素仍存在於頁面時持續有效，跨回合也可用；`/clear` 會重新編號。元素被移除後工具會回報 ref 已失效，模型應改用 `find` 或 `read_page` 重新取得。
- 快照大小受設定頁「快照 Token 預算」控制（預設 8000）。設定頁也可把格式切回完整 HTML 作為回退。

系統提示詞要求模型依「工具使用階梯」由便宜到昂貴選擇：

1. 快照已足夠就直接回答
2. `find`、`read_page(mode='text'|'ax')`、`get_page_text` 讀細節或展開折疊區段
3. 以 ref 呼叫動作工具或 `fill_form_fields` 操作頁面
4. 只有要修改樣式或 DOM 結構時，才對最小的 ref 用 `read_page(mode='html')` 並限制 `depth`
5. 其餘批次或非標準互動才用 `run_js` 搭配 `askpage.ref()`

需要看版面、樣式、圖表、圖片或確認操作後的視覺結果時，才使用 `take_screenshot`；文字內容仍以文字工具讀取。

工具回傳送回模型前一律以 6000 字元截斷（OpenAI 風格與 Gemini 路徑一致）。

Ollama Cloud 另有可選的 `web_search` 工具。使用者在 Ollama Cloud provider 設定中啟用「Web search」後，模型可透過 function calling 搜尋網路；此工具呼叫的是 Ollama 的獨立 Web Search API，不是頁面操作工具。

### 0. `web_search`

- **用途**：搜尋網路上的最新資訊，回傳標題、網址與內容摘要
- **適用 provider**：Ollama Cloud
- **啟用方式**：在 Ollama Cloud provider 編輯畫面勾選「啟用 Web search 工具」
- **參數**：

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `query` | `string` | 必填的搜尋查詢字串 |
| `max_results` | `integer` | 可選，範圍 1–10，預設 5 |

此工具只回傳搜尋結果，不會自動使用 Ollama 的 `web_fetch` API。詳細 API 格式請參閱 [`docs/ollama-web-search.md`](ollama-web-search.md)。

### 0-1. `web_search`（Anthropic 原生 server tool）

- **用途**：由 Anthropic API 直接搜尋網路，讓模型以最新資料回答，並在回覆中附上引用來源
- **適用 provider**：Anthropic
- **啟用方式**：在 Anthropic provider 編輯畫面勾選「啟用 Web search 工具」
- **工具定義**：使用 Anthropic 的 `web_search_20250305` server tool，`max_uses` 預設為 5
- **執行方式**：不同於 Ollama Cloud 的 `web_search`，這個工具由 Anthropic 伺服器執行，內容腳本不會另外呼叫搜尋 API；搜尋次數依 Anthropic 的計價方式收費
- **回應處理**：AskPage 會保留 `server_tool_use`、`web_search_tool_result`、`citations`、`encrypted_content` 與 `encrypted_index`，並在回覆末尾列出參考來源；遇到 `pause_turn` 時會原樣送回 assistant 內容續跑
- **與頁面工具併用**：代理模式會同時帶上頁面工具與原生搜尋工具；若模型在同一輪同時呼叫兩者，AskPage 會先執行頁面工具，再帶著相同工具定義續跑搜尋

### 0-2. `load_skill`

- **用途**：載入使用者建立的「自動調用」技能本文（Agent Skills 漸進揭露的第二層），詳見 [Agent Skills 技能格式說明](AGENT_SKILLS.md)
- **適用模式**：詢問模式與代理模式；只有在至少一個啟用中的自動技能時才會送出此工具
- **風險分類**：`read-only`
- **參數**：

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `name` | `string` | 必填，系統提示 Available skills 清單中的技能 `name`（不是 `/技能名稱`） |

僅明確調用或已停用的技能一律拒絕載入。詢問模式下模型若呼叫其他頁面工具，AskPage 會直接拒絕而不執行。

### 0-3. `inspect_learning_context`

- **用途**：讀取目前頁面工作階段的工具呼叫軌跡。`scope="overview"` 回傳各任務的失敗摘要（呼叫數、失敗數、被治理層阻擋數、因中止而略過數、沒有對應結果的孤兒呼叫、重複呼叫與錯誤訊息）；`scope="task"` 回傳單一任務逐筆的工具呼叫與結果
- **適用模式**：只在 `/learn` 回合送出。其他回合這兩個學習工具不會出現在工具清單中
- **風險分類**：`read-only`
- **參數**：

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `scope` | `string` | 必填，`overview`（預設）或 `task` |
| `task_id` | `integer` | `scope="task"` 時必填 |
| `cursor` | `string` | 上一頁回傳的 `nextCursor`，用於續讀 |
| `limit` | `integer` | 本頁最多幾筆事件，預設 12，最大 30 |

回傳的 `data.payload` 是緊湊 JSON 字串（不縮排、不含換行），避免被工具結果格式化流程二次序列化撐大。內容有界：`truncated=true` 時用 `nextCursor` 續讀。沒有任何軌跡時回傳 `success: false`，不會編造內容。

### 0-4. `propose_skill`

- **用途**：提出一份 Agent Skill 草稿給使用者確認。**不會寫入技能管理**：草稿只放在內容腳本記憶體，等使用者按下草稿卡的「建立技能」才建立
- **適用模式**：只在 `/learn` 回合送出
- **風險分類**：`read-only`（不寫入任何儲存空間）
- **參數**：

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `name` | `string` | 必填，kebab-case 名稱，例如 `fill-checkout-form` |
| `command` | `string` | 觸發名稱，省略時由 `name` 推導為 `/name` |
| `description` | `string` | 必填，一句話說明做什麼、何時該用 |
| `instructions` | `string` | 必填，`SKILL.md` 的 Markdown 本文 |
| `mode` | `string` | `agent`（預設）或 `inquiry` |
| `invocation` | `string` | `auto`（預設）或 `explicit` |
| `url_prefix` | `string` | 只有站點特定時才填，留空表示所有網站 |
| `evidence` | `array` | 必填，至少一筆，格式為 `{ task_id, round, reason }` |

驗證失敗（觸發名稱是保留指令如 `/learn`、與既有技能撞名或撞觸發名稱、`evidence` 指向不存在的任務、本文過長等）會回傳 `success: false` 與具體的 `errors`，修正後可重新呼叫。同一個 `/learn` 回合只需要呼叫一次。

### 1. `get_page_metadata`

- **用途**：取得頁面 title、URL、canonical/alternate links、SEO / OpenGraph / Twitter Card metadata、JSON-LD、headings 與頁面統計
- **適用情境**：使用者要求「頁面資訊」、「網頁資料」或需要 metadata 時
- **參數**：無

### 2. `read_page`

- **用途**：按需讀取整頁主要容器或指定 ref 的子樹
- **適用情境**：展開快照中 `[collapsed]` 的區段、閱讀某區塊的純文字、或在要修改樣式/結構時取得單一子樹的 HTML

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `ref` | `string` | 快照中的 ref；省略時讀主要內容容器 |
| `mode` | `string` | `ax`（預設，帶 ref 的快照）、`text`（純文字）、`html`（過濾後 HTML，僅在要改 DOM/CSS 時使用） |
| `depth` | `integer` | 最多往下展開幾層，超過的子樹折疊；`ax` 與 `html` 適用 |
| `max_chars` | `integer` | 回傳字元上限，預設 12000，最大 60000；超過會截斷並標注 |

### 3. `find`

- **用途**：以文字或角色描述搜尋頁面元素，回傳最相符的 ref 清單與所在路徑
- **適用情境**：「找到登入按鈕」、「哪裡有下載連結」這類定位需求；成本極低

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `query` | `string` | 必填，要搜尋的文字、標籤或描述 |
| `role` | `string` | 可選，限制角色（button、link、textbox…） |
| `limit` | `integer` | 最多回傳幾筆，預設 10，最大 40 |

### 4. `get_page_text`

- **用途**：取得主要內容或指定 ref 的純文字，不含標記
- **適用情境**：摘要、翻譯、問答、資料擷取；最省 Token 的閱讀方式

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `ref` | `string` | 可選，省略時取主要內容容器 |
| `max_chars` | `integer` | 回傳字元上限，預設 12000，最大 60000 |

### 5. `inspect_selection`

- **用途**：取得目前選取範圍的文字與 HTML
- **適用情境**：處理使用者反白的內容、針對選取範圍做摘要/改寫/替換前先檢查
- **參數**：無

### 6. `inspect_form_fields`

- **用途**：列出目前頁面上的可編輯表單欄位
- **回傳資訊**：欄位 ref、label、name、id、placeholder、型別、選項（含選項 ref）、目前值等
- **適用情境**：填表前先盤點欄位結構，之後可直接以 ref 呼叫 `fill_form_fields`

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `limit` | `integer` | 最多回傳幾個欄位，預設 40 |
| `includeHidden` | `boolean` | 是否包含隱藏欄位，預設 `false` |
| `includeDisabled` | `boolean` | 是否包含 disabled 欄位，預設 `true` |

### 7. `fill_form_fields`

- **用途**：根據 selector 或欄位名稱模糊比對填寫表單
- **支援欄位型別**：文字輸入、下拉選單、核取方塊、radio button
- **適用情境**：自動填寫表單、批次設定多個欄位

#### 主要參數

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `fields` | `array` | 要填寫的欄位清單，必填 |

#### `fields[]` 內可用欄位

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `ref` | `string` | （最推薦）快照或 `inspect_form_fields` 回傳的欄位 ref |
| `selector` | `string` | 直接指定欄位 CSS selector；有 ref 時不需要 |
| `field` | `string` | 欄位名稱或模糊搜尋文字 |
| `label` | `string` | 欄位標籤文字 |
| `name` | `string` | 欄位 `name` |
| `id` | `string` | 欄位 `id` |
| `placeholder` | `string` | 欄位 placeholder |
| `value` | `string` | 要寫入的值；文字欄位直接使用，select/radio 也可拿來當 value |
| `text` | `string` | 要寫入的顯示文字或選項文字 |
| `checked` | `boolean` | checkbox 要設定的狀態 |
| `optionText` | `string` | select/radio 要選取的選項文字 |
| `optionValue` | `string` | select/radio 要選取的選項 value |
| `valueKey` | `string` | select/radio 的 key 或 value |
| `valueText` | `string` | select/radio 的顯示文字 |

### 8. `click`

- **用途**：點擊指定 ref 的元素（連結、按鈕、選單項目、核取方塊等）
- **行為**：先捲動到可見位置，依序派發 `pointerdown` / `mousedown` / `pointerup` / `mouseup` 再呼叫原生 `click()`；disabled 或不可見時回報失敗
- **回傳**：不重送整頁，只回傳 `affected`（受影響子樹的快照，從目標往上找最近的 dialog / menu / form / list / table / landmark 作為根，預算約 1500 tokens）、`pageChanged`（DOM 變化或工具自行回報的值變更）、`domChanged`、`urlChanged`、`mutations`（新增／移除／屬性變更數與新對話框數）與 `hint`（網址改變時提示重新 `read_page`）

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `ref` | `string` | 必填，要點擊的元素 ref |

### 9. `type`

- **用途**：在文字欄位、textarea 或 contenteditable 中輸入文字
- **行為**：以原生 setter 設值並派發 focus / input / change / blur 事件（重用 `setNativeProperty` 與 `dispatchFieldEvents`）；contenteditable 走 `execCommand('insertText')`；`submit` 為 true 時派發 Enter 鍵事件，若未被 `preventDefault` 且欄位屬於表單則呼叫 `requestSubmit()`
- **回傳**：同 `click` 的受影響子樹格式，另含 `value`（密碼欄位不回傳）、`valueApplied`、`cleared`、`submitted`；`pageChanged` 除 DOM 變化外也採納欄位實際值是否套用（value 變更不會被 MutationObserver 記錄），值未保留時 `success` 為 false 並附警告

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `ref` | `string` | 必填；若指向只包含一個輸入欄位的容器會自動下探 |
| `text` | `string` | 必填，要輸入的文字 |
| `clear` | `boolean` | 是否先清空，預設 `true` |
| `submit` | `boolean` | 輸入後是否送出 Enter 並提交表單，預設 `false` |

### 10. `select_option`

- **用途**：在 `select` 或 radio 群組中選取選項
- **行為**：以 `resolveOptionMatch()` 對顯示文字或 value 模糊比對；ref 指向 `option` 時直接選取該選項；找不到時回傳可用選項清單。自訂 listbox/combobox 元件請改用 `click`
- **回傳**：同 `click` 的受影響子樹格式，另含 `fieldType`、`value`、`displayValue`、`valueApplied`；以 select 的實際 `value` 或 radio 的 `checked` 判斷是否套用，未套用時 `success` 為 false

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `ref` | `string` | 必填，select、radio 或 option 的 ref |
| `option_text` | `string` | 選項顯示文字 |
| `option_value` | `string` | 選項 value |

### 11. `run_js`

- **用途**：在目前頁面的主世界執行通用 JavaScript
- **適用情境**：標準工具不夠用，或需要直接完成 DOM 查詢、讀取頁面資料、點擊元素、修改內容、呼叫頁面腳本等操作
- **特性**：
  - 可使用 `await`
  - 若要把結果回傳給模型，需明確 `return`
  - 可使用 `document`、`window`、`selection`、`buildElementSelector` 與 `askpage.ref('e12')` / `askpage.refs('e12')`（後者取得折疊區段內的所有元素）
  - 執行前 content script 會把程式碼字串常值中引用到的 ref 暫時標成 `data-askpage-ref` 屬性，執行後一律移除；不存在或失效的 ref 會在 warnings 中回報
  - `askpage.ref()` 以 `querySelector` 實作，不會穿透 shadow DOM
  - 透過 `chrome.userScripts.execute(..., { world: 'MAIN' })` 執行，以避開 GitHub 等網站對 `unsafe-eval` 與 `data:` script 的 CSP 限制
  - 需要 Chrome 135+，並啟用 User Scripts（Chrome 138+ 需在擴充功能詳細資料頁打開 **Allow User Scripts**）

| 參數 | 型別 | 說明 |
| --- | --- | --- |
| `code` | `string` | 要執行的 JavaScript 程式碼，必填 |
| `page_action` | `boolean` | 模型必填。點擊、輸入、捲動或修改頁面時填 `true`，只讀取資料時填 `false`。 |

代理模式下，`click`、`type`、`select_option`、`fill_form_fields` 會在準備操作目標時觸發自動縮小。`run_js` 同時能讀寫頁面，只有模型明確傳入 `page_action: true` 才觸發。省略或傳入非布林值時，對話框維持原狀。這個參數只影響對話框顯示，`run_js` 的風險分類與核准流程不變。

### 12. `take_screenshot`

- **用途**：擷取頁面畫面，以圖片回傳給模型
- **適用情境**：判斷版面、樣式、圖表、圖片與圖示，或確認操作後的視覺結果；讀取文字請用 `read_page`、`find` 或 `get_page_text`
- **執行期間**：頁問的對話框、指示器與虛擬滑鼠會暫時隱藏，結束、失敗或取消後還原介面、頁面樣式與捲動位置

| `mode` | 擷取範圍 | 會捲動頁面 | 風險 |
| --- | --- | --- | --- |
| `viewport` | 目前看得到的範圍 | 否 | `read-only` |
| `full_page` | 從頁首到頁尾，最多 20 個畫面高度 | 是 | `reversible-mutation` |
| `scroll` | 從 `start_y` 或目前位置往下，可指定內部捲動容器 | 是 | `reversible-mutation` |
| `element` | 指定元素，超過一個畫面時分段合併 | 需要時 | `reversible-mutation` |
| `region` | 可視範圍內的矩形 | 否 | `read-only` |
| `selection` | 使用者目前選取的內容 | 需要時 | `reversible-mutation` |

| 參數 | 型別 | 適用 `mode` | 說明 |
| --- | --- | --- | --- |
| `mode` | `string` | 全部 | 必填 |
| `ref` | `string` | `element`、`scroll` | 目標元素，或捲動容器與其內任一元素 |
| `selector` | `string` | `element`、`scroll` | 沒有 `ref` 時使用的 CSS selector |
| `detail` | `string` | 全部 | `readable` 維持文字可閱讀，最多 6 張；`overview` 縮成一張，內容很長時分成多欄。`full_page` 預設 `overview`，其他預設 `readable` |
| `start_y` | `integer` | `scroll` | 起始位置（CSS px，從內容頂端算起），預設為目前捲動位置 |
| `max_segments` | `integer` | `scroll` | 最多擷取幾個畫面高度，1 到 10，預設 4 |
| `x`、`y`、`width`、`height` | `number` | `region` | 以可視範圍左上角為原點的矩形（CSS px），必填 |
| `padding` | `integer` | `element`、`selection` | 目標四周多留的範圍，0 到 200，預設 8 |
| `label_refs` | `boolean` | `viewport`、`region`、`element` | 在圖上標出可互動元素的 ref，最多 80 個；分段合併時不標示 |
| `wait_ms` | `integer` | 全部 | 截圖前等待的毫秒數，0 到 3000 |

回傳的 `data` 重點欄位：

- `images`：每張圖的尺寸、縮放比例與 `pageRect`（對應的內容座標）。多欄總覽另有 `columns`。
- `truncated`、`nextStartY`：內容尚未截完時，以 `mode=scroll`、`start_y=nextStartY` 接續。
- `containerRef`：擷取內部捲動容器時的 ref，此時座標以容器內容為準。
- `labels`：`label_refs` 標出的 ref 與名稱。

圖片的傳送方式依供應商而定：

| 供應商 | 傳送方式 |
| --- | --- |
| Anthropic、OpenAI Responses API、Gemini 3 以上 | 放在工具結果內 |
| Chat Completions 相容端點、Gemini 2.5、看不出版本的 Gemini 別名 | 工具結果只有文字，圖片以緊接在後的使用者訊息送出 |

模型拒收圖片時，頁問會改用下一種方式重送；仍被拒收就移除圖片，並請模型改用文字工具。同一次任務累積超過 12 張工具截圖時，只保留最新 4 張。完整圖片不寫入對話紀錄，只有工具軌跡的縮圖會隨對話保存。

在工具軌跡的縮圖上按兩下，或以鍵盤選取後按 Enter，會在新頁籤開啟這次截圖，右上角可切換兩個版本：

- **原圖**：螢幕原始解析度的 PNG，預設顯示。長內容會合併成一張；超過畫布上限時分成上下相接的多張。不含 `label_refs` 的標示。
- **AI 看到的畫面**：實際傳送給模型的圖片，已縮小，可能分欄或標上 ref；一次輸出多張時全部列出。

原圖不會傳送給模型。兩個版本都只留在目前分頁的記憶體，總容量上限約 150 MB，超過時移除最舊的；清除對話時一併移除。重新整理頁面、從同網域的其他分頁查看同一段對話，或已被移除時，改為開啟縮圖並在頁面上註明。

已知限制：

- 分頁必須在前景，且需要 `activeTab` 授權。從圖示或快速鍵開啟頁問時會自動取得；授權失效時（例如跨網站跳轉），模型會請使用者重新開啟頁問。
- 瀏覽器限制每秒最多擷取兩次，長頁面約每個畫面 0.6 秒。
- 合併時，固定在畫面上的元素最多出現一次；需要查看時請用 `viewport`。
- 捲動會觸發頁面自己的捲動事件，例如延遲載入、無限捲動或已讀標記；還原捲動位置不會撤銷這些效果。
- 無限捲動頁面以開始擷取時的高度為準；跨網域 iframe 只能截到看得見的部分。

### 13. 已移除的舊工具

以下工具目前已從內建工具集合中移除，若要達成相同行為，請改用 `run_js`：

| 舊工具 | 建議替代方式 |
| --- | --- |
| `get_page_title` | 在 `run_js` 中讀取 `document.title` 與 `window.location.href` |
| `replace_dom_content` | 在 `run_js` 中直接操作 `innerHTML`、`outerHTML` 或 `Range` |
| `get_element_content` | 在 `run_js` 中使用 `document.querySelector()` 讀取文字或 HTML |
| `click_element` | 改用以 ref 為參數的 `click` 工具 |
| `run_javascript` | 改用新名稱 `run_js` |

## 三、工具使用原則

目前系統提示對模型有以下固定要求：

- 需要操作頁面、選取內容或表單時，優先使用可用工具
- **不要宣稱操作成功，除非對應工具結果已確認成功**
- 遇到較複雜的填表工作時，應先呼叫 `inspect_form_fields` 再執行 `fill_form_fields`
- 依工具使用階梯由便宜到昂貴選擇；`read_page(mode='html')` 只用於最小必要子樹，不得索取整頁 HTML
- 工具回報 ref 已失效或不存在時，改用 `find` / `read_page` 重新取得，不要猜測
- 工具執行結果會回傳給模型，供下一輪決策使用

所有 provider 收到的工具描述都會加上 `[tool-risk: …]` 風險標註（`read-only`、`reversible-mutation`、`external-side-effect`、`high-impact`、`unknown`），用來讓模型知道各工具的影響範圍。風險分類與治理行為說明見 [`GOVERNED_TOOL_EXECUTION.md`](GOVERNED_TOOL_EXECUTION.md)。

## 四、建議閱讀順序

若要進一步理解工具行為，建議搭配閱讀：

1. `content.js` 中的 `getToolDefinitions()`：看工具宣告與參數 schema
2. `content.js` 中的 `executeToolCallUngoverned()`：看每個工具的實際執行邏輯
3. `docs\目前提示詞管理邏輯與提問動態結構.md`：看工具如何被放入多步驟代理流程
4. `docs\GOVERNED_TOOL_EXECUTION.md`：看風險分類、治理模式與核准契約

# 變更日誌

所有重要變更都會記錄在此檔案中。

格式基於 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.0.0/)，並且本專案遵循 [語意化版本](https://semver.org/lang/zh-TW/)。

## [Unreleased]

### 修正 / 更新

- **代理模式送出提示詞後預設保持對話框展開**。AI 要點擊、填寫表單、捲動或修改網頁時才會自動縮小。一般問答、讀取網頁、`/summary` 和 `/learn` 都會保持展開。手動展開後，同一任務不會再次自動縮小。
- 填完技能變數後按 Enter 送出，輸入框不再留下影響下一次技能選單的換行。Shift+Enter 仍可換行。

## [1.5.0] - 2026-12-27

### 新增 / 改進（v1.5.0）

- **用快速鍵切換代理與詢問模式**。對話框展開時，按 `Alt+M`（Windows/Linux）或 `Control+Shift+M`（macOS）即可切換，並保留輸入焦點與文字草稿。切回詢問模式時會保留截圖，移除手動附加的圖片。可在 Chrome 或 Edge 的擴充功能快速鍵設定中重新指派。
- **查看工具執行進度**。有工具尚未完成或被略過時，「執行過程」會顯示已回報的結果數與排入的工具總數，另列略過的重複搜尋次數。略過的搜尋不會列入執行摘要，`/learn` 也不會把它們當成失敗的操作。

### 修正 / 更新（v1.5.0）

- **改善本機模型連線**。使用本機或私有網路上的 OpenAI 相容端點或 Ollama 時，頁問會透過背景服務連線，避免瀏覽器要求目前網站取得本機網路存取權限。在 Chrome 和 Edge 上，頁問會在等候模型回覆或串流暫停期間維持背景服務運作，減少長時間推論中斷的情況。
- **修正自訂 API 網址的處理方式**。OpenAI 相容端點或 Ollama 的網址若已包含 `/responses` 或 `/chat/completions`，頁問會依模型使用正確的路徑，避免重複附加，並保留網址中的查詢參數。
- **避免工具呼叫過多或反覆執行**。每輪最多接受 32 筆由頁問執行的工具呼叫，超過時會中止任務，該輪整批不執行。若單一操作或同一組操作連續三次得到相同結果，頁問會在第四次開始前中止。中途追加指示後會重新判斷。
- **減少 Ollama Cloud 重複搜尋**。同一輪中，查詢內容和指定的結果筆數都相同時只搜尋一次。單筆搜尋參數無效時，後續修正的搜尋仍可執行。服務明確回報每小時搜尋額度用完時，頁問會立即中止任務，暫時限流時仍會重試。

## [1.4.0] - 2026-12-22

### 新增 / 改進（v1.4.0）

- **代理可以自行截圖查看頁面**。代理模式新增 `take_screenshot` 工具，模型可依問題選擇目前畫面、整個頁面、往下捲動的多個畫面、指定元素、矩形範圍或選取內容。長內容會自動捲動並合併，結束後還原捲動位置。
- **在截圖上標示可操作的元素**。模型可要求在圖上標出按鈕與連結的編號，較容易操作只有圖示、沒有文字的按鈕。
- **在執行過程查看代理的截圖**。展開工具紀錄即可看到縮圖，按兩下（或選取後按 Enter）會在新頁籤開啟螢幕原始解析度的截圖，右上角可切換到「AI 看到的畫面」；重新整理頁面後只剩縮圖。截圖會傳送給您選擇的 AI 供應商；完整圖片不會存入對話紀錄，縮圖會隨對話保存。
- **圖片預覽頁籤換上頁問的品牌樣式**。標題列顯示頁問標誌，並列出圖片的像素尺寸與檔案大小；手動截圖與附加圖片的預覽也使用相同樣式。
- **不支援圖片的模型會改用文字工具**。模型拒收截圖時，頁問會移除圖片並繼續任務。

### 修正 / 更新（v1.4.0）

- **截圖時切換分頁，不會再擷取到其他分頁的畫面**。頁問會確認原本的分頁仍在前景，否則停止擷取。

## [1.3.2] - 2026-12-22

### 修正 / 更新（v1.3.2）

- **清除對話的快速鍵改由瀏覽器管理，預設留空**。頁問不再使用 `Ctrl+L` 或 `⌘+L` 清除對話。需要快速鍵時，可在 Chrome 的 `chrome://extensions/shortcuts` 或 Edge 的 `edge://extensions/shortcuts` 為頁問的「清除對話」指定按鍵。
- 對話框開啟且未最小化時，按一次自訂快速鍵只清除目前對話，500 毫秒內連按兩次會一併清除提問紀錄。清除按鈕與 `/clear` 的操作方式維持不變。

## [1.3.1] - 2026-12-19

### 新增 / 改進（v1.3.1）

- **偏好設定依模型 ID 降冪排列**。提供者清單、編輯視窗和 Ollama 本機模型選單都會依 ID 排序。數字按大小比較，例如 `model-10` 會排在 `model-2` 前面。載入清單或手動加入模型後，原本勾選的項目仍會保留。
- **Google Gemini 新增 Helium 選項**。可直接選用 `gemini-4-helium`，推理強度預設為 `high`，可調整為 `minimal`、`low`、`medium`、`high` 或 `xhigh`。頁問會以此 ID 送出請求，實際可用性取決於 Gemini API 是否接受這個 ID。
- **精簡 Google Gemini 的可用模型清單**。按下「載入所有可用模型」時，頁問會過濾音樂、轉錄、電腦操作、語音合成、Omni、圖片生成、Nano Banana、機器人與 Antigravity 等專用模型。若 API 提供支援的方法，也會排除只支援嵌入向量等非對話用途的模型。已儲存或手動加入的模型仍會保留。

## [1.3.0] - 2026-12-16

### 新增 / 改進（v1.3.0）

- **自訂代理對話框的縮小行為**。在「進階設定」的「介面提示效果」中，取消勾選「代理模式送出提示詞後自動縮小對話框」，即可在送出提示詞後繼續查看對話。預設仍會自動縮小，追加指示也沿用任務開始時的設定。
- **縮小後仍可查看代理執行狀態**。任務執行中，點擊擴充功能圖示或使用快捷鍵可切換對話框與執行動畫。點擊對話框外的空白處或按 Esc 收起對話框時，也會保留動畫。將滑鼠移到動畫上，點擊右上角的叉號即可暫時隱藏動畫，任務會繼續執行。重新展開再縮小時，動畫會再次出現。
- **用虛擬滑鼠查看代理點擊的位置**。代理使用內建工具點擊按鈕、勾選核取方塊或選取單選按鈕時，游標會移向目標並顯示點擊波紋。在「進階設定」可預覽箭頭、手形或圓點，自訂顏色或關閉游標。執行 `run_js` 時，頁問只能在收到模擬滑鼠事件後顯示游標，也可能顯示網頁自行觸發的模擬操作。

## [1.2.0] - 2026-12-16

### 新增 / 改進（v1.2.0）

- **清除對話時保留提問紀錄**。對話框開啟時，按一下「清除」或按一次 `Cmd+L`、`Ctrl+L` 只清除目前對話，仍可用 ↑、↓ 回溯先前輸入的提示詞。若要一併清除提問紀錄，請在 500 毫秒內連按兩次「清除」或同一組快速鍵。長按快速鍵不會觸發第二次清除。手動輸入 `/clear` 仍會一次清除兩種紀錄。
- **Ollama Cloud 新增 DeepSeek V4.1 Flash 1214**。新增 Ollama Cloud 提供者時，設定頁預設勾選 `deepseek-v4.1-flash:1214`，仍可選用原有的 1017 版本。頁問針對 1214 版本將推理強度固定為 `max`，並以 1,048,576 個 token 計算上下文容量。

## [1.1.0] - 2026-12-07

### 新增 / 改進（v1.1.0）

- **依網域保存完整對話紀錄**：詢問模式與代理模式送出提問後，目前網域的完整對話（使用者訊息、回答、工具呼叫軌跡、推理摘要、截圖與附加圖片、送給模型的工具回合資料與上下文壓縮摘要）會保存在 `chrome.storage.local` 的 `ASKPAGE_CONVERSATION:<hostname>`，重新整理頁面後開啟對話框即完整還原，追問時模型保有前文。紀錄保留到使用者清除對話（標題列「🧹 清除」、`/clear`、`Ctrl+L`）為止；不同 hostname 各自獨立。第一次開啟對話框時才讀取紀錄；串流中的逐字更新不寫入，只在新增訊息、工具結果與任務結束時保存。代理任務中途重新整理、換頁或關閉分頁時，未完成的工具列顯示為已中止並附上中斷說明，追問時模型會看到這一輪已終止；同網域另一個分頁仍在執行的任務不會被誤判為中斷。同網域多個分頁共用一份紀錄：每個網域另存一份小的 meta（revision、寫入者、是否執行中），寫入前比對 revision，不覆蓋沒讀過的版本；開啟對話框與每次變更對話前先同步其他分頁的變動。另一個分頁正在執行任務時擋下變更，可選擇「在此分頁提問但不保存」；寫入衝突時自動改為不保存模式並提示。無痕視窗的對話不保存，也不讀取一般視窗的紀錄。manifest 新增 `unlimitedStorage`，避免截圖很快把預設約 10MB 的空間用完（#44）。
- **清除按鈕右鍵選單：匯出／匯入對話**：在「🧹 清除」按右鍵可匯出目前網域的對話為 JSON，或匯入先前匯出的檔案取代目前對話。匯入時驗證格式、圖片只接受 `data:image/`、HTML 以 DOMPurify 消毒並移除可觸發斜線指令的屬性。清除按鈕改用 `aria-disabled`，沒有對話時仍可開啟選單匯入。設定頁的「匯出設定」不再包含對話紀錄（#44）。

## [1.0.2] - 2026-12-06

### 新增 / 改進（v1.0.2）

- **關閉對話框後保留打到一半的提示詞**：輸入框裡還沒送出的文字會在關閉對話框時記住，重新開啟時放回輸入框，游標在最後，可直接接著打；不論中間有沒有選取網頁文字都會保留。草稿只存在目前分頁的記憶體中，重新整理頁面後清空；附加的圖片不保留（#42）。
- **代理執行中指示器**：代理模式送出提示詞後，對話框會縮成右下角 56px 的旋轉小圓鈕（品牌標誌加藍青色光弧），讓使用者看清代理正在操作的網頁，縮小期間也能自己捲動、點擊與輸入，`Esc` 與 `Ctrl+L` 交還給網頁。點擊圓鈕、擴充功能圖示或開關對話框的快捷鍵即可叫回對話框，代理任務照常執行；追加指示送出後會再次縮小。任務完成、出錯或被停止時自動還原並捲到最新訊息，不搶走網頁上的輸入焦點。圓鈕可按住拖曳到任意位置，位置記在 `ASKPAGE_AGENT_MINI_POSITION`；下次顯示時若記住的位置已不在視窗內，會回到右下角並清除記憶。代理截圖不會拍到圓鈕；系統開啟減少動態效果時，光弧放慢、標誌不再縮放。詢問模式不受影響（#40）。

## [1.0.1] - 2026-12-04

### 新增 / 改進（v1.0.1）

- **Ollama Cloud 內建模型新增 `glm-5.4`**：設定頁的 Ollama Cloud 精選模型清單在 `deepseek-v4-pro` 之後、`mimo-v2.6-pro` 之前新增 Z.ai 的 `glm-5.4`，內建清單由 10 個增加為 11 個。新增 Ollama Cloud 提供者時預設勾選的第一項維持 `deepseek-v4.1-flash:1017`，既有已儲存的提供者設定不受影響。模型頁標示 1M token 上下文並註明 thinking 一律開啟、未提供可切換等級，因此不加入推理強度控制，request 不送出 `reasoning_effort`；`src/lib/context-compaction.js` 同步記錄其 1M（`1000000`）上下文視窗。

## [1.0.0] - 2026-11-30

### 新增 / 改進（v1.0.0）

- **從工作階段建立技能**：輸入 `/learn` 可讓模型檢視本頁工作階段的工具呼叫並提出技能草稿。按下「建立技能」才會儲存。學習提示只列出目前網址可自動調用的技能。任務進行中輸入 `/learn` 會保留草稿，等任務結束後即可送出。此功能需要支援工具呼叫的提供者。
- **依網址限定技能**：可用 URL 前綴限制技能顯示與載入的頁面，也可為個別技能設定在自動完成或點選選單時直接送出。
- **長對話與代理進度**：可在進階設定調整自動上下文壓縮與觸發門檻。代理任務執行時可補充指示，並在進度清單查看目前步驟；執行軌跡預設收合，展開後可回看中途回應。
- **模型選擇**：模型較多時可依提供者、模型、推理強度分欄選擇。回到網頁時會同步設定頁剛修改的模型，Gemini 清單新增 `gemini-4-neon`。
- **技能改用 Agent Skills 格式**：每個技能對應一份 `SKILL.md`（YAML frontmatter + Markdown 本文），設定頁只需填技能名稱（可使用中文，不用輸入 `/`）、描述與本文，在對話框輸入 `/技能名稱` 執行；Agent Skills 規定的 `name` 由技能名稱自動產生，不另外顯示。資料存在新的 `ASKPAGE_SKILLS`，由新的 `src/lib/skill-schema.js` 負責解析、序列化、正規化與驗證。
- **自動調用與僅明確調用**：每個技能可設定調用方式。自動調用的技能只把 `name` 與描述放進系統提示，模型判斷相關時呼叫新的唯讀工具 `load_skill` 載入本文；詢問模式與代理模式都有效，詢問模式仍不開放頁面工具。僅明確調用的技能不進模型清單、`load_skill` 也拒絕載入，只能輸入 `/技能名稱` 執行。沒有自動技能時，送給模型的請求與過去相同。
- **技能啟用開關**：技能清單每一列都有啟用開關，切換立即生效；停用的技能不進模型清單、`/` 自動完成與使用說明，輸入 `/技能名稱` 只會顯示「技能已停用」。開關是本機偏好。
- **匯入 SKILL.md**：技能頁可匯入其他支援 Agent Skills 的工具建立的 `SKILL.md`。
- **詢問模式的工具邊界**：模型在詢問模式呼叫頁面工具時直接拒絕不執行；OpenAI、Azure OpenAI 在詢問模式因技能而開啟工具時，若模型不支援工具會退回純聊天。
- **標題列新增「🧹 清除」按鈕**：一鍵清除目前對話，保留按 ↑ 回溯的提問紀錄與輸入框草稿；沒有對話或回答生成中時停用。`/clear` 與 `Ctrl+L` 行為不變，仍會一併清除提問紀錄。
- **輸入區整併成單一輸入框**：拿掉常駐的「圖片上下文」區塊。縮圖列只在有圖時出現在輸入框內頂端，工具列（📎 附加圖片、📷 截圖、張數、送出鍵）收在輸入框底部，提示訊息改為輸入框下方一行。拖曳圖片時整個輸入框都是放置區。
- **送出鍵改為紙飛機圖示**：輸入框的送出鍵由「問」字改成紙飛機 SVG 圖示，按鈕名稱仍由 `aria-label`「送出提問」提供；回答生成中照舊顯示紅色停止方塊。不再使用的語系字串 `ask` 一併移除。
- **詢問模式附圖提示**：詢問模式下貼上、拖曳或按 📎 附加圖片時，會提示先切換到代理模式，不再無聲忽略。
- **測試與文件**：新增 `tests/skill-schema.test.js`、`tests/skill-runtime.test.js`、`tests/builtin-skills.test.js`，擴充 `tests/custom-command-settings.test.js`；新增 `docs/AGENT_SKILLS.md`，更新 `README.md`、`docs/TOOLS.md`、`docs/頁問-詢問模式與代理模式.html` 與 `docs/目前提示詞管理邏輯與提問動態結構.md`。

### 變更（v1.0.0）

- **既有技能自動遷移**：升級後第一次開啟設定頁時，舊版 `CUSTOM_COMMANDS` 會轉成「僅明確調用」的技能，提示內容、模式、截圖與變數標籤設定都會保留。若原本自訂了 `/learn`，其觸發名稱會改為 `/learn-2`（已占用時依序遞增），其餘名稱維持原樣；`CUSTOM_COMMANDS` 原值保留不刪。匯入只含 `CUSTOM_COMMANDS` 的舊版設定備份時也會一併轉換。
- **截圖改為一次性附件**：移除標題列的截圖開關與 `SCREENSHOT_ENABLED` 記憶狀態，預設不截圖、重新整理後也不記憶。按輸入框的「📷 截圖」可選擇「直接截圖」或「標注畫面」，截圖立即以縮圖加入輸入框，送出後清掉；標注不再需要先開啟截圖模式，詢問模式也能使用。技能的「附帶截圖」設定改為只在該次執行自動截一張。舊的 `SCREENSHOT_ENABLED` 值會留在 storage 中但不再讀取。
- **`/summary` 可停用**：技能管理頁的內建 `/summary` 新增啟用開關（`CUSTOM_SUMMARY_ENABLED`），停用後不出現在 `/` 自動完成、使用說明與複製文字中，輸入 `/summary` 只會顯示「技能已停用」；自訂的摘要提示詞不受影響。`/clear` 維持不變，沒有停用開關。
- **技能名稱允許 Unicode**：技能名稱可使用各語言文字、數字、底線與連字號，不可包含空白。輸入時開頭的 `/` 或全形 `／` 可有可無，都會存成 `/名稱`。
- **舊格式自動修正**：開啟設定頁時，`ASKPAGE_SKILLS` 中缺少開頭 `/` 的技能名稱、不符規則或重複的 `name` 會自動修正並寫回；`name` 重複時加上 `-2` 等後綴，不會丟掉技能。內容腳本以同樣的規則在記憶體中容錯，不寫回 storage。匯入的 `SKILL.md` 若 `metadata.askpage-command` 沒有 `/` 也會接受，`name` 與既有技能重複時自動加後綴。

### 移除（v1.0.0）

- **`/screenshot`、`/agent` 斜線技能**：代理模式改用對話框標題列的模式切換按鈕，截圖改用輸入框的「📷 截圖」按鈕。輸入 `/screenshot` 或 `/agent` 現在會當成一般提問送出。對應的語系字串 `commandScreenshot`、`commandAgent`、`enableScreenshot`、`disableScreenshot`、`switchToInquiryMode`、`switchToAgentMode`、`builtInCommandCopyText` 一併移除。

### 修正（v1.0.0）

- **引導訊息的附圖**：代理執行期間連續送出多筆引導，各筆指示會保留自己的附圖與截圖。
- **技能與長對話**：升級後直接儲存第一個 `/learn` 草稿也會保留舊指令；在詢問模式中，即使沒有啟用自動技能，支援工具呼叫的提供者仍可產生草稿。填完技能變數後送出會依設定附上截圖，單頁應用程式切換網址後也會更新模型可看到的技能清單。長對話多次壓縮後，已摘要的回合不會重複送出。

- **本機檔案頁面**：擴充功能獲准存取檔案網址後，可在 `file://` 頁面載入對話框。
- **OpenAI 相容端點**：端點回報請求參數不相容時，會自動調整參數並記住設定。
- **技能模式選「代理」無法儲存**：編輯技能時選擇「代理」模式會被存成「不指定」，現在會正確儲存。
- **輸入 `/` 時技能提示框被擋在視窗外**：提示框原本固定顯示在輸入框下方，對話框貼近視窗底部時大多落在視窗外，看不到可用的技能。現在下方放不下且上方空間較大時改顯示在輸入框上方，上下都不夠時依可用空間縮短高度；以方向鍵選到可視範圍外的項目時，提示框會自動捲動到該項目。
- **在 `/` 選單按 Tab 或點選預設只補上技能名稱**：輸入 `/su` 按 Tab（或用滑鼠點選 `/summary`）會變成 `/summary `（後面帶一個空白），不再展開成完整的提示詞，可以接著輸入補充文字。送出 `/技能名稱 補充文字` 時，技能沒有變數就把補充文字接在提示詞全文最後面（提示詞不是以換行結尾時先補兩個換行）；技能有變數時，名稱後方會以灰字顯示 `[變數名]` 提示（與 Claude Code 的 argument-hint 相同），補充文字以空白分隔、可用引號包住含空白的值，依序填入變數，最後一個變數接收剩下的全部文字。必填變數沒有值時不送出並顯示用法。按 Enter 仍照舊直接執行或展開填空範本。`/summary` 同樣適用。
- **在 `/` 選單按 Tab 會把焦點移出輸入框**：選單的按鍵處理改在非同步查詢之前就取消 Tab 與 Enter 的預設行為。
- **技能提示框開著時按 Esc 會關掉整個對話框**：輸入 `/` 開啟技能提示框後按 Esc，現在只會關閉提示框；提示框關閉後再按一次 Esc 才會關閉對話框。
- **在對話框按 Cmd+V 會貼到網頁本身的輸入框**：部分網站在 `window` 或 `document` 註冊全域 paste 處理器，發現焦點不在輸入框（對話框位於 closed shadow root，網站只看得到外層元素）就取消貼上、改貼進網站自己的輸入框並搶走焦點。`lib/dialog-key-isolation.js` 現在除了 keydown／keypress／keyup，也搶先攔下來自對話框的 paste、copy、cut，網站完全收不到，再轉送給對話框內的焦點元素。文字照常貼進對話框的輸入框，貼上圖片、複製與剪下也維持原本的行為；只選取回覆文字、沒有焦點元素時按 Cmd+C，事件改送到對話框本身。擴充功能更新前已開啟的分頁需重新整理才會生效。

## [0.53.0] - 2026-11-17

### 新增 / 改進（v0.53.0）

- **支援 MS Edge 與 macOS Safari**：同一份原始碼現在可建置 Chrome、MS Edge 與 macOS Safari 三種版本（`dist/chrome`、`dist/edge`、`dist/safari`），共用程式碼放在 `src/`，各瀏覽器的 manifest 差異與 API 轉接層放在 `platforms/`。`npm run package` 會分別產出 `AskPageExtension-{chrome,edge,safari}_<version>.zip`。
- **Safari 相容性處理**：Safari 版改以 `background.scripts` 載入背景腳本並明確宣告 `host_permissions`，Xcode 專案開啟對外網路連線，避免 WebKit MV3 Service Worker 的 CORS 限制。尚未授權目標網域時，會直接顯示權限設定指引，不再反覆重試。建置 Safari 版時會把 `.js` 內的非 ASCII 字元轉為 `\uXXXX`，並讓 CSS 與 HTML 明確宣告 UTF-8，修正背景頁被誤判為 Big5-HKSCS 造成的中文亂碼。
- **自動化發布擴充到 Edge 與 Safari**：推送到 `main` 的發布流程除了 Chrome Web Store，在設定對應 Secrets 後也會發布到 Microsoft Edge Add-ons（`scripts/publish-edge.js`，支援 `--dry-run`），並產出經 Developer ID 簽署、Apple 公證的 Safari Universal `.dmg`，以及上傳 App Store Connect 的 `.pkg`；未設定 Secrets 時會安全略過。Xcode 專案改用相容 Xcode 26 CI Runner 的 `project.pbxproj` 格式，部署目標為 macOS 13.0 以上。
- **新增 `Makefile`**：提供 `make build`、`make test`、`make package`、`make safari-dmg` 等常用工作的捷徑，全部直接呼叫既有的 npm scripts 與 `scripts/` 腳本；執行 `make` 會列出所有 target 與說明。

### 修正 / 更新（v0.53.0）

- **對話框內輸入不再觸發網頁本身的快捷鍵**：部分網站在 `window` 的 capture 階段攔截按鍵（例如按 `/` 開啟站內搜尋、Cmd/Ctrl+K 切換搜尋），由於對話框位於 closed shadow root，網站判斷不出使用者正在輸入，導致在頁問輸入框打 `/` 時字元被吃掉、站內搜尋跳出並搶走焦點。現在新增以 `document_start` 注入的 `lib/dialog-key-isolation.js`，搶先攔下來自對話框的 keydown／keypress／keyup，網頁完全收不到，再轉送給對話框內的焦點元素，Enter 送出、方向鍵歷史、Tab 補全、Esc 關閉與 Ctrl+L 清除等原有操作不受影響。擴充功能更新前已開啟的分頁需重新整理才會生效。
- **測試**：新增 `tests/dialog-key-isolation.test.js` 驗證事件攔截、複製事件欄位、`preventDefault` 同步與 resolver 清除；新增 `tests/multi-platform-build.test.js`、`tests/publish-edge.test.js` 驗證三平台建置產物、Safari 設定與 Edge 發布腳本。

## [0.52.0] - 2026-11-14

### 修正 / 更新（v0.52.0）

- **輸入提示詞時按 ArrowDown 不再清空內容**：過去在輸入框最尾端按 ArrowDown 會把尚未送出的提示詞直接清空，且無法復原；先按 ArrowUp 瀏覽歷史紀錄再按 ArrowDown 回到底部，原本的草稿也會變成空白。現在的行為比照 shell 指令歷史：往上瀏覽前會先保存草稿，回到底部時自動還原，已在底部時再按 ArrowDown 不會改動輸入內容。
- **測試**：新增 `tests/prompt-history-navigation.test.js`，驗證草稿保存與還原、到達歷史兩端時的行為，以及沒有歷史紀錄時上下鍵不影響輸入內容。

## [0.51.2] - 2026-11-14

### 新增 / 改進（v0.51.2）

- **Ollama Cloud 內建模型新增 `inkling-2-small`**：設定頁的 Ollama Cloud 精選模型清單在最後一項 `gemma4:31b` 之後新增 Thinking Machines Lab 的 `inkling-2-small`，內建清單由 9 個增加為 10 個。新增 Ollama Cloud 提供者時預設勾選的第一項維持 `deepseek-v4.1-flash:1017`，既有已儲存的提供者設定不受影響。
- **`inkling-2-small` 推理開關**：提供「關閉」（`none`）與「開啟」（`high`）兩段推理強度，預設開啟，request 送出 `reasoning_effort`；`inkling-2-small:cloud` 也適用，本機 Ollama 不套用。模型頁沒有列出可選等級，2026-11-14 實測確認：省略參數時會思考；`none` 時完全不思考，completion tokens 由約 500 降至約 140；`low`、`medium`、`high`、`max` 都會思考但看不出分級差異，連不存在的等級值也會被接受，因此只提供開關，不加入未經證實的中間等級。
- **測試與文件**：擴充 `tests/ollama-cloud-provider.test.js` 與 `tests/reasoning-effort.test.js`；`README.md` 的 Ollama Cloud 內建模型數量更新為 10，`docs/目前推理強度對應表.md` 同步更新預設模型清單、可完全關閉模型總表與 Ollama Cloud 能力表，並記錄實測依據。

## [0.51.1] - 2026-11-13

### 新增 / 改進（v0.51.1）

- **Google Gemini 預設模型新增 `gemini-4-hydrogen`**：設定頁的 Google Gemini 預設模型清單於 `gemini-4-argon` 之後新增 `gemini-4-hydrogen`（依官方 Carbon → Argon → Hydrogen 排列順序），新增 Google Gemini 提供者時預設勾選的第一項仍為 `gemini-4-carbon`；既有已儲存的提供者設定不受影響。`gemini-4-hydrogen` 完整支援 Interactions API 串流與非串流回應、65536 最大輸出 Token 上限、等級型推理強度控制（`low`、`medium`、`high`、`xhigh`，預設 `high`；舊版已儲存的 `minimal` 自動正規化為 `low`），以及代理模式下同時啟用內建 `google_search` 與自訂函式工具。
- **測試與文件**：擴充 `tests/reasoning-effort.test.js`、`tests/streaming-mode.test.js` 與 `tests/prompt-cache-conversation.test.js`；同步更新 `README.md` 與 `docs/目前推理強度對應表.md`。

## [0.51.0] - 2026-11-11

### 新增 / 改進（v0.51.0）

- **Google Gemini 預設模型新增 `gemini-4-carbon`**：設定頁的 Google Gemini 預設模型清單最前方新增 `gemini-4-carbon`（位於 `gemini-4-argon` 之前），新增 Google Gemini 提供者時預設勾選第一項；既有已儲存的提供者設定不受影響。`gemini-4-carbon` 完整支援 Interactions API 串流與非串流回應、65536 最大輸出 Token 上限、等級型推理強度控制（`low`、`medium`、`high`，預設 `medium`；舊版已儲存的 `minimal` 自動正規化為 `low`），以及代理模式下同時啟用內建 `google_search` 與自訂函式工具。
- **Gemini Google Search 免費方案警示改為依 API Key 方案層級精準顯示**：設定頁勾選「啟用 Grounding with Google Search 工具」、輸入金鑰或開啟既有 Gemini 提供者時，會對 `gemini-3.5-flash-lite` 發送一次極小 Interactions 探測請求（`input: 'OK'`、`thinking_level: 'minimal'`、`max_output_tokens: 1`、`store: false`，不觸發實際搜尋查詢、不留存伺服器紀錄），並以 API Key 的 SHA-256 雜湊指紋快取判定結果（`GEMINI_KEY_TIERS`），不儲存任何明文金鑰。僅在回應為 `429`／`403`／`400` 且錯誤內容包含 `free_tier` 指標時才顯示免費方案警示；Tier 1+ 付費金鑰或付費方案偶發的一般速率限制均保持隱藏，不再無條件顯示警告。點擊「測試連線」會強制重新驗證金鑰層級，讓升級至 Tier 1+ 的同把金鑰能即時更新狀態並隱藏警告；對話執行期啟用 `google_search` 成功或觸發免費方案配額錯誤時也會同步更新快取（免費方案配額錯誤不再重複重試，並僅在免費方案且啟用 `google_search` 時附加該提醒）。
- **測試與文件**：新增 `tests/gemini-tier-detection.test.js` 驗證 Gemini 方案層級探測、快取指紋保護、設定頁警示顯示時機與執行期同步，並擴充 `tests/reasoning-effort.test.js`、`tests/streaming-mode.test.js` 與 `tests/prompt-cache-conversation.test.js`；同步更新 `README.md` 與 `docs/目前推理強度對應表.md`。

## [0.50.4] - 2026-11-01

### 新增 / 改進（v0.50.4）

- **Ollama Cloud 內建模型清單精簡為九個**：自設定頁的 Ollama Cloud 精選模型清單移除 `deepseek-v4.1-flash`、`kimi-k2.7-code` 與 `gpt-oss:120b`，移除後依序為 `deepseek-v4.1-flash:1017`、`deepseek-v4-pro`、`mimo-v2.6-pro`、`mimo-v2.6-flash`、`muse-spark-open`、`minimax-m3.1-flash`、`minimax-m3`、`kimi-k3`、`gemma4:31b`。帶 tag 的 `deepseek-v4.1-flash:1017` 依指定保留，仍為新增提供者時預設勾選的第一項；既有已儲存的提供者設定不受影響，仍可繼續使用已勾選的模型。已移除模型的推理能力設定依專案慣例保留：不含 tag 的 `deepseek-v4.1-flash` 固定 `max` 能力（仍供 `deepseek-v4.1-flash:1017` 與已儲存設定使用）與 `kimi-k2.7-code` 的五個 `reasoning_effort` 值維持不變，已儲存這些模型名稱的使用者推理強度控制照常運作；`gpt-oss:120b` 本無推理能力設定，直接移除。
- **同步更新模型與推理強度文件**：`README.md` 的 Ollama Cloud 內建精選模型數量更新為 9，`docs/目前推理強度對應表.md` 同步 Ollama Cloud 預設模型清單、相關推理支援表與可完全關閉模型總表，並補充已移除模型的能力保留說明。

## [0.50.3] - 2026-11-01

### 新增 / 改進（v0.50.3）

- **Ollama Cloud 內建模型新增 MiMo-V2.6 系列**：設定頁的 Ollama Cloud 精選模型清單新增 `mimo-v2.6-pro` 與 `mimo-v2.6-flash`，插在 DeepSeek 系列之後、`muse-spark-open` 之前，內建清單由 10 個增加為 12 個。新增 Ollama Cloud 提供者時預設勾選的第一項維持 `deepseek-v4.1-flash:1017`，既有已儲存的提供者設定不受影響。這兩個模型頁只標示 thinking 能力，未列出可切換的思考模式，依查核政策不加入推理強度控制，request 不送出 `reasoning_effort`。
- **同步更新模型與推理強度文件**：`README.md` 的 Ollama Cloud 內建精選模型數量更新為 12，`docs/目前推理強度對應表.md` 同步 Ollama Cloud 預設模型清單與兩張推理支援表，並補上 MiMo-V2.6 官方模型頁連結。

## [0.50.2] - 2026-10-31

### 新增 / 改進（v0.50.2）

- **工具輸出長度上限可自行調整**：進階設定的「工具呼叫」區塊新增兩個欄位，變更會自動儲存，於下次任務生效：
  - 「read_page／get_page_text 預設回傳字元數」：模型未指定 `max_chars` 時使用，預設 12000，範圍 200～60000。工具說明中的預設值會跟著設定顯示，模型仍可在每次呼叫時自行指定 `max_chars`。
  - 「工具結果送回模型的字元上限」：每個工具結果轉成 JSON 後送回模型的上限，預設 6000，範圍 1000～200000。OpenAI 相容（含 Responses API）、Gemini 與 Anthropic 的工具迴圈都改用此設定。工具軌跡 UI 的 JSON 預覽仍固定 6000 字元。
- **測試**：新增 `tests/tool-output-limits.test.js`，驗證設定頁與執行端的正規化規則一致、設定值會在任務開始時載入，以及 OpenAI 相容迴圈依設定截斷送回模型的工具結果。

### 修正 / 更新（v0.50.2）

- **技能管理的「內建」標籤垂直置中**：同時顯示「內建」標籤與「編輯」按鈕的列（例如 `/summary`），標籤原本會被較高的按鈕撐高而使文字偏上；現在標籤與按鈕一律垂直置中，與其他內建技能列一致。
- **調整技能列的按鈕順序**：「編輯」按鈕改放在「內建」標籤左側，讓「內建」標籤在每一列都靠右對齊。
- **刪除按鈕改用 ✕ 圖示**：技能管理與 AI 提供者清單的刪除按鈕，圖示由 🗑️ 改為白色 ✕，避免圖示與紅色底色太接近而不易辨識；按鈕維持紅色。
- **開發設定**：`.gitignore` 新增 `*.local.json`，避免本機設定檔被加入版本控制。

## [0.50.0] - 2026-10-22

### 新增 / 改進（v0.50.0）

- **Anthropic 預設模型改為 Claude 5.5 系列**：新增 Anthropic 提供者時，預設模型清單改為 `claude-haiku-5-5`、`claude-sonnet-5-5`、`claude-opus-5-5` 與 `claude-fable-5-1`，順序沿用使用者指定；未設定使用中模型時的備援值同步改為 `claude-haiku-5-5`。既有已儲存的提供者仍保留原本的模型清單與使用中模型。這四個模型尚未加入推理能力表，介面不顯示推理強度控制，request 也不送出 `thinking` 或 `output_config`。
- **Groq 預設模型精簡為兩個**：Groq 預設模型清單改為 `qwen/qwen3.8-27b` 與 `openai/gpt-oss-120b`，新增提供者時預設勾選第一項 `qwen/qwen3.8-27b`。既有已儲存設定仍保留原本勾選的模型；`qwen/qwen3-32b` 與 `llama-3.3-70b-versatile` 不再列為預設。
- **OpenRouter 預設模型更新為十個 routes**：預設清單依序改為 `openai/gpt-6.1-sol`、`openai/gpt-6-luna`、`openai/gpt-6-sol`、`openai/gpt-6-astra`、`qwen/qwen3.8-flash`、`qwen/qwen3.8-27b`、`z-ai/glm-5.3-flashx`、`z-ai/glm-5.3`、`deepseek/deepseek-v4.1-flash-1017` 與 `deepseek/deepseek-v4.1-flash`，新增提供者時預設勾選 `openai/gpt-6.1-sol`。既有已儲存設定與舊 routes 的推理能力設定維持不變；新 routes 尚未查核 reasoning metadata，因此不加入推理強度控制。
- **Anthropic 供應商接上頁面工具**：Anthropic 現在與 Gemini、OpenAI、Azure OpenAI 與 OpenAI Compatible 一樣，可在代理模式下呼叫頁面工具。工具定義改用 Anthropic 的 `input_schema` 描述；模型回應的 `tool_use` 區塊會轉成既有的工具執行流程，執行結果再包成 `tool_result` 區塊送回模型，模型據此繼續回答。
- **Anthropic 串流支援思考區塊與工具參數**：串流解析新增 `thinking_delta`、`signature_delta` 與 `input_json_delta` 事件，可在對話中顯示思考內容，並在工具回合中正確組出工具參數。
- **Anthropic 工具回合保留思考區塊**：工具回合的 assistant 訊息會原樣帶回 `thinking`、`redacted_thinking` 與 `tool_use` 區塊，避免 API 因思考區塊遭修改而回傳 400。跨輪對話也會保存思考區塊，維持擴充思考的連續性。
- **Anthropic 支援原生網路搜尋**：Anthropic provider 設定新增「啟用 Web search 工具」選項（預設關閉），啟用後詢問模式與代理模式都會帶上 Anthropic 的 `web_search_20250305` server tool。搜尋由 Anthropic 伺服器執行，AskPage 會保留 `server_tool_use`、`web_search_tool_result`、`citations`、`encrypted_content` 與 `encrypted_index`，在回覆末尾列出參考來源，並處理 `pause_turn` 續跑；代理模式可同時使用頁面工具與網路搜尋。串流與非串流路徑都支援，新增 `tests/anthropic-web-search.test.js` 覆蓋工具格式、串流區塊、暫停續跑與混合工具回合。
- **代理模式提高 Anthropic 輸出額度**：代理模式的 `max_tokens` 由詢問模式的額度提高至 32768，讓思考、工具呼叫 JSON 與最終回答共用額度時不會被截斷。手動思考預算模式仍沿用原本的「預算加回答空間」計算。
- **新增 `lib/anthropic-tools.js`**：把 Anthropic 工具回合的純邏輯（工具 schema 轉換、串流事件累積、思考區塊保留、工具結果組裝）獨立成模組，與 `lib/tool-policy.js`、`lib/tool-governance.js` 使用相同的載入方式，並納入測試覆蓋。
- **新增內容腳本共用作用域的測試**：新增 `tests/content-script-scope.test.js`，依 Chrome 的行為把所有內容腳本載入同一個全域作用域，能抓到不同檔案重複宣告頂層常數、導致內容腳本載入失敗的問題。

### 修正 / 更新（v0.50.0）

- **強化 `/bump-and-release` 技能的版本類型解析**：`minor`、`minor version`、`minor bump`、`次版本` 等說法現在都會判定為 minor bump，`major`、`major version`、`主版本` 等說法判定為 major bump；slash command 後方的參數會納入解析，不再因多了 `version` 而回退成 patch。若直接指定目標版本且符合單一層級提升，會採用對應類型；同時出現衝突類型或非單一層級版本時停止確認。此變更只影響發行流程，不改變擴充功能執行期行為。
- **新增「頁問：詢問模式與代理模式」說明文件**：新增 `docs/頁問-詢問模式與代理模式.html`，整理詢問模式與代理模式的差異、頁面工具與網路搜尋工具的使用方式，以及相關設定與操作說明，作為使用者與開發者的共同參考。
- **同步更新模型與推理強度文件**：`docs/目前推理強度對應表.md` 同步記錄 Anthropic、Groq 與 OpenRouter 的最新預設模型，說明 Anthropic 新預設模型尚未加入推理能力表、Groq 舊模型退役，以及 OpenRouter 舊 routes 的能力保留狀態。
- **補上 Anthropic 工具回合的錯誤判斷**：缺少 `id` 或名稱的工具呼叫改為回報格式不正確的工具呼叫，不再送出無法對應的請求；達到輸出長度上限時回報輸出上限，取代原本籠統的空白回應訊息。兩種訊息都補上五種語系。
- **修正 Anthropic 工具模組與內容腳本重複宣告常數**：`lib/anthropic-tools.js` 與 `content.js` 同時宣告 `TOOL_RESULT_PREVIEW_MAX_CHARS`，而 content script 的所有檔案共用同一個全域作用域，載入時會拋出 `SyntaxError: Identifier 'TOOL_RESULT_PREVIEW_MAX_CHARS' has already been declared`，導致整個內容腳本無法載入。工具結果的長度上限改由 `content.js` 傳入，模組內使用獨立名稱作為預設值。
- **移除已無用途的代理模式降級訊息**：Anthropic 已支援工具呼叫，`agentToolFallbackMessage` 從五種語系移除。OpenAI 相容端點的工具降級提示維持不變。
- **同步更新工具與串流文件**：`docs/TOOLS.md` 與 `docs/目前串流回應邏輯與 Provider 支援狀態.md` 改為描述 Anthropic 的工具支援方式，不再宣稱 Anthropic 沒有工具。

## [0.49.0] - 2026-10-20

### 新增 / 改進（v0.49.0）

- **工具呼叫輪數上限可自行調整**：進階設定新增輪數上限欄位，預設為 50，接受正整數並自動儲存；無效值回復預設。每輪可包含多個工具呼叫，達到上限時中止任務。設定於下次任務生效，執行中的任務維持原有上限。
- **代理模式背光支援固定配色與自訂色碼**：提供琥珀色、天藍色、青綠色、翡翠綠、紫羅蘭與玫瑰紅六種固定配色，預設維持琥珀色。支援三位或六位十六進位色碼，並提供深色與淺色背景的即時動畫預覽；無效輸入不覆寫設定。預覽與實際頁面共用配色資料，顏色於下次任務生效，並遵循系統減少動態效果偏好。
- **新增可下載且遮蔽敏感資料的偵錯模式**：在進階設定啟用後，可從發生問題網頁的 F12 Console 執行 `askpageDebug.download()` 下載 JSON 紀錄，也可在設定頁複製指令。紀錄包含任務、工具輪次與耗時、API 狀態、用量及錯誤摘要，各分頁獨立在記憶體保留最近 500 筆事件、容量上限 1 MiB；預設關閉，停用或重新整理分頁會清除紀錄。不收錄完整對話、頁面文字、圖片、原始工具程式碼、請求本文或授權標頭，並於收集與匯出時遮蔽已知 API Key、常見憑證與網址查詢參數等敏感值。下載不會上傳資料。

### 修正 / 更新（v0.49.0）

- **修正有效頁面目標仍無法點擊的錯誤**：單一動作目標解析器補回動作工具需要的 `element`，解決 `click` 讀取 `disabled` 時出現 `Cannot read properties of undefined` 的問題，並修正共用此解析器的 `type` 與 `select_option` 目標資料。保留無效、失效與折疊區段目標的既有檢查。
- **修正部分串流回應缺少 Token 用量**：OpenAI、Azure OpenAI、Ollama 與 Ollama Cloud 的 Chat Completions 串流明確加入 `stream_options.include_usage: true`，保留既有串流選項且不修改原始請求物件。DeepSeek、OpenRouter 與其他提供者不自動加入此參數，Responses API 維持原有用量路徑。回歸測試涵蓋最後一個空 `choices` 用量區塊與統計文字；實際 API 呼叫確認 OpenAI 與 Ollama Cloud 加入參數後取得用量、Azure OpenAI 成功回傳用量，以及 OpenRouter 與 Groq 無須加入參數即可取得用量。未取得上游用量時不虛構數值。
- **偏好設定分頁更名並調整區塊間距**：一般設定更名為進階設定，同步更新五種語系與 README；相鄰設定卡片加入 16px 間距，避免區塊緊貼。新增設定的說明文字、輸入驗證與語系一併補齊。
- **封裝與回歸檢查同步更新**：共用背光模組納入本機封裝、手動建構、品質檢查與正式發布套件；新增偵錯腳本的 ESLint 檢查，以及工具輪數、配色、動作目標、偵錯遮蔽與串流用量回歸測試。更新擴充功能後，須重新載入擴充功能並重新整理所在網頁，才會套用新版內容腳本、配色與偵錯入口。

## [0.48.1] - 2026-10-20

### 修正 / 更新（v0.48.1）

- **修正串流工具呼叫被誤合併而無法解析參數**：OpenAI 相容串流改為優先依工具呼叫 `id` 識別資料；不同 `id` 即使共用 `index`，仍保留各自的工具名稱與 JSON 參數，避免出現 `get_page_textread_page`、參數物件直接串接及後續工具執行失敗。省略 `id` 的後續片段仍依索引接續目前呼叫，並保留一般交錯分段與延後提供 `id` 的支援。新增回歸測試；已於 Chrome 使用 Ollama Cloud 的 `minimax-m3.1-flash` 與代理模式，完成 DevFest Taipei 2026 頁面的摘要提問。
- **Ollama Cloud 內建模型清單改用最新雲端模型並重新排序**：設定頁內建的 Ollama Cloud 模型清單由 8 個改為 10 個，依序為 `deepseek-v4.1-flash:1017`、`deepseek-v4-pro`、`deepseek-v4.1-flash`、`muse-spark-open`、`minimax-m3.1-flash`、`minimax-m3`、`kimi-k2.7-code`、`kimi-k3`、`gemma4:31b`、`gpt-oss:120b`。新增 Ollama Cloud Provider 時預設勾選的第一項改為 `deepseek-v4.1-flash:1017`；已勾選舊模型（`glm-5.3-flash`、`deepseek-v4-flash`）的使用者仍會保留原有設定並可繼續使用。移除的 `glm-5.3-flash` 與 `deepseek-v4-flash` 保留既有推理強度能力設定，讓已儲存這些名稱的使用者維持原有推理強度控制。
- **Ollama Cloud 的 `deepseek-v4-pro` 與 `deepseek-v4.1-flash` 固定使用最高推理強度**：這兩個模型只提供 `max` 等級，設定頁完全隱藏推理強度控制（不顯示滑桿，也無法選擇 `none` 或 `high`），request 固定送出 `reasoning_effort: "max"`。`kimi-k2.7-code` 的五個 OpenAI 相容 effort 值維持不變。
- **品質檢查改為執行真實的測試套件**：`.github/workflows/quality-check.yml` 過去只做 ESLint 檢查，專案既有的 30 個測試檔（`tests/run-all.js`）從未在 CI 中執行過。現新增「執行測試套件」步驟實際執行 `npm test`，讓測試失敗會讓品質檢查 job 失敗，而不只是本地跑過。
- **品質檢查工作流程收斂權限**：新增 `permissions: contents: read` 將工作流程權限限制為唯讀，並在 `actions/checkout` 加上 `persist-credentials: false`，避免 GITHUB_TOKEN 被寫入 `.git/config`。
- **品質檢查摘要補上測試項目**：「程式碼品質總結」的檢查項目清單原本沒有測試項目，與實際執行的步驟不符，現補上「✅ 單元測試套件 (npm test)」。
- **AGENTS.md 測試說明修正**：`AGENTS.md` 的 Testing 段落原本註記「Currently no automated tests」，與現有 30 個測試檔不符，已更正。

## [0.48.0] - 2026-10-20

### 新增 / 改進（v0.48.0）

- **新增工具治理層，將工具執行與風險判定拆開**：新增 `lib/tool-policy.js`（風險分類）與 `lib/tool-governance.js`（治理決策與稽核），`content.js` 內的 `executeToolCall` 改為薄轉接層，既有工具實作（`executeToolCallUngoverned`）行為完全不變。風險分為 `read-only`、`reversible-mutation`、`external-side-effect`、`high-impact`、`unknown` 五級；`type` / `select_option` / `fill_form_fields` 雖只填值，但實作會派發 `input` / `change` / `blur` 事件，checkbox 與 radio 更是呼叫原生 `.click()`，頁面若綁定自動送出或 `onchange` 導向就會產生外部副作用，因此歸為 `external-side-effect`；`type` / `fill_form_fields` 帶 `submit: true` 會送出表單，同樣升級為 `external-side-effect`。政策層的布林正規化與 `content.js` 的 `coerceBooleanValue` 保持一致（`'true'`、`'yes'`、`1`、`'on'` 等視為 `true`），避免政策與實際執行對同一參數給出不同結論。未知工具一律落在 `unknown`，且查詢對照表只認取自己的屬性，`constructor`、`toString`、`__proto__` 等繼承自 `Object.prototype` 的名稱同樣視為未知。所有 provider（OpenAI、OpenAI Responses、Gemini）改為共用同一份工具定義來源，工具描述前統一加上 `[tool-risk: …]` 標註，確保模型看到一致的工具描述。
- **參數快照不會因 `__proto__` 產生原型污染**：快照改用 `Object.create(null)` 搭配 `Object.defineProperty` 建立自己的資料屬性，避免 JSON 解析出的 `"__proto__"` 鍵走成 prototype setter，讓快照憑空繼承出 `submit` 等旗標而與原始參數不一致。
- **治理模式與核准掛鉤**：預設為 `observe` 模式，只分類、只稽核，**不擋任何現有行為**，因此這次改動不影響使用者既有體驗。`enforce` 模式為 fail-closed：治理模組不可用、缺少核准機制、核准被拒或拋錯、核准後缺少或未通過 target/precondition 驗證時，一律擋下執行；核准的參數為不可變快照；稽核寫入失敗（同步拋錯與非同步拒絕）與工具執行結果隔離；核准與前置驗證等待期間保留既有的任務取消語意。核准 UI 尚未實作，治理層改以 `toolContext.requestToolApproval` / `validateToolPrecondition` / `onToolAudit` 掛鉤形式開放。
- **測試與文件**：新增 `tests/tool-policy.test.js`、`tests/tool-governance.test.js`、`tests/governed-execution.integration.test.js`、`tests/governance-runtime-guard.test.js` 與 `tests/governed-content-integration.test.js`，涵蓋風險分類、參數升級、參數正規化與執行層一致、fail-closed 語意、參數快照與原型污染防護、未知工具（含 `constructor` 等繼承名稱）必須要求核准、TOCTOU 前置驗證、稽核隔離、取消語意與各 provider 定義一致性；`tests/gemini-interactions.test.js` 改為擷取共用的工具定義片段；新增 `docs/GOVERNED_TOOL_EXECUTION.md` 說明架構、模式、核准契約與目前邊界；`npm run lint` 新增 `lint:governance` 檢查治理層檔案。

### 修正 / 更新（v0.48.0）

- **修正自訂 API Endpoint 的 SSRF 風險（CWE-918）**：新增 `endpoint-utils.js`，在使用者設定自訂 endpoint（Azure OpenAI、OpenAI Compatible、本機 Ollama）時統一驗證。遠端 endpoint 必須使用 `https://`；`http://` 僅允許 `localhost` 與私有網路位址（含 `127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`::1` 與 IPv4-mapped IPv6 形式如 `::ffff:127.0.0.1`）。不符合時在設定頁直接顯示「遠端 API Endpoint 必須使用 HTTPS；HTTP 僅允許 localhost 或私有網路位址」。同時拒絕 provider 以重新導向的方式轉發請求到未驗證的主機，並忽略未經驗證的舊版 endpoint 設定欄位。Gemini、OpenAI、Anthropic、DeepSeek、OpenRouter、Groq、Mistral、Meta 與 Ollama Cloud 固定使用官方 endpoint，不接受自訂主機。
- **設定檔匯入會檢查 endpoint 安全性**：匯入設定檔時會一併驗證其中的 endpoint，若包含無效或不安全的 endpoint 則拒絕匯入並提示「匯入失敗：設定檔包含無效或不安全的 API Endpoint」；若設定檔含有自訂 endpoint，匯入前會額外顯示確認提示，說明 API Key 可能會傳送到這些主機。
- **治理層不可用時仍會留下稽核紀錄**：`enforce` 模式下若治理模組未能載入，原本會直接回傳阻擋結果而不呼叫 `toolContext.onToolAudit`，導致最需要被診斷的 fail-closed 情境反而沒有稽核紀錄。現在 `content.js` 會先送出與 `buildToolAuditRecord` 相同欄位契約的 `blocked` 稽核紀錄（`risk: unknown`、`decision: block`、`error: governance-module-unavailable`）再回傳阻擋結果，稽核寫入失敗仍與工具執行結果隔離。
- **深層巢狀參數不會耗盡呼叫堆疊**：工具參數來自模型輸出，屬於不可信輸入；原先遞迴快照深層 JSON 會在政策判定與既有錯誤處理之前就以 `RangeError: Maximum call stack size exceeded` 中斷整輪代理（`observe` 模式亦然）。現在快照設有 32 層深度上限，超過時擲出可辨識的 `ToolArgumentSnapshotError`，並由治理層轉成失敗的工具結果（`success: false`）與 `blocked` 稽核紀錄，不讓整輪代理中斷。
- **新增治理層觀察方式文件**：新增 `docs/工具治理層觀察方式.md`，說明如何觀察治理層的實際運作狀態（DevTools Network 看風險標註、跑測試看完整治理決策、在 `content.js` 加 console 觀察點），並記錄稽核紀錄的欄位定義、完整的 `decision` / `approval` / `outcome` 值清單、fail-closed 情境對照表與風險分類對照表。文件中說明現況：治理層確實在跑，但現行 `toolContext` 沒有 `onToolAudit` 掛鉤，稽核紀錄被靜默丟棄，DevTools console 看不到任何東西。
- **新增端點驗證測試**：新增 `tests/endpoint-utils.test.js`，涵蓋 HTTPS 要求、私有網路位址判定、IPv4-mapped IPv6 形式、重導向拒絕與舊版 endpoint 欄位忽略等情境。

## [0.47.3] - 2026-10-14

### 新增 / 改進（v0.47.3）

- **Google Gemini 預設模型新增 `gemini-4-argon` 並移除 `gemini-3.7-flash` 與 `gemini-3.5-flash`**：Gemini 提供者預設模型清單最前方新增 `gemini-4-argon`，並移除 `gemini-3.7-flash` 與 `gemini-3.5-flash`；已勾選這兩個舊模型的使用者仍會保留設定並可繼續使用。`gemini-4-argon` 完整支援 Interactions API 串流與非串流回應、65536 最大輸出 Token、等級型推理強度控制（`low`／`medium`／`high`，預設 `medium`；舊 `minimal` 設定自動正規化為 `low`），以及代理模式下同時啟用內建 `google_search` 與自訂函式工具（`doesGeminiModelSupportCombinedTools` 擴充支援 `gemini-4` 前綴）。
- **文件與測試同步更新**：`README.md` 支援模型清單、`docs/目前推理強度對應表.md` 與單元測試（`tests/reasoning-effort.test.js`、`tests/prompt-cache-conversation.test.js`、`tests/streaming-mode.test.js`）同步更新。

## [0.47.2] - 2026-10-12

### 修正 / 更新（v0.47.2）

- **修正關閉對話框後再次開啟時內容空白與無法按 `Enter` 送出提問**：當已有對話紀錄（例如執行 `/summary` 後點擊網頁關閉對話框）並再次啟動 AskPage 時，`createDialog()` 在渲染歷史用戶訊息時會呼叫 `appendUserMessageActions()`，但 `USER_MESSAGE_COPY_ICON_SVG` 等圖示常數與對話框內部狀態變數原本宣告在歷史渲染區段之後，觸發 Temporal Dead Zone（TDZ）`ReferenceError` 並中斷後續初始化，導致歷史訊息未顯示、`Enter` 送出與關閉事件未完成綁定。現已將相關常數與狀態變數統一提升至歷史渲染前宣告，並支援在串流生成期間關閉再重開對話框時即時保留並持續更新串流中的回答。
- **修正思考、執行工具步驟及串流生成答案時滑鼠移入對話框的閃爍問題**：AI 任務執行期間對話框不再因焦點不在內部或節點重繪短暫失焦而進入半透明狀態（`data-askpage-dimmed="true"`），且 `setDialogDimmed()` 僅在狀態實際改變時寫入屬性；思考摘要與工具執行步驟（`.askpage-tool-trace`）改為原位更新（in-place DOM update）與即時捲動，保留既有 `<details>`／`<summary>` 節點與 `:hover` 狀態；同時移除對話框的 `backdrop-filter` 與 `::before` 的 `mask-image`、調整 `contain: layout style` 並將脈衝動畫改為僅動畫化 `opacity`，以及快取 Shadow Host 隔離樣式檢查，消除 Chromium 合成層（RenderSurface）在滑鼠 hover 時的整塊重繪閃爍。
- **新增回歸測試**：`tests/user-message-actions.test.js` 補上重開對話框 TDZ 防護、串流期間關閉重開保留回答，以及思考／工具步驟原位更新與防閃爍設定的回歸測試。

## [0.47.1] - 2026-10-10

### 修正 / 更新（v0.47.1）

- **修正嚴格 CSP 網站上貼圖、上傳與截圖縮圖顯示為破圖**：在設有 `img-src 'self'` 的網站（例如 personalagentprotocol.org）貼上或上傳圖片時，輸入區縮圖與送出後訊息中的縮圖會顯示成破圖，但圖片其實已經送給模型。原因是頁面 CSP 會擋下內容腳本建立的 `data:` 與 `blob:` 圖片；現在 `<img>` 載入失敗時，會改用 `createImageBitmap` 解碼並畫到 canvas 顯示（縮圖最長邊 480px，canvas 不受 CSP 限制），一般網站仍維持原本的 `<img>`。截圖縮圖與切換截圖模式時的測試截圖同樣套用，測試截圖的尺寸資訊與點擊開啟預覽也維持運作。
- **修正嚴格 CSP 網站上原圖預覽視窗看不到圖**：點擊縮圖開啟的預覽視窗原本以 blob HTML 開窗，但 blob 與 `about:blank` 文件都會繼承頁面 CSP，圖片同樣會被擋下。現改為在點擊當下同步開啟空白視窗，並以 DOM API、CSSOM 與 canvas（最長邊 4096px）建立內容，不使用 `<style>`，避免被不允許 inline style 的頁面攔截；預覽頁網址由 `blob:` 變為 `about:blank`，版面與文字維持不變。
- **已知限制**：換成 canvas 的縮圖在切換語系時不會更新 `aria-label`（`<img>` 的 `alt` 仍會更新）。
- **新增回歸測試**：`tests/image-csp-fallback.test.js` 涵蓋正常載入維持 `<img>`、被 CSP 擋下時改畫 canvas、解碼失敗時保留原圖並輸出警告、canvas 沿用原樣式與屬性，以及預覽視窗的開窗與內容建立流程。

## [0.47.0] - 2026-10-08

### 新增 / 改進（v0.47.0）

- **用戶提問訊息移除「你: 」前綴並支援 Hover 複製與原地編輯**：對話框中的用戶訊息不再顯示「你: 」前綴；滑鼠移至用戶訊息時，右下方會平滑浮現「複製」與「編輯」圖示按鈕及上方深色提示框（預留底部空間，零版面跳動）。點擊「複製」會將原始提問文字寫入剪貼簿並顯示勾選與「已複製！」回饋；點擊「編輯」則在原訊息泡泡內展開多行編輯框與「取消」、「送出」按鈕（支援 `Enter` 送出、`Shift+Enter` 換行、`Escape` 取消編輯且不關閉對話框），送出後自動截斷該輪之後的對話紀錄與畫面訊息並重新向 AI 提問。五種語系與單元測試同步更新。

### 修正 / 更新（v0.47.0）

- **修正 Gemini Interactions CORS 預檢 403**：串流與非串流請求改由擴充功能背景服務工作者送出，重用現有 Port 通道傳遞回應；背景通道僅允許 Gemini `interactions` 端點，保留 API revision、HTTP 狀態與取消請求。回歸測試模擬頁面直接 fetch 被 CORS 攔截，並經實際背景通道驗證完整工具迴圈與回應儲存。
- **Gemini 遷移至 Interactions API**：詢問與代理模式使用 `/v1beta/interactions`（`Api-Revision: 2026-05-20`），支援 step SSE 與非串流回應；思考摘要、回答、分段工具參數分開處理，工具結果以 `function_result` 回傳。stateless 對話保留完整 thought、內建工具與 function steps，包括沒有摘要的 signature，後續提問與切換模型皆原樣重送，清除對話時一併刪除。
- **更新 Gemini thinking 控制與用量**：3.8／3.7 Flash 移除不支援的 `minimal`，舊值轉為 `low`；2.5 改用等級控制，舊 Token 預算轉成近似等級，Flash-Lite 的「模型預設」省略等級。詢問與代理皆啟用可用的摘要，新增五種語系標籤；用量支援 Interactions 的思考、輸出、工具與快取 tokens。`incomplete`、失敗與串流中斷不當作完整答案。
- **Gemini 快取改用隱式快取**：Interactions API 不支援 explicit `cachedContents`，移除快取物件建立與過期重試，固定頁面前綴供供應商快取重用。同步更新 README、推理／串流／提示詞文件並補上回歸測試。

## [0.45.5] - 2026-09-28

### 修正 / 更新（v0.45.5）

- **調整繁體中文 Token 用量統計明細**：明細改用半形括號並在括號前留空格；Gemini 本輪新建的快取標籤由「快取（新建）」改為「新快取」，避免巢狀括號並讓標籤更精簡。README 與相關測試同步更新。

## [0.45.4] - 2026-09-24

### 修正 / 更新（v0.45.4）

- **品質檢查改用專案既有 ESLint 設定**：`.github/workflows/quality-check.yml` 過去會在 CI 中以內嵌的精簡設定覆寫專案的 `package.json` 與 `.eslintrc.js`，缺少 `hljs`、`renderMathInElement` 全域變數與大部分專案規則，導致 `content.js` 出現 4 個 `no-undef` 誤報，且因 `continue-on-error: true` 使 lint 失敗時 job 仍顯示成功。現改以 `npm ci` 安裝並直接使用已提交的設定，lint 錯誤會讓品質檢查失敗。
- **發布流程略過已發布的版本**：`.github/workflows/release.yml` 在每次推送 `main` 時都會執行，版本號未提升時會重複上傳同一版本，並因 Chrome Web Store 回傳 `ITEM_NOT_UPDATABLE` 而顯示失敗。新增 `check-release` job，若 `v<version>` 標籤已存在就略過發布；重新執行 workflow 或以 `workflow_dispatch` 手動觸發時仍會發布，保留補救失敗發布的途徑。
- 本版僅調整 CI/CD 流程，擴充功能本身的行為沒有變更。

## [0.45.3] - 2026-09-24

### 新增 / 改進（v0.45.3）

- **OpenAI 預設模型改為 GPT-6 Astra／Sol／Luna**：OpenAI 提供者預設模型清單最前方新增 `gpt-6-astra`、`gpt-6-sol` 與 `gpt-6-luna`，並移除 `gpt-5.5`、`gpt-5.4` 與 `gpt-5.3`；已勾選這三個舊模型的使用者仍會保留並可繼續使用。GPT-6 家族一律改走 Responses API 並採推理模型參數（`max_completion_tokens`、不送 `temperature`），避免被當成非推理模型送往 Chat Completions，代理模式的工具呼叫也可正常運作；最大輸出 128000 Token。推理強度控制方面，`gpt-6-sol` 與 `gpt-6-luna` 提供 `none` 至 `max`，`gpt-6-astra` 提供 `low` 至 `max`（官方不支援 `none`，因此沒有「關閉」選項），三者預設皆為 `medium`；以 `gpt-6-*` 開頭的 Azure OpenAI Deployment 也會套用對應能力。
- **DeepSeek 預設模型改為 `deepseek-flash` 與 `deepseek-v4-pro`**：DeepSeek 已推出 DeepSeek-V4.1-Flash（模型名稱 `deepseek-flash`）並退役 V4-Flash，提供者預設清單以 `deepseek-flash` 取代 `deepseek-v4-flash`；`deepseek-flash` 支援串流回應與推理強度控制（`none`／`low`／`high`／`max`，預設 `high`）。已勾選 `deepseek-v4-flash` 的使用者不受影響，DeepSeek 官方目前仍暫時將其轉送至 V4.1-Flash；另依官方公告，自 2026-09-14 起 `deepseek-v4-pro` 在 V4.1-Pro 推出前實際由 V4.1-Flash 回應。
- **文件同步更新**：README 支援模型清單、目前推理強度對應表與串流回應邏輯文件同步更新上述模型與官方依據。

## [0.45.2] - 2026-09-16

### 修正 / 更新（v0.45.2）

- **追問時的提示詞快取親和鍵改以內容雜湊穩定沿用**：非代理模式的 `prompt_cache_key` 原本是每次對話產生的隨機 UUID，內容腳本一重載（整頁重載、SPA 換頁）就更換，即使頁面內容完全相同也會被供應商重新路由到沒有快取的後端，追問時命中率因此飄移。現在改用「系統提示＋頁面內容＋`providerType`＋模型」的內容雜湊（`askpage:inquiry:`），同一頁面重新整理後仍沿用同一條路由；代理模式維持原本只依快照內容計算的 `askpage:agent:` 鍵。
- **`prompt_cache_key` 覆蓋 `openai-compatible` 與 `deepseek`，並新增供應商拒收時的自動回退**：這兩種供應商型別過去完全沒有送出親和鍵，經過會輪替後端的閘道時命中與否只能靠運氣。現在與 OpenAI、Azure、OpenRouter 走同一條路徑；並新增 `sendRequestWithPromptCacheKeyFallback`，當供應商以 400 表明不接受 `prompt_cache_key`（`unknown`／`unsupported`／`unrecognized`／`not allowed`／`extra field`）時，會自動拔掉該欄位重送一次。原本只有 Azure 具備的回退行為，現在所有 OpenAI 相容工具迴圈共用同一個包裝。
- **修正實際命中卻顯示成 0 的 Token 統計**：cached tokens 過去採「取第一個有限值」，因此閘道同時回傳 `prompt_tokens_details.cached_tokens: 0` 與 `prompt_cache_hit_tokens` 時，真正命中的數字會被 0 蓋掉，統計上看起來像命中遺失。現在改取候選欄位（`cached_tokens`、`cachedContentTokenCount`、`cacheTokensDetails` 合計、`cache_read_input_tokens`、`prompt_cache_hit_tokens`）的最大值，快取寫入欄位同樣處理。
- **Gemini 快取區分「新建」與「命中」**：Gemini 的 explicit `cachedContents` 即使每一輪重新建立，回應仍會回報 cached tokens，統計上無從分辨真假命中。現在 `getOrCreateGeminiExplicitCache` 會回報本輪是否真的建立快取，該輪 cached 用量改列為「快取（新建）」，與既有的「快取」命中分開顯示；五種語系同步新增 `usageCacheCreated`。
- **README 補充提示詞快取的已知限制**：說明各家快取壽命差異、親和鍵行為，以及 endpoint 若在多個帳號／後端之間輪替（例如 LiteLLM 之類的閘道）時，命中率由供應商路由決定。

## [0.45.1] - 2026-09-11

### 修正 / 更新（v0.45.1）

- **嚴格 CSP 頁面改經背景服務工作者載入語系檔**：在 Azure 入口與 Azure Web Apps 等設有嚴格 Content-Security-Policy 的頁面，內容腳本直接 `fetch` 擴充功能內部 `_locales` 檔案會被頁面 `connect-src` 政策攔截並拋出 `TypeError: Failed to fetch`。現改為直接讀取失敗時自動經 `get-locale-catalog` 訊息請背景服務工作者讀取，該路徑不受頁面 CSP 限制；直接讀取失敗只記為 `debug`，兩條路徑皆失敗才輸出原有警告。嚴格 CSP 頁面不再出現語系檔載入失敗警告，一般頁面仍優先直接讀取。
- **避免 KaTeX 在怪異模式頁面輸出警告與中斷公式渲染**：瀏覽缺少標準 doctype 的怪異模式頁面時，KaTeX 頂層的 `document.compatMode` 檢查會輸出主控台警告並將渲染函式替換為拋出例外的版本。由於第三方網站的 doctype 非擴充功能所能控制，且對話視窗有獨立容器與樣式隔離，已移除該檢查，怪異模式頁面仍可正常渲染 LaTeX 公式。

## [0.45.0] - 2026-09-11

### 新增 / 改進（v0.45.0）

- **代理模式改以帶 ref 的精簡 Accessibility 快照為預設頁面上下文**（#27）：不再每次把整包過濾後 HTML 塞進系統訊息。快照只保留角色、名稱、狀態與可操作元素的 `eN` ref，折疊導覽、頁尾等 landmark，省略連結 URL，並受可設定的 Token 預算（預設 8000）控制；超出預算時優先保留含選取範圍與視窗內的區段，其餘折疊成可展開的標題行。實測 GitHub 儲存庫頁首輪輸入由約 68K tokens 降至數千 tokens。
- **新增按需讀取工具 `read_page`、`find`、`get_page_text`**：模型可展開折疊區段、以文字或角色搜尋元素取得 ref、讀取純文字；只有要修改樣式或 DOM 結構時才對最小子樹讀取 HTML（`read_page(mode='html')` 並可限制 `depth` 與 `max_chars`）。
- **新增以 ref 為參數的動作工具 `click`、`type`、`select_option`**：一般點擊、輸入、選取不再需要模型撰寫 JavaScript；動作後以 `MutationObserver` 觀察約 400 ms，只回傳受影響子樹（最近的 dialog / menu / form / list / landmark，預算約 1500 tokens）、頁面變更旗標與新對話框提示，網址改變時提示重新讀取快照，不重送整頁。
- **`inspect_form_fields` / `fill_form_fields` 支援 ref**：欄位與選項描述附上 ref，填表可直接以 ref 指定欄位，不必再靠 CSS selector 或模糊比對。
- **`run_js` 可用 `askpage.ref('e12')` / `askpage.refs('e12')` 取得快照元素**：執行前暫時標記、執行後一律清除，不留下 DOM 汙染。
- **設定頁新增「代理模式頁面上下文」**：可切換精簡快照 / 完整 HTML（回退用）並調整快照 Token 預算；五種語系同步更新。
- **系統提示詞加入工具使用階梯**：由便宜到昂貴引導模型先用快照與 `find`，再用 ref 動作，最後才取 HTML；並說明 ref 的有效期與失效處理。

### 修正 / 更新（v0.45.0）

- **Gemini 工具回傳未截斷**：`functionResponse` 現在與 OpenAI 路徑一致，超過 6000 字元時改包成 `{ truncated, preview, note }`，避免 `run_js` 回傳整段 HTML 灌爆上下文。
- **`docs/TOOLS.md` 補上 `get_page_metadata` 與 Anthropic 無工具支援的說明**。

## [0.44.10] - 2026-09-07

### 新增 / 改進（v0.44.10）

- **技能提示詞新增內建變數 `${SELECTED_TEXT}`**：執行技能時自動替換成開啟對話框當下選取的文字，不會變成填空欄位；支援 `${SELECTED_TEXT:備用文字}` 在沒有選取時改用備用文字，沒有選取又沒有備用文字時擋下並提示先選取文字。可與一般 `${變數}` 混用，自訂 `/summary` 提示詞同樣適用；技能編輯視窗補上說明文字，五種語系同步更新。

## [0.44.9] - 2026-09-03

### 新增 / 改進（v0.44.9）

- **新增 muse-spark-1.3 系列模型至 Meta AI 提供者清單**：Meta AI（`meta`）提供者預設模型清單新增 `muse-spark-1.3-contributor` 與 `muse-spark-1.3`，並置於選項最前方，維持最新模型優先顯示之排序原則；完整支援 SSE 串流生成與 32768 最大輸出 Token，並同步更新 README 與單元測試。

## [0.44.8] - 2026-09-03

### 新增 / 改進（v0.44.8）

- **新增 Meta AI 提供者與 Muse Spark 系列模型支援**：新增 Meta AI（`meta`）為獨立提供者選項，預設內建 `muse-spark-1.2-contributor`、`muse-spark-1.2` 與 `muse-spark-1.1` 模型；完整支援 SSE 串流生成（最大輸出 32768 Token）、API Key 連線測試與動態載入模型清單（`https://api.meta.ai/v1/models`）。於偏好設定彈窗提供專屬樣式與表單驗證，並同步更新繁中、英文、簡中、日文與韓文 5 國語系文字、單元測試與 README 支援清單。

## [0.44.7] - 2026-09-02

### 新增 / 改進（v0.44.7）

- **新增 gemini-3.8-flash 模型**：Gemini 提供者預設模型清單新增 `gemini-3.8-flash`，並置於選項最前方，維持最新模型優先顯示之排序原則；完整支援串流回應、等級型推理強度控制（`minimal`／`low`／`medium`／`high`，預設 `medium`）與 65536 最大輸出 Token，並同步更新 README 與目前推理強度對應表文件。

## [0.44.6] - 2026-08-30

### 修正 / 更新（v0.44.6）

- **修正 Gemini 顯式快取請求結構避免 HTTP 400 錯誤**：依 Google Gemini API 規範，當 `generateContent` 或 `streamGenerateContent` 引用顯式快取（`cachedContent`）時，請求主體不得再重複帶入 `system_instruction`、`tools` 或 `tool_config`。已將工具定義（如 Google 搜尋與頁面操作工具）與工具配置移至快取建立階段（`cachedContents`）一併宣告，並在引用顯式快取的生成請求中排除這些欄位，徹底解決因重複傳遞 tools 導致的 `CachedContent can not be used with GenerateContent request setting system_instruction, tools or tool_config` HTTP 400 錯誤；在顯式快取不可用或安全降級回退至隱式快取時，仍維持在生成請求中正常傳遞工具與系統提示。

## [0.44.5] - 2026-08-30

### 新增 / 改進（v0.44.5）

- **跨供應商提示詞快取修正與代理模式優化**：Gemini 會為固定的系統提示與頁面內容建立一小時的 explicit `cachedContents`，後續多輪請求以 `cachedContent` 重用；代理模式依系統提示與 HTML Snapshot 產生不含頁面內容的穩定雜湊 key，頁面未變時沿用快取，DOM 改變時自動切換，避免讀取過時 Snapshot。不支援 explicit cache、內容未達最低 Token 門檻或快取服務暫時不可用時，會記錄警告並安全降級至既有 implicit caching。OpenAI、Azure OpenAI GPT-5.6 與 OpenRouter 同樣使用 Snapshot-aware `prompt_cache_key` 改善路由命中，Anthropic 代理模式啟用 automatic caching，OpenRouter 的 Anthropic 與 Qwen 模型另加入 `cache_control`。DeepSeek Token 統計新增 `prompt_cache_hit_tokens` 解析，避免實際命中卻未顯示。

## [0.44.4] - 2026-08-27

### 新增 / 改進（v0.44.4）

- **Ollama Cloud 內建模型清單與排序更新**：更新 Ollama Cloud 提供者之預設模型選項，新增 `glm-5.3-flash` 並置於清單首位（新增 Provider 時作為預設勾選模型），將 `deepseek-v4-flash:0731` 改為 `deepseek-v4-flash`、`deepseek-v4-pro:0813` 改為 `deepseek-v4-pro`，並移除 `glm-5.2`；更新後內建清單為 `glm-5.3-flash`、`deepseek-v4-flash`、`deepseek-v4-pro`、`kimi-k3`、`kimi-k2.7-code`、`minimax-m3`、`gemma4:31b`、`gpt-oss:120b` 共 8 個模型。既有已儲存 `glm-5.2` 或 `deepseek-v4-...:0731`/`:0813` 設定的使用者不受影響，推理強度控制照常運作；`glm-5.3-flash` 未加入推理強度控制，不顯示推理強度滑桿。同步更新推理強度對應文件與 README 內建模型數量說明。

## [0.44.3] - 2026-08-26

### 新增 / 改進（v0.44.3）

- **找不到技能時改以一般提示詞送出**：在主要對話框輸入以斜線開頭、但未對應任何自訂技能的文字時，不再顯示「找不到技能」錯誤並中止流程，而是將原始輸入直接當成一般提示詞送出，交由模型自行判斷語意；該輸入同樣會納入提示詞歷史，並依現有設定附帶選取文字、頁面內容與網頁截圖。內建技能 `/clear`、`/summary`、`/screenshot`、`/agent` 的判斷仍在自訂技能比對之前完成，行為不變；含 `${變數}` 的技能範本也維持原有「請按 Tab 展開並填寫變數」的提示。

## [0.44.2] - 2026-08-25

### 新增 / 改進（v0.44.2）

- **偏好設定頁籤導向**：從使用提示中的「自訂技能 (N)」數字按鈕開啟偏好設定時，會直接切換至「技能管理」頁籤；偏好設定頁已開啟時也會即時切換，其他入口仍依原有設定還原上次使用的頁籤。

## [0.44.1] - 2026-08-24

### 修正 / 更新（v0.44.1）

- **關閉主要對話框不中止背景問答**：點擊對話框外部、按下 Escape 或透過切換指令關閉主要對話框時，進行中的提問與代理工作會繼續在背景執行；只有在重新開啟主要對話框後點擊紅色 STOP 按鈕，才會主動取消工作，並在重新開啟時恢復執行中的停止狀態。

## [0.44.0] - 2026-08-24

### 新增 / 改進（v0.44.0）

- **全模式提問任務終止與停止按鈕**：新增統一的提問任務生命週期管理，使用者送出提問後，原送出按鈕會切換為停止按鈕（48x48 紅底白方塊樣式），可隨時中斷一般詢問模式與代理模式的所有進行中工作。取消訊號會即時傳遞至服務工作者請求、串流讀取、重試等待、網頁截圖與各類工具執行（包括 Web Search、JavaScript 等），立即解除載入狀態並安全恢復輸入介面。
- **多語系停止狀態與無障礙優化**：停止按鈕同步提供正體中文、英文、簡體中文、日文與韓文的語系文字，並在對話框開啟、關閉、語系切換及任務完成或失敗時，即時更新 `aria-label`、`title` 與 `aria-busy` 屬性。
- **Ollama Cloud 預設模型清單與排序更新**：更新 Ollama Cloud 提供者之預設模型選項，將 `deepseek-v4-flash:0731-cloud` 改為 `deepseek-v4-flash:0731`、移除 `deepseek-v4-flash`、將 `deepseek-v4-pro` 改為 `deepseek-v4-pro:0813`，並新增 `gemma4:31b` 與 `kimi-k3`；同時依最新推薦順序重新排列模型清單。

## [0.43.0] - 2026-08-24

### 新增 / 改進（v0.43.0）

- **Ollama Cloud Web Search 工具整合**：Ollama Cloud 提供者設定新增「啟用 Web search 工具」選項；啟用後，模型可透過 `web_search` function tool 查詢最新網路資訊，並將搜尋結果的標題、網址與內容摘要納入後續回答。支援一般詢問模式、代理模式、Chat Completions、Responses API 與串流工具呼叫；搜尋使用既有 Ollama Cloud API Key，`max_results` 預設為 5、上限為 10。
- **Ollama Web Search 文件與測試補充**：新增官方 API 整合研究文件、工具清單說明、多語系設定文字與 Ollama Cloud provider 靜態測試；Web Search 採固定 Service Worker API 端點代理，未整合 `web_fetch`。

## [0.42.5] - 2026-08-19

### 新增 / 改進（v0.42.5）

- **執行時提供者顯示格式優化**：將分析頁面、任務規劃與錯誤狀態提示中的提供者顯示名稱調整為「`提供者自訂名稱 (模型名稱)`」（例如「`Google (gemini-3.7-flash)`」）。當使用者未自訂提供者名稱時，回退至語系化提供者類型標籤（例如「`Google Gemini (gemini-3.7-flash)`」），讓多模型切換與執行狀態更加一目了然。
- **Gemini Google Search Grounding 警示文案更新**：更新多語系（正體中文、簡體中文、英文、日文、韓文）與設定頁中的 Google Search Grounding 行內警示文案，明確標註「僅 Tier 1 以上付費方案可使用此功能」，避免使用者因方案層級混淆而誤啟用觸發 429 錯誤。

## [0.42.4] - 2026-08-19

### 修正 / 更新（v0.42.4）

- **Gemini Google Search Grounding 改為可選啟用**：新增「啟用 Grounding with Google Search 工具」設定（每個 Gemini 提供者獨立，預設關閉），修正 Free-tier 用戶因強制啟用 Google Search 工具而觸發 429 配額錯誤的問題（[issue #21](https://github.com/doggy8088/ask-page-extension/issues/21)）。勾選時會顯示行內警示，提醒 Google AI Studio 免費方案不支援此設定。

## [0.42.3] - 2026-08-14

### 新增 / 改進（v0.42.3）

- **新增 gemini-3.7-flash 模型**：Gemini 模型清單新增 `gemini-3.7-flash`，並置於選項最前方；支援串流回應、推理強度控制（`minimal`／`low`／`medium`／`high`，預設 `medium`）與 65536 最大輸出 Token，同時更新 README 與推理強度對應表文件。
- **CodePen 按鈕支援 Markdown 內嵌 HTML 區塊**：程式碼區塊內容去除頭尾空白後以 `<!doctype ...>`、`<tag>` 或 `<tag/>` 開頭時，也會顯示 CodePen 按鈕，讓使用者可直接將 Markdown 中的 HTML 片段送到 CodePen 預覽；一般程式語言或純文字程式碼區塊仍不會顯示按鈕，避免將非 HTML 內容錯送到 CodePen。

## [0.42.2] - 2026-08-11

### 新增 / 改進（v0.42.2）

- **表單自動填寫工具優化**：調整 `fill_form_fields` 工具在 LLM 端的描述與參數說明，大幅提升模型在規劃填表任務時的調用傾向與精準度。
- **高擬真使用者輸入事件模擬**：重構事件派發機制，加入原生的 `focus()` 與 `blur()` 動作，並使用 `InputEvent` 派發 `insertText` 模擬鍵盤輸入，解決現代前端框架（如 React/Vue）在自動填表時無法偵測內部狀態變更的問題。
- **表單填寫嚴格校驗與引導提示**：將表單自動填寫成功判定調整為全數成功才回傳 true。若任一欄位填寫失敗，工具將回傳失敗，詳細條列各欄位錯誤原因，並提供明確的 `[重新規劃提示]`（引導 AI 在面臨複雜組件失敗時，主動切換至使用 `run_js` 工具撰寫自訂 JS 強制寫入與點選）。

## [0.42.1] - 2026-08-07

### 新增 / 改進（v0.42.1）

- **代理模式網頁背光提示效果**：代理模式從送出問題到回覆完成的整段請求期間（涵蓋所有工具呼叫回合與串流），會在目前網頁四周顯示琥珀色背光動畫，仿照 Perplexity Comet「Computer Use」執行時的邊緣提示，讓使用者一眼就能看出 AskPage 正在頁面上工作；背光完全不攔截滑鼠事件，也不影響頁面或對話框互動。
- **一般設定分頁與背光開關**：設定頁新增「一般設定」分頁，提供可關閉網頁背光效果的開關（預設開啟），並依系統 `prefers-reduced-motion` 偏好停用脈動動畫、僅保留靜態背光。

## [0.42.0] - 2026-08-06

### 新增 / 改進（v0.42.0）

- **完整多語系介面與系統提示**：將 AskPage 的介面文字、內建提示與 AI 預設回答語言統一納入執行期 i18n，支援正體中文、英文、簡體中文、日文與韓文；語系偏好可儲存並即時套用，缺少訊息時會安全後援至正體中文，同時保留使用者輸入、AI 回覆、網頁內容、自訂技能與程式碼區塊原文。
- **偏好語言回覆引導**：系統提示會明確要求模型優先使用 AskPage 設定的語言回答，只有使用者在當次提問明確指定其他語言時才切換；英文介面的截圖與代理狀態標題同步縮短為 `Screenshot: Off` 與 `Agent: On`。
- **技能術語統一**：設定頁、對話框提示、驗證訊息、README 與商店文案統一使用技能相關用語；保留既有斜線觸發語法、儲存鍵、DOM ID、CSS 類別、匯入匯出格式與使用者資料相容性，並將設定頁頁籤明確命名為技能管理。

### 修正 / 更新（v0.42.0）

- **設定匯入後重新整理來源網頁**：匯入 JSON 設定成功後，僅重新整理開啟設定頁前記錄的 HTTP／HTTPS 來源分頁，讓內容腳本重新載入 AI 提供者、模型與其他偏好；來源分頁不存在或不符合條件時不會誤刷新其他分頁。
- **使用提示模式資訊框版面修正**：桌面版將截圖與代理模式資訊框調整為等寬欄位，並避免 `Screenshot: Off` 標題換行；小尺寸視窗仍維持單欄響應式版面。
- **代理狀態英文翻譯修正**：補齊任務分析、tool calling 不支援、輸出截斷、空回覆與服務不穩定等狀態的英文翻譯，保留等待圖示與執行輪次資訊。
- **自訂提供者名稱顯示修正**：主對話框標題列與提問欄位在有自訂名稱時直接顯示該名稱，未設定時才使用本地化提供者類型名稱；錯誤訊息仍保留完整提供者辨識資訊。
- **多行 LaTeX 公式渲染修正**：在 Markdown 解析前保護完整公式區段，避免 `breaks: true` 將獨立成行的 `$$`、`\[...\]` 與公式環境拆成多個 DOM 節點；同時保留公式內的 `\,` 等 LaTeX 指令，並維持程式碼區塊、一般換行與價格文字的既有行為。
- **宿主網頁 i18n 隔離修正**：停止內容腳本自動掃描宿主 `document`，只對明確登記的 AskPage 文件或 Shadow DOM 套用本地化，避免改寫宿主網站文字、無障礙屬性及 `html` 的 `lang`、`dir`，並消除宿主訊息鍵造成的缺少翻譯警告。

## [0.41.3] - 2026-08-04

### 修正 / 更新（v0.41.3）

- **英文介面 Code fence 空白與換行修正**：修正即時翻譯在處理純空白文字節點時，因前置與後置空白重疊而重複加倍的問題；HTML 與其他程式碼預覽會依原始內容保留正確換行、縮排與空白，收合及展開高度不再被異常內容撐大。
- **程式碼內容翻譯隔離**：英文介面的翻譯流程不再進入 `pre`、`code`、`script` 與 `style` 子樹，避免語法上色建立的動態節點或程式碼中的正體中文文字遭翻譯改寫；Code fence 外的一般介面文字與屬性翻譯維持不變。
- **i18n Code block 回歸測試**：新增純空白冪等性、一般介面翻譯、初始程式碼區塊與動態語法上色節點的測試覆蓋，防止空白倍增或程式碼內容翻譯問題再次發生。

## [0.41.2] - 2026-08-04

### 修正 / 更新（v0.41.2）

- **Azure OpenAI Deployment Name 模型辨識修正**：改以 OpenAI 推理能力表中的最長模型前綴辨識 Azure 部署，讓 `gpt-5.6-luna` 與帶有部署後綴的名稱顯示對應的推理強度控制，並使用該模型的選項與 `medium` 預設值。
- **Azure 推理請求相容性同步**：模型辨識成功後，Azure OpenAI 請求會依使用者選取的推理強度送出對應的 `reasoning.effort` 或 `reasoning_effort`，未知前綴仍不會自動推定。
- **推理能力文件與測試更新**：補充 Azure 前綴辨識規則、最長前綴優先與後綴部署案例，並加入模型專屬選項、日期後綴及未知前綴的測試覆蓋。

## [0.41.1] - 2026-08-03

### 修正 / 更新（v0.41.1）

- **移除重複的頁面上下文整理狀態訊息**：詢問前不再將低資訊量且非即時的頁面上下文整理狀態永久寫入對話紀錄；頁面上下文、選取文字、圖片與截圖的實際處理及 API 請求行為維持不變。

## [0.41.0] - 2026-08-03

### 新增 / 改進（v0.41.0）

- **詢問模式預設串流回應**：對已確認支援串流的 Gemini、OpenAI、Azure OpenAI、Anthropic、DeepSeek、OpenRouter、Groq、Mistral 與 Ollama 模型，詢問模式現在會直接使用對應的串流 API，即時顯示回答與可取得的 reasoning / thinking 內容。
- **Provider 串流能力判定**：新增集中式串流能力表；任意 OpenAI Compatible 端點與未確認的 DeepSeek 模型不會被推定支援串流，會保留一般 JSON 回應以避免送出不相容的 `stream` 請求。
- **串流回應文件與測試**：新增各 Provider 串流端點、模型範圍、SSE 解析流程、能力限制與除錯方式的文件，並補上串流能力判定與詢問模式請求分支測試。
- **Azure 推理能力直接比對模型名稱**：Azure OpenAI 改以 Deployment Name 直接比對能力表中的完整模型 ID；自訂部署或含日期後綴的名稱不會自動套用推理強度，避免誤送不相容的 reasoning 參數。

### 修正 / 更新（v0.41.0）

- **詢問模式串流分支修正**：將串流傳輸與代理模式工具呼叫分離，代理模式仍控制頁面上下文與工具使用，詢問模式則可獨立使用已確認的串流傳輸。
- **Azure 未知部署推理參數防護**：未知或不完全相同的 Azure Deployment Name 不再沿用一般 OpenAI 模型的推理能力判定與預設參數。

## [0.40.0] - 2026-08-03

### 新增 / 改進（v0.40.0）

- **多 Provider 推理能力矩陣擴充**：為 Anthropic Claude、Azure OpenAI、DeepSeek V4 與已查核的 OpenRouter 模型加入提供者與模型專屬的推理控制；未明確確認能力的模型或自訂部署不會自動顯示控制項。
- **多 Provider 推理請求相容性**：依 Anthropic Messages API、DeepSeek V4、Azure OpenAI 與 OpenRouter 的端點格式送出推理設定，並同步更新推理能力對應文件與測試覆蓋。
- **Anthropic 推理控制**：Claude Opus 4.7 與 Sonnet 4.6 支援 adaptive thinking 的 `none` 至 `max` 推理等級；Claude Haiku 4.5 支援手動 extended thinking Token 預算與明確關閉。
- **Gemma 4 介面相容性調整**：介面以 `none` 顯示關閉，送出 Gemini API request 時映射為 `thinkingLevel: "minimal"`；既有儲存的 `minimal` 值會正規化為 `none`。
- **多 Provider 預設推理強度調整**：Gemini 2.5 Pro 與 Flash 的預設推理預算調整為 `32768` 與 `24576`；OpenAI 與 Azure 已知 reasoning models 預設為 `medium`；Anthropic Opus 4.7 與 Sonnet 4.6 預設為 `high`；Ollama Cloud DeepSeek V4 預設為 `max`。
- **DeepSeek 模型與推理模式更新**：DeepSeek 提供者預設模型更新為 `deepseek-v4-flash` 與 `deepseek-v4-pro`，並為兩者加入明確關閉與模型專屬推理值；Ollama Cloud DeepSeek V4 的預設值由 `high` 調整為 `max`，並加入 `none`。
- **Ollama Cloud GLM-5.2 推理控制**：`glm-5.2` 與 `glm-5.2:cloud` 提供 `none`、`high` 與 `max` 三段 `reasoning_effort` 選項，預設為 `high`。
- **Ollama Cloud Kimi K2.7 Code 推理控制**：`kimi-k2.7-code` 與 `kimi-k2.7-code:cloud` 提供 `none`、`low`、`medium`、`high` 與 `max` 五個 `reasoning_effort` 選項，預設為 `high`。

### 修正 / 更新（v0.40.0）

- **Anthropic API 跨來源請求修正**：Anthropic Messages API 的串流與非串流請求改由 Manifest V3 Service Worker 轉送，並限制可呼叫的網域與端點；錯誤訊息會保留實際驗證失敗原因，避免將所有請求標頭問題誤報為 API Key 無效。
- **模型切換反向操作**：按住 `Shift` 點擊主對話框的模型名稱即可切換至上一個已啟用的提供者與模型；一般點擊仍維持切換至下一個選項，既有設定資料不需遷移。

## [0.39.0] - 2026-08-03

### 新增 / 改進（v0.39.0）

- **主對話框推理強度控制**：對已確認支援的 Gemini 與 OpenAI 模型，在模型名稱下方加入滑鼠停留或鍵盤聚焦時顯示的浮動滑桿；設定依提供者與模型分別保存，送出提示前即可調整。
- **模型專屬能力矩陣**：Gemini 3.x 依模型限制提供 `thinkingLevel` 選項，Gemini 2.5 依各模型提供合法 `thinkingBudget` 範圍，並依支援狀況提供關閉或動態模式；OpenAI 依模型能力提供對應的 `reasoning.effort` 或 `reasoning_effort` 選項，未明確確認支援的提供者或模型不顯示控制項。
- **推理參數與測試覆蓋**：依 Gemini GenerateContent、OpenAI Responses API 與 Chat Completions 的格式送出對應參數，並新增能力判定、滑桿映射、請求格式及 UI 存在性的測試案例與推理強度對應文件。
- **Ollama Cloud DeepSeek V4 推理控制**：新增 `deepseek-v4-flash:0731-cloud` 預設模型選項，並讓所有 `deepseek-v4-` 開頭的 Ollama Cloud 模型提供 `high` 與 `max` 兩段推理強度，預設為 `high`。
- **Gemma 4 推理控制**：所有 `gemma-4-` 開頭的 Gemini API 模型提供 `minimal` 與 `high` 兩段推理強度，預設為 `high`，並透過 `thinkingLevel` 送出設定。

### 修正 / 更新（v0.39.0）

- **推理設定快取與 OpenAI Compatible Responses API 修正**：儲存推理設定後只清除仍對應於此次寫入值的暫存值，避免並行滑桿更新遺失較新的設定；OpenAI Compatible 的 Responses API 改用目前提供者與模型的 `reasoningEffort`，讓不同端點維持一致設定。

## [0.38.0] - 2026-07-30

### 新增 / 改進（v0.38.0）

- **LaTeX 公式預覽**：在 Markdown 回覆渲染流程整合本機 KaTeX 0.18.1，支援 `$$...$$`、`\(...\)`、`\[...\]` 與常見公式環境；公式字型與執行資源皆隨擴充功能封裝，不依賴遠端程式碼。
- **LaTeX 渲染安全性與相容性**：在 Markdown 解析前保護公式分隔符，於 DOMPurify 清理後還原並執行 KaTeX；停用不受信任指令、保留程式碼區塊原文，並避免一般價格文字中的美元符號被誤判為公式。
- **Markdown 粗體標記正規化**：在 Markdown 解析前逐行偵測成對的 `**` 標記，解決粗體緊鄰中文字元或包含全形、半形標點時無法正確渲染的問題。
- **粗體轉換邊界保護**：只有同一行存在偶數個有效標記時才依序轉換為 `<strong>` 與 `</strong>`；單一或奇數個標記維持原文，並排除行內程式碼、跳脫標記、粗斜體與圍欄程式碼區塊。

## [0.37.0] - 2026-07-27

### 新增 / 改進（v0.37.0）

- **新增英文介面**：加入 `zh_TW` 與 `en` 語系資源，並將擴充功能名稱、描述、快捷鍵說明、偏好設定、彈出視窗、CodePen 跳轉頁及頁面對話框等介面納入國際化。
- **依介面語言調整預設回覆**：英文介面送出請求時預設要求模型以英文回答，正體中文介面則維持以 `zh-tw` 回答；英文介面的詢問模式統一顯示為 `Normal`。
- **改善提供者切換操作**：移除對話框標題列原有的獨立提供者按鈕，改由目前模型名稱直接切換 AI 提供者與模型，並補上鍵盤焦點及互動樣式。
- **新增雙語商店上架文件**：補充 Chrome Web Store 的正體中文與英文商店文案、單一用途、權限理由、資料使用揭露、隱私權政策與送審素材需求。

## [0.36.0] - 2026-07-25

### 新增 / 改進（v0.36.0）

- **自訂命令模式增加「不指定」選項**：在偏好設定新增「不指定」模式，新增與編輯自訂命令時可選擇「詢問」、「代理」、「不指定」三個模式。
- **不指定模式保留使用者目前模式**：自訂命令若指定「不指定」，執行時不會切換目前的詢問 / 代理狀態，並保留使用者當前模式；僅對既有截圖設定繼續套用。
- **不指定模式預設置前**：將自訂命令模式預設值調整為「不指定」，並將其顯示順序提升為第一順位，減少建立命令時不小心改變模式的機率。
- **斜線命令支援變數填空**：自訂命令與 `/summary` 提示內容可使用 `${name}` 或 `${name:預設值}` 定義填空；執行時以 hint 標示變數，Tab 可切換不同變數，同名變數會同步修改，變數名稱會以 Unicode NFC 正規化，並支援預設值、復原重做與多行編輯。
- **變數填空顯示方式可切換**：編輯自訂命令或 `/summary` 提示時新增「展開提示詞時顯示變數名稱」勾選框，預設不勾選，未填寫的變數只以變數名稱作為暫時提示顯示、輸入後即消失；勾選後維持「變數名稱：」標籤恆常顯示的展開方式，此設定會隨命令一併儲存。

## [0.35.2] - 2026-07-22

### 新增 / 改進（v0.35.2）

- **Gemini 模型更新**：新增 `gemini-3.6-flash` 與 `gemini-3.5-flash-lite` 模型，並調整模型排序讓最新模型優先顯示於選項前方。

## [0.35.1] - 2026-07-20

### 修正 / 更新（v0.35.1）

- **修正 Gemini 代理模式工具呼叫組合**：修正 Gemini 3 在代理模式啟用 Google Search 與頁面函式工具同時使用時，必須啟用伺服器端工具呼叫紀錄 `includeServerSideToolInvocations`，否則會發生 API 400 錯誤。
- **修正串流回覆內容保留**：Gemini 代理模式保留內建工具呼叫、回應與 thought signature 等非文字內容，避免下一輪請求失去工具執行上下文。
- **錯誤訊息顯示提供者名稱**：錯誤訊息現在會同時顯示提供者類型與自訂名稱，便於辨識多個同類型提供者；同時避免 `Gemini (Google Gemini)` 這類重複命名。

## [0.35.0] - 2026-07-20

### 新增 / 改進（v0.35.0）

- **完整保留詢問上下文**：詢問模式改用 DOM、ARIA 屬性與可見文字建立近似無障礙樹，保留互動角色、名稱、狀態、連結及表單欄位資訊；密碼欄位不會送出密碼值，建立失敗時才降級使用頁面文字。
- **固定頁面快照與完整對話**：第一問會固定頁面內容、選取文字與系統提示，後續追問完整保留文字、圖片及多輪對話，不再自動裁切或摘要；執行 `/clear` 或重新整理頁面時才重置。
- **提示詞快取與 Token 計量**：依提供者套用原生提示詞快取策略，並補充快取讀取與寫入 Token 統計，降低重複上下文的處理成本。
- **Gemini 預設使用 Google Search**：所有 Gemini 模型在詢問模式預設啟用 `google_search`；Gemini 3 代理模式可同時使用 Google Search 與頁面函式工具，其他模型則保留相容的頁面工具行為。
- **Gemini API 開發技能**：新增 Gemini API 模型、SDK 與官方文件查證規範，協助後續維護時使用目前支援的介面與模型資訊。

## [0.34.0] - 2026-07-13

### 新增 / 改進（v0.34.0）

- **新增 Ollama Cloud 提供者**：使用 `https://ollama.com/v1` 與 Bearer API Key 呼叫 Ollama Cloud，設定頁內建 6 個精選 Cloud 模型 ID 的 Checkbox 複選清單，並可從 `/v1/models` 載入最新完整清單。對話請求改由擴充功能 Service Worker 發送並轉送串流回應，避免受到目前網頁來源的 CORS 原則阻擋。

## [0.33.0] - 2026-07-11

### 新增 / 改進（v0.33.0）

- **新增 GPT-5.6 模型選項**：OpenAI 提供者新增 `gpt-5.6-sol`、`gpt-5.6-terra` 與 `gpt-5.6-luna`；OpenRouter 提供者新增 GPT-5.6 標準與 Pro 模型 ID。
- **GPT-5.6 Responses API 相容性防護**：當 GPT-5.6 搭配 function tools 時意外進入 Chat Completions 路徑，現在會明確阻擋請求並提示必須使用 Responses API。
- **OpenRouter 工具呼叫錯誤處理**：GPT-5.6 不再因端點工具不相容而靜默退回一般文字模式，避免在未提示的情況下遺失頁面操作能力。
- **保留既有 GPT-5 行為**：正常 GPT-5.6 Responses API 請求維持既有 `medium` 推理設定、工具呼叫、多輪對話與輸出處理流程。

## [0.32.2] - 2026-07-11

### 修正（v0.32.2）

- **修正自訂命令截圖設定 Checkbox 閃爍與尺寸突變問題**：在偏好設定頁面中，將全域 `input` CSS 樣式排除 `checkbox` 與 `radio` 類型，防止在「新增自訂命令」時點擊「啟用截圖模式」或選取模式單選鈕時，元素因誤套用 padding、box-shadow 與 focus 樣式而造成尺寸突增與畫面閃爍。

## [0.32.1] - 2026-07-08

### 改進（v0.32.1）

- **自訂命令預覽單行顯示**：使用提示展開時，自訂命令的提示詞預覽由最多兩行縮短為一行（`-webkit-line-clamp: 2 → 1`），確保兩欄左右對齊排版整齊一致。
- **移除「查看更多」按鈕，改為標題計數連結**：「自訂命令」區塊底部的「查看更多（另有 N 個）」按鈕移除，改為在標題「自訂命令」後方附加可點擊的總數標記 `(N)`，點擊後同樣開啟偏好設定頁面，版面更簡潔。
- **隱藏使用提示複製按鈕**：「使用提示」說明區塊右上角的複製按鈕設為 `display: none`，因該區塊為說明性 UI，不需提供複製功能。

## [0.32.0] - 2026-07-07

### 修正 / 更新（v0.32.0）

- **重置設定行為調整**：重置時不再保留 AI 提供者、目前模型、加密金鑰等關鍵狀態，而是清除 `chrome.storage.local` 全部資料，避免殘留舊設定造成混淆。
- **重置按鈕文案更新**：將設定頁中的「重置」改為「重置設定」，明確提醒會清除 API Key、斜線命令、提問歷史與其他使用設定。

## [0.31.0] - 2026-07-06

### 新增 / 改進（v0.31.0）

- **新增 Mistral AI 提供者**：提供者類型新增 Mistral AI，支援預設模型清單與 API 連線測試，並且能動態載入 Mistral 所有可用模型。預設模型選項包含 `mistral-large-latest`、`mistral-medium-latest`、`mistral-small-latest`、`codestral-latest`、`devstral-latest`。
- **OpenAI Compatible 複選模型**：點擊「🔍 載入端點模型」按鈕之後，提供完整的 Checkbox 讓使用者勾選，支援複選模型，與其他 AI 提供者一致。
- **動態模型輸入框**：在按下「🔍 載入端點模型」之前顯示手動輸入模型 ID 的文字框，載入模型後自動隱藏，避免重複輸入。支援使用英文或中文逗號分隔多個手動輸入的模型名稱。
- **動態切換手動輸入**：載入模型後，按鈕會變更為「✏️ 手動輸入模型名稱」，點擊可隨時切換回文字輸入框模式，並自動將所有勾選的模型轉換為逗號分隔。
- **保留手動輸入模型**：執行「🔍 載入端點模型」時，若手動輸入的模型不在載入清單中，會自動併入核取清單中並預設選取，避免自訂模型 ID 遺失，並透過去重邏輯防止模型 ID 重複。
- **優化偏好設定介面版面**：自訂系統提示詞追加框高度放大兩倍以利編輯；「新增 AI 提供者」與「新增自訂斜線命令」按鈕分別從清單最下方移至標題列最右側，垂直置中排列，提升版面緊湊度與操作效率。
- **系統提示自動儲存**：移除偏好設定頁頂端已無實際作用的「💾 儲存」按鈕；自訂追加提示詞在輸入時會自動進行去抖動（debounce）儲存，無須手動存檔。
- **記憶偏好設定頁籤**：自動儲存使用者最後選取的偏好設定頁籤（AI 提供者、自訂斜線命令、調整系統提示），下次開啟偏好設定頁面時將會自動切換並顯示該頁籤。
- **修正編輯對話框按鈕消失問題**：修復 `settings.html` 中 Groq 區塊漏掉閉合 `</div>` 導致 Mistral/Ollama 與儲存/取消按鈕被錯誤嵌套隱藏的問題。
- **修正連線測試驗證**：OpenAI Compatible 連線測試時不再強制要求填寫模型名稱（因為測試端點僅需要 API Endpoint 與 API Key 即可）。

## [0.30.0] - 2026-07-03

### 新增 / 改進（v0.30.0）

- **提示字數限制**：自訂斜線命令清單頁「提示內容」改為最多顯示 50 個字元，避免列表過長。
- **自訂命令回應模式**：新增回應模式欄位，提供「詢問」與「代理」兩種選擇（預設「代理」），執行命令時會自動切換。
- **自訂命令截圖模式**：新增截圖模式核取方塊（預設未勾選），可控制是否啟用截圖相關行為。
- **自訂命令對話框行為**：新增與編輯自訂命令對話框不再在點擊外部時自動關閉，避免輸入中內容流失。
- **偏好設定外點關閉**：頁問主對話框保持可點擊外部關閉行為，偏好設定 dialog 則保留不自動關閉。
- **執行摘要輸出**：完成訊息的耗時與 Token 顯示改為更清楚排版，並移除「API 回報」欄位。
- **執行摘要排版**：將完成訊息中的「步驟」與「費時」整併為同一行呈現，避免閱讀斷裂。

## [0.29.0] - 2026-06-29

### 修正 / 更新（v0.29.0）

- **GPT-5 相容性文件**：補上 GPT-5 Responses API 的相容性與回退策略文件，並明確記錄回應格式差異。
- **OpenAI 回應格式容錯**：修正 Responses API 在混用 chat/completions 回傳格式時的解析與錯誤處理，降低 `stop`/失敗分支誤判。
- **CodePen 整合補強**：補充 HTML 切割與解析說明文件，並提供繞過頁面 CSP `form-action` 限制的補救流程。
- **串流完成流程穩定化**：移除串流完成時的殘留 class，避免最終訊息維持模糊；同時調整串流程式碼區塊模糊與複製按鈕隱藏邏輯。

## [0.28.2] - 2026-06-23

### 修正 / 更新（v0.28.2）

- **串流回應捲動穩定化**：修正串流期間訊息捲動可能抖動的問題。

## [0.28.1] - 2026-06-19

### 修正 / 更新（v0.28.1）

- **指令提示介面**：優化斜線命令提示訊息的顯示體驗。
- **CI 流程修正**：調整發佈流程，修正 Node 20 弃用行為導致的發布中斷。

## [0.28.0] - 2026-06-19

### 新增 / 改進（v0.28.0）

- **系統提示追加設定**：新增可設定的系統提示追加欄位，提升模型回應可控性。
- **對話串流狀態修正**：避免「最終回覆」狀態被再次追加到串流結果中。

## [0.27.1] - 2026-06-17

### 新增 / 改進（v0.27.1）

- **訊息定位優化**：新增訊息捲動動畫與定位調整，提升對話閱讀順序的一致性。

## [0.27.0] - 2026-06-13

### 新增 / 改進（v0.27.0）

- **表單自動填入升級**：優化 SPA 場景下的欄位自動填入，改善狀態偵測與填值行為。

## [0.26.2] - 2026-06-03

### 修正 / 更新（v0.26.2）

- **滾動體驗修正**：改善對話框滾動行為，並同步版本更新為 0.26.2。

## [0.26.1] - 2026-05-30

### 修正 / 更新（v0.26.1）

- **連線錯誤降噪**：忽略 background 無法建立連線時的非必要錯誤，避免中斷流程。

## [0.26.0] - 2026-05-28

### 新增 / 改進（v0.26.0）

- **API 健康檢查**：新增 API 連線測試與模型判斷邏輯更新能力。

## [0.25.0] - 2026-05-28

### 新增 / 改進（v0.25.0）

- **AI 提供者升級**：自動填入 AI 提供者預設名稱，並擴充設定模型，支援更多端點與多提供者架構。
- **設定遷移機制**：新增設定遷移流程，處理不同提供者設定轉移。

## [0.24.0] - 2026-05-28

### 新增 / 改進（v0.24.0）

- **Gemini 模型更新**：新增 gemini-3.5-flash 與 gemma-4 相關模型。
- **錯誤診斷改善**：優化 API 錯誤訊息輸出與診斷。

## [0.23.0] - 2026-05-10

### 版本更新（v0.23.0）

- **Minor version bump**：將擴充功能版本從 `0.22.19` 提升至 `0.23.0`。

## [0.22.19] - 2026-05-10

### 修正 / 更新（v0.22.19）

- **對話框選取配色修正**：調整頁問對話框內文字反白選取的前景與背景色，避免深色介面中出現淺底白字而難以閱讀。

## [0.22.18] - 2026-05-10

### 修正 / 更新（v0.22.18）

- **選取文字提示修正**：初始提示卡片在偵測到選取文字時會重新顯示選取內容預覽，避免只看到字數而看不到實際內容。
- **提示文案精簡**：移除自訂命令設定提示文字。

## [0.22.17] - 2026-05-10

### 新增 / 改進（v0.22.17）

- **提示訊息排版優化**：重新設計對話框初始提示卡片，改用分段標題、狀態說明與斜線命令膠囊，讓使用提示更接近目前對話框視覺風格。
- **圖片上下文列優化**：調整圖片上下文區塊為緊湊資訊列，加入圖片圖示、支援格式說明與上傳圖片按鈕。

## [0.22.16] - 2026-05-10

### 修正 / 更新（v0.22.16）

- **代理模式對話框保護**：執行 `run_js` 修改網頁時會暫時將頁問對話框 host 從頁面 DOM 分離，避免模型套用全頁樣式或批次修改元素時誤改對話框本身。

## [0.22.15] - 2026-05-10

### 新增 / 改進（v0.22.15）

- **擴充功能圖示更新**：改用新的 Ten Slash 武打意象 icon，輸出 16/32/48/128px 擴充功能圖示，並將對話框與偏好設定頁左上角品牌標記同步換成去底圖形版新圖示。

## [0.22.14] - 2026-05-10

### 新增 / 改進（v0.22.14）

- **偏好設定頁深色重設計**：以新版頁問對話框的黑藍高對比風格重做 `settings.html`，包含發光品牌標記、玻璃感卡片、深色表單欄位、頁籤、命令卡片與按鈕樣式，並改為更緊湊的設定版面；主要操作按鈕移到標題列右側且保留既有設定功能。

## [0.22.13] - 2026-05-10

### 修正 / 更新（v0.22.13）

- **AI 回覆表格邊框**：替 Markdown 表格加上欄列邊框、表頭底色與深色主題配色，讓對話框中的表格更容易閱讀。

## [0.22.12] - 2026-05-10

### 修正 / 更新（v0.22.12）

- **對話框樣式隔離強化**：重置頁問 Shadow DOM host 與對話框根節點的繼承樣式，避免宿主頁全域 CSS 影響對話框文字、背景與表單控制項外觀。

## [0.22.11] - 2026-05-10

### 修正 / 更新（v0.22.11）

- **斜線命令預覽顏色修正**：修正命令預覽選取列仍使用舊版淺藍背景的問題，讓一般、選取與 hover 狀態都符合新版深色黑藍介面。
- **對話框拖曳閃爍修正**：移除對話框定位 transform 動畫，避免點擊標題列準備拖曳時從左上角滑回中央。

## [0.22.10] - 2026-05-10

### 新增 / 改進（v0.22.10）

- **對話框深色命令介面重設計**：依參考圖風格重做頁問對話框，改用黑藍高對比玻璃感背景、冷藍發光品牌標記、狀態膠囊與深色訊息泡泡。
- **輸入與工具列視覺更新**：提問輸入框、送出按鈕、AI Provider 切換、截圖 / 代理模式按鈕與圖片上下文區塊改為一致的深色發光樣式。
- **Header 模型資訊顯示**：對話框標題列現在會顯示目前 AI 提供者與模型名稱，讓使用者不用只依賴 placeholder 辨識目前設定。

## [0.22.9] - 2026-05-10

### 修正 / 更新（v0.22.9）

- **模型命名調整**：調整 Gemini 3.1 Flash Lite 模型名稱並完成補丁版本升級。

## [0.22.8] - 2026-05-06

### 修正 / 更新（v0.22.8）

- **對話框 Escape 關閉修正**：當焦點位於頁問對話框、命令提示範圍內，或頁面沒有任何實際焦點且對話框仍開啟時，按下 Escape 可可靠關閉對話框。
- **對話框透明化延遲**：滑鼠移出頁問對話框範圍後會等待 1 秒才變透明，避免游標短暫移開時立即淡出。

## [0.22.7] - 2026-05-06

### 修正 / 更新（v0.22.7）

- **Markdown 清單格式修正**：修正清單項目粗體斜線下方命名不一致的 Markdown 渲染問題。
- **命令與 Markdown 支援**：補充斜線命令說明，啟用 Markdown GFM 與換行支援。

## [0.22.6] - 2026-05-04

### 修正 / 更新（v0.22.6）

- **代理模式網頁修改必須直接執行**：強化系統提示與 `run_js` 工具描述，要求模型在使用者要求修改、重排、套用樣式或操作目前網頁時直接呼叫工具執行，不得只回覆建議、CSS/JavaScript 範例或要求使用者自行執行。

## [0.22.5] - 2026-05-04

### 修正 / 更新（v0.22.5）

- **代理模式執行導向提示強化**：更新代理模式系統提示，除非使用者明確要求先規劃、暫不執行或比較選項，否則模型應在最小必要規劃後直接使用工具執行網頁修改，避免反覆要求使用者確認或選擇。

## [0.22.4] - 2026-05-04

### 修正 / 更新（v0.22.4）

- **Markdown 清單粗體後處理**：修正 LLM 回覆中清單列常見的 `**欄位：**` 格式，會自動轉成 `**欄位**：`，避免全形冒號被錯誤包進粗體結尾造成 Markdown 渲染異常。

## [0.22.3] - 2026-05-04

### 修正 / 更新（v0.22.3）

- **頁面資訊工具觸發詞調整**：強化 `get_page_metadata` 工具描述，明確加入「取得頁面資訊」、「取得網頁資訊」、「頁面資訊」與「網頁資料」等自然語句，提升模型在使用者要求頁面資訊時調用工具的機率。

## [0.22.2] - 2026-05-04

### 修正 / 更新（v0.22.2）

- **Gemini 空白 STOP 回應記錄降噪**：忽略 Gemini 回傳 `finishReason: STOP` 且沒有 prompt block / finish message 的空白非文字診斷 log，避免正常自動處理期間在 console 顯示不必要警告。

## [0.22.1] - 2026-05-04

### 修正 / 更新（v0.22.1）

- **Gemini 串流重試記錄降噪**：忽略 Gemini streaming API 暫時性 `Failed to fetch` 網路重試診斷 log，避免自動重試期間在 console 產生不必要的錯誤感訊息。

## [0.22.0] - 2026-05-04

### 新增 / 改進（v0.22.0）

- **頁面 metadata 工具**：代理模式新增 `get_page_metadata` 工具，可取得目前頁面的 title、URL、SEO metadata、OpenGraph、Twitter Card、canonical/alternate links、JSON-LD、headings 與頁面統計，讓模型能更完整理解頁面上下文。

## [0.21.2] - 2026-05-02

### 修正 / 更新（v0.21.2）

- **LLM 空文字回應記錄降噪**：當模型已回傳結果但沒有可顯示文字時，仍會在對話框顯示錯誤提示，但不再將這類已知狀況寫入 Chrome extension error log。

## [0.21.1] - 2026-05-02

### 修正 / 更新（v0.21.1）

- **設定頁命令名稱驗證修正**：修正自訂斜線命令輸入欄位的 HTML `pattern` 在新版 Chrome 使用 `v` flag 驗證時，因未跳脫連字符而產生 invalid regular expression log 的問題。

## [0.21.0] - 2026-05-01

### 新增 / 改進（v0.21.0）

- **截圖標注模式**：啟用截圖後，圖片上下文區塊會顯示「標注畫面」按鈕；可暫時隱藏對話框，在頁面上 hover 顯示 DOM 元素框線、點擊選取元素，或按住左鍵拖曳畫線標注。
- **標注截圖上下文**：完成標注後會把含選取框線或手繪線條的畫面加入圖片上下文；若本次提問已有標注截圖，送出時不會再額外擷取一次自動截圖。

## [0.20.1] - 2026-05-01

### 修正 / 更新（v0.20.1）

- **代理模式選取內容調整**：修正代理模式下選取內容上下文策略，降低非預期取值。

## [0.20.0] - 2026-04-30

### 新增 / 改進（v0.20.0）

- **串流輸出自動捲動暫停**：串流回應期間若使用者捲動對話內容，AskPage 會停止自動捲動到底部，避免正在閱讀較早內容時被新輸出拉回最新位置；下次送出提示時會自動恢復跟隨最新內容。

## [0.19.0] - 2026-04-29

### 新增 / 改進（v0.19.0）

- **代理模式支援 LLM 串流回應**：啟用代理模式時，Gemini、OpenAI、Azure OpenAI 與 OpenAI Compatible 會以串流方式即時顯示模型回傳的回答文字。
- **思考內容即時顯示**：支援串流顯示可取得的 reasoning / thinking 文字，讓多步驟代理執行時能更快看到模型目前的推理進度。
- **Gemini Thinking 主動啟用**：代理模式下 Gemini 3 會使用 `thinkingLevel: medium`，Gemini 2.5 會使用動態 `thinkingBudget: -1`，讓支援模型更穩定回傳 thought summaries。
- **Provider 串流格式對應**：依不同 API 使用正確串流參數與解析方式，包括 Gemini `streamGenerateContent`、OpenAI Chat Completions SSE，以及 OpenAI / Azure Responses API SSE。
- **模型最大輸出 Tokens 對齊**：Gemini 文字模型改用 65,536 輸出 Tokens；OpenAI / Azure OpenAI 的 GPT-5 reasoning 系列改用 128,000、GPT-5 chat 系列維持 16,384、o-series 改用 100,000，GPT-4.1 與 GPT-4o 系列依官方上限維持 32,768 / 16,384。

## [0.18.2] - 2026-04-29

### 修正 / 更新（v0.18.2）

- **設定頁斜線命令顯示修正**：修正選項頁「斜線命令管理」內建命令仍顯示 `/html` 的問題，現在已統一改為 `/agent`。
- **詢問模式附圖區塊隱藏**：當前為詢問模式時，輸入框上方不再顯示「圖片上下文」區塊；切回代理模式後才會重新顯示。
- **對話框寬度微調**：將 AskPage 對話框寬度再加大約 50px，讓輸入與訊息區更寬鬆。
- **使用提示精簡**：移除使用提示中的圖片上下文說明，以及 `/agent` 內建斜線命令提示，避免訊息過度擁擠。

## [0.18.1] - 2026-04-29

### 修正 / 更新（v0.18.1）

- **手動附圖改為僅代理模式可用**：詢問模式現在會停用手動貼圖與拖圖的圖片上下文功能；若切回詢問模式，已附加但尚未送出的圖片也會一併清除。
- **內建模式切換命令改名**：原本的 `/html` 內建斜線命令已改為 `/agent`，相關提示、錯誤訊息與文件說明也同步更新。

## [0.18.0] - 2026-04-29

### 新增 / 改進（v0.18.0）

- **提問輸入框支援手動附圖上下文**：在 AskPage 對話框輸入問題時，現在可直接用 `Ctrl+V`（macOS 為 `Cmd+V`）貼上剪貼簿圖片，或把圖片拖曳到輸入框中，單次提問最多可附加 4 張圖片。
- 圖片會顯示在輸入框正上方的縮圖列，可逐張移除；滑鼠移到縮圖上會放大預覽，點擊縮圖會在新頁籤開啟原圖。
- 這些手動附加的圖片會一併送給 Gemini、OpenAI、Azure OpenAI 與 OpenAI Compatible API，與原本的文字、選取範圍與截圖模式共同作為本次提問上下文。

## [0.17.6] - 2026-04-29

### 修正 / 更新（v0.17.6）

- **Header 產品名稱與高度調整**：對話框 Header 左側改為顯示產品名稱「頁問」，並加高 Header row，讓版面更舒展。
- **Provider 資訊移至輸入提示**：原本 Header 中的 AI 提供者與模型名稱，現在會以親切的文字顯示在提問輸入框 placeholder 中，切換提供者時也會同步更新。

## [0.17.5] - 2026-04-29

### 修正 / 更新（v0.17.5）

- **對話框焦點透明度修正**：只要鍵盤焦點停留在對話框或指令提示選單內的任一元素，對話框就會保持不透明。
- **Header 深色視覺調整**：對話框 Header row 改為深藍灰底色，並同步調整提供者名稱、模型標籤與 Header 按鈕的前景色、底色與邊框。

## [0.17.4] - 2026-04-29

### 修正 / 更新（v0.17.4）

- **完整截圖預覽開啟修正**：修正點擊使用者訊息右上角截圖縮圖時，新頁籤可能因瀏覽器阻擋 `data:` URL 導航而顯示空白的問題；現在會開啟 Blob 預覽頁顯示完整截圖。

## [0.17.3] - 2026-04-28

### 修正 / 更新（v0.17.3）

- **截圖按鈕停用樣式調整**：截圖模式停用時，按鈕底色、邊框、文字與 Emoji 圖示會呈現灰色停用狀態，讓目前狀態更容易辨識。

## [0.17.2] - 2026-04-28

### 修正 / 更新（v0.17.2）

- **自訂斜線命令送出顯示修正**：執行自訂斜線命令時，使用者訊息現在會顯示實際套用的自訂提示詞，而不是只顯示輸入的斜線命令名稱，避免誤以為送給模型的是 `/command` 本身。

## [0.17.1] - 2026-04-28

### 修正 / 更新（v0.17.1）

- **代理模式網頁更新行為調整**：系統提示現在會要求模型只要識別出目前任務是更新網頁內容，就直接呼叫 `run_js` 執行 DOM、文字、樣式、屬性、版面或表單狀態更新，不再先詢問確認或只提供操作說明。

## [0.17.0] - 2026-04-28

### 新增 / 改進（v0.17.0）

- **截圖訊息縮圖**：截圖模式啟用後，每次送出一般提問、`/summary` 或自訂命令時，都會在送出當下擷取目前可視範圍。
- 使用者訊息右上角會附上該次提問的截圖縮圖，滑鼠移到縮圖上會放大預覽，點擊縮圖可在新視窗開啟完整截圖。
- 截圖會共用同一張送出當下的畫面作為模型視覺上下文，避免 UI 顯示與送給模型的截圖時間點不一致。
- 調整代理模式系統提示：模型完成簡短計畫後會直接執行，不再要求使用者先確認，除非使用者明確要求確認或缺少必要資訊。

## [0.16.0] - 2026-04-28

### 新增 / 改進（v0.16.0）

- **新增 Ctrl+L 清除對話快速鍵**：AskPage 對話框開啟時，按下 `Ctrl+L` 會直接執行 `/clear`，清除目前對話與提問歷史。
- 透過對話框開啟期間的捕獲階段鍵盤事件攔截 `Ctrl+L`，避免瀏覽器內建的網址列快速鍵先取得焦點。

## [0.15.2] - 2026-04-28

### 新增 / 改進（v0.15.2）

- **提示與錯誤處理**：強化提示字串與 API 錯誤處理流程。
- **主世界腳本執行**：切換為 `chrome.userScripts` 執行主世界 JavaScript，提升與頁面腳本互通性。
- **版本更新**：將版本推升至 `0.15.2`。

## [0.15.1] - 2026-04-28

### 新增 / 改進（v0.15.1）

- **對話與核心架構升級**：更新對話架構與核心流程，含 dialog/agent 行為提升。

## [0.15.0] - 2026-04-27

### 新增 / 改進（v0.15.0）

- **新增單頁面 tool calling 機制**：AskPage 現在可讓模型透過結構化工具直接讀取或操作目前網頁，並套用到 Gemini、OpenAI、Azure OpenAI 與 OpenAI Compatible。
  - 新增 `get_page_title`、`inspect_selection`、`inspect_form_fields`、`fill_form_fields`、`replace_dom_content`、`get_element_content`、`click_element`、`run_javascript` 八個頁面工具。
  - 支援以 selector 與欄位文字模糊比對方式填寫文字欄位、下拉選單、核取方塊與 Radio Button，並在寫入後補送 `input` / `change` 事件。
  - 支援將 raw HTML 直接回填到目前選取範圍；若沒有選取範圍，則可依 selector 直接取代目標元素的 `innerHTML`。
  - 變更型工具改為直接執行，不再跳出瀏覽器確認框中斷工具流程。
  - `run_javascript` 會透過 `chrome.scripting.executeScript(..., { world: 'MAIN' })` 在頁面主世界執行，通常可避開網站 CSP 對動態腳本的限制，也能直接存取頁面腳本建立的全域變數與函式。
  - 多步驟工具調用會即時把目前輪次、模型選擇的工具、目前正在執行的工具，以及上一輪工具結果顯示在對話框中，不再只顯示 `...thinking...`。
  - 工具執行失敗時，錯誤訊息會回傳給模型，且最終顯示的錯誤也會寫回對話歷史，方便使用者直接接著說 `try again`。
  - 工具調用上限提高到 50 輪。
  - AskPage 對話框在輸入提問時，會攔截鍵盤、輸入、貼上、拖放與組字事件，不再把事件傳回原本頁面。
  - 修正輸入事件攔截回歸：恢復 Enter 送出、Shift+Enter 換行、Esc 關閉與 slash 指令提示，同時維持輸入事件不外洩到宿主頁面。
  - OpenAI Compatible 採 best-effort 模式：若端點不支援 tool calling，會自動退回一般文字對話並明確提示限制。
  - OpenAI 模型選單已補上 `gpt-5.3`、`gpt-5.4`、`gpt-5.5`，並同步更新設定頁與舊版 popup 的模型清單。

## [0.14.2] - 2026-04-26

### 新增 / 改進（v0.14.2）

- **輸入框升級**：將對話輸入框改為可自動高度調整的 textarea。
- **程式碼區塊功能**：新增語法高亮與複製按鈕。
- **代理行為文件**：補齊 AI 代理行為與提示詞邏輯文件。

## [0.14.1] - 2026-04-26

### 新增 / 改進（v0.14.1）

- **HTML 模式整合**：新增 HTML 模式以提升頁面上下文分析品質。
- **多輪上下文修正**：修正多輪對話中上下文遺失問題。

## [0.14.0] - 2026-04-25

### 修正 / 更新（v0.13.3）

- **多輪對話上下文修正**：修正追問時沒有把前文對話帶回各家 LLM provider 的問題，讓 Gemini、OpenAI、Azure OpenAI 與 OpenAI Compatible 都能延續同一段對話脈絡。
  - 對話視窗關閉再開啟後，會保留目前頁面上的對話內容，不再每次都從空白狀態重新開始。
  - 自訂斜線命令與一般提問的實際提示內容會正確保留到後續追問，改善摘要、翻譯等指令鏈式追問品質。
  - 目前頁面的文字內容與選取文字會在各 provider 的請求中一併納入，避免 provider 切換後遺失上下文。

## [0.13.2] - 2026-04-16

### 修正 / 更新（v0.13.2）

- **Code Fence 換行修正**：修正助理訊息中的 Markdown code fence 在顯示程式碼時，因樣式重設導致無法正確保留原始換行的問題。
  - 保留程式碼區塊原本的水平捲動行為，避免過長單行被硬性折行。
  - 調整 `.gemini-msg-assistant pre code` 的樣式，讓 fenced code 重新繼承 `<pre>` 的 `white-space` 與排版設定。
  - 維持 inline code 與 fenced code 的樣式分流，避免修正 code block 時影響段落內反引號內容。

## [0.13.1] - 2026-04-15

### 修正 / 更新（v0.13.1）

- **中文輸入法 Enter 誤送出修正**：修正對話框輸入欄位在使用中文輸入法選字或確認組字時，按下 `Enter` 會被誤判成送出提問的問題。
  - 新增 IME 組字狀態追蹤，避免在 `compositionstart` 到 `compositionend` 期間誤觸送出。
  - 補上剛完成組字那一下 `Enter` 的保護，確認中文字後必須再按一次 `Enter` 才會真正送出。
  - 同步保護指令選單的鍵盤確認流程，避免組字期間誤觸命令套用與送出。

## [0.13.0] - 2026-04-05

### 新增 / 改進（v0.13.0）

- **點擊圖示觸發提問視窗**：點擊擴充功能工具列圖示時，行為改為直接觸發當前頁面的提問對話框
  - 若使用者從未開啟過設定頁面（第一次使用），點擊圖示仍會先開啟設定頁以完成初始設定
  - 設定頁一旦被開啟過，後續點擊圖示即直接在當前頁面彈出提問視窗，體驗與快速鍵一致
  - github.dev 及 *.github.dev 網域維持停用行為不受影響

## [0.12.1] - 2026-04-01

### 修正 / 更新（v0.12.1）

- **設定頁 Gemini 模型更新**：將設定頁 `Gemini 模型` 選項中的 `gemini-3-pro-preview` 與 `gemini-3-flash-preview` 更換為 `gemini-3.1-pro-preview` 與 `gemini-3.1-flash-lite-preview`，其餘模型選項不變。

## [0.12.0] - 2026-02-02

### 新增 / 改進（v0.12.0）

- **OpenAI 相容端點**：新增 OpenAI 相容端點支援。
- **設定匯入匯出**：加入設定匯入與匯出功能，方便跨環境同步。

## [0.11.4] - 2026-02-01

### 修正 / 更新（v0.11.4）

- **CSS 隔離強化**：進一步強化樣式隔離，並同步支援 Gemini 3 系列模型。

## [0.11.3] - 2025-12-20

### 修正 / 更新（v0.11.3）

- **CSS 樣式隔離修復**: 修正擴充功能的 CSS 樣式會影響宿主頁面樣式的問題
  - 在所有主要擴充功能元素（`#gemini-qna-overlay`、`#gemini-qna-dialog`、`#gemini-qna-messages` 等）上添加 `all: initial` 重置，完全隔離擴充功能樣式
  - 更新所有 CSS 選擇器以使用更嚴格的作用域（例如 `#gemini-qna-messages .gemini-msg-assistant` 而非 `.gemini-msg-assistant`）
  - 確保擴充功能內部的樣式（ul、ol、li、h1-h6、p、pre、code、strong、b 等元素）不會洩漏到宿主頁面
  - 重新設定所有必要的樣式屬性（字體、顏色、間距等），確保擴充功能外觀不變
  - 更新深色主題的 CSS 選擇器以匹配新的作用域規則
  - 所有擴充功能元素現在完全獨立於宿主頁面的 CSS，不會受到影響也不會影響宿主頁面

## [0.11.2] - 2025-12-16

### 修正 / 更新（v0.11.2）

- 修正 gpt-5 系列模型的 `temperature` 參數問題：gpt-5 系列模型不支援自訂 temperature 值，現已移除該參數以避免 API 400 錯誤
- 同時修正 OpenAI 和 Azure OpenAI 提供者的參數處理邏輯

## [0.11.1] - 2025-12-16

### 修正 / 更新（v0.11.1）

- Azure API Version 下拉選單只保留 2024-10-21 及之後的版本，並按時間排序（最新在最下方），預設仍為 `2024-10-21`
- README 同步更新支援版本清單與預設值說明

## [0.11.0] - 2025-12-15

### 新增 / 改進（v0.11.0）

- **🎉 新增 Azure OpenAI 提供者支援**
  - 新增第三個 AI 提供者：Azure OpenAI
  - 支援自訂 Azure OpenAI Endpoint、Deployment Name 和 API Version
  - 提供者切換快速鍵 (Ctrl+Shift+S) 現在會在 Gemini → OpenAI → Azure OpenAI 之間循環
  - 設定頁面新增 Azure OpenAI 專屬設定區塊，包含：
    - API Key (使用 AES-256-GCM 加密)
    - Endpoint URL
    - Deployment Name
    - API Version 選擇器（支援多個版本）
  - 對話框即時顯示當前使用的 Azure OpenAI 部署名稱
  - 完整的錯誤處理，包含 401、404、429 和 5xx 錯誤的友善提示

- **📚 文件更新**
  - README.md 新增 Azure OpenAI 設定說明
  - 新增 Azure Portal 設定步驟指引
  - 更新支援的 API 版本列表

## [0.10.0] - 2025-12-15

### 修正 / 更新（v0.10.0）

- 調整 OpenAI 參數處理：gpt-5 與 o 系列模型統一使用 `max_completion_tokens`，並僅在支援的模型上送出 `temperature`，避免請求被 API 拒絕

## [0.9.2] - 2025-10-01

### 修正 / 更新（v0.9.2）

- 文件維護更新與小幅改進

## [0.9.1] - 2025-09-26

### 修正 / 更新（v0.9.1）

- 將設定與程式碼中的 `gemini-2.5-flash-lite-preview-06-17` 換成 `gemini-2.5-flash-lite`。（已移除所有原始參照）
- 新增 `gemini-flash-lite-latest` 並將其設為擴充功能預設模型。
- 更新 `settings.html`、`popup.html`、`settings.js`、`popup.js`、`content.js`、`README.md` 與相關文件以反映上述變更。

## [0.9.0] - 2025-09-22

### 新增 / 改進

- 觸發按鍵：預設快速鍵從 Ctrl+I 改到 Ctrl+Shift+Y
  - 避免與其他擴充功能或特定網站本身的快捷鍵衝突
  - 使用者依然可在 Chrome 擴充功能頁面自訂快捷鍵
- 體驗優化：點擊工具列圖示始終開啟或聚焦「設定」分頁，減少第一次使用的困惑

## [0.8.0] - 2025-09-20

### 新增 / 改進

- 維運流程調整：移除 web-ext 驗證與打包流程，改為輕量化建置
  - `npm run build` 目前僅執行 ESLint 程式碼檢查
  - 提供手動打包指引，改由開發者手動壓縮上傳至 Chrome Web Store
- CI 品質檢查工作流程更新（.github/workflows/quality-check.yml）
  - 移除對 web-ext 的依賴，改為基本 Manifest/檔案完整性檢查
  - 檢查摘要輸出更清晰，便於審閱
- 文件同步更新
  - README 與 PUBLISH 說明同步到新流程（移除 validate、調整打包步驟）
  - 專案說明（copilot-instructions）已更新為最新開發/發布流程

## [0.7.1] - 2025-09-19

### 新增

- 點擊擴充功能圖示（Toolbar Icon）將會直接開啟或聚焦設定頁（Options，`settings.html`）
  - 使用 `chrome.action.onClicked` 觸發，透過 `chrome.runtime.openOptionsPage()` 實作
  - 不新增任何權限，符合 Manifest V3 與專案安全規範
  - 既有快捷鍵（Ctrl+I）與內容腳本行為不受影響

## [0.7.0] - 2025-09-19

### 新增

- **在特定網域停用此擴充功能**: 在 GitHub.dev 網域自動停用 AskPage 擴充功能
  - 當目前分頁網址為 `github.dev` 或任何 `*.github.dev` 子網域時，不會傳送指令給內容腳本
  - 以避免在 GitHub.dev（瀏覽器 IDE）環境造成快捷鍵衝突與視覺干擾
  - 相關日誌以 `[AskPage]` 前綴清楚記錄目前網址與停用原因

## [0.6.0] - 2025-08-02

### 新增

- **全頁面設定介面**: 將原本的彈出視窗設定改為全頁面設定界面，提供更寬敞的操作空間
  - 響應式設計，支援桌面和行動裝置
  - 現代化的卡片式佈局，提升視覺體驗
  - 更清晰的分類標籤頁設計
- **自訂斜線命令系統**: 全新的自訂斜線命令管理功能
  - 使用者可以新增、編輯、刪除自訂斜線命令
  - 每個自訂命令包含命令名稱（必須以 / 開頭）和提示內容
  - 內建命令和自訂命令的統一管理界面
  - 自訂命令會自動整合到智慧提示（intellisense）系統
  - 命令名稱驗證，確保格式正確性（只能包含字母、數字、底線和連字符）
- **動態命令列表**: 對話框的歡迎訊息會動態顯示使用者的自訂命令
  - 顯示自訂命令名稱和簡化的提示內容預覽
  - 引導使用者前往設定頁面管理更多命令
- **未知命令處理**: 當使用者輸入未定義的斜線命令時，提供友善的錯誤訊息和可用命令列表

### 改進（v0.6.0）

- **擴充功能設定方式**: 從彈出視窗改為全頁面設定，通過右鍵點擊擴充功能圖示選擇「選項」進入設定
- **命令管理體驗**: 內建命令（/clear、/summary、/screenshot）和自訂命令使用統一的管理介面
- **智慧提示增強**: 自動完成功能現在包含所有自訂命令，並顯示命令的簡短描述
- **設定頁面體驗**: 採用現代化設計語言，支援深色/淺色主題自動切換
- **回饋訊息優化**: 更清晰的成功/錯誤狀態提示

### 技術改進

- **儲存結構擴展**: 新增 `CUSTOM_COMMANDS` 儲存鍵用於管理自訂命令
- **模組化設計**: 設定功能拆分為獨立的 `settings.html` 和 `settings.js`
- **向後相容性**: 保持所有現有功能和 API 金鑰加密機制不變

## [0.5.2] - 2025-08-02

### 修復

- **小幅修復和改進**: 版本維護更新
  - 程式碼品質改善
  - 依賴項目更新

## [0.5.1] - 2025-08-01

### 修復

- **重置設定功能修復**: 修復重置設定時 API Key 被損壞的嚴重問題
  - 修復重置邏輯中加密密鑰被意外清除的 bug
  - 改進 API Key 解密失敗時的錯誤處理和用戶提示
  - 確保重置設定時保留加密密鑰（ENCRYPTION_KEY），避免已加密的 API Key 無法解密
  - 新增明確的錯誤訊息，當解密失敗時提示用戶重新輸入 API Key
  - 保持對純文字格式 API Key 的向後兼容性

## [0.5.0] - 2025-08-01

### 新增

- **自訂 /summary 命令提示功能**: 新增可自訂總結命令提示語的功能
  - 總結提示語預設填入擴充套件預設內容：「請幫我總結這篇文章，並以 Markdown 格式輸出，內容包含「標題」、「重點摘要」、「總結」」
  - placeholder 文字顯示相同的預設提示內容，讓使用者清楚瞭解預設行為
  - 使用者可在設定中客製化總結命令的行為
- **多頁籤設定介面**: 完全重新設計擴充功能的設定介面，採用現代化的頁籤設計
  - **AI 提供者頁籤**: 集中管理 Gemini 和 OpenAI 的設定
  - **自訂斜線命令頁籤**: 管理自訂命令提示語設定
  - 響應式設計，支援深色/淺色主題自動切換
  - 頁籤切換包含平滑動畫效果
- **截圖功能狀態提醒**: 新增智慧截圖狀態提醒功能，大幅提升使用者體驗
  - **截圖功能停用時（預設狀態）**: 顯示「/screenshot - 啟用截圖功能 (預設關閉)」
  - **截圖功能啟用時**: 顯示「/screenshot - ? **截圖功能已啟用** - 停用截圖功能」
  - 額外提醒：「⚠️ **提醒：截圖功能目前為啟用狀態**」
  - 詳細說明：「系統會自動在您的提問中包含當前頁面截圖進行分析。」
- **自動回焦輸入框功能**: 新增對話框提問送出後自動回到輸入框的功能，提升操作流暢性
  - 一般提問送出後自動將鍵盤游標回到文字輸入框
  - `/clear` 命令執行後自動回焦到輸入框
  - `/screenshot` 命令執行後自動回焦到輸入框
  - 使用者體驗提升：無需手動點擊輸入框即可繼續提問
- **重置設定功能**: 新增「重置設定」按鈕，允許使用者一鍵恢復預設設定，同時保留已設定的 API Keys (Gemini 和 OpenAI)

### 改進（v0.5.0）

- **文字統一化**: 將對話框中的提示文字從「可用指令:」統一改為「內建斜線命令：」，提升使用者體驗的一致性
- **預設內容填入**: 總結提示語 textarea 現在會預設填入擴充套件的預設提示內容
- **清晰的提示文字**: placeholder 顯示完整的預設提示，讓使用者瞭解預設行為
- **動態狀態顯示**: 歡迎訊息會根據當前截圖功能狀態動態調整
- **清晰的視覺提示**: 使用醒目的圖示（?、⚠️）和粗體文字強調重要資訊
- **向後相容性**: 保持所有現有功能不變，僅增強使用者介面
- **自動回焦機制**: 提升對話互動的連續性和效率
- **設定介面優化**: 更大的設定視窗尺寸（420x520px），提供更佳的使用體驗

### 技術細節

- 新增 `CUSTOM_SUMMARY_PROMPT_STORAGE` 儲存鍵值
- 新增 `DEFAULT_SUMMARY_PROMPT` 常數確保一致性
- 動態狀態檢測：透過 `getScreenshotEnabled()` 即時檢測截圖功能狀態
- 智慧訊息生成：根據截圖狀態動態產生相應的提醒訊息和命令說明
- 視覺化回饋：使用明確的圖示和格式化文字提升可讀性
- 自動回焦實作：在 `handleAsk()` 函數的關鍵位置添加 `input.focus()` 調用
- 新增完整的頁籤導航系統和樣式
- 實作設定重置功能，保護 API Key 不被清除

## [0.4.0] - 2025-07-17

### 新增

- **截圖功能切換**: 新增 `/screenshot` 指令可以啟用/停用截圖功能
- **截圖狀態記憶**: 截圖啟用/停用狀態會自動儲存，重新載入頁面後保持設定
- **動態指令說明**: `/screenshot` 指令說明會根據目前狀態顯示「啟用截圖功能」或「停用截圖功能」

### 改進（v0.4.0）

- **預設行為變更**: 截圖功能現在預設為關閉狀態，需要手動啟用
- **使用者體驗**: 移除歡迎訊息中的自動截圖提及，改為說明截圖功能預設關閉
- **效能最佳化**: 當截圖功能停用時，不會進行不必要的截圖捕獲作業
- **狀態回饋**: 切換截圖功能時提供清楚的狀態回饋訊息

### 技術細節

- 新增 `SCREENSHOT_ENABLED_STORAGE` 儲存鍵值
- 實作 `getScreenshotEnabled()`, `setScreenshotEnabled()`, `toggleScreenshotEnabled()` 函式
- 修改 `askGemini()` 函式以條件性捕獲截圖
- 更新智慧提示系統以動態顯示正確的指令說明
- 更新歡迎訊息以反映新的預設行為

## [0.3.1] - 2025-07-17

### 修正

- **API 金鑰解密問題**: 修正從 OpenAI 切換到 Gemini 時出現「API key not valid」錯誤的問題
- **統一 API 金鑰處理**: `askGemini` 函式現在正確執行 API 金鑰解密，與 `askOpenAI` 函式保持一致
- **提升錯誤處理**: 增加更詳細的除錯日誌和錯誤訊息

## [0.3.0] - 2025-07-17

### 新增

- **多 AI 提供者支援**: 新增 OpenAI 作為第二個 AI 提供者選項
- **提供者切換功能**: 使用 `Ctrl+Shift+P` 快速切換 AI 提供者
- **OpenAI 模型支援**: 支援 14 種 OpenAI 模型
  - gpt-5.2, gpt-5.1, gpt-5, gpt-5-chat-latest, gpt-5-mini, gpt-5-nano
  - gpt-4o, gpt-4o-mini
  - gpt-4.1, gpt-4.1-mini
  - o4-mini, o3, o3-mini, o3-pro
- **API 金鑰加密**: 使用 AES-256-GCM 加密儲存所有 API 金鑰
- **提供者顯示**: 對話框標題顯示當前使用的 AI 提供者和模型
- **向後相容性**: 現有 Gemini API 金鑰繼續正常運作

### 修正

- **OpenAI o 系列模型**: 修正 o 系列模型 (o3, o3-mini, o3-pro, o4-mini) 的參數相容性
  - 使用 `max_completion_tokens` 而非 `max_tokens`
  - 移除不支援的 `temperature` 參數
- **CSS 樣式**: 統一設定頁面中標籤和輸入欄位的行高
- **OpenAI o 系列模型相容性**: 進一步修正 o 系列模型參數問題
  - 修正 `max_tokens` 參數問題，改用 `max_completion_tokens`
  - 完全移除 o 系列模型不支援的 `temperature` 參數
- **設定頁面 UI**: 修正欄位行高一致性問題，提升視覺體驗

### 改進（v0.3.0）

- **錯誤處理增強**: 針對 OpenAI API 的特定錯誤回應 (401, 429, 5xx)
- **重試機制**: 網路失敗時的指數退讓重試邏輯
- **安全性提升**: API 金鑰在記錄中僅顯示前後 4 個字元
- **UI 一致性**: 修正設定頁面的行高一致性問題
- **文件更新**: 更新 README.md 和 CHANGELOG.md，完善多提供者支援說明
- **版本管理**: 統一 package.json 和 manifest.json 版本號

### 技術細节

- 新增 `switch-provider` 鍵盤指令
- 實作工廠模式統一 AI 提供者介面
- 增強的錯誤處理和使用者回饋
- 最小化變更：僅新增 494 行，刪除 33 行程式碼

## [0.2.0] - 2025-07-16

### 新增

- 加入「視覺」能力，可以詢問你在當前畫面上看到的東西

## [0.1.0] - 2025-07-09

Initial release

### 新增

- 在設定頁面加入 Gemini 模型選擇下拉選單
- 支援動態切換 Gemini AI 模型
- 可選擇的模型包括：
  - gemini-2.5-pro
  - gemini-2.5-flash
  - gemini-2.5-flash-lite
  - gemini-flash-lite-latest（作為預設模型）
- 模型選擇會自動儲存並套用至後續的 AI 請求
- 預設使用 gemini-flash-lite-latest 模型
- 基本的 Chrome 擴充功能架構
- Gemini API 整合
- 對話框介面設計
- 支援選取文字提問
- 內建指令系統 (`/clear`, `/summary`)
- 提問歷史記錄功能
- 快速鍵支援 (Ctrl+I)
- Markdown 渲染支援
- HTML 內容清理 (DOMPurify)
- API Key 設定介面
- 建立完整的 CI/CD 自動化流程
- GitHub Actions 工作流程設定
- 自動化發布到 Chrome Web Store
- 程式碼品質檢查自動化
- ESLint 程式碼風格檢查
- Web Extension 驗證

### 改進（v0.1.0）

- 新增詳細的文件說明
- 建立 PUBLISH.md 發布指南
- 完善 README.md 使用說明

### 技術規格

- Manifest V3 架構
- 支援繁體中文回應
- 安全的 HTML 渲染
- 本地儲存 API Key 和歷史記錄
- 響應式設計介面

---

## 版本說明

### 版本號格式

我們使用語意化版本號: `主版本.次版本.修訂版本`

- **主版本**: 不相容的 API 變更
- **次版本**: 新增功能但向後相容
- **修訂版本**: 向後相容的錯誤修正

### 變更類型

- **新增**: 新功能
- **改進**: 現有功能的改善
- **修正**: 錯誤修正
- **安全性**: 安全性相關的修正
- **移除**: 移除的功能
- **廢棄**: 即將移除的功能

<!-- 版本鏈接 -->
[0.13.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.12.1...v0.13.0
[0.10.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/doggy8088/ask-page-extension/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/doggy8088/ask-page-extension/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.7.1...v0.8.0
[0.7.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.6.0...v0.7.0
[0.7.1]: https://github.com/doggy8088/ask-page-extension/compare/v0.7.0...v0.7.1
[0.6.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/doggy8088/ask-page-extension/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/doggy8088/ask-page-extension/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/doggy8088/ask-page-extension/releases/tag/v0.1.0

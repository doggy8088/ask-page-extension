'use strict';

// 依網域保存對話紀錄（#44）：內容腳本的還原、節流寫入、清除與多分頁同步。

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const contentSource = read('src/content.js');
const persistenceLibrary = require('../src/lib/conversation-persistence.js');

function section(source, start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert(first >= 0 && last > first, `Missing source section: ${start}`);
    return source.slice(first, last);
}

// ---------- 結構 ----------
{
    const addTurnSource = section(contentSource, 'function addConversationTurn(', 'function truncateConversationFromTurn(');
    assert.match(addTurnSource, /conversationHistory\.push\(turn\);[\s\S]*scheduleConversationPersist\(\);/, '新增 turn 後排程保存');

    const truncateSource = section(contentSource, 'function truncateConversationFromTurn(', 'const USER_MESSAGE_COPY_ICON_SVG');
    assert.match(truncateSource, /scheduleConversationPersist\(\);\s*return turn;/, '編輯訊息截斷後排程保存');

    const compactionSource = section(contentSource, 'function applyConversationCompactionState(', 'async function loadAutoCompactionSettings(');
    assert.match(compactionSource, /scheduleConversationPersist\(\);/, '套用壓縮摘要後排程保存');

    const finishSource = section(contentSource, 'function finishAskTask(task) {', 'function canUpdateAskTaskUi(');
    assert.match(finishSource, /activeAskTask = null;[\s\S]*releaseConversationWriter\(\);/, '任務結束時立即保存，寫入完成前仍持有寫入者狀態');

    const clearSource = section(contentSource, 'function clearConversationHistory() {', 'function resetConversationState() {');
    assert.match(clearSource, /resetConversationState\(\);\s*(?:\/\/[^\n]*\n\s*)*flushConversationPersist\(\);/, '清除對話後立即移除保存的紀錄');

    // 就地改寫 turn 的地方（軌跡群組、工具列）排程保存；串流中的逐字更新不保存
    const syncGroupSource = section(contentSource, '        const syncGroup = (group', '        const sealGroup = (group)');
    assert.match(syncGroupSource, /if \(persist\) \{\s*scheduleConversationPersist\(\);\s*\}/);
    assert.match(syncGroupSource, /group\.turn\.buildInterruptedHtml = group\.isRunning/, '仍在執行的群組提供已中斷版本的 HTML');
    assert.match(syncGroupSource, /entry\.state === 'pending' && entry\.toolCall[\s\S]*buildToolTraceMessage\(entry\.id, entry\.toolCall, null, 'stopped'\)/);
    assert.match(section(contentSource, '        const renderStreamedReasoning = () => {', '        const scheduleStreamedReasoningRender = () => {'), /syncGroup\(streamedReasoningGroup, \{ scrollToBottom: true, persist: false \}\);/);
    assert.match(section(contentSource, '            reportToolCalls(toolCalls) {', '            reportToolResults(toolResults) {'), /state: 'pending',\s*toolCall,/, '工具列保留 toolCall 供中斷時重建');
    assert.match(section(contentSource, '    function updateToolTraceMessage(entry', '    function formatTraceGroupSummaryMeta('), /scheduleConversationPersist\(\);/);
    assert.match(section(contentSource, '        const syncStreamedTurn = (', '        const pinMessageTop = ('), /if \(finalized\) \{\s*scheduleConversationPersist\(\);\s*\}\s*return streamedTurn;/);

    // 保存與匯出都用已中斷版本的 HTML，並記錄保存時是否有任務在跑
    const writeSource = section(contentSource, 'async function writePersistedConversation() {', 'function handleConversationPersistError(');
    assert.match(writeSource, /const history = getPersistableConversationHistory\(\);/);
    assert.match(writeSource, /interrupted: running,/);
    // 寫入前比對 meta 的 revision，不同就改為不保存模式；本體與 meta 同一次寫入、清除時一起移除
    assert.match(writeSource, /const currentMeta = await readStoredConversationMeta\(\);[\s\S]*if \(\(currentMeta\?\.revision \?\? null\) !== conversationStoredRevision\) \{\s*enterUnsavedConversationMode\('conflict'\);\s*return;/);
    assert.match(writeSource, /await chrome\.storage\.local\.remove\(\[key, metaKey\]\);/);
    assert.match(writeSource, /await chrome\.storage\.local\.set\(\{ \[key\]: snapshot, \[metaKey\]: meta \}\);/);
    assert.match(writeSource, /tabId: conversationTabId,\s*running,/);

    // 變更對話前先同步：提問（建立任務前）、編輯重送、清除、匯入；送出後立即寫入，讓其他分頁知道有任務在跑
    assert.match(
        contentSource,
        /if \(!activeAskTask\) \{\s*const preparation = await prepareConversationMutation\(\(\) => handleAsk\(\)\);[\s\S]*?\}\s*const task = beginAskTask\(\);/
    );
    assert.match(contentSource, /const userTurn = addConversationTurn\('user', question, displayedQuestion, \{ screenshotDataUrl, inputImageDataUrls \}\);\s*(?:\/\/[^\n]*\n\s*)*flushConversationPersist\(\);/);
    const editSource = section(contentSource, '    async function submitUserMessageInlineEdit(', '    function startUserMessageInlineEdit(');
    assert.ok(editSource.indexOf('await prepareConversationMutation(') < editSource.indexOf('const task = beginAskTask();'), '編輯重送前同步');
    assert.match(editSource, /if \(messageElement\.isConnected\) \{\s*submitUserMessageInlineEdit\(messageElement, rawEditedText\);/, '記憶體被換掉後不重送舊元素');
    assert.match(editSource, /truncateConversationFromTurn\([\s\S]*?\);\s*(?:\/\/[^\n]*\n\s*)*flushConversationPersist\(\);/);
    const resetSource = section(contentSource, '    async function resetConversation(options = {}) {', '        clearConversationHistory();');
    assert.match(resetSource, /if \(!activeAskTask\) \{\s*const preparation = await prepareConversationMutation\(\(\) => resetConversation\(options\)\);/);
    assert.match(resetSource, /notifyConversationSyncedFromOtherTab\(\);\s*return;\s*\}\s*(?:\/\/[^\n]*\n\s*)*if \(activeAskTask\) \{\s*return;\s*\}/, '同步期間開始了新任務：不清除');
    const importSource = section(contentSource, '    async function importConversationFromFile(file) {', '    async function handleConversationMenuAction(action) {');
    assert.ok(importSource.indexOf('await prepareConversationMutation(() => importConversationFromFile(file));') < importSource.indexOf('resetConversationState();'), '匯入前同步');

    // 被擋下時提供「在此分頁提問但不保存」：改為不保存模式後重做一次
    const prepareSource = section(contentSource, '    async function prepareConversationMutation(retry) {', '    function getConversationUnsavedNoticeKey(reason) {');
    assert.match(prepareSource, /if \(busy\) \{\s*showConversationBusyPrompt\(retry\);\s*return \{ ok: false, changed \};/);
    assert.match(prepareSource, /enterUnsavedConversationMode\('user'\);[\s\S]*appendPersistentMessage\('assistant', getLocalizedText\('conversationUnsavedMode'\), \{\s*suppressCopyButton: true\s*\}, \{ includeInModelContext: false \}\);\s*retry\?\.\(\);/, '選擇不保存：先改模式、留下說明，再重做');
    assert.ok(prepareSource.indexOf("enterUnsavedConversationMode('user')") < prepareSource.indexOf('appendPersistentMessage('), '改為不保存模式後才新增說明，說明不會被寫入');
    assert.ok(!/addConversationTurn|appendPersistentMessage/.test(section(prepareSource, 'async function prepareConversationMutation(retry) {', 'function notifyConversationSyncedFromOtherTab()')), '擋下的提示本身不寫進對話紀錄');
    assert.match(contentSource, /activeDialogState\.notifyConversationUnsaved = \(reason\) => setLocalizedInputImageNotice\(getConversationUnsavedNoticeKey\(reason\)/);
    assert.match(contentSource, /if \(conversationUnsaved && conversationUnsavedReason !== 'incognito'\) \{\s*setLocalizedInputImageNotice\(/, '不保存模式每次開啟對話框都提醒');

    // 背景頁代為詢問寫入者：內容腳本只在被詢問的實例回覆
    assert.match(
        contentSource,
        /if \(request\?\.action === 'conversation-writer-ping'\) \{\s*const response = getConversationWriterPingResponse\(request\);\s*if \(response\) \{\s*sendResponse\(response\);\s*\}\s*return false;/
    );
    const backgroundSource = read('src/background.js');
    assert.match(backgroundSource, /request\.action === 'get-conversation-writer-status'/);
    const pingSource = section(backgroundSource, 'async function pingConversationWriter(', '\n}\n');
    assert.match(pingSource, /if \(response === CONVERSATION_WRITER_PING_TIMEOUT\) \{\s*return null;\s*\}/, '逾時不算已結束');
    assert.match(
        section(backgroundSource, "if (request.action === 'get-conversation-writer-status') {", "if (request.action === 'open-options-page') {"),
        /if \(writerTabId === null\) \{\s*sendResponse\(\{ tabId, alive: null \}\);/,
        '沒有分頁 ID 時回報不確定'
    );
    assert.match(pingSource, /return response\?\.writerId === writerId && response\.running === true;[\s\S]*catch \{\s*return false;/);
    assert.ok(!backgroundSource.includes('get-conversation-tab-status'), '舊的分頁存在檢查已移除');

    // 送出新提問前補上終止標記；執行工具前先寫入（工具可能讓頁面跳轉）
    assert.match(contentSource, /closeDanglingUserTurn\(\);\s*const userTurn = addConversationTurn\('user', question,/);
    assert.match(
        section(contentSource, '    async function executeToolCalls(', '            const toolResult = await executeToolCall('),
        /for \(const \[index, toolCall\] of toolCalls\.entries\(\)\) \{[\s\S]*await flushConversationPersist\(\);\s*throwIfAskTaskCancelled/,
        '每個工具執行前都寫入，包含同批前面工具的結果'
    );
    // 任務執行中保存這一輪的選取文字（回答成功後才寫入 conversationSelectedText）
    assert.match(
        section(contentSource, '    async function askAI(question', '        await ensureSkillsRuntime();'),
        /if \(taskContext\) \{[\s\S]*taskContext\.selectedText = capturedSelectedText;/
    );
    assert.match(writeSource, /selectedText: typeof activeAskTask\?\.selectedText === 'string' \? activeAskTask\.selectedText : conversationSelectedText,/);

    // 匯入的訊息不綁定斜線指令等互動屬性，連同 Markdown 轉出的 HTML 一起移除
    assert.match(section(contentSource, '    function renderConversationHistoryMessages() {', '        resumeActiveMessagesAutoScroll(messagesEl'), /disableInteractiveCommands: turn\.imported === true,/);
    assert.match(
        section(contentSource, '    function renderAssistantMessageElement(', '        if (!options.suppressCopyButton && !isRawHtmlResponse)'),
        /if \(options\.disableInteractiveCommands \|\| element\._askpageTurn\?\.imported === true\) \{[\s\S]*stripInteractiveCommandAttributes\(element\);\s*\} else \{\s*bindInteractiveCommandElements\(element\);/
    );
    assert.match(section(contentSource, '    function exportConversation() {', '    // 匯入的檔案不可信任'), /history: getPersistableConversationHistory\(\),/);

    // 不在載入頁面時還原：第一次開啟對話框才讀取，之後開啟改為同步其他分頁
    assert.ok(!/^conversationRestorePromise = hydratePersistedConversation\(\);$/m.test(contentSource), '載入頁面時不讀取');
    assert.match(contentSource, /^let conversationRestorePromise = null;$/m);
    const createSource = section(contentSource, 'async function createDialog() {', '    function createInlineSlashCommandMarkup(command) {');
    assert.match(
        createSource,
        /if \(conversationRestorePromise\) \{\s*await conversationRestorePromise;\s*await refreshConversationFromStorage\(\);\s*\} else \{\s*conversationRestorePromise = hydratePersistedConversation\(\);\s*await conversationRestorePromise;\s*\}/
    );
    const restoreIndex = createSource.indexOf('conversationRestorePromise = hydratePersistedConversation();');
    assert.ok(restoreIndex < createSource.indexOf("clearConversationBtn.id = 'askpage-clear-conversation-btn';"), '清除按鈕建立前就已還原');
    {
        const createStart = contentSource.indexOf('async function createDialog() {');
        const renderIndex = contentSource.indexOf('    if (conversationHistory.length > 0) {\n        renderConversationHistoryMessages();', createStart);
        assert.ok(renderIndex > createStart + restoreIndex, '重繪紀錄前就已還原');
    }
    assert.ok(
        /activeDialogState\.notifyConversationPersistError = \(\) => setLocalizedInputImageNotice\('conversationSaveFailed'/.test(contentSource),
        '寫入失敗時在對話框顯示提示'
    );
}

// ---------- manifest 與設定匯出 ----------
{
    const manifest = JSON.parse(read('platforms/base/manifest.base.json'));
    const scripts = manifest.content_scripts[0].js;
    assert.ok(scripts.indexOf('lib/conversation-persistence.js') > -1, 'manifest 必須載入 conversation-persistence');
    assert.ok(scripts.indexOf('lib/conversation-persistence.js') < scripts.indexOf('content.js'));
    assert.ok(scripts.indexOf('lib/purify.min.js') < scripts.indexOf('content.js'), '還原時需要 DOMPurify');

    // 每個平台的 permissions 由 override 整份取代，三個平台都要有 unlimitedStorage
    for (const target of ['chrome', 'edge', 'safari']) {
        const builtManifestPath = path.join(root, 'dist', target, 'manifest.json');
        const permissions = fs.existsSync(builtManifestPath)
            ? JSON.parse(fs.readFileSync(builtManifestPath, 'utf8')).permissions
            : JSON.parse(read(`platforms/${target}/manifest.override.json`)).permissions;
        assert.ok(permissions.includes('unlimitedStorage'), `${target} 需要 unlimitedStorage`);
    }

    const settingsHtml = read('src/settings.html');
    assert.ok(settingsHtml.indexOf('lib/conversation-persistence.js') > -1
        && settingsHtml.indexOf('lib/conversation-persistence.js') < settingsHtml.indexOf('settings.js"'), '設定頁要先載入 conversation-persistence');
    const exportSource = section(read('src/settings.js'), 'exportButton.addEventListener', 'importButton.addEventListener');
    assert.match(exportSource, /isConversationStorageKey\(key\)/, '匯出設定時排除對話紀錄');
    assert.match(exportSource, /JSON\.stringify\(settings, null, 2\)/);
}

// ---------- 行為 ----------
const stateDeclarations = section(contentSource, 'const CONVERSATION_PERSIST_DELAY_MS', '// 代理執行中指示器最後記憶的位置');
const persistenceFunctions = section(contentSource, 'function getConversationPersistence() {', 'function requestOpenOptionsPage(');

const clone = (value) => JSON.parse(JSON.stringify(value));

// 一個 world 代表同一個瀏覽器：分頁共用 chrome.storage.local；背景頁依分頁 ID 找到該分頁目前的內容腳本實例詢問。
// 關閉分頁：instances.delete(tabId)；重新載入：以相同 tabId 建立新的 harness（取代舊實例）。
function createWorld(initial = {}) {
    return { storage: clone(initial), instances: new Map(), failStatus: false, beforeSet: null, beforePingReply: null, afterGet: null };
}

function createHarness({ world = createWorld(), failGet = false, hostname = 'example.com', tabId = 7, incognito = false } = {}) {
    const storage = world.storage;
    const calls = { get: 0, set: [], remove: [], sanitize: [], status: [], unsaved: [] };
    const windowListeners = {};
    let getFailures = failGet === true ? Infinity : Number(failGet) || 0;
    const timers = new Map();
    let timerId = 0;
    const sandbox = {
        console: { log() {}, warn() {} },
        Promise,
        Date,
        Math,
        JSON,
        String,
        Number,
        Array,
        Object,
        Boolean,
        window: {
            location: { hostname, protocol: 'https:' },
            addEventListener(type, listener) {
                (windowListeners[type] ||= []).push(listener);
            }
        },
        globalThis: null,
        AskPageConversationPersistence: persistenceLibrary,
        DOMPurify: {
            sanitize(html, config) {
                calls.sanitize.push({ html, config });
                return html.replace(/\sdata-askpage-command="[^"]*"/g, '');
            }
        },
        chrome: {
            extension: { inIncognitoContext: incognito },
            runtime: {
                async sendMessage(message) {
                    calls.status.push(clone(message));
                    if (world.failStatus) {
                        throw new Error('Extension context invalidated');
                    }
                    // 與 background.js 相同：沒有寫入者 → false；有寫入者但沒記下分頁 ID → null（無從詢問）
                    if (!message.writerId) {
                        return { tabId, alive: false };
                    }
                    if (message.writerTabId === null) {
                        return { tabId, alive: null };
                    }
                    if (world.beforePingReply) {
                        await world.beforePingReply();
                    }
                    const writer = world.instances.get(message.writerTabId);
                    const response = writer?.ping({ action: 'conversation-writer-ping', writerId: message.writerId });
                    return { tabId, alive: response?.writerId === message.writerId && response.running === true };
                }
            },
            storage: {
                local: {
                    async get(keys) {
                        calls.get++;
                        if (getFailures > 0) {
                            getFailures--;
                            throw new Error('storage unavailable');
                        }
                        const result = Object.fromEntries(keys.filter((key) => key in storage).map((key) => [key, clone(storage[key])]));
                        if (world.afterGet) {
                            // 讀到的是當下的資料，延遲之後才交回（模擬較慢的讀取）
                            await world.afterGet(keys);
                        }
                        return result;
                    },
                    async set(items) {
                        const copy = clone(items);
                        calls.set.push(copy);
                        if (world.beforeSet) {
                            await world.beforeSet();
                        }
                        Object.assign(storage, copy);
                    },
                    async remove(keys) {
                        for (const key of Array.isArray(keys) ? keys : [keys]) {
                            calls.remove.push(key);
                            delete storage[key];
                        }
                    }
                }
            }
        },
        setTimeout(callback) {
            timers.set(++timerId, callback);
            return timerId;
        },
        clearTimeout(id) {
            timers.delete(id);
        },
        resetCount: 0,
        notifyCount: 0
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(`
        let conversationHistory = [];
        let conversationCompactionState = null;
        let conversationSelectedText = '';
        let activeAskTask = null;
        let activeDialogState = {
            notifyConversationPersistError: () => { notifyCount++; },
            notifyConversationUnsaved: (reason) => { unsavedNotices.push(reason); }
        };
        function refreshClearConversationButton() {}
        function getLocalizedText(key) { return key; }
        function addConversationTurn(role, content, displayContent, options = {}) {
            const turn = { role, content, displayContent, ...options };
            conversationHistory.push(turn);
            return turn;
        }
        function resetConversationState() {
            resetCount++;
            conversationHistory = [];
            conversationCompactionState = null;
            conversationSelectedText = '';
        }
        ${stateDeclarations}
        ${persistenceFunctions}
        this.api = {
            hydrate: hydratePersistedConversation,
            sync: syncConversationWithStorage,
            refresh: refreshConversationFromStorage,
            schedule: scheduleConversationPersist,
            flush: flushConversationPersist,
            clear() {
                resetConversationState();
                return flushConversationPersist();
            },
            addTurn(turn) { conversationHistory.push(turn); },
            closeDanglingUserTurn,
            persistableHistory: getPersistableConversationHistory,
            enterUnsaved: enterUnsavedConversationMode,
            release: releaseConversationWriter,
            ping: getConversationWriterPingResponse,
            writerId: () => conversationPersistWriterId,
            setActiveTask(task) { activeAskTask = task; },
            setRestorePromise(promise) { conversationRestorePromise = promise; },
            state: () => ({
                history: conversationHistory,
                compaction: conversationCompactionState,
                selectedText: conversationSelectedText,
                ready: conversationPersistenceReady,
                revision: conversationStoredRevision,
                hasTimer: Boolean(conversationPersistTimer),
                hydrateFailed: conversationHydrateFailed,
                restorePromise: conversationRestorePromise,
                tabId: conversationTabId,
                unsaved: conversationUnsaved,
                unsavedReason: conversationUnsavedReason
            })
        };
    `, Object.assign(sandbox, { unsavedNotices: calls.unsaved }));
    const runTimers = () => {
        const callbacks = [...timers.values()];
        timers.clear();
        callbacks.forEach((callback) => callback());
    };
    world.instances.set(tabId, sandbox.api);
    return { sandbox, api: sandbox.api, storage, calls, runTimers, windowListeners, world };
}

const KEY = 'ASKPAGE_CONVERSATION:example.com';
const META_KEY = 'ASKPAGE_CONVERSATION_META:example.com';
const contents = (history) => [...history].map((turn) => turn.content);

// 其他分頁寫入的紀錄（本體＋meta）
function seedRecord({ history, revision = 'other-tab:7', running = false, writerId = 'other-tab', tabId = null, compaction = null, selectedText = '' }) {
    return {
        [KEY]: persistenceLibrary.buildStorageSnapshot({ history, compaction, selectedText, host: 'example.com', revision, interrupted: running, now: 1 }),
        [META_KEY]: persistenceLibrary.buildStorageMeta({ revision, writerId, tabId, running, now: 1 })
    };
}

const storedHistory = [
    { role: 'user', content: '問題' },
    {
        role: 'assistant',
        content: '執行過程',
        renderedHtml: '<details class="askpage-trace-group" data-state="running"><span data-askpage-command="/agent">x</span></details>',
        includeInModelContext: false,
        suppressCopyButton: true
    },
    { role: 'assistant', content: '回答', anthropicBlocks: [{ type: 'text', text: '回答' }] }
];
const storedRecord = seedRecord({
    history: storedHistory,
    compaction: { summaryText: '摘要', compactedTurnCount: 1 },
    selectedText: '選取'
});

// 在分頁 tabId 啟動一個「執行中」的任務並寫入（meta 標記 running）
async function startRunningTask(world, tabId, question = '慢慢來') {
    const writer = createHarness({ world, tabId });
    await writer.api.hydrate();
    writer.api.addTurn({ role: 'user', content: question });
    writer.api.addTurn({ role: 'assistant', content: '執行過程', includeInModelContext: false, suppressCopyButton: true });
    writer.api.setActiveTask({ id: 1 });
    await writer.api.flush();
    return writer;
}

(async () => {
    // 1. 還原：消毒、收尾中斷狀態，以 meta 的 revision 為準
    {
        const { api, calls } = createHarness({ world: createWorld(storedRecord) });
        assert.strictEqual(api.state().ready, false);
        await api.hydrate();
        const state = api.state();
        assert.strictEqual(state.ready, true);
        assert.strictEqual(state.history.length, 3);
        assert.strictEqual(state.history[1].renderedHtml, '<details class="askpage-trace-group" data-state="done"><span>x</span></details>');
        assert.deepStrictEqual(clone(state.history[2].anthropicBlocks), [{ type: 'text', text: '回答' }]);
        assert.strictEqual(state.compaction.summaryText, '摘要');
        assert.strictEqual(state.selectedText, '選取');
        assert.strictEqual(state.revision, 'other-tab:7');
        assert.strictEqual(state.tabId, 7, '還原時取得這個分頁的 ID');
        assert.deepStrictEqual([...calls.sanitize[0].config.FORBID_ATTR], [...persistenceLibrary.FORBIDDEN_HTML_ATTRIBUTES]);
        assert.strictEqual(calls.set.length, 0, '還原本身不寫入');
    }

    // 2. 不同網域讀不到別人的紀錄
    {
        const { api } = createHarness({ world: createWorld(storedRecord), hostname: 'other.example.com' });
        await api.hydrate();
        assert.strictEqual(api.state().history.length, 0);
        assert.strictEqual(api.state().ready, true);
    }

    // 3. 讀取失敗時不寫入，避免蓋掉已存的資料
    {
        const { api, calls, runTimers } = createHarness({ failGet: true });
        await api.hydrate();
        assert.strictEqual(api.state().ready, false);
        api.addTurn({ role: 'user', content: 'x' });
        api.schedule();
        runTimers();
        await api.flush();
        assert.strictEqual(calls.set.length + calls.remove.length, 0);
    }

    // 4. 節流寫入：多次排程合併成一次；本體與 meta 一起寫入
    {
        const { api, calls, storage, runTimers } = createHarness();
        await api.hydrate();
        api.addTurn({ role: 'user', content: '第一題' });
        api.schedule();
        api.addTurn({ role: 'assistant', content: '回答' });
        api.schedule();
        assert.strictEqual(api.state().hasTimer, true);
        runTimers();
        await api.flush();
        assert.strictEqual(calls.set.length, 2, '計時器一次、flush 一次');
        assert.deepStrictEqual(contents(storage[KEY].history), ['第一題', '回答']);
        assert.strictEqual(storage[KEY].host, 'example.com');
        assert.match(storage[META_KEY].revision, /:2$/);
        assert.strictEqual(storage[KEY].revision, storage[META_KEY].revision);
        assert.strictEqual(storage[META_KEY].writerId, api.writerId());
        assert.strictEqual(storage[META_KEY].tabId, 7);
        assert.strictEqual(storage[META_KEY].running, false);
        assert.strictEqual(api.state().revision, storage[META_KEY].revision);

        // 5. 清除對話：本體與 meta 一起移除，並取消尚未執行的排程
        api.addTurn({ role: 'user', content: '再問' });
        api.schedule();
        await api.clear();
        assert.deepStrictEqual(calls.remove, [KEY, META_KEY]);
        assert.ok(!(KEY in storage) && !(META_KEY in storage));
        assert.strictEqual(api.state().hasTimer, false);
        assert.strictEqual(api.state().revision, null);
    }

    // 6. 寫入失敗只提示一次
    {
        const { api, sandbox } = createHarness();
        await api.hydrate();
        sandbox.chrome.storage.local.set = async () => {
            throw new Error('QUOTA_BYTES quota exceeded');
        };
        api.addTurn({ role: 'user', content: 'x' });
        await api.flush();
        await api.flush();
        assert.strictEqual(sandbox.notifyCount, 1);
    }

    // 7. 多分頁同步：採用其他分頁寫入或清除後的版本
    {
        const world = createWorld();
        const a = createHarness({ world, tabId: 1 });
        const b = createHarness({ world, tabId: 2 });
        await a.api.hydrate();
        await b.api.hydrate();
        a.api.addTurn({ role: 'user', content: 'A 的提問' });
        await a.api.flush();

        let result = await b.api.sync();
        assert.deepStrictEqual({ ...result }, { changed: true, busy: false });
        assert.deepStrictEqual(contents(b.api.state().history), ['A 的提問']);
        result = await b.api.sync();
        assert.deepStrictEqual({ ...result }, { changed: false, busy: false }, 'revision 沒變不重設');

        await a.api.clear();
        result = await b.api.sync();
        assert.strictEqual(result.changed, true);
        assert.strictEqual(b.api.state().history.length, 0);
        assert.strictEqual(b.api.state().revision, null);

        // 這個分頁有任務在跑：不動記憶體
        a.api.addTurn({ role: 'user', content: 'A 再問' });
        await a.api.flush();
        b.api.setActiveTask({ id: 9 });
        result = await b.api.sync();
        assert.strictEqual(result.changed, false);
        assert.strictEqual(b.api.state().history.length, 0);
        b.api.setActiveTask(null);
    }

    // 7b. 同步讀取 storage 期間本地有新的寫入（例如匯入後 flush）：不採用讀到的舊快照
    {
        const world = createWorld(storedRecord);
        const { api, storage, sandbox, calls } = createHarness({ world });
        await api.hydrate();
        Object.assign(storage, seedRecord({ history: [{ role: 'user', content: '另一個分頁的舊版本' }], revision: 'other-tab:20' }));
        const originalGet = sandbox.chrome.storage.local.get;
        sandbox.chrome.storage.local.get = async (keys) => {
            const result = await originalGet(keys);
            sandbox.chrome.storage.local.get = originalGet;
            api.clear();
            api.addTurn({ role: 'user', content: '剛匯入' });
            api.flush();
            return result;
        };
        await api.sync();
        assert.deepStrictEqual(contents(api.state().history), ['剛匯入'], '記憶體不被讀到的快照覆蓋');
        await api.flush();
        assert.deepStrictEqual(contents(storage[KEY].history), ['另一個分頁的舊版本'], '也不覆蓋其他分頁已寫入的紀錄');
        assert.strictEqual(api.state().unsaved, true);
        assert.deepStrictEqual([...calls.unsaved], ['conflict']);
    }
    {
        // 開始同步時還有寫入在進行：等它完成後才讀取，讀到的是自己剛寫入的版本，不重設
        const { api, sandbox } = createHarness();
        await api.hydrate();
        api.addTurn({ role: 'user', content: '本分頁' });
        api.flush();
        const result = await api.sync();
        assert.strictEqual(result.changed, false);
        assert.strictEqual(sandbox.resetCount, 0);
        assert.deepStrictEqual(contents(api.state().history), ['本分頁']);
    }
    {
        // 同步前先寫入自己尚未執行的排程
        const { api, storage } = createHarness();
        await api.hydrate();
        api.addTurn({ role: 'user', content: '排程中' });
        api.schedule();
        const result = await api.sync();
        assert.strictEqual(result.changed, false);
        assert.strictEqual(api.state().hasTimer, false);
        assert.deepStrictEqual(contents(storage[KEY].history), ['排程中']);
    }

    // 8. 任務執行中保存：用已中斷版本的 HTML、meta 標記執行中；任務結束後的保存不帶標記
    {
        const { api, storage } = createHarness();
        await api.hydrate();
        api.addTurn({ role: 'user', content: '慢慢來' });
        api.addTurn({
            role: 'assistant',
            content: '執行過程',
            renderedHtml: '<details class="askpage-trace-group" data-state="running"></details>',
            buildInterruptedHtml: () => '<details class="askpage-trace-group" data-state="done">stopped</details>'
        });
        api.setActiveTask({ id: 3 });
        await api.flush();
        assert.strictEqual(storage[KEY].interrupted, true);
        assert.strictEqual(storage[META_KEY].running, true);
        assert.strictEqual(storage[META_KEY].tabId, 7, '記下寫入者所在的分頁');
        assert.strictEqual(storage[KEY].history[1].renderedHtml, '<details class="askpage-trace-group" data-state="done">stopped</details>');
        assert.strictEqual(api.state().history[1].renderedHtml, '<details class="askpage-trace-group" data-state="running"></details>', '畫面上的 turn 不受影響');
        assert.strictEqual(api.ping({ writerId: api.writerId() }).running, true);
        assert.strictEqual(api.ping({ writerId: 'someone-else' }), null, '只有被詢問的實例回覆');
        api.setActiveTask(null);
        await api.flush();
        assert.strictEqual(storage[KEY].interrupted, false);
        assert.strictEqual(storage[META_KEY].running, false);
    }

    // 8b. 任務執行中保存這一輪的選取文字；任務結束後用 conversationSelectedText
    {
        const { api, storage } = createHarness();
        await api.hydrate();
        api.addTurn({ role: 'user', content: '這段是什麼意思' });
        api.setActiveTask({ id: 4, selectedText: '本輪選取' });
        await api.flush();
        assert.strictEqual(storage[KEY].selectedText, '本輪選取');
        api.setActiveTask(null);
        await api.flush();
        assert.strictEqual(storage[KEY].selectedText, '', '這個 harness 沒有成功回答，沿用 conversationSelectedText');
    }

    // 9. 中斷判斷：詢問寫入者實例，只有它明確回覆仍在執行才算活著
    {
        // 同一分頁重新載入：新實例的 writerId 不同 → 已中斷，補說明並寫回
        const world = createWorld();
        await startRunningTask(world, 7);
        const reloaded = createHarness({ world, tabId: 7 });
        await reloaded.api.hydrate();
        assert.deepStrictEqual(contents(reloaded.api.state().history), ['慢慢來', '執行過程', 'conversationTaskInterrupted']);
        const notice = reloaded.api.state().history[2];
        assert.strictEqual(notice.includeInModelContext, false, '說明不進入模型上下文；終止標記在送出新提問時才補');
        await reloaded.api.flush();
        assert.strictEqual(world.storage[META_KEY].running, false, '寫回後不再標記執行中');
        assert.strictEqual(world.storage[KEY].history.length, 3);
    }
    {
        // 執行任務的分頁已關閉
        const world = createWorld();
        await startRunningTask(world, 3);
        world.instances.delete(3);
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        assert.strictEqual(b.api.state().history[2].content, 'conversationTaskInterrupted');
    }
    {
        // 另一個分頁仍在執行：不補說明；同步回報 busy，不改寫紀錄
        const world = createWorld();
        const a = await startRunningTask(world, 3);
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        assert.strictEqual(b.api.state().history.length, 2);
        const setsBefore = b.calls.set.length;
        const result = await b.api.sync();
        assert.deepStrictEqual({ ...result }, { changed: false, busy: true });
        assert.strictEqual(b.calls.set.length, setsBefore);
        assert.strictEqual(world.storage[META_KEY].writerId, a.api.writerId());

        // A 結束後就不再 busy
        a.api.setActiveTask(null);
        a.api.addTurn({ role: 'assistant', content: 'A 的回答' });
        await a.api.flush();
        const after = await b.api.sync();
        assert.deepStrictEqual({ ...after }, { changed: true, busy: false });
        assert.deepStrictEqual(contents(b.api.state().history), ['慢慢來', '執行過程', 'A 的回答']);
    }
    {
        // 這個分頁先開著，另一個分頁才開始任務：同步時採用最新版本，同時回報 busy
        const world = createWorld();
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        await startRunningTask(world, 3);
        const result = await b.api.sync();
        assert.deepStrictEqual({ ...result }, { changed: true, busy: true });
        assert.deepStrictEqual(contents(b.api.state().history), ['慢慢來', '執行過程']);
    }
    {
        // 查不到狀態（背景頁失聯）：不擋下、也不判定中斷
        const world = createWorld();
        await startRunningTask(world, 3);
        world.failStatus = true;
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        assert.strictEqual(b.api.state().history.length, 2);
        assert.strictEqual(b.api.state().ready, true);
        const result = await b.api.sync();
        assert.deepStrictEqual({ ...result }, { changed: false, busy: false });
    }
    {
        // 採用時另一分頁仍在執行；之後那個分頁關閉而沒有再寫入（revision 不變），下次同步時補上說明
        const world = createWorld();
        await startRunningTask(world, 3);
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        assert.strictEqual((await b.api.sync()).busy, true);
        world.instances.delete(3);
        const result = await b.api.sync();
        assert.deepStrictEqual({ ...result }, { changed: true, busy: false });
        assert.deepStrictEqual(contents(b.api.state().history), ['慢慢來', '執行過程', 'conversationTaskInterrupted']);
        await b.api.flush();
        assert.strictEqual(world.storage[META_KEY].running, false);
        assert.strictEqual((await b.api.sync()).changed, false, '寫回後不再重複補');
        assert.strictEqual(b.api.state().history.length, 3);
    }

    {
        // 寫回一直失敗（例如空間不足）時，同一個 revision 只補一次說明，之後的同步不再回報 changed，不會卡住提問與清除
        const world = createWorld();
        await startRunningTask(world, 3);
        world.instances.delete(3);
        const b = createHarness({ world, tabId: 9 });
        b.sandbox.chrome.storage.local.set = async () => {
            throw new Error('QUOTA_BYTES quota exceeded');
        };
        await b.api.hydrate();
        await b.api.flush();
        assert.strictEqual(b.api.state().history.length, 3);
        assert.strictEqual(world.storage[META_KEY].running, true, '寫回失敗，meta 仍標記執行中');
        assert.deepStrictEqual({ ...(await b.api.sync()) }, { changed: false, busy: false });
        assert.deepStrictEqual({ ...(await b.api.sync()) }, { changed: false, busy: false });
        assert.strictEqual(b.api.state().history.length, 3, '不重複補說明');
    }

    {
        // 任務剛結束、最終快照還在寫入：仍回報執行中，另一個分頁不會把上一份快照當成中斷而寫回
        const world = createWorld();
        const a = await startRunningTask(world, 3);
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        let release;
        world.beforeSet = () => new Promise((resolve) => { release = resolve; });
        a.api.addTurn({ role: 'assistant', content: 'A 的最終回答' });
        a.api.setActiveTask(null);
        const finalWrite = a.api.release();
        await new Promise((resolve) => setImmediate(resolve));
        assert.strictEqual(a.api.ping({ writerId: a.api.writerId() }).running, true, '最終快照寫入前仍回報執行中');
        const during = await b.api.sync();
        assert.deepStrictEqual({ ...during }, { changed: false, busy: true }, '不補中斷說明、不寫回');
        world.beforeSet = null;
        release();
        await finalWrite;
        assert.strictEqual(a.api.ping({ writerId: a.api.writerId() }).running, false);
        assert.strictEqual(a.api.state().unsaved, false, 'A 的最終寫入沒有衝突');
        const after = await b.api.sync();
        assert.deepStrictEqual({ ...after }, { changed: true, busy: false });
        assert.deepStrictEqual(contents(b.api.state().history), ['慢慢來', '執行過程', 'A 的最終回答']);
    }

    {
        // 寫入者在 ping 回覆前寫完最終快照（回覆已結束）：不把手上的執行中舊快照當成中斷，改讀最新紀錄
        for (const path of ['hydrate', 'sync']) {
            const world = createWorld();
            const a = await startRunningTask(world, 3);
            const b = createHarness({ world, tabId: 9 });
            if (path === 'sync') {
                world.instances.set(3, { ping: () => ({ writerId: a.api.writerId(), running: true }) });
                await b.api.hydrate();
                world.instances.set(3, a.api);
            }
            world.beforePingReply = async () => {
                world.beforePingReply = null;
                a.api.addTurn({ role: 'assistant', content: 'A 的最終回答' });
                a.api.setActiveTask(null);
                await a.api.release();
            };
            const result = path === 'hydrate' ? await b.api.hydrate() : await b.api.sync();
            assert.deepStrictEqual(contents(b.api.state().history), ['慢慢來', '執行過程', 'A 的最終回答'], `${path}：採用最終快照、沒有中斷說明`);
            if (path === 'sync') {
                assert.deepStrictEqual({ ...result }, { changed: true, busy: false });
            }
            assert.strictEqual(b.api.state().revision, world.storage[META_KEY].revision);
            await b.api.flush();
            assert.strictEqual(b.api.state().unsaved, false, `${path}：沒有寫入衝突`);
            assert.strictEqual(a.api.state().unsaved, false);
        }
    }

    {
        // 寫入者還原時查不到分頁 ID（背景頁暫時失聯）：其他分頁回報不確定，不判定中斷、不寫回
        const world = createWorld();
        world.failStatus = true;
        const a = createHarness({ world, tabId: 3 });
        await a.api.hydrate();
        assert.strictEqual(a.api.state().tabId, null);
        a.api.addTurn({ role: 'user', content: '慢慢來' });
        a.api.setActiveTask({ id: 1 });
        await a.api.flush();
        assert.strictEqual(world.storage[META_KEY].tabId, null, '背景頁仍失聯，查不到分頁 ID');
        world.failStatus = false;
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        assert.deepStrictEqual(contents(b.api.state().history), ['慢慢來'], '不補中斷說明');
        assert.deepStrictEqual({ ...(await b.api.sync()) }, { changed: false, busy: false });
        assert.strictEqual(b.calls.set.length, 0, '不寫回');

        // 背景頁恢復後，寫入者下一次寫入執行中快照前補查分頁 ID，其他分頁就能確認仍在執行
        a.api.addTurn({ role: 'assistant', content: '執行過程', includeInModelContext: false, suppressCopyButton: true });
        await a.api.flush();
        assert.strictEqual(a.api.state().unsaved, false);
        assert.strictEqual(world.storage[META_KEY].tabId, 3);
        assert.deepStrictEqual({ ...(await b.api.sync()) }, { changed: true, busy: true });
    }

    {
        // 同步重疊（連續送出、清除）：較早那次讀到的舊紀錄延遲返回，不可蓋掉後一次採用的版本
        const world = createWorld();
        const a = createHarness({ world, tabId: 3 });
        await a.api.hydrate();
        a.api.addTurn({ role: 'user', content: '第一題' });
        await a.api.flush();
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        a.api.addTurn({ role: 'assistant', content: '回答' });
        await a.api.flush();
        let releaseRead;
        let readHeld;
        const held = new Promise((resolve) => { readHeld = resolve; });
        world.afterGet = (keys) => {
            if (keys.length !== 2) {
                return null;
            }
            world.afterGet = null;
            readHeld();
            return new Promise((resolve) => { releaseRead = resolve; });
        };
        const first = b.api.sync();
        await held;
        await a.api.clear();
        assert.strictEqual(world.storage[META_KEY], undefined, 'A 已清除');
        let atSecondResult = null;
        const second = b.api.sync().then((result) => {
            atSecondResult = { result: { ...result }, history: contents(b.api.state().history), revision: b.api.state().revision };
            return result;
        });
        for (let i = 0; i < 5; i++) {
            await new Promise((resolve) => setImmediate(resolve));
        }
        releaseRead();
        await Promise.all([first, second]);
        assert.deepStrictEqual(
            { history: contents(b.api.state().history), revision: b.api.state().revision },
            { history: atSecondResult.history, revision: atSecondResult.revision },
            '後到的同步拿到結果之後，記憶體不會再被較早的讀取改掉'
        );
        assert.deepStrictEqual(atSecondResult.result, { ...(await first) }, '重疊的呼叫拿到同一份結果');
        const caughtUp = await b.api.sync();
        assert.deepStrictEqual({ ...caughtUp }, { changed: true, busy: false });
        assert.deepStrictEqual(contents(b.api.state().history), [], '下一次同步跟上清除');
        assert.strictEqual(b.api.state().revision, null);
    }

    // 10. 送出新提問前：模型看到的最後一則是沒有回覆的提問時補上隱藏的終止標記
    {
        const { api } = createHarness();
        api.addTurn({ role: 'user', content: '問題' });
        api.addTurn({ role: 'assistant', content: '執行過程', includeInModelContext: false });
        api.addTurn({ role: 'assistant', content: 'conversationTaskInterrupted', includeInModelContext: false });
        const marker = api.closeDanglingUserTurn();
        assert.strictEqual(marker.content, 'turnCancelledNotice');
        assert.strictEqual(marker.includeInModelContext, true);
        assert.strictEqual(marker.hiddenFromUi, true);
        assert.strictEqual(api.state().history.length, 4);
        assert.strictEqual(api.closeDanglingUserTurn(), null, '已補過或最後一則已有回覆：不再補');
        assert.strictEqual(createHarness().api.closeDanglingUserTurn(), null, '空對話不補');
    }

    // 11. 讀取失敗：之後的保存提示無法保存；下次開啟對話框重試，讀到時以記憶體中的新對話為準
    {
        const { api, sandbox, storage } = createHarness({ world: createWorld(storedRecord), failGet: 1 });
        api.setRestorePromise(Promise.resolve());
        await api.hydrate();
        assert.strictEqual(api.state().hydrateFailed, true);
        assert.strictEqual(api.state().restorePromise, null, '清掉 promise，下次開啟對話框會重試');
        api.addTurn({ role: 'user', content: '讀取失敗期間的提問' });
        api.schedule();
        api.schedule();
        assert.strictEqual(sandbox.notifyCount, 1, '只提示一次');

        await api.hydrate();
        assert.strictEqual(api.state().ready, true);
        assert.strictEqual(api.state().hydrateFailed, false);
        await api.flush();
        assert.deepStrictEqual(contents(storage[KEY].history), ['讀取失敗期間的提問']);
        assert.strictEqual(api.state().unsaved, false);
    }
    {
        // 讀取失敗期間有新對話，重試時另一個分頁的任務仍在執行：保留本地對話，但不覆寫，改為不保存模式
        const world = createWorld();
        const a = await startRunningTask(world, 3);
        const b = createHarness({ world, tabId: 9, failGet: 1 });
        await b.api.hydrate();
        b.api.addTurn({ role: 'user', content: 'B 在讀取失敗期間的提問' });
        await b.api.hydrate();
        await b.api.flush();
        assert.deepStrictEqual(contents(b.api.state().history), ['B 在讀取失敗期間的提問']);
        assert.strictEqual(b.api.state().unsaved, true);
        assert.strictEqual(world.storage[META_KEY].writerId, a.api.writerId(), '仍是另一個分頁的紀錄');
        assert.deepStrictEqual(contents(world.storage[KEY].history), ['慢慢來', '執行過程']);
    }
    {
        // 重試時記憶體是空的：照常還原
        const { api } = createHarness({ world: createWorld(storedRecord), failGet: 1 });
        await api.hydrate();
        await api.hydrate();
        assert.strictEqual(api.state().history.length, 3);
        assert.strictEqual(api.state().hydrateFailed, false);
    }

    // 12. 仍在串流的回答不保存
    {
        const { api, storage } = createHarness();
        await api.hydrate();
        api.addTurn({ role: 'user', content: '問題' });
        api.addTurn({ role: 'assistant', content: '寫到一半', extraClassName: 'askpage-streaming-answer' });
        await api.flush();
        assert.deepStrictEqual(contents(storage[KEY].history), ['問題']);
        assert.strictEqual(api.state().history.length, 2, '畫面上的 turn 不受影響');
        api.state().history[1].extraClassName = '';
        assert.strictEqual(api.persistableHistory().length, 2, '串流結束後就保存');
    }

    // 13. 頁面卸載前寫入尚未執行的排程
    {
        const { api, calls, windowListeners } = createHarness();
        await api.hydrate();
        assert.strictEqual(windowListeners.pagehide.length, 1);
        windowListeners.pagehide[0]();
        await api.flush();
        assert.strictEqual(calls.set.length + calls.remove.length, 2, '沒有排程時不寫入（flush 的空對話移除本體與 meta）');
        api.addTurn({ role: 'user', content: '問題' });
        api.schedule();
        windowListeners.pagehide[0]();
        assert.strictEqual(api.state().hasTimer, false);
        await api.flush();
        assert.strictEqual(calls.set.length, 2);
    }

    // 14. 無痕視窗：不讀取一般視窗的紀錄，也不寫入（storage.local 在一般與無痕之間共用）
    {
        const { api, calls, storage, sandbox, windowListeners } = createHarness({ world: createWorld(storedRecord), incognito: true });
        await api.hydrate();
        assert.strictEqual(calls.get, 0, '不讀取');
        assert.strictEqual(api.state().history.length, 0, '看不到一般視窗的對話');
        assert.strictEqual(api.state().unsaved, true);
        assert.strictEqual(api.state().unsavedReason, 'incognito');
        api.addTurn({ role: 'user', content: '無痕提問' });
        api.schedule();
        assert.strictEqual(api.state().hasTimer, false);
        await api.flush();
        windowListeners.pagehide[0]();
        await api.refresh();
        await api.clear();
        assert.strictEqual(calls.set.length + calls.remove.length + calls.get, 0, '不讀取、不寫入、不移除');
        assert.deepStrictEqual(storage[KEY], storedRecord[KEY], '一般視窗的紀錄不受影響');
        assert.strictEqual(sandbox.notifyCount, 0, '不顯示保存失敗');
        assert.deepStrictEqual([...calls.unsaved], [], '無痕視窗不另外提示');
    }

    // 15. 寫入前比對 revision：不覆蓋沒讀過的版本
    {
        // 過時的分頁寫入：不覆蓋，改為不保存模式並提示一次
        const world = createWorld();
        const a = createHarness({ world, tabId: 1 });
        const b = createHarness({ world, tabId: 2 });
        await a.api.hydrate();
        await b.api.hydrate();
        a.api.addTurn({ role: 'user', content: 'A 的提問' });
        await a.api.flush();
        b.api.addTurn({ role: 'user', content: 'B 沒同步就寫' });
        await b.api.flush();
        assert.deepStrictEqual(contents(world.storage[KEY].history), ['A 的提問']);
        assert.strictEqual(b.api.state().unsaved, true);
        assert.strictEqual(b.api.state().unsavedReason, 'conflict');
        assert.deepStrictEqual([...b.calls.unsaved], ['conflict']);
        b.api.addTurn({ role: 'assistant', content: '之後的回答' });
        b.api.schedule();
        await b.api.flush();
        assert.strictEqual(b.calls.set.length, 0, '不保存模式之後都不寫入');
        assert.deepStrictEqual({ ...(await b.api.sync()) }, { changed: false, busy: false }, '不保存模式不同步，保留這個分頁的對話');
        assert.deepStrictEqual([...b.calls.unsaved], ['conflict'], '只提示一次');
    }
    {
        // A 清除後，過時的 B 寫入：不會把舊對話寫回去
        const world = createWorld();
        const a = createHarness({ world, tabId: 1 });
        const b = createHarness({ world, tabId: 2 });
        await a.api.hydrate();
        await b.api.hydrate();
        a.api.addTurn({ role: 'user', content: '舊對話' });
        await a.api.flush();
        await b.api.sync();
        await a.api.clear();
        b.api.addTurn({ role: 'assistant', content: 'B 的回答' });
        await b.api.flush();
        assert.ok(!(KEY in world.storage) && !(META_KEY in world.storage), '紀錄維持清除狀態');
        assert.strictEqual(b.api.state().unsaved, true);
    }
    {
        // 兩個分頁在讀取 meta 與寫入之間交錯：後寫的保留，先寫的下一次寫入時發現衝突
        const world = createWorld();
        const a = createHarness({ world, tabId: 1 });
        const b = createHarness({ world, tabId: 2 });
        await a.api.hydrate();
        await b.api.hydrate();
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        world.beforeSet = () => gate;
        a.api.addTurn({ role: 'user', content: 'A' });
        b.api.addTurn({ role: 'user', content: 'B' });
        const writes = [a.api.flush(), b.api.flush()];
        await new Promise((resolve) => setImmediate(resolve));
        world.beforeSet = null;
        release();
        await Promise.all(writes);
        assert.deepStrictEqual(contents(world.storage[KEY].history), ['B'], '後寫的保留');
        assert.strictEqual(a.api.state().unsaved, false, '寫入當下無法察覺');
        a.api.addTurn({ role: 'assistant', content: 'A 的回答' });
        await a.api.flush();
        assert.strictEqual(a.api.state().unsaved, true, '下一次寫入時發現衝突');
        assert.deepStrictEqual(contents(world.storage[KEY].history), ['B']);
        b.api.addTurn({ role: 'assistant', content: 'B 的回答' });
        await b.api.flush();
        assert.deepStrictEqual(contents(world.storage[KEY].history), ['B', 'B 的回答']);
    }

    // 16. 使用者選擇不保存模式：這個分頁的對話只留在記憶體，也不再擋其他分頁
    {
        const world = createWorld();
        const a = await startRunningTask(world, 3);
        const b = createHarness({ world, tabId: 9 });
        await b.api.hydrate();
        assert.strictEqual((await b.api.sync()).busy, true);
        b.api.enterUnsaved('user');
        assert.deepStrictEqual([...b.calls.unsaved], ['user']);
        const recordBefore = clone(world.storage);
        b.api.addTurn({ role: 'user', content: '不保存的提問' });
        b.api.setActiveTask({ id: 5 });
        b.api.schedule();
        await b.api.flush();
        assert.deepStrictEqual(world.storage, recordBefore, 'A 的紀錄不受影響');
        assert.strictEqual(b.api.ping({ writerId: b.api.writerId() }).running, false, '不保存模式的任務不算擁有紀錄');
        assert.deepStrictEqual({ ...(await b.api.sync()) }, { changed: false, busy: false });
        b.api.setActiveTask(null);
        await b.api.clear();
        assert.deepStrictEqual(world.storage, recordBefore, '清除也只清記憶體');
        assert.ok(a);
    }

    console.log('conversation-persistence-integration tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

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
    assert.match(finishSource, /flushConversationPersist\(\);/, '任務結束時立即保存');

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
    assert.match(writeSource, /interrupted: Boolean\(activeAskTask\),/);
    assert.match(writeSource, /taskTabId: conversationTabId,/, '記下執行任務的分頁，用來判斷是否真的中斷');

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

function createHarness({ stored = {}, failGet = false, hostname = 'example.com', tabId = 7, liveTabs = [7], failTabStatus = false, incognito = false } = {}) {
    const storage = { ...stored };
    const calls = { set: [], remove: [], sanitize: [], tabStatus: [] };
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
                    calls.tabStatus.push(message);
                    if (failTabStatus) {
                        throw new Error('Extension context invalidated');
                    }
                    const taskTabId = message.taskTabId;
                    return { tabId, taskTabExists: taskTabId !== null && liveTabs.includes(taskTabId) };
                }
            },
            storage: {
                local: {
                    async get(keys) {
                        calls.get = (calls.get || 0) + 1;
                        if (getFailures > 0) {
                            getFailures--;
                            throw new Error('storage unavailable');
                        }
                        return Object.fromEntries(keys.filter((key) => key in storage).map((key) => [key, JSON.parse(JSON.stringify(storage[key]))]));
                    },
                    async set(items) {
                        calls.set.push(JSON.parse(JSON.stringify(items)));
                        Object.assign(storage, JSON.parse(JSON.stringify(items)));
                    },
                    async remove(key) {
                        calls.remove.push(key);
                        delete storage[key];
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
        let activeDialogState = { notifyConversationPersistError: () => { notifyCount++; } };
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
                tabId: conversationTabId
            })
        };
    `, sandbox);
    const runTimers = () => {
        const callbacks = [...timers.values()];
        timers.clear();
        callbacks.forEach((callback) => callback());
    };
    return { sandbox, api: sandbox.api, storage, calls, runTimers, windowListeners };
}

const KEY = 'ASKPAGE_CONVERSATION:example.com';
const storedSnapshot = persistenceLibrary.buildStorageSnapshot({
    history: [
        { role: 'user', content: '問題' },
        {
            role: 'assistant',
            content: '執行過程',
            renderedHtml: '<details class="askpage-trace-group" data-state="running"><span data-askpage-command="/agent">x</span></details>',
            includeInModelContext: false,
            suppressCopyButton: true
        },
        { role: 'assistant', content: '回答', anthropicBlocks: [{ type: 'text', text: '回答' }] }
    ],
    compaction: { summaryText: '摘要', compactedTurnCount: 1 },
    selectedText: '選取',
    host: 'example.com',
    revision: 'other-tab:7',
    now: 1
});

(async () => {
    // 1. 載入時還原：消毒、收尾中斷狀態、記下 revision
    {
        const { api, calls } = createHarness({ stored: { [KEY]: storedSnapshot } });
        assert.strictEqual(api.state().ready, false);
        await api.hydrate();
        const state = api.state();
        assert.strictEqual(state.ready, true);
        assert.strictEqual(state.history.length, 3);
        assert.strictEqual(state.history[1].renderedHtml, '<details class="askpage-trace-group" data-state="done"><span>x</span></details>');
        assert.deepStrictEqual(state.history[2].anthropicBlocks, [{ type: 'text', text: '回答' }]);
        assert.strictEqual(state.compaction.summaryText, '摘要');
        assert.strictEqual(state.selectedText, '選取');
        assert.strictEqual(state.revision, 'other-tab:7');
        assert.deepStrictEqual([...calls.sanitize[0].config.FORBID_ATTR], [...persistenceLibrary.FORBIDDEN_HTML_ATTRIBUTES]);
        assert.strictEqual(calls.set.length, 0, '還原本身不寫入');
    }

    // 2. 不同網域讀不到別人的紀錄
    {
        const { api } = createHarness({ stored: { [KEY]: storedSnapshot }, hostname: 'other.example.com' });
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

    // 4. 節流寫入：多次排程合併成一次，快照反映寫入當下的狀態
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
        assert.deepStrictEqual(storage[KEY].history.map((turn) => turn.content), ['第一題', '回答']);
        assert.strictEqual(storage[KEY].host, 'example.com');
        assert.match(storage[KEY].revision, /:2$/);
        assert.strictEqual(api.state().revision, storage[KEY].revision);

        // 5. 清除對話：移除 key，並取消尚未執行的排程
        api.addTurn({ role: 'user', content: '再問' });
        api.schedule();
        await api.clear();
        assert.deepStrictEqual(calls.remove, [KEY]);
        assert.ok(!(KEY in storage));
        assert.strictEqual(api.state().hasTimer, false);
        assert.strictEqual(api.state().revision, null);
    }

    // 6. 寫入失敗只提示一次，成功後重新允許提示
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

    // 7. 多分頁：開啟對話框時採用其他分頁寫入的版本
    {
        const { api, storage, sandbox } = createHarness({ stored: { [KEY]: storedSnapshot } });
        await api.hydrate();

        // revision 沒變：不重設
        await api.refresh();
        assert.strictEqual(sandbox.resetCount, 0);

        // 另一個分頁寫入新版本
        storage[KEY] = { ...storedSnapshot, revision: 'other-tab:8', history: [{ role: 'user', content: '另一個分頁' }] };
        await api.refresh();
        assert.strictEqual(sandbox.resetCount, 1);
        assert.deepStrictEqual([...api.state().history].map((turn) => turn.content), ['另一個分頁']);
        assert.strictEqual(api.state().revision, 'other-tab:8');

        // 另一個分頁清除了對話
        delete storage[KEY];
        await api.refresh();
        assert.strictEqual(sandbox.resetCount, 2);
        assert.strictEqual(api.state().history.length, 0);
        assert.strictEqual(api.state().revision, null);

        // 這個分頁有任務在跑或有尚未寫入的變動時，以記憶體為準
        storage[KEY] = { ...storedSnapshot, revision: 'other-tab:9' };
        api.setActiveTask({ id: 1 });
        await api.refresh();
        assert.strictEqual(api.state().history.length, 0);
        api.setActiveTask(null);
        api.addTurn({ role: 'user', content: '本分頁' });
        api.schedule();
        await api.refresh();
        assert.deepStrictEqual([...api.state().history].map((turn) => turn.content), ['本分頁']);
    }

    // 7b. 同步讀取 storage 期間本地有新的寫入（例如任務結束或匯入後 flush）：不採用讀到的舊快照
    {
        const { api, storage, sandbox } = createHarness({ stored: { [KEY]: storedSnapshot } });
        await api.hydrate();
        storage[KEY] = { ...storedSnapshot, revision: 'other-tab:20', history: [{ role: 'user', content: '另一個分頁的舊版本' }] };
        const originalGet = sandbox.chrome.storage.local.get;
        sandbox.chrome.storage.local.get = async (keys) => {
            const result = await originalGet(keys);
            // 讀取還沒回來時，本分頁匯入了新對話並立即寫入
            sandbox.chrome.storage.local.get = originalGet;
            api.clear();
            api.addTurn({ role: 'user', content: '剛匯入' });
            api.flush();
            return result;
        };
        await api.refresh();
        assert.deepStrictEqual([...api.state().history].map((turn) => turn.content), ['剛匯入']);
        await api.flush();
        assert.deepStrictEqual(storage[KEY].history.map((turn) => turn.content), ['剛匯入']);
    }
    {
        // 開始同步時還有寫入在進行：等它完成後才讀取，讀到的是自己剛寫入的版本，不重設
        const { api, sandbox } = createHarness();
        await api.hydrate();
        api.addTurn({ role: 'user', content: '本分頁' });
        api.flush();
        await api.refresh();
        assert.strictEqual(sandbox.resetCount, 0);
        assert.deepStrictEqual([...api.state().history].map((turn) => turn.content), ['本分頁']);
    }

    // 8. 任務執行中保存：用已中斷版本的 HTML、標記 interrupted；任務結束後的保存不帶標記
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
        assert.strictEqual(storage[KEY].taskTabId, 7, '記下執行任務的分頁');
        assert.strictEqual(storage[KEY].history[1].renderedHtml, '<details class="askpage-trace-group" data-state="done">stopped</details>');
        assert.strictEqual(api.state().history[1].renderedHtml, '<details class="askpage-trace-group" data-state="running"></details>', '畫面上的 turn 不受影響');
        api.setActiveTask(null);
        await api.flush();
        assert.strictEqual(storage[KEY].interrupted, false);
        assert.strictEqual(storage[KEY].taskTabId, null);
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

    // 9. 還原中斷的任務：只有同一分頁重新載入或執行任務的分頁已關閉才算中斷
    const interruptedSnapshot = (taskTabId) => persistenceLibrary.buildStorageSnapshot({
        history: [
            { role: 'user', content: '問題' },
            { role: 'assistant', content: '執行過程', includeInModelContext: false, suppressCopyButton: true }
        ],
        host: 'example.com',
        revision: 'old:1',
        interrupted: true,
        taskTabId,
        now: 1
    });
    {
        // 同一分頁重新載入：補一則只給使用者看的中斷說明，並立即寫回
        const { api, storage, calls } = createHarness({ stored: { [KEY]: interruptedSnapshot(7) } });
        await api.hydrate();
        await api.flush();
        assert.deepStrictEqual(JSON.parse(JSON.stringify(calls.tabStatus)), [{ action: 'get-conversation-tab-status', taskTabId: 7 }]);
        const notice = api.state().history[2];
        assert.strictEqual(notice.role, 'assistant');
        assert.strictEqual(notice.content, 'conversationTaskInterrupted');
        assert.strictEqual(notice.includeInModelContext, false, '說明不進入模型上下文；終止標記在送出新提問時才補');
        assert.strictEqual(api.state().tabId, 7);
        assert.strictEqual(storage[KEY].interrupted, false, '寫回後不再標記中斷');
        assert.strictEqual(storage[KEY].history.length, 3);
    }
    {
        // 執行任務的分頁已關閉
        const { api } = createHarness({ stored: { [KEY]: interruptedSnapshot(3) }, tabId: 9, liveTabs: [9] });
        await api.hydrate();
        assert.strictEqual(api.state().history.length, 3);
        assert.strictEqual(api.state().history[2].content, 'conversationTaskInterrupted');
    }
    {
        // 另一個分頁仍在執行：不補說明、不寫回
        const { api, calls } = createHarness({ stored: { [KEY]: interruptedSnapshot(3) }, tabId: 9, liveTabs: [3, 9] });
        await api.hydrate();
        await api.flush();
        assert.strictEqual(api.state().history.length, 2);
        assert.strictEqual(api.state().tabId, 9);
        assert.strictEqual(calls.set.at(-1)[KEY].interrupted, false, '這個分頁沒有任務，寫入時不標記中斷');
    }
    {
        // 查不到分頁狀態：保守視為仍在執行
        const { api } = createHarness({ stored: { [KEY]: interruptedSnapshot(7) }, failTabStatus: true });
        await api.hydrate();
        assert.strictEqual(api.state().history.length, 2);
        assert.strictEqual(api.state().ready, true);
        assert.strictEqual(api.state().tabId, null);
    }
    {
        // 開啟對話框時採用其他分頁寫入、且該分頁已關閉的中斷紀錄
        const { api, storage } = createHarness({ tabId: 9, liveTabs: [9] });
        await api.hydrate();
        storage[KEY] = { ...interruptedSnapshot(3), revision: 'closed-tab:2' };
        await api.refresh();
        assert.deepStrictEqual([...api.state().history].map((turn) => turn.content), ['問題', '執行過程', 'conversationTaskInterrupted']);
    }

    {
        // 採用時另一分頁仍在執行；之後那個分頁關閉而沒有再寫入（revision 不變），再開啟對話框時補上說明
        const liveTabs = [3, 9];
        const { api, storage } = createHarness({ stored: { [KEY]: interruptedSnapshot(3) }, tabId: 9, liveTabs });
        await api.hydrate();
        assert.strictEqual(api.state().history.length, 2);
        await api.refresh();
        assert.strictEqual(api.state().history.length, 2, '任務分頁還在：不補');
        liveTabs.splice(0, 1);
        await api.refresh();
        assert.deepStrictEqual([...api.state().history].map((turn) => turn.content), ['問題', '執行過程', 'conversationTaskInterrupted']);
        await api.flush();
        assert.strictEqual(storage[KEY].interrupted, false);
        await api.refresh();
        assert.strictEqual(api.state().history.length, 3, '寫回後不再重複補');
    }

    // 9b. 無痕視窗：不讀取一般視窗的紀錄，也不寫入（storage.local 在一般與無痕之間共用）
    {
        const { api, calls, storage, sandbox, windowListeners } = createHarness({ stored: { [KEY]: storedSnapshot }, incognito: true });
        await api.hydrate();
        assert.strictEqual(calls.get || 0, 0, '不讀取');
        assert.strictEqual(api.state().history.length, 0, '看不到一般視窗的對話');
        api.addTurn({ role: 'user', content: '無痕提問' });
        api.schedule();
        assert.strictEqual(api.state().hasTimer, false);
        await api.flush();
        windowListeners.pagehide[0]();
        await api.refresh();
        await api.clear();
        assert.strictEqual(calls.set.length + calls.remove.length + (calls.get || 0), 0, '不寫入、不移除');
        assert.deepStrictEqual(storage[KEY], storedSnapshot, '一般視窗的紀錄不受影響');
        assert.strictEqual(sandbox.notifyCount, 0, '不顯示保存失敗');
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
        // 已補過或最後一則已有回覆：不再補
        assert.strictEqual(api.closeDanglingUserTurn(), null);
        assert.strictEqual(api.state().history.length, 4);
    }
    {
        const { api } = createHarness();
        assert.strictEqual(api.closeDanglingUserTurn(), null, '空對話不補');
    }

    // 11. 讀取失敗：之後的保存提示無法保存；下次開啟對話框重試，讀到時以記憶體中的新對話為準
    {
        const { api, sandbox, storage } = createHarness({ stored: { [KEY]: storedSnapshot }, failGet: 1 });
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
        assert.deepStrictEqual(storage[KEY].history.map((turn) => turn.content), ['讀取失敗期間的提問']);
    }
    {
        // 重試時記憶體是空的：照常還原
        const { api } = createHarness({ stored: { [KEY]: storedSnapshot }, failGet: 1 });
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
        assert.deepStrictEqual(storage[KEY].history.map((turn) => turn.content), ['問題']);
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
        assert.strictEqual(calls.set.length + calls.remove.length, 1, '沒有排程時不寫入');
        api.addTurn({ role: 'user', content: '問題' });
        api.schedule();
        windowListeners.pagehide[0]();
        assert.strictEqual(api.state().hasTimer, false);
        await api.flush();
        assert.strictEqual(calls.set.length, 2);
    }

    console.log('conversation-persistence-integration tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

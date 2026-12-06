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

    // 就地改寫 turn 的地方（軌跡群組、工具列、串流回答）也要排程保存
    assert.match(section(contentSource, '        const syncGroup = (group', '        const sealGroup = (group)'), /scheduleConversationPersist\(\);/);
    assert.match(section(contentSource, '    function updateToolTraceMessage(entry', '    function formatTraceGroupSummaryMeta('), /scheduleConversationPersist\(\);/);
    assert.match(section(contentSource, '        const syncStreamedTurn = (', '        const pinMessageTop = ('), /scheduleConversationPersist\(\);\s*return streamedTurn;/);

    // 內容腳本載入時就開始還原
    assert.match(contentSource, /^conversationRestorePromise = hydratePersistedConversation\(\);$/m);

    // createDialog 先等還原，再設定清除按鈕狀態與重繪紀錄
    const createSource = section(contentSource, 'async function createDialog() {', '    function createInlineSlashCommandMarkup(command) {');
    const awaitIndex = createSource.indexOf('await conversationRestorePromise;');
    const refreshIndex = createSource.indexOf('await refreshConversationFromStorage();');
    assert.ok(awaitIndex > 0 && refreshIndex > awaitIndex, 'createDialog 要等還原並同步其他分頁');
    assert.ok(refreshIndex < createSource.indexOf("clearConversationBtn.id = 'askpage-clear-conversation-btn';"), '清除按鈕建立前就已還原');
    {
        const createStart = contentSource.indexOf('async function createDialog() {');
        const renderIndex = contentSource.indexOf('    if (conversationHistory.length > 0) {\n        renderConversationHistoryMessages();', createStart);
        assert.ok(renderIndex > createStart + refreshIndex, '重繪紀錄前就已還原');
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
const persistenceFunctions = section(contentSource, 'function getConversationPersistence() {', 'conversationRestorePromise = hydratePersistedConversation();');

function createHarness({ stored = {}, failGet = false, hostname = 'example.com' } = {}) {
    const storage = { ...stored };
    const calls = { set: [], remove: [], sanitize: [] };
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
        window: { location: { hostname, protocol: 'https:' } },
        globalThis: null,
        AskPageConversationPersistence: persistenceLibrary,
        DOMPurify: {
            sanitize(html, config) {
                calls.sanitize.push({ html, config });
                return html.replace(/\sdata-askpage-command="[^"]*"/g, '');
            }
        },
        chrome: {
            storage: {
                local: {
                    async get(keys) {
                        if (failGet) {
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
            setActiveTask(task) { activeAskTask = task; },
            state: () => ({
                history: conversationHistory,
                compaction: conversationCompactionState,
                selectedText: conversationSelectedText,
                ready: conversationPersistenceReady,
                revision: conversationStoredRevision,
                hasTimer: Boolean(conversationPersistTimer)
            })
        };
    `, sandbox);
    const runTimers = () => {
        const callbacks = [...timers.values()];
        timers.clear();
        callbacks.forEach((callback) => callback());
    };
    return { sandbox, api: sandbox.api, storage, calls, runTimers };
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

    console.log('conversation-persistence-integration tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

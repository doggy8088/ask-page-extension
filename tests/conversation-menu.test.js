'use strict';

// 清除按鈕的右鍵選單：匯出／匯入對話（#44）。

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const contentSource = fs.readFileSync(path.join(root, 'src', 'content.js'), 'utf8');
const styleSource = fs.readFileSync(path.join(root, 'src', 'style.css'), 'utf8');
const zhTW = JSON.parse(fs.readFileSync(path.join(root, 'src', '_locales', 'zh_TW', 'messages.json'), 'utf8'));
const persistenceLibrary = require('../src/lib/conversation-persistence.js');

function section(source, start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert(first >= 0 && last > first, `Missing source section: ${start}`);
    return source.slice(first, last);
}

// ---------- 結構 ----------
{
    // 停用的按鈕收不到右鍵事件：清除按鈕改用 aria-disabled，點擊處理維持原本的守門。
    assert.ok(!/clearConversationBtn\.disabled\s*=/.test(contentSource), '清除按鈕不可再用 disabled');
    assert.ok(!/clearButton\.disabled\s*=/.test(contentSource), 'refreshClearConversationButton 不可再用 disabled');
    assert.match(
        section(contentSource, 'function refreshClearConversationButton() {', '// ---------- /learn'),
        /clearButton\.setAttribute\('aria-disabled', String\(Boolean\(activeAskTask\) \|\| conversationHistory\.length === 0\)\);/
    );
    assert.ok(contentSource.includes("clearConversationBtn.setAttribute('aria-disabled', String(Boolean(activeAskTask) || conversationHistory.length === 0));"));
    assert.ok(contentSource.includes("clearConversationBtn.setAttribute('aria-haspopup', 'menu');"));
    assert.match(
        contentSource,
        /clearConversationBtn\.addEventListener\('click', async \(\) => \{\s*if \(activeAskTask \|\| !conversationHistory\.length\) \{\s*return;\s*\}/,
        '停用狀態下點擊清除按鈕不做任何事'
    );
    assert.match(styleSource, /\.askpage-toolbar-btn\[aria-disabled="true"\],\s*\.askpage-toolbar-btn\[aria-disabled="true"\]:hover \{/);

    // 右鍵開啟選單，取代瀏覽器的右鍵選單
    assert.match(
        contentSource,
        /clearConversationBtn\.addEventListener\('contextmenu', \(event\) => \{\s*event\.preventDefault\(\);\s*event\.stopPropagation\(\);/
    );

    // 選單項目與多語系
    assert.match(contentSource, /\{ action: 'export', icon: '📤', labelKey: 'exportConversation' \}/);
    assert.match(contentSource, /\{ action: 'import', icon: '📥', labelKey: 'importConversation' \}/);
    for (const key of [
        'conversationMenuLabel',
        'exportConversation',
        'importConversation',
        'conversationExported',
        'conversationExportFailed',
        'conversationImported',
        'conversationImportInvalid',
        'conversationImportUnsupportedVersion',
        'conversationImportBusy',
        'conversationSaveFailed'
    ]) {
        assert.ok(zhTW[key], `zh_TW 缺少 ${key}`);
    }
    // 切換語系時選單文字跟著更新
    assert.match(section(contentSource, 'applyComposerLabels();\n            applyConversationMenuLabels();', 'refreshActiveAskTaskButton();'), /applyConversationMenuLabels/);

    // 點擊外側與 Esc 關閉選單
    assert.match(contentSource, /if \(isConversationMenuOpen\(\) && !clickPath\.includes\(conversationMenu\)\) \{\s*closeConversationMenu\(\{ restoreFocus: false \}\);/);

    // 開啟選單時依狀態停用項目：沒有對話不能匯出、任務執行中不能匯入
    assert.match(
        section(contentSource, '    function openConversationMenu() {', '    function closeConversationMenu('),
        /menuItem\.disabled = menuItem\.dataset\.action === 'export'\s*\? conversationHistory\.length === 0\s*: Boolean\(activeAskTask\);/
    );

    // 匯入與重開對話框共用同一個重繪函式
    assert.match(contentSource, /if \(conversationHistory\.length > 0\) \{\s*renderConversationHistoryMessages\(\);\s*\} else \{\s*await appendUsagePromptMessage\(\);/);
}

// ---------- 行為：匯出 ----------
const exportSource = section(contentSource, '    function exportConversation() {', '    // 匯入的檔案不可信任');
{
    const downloads = [];
    const notices = [];
    const blobs = [];
    const sandbox = {
        console: { error() {} },
        JSON,
        Date,
        Math,
        window: { location: { hostname: 'example.com', protocol: 'https:' } },
        conversationHistory: [{ role: 'user', content: '問題', _runtime: 1 }, { role: 'assistant', content: '回答' }],
        conversationCompactionState: null,
        conversationSelectedText: '',
        activeAskTask: null,
        conversationPersistenceHost: 'example.com',
        getConversationPersistence: () => persistenceLibrary,
        getPersistableConversationHistory: () => sandbox.conversationHistory,
        Blob: class {
            constructor(parts, options) {
                this.text = parts.join('');
                this.type = options.type;
                blobs.push(this);
            }
        },
        URL: {
            createObjectURL: () => 'blob:mock',
            revokeObjectURL() {}
        },
        setTimeout: (callback) => callback(),
        document: {
            createElement: () => ({
                click() {
                    downloads.push({ href: this.href, download: this.download });
                }
            })
        },
        setLocalizedInputImageNotice: (key, substitutions, level) => notices.push({ key, level })
    };
    vm.createContext(sandbox);
    vm.runInContext(`${exportSource}\nthis.exportConversation = exportConversation;`, sandbox);
    sandbox.exportConversation();

    assert.strictEqual(downloads.length, 1);
    assert.match(downloads[0].download, /^askpage-conversation-example\.com-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/);
    assert.strictEqual(blobs[0].type, 'application/json');
    const payload = JSON.parse(blobs[0].text);
    assert.strictEqual(payload.format, 'askpage-conversation');
    assert.strictEqual(payload.host, 'example.com');
    assert.deepStrictEqual(payload.history.map((turn) => turn.content), ['問題', '回答']);
    assert.ok(!('_runtime' in payload.history[0]), '只匯出白名單欄位');
    assert.deepStrictEqual(notices, [{ key: 'conversationExported', level: undefined }]);

    // 任務執行中匯出：與保存相同，使用這一輪的選取文字
    sandbox.activeAskTask = { id: 1, selectedText: '本輪選取' };
    sandbox.conversationSelectedText = '上一輪選取';
    sandbox.exportConversation();
    assert.strictEqual(JSON.parse(blobs[1].text).selectedText, '本輪選取');
    sandbox.activeAskTask = null;
    sandbox.exportConversation();
    assert.strictEqual(JSON.parse(blobs[2].text).selectedText, '上一輪選取');
    downloads.length = 1;

    // 沒有對話時不匯出
    sandbox.conversationHistory = [];
    sandbox.exportConversation();
    assert.strictEqual(downloads.length, 1);
}

// ---------- 行為：匯入 ----------
const importSource = section(contentSource, '    async function importConversationFromFile(file) {', '    async function handleConversationMenuAction(action) {');

function createImportHarness() {
    const calls = [];
    const sandbox = {
        console: { error() {} },
        activeAskTask: null,
        conversationHistory: [{ role: 'user', content: '舊對話' }],
        capturedSelectedText: '舊選取',
        messagesEl: { innerHTML: '<div>舊訊息</div>' },
        input: { focus: () => calls.push('focus') },
        getConversationPersistence: () => persistenceLibrary,
        sanitizeRestoredConversationHtml: (html) => html.replace(/<script[\s\S]*?<\/script>/g, ''),
        resetConversationState() {
            calls.push('reset');
            sandbox.conversationHistory = [];
        },
        applyRestoredConversation(restored) {
            calls.push('apply');
            sandbox.conversationHistory = restored.history;
        },
        prepareResult: { ok: true, changed: false },
        prepareConversationMutation: async (retry) => {
            calls.push('prepare');
            sandbox.lastRetry = retry;
            return sandbox.prepareResult;
        },
        renderCurrentConversation: async () => calls.push(sandbox.conversationHistory.length ? 'render' : 'usage'),
        flushConversationPersist: () => calls.push('flush'),
        setLocalizedInputImageNotice: (key, substitutions, level) => calls.push(`notice:${key}:${level || 'info'}`)
    };
    vm.createContext(sandbox);
    vm.runInContext(`${importSource}\nthis.importConversationFromFile = importConversationFromFile;`, sandbox);
    return { sandbox, calls };
}

const fileOf = (value) => ({ text: async () => (typeof value === 'string' ? value : JSON.stringify(value)) });

(async () => {
    // 合法的匯出檔：重置、套用、重繪、保存、提示並聚焦輸入框
    {
        const { sandbox, calls } = createImportHarness();
        await sandbox.importConversationFromFile(fileOf({
            format: 'askpage-conversation',
            version: 1,
            host: 'other.example.com',
            history: [
                { role: 'user', content: '匯入的問題' },
                { role: 'assistant', content: '工具', renderedHtml: '<b>ok</b><script>alert(1)</script>' }
            ]
        }));
        assert.deepStrictEqual(calls, ['prepare', 'reset', 'apply', 'render', 'flush', 'notice:conversationImported:info', 'focus']);
        assert.deepStrictEqual([...sandbox.conversationHistory].map((turn) => turn.content), ['匯入的問題', '工具']);
        assert.strictEqual(sandbox.conversationHistory[1].renderedHtml, '<b>ok</b>', '匯入的 HTML 經過消毒');
        assert.strictEqual(sandbox.capturedSelectedText, '', '匯入後不沿用這次開啟時的選取文字');
    }

    // 空的匯出檔：清空並顯示使用說明
    {
        const { sandbox, calls } = createImportHarness();
        await sandbox.importConversationFromFile(fileOf({ format: 'askpage-conversation', version: 1, history: [] }));
        assert.deepStrictEqual(calls, ['prepare', 'reset', 'apply', 'usage', 'flush', 'notice:conversationImported:info', 'focus']);
    }

    // 格式錯誤、較新版本：只提示，不動目前的對話
    for (const [content, key] of [
        ['{not json', 'conversationImportInvalid'],
        [{ format: 'other', version: 1, history: [] }, 'conversationImportInvalid'],
        [{ format: 'askpage-conversation', version: 1, history: [{ role: 'system', content: 'x' }] }, 'conversationImportInvalid'],
        [{ format: 'askpage-conversation', version: 99, history: [] }, 'conversationImportUnsupportedVersion']
    ]) {
        const { sandbox, calls } = createImportHarness();
        await sandbox.importConversationFromFile(fileOf(content));
        assert.deepStrictEqual(calls, [`notice:${key}:error`]);
        assert.deepStrictEqual([...sandbox.conversationHistory].map((turn) => turn.content), ['舊對話']);
    }

    // 同網域另一個分頁正在執行任務：不匯入；選擇不保存模式時以 retry 重新匯入同一個檔案
    {
        const { sandbox, calls } = createImportHarness();
        sandbox.prepareResult = { ok: false, changed: false };
        const file = fileOf({ format: 'askpage-conversation', version: 1, history: [{ role: 'user', content: '匯入的問題' }] });
        await sandbox.importConversationFromFile(file);
        assert.deepStrictEqual(calls, ['prepare']);
        assert.deepStrictEqual([...sandbox.conversationHistory].map((turn) => turn.content), ['舊對話']);
        sandbox.prepareResult = { ok: true, changed: false };
        await sandbox.lastRetry();
        assert.deepStrictEqual([...sandbox.conversationHistory].map((turn) => turn.content), ['匯入的問題']);
    }

    // 讀檔失敗
    {
        const { sandbox, calls } = createImportHarness();
        await sandbox.importConversationFromFile({ text: async () => { throw new Error('read error'); } });
        assert.deepStrictEqual(calls, ['notice:conversationImportInvalid:error']);
    }

    // 任務執行中不可匯入（包含讀檔期間才開始的任務）
    {
        const { sandbox, calls } = createImportHarness();
        sandbox.activeAskTask = { id: 1 };
        await sandbox.importConversationFromFile(fileOf({ format: 'askpage-conversation', version: 1, history: [] }));
        assert.deepStrictEqual(calls, ['notice:conversationImportBusy:warning']);
    }
    {
        const { sandbox, calls } = createImportHarness();
        await sandbox.importConversationFromFile({
            text: async () => {
                sandbox.activeAskTask = { id: 2 };
                return JSON.stringify({ format: 'askpage-conversation', version: 1, history: [] });
            }
        });
        assert.deepStrictEqual(calls, ['notice:conversationImportBusy:warning']);
        assert.deepStrictEqual([...sandbox.conversationHistory].map((turn) => turn.content), ['舊對話']);
    }

    console.log('conversation-menu tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

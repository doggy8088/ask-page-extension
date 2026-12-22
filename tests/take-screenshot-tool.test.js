'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const plan = require('../src/lib/screenshot-plan.js');
const { TOOL_RISK, classifyToolCallRisk, buildToolPolicy } = require('../src/lib/tool-policy.js');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'content.js'), 'utf8');
const section = (start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from, `找不到區段：${start}`);
    return source.slice(from, to);
};

// ---------- 風險分類 ----------
for (const mode of plan.MODES) {
    const expected = ['viewport', 'region'].includes(mode) ? TOOL_RISK.READ_ONLY : TOOL_RISK.REVERSIBLE_MUTATION;
    assert.strictEqual(classifyToolCallRisk('take_screenshot', { mode }), expected, mode);
    assert.strictEqual(buildToolPolicy('take_screenshot', { mode }).requiresExplicitApproval, false, '截圖不需要逐次批准');
}
assert.strictEqual(classifyToolCallRisk('take_screenshot', null), TOOL_RISK.REVERSIBLE_MUTATION);

class ScreenshotInputError extends Error {}
const calls = [];
let captureError = null;
const signal = new AbortController().signal;
const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    AskPageScreenshotPlan: plan,
    AskPageScreenshotCapture: {
        ScreenshotInputError,
        async takeScreenshot(options, deps) {
            calls.push(options);
            await deps.wait(Promise.resolve());
            await deps.requestCapture();
            if (captureError) {
                throw captureError;
            }
            return { message: 'ok', data: { mode: options.mode }, warnings: ['w'], images: ['IMAGE'], thumbnails: ['THUMB'], original: 'ORIGINAL' };
        }
    },
    agentReadPageDefaultMaxChars: 12000,
    AGENT_READ_PAGE_MAX_CHARS_LIMIT: 60000,
    AGENT_GET_PAGE_TEXT_DEFAULT_MAX_CHARS: 1,
    AGENT_GET_PAGE_TEXT_MAX_CHARS_LIMIT: 1,
    // 兩者都只接受 AbortSignal；傳入 task 物件會在執行時擲出 TypeError。
    requestViewportCapture: async (value) => assert.strictEqual(value, signal),
    awaitWithAskTaskCancellation: async (promise, value) => {
        assert.strictEqual(value, signal);
        return await promise;
    },
    hideAskPageUiForCapture: () => () => {},
    isAgentExtensionNode: () => false,
    registerAgentSnapshotRef: () => 'e1',
    describeSnapshotTarget: () => '',
    getSelectionSnapshot: () => ({ range: null }),
    truncateToolText: (text) => text
};
vm.createContext(sandbox);
vm.runInContext([
    section('    function createToolResult(', '    function getToolDefinitions()'),
    section('    function resolveScreenshotTarget(', '    async function executeToolCallUngoverned('),
    'Object.assign(globalThis, { executeTakeScreenshotTool });'
].join('\n'), sandbox);
const plain = (value) => JSON.parse(JSON.stringify(value));

// ---------- 工具定義與參數驗證的列舉一致 ----------
{
    const definition = section('                name: \'take_screenshot\',', '                name: \'run_js\',');
    const modes = /mode: \{\s*type: 'string',\s*enum: \[([^\]]+)\]/.exec(definition)[1].match(/\w+/g);
    assert.deepStrictEqual([...modes].sort(), [...plan.MODES].sort());
    assert.match(definition, /required: \['mode'\]/);
}

// ---------- 按兩下縮圖開啟原圖 ----------
{
    const stored = new Map();
    const opened = [];
    const traceSandbox = {
        toolTraceScreenshots: stored,
        TOOL_TRACE_SCREENSHOTS_MAX_BYTES: 100,
        AskPageScreenshotCapture: { composeOriginal: (original) => original },
        getLocalizedText: (key) => key,
        openImagePreviewWindow: (dataUrl, options) => opened.push([dataUrl, options])
    };
    vm.createContext(traceSandbox);
    vm.runInContext(`${section('    function rememberToolTraceScreenshots(', '    function buildToolTraceMessage(')}
        Object.assign(globalThis, { rememberToolTraceScreenshots, handleToolTraceImageOpen });`, traceSandbox);
    const { rememberToolTraceScreenshots, handleToolTraceImageOpen } = traceSandbox;
    const shot = (size, images = ['A']) => ({ images, original: { strips: [{ blob: { size } }] } });

    const doubleClick = (traceId, tagName = 'IMG', event = { type: 'dblclick' }) => {
        const image = {
            tagName,
            closest: (selector) => (selector === '.askpage-tool-trace-image' ? image : { getAttribute: () => traceId }),
            getAttribute: () => 'THUMB',
            toDataURL: () => 'CANVAS_THUMB'
        };
        handleToolTraceImageOpen({ ...event, target: image, preventDefault() {}, stopPropagation() {} });
        return opened.pop();
    };

    const first = shot(40, ['A1', 'A2']);
    rememberToolTraceScreenshots('t1', first);
    rememberToolTraceScreenshots('t2', { result: {} });
    assert.deepStrictEqual([...stored.keys()], ['t1'], '沒有圖片的工具結果不保存');
    const [, { views }] = doubleClick('t1');
    assert.deepStrictEqual(plain(views.map((view) => view.label)), ['previewVersionOriginal', 'previewVersionAi'], '預設顯示原圖');
    assert.strictEqual(views[0].images(), first.original, '開啟時才合併原圖');
    assert.deepStrictEqual(plain(views[1].images), [{ dataUrl: 'A1' }, { dataUrl: 'A2' }], '列出這次傳送給 AI 的所有圖片');

    for (const [tagName, expected] of [['IMG', 'THUMB'], ['CANVAS', 'CANVAS_THUMB']]) {
        const [dataUrl, options] = doubleClick('gone', tagName);
        assert.deepStrictEqual([dataUrl, options.note, options.views], [expected, 'toolScreenshotThumbnailOnly', undefined], '圖片不在時改開縮圖並說明');
    }

    for (const event of [{ type: 'keydown', key: 'Enter' }, { type: 'keydown', key: ' ' }, { type: 'click', detail: 0 }]) {
        assert.ok(doubleClick('t1', 'CANVAS', event), '鍵盤與輔助技術也能開啟');
    }
    for (const event of [{ type: 'keydown', key: 'a' }, { type: 'keydown', key: 'Enter', repeat: true }, { type: 'click', detail: 1 }]) {
        assert.strictEqual(doubleClick('t1', 'IMG', event), undefined, '其他按鍵與滑鼠單擊不開啟');
    }

    rememberToolTraceScreenshots('t3', shot(50));
    assert.deepStrictEqual([...stored.keys()], ['t1', 't3'], '總容量未超過上限時全部保留');
    rememberToolTraceScreenshots('t4', shot(30));
    assert.deepStrictEqual([...stored.keys()], ['t3', 't4'], '總容量超過上限時移除最舊的');
    rememberToolTraceScreenshots('t5', shot(500));
    assert.deepStrictEqual([...stored.keys()], ['t5'], '最新的一次一定保留');

    handleToolTraceImageOpen({ target: { closest: () => null }, preventDefault: assert.fail });
    assert.strictEqual(opened.length, 0, '按兩下其他內容時不處理');
    assert.match(section('function resetConversationState() {', '\n}'), /toolTraceScreenshots\.clear\(\)/, '清除對話時一併移除圖片');
}

// ---------- selector 選取目標 ----------
{
    const targetSandbox = {
        document: { querySelectorAll: () => targetSandbox.matches },
        isAgentExtensionNode: (element) => element.extension === true,
        isElementVisible: (element) => element.visible === true,
        truncateToolText: (text) => text
    };
    vm.createContext(targetSandbox);
    vm.runInContext(`${section('    function resolveScreenshotTarget(', '    // 回傳 { result, images')}
        this.resolveScreenshotTarget = resolveScreenshotTarget;`, targetSandbox);
    const resolve = (matches) => {
        targetSandbox.matches = matches;
        return targetSandbox.resolveScreenshotTarget({ selector: '.x' });
    };
    const hidden = { visible: false };
    const visible = { visible: true };
    const extension = { visible: true, extension: true };
    assert.strictEqual(resolve([extension, hidden, visible]).element, visible, '略過頁問介面與隱藏的重複元素');
    assert.strictEqual(resolve([hidden]).element, hidden, '全部隱藏時交由截圖流程回報尺寸為 0');
    assert.match(resolve([extension]).error, /找不到/);
}

// ---------- 摘要用的工具結果不保留圖片 ----------
{
    const entrySandbox = {};
    vm.createContext(entrySandbox);
    vm.runInContext(`${section('function toToolSummaryEntry(', 'function buildToolExecutionSummary(')}
        this.toToolSummaryEntry = toToolSummaryEntry;`, entrySandbox);
    const entry = entrySandbox.toToolSummaryEntry({ id: '1', name: 'take_screenshot', result: { success: true }, images: ['I'], thumbnails: ['T'], original: {} });
    assert.deepStrictEqual(plain(entry), { name: 'take_screenshot', result: { success: true } });
}

(async () => {
    const context = { signal, task: { signal }, toolImages: { delivery: 'inline' } };
    const run = async (args, toolContext = context) => plain(await sandbox.executeTakeScreenshotTool(args, toolContext));

    const success = await run({ mode: 'viewport' });
    assert.deepStrictEqual([success.result.success, success.images, success.thumbnails, success.result.warnings], [true, ['IMAGE'], ['THUMB'], ['w']]);
    assert.strictEqual(success.original, 'ORIGINAL');
    assert.doesNotMatch(JSON.stringify(success.result), /IMAGE|ORIGINAL/, '文字結果不可夾帶圖片資料');

    calls.length = 0;
    assert.strictEqual((await run({ mode: 'nope' })).result.success, false);
    assert.match((await run({ mode: 'element' })).result.message, /ref 或 selector/);
    assert.match((await run({ mode: 'viewport' }, { ...context, toolImages: { delivery: 'none' } })).result.message, /不接受圖片/);
    assert.strictEqual(calls.length, 0, '參數錯誤或模型不支援圖片時不可截圖');

    for (const [code, pattern] of [['permission-required', /重新開啟/], ['tab-not-active', /切回/]]) {
        captureError = Object.assign(new Error('raw'), { code });
        const failed = await run({ mode: 'viewport' });
        assert.match(failed.result.message, pattern);
        assert.strictEqual(failed.result.data.errorCode, code);
        assert.strictEqual(failed.images, undefined);
    }
    captureError = new ScreenshotInputError('目標目前不可見');
    assert.strictEqual((await run({ mode: 'viewport' })).result.message, '目標目前不可見');
    captureError = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    await assert.rejects(run({ mode: 'viewport' }), /cancelled/, '取消與未知錯誤交由外層處理');

    console.log('take-screenshot-tool tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

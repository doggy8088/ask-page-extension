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
            return { message: 'ok', data: { mode: options.mode }, warnings: ['w'], images: ['IMAGE'], thumbnails: ['THUMB'] };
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
    const originals = new Map();
    const opened = [];
    const traceSandbox = {
        toolTraceOriginalImages: originals,
        TOOL_TRACE_ORIGINAL_IMAGES_MAX: 3,
        getLocalizedText: (key) => key,
        openImagePreviewWindow: (dataUrl, options) => opened.push([dataUrl, options.note, options.actualSize])
    };
    vm.createContext(traceSandbox);
    vm.runInContext(`${section('    function rememberToolTraceImages(', '    function buildToolTraceMessage(')}
        Object.assign(globalThis, { rememberToolTraceImages, handleToolTraceImageDoubleClick });`, traceSandbox);
    const { rememberToolTraceImages, handleToolTraceImageDoubleClick } = traceSandbox;

    const doubleClick = (traceId, index, tagName = 'IMG') => {
        const image = {
            tagName,
            closest: (selector) => (selector === '.askpage-tool-trace-image' ? image : { getAttribute: () => traceId }),
            getAttribute: () => 'THUMB',
            toDataURL: () => 'CANVAS_THUMB'
        };
        const children = ['first', 'second'];
        children[index] = image;
        image.parentElement = { children };
        handleToolTraceImageDoubleClick({ target: image, preventDefault() {}, stopPropagation() {} });
        return opened.pop();
    };

    rememberToolTraceImages('t1', ['A1', 'A2']);
    rememberToolTraceImages('t2', undefined);
    assert.deepStrictEqual([...originals.keys()], ['t1'], '沒有圖片的工具結果不佔用名額');
    assert.deepStrictEqual(doubleClick('t1', 1), ['A2', '', true], '開啟對應順序的原圖');
    assert.deepStrictEqual(doubleClick('t1', 0, 'CANVAS'), ['A1', '', true]);
    assert.deepStrictEqual(doubleClick('gone', 0), ['THUMB', 'toolScreenshotThumbnailOnly', true], '原圖不在時改開縮圖並說明');
    assert.deepStrictEqual(doubleClick('gone', 0, 'CANVAS'), ['CANVAS_THUMB', 'toolScreenshotThumbnailOnly', true]);

    rememberToolTraceImages('t3', ['C']);
    assert.deepStrictEqual([...originals.keys()], ['t1', 't3'], '總張數未超過上限時全部保留');
    rememberToolTraceImages('t4', ['D']);
    assert.deepStrictEqual([...originals.keys()], ['t3', 't4'], '總張數超過上限時移除最舊的');

    handleToolTraceImageDoubleClick({ target: { closest: () => null }, preventDefault: assert.fail });
    assert.strictEqual(opened.length, 0, '按兩下其他內容時不處理');
    assert.match(section('function resetConversationState() {', '\n}'), /toolTraceOriginalImages\.clear\(\)/, '清除對話時一併移除原圖');
}

(async () => {
    const context = { signal, task: { signal }, toolImages: { delivery: 'inline' } };
    const run = async (args, toolContext = context) => plain(await sandbox.executeTakeScreenshotTool(args, toolContext));

    const success = await run({ mode: 'viewport' });
    assert.deepStrictEqual([success.result.success, success.images, success.thumbnails, success.result.warnings], [true, ['IMAGE'], ['THUMB'], ['w']]);
    assert.ok(!JSON.stringify(success.result).includes('IMAGE'), '文字結果不可夾帶圖片資料');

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

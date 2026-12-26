'use strict';

const assert = require('assert');
const vm = require('vm');
const source = require('fs').readFileSync(require.resolve('../src/content.js'), 'utf8');

function section(start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert(first >= 0 && last > first, start);
    return source.slice(first, last);
}

const storage = {};
const host = { isConnected: true };
const overlay = { dataset: {}, style: {} };
const inputStack = { dataset: {} };
let onMessage;
const sandbox = {
    chrome: {
        runtime: { onMessage: { addListener(listener) { onMessage = listener; } } },
        storage: { local: {
            async get() { return storage; },
            async set(values) { Object.assign(storage, values); }
        } }
    },
    console: { log() {}, warn() {}, error() {} },
    window: { location: { href: 'https://example.com/' } }, document: { readyState: 'complete' },
    host, overlay, inputStack, inputContextImageDataUrls: [], screenshotImageKinds: new Set(['截圖']),
    htmlModeBtn: { addEventListener(type, handler) { this[type] = handler; } },
    renderInputContextImages() {},
    updateModeToggleButtons() {}, updateProviderDisplay() {}, refreshUsagePromptMessage() {}
};

vm.createContext(sandbox);
vm.runInContext(source, sandbox);

function sendToggle() {
    return new Promise(resolve => onMessage({ action: 'toggle-mode' }, {}, resolve));
}

async function toggle() {
    const response = await sendToggle();
    assert.strictEqual(response.success, true, response.error);
}

(async () => {
    await toggle();
    assert.strictEqual(storage.HTML_MODE_ENABLED, undefined, '關閉時不切換模式');

    vm.runInContext([
        'isDialogVisible = true; activeDialogState = { host };',
        section('    function isDialogMinimized()', '    function getAgentMiniViewport()'),
        section('    function clearInputContextImages(', '    function openImagePreviewWindow('),
        section('    async function toggleModeWithUi(', "    clearConversationBtn.addEventListener('click'")
    ].join('\n'), sandbox);

    await toggle();
    assert.strictEqual(storage.HTML_MODE_ENABLED, true);
    assert.strictEqual(inputStack.dataset.askpageImageContextEnabled, 'true');
    sandbox.inputContextImageDataUrls.push('附圖', '截圖');
    overlay.dataset.askpageMinimized = 'true';
    await toggle();
    assert.strictEqual(storage.HTML_MODE_ENABLED, true, '縮小時不切換模式');
    delete overlay.dataset.askpageMinimized;
    overlay.style.display = 'none';
    await toggle();
    assert.strictEqual(storage.HTML_MODE_ENABLED, true, '標注畫面時不切換模式');
    overlay.style.display = '';
    await toggle();
    assert.strictEqual(storage.HTML_MODE_ENABLED, false);
    assert.strictEqual(inputStack.dataset.askpageImageContextEnabled, 'false');
    assert.deepStrictEqual(sandbox.inputContextImageDataUrls, ['截圖'], '切回詢問模式只保留截圖');

    await Promise.all([toggle(), toggle()]);
    assert.strictEqual(storage.HTML_MODE_ENABLED, false, '快速連按兩次會切回原模式');
    await Promise.all([sandbox.htmlModeBtn.click(), toggle()]);
    assert.strictEqual(storage.HTML_MODE_ENABLED, false, '按鈕和快速鍵各切換一次');

    const local = sandbox.chrome.storage.local;
    const originalSet = local.set;
    local.set = async () => { throw new Error('無法儲存模式'); };
    const failed = await sendToggle();
    assert.strictEqual(failed.success, false);
    assert.strictEqual(failed.error, '無法儲存模式');
    local.set = originalSet;
    await toggle();
    assert.strictEqual(storage.HTML_MODE_ENABLED, true, '寫入失敗後仍可再次切換');

    host.isConnected = false;
    await toggle();
    assert.strictEqual(storage.HTML_MODE_ENABLED, true, '對話框已移除時不切換模式');
    console.log('toggle-mode: ok');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

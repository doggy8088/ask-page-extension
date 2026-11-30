'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
const contentScript = fs.readFileSync(path.join(rootDir, 'src', 'content.js'), 'utf8');

function section(start, end) {
    const startIndex = contentScript.indexOf(start);
    assert.ok(startIndex >= 0, `找不到區段起點：${start}`);
    const endIndex = contentScript.indexOf(end, startIndex);
    assert.ok(endIndex > startIndex, `找不到區段終點：${end}`);
    return contentScript.slice(startIndex, endIndex);
}

// ---------- 從實際原始碼擷取「重繪標題列 + 焦點同步」兩段 ----------
const sectionSource = section('// 最近一次繪製的提供者與模型', '// HTML mode state management');

function createFakeElement() {
    return {
        textContent: '',
        placeholder: '',
        title: '',
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = String(value); },
        removeAttribute(name) { delete this.attributes[name]; },
        getAttribute(name) { return this.attributes[name] ?? null; }
    };
}

const providers = {
    p1: { id: 'p1', type: 'openai', name: 'Zeta' },
    p2: { id: 'p2', type: 'gemini', name: 'Google' }
};
const storage = { ACTIVE_PROVIDER_ID: 'p1', ACTIVE_MODEL: 'model-a' };
const elements = new Map();
let dialogOpen = false;
let configReads = 0;

const sandbox = {
    console: { log() {}, warn() {} },
    getActiveDialogOverlay: () => (dialogOpen ? {} : null),
    getActiveProviderConfig: async () => {
        configReads += 1;
        const provider = providers[storage.ACTIVE_PROVIDER_ID];
        return provider ? { ...provider, activeModel: storage.ACTIVE_MODEL } : null;
    },
    getActiveDialogElementById: (id) => elements.get(id) || null,
    getProviderDialogDisplayName: (activeConfig) => String(activeConfig?.name || activeConfig?.type || '').trim(),
    getReasoningCapability: () => null,
    getLocalizedText: (key, substitutions) => (substitutions ? `${key}:${JSON.stringify(substitutions)}` : key)
};

vm.createContext(sandbox);
vm.runInContext(`${sectionSource}\nglobalThis.__test = {
    updateProviderDisplay,
    syncProviderDisplayWithStoredSettings,
    getProviderModelSignature
};`, sandbox, { filename: 'content.js#provider-focus-sync' });

const api = sandbox.__test;
const badge = createFakeElement();
const questionInput = createFakeElement();
elements.set('gemini-qna-input', questionInput);
elements.set('provider-display-model', badge);

(async () => {
    // ---------- 對話框沒開時不讀取設定 ----------
    assert.strictEqual(await api.syncProviderDisplayWithStoredSettings(), false, '對話框未開啟時不同步');
    assert.strictEqual(configReads, 0, '對話框未開啟時不讀取設定');

    dialogOpen = true;
    await api.updateProviderDisplay();
    assert.strictEqual(badge.textContent, 'Zeta · model-a', '標題列顯示目前設定的提供者與模型');
    assert.strictEqual(api.getProviderModelSignature({ id: 'p1', activeModel: 'model-a' }), 'p1\u0000model-a');

    // ---------- 設定沒變：只讀設定、不重繪 ----------
    configReads = 0;
    badge.textContent = 'sentinel';
    assert.strictEqual(await api.syncProviderDisplayWithStoredSettings(), false, '設定未變更時不同步');
    assert.strictEqual(configReads, 1, '只讀取一次設定');
    assert.strictEqual(badge.textContent, 'sentinel', '設定未變更時不動畫面');

    // ---------- 設定頁改了模型：回到焦點時自動切過去 ----------
    storage.ACTIVE_MODEL = 'model-b';
    assert.strictEqual(await api.syncProviderDisplayWithStoredSettings(), true, '模型變更時回傳已同步');
    assert.strictEqual(badge.textContent, 'Zeta · model-b', '標題列切換到新模型');
    assert.strictEqual(await api.syncProviderDisplayWithStoredSettings(), false, '同步後續觸發不重繪');

    // ---------- 連提供者一起換也視為變更 ----------
    storage.ACTIVE_PROVIDER_ID = 'p2';
    storage.ACTIVE_MODEL = 'gemini-x';
    assert.strictEqual(await api.syncProviderDisplayWithStoredSettings(), true);
    assert.strictEqual(badge.textContent, 'Google · gemini-x', '提供者與模型都更新');

    // ---------- 事件註冊與清除 ----------
    const listenerSource = section('    // 使用者可能切到設定頁改提供者模型', '    promptHistory = JSON.parse(');
    assert.match(listenerSource, /window\.addEventListener\('focus', syncProviderOnFocus\)/, '回到頁面焦點時檢查設定');
    assert.match(listenerSource, /document\.addEventListener\('visibilitychange', syncProviderOnFocus\)/, '頁籤切回可見時檢查設定');
    assert.match(listenerSource, /document\.visibilityState === 'hidden'/, '頁面不可見時不做事');
    assert.match(
        section('    function closeDialog() {', '\n    if (activeDialogState && activeDialogState.host === host) {'),
        /window\.removeEventListener\('focus', syncProviderOnFocus\)/,
        '關閉對話框時移除焦點監聽'
    );

    console.log('provider-settings-focus-sync.test.js passed');
})().catch((error) => {
    console.error(error);
    process.exit(1);
});

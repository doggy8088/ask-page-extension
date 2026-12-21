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

function dialog() {
    const context = {
        host: { isConnected: true }, isDialogMinimized: () => false,
        performance: { now: () => context.timeStamp },
        activeAskTask: null, conversationHistory: ['對話'],
        promptHistory: ['一', '二'], historyIndex: 2, promptDraft: '',
        input: { value: '草稿', focus() {} }, messagesEl: {},
        setInputValue(value) { context.input.value = value; },
        clearConversationBtn: { addEventListener(type, handler) { context[type] = handler; } },
        prepareConversationMutation: async () => ({ ok: true }),
        clearConversationHistory() { context.conversationHistory.length = 0; context.resets++; },
        resets: 0, capturedSelectedText: '', appendUsagePromptMessage() {}, clearInputContextImages() {},
        PROMPT_HISTORY_STORAGE: 'history', writes: [],
        setValue(key, value) { context.writes.push([key, value]); }
    };
    vm.runInNewContext([
        section('    let previousClear = null;', '    // 使用者可能切到設定頁'),
        section('    function navigatePromptHistory', '    function clearCompositionEndGuard'),
        section("    clearConversationBtn.addEventListener('click'", '    // 重繪目前的對話'),
        section('    async function resetConversation(options', '    // ---------- 清除按鈕'),
        'globalThis.command = clearFromCommand;'
    ].join('\n'), context);
    return context;
}

(async () => {
    for (const method of ['click', 'command']) {
        const d = dialog();
        const press = (timeStamp) => {
            d.timeStamp = timeStamp;
            return method === 'click' ? d.click({ timeStamp }) : d.command();
        };
        await press(100);
        assert.strictEqual(d.conversationHistory.length, 0);
        assert.deepStrictEqual(d.writes, []);
        d.navigatePromptHistory(-1);
        assert.strictEqual(d.input.value, '二');
        d.navigatePromptHistory(1);
        assert.strictEqual(d.input.value, '草稿');
        await press(800);
        assert.deepStrictEqual(d.writes, []);
        await press(950);
        assert.deepStrictEqual(d.writes, [['history', '[]']]);
        d.navigatePromptHistory(-1);
        assert.strictEqual(d.input.value, '草稿');
    }

    const mixed = dialog();
    await mixed.click({ timeStamp: 100 });
    mixed.timeStamp = 200;
    await mixed.command();
    assert.strictEqual(mixed.resets, 2);
    assert.deepStrictEqual(mixed.writes, []);

    const hidden = dialog();
    hidden.isDialogMinimized = () => true;
    await hidden.command();
    hidden.isDialogMinimized = () => false;
    hidden.host.isConnected = false;
    await hidden.command();
    assert.strictEqual(hidden.resets, 0);

    const blocked = dialog();
    blocked.prepareConversationMutation = async () => ({ ok: false });
    await blocked.click({ timeStamp: 100 });
    await blocked.click({ timeStamp: 200 });
    assert.deepStrictEqual(blocked.writes, []);
    assert.strictEqual(blocked.resets, 0);

    const d = dialog();
    await Promise.all([d.click({ timeStamp: 10 }), d.click({ timeStamp: 90 })]);
    assert.strictEqual(d.resets, 1);
    assert.strictEqual(d.promptHistory.length, 0);
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createElement, createDocument, createContentScriptSandbox } = require('./helpers/mock-dom');
const content = fs.readFileSync(path.join(__dirname, '..', 'src', 'content.js'), 'utf8');
const button = createElement('button');
const secondButton = createElement('button');
const body = createElement('body', {}, [button, secondButton]);
const documentRef = createDocument(body, '動作目標解析測試');
const registry = createContentScriptSandbox(documentRef, `{
    registerAgentSnapshotRef, registerAgentSnapshotRangeRef, resolveAgentSnapshotRef,
    normalizeAgentSnapshotRefId
}`);
let clicked;
const actions = [];
const sandbox = {
    ...registry,
    truncateToolText: (text) => text,
    describeSnapshotTarget: () => 'button',
    minimizeDialogForPageAction(task) { actions.push(task); },
    scrollElementIntoViewForAction() { actions.push('scroll'); },
    isElementVisible: () => true,
    shadowRoot: {},
    throwIfAskTaskCancelled() {},
    AskPageAgentCursor: { async approach(root, element) { sandbox.approached = element; } },
    dispatchSyntheticClickSequence: (element) => { clicked = element; },
    performObservedPageAction: async (action) => { await action(); return {}; },
    buildActionToolResult: (success, message, data) => ({ success, message, data }),
    createToolResult: (success, message) => ({ success, message })
};
vm.createContext(sandbox);
function load(start, end) {
    const first = content.indexOf(start);
    const last = content.indexOf(end, first);
    assert(first >= 0 && last > first);
    vm.runInContext(content.slice(first, last), sandbox);
}
load('    function resolveToolTargetElements(', '    function executeReadPageTool(');
load('    function resolveSingleActionTarget(', '    function scrollElementIntoViewForAction(');
load('    async function animateAgentPointer(', '    function dispatchSyntheticClickSequence(');
load('    async function executeClickTool(', '    function findEditableTarget(');

(async () => {
    const ref = registry.registerAgentSnapshotRef(button);
    // A valid ref must reach the real click tool as an element, not just an elements array.
    const task = { id: 1 };
    const result = await sandbox.executeClickTool({ ref }, { task });
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(actions, [task, 'scroll'], '在捲動和點擊前才通知對話框即將操作網頁');
    actions.length = 0;
    assert.strictEqual(sandbox.approached, button);
    assert.strictEqual(clicked, button);
    assert.strictEqual(sandbox.resolveSingleActionTarget(ref).element, button);
    assert.strictEqual(sandbox.resolveToolTargetElements(ref).elements[0], button);

    button.disabled = true;
    clicked = null;
    const disabled = await sandbox.executeClickTool({ ref }, {});
    assert.strictEqual(disabled.success, false);
    assert.match(disabled.message, /disabled/);
    assert.strictEqual(clicked, null);
    button.disabled = false;

    for (const invalid of ['', 'invalid', 'e99999']) {
        const failure = await sandbox.executeClickTool({ ref: invalid }, {});
        assert.strictEqual(failure.success, false);
        assert.strictEqual(clicked, null);
    }
    const rangeRef = registry.registerAgentSnapshotRangeRef([button, secondButton]);
    const range = await sandbox.executeClickTool({ ref: rangeRef }, {});
    assert.strictEqual(range.success, false);
    assert.match(range.message, /折疊區段/);
    assert.deepStrictEqual(actions, [], '停用或無效的目標不觸發縮小');

    const checkbox = { checked: false, isConnected: true, click() { this.checked = !this.checked; } };
    await sandbox.applyCheckedState(checkbox, true, {});
    assert.strictEqual(checkbox.checked, true);
    sandbox.AskPageAgentCursor.approach = async () => { checkbox.checked = false; };
    await sandbox.applyCheckedState(checkbox, false, {});
    assert.strictEqual(checkbox.checked, false, '移動期間已經取消勾選，不可再次點擊');

    sandbox.AskPageAgentCursor.approach = async () => { button.isConnected = false; };
    await assert.rejects(sandbox.executeClickTool({ ref }, {}), /已移除/);
    assert.strictEqual(clicked, null, '動畫期間目標移除不可點擊');

    const stale = await sandbox.executeClickTool({ ref }, {});
    assert.strictEqual(stale.success, false);
    assert.match(stale.message, /已失效/);
    console.log('action-target-resolution: ok');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

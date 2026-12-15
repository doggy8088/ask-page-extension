'use strict';

// 關閉對話框時保留輸入框裡還沒送出的文字，重新開啟時放回輸入框。

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const contentSource = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'content.js'), 'utf8');

function section(source, start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert(first >= 0 && last > first, `Missing source section: ${start}`);
    return source.slice(first, last);
}

// ---------- 結構 ----------
// 草稿存在模組層級：對話框關閉後 createDialog 的 closure 會被丟棄，只有模組層級的狀態能留到下次開啟。
assert.match(contentSource, /^let pendingInputDraft = \{ text: '', owner: null, version: 0 \};$/m, '草稿以模組層級變數保存');

const createSource = section(contentSource, 'async function createDialog() {', '    function createInlineSlashCommandMarkup(command) {');
// 擁有者只保存 Symbol，不讓模組層級參照到已移除的整個對話框
assert.match(createSource, /const inputDraftOwner = Symbol\('askpage-dialog'\);/);
assert.ok(!/pendingInputDraft[^\n]*= host\b/.test(contentSource), '不可把 host 存到模組層級');

// 關閉時先記下草稿（snippet 存實際提示詞），之後才拆除對話框
const closeSource = section(contentSource, '    function closeDialog() {', '        host.remove();');
assert.match(
    closeSource,
    /^ {4}function closeDialog\(\) \{\s*(?:\/\/[^\n]*\n\s*)*if \(minimizeActiveAgentDialog\(\)\) \{\s*return;\s*\}\s*(?:\/\/[^\n]*\n\s*)*saveInputDraft\(snippetState \? \(snippetState\.promptValue \?\? ''\) : input\.value, inputDraftOwner\);/,
    '縮小時保留輸入框，真正關閉時先記下草稿'
);

// 開啟時有草稿就放回輸入框（setInputValue 會調整高度並把游標移到最後），沒有草稿維持單行高度
assert.match(
    createSource,
    /if \(pendingInputDraft\.text\) \{\s*restoredInputDraft = \{ text: pendingInputDraft\.text, version: pendingInputDraft\.version \};\s*setInputValue\(pendingInputDraft\.text\);\s*\} else \{\s*resizeQuestionInput\(\{ resetToSingleLine: true \}\);\s*\}\s*input\.focus\(\);/,
    '重新開啟時還原草稿並聚焦輸入框'
);

// 清除回呼要在還原草稿之前註冊，中間不可有 await：否則舊送出流程在初始化等待期間完成時，通知會落空，
// 新輸入框留著已送出的文字，再次關閉又會存回草稿。
{
    const registerIndex = createSource.indexOf('activeDialogState.discardRestoredInputDraft = (consumedVersion) => {');
    const restoreAt = createSource.indexOf('setInputValue(pendingInputDraft.text);');
    assert.ok(registerIndex >= 0 && registerIndex < restoreAt, '先註冊清除回呼，再還原草稿');
    assert.ok(!/\bawait\b/.test(createSource.slice(registerIndex, restoreAt)), '註冊與還原之間不可有 await');
}

// setInputValue 依賴的 let 變數必須在還原草稿之前宣告，否則會落入 TDZ 而拋錯
const restoreIndex = createSource.indexOf('setInputValue(pendingInputDraft.text);');
for (const name of ['skillArgumentHintState', 'snippetState', 'restoredInputDraft']) {
    const declarationIndex = createSource.indexOf(`    let ${name} = null;`);
    assert.ok(declarationIndex >= 0 && declarationIndex < restoreIndex, `${name} 要在還原草稿之前宣告`);
}

// ---------- 行為 ----------
// 以 vm 模擬多個對話框實例：每個實例有自己的 owner、輸入框、snippetState 與 restoredInputDraft，共用模組層級的草稿。
const moduleSource = `let activeDialogState = null;
let pendingInputDraft = { text: '', owner: null, version: 0 };
${section(contentSource, 'function saveInputDraft(text, owner) {', '// 代理執行中指示器的位置')}
const setInputValueSource = ${JSON.stringify(section(contentSource, '    function setInputValue(value, options = {}) {', '    function setInputImageNotice('))};
const discardRestoredSource = ${JSON.stringify(section(createSource, '        activeDialogState.discardRestoredInputDraft = (consumedVersion) => {', '        };') + '        };')};
const closeDraftSource = ${JSON.stringify(closeSource.match(/saveInputDraft\([^\n]*\);/)[0])};

function createFakeDialog() {
    const dialog = {
        inputDraftOwner: Symbol('askpage-dialog'),
        restoredInputDraft: null,
        snippetState: null,
        input: { value: '', setSelectionRange() {} },
        resizeQuestionInput() {},
        updateSkillArgumentHint() {},
        refreshActiveAskTaskButton() {}
    };
    const scope = 'with (dialog) {';
    dialog.setInputValue = new Function('dialog', 'discardConsumedInputDraft', scope + setInputValueSource + ' return setInputValue; }')(dialog, discardConsumedInputDraft);
    dialog.state = {};
    new Function('dialog', 'activeDialogState', 'setInputValue', scope + discardRestoredSource + ' }')(dialog, dialog.state, dialog.setInputValue);
    dialog.open = () => {
        activeDialogState = dialog.state;
        if (pendingInputDraft.text) {
            dialog.restoredInputDraft = { text: pendingInputDraft.text, version: pendingInputDraft.version };
            dialog.setInputValue(pendingInputDraft.text);
        }
        return dialog;
    };
    dialog.close = () => {
        new Function('dialog', 'saveInputDraft', scope + closeDraftSource + ' }')(dialog, saveInputDraft);
        activeDialogState = null;
    };
    return dialog;
}
globalThis.createFakeDialog = createFakeDialog;
globalThis.getDraft = () => pendingInputDraft;`;
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(moduleSource, sandbox, { filename: 'content.js#input-draft' });
const draftText = () => sandbox.getDraft().text;

// 一般流程：打一半 → 關閉 → 重開，草稿還在
{
    const d1 = sandbox.createFakeDialog().open();
    d1.input.value = '請比較這頁的兩個方案';
    d1.close();
    const d2 = sandbox.createFakeDialog().open();
    assert.strictEqual(d2.input.value, '請比較這頁的兩個方案', '重開後還原草稿');
    d2.input.value = '';
    d2.close();
    assert.strictEqual(draftText(), '');
}

// snippet 模式：存實際提示詞，不存顯示用的變數標籤
{
    const d1 = sandbox.createFakeDialog().open();
    d1.input.value = 'Hi name';
    d1.snippetState = { promptValue: 'Hi ' };
    d1.close();
    assert.strictEqual(draftText(), 'Hi ', 'snippet 未填的變數不可變成標籤文字送出');

    // 關閉後非同步的 snippet 渲染才寫入顯示文字：不可覆寫草稿
    d1.setInputValue('Hi name');
    assert.strictEqual(draftText(), 'Hi ', '非同步渲染的顯示文字不可覆寫草稿');
    const d2 = sandbox.createFakeDialog().open();
    d2.input.value = '';
    d2.close();
}

// 送出途中關閉，送出完成時對話框仍關著：草稿清空
{
    const d1 = sandbox.createFakeDialog().open();
    d1.input.value = '已送出的提示詞';
    d1.close();
    d1.setInputValue('', { resetToSingleLine: true });
    assert.strictEqual(draftText(), '', '已送出的文字不可在重開後出現');
}

// 送出 → 關閉 → 重開 → 送出完成 → 關閉 → 重開：重開的輸入框若未修改，一併清空，不可再存回草稿
{
    const d1 = sandbox.createFakeDialog().open();
    d1.input.value = '已送出的提示詞';
    d1.close();
    const d2 = sandbox.createFakeDialog().open();
    assert.strictEqual(d2.input.value, '已送出的提示詞', '送出完成前重開會先看到這份草稿');
    d1.setInputValue('', { resetToSingleLine: true });
    assert.strictEqual(d2.input.value, '', '送出完成時，重開後尚未修改的同一份草稿一併清空');
    d2.close();
    const d3 = sandbox.createFakeDialog().open();
    assert.strictEqual(d3.input.value, '', '再次重開時不可出現已送出的文字');
    d3.close();
}

// 重開後使用者已修改：保留後來的編輯
{
    const d1 = sandbox.createFakeDialog().open();
    d1.input.value = '已送出的提示詞';
    d1.close();
    const d2 = sandbox.createFakeDialog().open();
    d2.input.value = '已送出的提示詞，再補一句';
    d1.setInputValue('', { resetToSingleLine: true });
    assert.strictEqual(d2.input.value, '已送出的提示詞，再補一句', '使用者修改過的內容不可被清掉');
    d2.close();
    assert.strictEqual(draftText(), '已送出的提示詞，再補一句');

    // 擁有者已換成 d2：d1 稍晚的流程不可誤清較新的草稿
    d1.setInputValue('', { resetToSingleLine: true });
    assert.strictEqual(draftText(), '已送出的提示詞，再補一句', '舊對話框的流程不影響新草稿');
    const d3 = sandbox.createFakeDialog().open();
    assert.strictEqual(d3.input.value, '已送出的提示詞，再補一句');

    // 對話框開著時（不是擁有者）清空輸入框，不動草稿
    d3.setInputValue('', { resetToSingleLine: true });
    assert.strictEqual(draftText(), '已送出的提示詞，再補一句');
}

console.log('input-draft-persistence tests passed');

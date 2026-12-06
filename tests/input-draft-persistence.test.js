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

// 草稿存在模組層級：對話框關閉後 createDialog 的 closure 會被丟棄，只有模組層級的狀態能留到下次開啟。
assert.match(contentSource, /^let pendingInputDraft = '';$/m, '草稿以模組層級變數保存');
assert.match(contentSource, /^let pendingInputDraftOwner = null;$/m, '草稿擁有者以模組層級變數保存');

// 關閉時先記下輸入框內容，之後才拆除對話框
const closeSource = section(contentSource, '    function closeDialog() {', '        host.remove();');
assert.match(
    closeSource,
    /^ {4}function closeDialog\(\) \{\s*(?:\/\/[^\n]*\n\s*)*pendingInputDraft = snippetState \? \(snippetState\.promptValue \?\? ''\) : input\.value;\s*pendingInputDraftOwner = host;/,
    '關閉對話框的第一步就記下草稿與擁有者'
);

// ---------- 行為：snippet 草稿、關閉後才完成的送出與 /clear ----------
{
    const sandbox = {
        pendingInputDraft: '',
        pendingInputDraftOwner: null,
        snippetState: null,
        host: { id: 'host-1' },
        input: { value: '', setSelectionRange() {} },
        resizeQuestionInput() {},
        updateSkillArgumentHint() {},
        refreshActiveAskTaskButton() {}
    };
    vm.createContext(sandbox);
    const draftStatement = closeSource.match(/pendingInputDraft = snippetState[^\n]*\n\s*pendingInputDraftOwner = host;/)[0];
    vm.runInContext(`globalThis.saveDraftOnClose = () => { ${draftStatement} };
${section(contentSource, '    function setInputValue(value, options = {}) {', '    function setInputImageNotice(')}
globalThis.setInputValue = setInputValue;`, sandbox, { filename: 'content.js#input-draft' });

    // snippet 模式：存實際提示詞，不存顯示用的變數標籤
    sandbox.input.value = 'Hi name';
    sandbox.snippetState = { promptValue: 'Hi ' };
    sandbox.saveDraftOnClose();
    assert.strictEqual(sandbox.pendingInputDraft, 'Hi ', 'snippet 未填的變數不可變成標籤文字送出');
    sandbox.snippetState = null;

    // 一般文字：關閉時存輸入框內容
    sandbox.input.value = '請比較這頁的兩個方案';
    sandbox.saveDraftOnClose();
    assert.strictEqual(sandbox.pendingInputDraft, '請比較這頁的兩個方案');
    assert.strictEqual(sandbox.pendingInputDraftOwner, sandbox.host);

    // 送出途中關閉：送出流程稍後清空（已移除的）輸入框，草稿跟著清空
    sandbox.setInputValue('', { resetToSingleLine: true });
    assert.strictEqual(sandbox.pendingInputDraft, '', '已送出的文字不可在重開後出現');

    // 使用者重開後再關閉，擁有者換成新對話框：舊對話框的流程不可誤清較新的草稿
    sandbox.input.value = '';
    sandbox.saveDraftOnClose();
    sandbox.pendingInputDraft = '重開後打的新草稿';
    sandbox.pendingInputDraftOwner = { id: 'host-2' };
    sandbox.setInputValue('', { resetToSingleLine: true });
    assert.strictEqual(sandbox.pendingInputDraft, '重開後打的新草稿', '舊流程不影響新對話框的草稿');

    // 對話框開著時（尚未關閉，不是擁有者）照常設定輸入框，不動草稿
    sandbox.pendingInputDraftOwner = null;
    sandbox.setInputValue('/clear');
    assert.strictEqual(sandbox.pendingInputDraft, '重開後打的新草稿');
}

// 開啟時有草稿就放回輸入框（setInputValue 會調整高度並把游標移到最後），沒有草稿維持單行高度
const createSource = section(contentSource, 'async function createDialog() {', '    function createInlineSlashCommandMarkup(command) {');
assert.match(
    createSource,
    /if \(pendingInputDraft\) \{\s*setInputValue\(pendingInputDraft\);\s*\} else \{\s*resizeQuestionInput\(\{ resetToSingleLine: true \}\);\s*\}\s*input\.focus\(\);/,
    '重新開啟時還原草稿並聚焦輸入框'
);

// setInputValue 依賴的 let 變數必須在還原草稿之前宣告，否則會落入 TDZ 而拋錯
const restoreIndex = createSource.indexOf('setInputValue(pendingInputDraft);');
for (const name of ['skillArgumentHintState', 'snippetState']) {
    const declarationIndex = createSource.indexOf(`    let ${name} = null;`);
    assert.ok(declarationIndex >= 0 && declarationIndex < restoreIndex, `${name} 要在還原草稿之前宣告`);
}

console.log('input-draft-persistence tests passed');

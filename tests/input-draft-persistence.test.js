'use strict';

// 關閉對話框時保留輸入框裡還沒送出的文字，重新開啟時放回輸入框。

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const contentSource = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'content.js'), 'utf8');

function section(source, start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert(first >= 0 && last > first, `Missing source section: ${start}`);
    return source.slice(first, last);
}

// 草稿存在模組層級：對話框關閉後 createDialog 的 closure 會被丟棄，只有模組層級的狀態能留到下次開啟。
assert.match(contentSource, /^let pendingInputDraft = '';$/m, '草稿以模組層級變數保存');

// 關閉時先記下輸入框內容，之後才拆除對話框
const closeSource = section(contentSource, '    function closeDialog() {', '        host.remove();');
assert.match(closeSource, /^ {4}function closeDialog\(\) \{\s*pendingInputDraft = input\.value;/, '關閉對話框的第一步就記下輸入框內容');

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

'use strict';

// 代理執行中指示器的生命週期：代理任務送出後縮小、結束時自動還原；
// 被取消的舊任務稍晚才結束時，不可還原新任務縮小的對話框。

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

// ---------- 任務擁有權 ----------
{
    const calls = [];
    const sandbox = {
        minimizeDialog() { calls.push('minimize'); },
        restoreMinimizedDialog(options) { calls.push(['restore', options]); }
    };
    vm.createContext(sandbox);
    vm.runInContext(`${section(contentSource, '    let agentMiniTaskId = null;', "    agentMini.addEventListener('pointerdown'")}
globalThis.minimizeDialogForAgentTask = minimizeDialogForAgentTask;
globalThis.restoreDialogAfterAgentTask = restoreDialogAfterAgentTask;`, sandbox, { filename: 'content.js#agent-mini-lifecycle' });

    const taskA = { id: 1 };
    const taskB = { id: 2 };

    sandbox.minimizeDialogForAgentTask(taskA);
    sandbox.restoreDialogAfterAgentTask(taskA);
    assert.deepStrictEqual(calls, ['minimize', ['restore', undefined]], '任務結束時還原，且不搶走網頁焦點');

    calls.length = 0;
    sandbox.restoreDialogAfterAgentTask(taskA);
    assert.deepStrictEqual(calls, [], '同一個任務重複結束不再還原');

    // 編輯訊息重送：舊任務 A 被取消，新任務 B 縮小後，A 的 finally 才執行
    calls.length = 0;
    sandbox.minimizeDialogForAgentTask(taskA);
    sandbox.minimizeDialogForAgentTask(taskB);
    sandbox.restoreDialogAfterAgentTask(taskA);
    assert.deepStrictEqual(calls, ['minimize', 'minimize'], '舊任務結束不可還原新任務縮小的對話框');
    sandbox.restoreDialogAfterAgentTask(taskB);
    assert.deepStrictEqual(calls.at(-1), ['restore', undefined], '新任務結束時才還原');
}

// ---------- 整合點 ----------
const askAISource = section(contentSource, '    async function askAI(', '\n    }\n}\n');
assert.match(askAISource, /const shouldMinimizeForAgent = agentModeEnabled && Boolean\(taskContext\);/);
assert.match(askAISource, /if \(shouldMinimizeForAgent\) \{\s*minimizeDialogForAgentTask\(taskContext\);/);
assert.match(askAISource, /finally \{[\s\S]*if \(shouldMinimizeForAgent\) \{\s*restoreDialogAfterAgentTask\(taskContext\);/, '任務結束（含出錯、停止）一律在 finally 還原');

const steerSource = section(contentSource, '                runningTask.steerBuffer.enqueue({', '            if (activeAskTask && activeAskTask !== runningTask) {');
assert.match(steerSource, /if \(runningTask\.agentModeEnabled\) \{\s*minimizeDialogForAgentTask\(runningTask\);/, '代理任務的追加指示送出後同樣縮小');

const toggleSource = section(contentSource, "    if (request.action === 'toggle-dialog') {", "    } else if (request.action === 'switch-provider') {");
const restoreIndex = toggleSource.indexOf('activeDialogState?.restoreMinimized?.()');
assert.ok(restoreIndex >= 0, '擴充功能圖示與快捷鍵在縮小狀態下要還原對話框');
assert.ok(restoreIndex < toggleSource.indexOf('if (isDialogVisible) {'), '先判斷縮小狀態，避免直接關閉對話框');

const hostStyles = section(contentSource, 'const DIALOG_HOST_ISOLATION_STYLES = [', '];');
assert.ok(hostStyles.includes("['pointer-events', 'none']"), 'host 蓋滿視窗，縮小後不可攔下網頁點擊');

const clearShortcutSource = section(contentSource, '    const clearShortcutListener = (e) => {', '    };');
assert.ok(clearShortcutSource.includes('isDialogMinimized()'), '縮小時 Ctrl+L 不可清除對話');

const screenshotSource = section(contentSource, 'async function captureViewportScreenshot(', 'function getVisibleElementRect(');
assert.ok(screenshotSource.includes('const restoreAgentMini = hideAgentMiniForScreenshot();'));
assert.match(screenshotSource, /finally \{[\s\S]*restoreAgentMini\(\);/, '截圖後一定恢復指示器');

// 自動還原時焦點留在網頁：滑鼠移進對話框之前不可淡化，否則使用者看不到結果
const restoreSource = section(contentSource, '    function restoreMinimizedDialog(', '    function endAgentMiniDrag(');
assert.match(restoreSource, /if \(focusInput\) \{\s*input\.focus\(\);\s*\} else \{\s*keepDialogOpaqueUntilHover = true;/);
assert.match(contentSource, /function shouldKeepDialogVisible\(\) \{[\s\S]*?\|\| keepDialogOpaqueUntilHover/);
assert.match(contentSource, /dialog\.addEventListener\('mouseenter', \(\) => \{\s*isPointerInsideDialog = true;\s*keepDialogOpaqueUntilHover = false;/);

// 按下指示器不搶焦點，鍵盤輸入維持在網頁
assert.match(contentSource, /agentMini\.addEventListener\('mousedown', \(event\) => event\.preventDefault\(\)\);/);

const styleSource = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'style.css'), 'utf8');
assert.match(styleSource, /#gemini-qna-overlay\[data-askpage-minimized="true"\] \{\s*display: none !important;/);
assert.match(styleSource, /#askpage-agent-mini \{[^}]*pointer-events: auto;/, '指示器要自行恢復可點擊');

console.log('agent-mini-lifecycle tests passed');

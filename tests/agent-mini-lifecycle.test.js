'use strict';

// 代理執行中指示器的生命週期：每個任務開始操作網頁時才縮小，結束時自動還原；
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
    const makeDialog = (name) => ({
        minimizeForAgentTask() { calls.push(`${name}:minimize`); },
        restoreAfterAgentTask() { calls.push(`${name}:restore`); }
    });
    const sandbox = {
        activeAskTask: null,
        activeDialogState: makeDialog('d1'),
        isAskTaskCancelled: (task) => Boolean(task.cancelRequested || sandbox.activeAskTask !== task)
    };
    vm.createContext(sandbox);
    vm.runInContext(`${section(contentSource, '// 縮小屬於哪個代理任務。', '// 拖曳時把指示器限制在視窗內')}
globalThis.minimizeDialogForAgentTask = minimizeDialogForAgentTask;
globalThis.restoreDialogAfterAgentTask = restoreDialogAfterAgentTask;`, sandbox, { filename: 'content.js#agent-mini-lifecycle' });

    const taskA = { id: 1 };
    const taskB = { id: 2 };

    sandbox.activeAskTask = taskA;
    sandbox.minimizeDialogForAgentTask(taskA);
    sandbox.restoreDialogAfterAgentTask(taskA);
    assert.deepStrictEqual(calls, ['d1:minimize', 'd1:restore'], '任務結束時還原');

    calls.length = 0;
    sandbox.restoreDialogAfterAgentTask(taskA);
    assert.deepStrictEqual(calls, [], '同一個任務重複結束不再還原');

    // 編輯訊息重送：舊任務 A 被取消，新任務 B 縮小後，A 的 finally 才執行
    calls.length = 0;
    sandbox.minimizeDialogForAgentTask(taskA);
    taskA.cancelRequested = true;
    sandbox.activeAskTask = taskB;
    sandbox.minimizeDialogForAgentTask(taskB);
    sandbox.restoreDialogAfterAgentTask(taskA);
    assert.deepStrictEqual(calls, ['d1:minimize', 'd1:minimize'], '舊任務結束不可還原新任務縮小的對話框');

    // 舊任務 A 在等待設定讀取時被取消，稍後才執行到縮小：不可搶走 B 的擁有權
    calls.length = 0;
    sandbox.minimizeDialogForAgentTask(taskA);
    assert.deepStrictEqual(calls, [], '已取消或非作用中的任務不可縮小');
    sandbox.restoreDialogAfterAgentTask(taskA);
    assert.deepStrictEqual(calls, [], 'A 的 finally 仍不可還原');
    sandbox.restoreDialogAfterAgentTask(taskB);
    assert.deepStrictEqual(calls, ['d1:restore'], '新任務結束時才還原');

    // 任務執行中關閉再重開對話框，由新對話框縮小：任務結束時要還原目前的對話框
    calls.length = 0;
    const taskC = { id: 3 };
    sandbox.activeAskTask = taskC;
    sandbox.minimizeDialogForAgentTask(taskC);
    sandbox.activeDialogState = makeDialog('d2');
    sandbox.minimizeDialogForAgentTask(taskC);
    sandbox.restoreDialogAfterAgentTask(taskC);
    assert.deepStrictEqual(calls, ['d1:minimize', 'd2:minimize', 'd2:restore'], '還原的是目前的對話框');

    // 對話框已關閉：不出錯
    sandbox.activeDialogState = null;
    sandbox.minimizeDialogForAgentTask(taskC);
    sandbox.restoreDialogAfterAgentTask(taskC);
}

// ---------- 整合點 ----------
const askAISource = section(contentSource, '    async function askAI(', '\n    }\n}\n');
const toggleSource = section(contentSource, "    if (request.action === 'toggle-dialog') {", "    } else if (request.action === 'switch-provider') {");
async function testAgentToggle(agentMode, preference) {
    let minimized = false;
    const task = { id: 1 };
    const execute = (name, args, options = {}) => sandbox.executeToolCall({ name, args }, {
        agentModeEnabled: agentMode, task: sandbox.activeAskTask, ...options
    });
    const sandbox = {
        activeAskTask: task,
        agentMini: { hidden: true },
        agentMiniClose: new EventTarget(),
        overlay: new EventTarget(),
        didDragDialog: false,
        window: { removeEventListener() {} },
        handleAgentMiniViewportResize() {},
        isDialogVisible: true,
        activeDialogState: {
            minimizeForAgentTask() {
                minimized = true;
                sandbox.agentMini.hidden = false;
            },
            restoreMinimized() {
                const wasMinimized = minimized;
                minimized = false;
                return wasMinimized;
            },
            restoreAfterAgentTask() { minimized = false; }
        },
        closeActiveDialog: () => true,
        console: { log() {} },
        sendResponse() {},
        isAskTaskCancelled: () => false,
        throwIfAskTaskCancelled() {},
        isAskTaskCancellationError: () => false,
        isLearnModeEnabled: () => false,
        AskPageToolPolicy: require('../src/lib/tool-policy.js'),
        AskPageToolGovernance: require('../src/lib/tool-governance.js'),
        executeGetPageTextTool: () => ({ success: true }),
        guardActiveDialogHostForPageTool: () => () => {},
        tagAgentSnapshotRefsForMainWorld: () => ({ missingRefs: [], cleanup() {} }),
        document: new EventTarget(),
        awaitWithAskTaskCancellation: async (promise) => promise,
        collectFormFieldDescriptors: () => [],
        resolveFieldDescriptor: ({ field }) => field === 'name'
            ? { descriptor: { fieldType: 'text', element: {}, labels: ['姓名'] } }
            : {},
        setNativeProperty() { assert.strictEqual(minimized, true, '填入欄位前已縮小'); },
        dispatchFieldEvents() {},
        ensureSkillsRuntime: async () => {},
        getActiveProviderConfig: async () => ({ type: 'gemini' }),
        getAgentModeEnabled: async () => agentMode,
        getAgentGlowColor: async () => '',
        AGENT_AUTO_MINIMIZE_STORAGE: 'AGENT_AUTO_MINIMIZE',
        AGENT_GLOW_EFFECT_ENABLED_STORAGE: 'AGENT_GLOW_EFFECT_ENABLED',
        chrome: { runtime: { sendMessage: async () => ({ success: true }) }, storage: { local: { get: async () => ({
            AGENT_AUTO_MINIMIZE: preference, AGENT_GLOW_EFFECT_ENABLED: false
        }) } } },
        async askGemini() {
            assert.strictEqual(minimized, false, '即使是第一次提問，等候模型回應時也要保持展開');
            if (agentMode) {
                assert.ok((await execute('get_page_text', {})).result.success);
                assert.ok((await execute('update_todo', { items: ['規劃'] })).result.success);
                for (const pageAction of [false, undefined, 'true']) {
                    assert.ok((await execute('run_js', { code: 'return document.title', page_action: pageAction })).result.success);
                }
                const blocked = await execute('run_js', { code: 'window.scrollTo(0, 200)', page_action: true }, { governanceMode: 'enforce' });
                assert.ok(blocked.result.data.governance);
                assert.ok(!(await execute('run_js', { code: '', page_action: true })).result.success);
                assert.strictEqual(minimized, false, '讀取、規劃、被阻擋或參數無效的操作都不應縮小');
                assert.ok((await execute('run_js', { code: 'window.scrollTo(0, 200)', page_action: true })).result.success);
                assert.strictEqual(minimized, preference !== false, 'AI 指定操作網頁時才依設定縮小');
            }
            if (minimized) {
                sandbox.toggle();
                assert.strictEqual(minimized, false);
            }
            if (agentMode) {
                sandbox.overlay.dispatchEvent(new Event('click'));
                assert.strictEqual(minimized, true, '點擊空白處保留執行動畫');
                assert.strictEqual(sandbox.agentMini.hidden, false);
                const close = new Event('click');
                sandbox.agentMiniClose.dispatchEvent(close);
                assert.strictEqual(sandbox.agentMini.hidden, true, '叉叉只隱藏動畫');
                assert.strictEqual(minimized, true);
                sandbox.toggle();
                assert.strictEqual(minimized, false, '隱藏動畫後仍能用圖示叫回對話框');
                await execute('run_js', { code: 'window.scrollTo(0, 0)', page_action: true });
                assert.strictEqual(minimized, false, '使用者叫回對話框後，同一任務的後續操作不得再自動縮小');
            }
            sandbox.toggle();
            assert.strictEqual(sandbox.isDialogVisible, agentMode, '只有代理任務會保留對話框');
            assert.strictEqual(minimized, agentMode);
            if (agentMode) {
                assert.strictEqual(sandbox.agentMini.hidden, false, '再次縮小要重新顯示動畫');
                sandbox.toggle();
                assert.strictEqual(minimized, false);
                sandbox.toggle();
                assert.strictEqual(minimized, true);
            }
        }
    };
    vm.createContext(sandbox);
    vm.runInContext(`
        ${section(contentSource, '// 縮小屬於哪個代理任務。', '// 拖曳時把指示器限制在視窗內')}
        ${section(contentSource, 'async function getAgentDisplaySettings()', 'async function getAgentGlowColor()')}
        ${section(contentSource, '    function createToolResult(', '    function formatToolDisplayName(')}
        ${section(contentSource, '    async function executeToolCallUngoverned(', '    function getToolDefinitionsForRequest(')}
        ${section(contentSource, '    function closeDialog() {', '\n    if (activeDialogState && activeDialogState.host === host)')}
        ${section(contentSource, "    overlay.addEventListener('click', (e) => {", '    const escapeKeyListener =')}
        ${section(contentSource, "    agentMiniClose.addEventListener('click'", "    agentMini.addEventListener('click'")}
        ${askAISource}
        }
        function toggle() {
            const request = { action: 'toggle-dialog' };
            ${toggleSource}
            }
        }
    `, sandbox);
    await sandbox.askAI('test', '', null, [], task);
    assert.strictEqual(minimized, false, '手動縮小後任務結束也要還原');

    if (agentMode) {
        // 同一頁的下一個任務重新讀取設定，等到有可操作的欄位才縮小。
        preference = true;
        sandbox.activeDialogState = { ...sandbox.activeDialogState };
        sandbox.activeAskTask = { id: 2 };
        sandbox.askGemini = async () => {
            assert.strictEqual(minimized, false);
            await execute('fill_form_fields', { fields: [{ field: 'missing' }] });
            assert.strictEqual(minimized, false, '找不到欄位時保持展開');
            const filled = await execute('fill_form_fields', { fields: [{ field: 'name', value: '孔子' }] });
            assert.ok(filled.result.success);
            assert.strictEqual(minimized, true, '追問要求填寫表單時也要縮小');
        };
        await sandbox.askAI('next', '', null, [], sandbox.activeAskTask);
        assert.strictEqual(minimized, false, '操作結束後自動還原');

        sandbox.activeAskTask = { id: 3 };
        sandbox.askGemini = async () => {
            await execute('run_js', { code: 'window.scrollBy(0, 10)', page_action: true });
            assert.strictEqual(minimized, true);
            throw new Error('模型回應中斷');
        };
        await assert.rejects(sandbox.askAI('again', '', null, [], sandbox.activeAskTask), /模型回應中斷/);
        assert.strictEqual(minimized, false, '操作後模型回應中斷也要自動還原');
    }
}

Promise.all([testAgentToggle(true, undefined), testAgentToggle(true, false), testAgentToggle(true, true), testAgentToggle(false, true)])
    .then(() => console.log('agent-mini-lifecycle tests passed'))
    .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });

const hostStyles = section(contentSource, 'const DIALOG_HOST_ISOLATION_STYLES = [', '];');
assert.ok(hostStyles.includes("['pointer-events', 'none']"), 'host 蓋滿視窗，縮小後不可攔下網頁點擊');


const screenshotSource = section(contentSource, 'async function captureViewportScreenshot(', 'function getVisibleElementRect(');
assert.ok(screenshotSource.includes('const restoreAgentMini = hideAgentMiniForScreenshot();'));
assert.match(screenshotSource, /finally \{[\s\S]*restoreAgentMini\(\);/, '截圖後一定恢復指示器');

assert.match(contentSource, /activeDialogState\.minimizeForAgentTask = minimizeDialog;\s*activeDialogState\.restoreAfterAgentTask = \(\) => restoreMinimizedDialog\(\);/, '自動還原不帶 focusInput');

// 自動還原時焦點留在網頁：滑鼠移進對話框之前不可淡化，否則使用者看不到結果
const restoreSource = section(contentSource, '    function restoreMinimizedDialog(', '    function endAgentMiniDrag(');
assert.match(restoreSource, /if \(focusInput\) \{\s*input\.focus\(\);\s*\} else \{\s*keepDialogOpaqueUntilHover = true;/);
assert.match(contentSource, /function shouldKeepDialogVisible\(\) \{[\s\S]*?\|\| keepDialogOpaqueUntilHover/);
assert.match(contentSource, /dialog\.addEventListener\('mouseenter', \(\) => \{\s*isPointerInsideDialog = true;\s*keepDialogOpaqueUntilHover = false;/);

// 按下指示器不搶焦點，鍵盤輸入維持在網頁
assert.match(contentSource, /agentMini\.addEventListener\('mousedown', \(event\) => event\.preventDefault\(\)\);/);

// 縮小時 Esc 交還給網頁：圓鈕有焦點時，按鍵隔離層也不可攔下
{
    const sandbox = {
        host: { isConnected: true },
        overlay: { id: 'overlay' },
        agentMini: { id: 'agent-mini' },
        minimized: true,
        isDialogMinimized: () => sandbox.minimized,
        shadowRoot: null
    };
    sandbox.shadowRoot = { activeElement: sandbox.agentMini };
    vm.createContext(sandbox);
    vm.runInContext(`${section(contentSource, '    const resolveDialogKeyTarget = (event) => {', '    dialogKeyIsolation?.setTargetResolver(resolveDialogKeyTarget);')}
globalThis.resolveDialogKeyTarget = resolveDialogKeyTarget;`, sandbox, { filename: 'content.js#key-resolver' });
    const resolveKey = (init) => sandbox.resolveDialogKeyTarget({ target: sandbox.host, ...init });

    assert.strictEqual(resolveKey({ key: 'Escape' }), null, '縮小且圓鈕有焦點：Esc 交給網頁');
    assert.strictEqual(resolveKey({ key: 'Enter' }), sandbox.agentMini, 'Enter 仍轉送給圓鈕，維持鍵盤還原');
    sandbox.minimized = false;
    sandbox.shadowRoot.activeElement = null;
    assert.strictEqual(resolveKey({ key: 'Escape' }), sandbox.overlay, '未縮小時維持原本的攔截行為');
    assert.strictEqual(resolveKey({ key: 'Escape', target: {} }), null, '事件不是來自對話框時不攔截');
}

// 拖曳放開時依目前視窗重新夾回邊界再儲存
const endDragSource = section(contentSource, '    function endAgentMiniDrag() {', "    agentMini.addEventListener('pointerdown'");
assert.ok(
    endDragSource.indexOf('clampAgentMiniPosition(') >= 0
        && endDragSource.indexOf('clampAgentMiniPosition(') < endDragSource.indexOf('setValue(AGENT_MINI_POSITION_STORAGE'),
    '先夾回視窗內再寫入 storage'
);

// quirks mode 由 body 回報視窗尺寸
assert.match(contentSource, /document\.compatMode === 'BackCompat' \? document\.body : document\.documentElement/);

// 重疊的截圖：全部結束後才恢復指示器
{
    const agentMini = { style: { visibility: '' } };
    const sandbox = { AGENT_MINI_ID: 'askpage-agent-mini', getActiveDialogElementById: () => sandbox.mini, mini: agentMini };
    vm.createContext(sandbox);
    vm.runInContext(`${section(contentSource, 'let agentMiniScreenshotHideCount = 0;', 'async function captureViewportScreenshot(')}
globalThis.hideAgentMiniForScreenshot = hideAgentMiniForScreenshot;`, sandbox, { filename: 'content.js#agent-mini-screenshot' });

    const restoreFirst = sandbox.hideAgentMiniForScreenshot();
    const restoreSecond = sandbox.hideAgentMiniForScreenshot();
    assert.strictEqual(agentMini.style.visibility, 'hidden');
    restoreFirst();
    assert.strictEqual(agentMini.style.visibility, 'hidden', '另一張截圖還在進行，維持隱藏');
    restoreFirst();
    assert.strictEqual(agentMini.style.visibility, 'hidden', '同一個還原函式重複呼叫不可提早恢復');
    restoreSecond();
    assert.strictEqual(agentMini.style.visibility, '', '全部截圖結束後恢復顯示');

    // 截圖 A 進行中關閉再重開對話框，新對話框的截圖 B 先結束、A 後結束：兩個指示器都要恢復
    const oldMini = { style: { visibility: '' } };
    const newMini = { style: { visibility: '' } };
    sandbox.mini = oldMini;
    const restoreA = sandbox.hideAgentMiniForScreenshot();
    sandbox.mini = newMini;
    const restoreB = sandbox.hideAgentMiniForScreenshot();
    restoreB();
    assert.strictEqual(newMini.style.visibility, 'hidden', 'A 還在進行，維持隱藏');
    restoreA();
    assert.strictEqual(newMini.style.visibility, '', '最後一張截圖結束時，目前的指示器也要恢復');
    assert.strictEqual(oldMini.style.visibility, '');

    sandbox.mini = null;
    sandbox.hideAgentMiniForScreenshot()();
}

const styleSource = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'style.css'), 'utf8');
assert.match(styleSource, /#gemini-qna-overlay\[data-askpage-minimized="true"\] \{\s*display: none !important;/);
assert.match(styleSource, /#askpage-agent-mini \{[^}]*pointer-events: auto;/, '指示器要自行恢復可點擊');

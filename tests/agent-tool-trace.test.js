'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
const contentScript = fs.readFileSync(path.join(rootDir, 'src', 'content.js'), 'utf8');
const zhTwCatalog = JSON.parse(fs.readFileSync(path.join(rootDir, 'src', '_locales', 'zh_TW', 'messages.json'), 'utf8'));

function sliceSource(startMarker, endMarker) {
    const start = contentScript.indexOf(startMarker);
    assert.notStrictEqual(start, -1, `找不到 ${startMarker}`);
    const end = contentScript.indexOf(endMarker, start);
    assert.notStrictEqual(end, -1, `找不到 ${endMarker}`);
    return contentScript.slice(start, end);
}

const sandbox = {
    getLocalizedText(key, substitutions = {}) {
        const message = zhTwCatalog[key]?.message || key;
        return message.replace(/\$([A-Za-z][A-Za-z0-9_]*)\$/g, (match, name) => substitutions[name] ?? match);
    },
    formatToolDisplayName: (name) => name || '未知工具',
    truncateToolText(value, maxLength = 400) {
        const text = String(value || '');
        return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
    },
    getJsonPreview: (value) => JSON.stringify(value, null, 2),
    renderMarkdown: (markdown) => `<p>${markdown}</p>`
};
vm.createContext(sandbox);
vm.runInContext(`
${sliceSource('function escapeHtml(', 'function getSafeMarkdownCodeLanguageClass(')}
${sliceSource('    const TOOL_TRACE_ICON_PATHS', '    function updateToolTraceMessage(')}
this.buildToolTraceMessage = buildToolTraceMessage;
this.formatToolArgumentsPreview = formatToolArgumentsPreview;
this.buildReasoningTraceHtml = buildReasoningTraceHtml;
`, sandbox);

const { buildToolTraceMessage, formatToolArgumentsPreview, buildReasoningTraceHtml } = sandbox;
const runJsCall = { name: 'run_js', args: { code: 'return document\n    .querySelectorAll(".project").length;' } };

assert.strictEqual(
    formatToolArgumentsPreview(runJsCall.args),
    'return document .querySelectorAll(".project").length;',
    '單一字串參數應直接顯示內容並壓成一行'
);
assert.strictEqual(formatToolArgumentsPreview({ mode: 'text', ref: 'e12' }), 'mode: "text", ref: "e12"');

const pending = buildToolTraceMessage('tool-a-1', runJsCall);
assert.match(pending.renderedHtml, /data-state="pending"/);
assert.match(pending.renderedHtml, /data-askpage-trace-id="tool-a-1"/);
assert.match(pending.renderedHtml, /querySelectorAll\(&quot;\.project&quot;\)/, '執行中應顯示參數預覽');
assert.doesNotMatch(pending.renderedHtml, /askpage-tool-trace-duration/);
assert.strictEqual((pending.renderedHtml.match(/askpage-tool-trace-section/g) || []).length, 1, '執行中只有參數區段');

const success = buildToolTraceMessage('tool-a-1', runJsCall, {
    result: { success: true, message: '已執行 <script>。', data: { count: 12 } },
    durationMs: 412.4
});
assert.match(success.renderedHtml, /data-state="success"/);
assert.match(success.renderedHtml, /已執行 &lt;script&gt;。/, '結果摘要必須跳脫 HTML');
assert.doesNotMatch(success.renderedHtml, /<script>/);
assert.match(success.renderedHtml, /<span class="askpage-tool-trace-duration">412ms<\/span>/);
assert.strictEqual((success.renderedHtml.match(/askpage-tool-trace-section/g) || []).length, 2, '完成後同時有參數與結果區段');

const failure = buildToolTraceMessage('tool-a-2', { name: 'click', args: { ref: 'e48' } }, {
    result: { success: false, message: '' },
    durationMs: 1830
});
assert.match(failure.renderedHtml, /data-state="failure"/);
assert.match(failure.renderedHtml, /失敗/, '失敗但沒有訊息時應顯示失敗');
assert.match(failure.renderedHtml, />1\.8s</);

const stopped = buildToolTraceMessage('tool-a-3', runJsCall, null, 'stopped');
assert.match(stopped.renderedHtml, /data-state="stopped"/);
assert.match(stopped.renderedHtml, /已中止/);

const reasoningHtml = buildReasoningTraceHtml('trace-r-1', '先找出專案清單，\n\n再確認分頁。');
assert.match(reasoningHtml, /^<details class="askpage-tool-trace askpage-reasoning-trace" data-state="reasoning" data-askpage-trace-id="trace-r-1">/, '思考過程預設收合');
assert.match(reasoningHtml, />思考過程</);
assert.match(reasoningHtml, /<span class="askpage-tool-trace-summary">先找出專案清單， 再確認分頁。<\/span>/, '摘要壓成一行');
assert.match(reasoningHtml, /<div class="askpage-reasoning-trace-body"><p>先找出專案清單，/, '展開區保留完整的 Markdown 內容');

const reporterSource = sliceSource('    function createExecutionTraceReporter()', '    function logAgentExecutionCompletion(');
const reportToolResultsSource = reporterSource.slice(reporterSource.indexOf('reportToolResults('), reporterSource.indexOf('reportUsage('));
assert.match(reportToolResultsSource, /updateToolTraceMessage\(entry, toolResult\)/, '工具結果應就地更新同一列');
assert.doesNotMatch(reportToolResultsSource, /appendAgentTraceMessage/, '工具結果不可再另外新增一則訊息');
assert.match(reporterSource, /pendingToolTraces\.splice\(0\)\.forEach\(\(entry\) => \{[\s\S]*?updateToolTraceMessage\(entry, null, 'stopped'\)/);

const executeToolCallsSource = sliceSource('    async function executeToolCalls(', '    function getAssistantMessageText(');
assert.match(executeToolCallsSource, /durationMs: performance\.now\(\) - startedAt/);
assert.match(executeToolCallsSource, /results\.push\(timedToolResult\);\s*onToolResult\(timedToolResult\);/, '每個工具完成就要回報結果');
assert.strictEqual(
    (contentScript.match(/\(toolResult\) => onTrace\(\{ type: 'tool-result', round, toolResults: \[toolResult\] \}\)/g) || []).length,
    3,
    '三個 tool loop 都要逐一回報工具結果'
);
assert.doesNotMatch(contentScript, /onTrace\(\{ type: 'tool-result', round, toolResults \}\)/, '不可等整批工具結束才回報');
assert.match(reporterSource, /reportToolCalls\(toolCalls\) \{[\s\S]*?finishStreamedReasoning\(\);/, '每輪工具呼叫前要結束這一輪的思考列');
assert.match(reporterSource, /reportCompletion\(message\) \{\s*finishStreamedReasoning\(\);/);
assert.match(reporterSource, /allGroups\.forEach\(\(group\) => sealGroup\(group\)\);/);

assert.match(contentScript, /if \(!useTools \|\| round === 0\) \{/, '第二輪起不再顯示規劃狀態');
assert.match(contentScript, /if \(!enableTools \|\| round === 0\) \{/);
assert.doesNotMatch(contentScript, /previousToolSummary|statusPlanningNextStep/);

const dialogGuardSource = sliceSource('function guardActiveDialogHostForPageTool()', 'async function getDialogStylesText()');
assert.doesNotMatch(dialogGuardSource, /removeChild/, 'run_js 執行期間不可把對話框移出 DOM，否則會閃爍且捲動位置歸零');
assert.match(
    dialogGuardSource,
    /const isHostMisplaced = !host\.isConnected \|\| host\.parentNode !== parent;\s*if \(isHostMisplaced && activeDialogState\?\.host === host\)/,
    'host 被移除或被搬到其他父元素時要放回原位，但使用者已關閉的對話框不可被放回頁面'
);
assert.match(
    contentScript,
    /const shadowRoot = host\.attachShadow\(\{ mode: 'closed' \}\);/,
    '對話框必須使用 closed shadow root，主世界的 run_js 與頁面腳本才無法讀取或竄改對話內容'
);
assert.doesNotMatch(contentScript, /attachShadow\(\{ mode: 'open' \}\)/);
assert.doesNotMatch(
    sliceSource('function getActiveDialogShadowRoot()', 'function getActiveDialogElementById('),
    /host\?\.shadowRoot/,
    'closed shadow root 無法從 host.shadowRoot 取得，只能使用保留的參照'
);

// 以真正的 createExecutionTraceReporter() 模擬執行流程。訊息區以假物件代替：依 data-askpage-trace-group-id
// 查到的群組列會記錄每次重畫，藉此確認重畫的是「目前」的對話框，而不是舊的 DOM 參照。
// 外層 .askpage-trace-group 與內層每一個 .askpage-tool-trace 各自保留自己的 open 狀態；
// 重畫時重新建立內層狀態物件（預設為 false），驗證 renderTraceGroupMessage 是否還原原本展開的列。
function createFakeMessages() {
    const renders = [];
    const groups = new Map();
    const getGroupRow = (groupId) => {
        if (!groups.has(groupId)) {
            const innerMap = new Map();
            const getInner = (traceId) => {
                if (!innerMap.has(traceId)) {
                    const item = {
                        _attrs: { 'data-askpage-trace-id': traceId },
                        open: false,
                        getAttribute: (name) => item._attrs[name] || ''
                    };
                    innerMap.set(traceId, item);
                }
                return innerMap.get(traceId);
            };
            const groupDetails = {
                open: false,
                querySelectorAll(selector) {
                    if (!selector.includes('askpage-tool-trace')) {
                        return [];
                    }
                    return [...innerMap.values()];
                }
            };
            const row = {
                groupId,
                renders,
                groupDetails,
                innerMap,
                getInner,
                querySelector(selector) {
                    if (selector === '.askpage-trace-group') {
                        return groupDetails;
                    }
                    const innerId = selector.match(/data-askpage-trace-id="([^"]+)"/)?.[1];
                    return innerId ? getInner(innerId) : null;
                }
            };
            groups.set(groupId, row);
        }
        return groups.get(groupId);
    };
    return {
        renders,
        getGroupRow,
        querySelector(selector) {
            const groupId = selector.match(/data-askpage-trace-group-id="([^"]+)"/)?.[1];
            return groupId ? { closest: () => getGroupRow(groupId) } : null;
        }
    };
}

const history = [];
const pendingFrames = new Map();
let activeMessages = null;
const traceSandbox = {
    ...sandbox,
    performance,
    conversationHistory: history,
    messagesEl: null,
    containsLocalizedMessageTemplate: () => false,
    isCompletionTraceMessage: (text) => text.startsWith('✅'),
    createApiTokenUsageAccumulator: () => ({}),
    cloneApiTokenUsageAccumulator: () => ({}),
    getActiveMessagesElement: () => activeMessages,
    scrollActiveMessagesToBottom() {},
    requestAnimationFrame(callback) {
        const frameId = pendingFrames.size + 1;
        pendingFrames.set(frameId, callback);
        return frameId;
    },
    cancelAnimationFrame(frameId) {
        pendingFrames.delete(frameId);
    },
    renderAssistantMessageElement(element, text, options = {}) {
        element.renders.push({ groupId: element.groupId, text, renderedHtml: options.renderedHtml || '' });
        element.groupDetails.open = false;
        const innerIds = [...String(options.renderedHtml || '').matchAll(/data-askpage-trace-id="([^"]+)"/g)].map((m) => m[1]);
        innerIds.forEach((traceId) => {
            element.getInner(traceId).open = false;
        });
    },
    appendMessage() {},
    scheduleConversationPersist() {},
    addConversationTurn(role, content, displayContent, options = {}) {
        history.push({ role, content, displayContent, ...options });
    }
};
traceSandbox.appendPersistentMessage = (role, text, options = {}, historyOptions = {}) => {
    traceSandbox.addConversationTurn(role, text, text, { ...historyOptions, extraClassName: options.extraClassName });
};
const flushFrames = () => {
    const callbacks = [...pendingFrames.values()];
    pendingFrames.clear();
    callbacks.forEach((callback) => callback());
};
const traceKinds = () => history.map((turn) => turn.extraClassName?.match(/askpage-agent-trace-(\w+)$/)?.[1] || turn.content);
vm.createContext(traceSandbox);
vm.runInContext(`
${sliceSource('function escapeHtml(', 'function getSafeMarkdownCodeLanguageClass(')}
${sliceSource('    function appendAgentTraceMessage(', '    function formatElapsedDuration(')}
${sliceSource('    function formatConversationStyleStatus(', '    const TOOL_TRACE_ICON_PATHS')}
${sliceSource('    const TOOL_TRACE_ICON_PATHS', '    function createExecutionTraceReporter(')}
${sliceSource('    function createExecutionTraceReporter()', '    function logAgentExecutionCompletion(')}
this.createExecutionTraceReporter = createExecutionTraceReporter;
`, traceSandbox);

// 情境一：狀態、思考與工具全程收在預設隱藏的單一執行過程折疊區；兩輪相同思考內容都要各自保留。
const reporter = traceSandbox.createExecutionTraceReporter();
reporter.reportStatus('正在請 Google 規劃任務...');
reporter.reportReasoningDelta('先計算專案數量');
reporter.reportReasoning(['先計算專案數量']);
reporter.reportToolCalls([{ id: 'c1', name: 'run_js', args: { code: 'return 12' } }]);
reporter.reportToolResults([{ id: 'c1', name: 'run_js', result: { success: true, message: '已執行。' }, durationMs: 5 }]);
reporter.reportReasoningDelta('先計算專案數量');
traceSandbox.addConversationTurn('assistant', '共有 12 個專案。', '共有 12 個專案。');
reporter.reportCompletion('頁問已經打完收工');

assert.deepStrictEqual(
    traceKinds(),
    ['group', '共有 12 個專案。', 'completion'],
    '執行過程應收進單一群組，排在最終回答之前，底部保留完成列'
);
assert.match(history[0].renderedHtml, /^<details class="askpage-trace-group" data-state="done"/, '完成後執行過程群組應標記為 done');
assert.doesNotMatch(history[0].renderedHtml, /^<details class="askpage-trace-group"[^>]*\bopen\b/, '執行過程群組預設必須為收合狀態');
assert.strictEqual((history[0].renderedHtml.match(/askpage-trace-group-entry-reasoning/g) || []).length, 2, '兩輪相同思考應各自保留於群組內');
assert.match(history[0].renderedHtml, /data-state="success"/, '工具列在收到結果後應就地改寫群組內的項目');

// 情境二：思考串流途中關閉再開啟對話框，後續內容要畫到新對話框中的同一個群組，對話紀錄也要是最新內容。
history.length = 0;
const firstDialog = createFakeMessages();
activeMessages = firstDialog;
const streamingReporter = traceSandbox.createExecutionTraceReporter();
streamingReporter.reportReasoningDelta('第一段');
flushFrames();
const reopenedDialog = createFakeMessages();
activeMessages = reopenedDialog;
streamingReporter.reportReasoningDelta('，第二段');
flushFrames();
assert.ok(firstDialog.renders.every((render) => !render.renderedHtml.includes('第二段')), '不可再畫到已關閉的舊對話框');
assert.match(reopenedDialog.renders.at(-1)?.renderedHtml || '', /第一段，第二段/, '重新開啟後的群組應繼續更新思考內容');
assert.match(history[0].renderedHtml, /第一段，第二段/, '對話紀錄要隨串流保持最新');
assert.doesNotMatch(history[0].renderedHtml, /^<details class="askpage-trace-group"[^>]*\bopen\b/, '執行中群組預設亦應保持收合');

// 情境三：同一批工具中途取消，已完成的工具保留結果，未完成的標為已中止，且群組封閉為 done。
history.length = 0;
activeMessages = null;
const cancelledReporter = traceSandbox.createExecutionTraceReporter();
cancelledReporter.reportToolCalls([
    { id: 'c1', name: 'read_page', args: { mode: 'text' } },
    { id: 'c2', name: 'run_js', args: { code: 'await new Promise(() => {})' } }
]);
assert.match(history[0].renderedHtml, /0\/2 筆工具結果/);
cancelledReporter.reportToolResults([{ id: 'c1', name: 'read_page', result: { success: true, message: '已讀取。' }, durationMs: 8 }]);
cancelledReporter.reportCompletion('頁問提早收工');
assert.strictEqual(history.length, 2);
assert.match(history[0].renderedHtml, /^<details class="askpage-trace-group" data-state="done"/);
assert.match(history[0].renderedHtml, /data-state="success"/, '已完成的工具不可被標為已中止');
assert.match(history[0].renderedHtml, /data-state="stopped"/, '未完成的工具應標為已中止');
assert.match(history[0].renderedHtml, /1\/2 筆工具結果/, '中止時應區分模型請求數與已回報結果數');
assert.deepStrictEqual({ ...cancelledReporter.getStats().toolStats }, { rounds: 1, queued: 2, results: 1, duplicates: 0 });

// 最後的統計不受除錯事件保留上限影響。失敗也算有結果，略過的重複搜尋不算。
const searchReporter = traceSandbox.createExecutionTraceReporter();
searchReporter.reportToolCalls([{ name: 'web_search' }, { name: 'web_search' }]);
searchReporter.reportToolResults([
    { name: 'web_search', result: { success: true } },
    { name: 'web_search', skippedDuplicate: true, result: { success: true, data: { duplicateOf: 'c1' } } }
]);
searchReporter.reportToolCalls([{ name: 'web_search' }]);
searchReporter.reportToolResults([{ name: 'web_search', result: { success: false } }]);
assert.deepStrictEqual({ ...searchReporter.getStats().toolStats }, { rounds: 2, queued: 3, results: 2, duplicates: 1 });
assert.match(history.at(-1).renderedHtml, /2\/3 筆工具結果.*略過 1 筆重複搜尋/);

// 情境四：使用者手動展開外層「執行過程」群組與內層思考／工具列後，串流思考與工具結果重畫仍維持展開。
history.length = 0;
const expandDialog = createFakeMessages();
activeMessages = expandDialog;
const expandReporter = traceSandbox.createExecutionTraceReporter();
expandReporter.reportReasoningDelta('先想一下');
flushFrames();
const groupId = history[0].renderedHtml.match(/data-askpage-trace-group-id="([^"]+)"/)[1];
const reasoningTraceId = history[0].renderedHtml.match(/data-askpage-trace-id="([^"]+)"/)[1];
expandDialog.getGroupRow(groupId).groupDetails.open = true;
expandDialog.getGroupRow(groupId).getInner(reasoningTraceId).open = true;
expandReporter.reportReasoningDelta('，再動手');
flushFrames();
assert.strictEqual(expandDialog.getGroupRow(groupId).groupDetails.open, true, '串流重畫後外層執行過程群組仍要維持展開');
assert.strictEqual(expandDialog.getGroupRow(groupId).getInner(reasoningTraceId).open, true, '串流重畫後內層思考列仍要維持展開');

expandReporter.reportToolCalls([{ id: 'c1', name: 'run_js', args: { code: 'return 1' } }]);
const toolTraceId = [...history[0].renderedHtml.matchAll(/data-askpage-trace-id="([^"]+)"/g)][1][1];
expandDialog.getGroupRow(groupId).getInner(toolTraceId).open = true;
expandReporter.reportToolResults([{ id: 'c1', name: 'run_js', result: { success: true, message: '完成' }, durationMs: 3 }]);
assert.strictEqual(expandDialog.getGroupRow(groupId).groupDetails.open, true, '工具結果更新後外層群組仍維持展開');
assert.strictEqual(expandDialog.getGroupRow(groupId).getInner(toolTraceId).open, true, '工具結果更新後內層工具列仍維持展開');
assert.strictEqual(expandDialog.getGroupRow(groupId).getInner('never-opened').open, false);

// 情境五：工具回合中間發言或 Steer 訊息會將執行過程切分成前後兩段獨立折疊群組。
history.length = 0;
activeMessages = null;
const splitReporter = traceSandbox.createExecutionTraceReporter();
splitReporter.reportToolCalls([{ id: 's1', name: 'read_page', args: { mode: 'text' } }]);
splitReporter.reportToolResults([{ id: 's1', name: 'read_page', result: { success: true, message: 'ok' }, durationMs: 4 }]);
splitReporter.sealActiveGroup();
traceSandbox.addConversationTurn('assistant', '我先讀取了頁面，接著整理清單。', '我先讀取了頁面，接著整理清單。', { includeInModelContext: false });
splitReporter.reportToolCalls([{ id: 's2', name: 'click', args: { ref: 'e2' } }]);
splitReporter.reportToolResults([{ id: 's2', name: 'click', result: { success: true, message: 'clicked' }, durationMs: 6 }]);
traceSandbox.addConversationTurn('assistant', '這是最終總結報告。', '這是最終總結報告。');
splitReporter.reportCompletion('頁問已經打完收工');
assert.deepStrictEqual(
    traceKinds(),
    ['group', '我先讀取了頁面，接著整理清單。', 'group', '這是最終總結報告。', 'completion'],
    '中間回應前後的執行過程應各自成組並依時間順序排列'
);
assert.match(history[0].renderedHtml, /data-state="done"/);
assert.match(history[2].renderedHtml, /data-state="done"/);

console.log('agent-tool-trace: ok');

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
const contentScript = fs.readFileSync(path.join(rootDir, 'src', 'content.js'), 'utf8');
const styleSheet = fs.readFileSync(path.join(rootDir, 'src', 'style.css'), 'utf8');
const zhTwCatalog = JSON.parse(fs.readFileSync(path.join(rootDir, 'src', '_locales', 'zh_TW', 'messages.json'), 'utf8'));
const agentProgress = require('../src/lib/agent-progress.js');
const anthropicToolsModule = require('../src/lib/anthropic-tools.js');

function sliceSource(startMarker, endMarker) {
    const start = contentScript.indexOf(startMarker);
    assert.notStrictEqual(start, -1, `找不到 ${startMarker}`);
    const end = contentScript.indexOf(endMarker, start);
    assert.notStrictEqual(end, -1, `找不到 ${endMarker}`);
    return contentScript.slice(start, end);
}

function createFakeClassList() {
    const classes = new Set();
    return {
        add(...names) { names.forEach((n) => n && classes.add(n)); },
        remove(...names) { names.forEach((n) => classes.delete(n)); },
        toggle(name, force) {
            const next = force === undefined ? !classes.has(name) : Boolean(force);
            if (next) { classes.add(name); } else { classes.delete(name); }
            return next;
        },
        contains(name) { return classes.has(name); }
    };
}

function getLocalizedText(key, substitutions = {}) {
    const message = zhTwCatalog[key]?.message || key;
    return message.replace(/\$([A-Za-z][A-Za-z0-9_]*)\$/g, (match, name) => substitutions[name] ?? match);
}

// ============================================================================
// 1. agent-progress.js 純邏輯單元測試
// ============================================================================
{
    const {
        TODO_TOOL_NAME,
        TODO_STATUS,
        normalizeTodoItems,
        computeTodoSummary,
        finalizeTodoItemsOnTaskEnd,
        findTodoScrollTargetIndex,
        computeTodoScrollTop,
        createSteerBuffer,
        buildSteerPromptPayload,
        buildSkippedBySteerToolResult,
        buildUpdateTodoToolDefinition
    } = agentProgress;

    const toolDef = buildUpdateTodoToolDefinition();
    assert.strictEqual(toolDef.name, TODO_TOOL_NAME);
    assert.deepStrictEqual(toolDef.parameters.required, ['items']);

    // 正規化：容錯別名、多餘空白、同時最多一項 in_progress、過濾空白項目
    const normalized = normalizeTodoItems([
        { title: '  確認\n頁面上   的表格  ', status: 'done' },
        { text: '讀取資料並整理重點', status: 'active' },
        { label: '填入表單欄位', status: 'in_progress' },
        { content: '略過這項', status: 'cancelled' },
        { title: '   ', status: 'pending' },
        null
    ]);
    assert.strictEqual(normalized.length, 4);
    assert.strictEqual(normalized[0].status, TODO_STATUS.COMPLETED);
    assert.strictEqual(normalized[0].title, '確認 頁面上 的表格');
    assert.strictEqual(normalized[1].status, TODO_STATUS.IN_PROGRESS);
    assert.strictEqual(normalized[2].status, TODO_STATUS.PENDING, '同一時刻只保留第一項 in_progress');
    assert.strictEqual(normalized[3].status, TODO_STATUS.SKIPPED);
    assert.strictEqual(normalized[0].id, 'todo-1');

    // 進度統計：排除 skipped，計算百分比與目前步驟
    const summary = computeTodoSummary(normalized, 'running');
    assert.strictEqual(summary.total, 3);
    assert.strictEqual(summary.completed, 1);
    assert.strictEqual(summary.skipped, 1);
    assert.strictEqual(summary.percent, 33);
    assert.strictEqual(summary.currentItem.title, '讀取資料並整理重點');

    // 任務結束收尾：completed 將進行中轉為 completed；stopped 將進行中轉為 stopped
    const completedFinal = finalizeTodoItemsOnTaskEnd(normalized, 'completed');
    assert.strictEqual(completedFinal[1].status, TODO_STATUS.COMPLETED);
    const stoppedFinal = finalizeTodoItemsOnTaskEnd(normalized, 'stopped');
    assert.strictEqual(stoppedFinal[1].status, TODO_STATUS.STOPPED);

    // Steer buffer FIFO 與 payload 組裝
    const buffer = createSteerBuffer();
    assert.strictEqual(buffer.hasPending(), false);
    assert.strictEqual(buffer.enqueue({ question: '   ' }), 0);
    buffer.enqueue({
        question: '改用英文摘要',
        screenshotDataUrl: 'data:image/png;base64,AAA',
        inputImageDataUrls: ['data:image/png;base64,IMG1']
    });
    buffer.enqueue({
        question: '並且列出三個重點',
        screenshotDataUrl: 'data:image/png;base64,BBB',
        inputImageDataUrls: ['data:image/png;base64,IMG2']
    });
    assert.strictEqual(buffer.hasPending(), true);
    assert.strictEqual(buffer.peekCount(), 2);

    const drained = buffer.drain();
    assert.strictEqual(drained.length, 2);
    assert.strictEqual(buffer.hasPending(), false);

    const agentPayload = buildSteerPromptPayload(drained[0], { agentModeEnabled: true, hasTodoList: true });
    assert.match(agentPayload.text, /\[User steering update/);
    assert.match(agentPayload.text, /改用英文摘要/);
    assert.match(agentPayload.text, /update_todo/);
    assert.strictEqual(agentPayload.screenshotDataUrl, 'data:image/png;base64,AAA');
    assert.deepStrictEqual(agentPayload.inputImageDataUrls, ['data:image/png;base64,IMG1']);

    const inquiryPayload = buildSteerPromptPayload(drained[0], { agentModeEnabled: false, hasTodoList: false });
    assert.doesNotMatch(inquiryPayload.text, /update_todo/, '詢問模式不應要求呼叫 update_todo');

    const skippedResult = buildSkippedBySteerToolResult({ id: 'call_2', name: 'click' });
    assert.strictEqual(skippedResult.id, 'call_2');
    assert.strictEqual(skippedResult.skippedBySteer, true);
    assert.strictEqual(skippedResult.result.skipped, true);

    // 捲動目標優先順序：in_progress > stopped > pending (running) > 最後一項 completed (running) > completed phase (-1)
    assert.strictEqual(findTodoScrollTargetIndex([], 'running'), -1);
    assert.strictEqual(findTodoScrollTargetIndex([
        { title: '1', status: TODO_STATUS.COMPLETED },
        { title: '2', status: TODO_STATUS.IN_PROGRESS },
        { title: '3', status: TODO_STATUS.PENDING }
    ], 'running'), 1);
    assert.strictEqual(findTodoScrollTargetIndex([
        { title: '1', status: TODO_STATUS.COMPLETED },
        { title: '2', status: TODO_STATUS.STOPPED },
        { title: '3', status: TODO_STATUS.PENDING }
    ], 'stopped'), 1);
    assert.strictEqual(findTodoScrollTargetIndex([
        { title: '1', status: TODO_STATUS.COMPLETED },
        { title: '2', status: TODO_STATUS.PENDING }
    ], 'running'), 1);
    assert.strictEqual(findTodoScrollTargetIndex([
        { title: '1', status: TODO_STATUS.COMPLETED },
        { title: '2', status: TODO_STATUS.COMPLETED },
        { title: '3', status: TODO_STATUS.COMPLETED }
    ], 'running'), 2);
    assert.strictEqual(findTodoScrollTargetIndex([
        { title: '1', status: TODO_STATUS.COMPLETED },
        { title: '2', status: TODO_STATUS.COMPLETED }
    ], 'completed'), -1);

    // 捲動位置置中與邊界夾限
    assert.strictEqual(computeTodoScrollTop({ itemTop: 60, itemHeight: 28, containerHeight: 176, scrollHeight: 160 }), 0);
    assert.strictEqual(computeTodoScrollTop({ itemTop: 0, itemHeight: 28, containerHeight: 176, scrollHeight: 284 }), 0);
    assert.strictEqual(computeTodoScrollTop({ itemTop: 192, itemHeight: 28, containerHeight: 176, scrollHeight: 284 }), 108);
    assert.strictEqual(computeTodoScrollTop({ itemTop: 120, itemHeight: 28, containerHeight: 176, scrollHeight: 400 }), 46);
    assert.strictEqual(computeTodoScrollTop({ itemTop: 120, itemHeight: 220, containerHeight: 176, scrollHeight: 400 }), 120);
}

// ============================================================================
// 2. 送出 / 停止 / 引導 三態按鈕切換測試
// ============================================================================
{
    const btnSandbox = {
        console,
        ASK_TASK_STOP_BUTTON_CLASS: 'askpage-submit-stop',
        ASK_TASK_STEER_BUTTON_CLASS: 'askpage-submit-steer',
        activeAskTask: null,
        inputValue: '',
        getLocalizedText,
        getActiveDialogElementById(id) {
            if (id === 'gemini-qna-input') {
                return { value: btnSandbox.inputValue };
            }
            return null;
        }
    };
    vm.createContext(btnSandbox);
    vm.runInContext(`
    ${sliceSource('function getActiveAskTaskButtonMode(', 'function refreshClearConversationButton(')}
    this.getActiveAskTaskButtonMode = getActiveAskTaskButtonMode;
    this.setAskTaskButtonState = setAskTaskButtonState;
    `, btnSandbox, { filename: 'content.js' });

    const fakeBtn = {
        classList: createFakeClassList(),
        title: '',
        dataset: {},
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; }
    };

    assert.strictEqual(btnSandbox.getActiveAskTaskButtonMode(), 'idle');
    btnSandbox.setAskTaskButtonState(fakeBtn, btnSandbox.getActiveAskTaskButtonMode());
    assert.strictEqual(fakeBtn.dataset.askpageTaskState, 'idle');
    assert.strictEqual(fakeBtn.classList.contains('askpage-submit-stop'), false);
    assert.strictEqual(fakeBtn.classList.contains('askpage-submit-steer'), false);

    btnSandbox.activeAskTask = { id: 1 };
    btnSandbox.inputValue = '   ';
    assert.strictEqual(btnSandbox.getActiveAskTaskButtonMode(), 'running');
    btnSandbox.setAskTaskButtonState(fakeBtn, btnSandbox.getActiveAskTaskButtonMode());
    assert.strictEqual(fakeBtn.dataset.askpageTaskState, 'running');
    assert.strictEqual(fakeBtn.classList.contains('askpage-submit-stop'), true);
    assert.strictEqual(fakeBtn.classList.contains('askpage-submit-steer'), false);
    assert.strictEqual(fakeBtn.attrs['aria-busy'], 'true');

    btnSandbox.inputValue = '改查第二個分頁';
    assert.strictEqual(btnSandbox.getActiveAskTaskButtonMode(), 'steer');
    btnSandbox.setAskTaskButtonState(fakeBtn, btnSandbox.getActiveAskTaskButtonMode());
    assert.strictEqual(fakeBtn.dataset.askpageTaskState, 'steer');
    assert.strictEqual(fakeBtn.classList.contains('askpage-submit-stop'), false);
    assert.strictEqual(fakeBtn.classList.contains('askpage-submit-steer'), true);
    assert.strictEqual(fakeBtn.title, '送出引導');
    assert.strictEqual(fakeBtn.attrs['aria-busy'], 'false');
}

// ============================================================================
// 3. update_todo 靜默軌跡、skippedBySteer 顯示與 ToolSummary 過濾測試
// ============================================================================
{
    const history = [];
    const traceSandbox = {
        console,
        performance,
        conversationHistory: history,
        messagesEl: null,
        getLocalizedText,
        formatToolDisplayName: (name) => name || '未知工具',
        truncateToolText: (v, max = 400) => String(v || '').slice(0, max),
        getJsonPreview: (v) => JSON.stringify(v, null, 2),
        renderMarkdown: (md) => `<p>${md}</p>`,
        containsLocalizedMessageTemplate: () => false,
        isCompletionTraceMessage: (text) => text.startsWith('✅'),
        createApiTokenUsageAccumulator: () => ({}),
        getActiveMessagesElement: () => null,
        scrollActiveMessagesToBottom() {},
        requestAnimationFrame: () => 1,
        cancelAnimationFrame() {},
        renderAssistantMessageElement() {},
        appendMessage() {},
        scheduleConversationPersist() {},
        addConversationTurn(role, content, displayContent, options = {}) {
            const turn = { role, content, displayContent, ...options };
            history.push(turn);
            return turn;
        }
    };
    traceSandbox.appendPersistentMessage = (role, text, options = {}, historyOptions = {}) => {
        traceSandbox.addConversationTurn(role, text, text, { ...historyOptions, extraClassName: options.extraClassName });
    };
    vm.createContext(traceSandbox);
    vm.runInContext(`
    ${sliceSource('function escapeHtml(', 'function getSafeMarkdownCodeLanguageClass(')}
    ${sliceSource('const TOOL_SUMMARY_MAX_ENTRIES = 12;', 'function buildTextProviderTurnMessage(')}
    ${sliceSource('    function appendAgentTraceMessage(', '    function formatElapsedDuration(')}
    ${sliceSource('    function formatConversationStyleStatus(', '    const TOOL_TRACE_ICON_PATHS')}
    ${sliceSource('    const TOOL_TRACE_ICON_PATHS', '    function createExecutionTraceReporter(')}
    ${sliceSource('    function createExecutionTraceReporter()', '    function logAgentExecutionCompletion(')}
    this.createExecutionTraceReporter = createExecutionTraceReporter;
    this.buildToolExecutionSummary = buildToolExecutionSummary;
    `, traceSandbox, { filename: 'content.js' });

    const reporter = traceSandbox.createExecutionTraceReporter();
    reporter.reportToolCalls([
        { id: 't1', name: 'update_todo', args: { items: [{ title: '步驟一', status: 'in_progress' }] } },
        { id: 't2', name: 'read_page', args: { mode: 'text' } },
        { id: 't3', name: 'click', args: { ref: 'e5' } }
    ]);
    // 只有 read_page 與 click 進入「執行過程」群組，update_todo 完全靜默
    assert.strictEqual(history.length, 1, '非 update_todo 工具應集中在單一折疊執行過程群組中');
    assert.doesNotMatch(history[0].renderedHtml, /update_todo/);
    assert.match(history[0].renderedHtml, /read_page/);
    assert.match(history[0].renderedHtml, /click/);

    reporter.reportToolResults([
        { id: 't1', name: 'update_todo', durationMs: 2, result: { success: true, message: 'ok' } },
        { id: 't2', name: 'read_page', durationMs: 10, result: { success: true, message: '已讀取' } },
        agentProgress.buildSkippedBySteerToolResult({ id: 't3', name: 'click' })
    ]);
    assert.match(history[0].renderedHtml, /data-state="success"/);
    assert.match(history[0].renderedHtml, /data-state="stopped"/);
    assert.match(history[0].renderedHtml, /已因新引導跳過/);

    const summary = traceSandbox.buildToolExecutionSummary([
        { name: 'update_todo', result: { success: true, message: 'ok' } },
        { name: 'read_page', result: { success: true, message: '已讀取' } },
        agentProgress.buildSkippedBySteerToolResult({ id: 't3', name: 'click' })
    ]);
    assert.match(summary, /read_page: success/);
    assert.doesNotMatch(summary, /update_todo/);
    assert.doesNotMatch(summary, /click/);
}

// ============================================================================
// 4. executeToolCalls + 三大工具迴圈 Steer 柔和邊界整合測試
// ============================================================================
(async () => {
    const plain = (v) => JSON.parse(JSON.stringify(v));

    // 4a. OpenAI-style loop：工具批次途中 Steer + 非工具回覆後 Steer
    {
        const steerBuffer = agentProgress.createSteerBuffer();
        const task = { id: 10, steerBuffer, cancelRequested: false };
        const executedCalls = [];
        const loopRequests = [];
        const intermediateAnswers = [];

        const sandbox = {
            console: { log() {}, warn() {}, error() {}, debug() {} },
            performance,
            DEFAULT_OPENAI_STYLE_MAX_OUTPUT_TOKENS: 32768,
            AskPageAgentProgress: agentProgress,
            AskPageAnthropicTools: anthropicToolsModule,
            agentTodoState: { items: [] },
            getLocalizedText,
            getToolCallMaxRounds: async () => 8,
            loadAgentToolOutputLimits: async () => {},
            throwIfAskTaskCancelled() {},
            formatRoundStatus: (r, msg) => msg,
            formatToolDisplayName: (n) => n,
            formatToolNameList: (names) => names.join(', '),
            parseToolArguments: (raw) => JSON.parse(raw || '{}'),
            getModelToolResultText: (result) => JSON.stringify(result),
            buildTextProviderUserContent: (q, screenshot, images) => images?.length ? { q, images: images.slice(0, 4) } : q,
            normalizeInputImageDataUrls: (arr) => Array.isArray(arr) ? arr : [],
            getImageMimeTypeFromDataUrl: () => 'image/png',
            getOpenAIPrimaryChoice: (res) => res.choices[0],
            getOpenAIFinishReason: (c) => c.finish_reason || 'stop',
            getOpenAIRefusalText: () => '',
            getOpenAIReasoningSummaries: () => [],
            isOpenAIStyleRetriableEmptyResponse: () => false,
            planOpenAIStyleEmptyResponseRetry: () => 'retry-empty',
            buildOpenAIStyleEmptyResponseMessage: () => 'empty',
            isLikelyToolUnsupportedError: () => false,
            sendRequestWithPromptCacheKeyFallback: async (sendFn, body) => await sendFn(body),
            createToolResult: (success, message, data = {}) => ({ success, message, data }),
            flushConversationPersist: async () => {},
            executeToolCall: async (toolCall) => {
                executedCalls.push(toolCall.name);
                if (toolCall.name === 'read_page') {
                    // 在第一個工具執行期間送入 Steer，第二個工具 (click) 必須被跳過！
                    steerBuffer.enqueue({ question: '不要點送出，改只列出欄位', turn: { id: 'steer-1' } });
                }
                return { id: toolCall.id, name: toolCall.name, result: { success: true, message: `ran ${toolCall.name}` } };
            },
            globalThis: null
        };
        sandbox.globalThis = sandbox;
        vm.createContext(sandbox);
        vm.runInContext(`
        ${sliceSource('const TOOL_SUMMARY_MAX_ENTRIES = 12;', 'function buildTextProviderTurnMessage(')}
        ${sliceSource('    async function executeToolCalls(', '    function getAssistantMessageText(')}
        ${sliceSource('    function getAssistantMessageText(', '    function toResponsesMessageContent(')}
        ${sliceSource('    function formatRoundStatus(', '    async function runGeminiToolLoop(')}
        this.runOpenAIStyleToolLoop = runOpenAIStyleToolLoop;
        `, sandbox, { filename: 'content.js' });

        const responses = [
            // Round 0: 回傳兩個工具，第 1 個執行時送入 Steer -> 第 2 個被跳過
            {
                choices: [{
                    message: {
                        role: 'assistant',
                        tool_calls: [
                            { id: 'c1', function: { name: 'read_page', arguments: '{}' } },
                            { id: 'c2', function: { name: 'click', arguments: '{"ref":"e1"}' } }
                        ]
                    }
                }]
            },
            // Round 1: 回傳純文字回覆，但在這輪進行中又收到一個非工具階段的 Steer
            {
                choices: [{
                    message: { role: 'assistant', content: '欄位已整理完畢。' }
                }]
            },
            // Round 2: 回覆新的 Steer 後收工
            {
                choices: [{
                    message: { role: 'assistant', content: '已補充英文版欄位名稱。' }
                }]
            }
        ];

        const result = await sandbox.runOpenAIStyleToolLoop({
            providerLabel: 'OpenAI',
            initialMessages: [{ role: 'user', content: '填寫表單並送出' }],
            task,
            toolContext: { agentModeEnabled: true },
            buildRequestBody: (msgs) => {
                loopRequests.push(plain(msgs));
                return { messages: msgs };
            },
            sendRequest: async () => {
                const res = responses.shift();
                if (responses.length === 1) {
                    // 在 Round 1 回應送達前模擬使用者在模型回覆期間輸入第二個 Steer
                    steerBuffer.enqueue({ question: '請順便附英文欄位名稱', inputImageDataUrls: ['a', 'b', 'c', 'd'], turn: { id: 'steer-2' } });
                    steerBuffer.enqueue({ question: '再檢查最後一張', inputImageDataUrls: ['e'] });
                }
                return res;
            },
            onIntermediateAnswer: (info) => intermediateAnswers.push(info)
        });

        assert.deepStrictEqual(executedCalls, ['read_page'], 'click 應在執行前被 Steer 跳過');
        assert.strictEqual(loopRequests.length, 3);

        // Round 1 的訊息應包含 tool(c1), tool(c2 skippedBySteer), user(steer-1)
        const round1Msgs = loopRequests[1];
        assert.strictEqual(round1Msgs[2].role, 'tool');
        assert.strictEqual(round1Msgs[3].role, 'tool');
        assert.strictEqual(JSON.parse(round1Msgs[3].content).skipped, true);
        assert.strictEqual(round1Msgs[4].role, 'user');
        assert.match(round1Msgs[4].content, /不要點送出，改只列出欄位/);

        // Round 1 結束時的非工具回覆應先觸發 onIntermediateAnswer 再接續 Round 2
        const imageTurns = loopRequests[2].slice(-2);
        assert.deepStrictEqual(imageTurns.map((turn) => turn.content.images), [['a', 'b', 'c', 'd'], ['e']]);
        assert.match(imageTurns[1].content.q, /再檢查最後一張/);
        assert.strictEqual(intermediateAnswers.length, 1);
        assert.strictEqual(intermediateAnswers[0].answer, '欄位已整理完畢。');
        assert.strictEqual(intermediateAnswers[0].beforeTurn.id, 'steer-2');
        assert.strictEqual(result.answer, '已補充英文版欄位名稱。');
    }

    // 4b. Anthropic loop + formatMessagesForAnthropic 連續 user 合併保護
    {
        const steerBuffer = agentProgress.createSteerBuffer();
        const task = { id: 11, steerBuffer, cancelRequested: false };
        const requestBodies = [];

        const sandbox = {
            console: { log() {}, warn() {}, error() {}, debug() {} },
            performance,
            DEFAULT_OPENAI_STYLE_MAX_OUTPUT_TOKENS: 32768,
            AskPageAgentProgress: agentProgress,
            AskPageAnthropicTools: anthropicToolsModule,
            agentTodoState: { items: [{ id: '1', title: '步驟', status: 'in_progress' }] },
            getLocalizedText,
            scheduleConversationPersist() {},
            getToolCallMaxRounds: async () => 5,
            loadAgentToolOutputLimits: async () => {},
            throwIfAskTaskCancelled() {},
            formatRoundStatus: (r, msg) => msg,
            formatToolDisplayName: (n) => n,
            formatToolNameList: (names) => names.join(', '),
            parseToolArguments: (raw) => anthropicToolsModule.parseAnthropicToolInput(raw),
            isLikelyToolUnsupportedError: () => false,
            buildTextProviderUserContent: (q) => q,
            normalizeInputImageDataUrls: (arr) => Array.isArray(arr) ? arr : [],
            buildAnthropicThinkingBlocks: anthropicToolsModule.buildAnthropicThinkingBlocks,
            buildAnthropicAssistantBlocks: anthropicToolsModule.buildAnthropicAssistantBlocks,
            buildAnthropicToolResultBlock: anthropicToolsModule.buildAnthropicToolResultBlock,
            collectAnthropicWebSearchCitations: anthropicToolsModule.collectAnthropicWebSearchCitations,
            executeToolCalls: async (calls) => {
                steerBuffer.enqueue({ question: '只看標題就好', turn: { id: 'a-steer-1' } });
                return [{ id: calls[0].id, name: calls[0].name, durationMs: 3, result: { success: true, message: 'done' } }];
            },
            globalThis: null
        };
        sandbox.globalThis = sandbox;
        vm.createContext(sandbox);
        vm.runInContext(`
        ${sliceSource('const TOOL_SUMMARY_MAX_ENTRIES = 12;', 'function buildTextProviderTurnMessage(')}
        ${sliceSource('    function toAnthropicContentBlockArray(', '    function createAnthropicStreamAccumulator(')}
        ${sliceSource('    function drainSteerPayloadForTask(', '    async function runOpenAIStyleToolLoop(')}
        ${sliceSource('    async function runAnthropicToolLoop(', '    async function askAnthropic(')}
        this.runAnthropicToolLoop = runAnthropicToolLoop;
        this.formatMessagesForAnthropic = formatMessagesForAnthropic;
        `, sandbox, { filename: 'content.js' });

        // 跨回合連續 user 訊息合併測試
        const merged = plain(sandbox.formatMessagesForAnthropic([
            { role: 'user', content: '第一個問題' },
            { role: 'user', content: '中途插進來的引導' },
            { role: 'assistant', content: '整合回覆' }
        ]));
        assert.strictEqual(merged.length, 2, '相鄰 user 訊息應合併為單一 user 訊息');
        assert.strictEqual(merged[0].role, 'user');
        assert.deepStrictEqual(merged[0].content, [
            { type: 'text', text: '第一個問題' },
            { type: 'text', text: '中途插進來的引導' }
        ]);

        const responses = [
            {
                content: [{ type: 'tool_use', id: 'tu_1', name: 'read_page', input: {} }],
                usage: {}
            },
            {
                content: [{ type: 'text', text: '已依新引導整理標題。' }],
                usage: {}
            }
        ];
        const result = await sandbox.runAnthropicToolLoop({
            providerLabel: 'Anthropic',
            initialMessages: [{ role: 'user', content: '讀這頁' }],
            task,
            toolContext: { agentModeEnabled: true },
            buildRequestBody: (msgs) => {
                requestBodies.push(plain(msgs));
                return { messages: msgs };
            },
            sendRequest: async () => responses.shift()
        });

        assert.strictEqual(result.answer, '已依新引導整理標題。');
        const round1Msgs = requestBodies[1];
        assert.strictEqual(round1Msgs.length, 3);
        assert.strictEqual(round1Msgs[2].role, 'user', 'tool_result 與 steer 應在同一個 user 訊息中');
        assert.strictEqual(round1Msgs[2].content[0].type, 'tool_result');
        assert.strictEqual(round1Msgs[2].content[1].type, 'text');
        assert.match(round1Msgs[2].content[1].text, /只看標題就好/);
    }

    // 4c. Gemini loop：function_result 後注入 user_input 與 pre-steer steps 拆分
    {
        const steerBuffer = agentProgress.createSteerBuffer();
        const task = { id: 12, steerBuffer, cancelRequested: false };
        const geminiRequests = [];
        const preSteerCallbacks = [];

        const sandbox = {
            console: { log() {}, warn() {}, error() {}, debug() {} },
            performance,
            DEFAULT_OPENAI_STYLE_MAX_OUTPUT_TOKENS: 32768,
            AskPageAgentProgress: agentProgress,
            conversationHistory: [],
            agentTodoState: { items: [] },
            GEMINI_INTERACTIONS_URL: 'https://generativelanguage.googleapis.com/v1beta/interactions',
            GEMINI_API_REVISION: '2026-05-20',
            getRetryAfterMilliseconds: () => null,
            createHttpError: (status, statusText, body, message) => new Error(message || statusText),
            formatRetryDelay: () => '1s',
            getLocalizedText,
            getPageConversationContext: async () => ({
                contextMode: 'snapshot',
                conversationContextText: 'Page Context',
                systemPrompt: 'System'
            }),
            buildGeminiConversationSteps: () => [{ type: 'user_input', content: [{ type: 'text', text: '幫我查頁面' }] }],
            createGeminiServiceWorkerFetch: () => async () => ({}),
            getGeminiMaxOutputTokens: () => 8192,
            scheduleConversationPersist() {},
            getToolCallMaxRounds: async () => 5,
            loadAgentToolOutputLimits: async () => {},
            throwIfAskTaskCancelled() {},
            formatRoundStatus: (r, msg) => msg,
            formatToolDisplayName: (n) => n,
            formatToolNameList: (names) => names.join(', '),
            getGeminiToolDefinitions: () => [{ type: 'function', name: 'read_page', description: 'read', parameters: { type: 'object', properties: {} } }],
            buildGeminiThinkingConfig: () => ({}),
            getGeminiTextContent: (c) => (Array.isArray(c) ? c.map((p) => p.text || '').join('') : ''),
            getGeminiInteractionText: (res) => (res.steps || []).filter((s) => s.type === 'text').map((s) => s.text).join(''),
            buildGeminiEmptyResponseMessage: () => 'empty',
            isGeminiFreeTierQuotaError: () => false,
            buildModelToolResultPayload: (r) => r,
            normalizeInputImageDataUrls: (arr) => Array.isArray(arr) ? arr : [],
            getImageMimeTypeFromDataUrl: () => 'image/png',
            buildTextProviderUserContent: (q) => q,
            fetchJsonWithRetry: async ({ options }) => {
                geminiRequests.push(JSON.parse(options.body));
                return geminiResponses.shift();
            },
            executeToolCalls: async (calls) => {
                steerBuffer.enqueue({ question: '改成只取前 3 筆', turn: { id: 'g-steer-1' } });
                return [{ id: calls[0].id, name: calls[0].name, durationMs: 4, result: { success: true, message: 'ok' } }];
            },
            globalThis: null
        };
        sandbox.globalThis = sandbox;
        vm.createContext(sandbox);
        vm.runInContext(`
        ${sliceSource('    function toAnthropicContentBlockArray(', '    function createAnthropicStreamAccumulator(')}
        ${sliceSource('    function drainSteerPayloadForTask(', '    async function runOpenAIStyleToolLoop(')}
        ${sliceSource('const MAX_TOOL_CALLS_PER_ROUND', 'function buildTextProviderTurnMessage(')}
        ${sliceSource('    async function runGeminiToolLoop(', '    async function askGemini(')}
        this.runGeminiToolLoop = runGeminiToolLoop;
        `, sandbox, { filename: 'content.js' });

        const geminiResponses = [
            {
                status: 'requires_action',
                steps: [{ type: 'function_call', id: 'fc_1', name: 'read_page', arguments: { mode: 'text' } }]
            },
            {
                status: 'completed',
                steps: [{ type: 'text', text: '這是前 3 筆結果。' }]
            }
        ];

        const result = await sandbox.runGeminiToolLoop({
            apiKey: 'test-key',
            selectedModel: 'gemini-3.5-flash',
            agentModeEnabled: true,
            task,
            onPreSteerGeminiSteps: (steps, beforeTurn) => preSteerCallbacks.push({ steps, beforeTurn })
        });

        assert.strictEqual(result.text, '這是前 3 筆結果。');
        assert.strictEqual(preSteerCallbacks.length, 1, 'Gemini 工具途中 Steer 應先持久化 pre-steer steps');
        assert.strictEqual(preSteerCallbacks[0].beforeTurn.id, 'g-steer-1');
        assert.strictEqual(result.steps.length, 1, '回傳 steps 應只含 Steer 之後的步驟避免錯序');
        assert.strictEqual(geminiRequests.length, 2);
        const secondInput = geminiRequests[1].input;
        assert.strictEqual(secondInput[secondInput.length - 1].type, 'user_input');
        assert.match(secondInput[secondInput.length - 1].content[0].text, /改成只取前 3 筆/);
    }

    // 5. TODO 清單自動捲動：進行中步驟置中、尊重手動捲動、切換下一步後重新自動捲動
    {
        function createFakeTodoDom() {
            const createElement = (tagName) => {
                const listeners = new Map();
                const el = {
                    tagName: tagName.toUpperCase(),
                    className: '',
                    classList: createFakeClassList(),
                    dataset: {},
                    style: {},
                    children: [],
                    hidden: false,
                    textContent: '',
                    innerHTML: '',
                    title: '',
                    _scrollTop: 0,
                    _attrs: {},
                    clientHeight: 0,
                    scrollHeight: 0,
                    offsetTop: 0,
                    offsetHeight: 28,
                    setAttribute(name, value) { this._attrs[name] = String(value); },
                    getAttribute(name) { return this._attrs[name]; },
                    appendChild(child) {
                        this.children.push(child);
                        child.parentNode = this;
                        if (this.className === 'askpage-todo-list') {
                            const index = this.children.length - 1;
                            child.offsetTop = index * 32;
                            child.offsetHeight = 28;
                            this.clientHeight = 176;
                            this.scrollHeight = Math.max(0, this.children.length * 32 - 4);
                        }
                        return child;
                    },
                    replaceChildren(...nodes) {
                        this.children = [];
                        nodes.forEach((node) => this.appendChild(node));
                    },
                    addEventListener(type, handler) {
                        if (!listeners.has(type)) { listeners.set(type, []); }
                        listeners.get(type).push(handler);
                    },
                    dispatchEvent(event) {
                        (listeners.get(event.type) || []).forEach((fn) => fn(event));
                    },
                    querySelector(selector) {
                        if (selector !== '.askpage-todo-list') {
                            return null;
                        }
                        const stack = [...this.children];
                        while (stack.length) {
                            const node = stack.shift();
                            if (node.className === 'askpage-todo-list') {
                                return node;
                            }
                            if (Array.isArray(node.children)) {
                                stack.push(...node.children);
                            }
                        }
                        return null;
                    },
                    contains(target) {
                        if (target === this) { return true; }
                        const stack = [...this.children];
                        while (stack.length) {
                            const node = stack.shift();
                            if (node === target) { return true; }
                            if (Array.isArray(node.children)) {
                                stack.push(...node.children);
                            }
                        }
                        return false;
                    }
                };
                Object.defineProperty(el, 'scrollTop', {
                    get() { return this._scrollTop; },
                    set(val) { this._scrollTop = Number(val) || 0; }
                });
                return el;
            };

            const panel = createElement('div');
            panel.id = 'askpage-todo-panel';
            return {
                panel,
                document: { createElement }
            };
        }

        const { panel, document: fakeDoc } = createFakeTodoDom();
        const rafQueue = [];
        const scrollSandbox = {
            console,
            AskPageAgentProgress: agentProgress,
            document: fakeDoc,
            getLocalizedText,
            getActiveDialogElementById: (id) => (id === 'askpage-todo-panel' ? panel : null),
            requestAnimationFrame: (cb) => {
                rafQueue.push(cb);
                return rafQueue.length;
            }
        };
        scrollSandbox.globalThis = scrollSandbox;
        vm.createContext(scrollSandbox);
        vm.runInContext(`
        let activeAskTask = { id: 1 };
        ${sliceSource('function createEmptyAgentTodoState()', 'function getActiveAskTaskButtonMode(')}
        this.applyAgentTodoUpdate = applyAgentTodoUpdate;
        this.markTodoPanelAdjustingForSteer = markTodoPanelAdjustingForSteer;
        this.renderActiveTodoPanel = renderActiveTodoPanel;
        `, scrollSandbox, { filename: 'content.js' });

        const makeNineItems = (activeIdx) => Array.from({ length: 9 }, (_, i) => ({
            title: `步驟 ${i + 1}`,
            status: i < activeIdx ? 'completed' : (i === activeIdx ? 'in_progress' : 'pending')
        }));

        // 5a. 第 7 項 (index 6, offsetTop 192) 應被標記為 is-scroll-target 且自動捲動至置中 (maxScrollTop 108)
        scrollSandbox.applyAgentTodoUpdate(makeNineItems(6), scrollSandbox.activeAskTask);
        const listEl1 = panel.querySelector('.askpage-todo-list');
        assert.ok(listEl1);
        assert.strictEqual(listEl1.children[6].classList.contains('is-scroll-target'), true);
        assert.strictEqual(listEl1.children[0].classList.contains('is-scroll-target'), false);
        assert.strictEqual(listEl1.scrollTop, 108, '長清單進行到第 7 項時應自動捲動讓目前步驟進入可視範圍');

        // 5b. 使用者手動向上捲回頂部後，若仍停留在同一進行中步驟並重繪（例如顯示 Steer 橫幅），應保留使用者的 scrollTop
        listEl1.scrollTop = 0;
        listEl1.dispatchEvent({ type: 'scroll' });
        scrollSandbox.markTodoPanelAdjustingForSteer(scrollSandbox.activeAskTask);
        const listEl2 = panel.querySelector('.askpage-todo-list');
        assert.strictEqual(listEl2.scrollTop, 0, '同一步驟下重繪應尊重使用者手動捲動位置');
        assert.strictEqual(listEl2.children[6].classList.contains('is-scroll-target'), false);

        // 5c. 推進到第 8 項 (index 7) 時應重置手動鎖定並重新自動捲動到新的進行中步驟
        scrollSandbox.applyAgentTodoUpdate(makeNineItems(7), scrollSandbox.activeAskTask);
        const listEl3 = panel.querySelector('.askpage-todo-list');
        assert.strictEqual(listEl3.children[7].classList.contains('is-scroll-target'), true);
        assert.strictEqual(listEl3.scrollTop, 108, '切換到下一個進行中步驟應重新自動捲動到可視範圍');

        // 執行排隊的 requestAnimationFrame 回呼確認不會拋錯
        while (rafQueue.length) {
            rafQueue.shift()();
        }
    }

    // 6. 工具回合前置回應不被最終總結覆蓋，且執行過程於時間軸上正確分段收合
    {
        const historyTurns = [];
        const domNodes = [];
        const activeMessagesEl = {
            children: domNodes,
            appendChild(node) {
                const idx = domNodes.indexOf(node);
                if (idx !== -1) {
                    domNodes.splice(idx, 1);
                }
                domNodes.push(node);
                node.parentNode = this;
                return node;
            },
            insertBefore(node, anchor) {
                const existingIdx = domNodes.indexOf(node);
                if (existingIdx !== -1) {
                    domNodes.splice(existingIdx, 1);
                }
                const anchorIdx = domNodes.indexOf(anchor);
                if (anchorIdx === -1) {
                    domNodes.push(node);
                } else {
                    domNodes.splice(anchorIdx, 0, node);
                }
                node.parentNode = this;
                return node;
            },
            contains(node) {
                return domNodes.includes(node);
            },
            querySelector(selector) {
                const groupId = selector.match(/data-askpage-trace-group-id="([^"]+)"/)?.[1];
                if (!groupId) {
                    return null;
                }
                const found = domNodes.find((n) => String(n.renderedHtml || '').includes(`data-askpage-trace-group-id="${groupId}"`));
                return found ? { closest: () => found } : null;
            }
        };
        const makeEl = (tag) => ({
            tagName: tag.toUpperCase(),
            className: '',
            classList: createFakeClassList(),
            children: [],
            textContent: '',
            renderedHtml: '',
            querySelector() { return null; },
            querySelectorAll() { return []; },
            remove() {
                const idx = domNodes.indexOf(this);
                if (idx !== -1) { domNodes.splice(idx, 1); }
            }
        });
        const pendingRaf = [];
        const comboSandbox = {
            console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
            performance,
            DEFAULT_OPENAI_STYLE_MAX_OUTPUT_TOKENS: 32768,
            ASSISTANT_FINAL_MESSAGE_SCROLL_OFFSET_PX: 16,
            AskPageAgentProgress: agentProgress,
            AskPageAnthropicTools: anthropicToolsModule,
            agentTodoState: { items: [] },
            conversationHistory: historyTurns,
            messagesEl: activeMessagesEl,
            document: { createElement: makeEl },
            getLocalizedText,
            getAssistantStoredText: (s) => String(s || ''),
            isCompletionTraceMessage: (text) => String(text || '').startsWith('✅'),
            createApiTokenUsageAccumulator: () => ({}),
            createApiTokenUsageSummary: () => ({}),
            mergeApiTokenUsageSummary() {},
            cloneApiTokenUsageAccumulator: () => ({}),
            formatApiTokenUsageSummary: () => '',
            containsLocalizedMessageTemplate: () => false,
            formatElapsedDuration: () => '00:01.000',
            truncateToolText: (v, max = 400) => String(v || '').slice(0, max),
            getJsonPreview: (v) => JSON.stringify(v, null, 2),
            renderMarkdown: (md) => `<p>${md}</p>`,
            getActiveMessagesElement: () => activeMessagesEl,
            scrollActiveMessagesToBottom() {},
            scrollMessagesToMessageTop() {},
            requestAnimationFrame(cb) { pendingRaf.push(cb); return pendingRaf.length; },
            cancelAnimationFrame() {},
            renderAssistantMessageElement(el, txt, opts = {}) {
                el.textContent = txt;
                el.renderedHtml = opts.renderedHtml || '';
            },
            appendNodeToActiveMessages(el) {
                activeMessagesEl.appendChild(el);
                return el;
            },
            addConversationTurn(role, content, displayContent, options = {}) {
                const turn = { role, content, displayContent, ...options };
                historyTurns.push(turn);
                return turn;
            },
            appendMessage(role, txt, opts = {}) {
                const el = makeEl('div');
                el.className = role === 'user' ? 'gemini-msg-user' : 'gemini-msg-assistant';
                if (opts.extraClassName) { el.className += ` ${opts.extraClassName}`; }
                if (opts.turn) { el._askpageTurn = opts.turn; }
                comboSandbox.renderAssistantMessageElement(el, txt, opts);
                return comboSandbox.appendNodeToActiveMessages(el);
            },
            appendPersistentMessage(role, txt, opts = {}, historyOpts = {}) {
                const el = comboSandbox.appendMessage(role, txt, opts);
                const turn = comboSandbox.addConversationTurn(role, historyOpts.content ?? txt, historyOpts.displayContent ?? txt, {
                    ...historyOpts,
                    renderedHtml: historyOpts.renderedHtml ?? opts.renderedHtml,
                    extraClassName: opts.extraClassName
                });
                el._askpageTurn = turn;
                return el;
            },
            scheduleConversationPersist() {},
            getToolCallMaxRounds: async () => 5,
            loadAgentToolOutputLimits: async () => {},
            throwIfAskTaskCancelled() {},
            formatRoundStatus: (_r, msg) => msg,
            formatToolDisplayName: (n) => n,
            formatToolNameList: (names) => names.join(', '),
            parseToolArguments: (raw) => JSON.parse(raw || '{}'),
            getModelToolResultText: (r) => JSON.stringify(r),
            buildTextProviderUserContent: (q) => q,
            getOpenAIPrimaryChoice: (res) => res.choices[0],
            getAssistantMessageText: (msg) => msg?.content || '',
            getOpenAIReasoningSummaries: () => [],
            isOpenAIStyleRetriableEmptyResponse: () => false,
            planOpenAIStyleEmptyResponseRetry: () => 'retry-empty',
            buildOpenAIStyleEmptyResponseMessage: () => 'empty',
            collectLearnTrace() {},
            isLikelyToolUnsupportedError: () => false,
            sendRequestWithPromptCacheKeyFallback: async (sendFn, body, _onRetry, handlers) => await sendFn(body, _onRetry, handlers),
            executeToolCalls: async (calls, _onStatus, _ctx, onResult) => calls.map((call) => {
                const res = { id: call.id, name: call.name, durationMs: 4, result: { success: true, message: `${call.name} ok` } };
                onResult?.(res);
                return res;
            }),
            globalThis: null
        };
        comboSandbox.globalThis = comboSandbox;
        vm.createContext(comboSandbox);
        vm.runInContext(`
        ${sliceSource('function escapeHtml(', 'function getSafeMarkdownCodeLanguageClass(')}
        ${sliceSource('const TOOL_SUMMARY_MAX_ENTRIES = 12;', 'function buildTextProviderTurnMessage(')}
        ${sliceSource('    function createStreamingAssistantMessageRenderer() {', '    async function refreshUsagePromptMessage(')}
        ${sliceSource('    function appendAgentTraceMessage(', '    function formatElapsedDuration(')}
        ${sliceSource('    function formatConversationStyleStatus(', '    const TOOL_TRACE_ICON_PATHS')}
        ${sliceSource('    const TOOL_TRACE_ICON_PATHS', '    function createExecutionTraceReporter(')}
        ${sliceSource('    function createExecutionTraceReporter()', '    function handleExecutionTraceEvent(')}
        ${sliceSource('    function handleExecutionTraceEvent(', '    function appendErrorMessageAndStore(')}
        ${sliceSource('    async function runOpenAIStyleToolLoop(', '    async function runGeminiToolLoop(')}
        this.createStreamingAssistantMessageRenderer = createStreamingAssistantMessageRenderer;
        this.createToolRoundAnswerHandler = createToolRoundAnswerHandler;
        this.createExecutionTraceReporter = createExecutionTraceReporter;
        this.handleExecutionTraceEvent = handleExecutionTraceEvent;
        this.runOpenAIStyleToolLoop = runOpenAIStyleToolLoop;
        this.logAgentExecutionCompletion = logAgentExecutionCompletion;
        `, comboSandbox, { filename: 'content.js' });

        const traceReporter = comboSandbox.createExecutionTraceReporter();
        const streamedAnswer = comboSandbox.createStreamingAssistantMessageRenderer();
        const roundResponses = [
            {
                text: '我先為您查看這頁的架構，接著呼叫工具驗證。',
                toolCalls: [{ id: 'tc1', type: 'function', function: { name: 'read_page', arguments: '{}' } }]
            },
            {
                text: '這是最終的完整總結報告。',
                toolCalls: []
            }
        ];

        const loopResult = await comboSandbox.runOpenAIStyleToolLoop({
            providerLabel: 'OpenAI',
            initialMessages: [{ role: 'user', content: '測試頁面並整理報告' }],
            toolContext: { agentModeEnabled: true },
            buildRequestBody: (msgs) => ({ messages: msgs }),
            onStatusUpdate: (s) => comboSandbox.handleExecutionTraceEvent(traceReporter, 'OpenAI', { type: 'status', text: s }),
            onTrace: (ev) => comboSandbox.handleExecutionTraceEvent(traceReporter, 'OpenAI', ev),
            onAnswerDelta: (d) => streamedAnswer.append(d),
            onToolRoundAnswer: comboSandbox.createToolRoundAnswerHandler(streamedAnswer, traceReporter),
            onDiscardStreamedAnswer: () => streamedAnswer.discard(),
            sendRequest: async (_body, _onRetry, handlers) => {
                const next = roundResponses.shift();
                handlers?.onAnswerDelta?.(next.text);
                while (pendingRaf.length) { pendingRaf.shift()(); }
                return {
                    choices: [{
                        message: {
                            role: 'assistant',
                            content: next.text,
                            tool_calls: next.toolCalls.length ? next.toolCalls : undefined
                        }
                    }]
                };
            }
        });
        streamedAnswer.finalize(loopResult.answer, { toolSummary: loopResult.toolSummary });
        traceReporter.reportCompletion(comboSandbox.logAgentExecutionCompletion(true, traceReporter.getStats()));

        const assistantContents = historyTurns.map((t) => (
            t.extraClassName?.includes('askpage-agent-trace-group')
                ? '[group]'
                : (t.extraClassName?.includes('askpage-agent-trace-completion') ? '[completion]' : t.content)
        ));
        assert.deepStrictEqual(assistantContents, [
            '[group]',
            '我先為您查看這頁的架構，接著呼叫工具驗證。',
            '[group]',
            '這是最終的完整總結報告。',
            '[completion]'
        ], '工具回合的文字回應必須保留在原時間軸位置，不得被最終總結報告覆蓋');
        assert.strictEqual(historyTurns[1].includeInModelContext, false, '中途工具回合文字只保留於 UI，不重複送回下一輪模型上下文');
        assert.strictEqual(historyTurns[3].includeInModelContext, true, '最終總結報告應保留於模型上下文');
        assert.deepStrictEqual(domNodes.map((n) => n.textContent).filter((t) => t.includes('我先為您查看') || t.includes('最終的完整總結')), [
            '我先為您查看這頁的架構，接著呼叫工具驗證。',
            '這是最終的完整總結報告。'
        ], '畫面 DOM 亦須保留第一次回應與最終報告兩則獨立氣泡');

        // 驗證 Gemini / Anthropic 迴圈在工具回合亦會依是否有文字觸發 onToolRoundAnswer / onDiscardStreamedAnswer
        const anthropicLoopSection = sliceSource('    async function runAnthropicToolLoop(', '    async function askAnthropic(');
        assert.match(anthropicLoopSection, /if \(answerText\) \{\s*await onToolRoundAnswer\?\.\(\{ answer: answerText \}\);\s*\} else \{\s*onDiscardStreamedAnswer\?\.\(\);\s*\}/);
        const geminiLoopSection = sliceSource('    async function runGeminiToolLoop(', '    async function askGemini(');
        assert.match(geminiLoopSection, /if \(textResponse\) \{\s*await onToolRoundAnswer\?\.\(\{ text: textResponse \}\);\s*\} else \{\s*onDiscardStreamedAnswer\?\.\(\);\s*\}/);
    }

    // 7. 送出提示與 TODO 面板擴張時的訊息捲動穩定性測試
    {
        const scrollMessages = {
            isConnected: true,
            scrollTop: 0,
            scrollHeight: 900,
            clientHeight: 400,
            contains: () => true,
            appendChild() {}
        };
        const todoScrollCalls = [];
        const scrollRafs = new Map();
        let nextScrollRafId = 0;
        const cancelledFrames = [];
        const clearedTimers = [];
        let nowMs = 1000;
        const scheduleScrollRaf = (cb) => {
            const id = ++nextScrollRafId;
            scrollRafs.set(id, cb);
            return id;
        };
        const cancelScrollRaf = (id) => {
            cancelledFrames.push(id);
            scrollRafs.delete(id);
        };
        const flushScrollRafs = (timestamp) => {
            const entries = Array.from(scrollRafs.entries());
            scrollRafs.clear();
            entries.forEach(([, cb]) => {
                cb(timestamp);
            });
        };
        const msgScrollSandbox = {
            console,
            AUTO_SCROLL_PROGRAMMATIC_WINDOW_MS: 100,
            AUTO_SCROLL_ANIMATION_DURATION_MS: 240,
            DIALOG_MESSAGES_ID: 'gemini-qna-messages',
            activeDialogState: {
                messagesEl: scrollMessages,
                autoScrollSuspended: false,
                isAutoScrolling: false,
                lastProgrammaticScrollTop: 0,
                autoScrollResetTimer: 0,
                autoScrollAnimationFrame: 0
            },
            performance: { now: () => nowMs },
            window: { matchMedia: () => ({ matches: false }) },
            getActiveDialogElementById: () => scrollMessages,
            requestAnimationFrame: scheduleScrollRaf,
            cancelAnimationFrame: cancelScrollRaf,
            setTimeout: () => 42,
            clearTimeout: (id) => {
                clearedTimers.push(id);
            }
        };
        msgScrollSandbox.globalThis = msgScrollSandbox;
        vm.createContext(msgScrollSandbox);
        vm.runInContext(`
        ${sliceSource('function getActiveMessagesElement(', 'function computeIntelliBoxPlacement(')}
        this.shouldIgnoreProgrammaticMessagesScroll = shouldIgnoreProgrammaticMessagesScroll;
        this.suspendMessagesAutoScroll = suspendMessagesAutoScroll;
        this.resumeActiveMessagesAutoScroll = resumeActiveMessagesAutoScroll;
        this.animateScrollTo = animateScrollTo;
        this.scrollMessagesToBottom = scrollMessagesToBottom;
        this.removeActiveUsagePromptMessages = removeActiveUsagePromptMessages;
        `, msgScrollSandbox, { filename: 'content.js' });

        // 7a. 貼齊底部或程式捲動中不應誤判為使用者捲動而鎖住 autoScrollSuspended
        scrollMessages.scrollTop = 500; // maxScrollTop = 900 - 400 = 500
        assert.strictEqual(
            msgScrollSandbox.shouldIgnoreProgrammaticMessagesScroll(msgScrollSandbox.activeDialogState, scrollMessages),
            true,
            '已貼齊底部時（例如輸入框縮小或 TODO 面板改變高度）應忽略程式／排版引發的 scroll 事件'
        );
        scrollMessages.scrollTop = 100;
        msgScrollSandbox.activeDialogState.isAutoScrolling = true;
        assert.strictEqual(
            msgScrollSandbox.shouldIgnoreProgrammaticMessagesScroll(msgScrollSandbox.activeDialogState, scrollMessages),
            true
        );

        // 7b. 真實向上捲動應停用自動捲動並中止正在進行的動畫
        msgScrollSandbox.activeDialogState.isAutoScrolling = false;
        msgScrollSandbox.activeDialogState.lastProgrammaticScrollTop = 500;
        assert.strictEqual(
            msgScrollSandbox.shouldIgnoreProgrammaticMessagesScroll(msgScrollSandbox.activeDialogState, scrollMessages),
            false,
            '使用者向上捲離底部時應允許暫停自動捲動'
        );

        msgScrollSandbox.animateScrollTo(scrollMessages, 500, { duration: 240, force: true });
        assert.strictEqual(msgScrollSandbox.activeDialogState.isAutoScrolling, true);
        // 負數 vsync timestamp（now < start）不應往回捲動（必須從 currentScrollTop = 100 起算）
        flushScrollRafs(nowMs - 5);
        assert.ok(scrollMessages.scrollTop >= 100, `負的 elapsed 不得倒捲（實測 ${scrollMessages.scrollTop}）`);

        msgScrollSandbox.suspendMessagesAutoScroll(scrollMessages);
        assert.strictEqual(msgScrollSandbox.activeDialogState.autoScrollSuspended, true);
        assert.strictEqual(msgScrollSandbox.activeDialogState.isAutoScrolling, false);
        assert.ok(cancelledFrames.length > 0, '使用者接管捲動時必須取消進行中的 rAF 動畫');
        assert.strictEqual(scrollRafs.size, 0, '取消動畫後不應殘留待執行的 rAF 回呼');

        // 7c. resumeActiveMessagesAutoScroll 必須立刻捲到底並在下一個 frame 排版定稿後補齊最新高度
        scrollMessages.scrollTop = 0;
        msgScrollSandbox.resumeActiveMessagesAutoScroll(scrollMessages);
        assert.strictEqual(msgScrollSandbox.activeDialogState.autoScrollSuspended, false);
        assert.strictEqual(scrollMessages.scrollTop, 500, '恢復自動捲動應立即捲到底部（duration: 0）');
        scrollMessages.scrollHeight = 1020;
        flushScrollRafs(nowMs + 16);
        assert.strictEqual(scrollMessages.scrollTop, 620, '下一個繪製幀完成高度重算後應補齊捲動到最新高度');

        // 7d. 執行中渲染 TODO 面板縮減訊息區空間時應同步保持最新訊息在可視範圍；使用者手動暫停時不強迫捲動
        const todoSyncPanel = {
            hidden: true,
            dataset: {},
            classList: createFakeClassList(),
            children: [],
            querySelector: () => null,
            replaceChildren(node) { this.children = node ? [node] : []; }
        };
        const todoSyncSandbox = {
            console,
            AskPageAgentProgress: agentProgress,
            activeDialogState: {
                messagesEl: scrollMessages,
                autoScrollSuspended: false
            },
            document: {
                createElement: () => ({
                    className: '',
                    classList: createFakeClassList(),
                    dataset: {},
                    style: {},
                    children: [],
                    setAttribute() {},
                    addEventListener() {},
                    appendChild(child) { this.children.push(child); return child; }
                })
            },
            getLocalizedText,
            getActiveDialogElementById: (id) => (id === 'askpage-todo-panel' ? todoSyncPanel : null),
            scrollActiveMessagesToBottom: (el, opts) => todoScrollCalls.push({ el, opts }),
            requestAnimationFrame: scheduleScrollRaf,
            cancelAnimationFrame: cancelScrollRaf
        };
        todoSyncSandbox.globalThis = todoSyncSandbox;
        vm.createContext(todoSyncSandbox);
        vm.runInContext(`
        let activeAskTask = { id: 9 };
        ${sliceSource('function createEmptyAgentTodoState()', 'function getActiveAskTaskButtonMode(')}
        this.activeAskTask = activeAskTask;
        this.applyAgentTodoUpdate = applyAgentTodoUpdate;
        `, todoSyncSandbox, { filename: 'content.js' });

        todoSyncSandbox.applyAgentTodoUpdate([{ title: '步驟一', status: 'in_progress' }], todoSyncSandbox.activeAskTask);
        assert.ok(todoScrollCalls.length >= 1, '任務執行中顯示 TODO 面板應同步捲動訊息區避免最新提示被擠出畫面');
        flushScrollRafs(nowMs + 32);
        assert.strictEqual(todoScrollCalls.length, 2);

        todoSyncSandbox.activeDialogState.autoScrollSuspended = true;
        todoSyncSandbox.applyAgentTodoUpdate([{ title: '步驟一', status: 'completed' }, { title: '步驟二', status: 'in_progress' }], todoSyncSandbox.activeAskTask);
        assert.strictEqual(todoScrollCalls.length, 2, '使用者手動向上暫停捲動時不可強制拉回底部');

        // 7e. 確認 handleAsk 普通送出與 Steer 分支皆於 appendMessage 與清空輸入框後才呼叫 resumeActiveMessagesAutoScroll
        const handleAskSource = sliceSource('    async function handleAsk()', '    async function showIntelliBox(');
        assert.match(
            handleAskSource,
            /appendMessage\('user', preresolvedPayload\.displayedQuestion[\s\S]*?setInputValue\('', \{ resetToSingleLine: true \}\);\s*input\.focus\(\{ preventScroll: true \}\);[\s\S]*?resumeActiveMessagesAutoScroll\(messagesEl, \{ duration: 0 \}\);/
        );
        assert.match(
            handleAskSource,
            /appendMessage\('user', displayedQuestion[\s\S]*?setInputValue\('', \{ resetToSingleLine: true \}\);\s*input\.focus\(\{ preventScroll: true \}\);\s*resumeActiveMessagesAutoScroll\(messagesEl, \{ duration: 0 \}\);/
        );

        // 7f. 使用者送出提示後須移除「使用提示」區塊，且非同步重繪／附加不得將其插回
        assert.strictEqual(
            msgScrollSandbox.removeActiveUsagePromptMessages(scrollMessages),
            0,
            '缺乏 querySelectorAll 的極簡訊息容器應安全回傳 0'
        );

        const createFakeMessageNode = () => {
            const classList = createFakeClassList();
            const node = {
                className: '',
                classList,
                isConnected: false,
                parentNode: null,
                dataset: {},
                remove() {
                    if (this.parentNode && Array.isArray(this.parentNode.children)) {
                        const idx = this.parentNode.children.indexOf(this);
                        if (idx >= 0) {
                            this.parentNode.children.splice(idx, 1);
                        }
                    }
                    this.parentNode = null;
                    this.isConnected = false;
                }
            };
            return node;
        };
        const hasUsagePromptClass = (node) => Boolean(
            node
            && (
                node.classList?.contains('askpage-usage-prompt')
                || String(node.className || '').split(/\s+/).includes('askpage-usage-prompt')
            )
        );
        const usageMessagesEl = {
            isConnected: true,
            scrollTop: 0,
            scrollHeight: 600,
            clientHeight: 400,
            children: [],
            contains(node) {
                return this.children.includes(node);
            },
            appendChild(node) {
                if (node.parentNode && node.parentNode !== this && typeof node.remove === 'function') {
                    node.remove();
                }
                node.parentNode = this;
                node.isConnected = true;
                this.children.push(node);
                return node;
            },
            querySelector(selector) {
                if (selector === '.askpage-usage-prompt') {
                    return this.children.find(hasUsagePromptClass) || null;
                }
                return null;
            },
            querySelectorAll(selector) {
                if (selector === '.askpage-usage-prompt') {
                    return this.children.filter(hasUsagePromptClass);
                }
                return [];
            }
        };
        const standaloneUsageNode = createFakeMessageNode();
        standaloneUsageNode.classList.add('gemini-msg-assistant', 'askpage-usage-prompt');
        const standaloneKeepNode = createFakeMessageNode();
        standaloneKeepNode.classList.add('gemini-msg-assistant');
        usageMessagesEl.appendChild(standaloneUsageNode);
        usageMessagesEl.appendChild(standaloneKeepNode);
        msgScrollSandbox.activeDialogState.messagesEl = usageMessagesEl;
        assert.strictEqual(
            msgScrollSandbox.removeActiveUsagePromptMessages(usageMessagesEl),
            1,
            'removeActiveUsagePromptMessages 應只移除 .askpage-usage-prompt 節點並回傳移除數量'
        );
        assert.deepStrictEqual(usageMessagesEl.children, [standaloneKeepNode]);
        standaloneKeepNode.remove();

        const usageAssistantRenderCalls = [];
        const usageUserRenderCalls = [];
        let pendingBuildResolve = null;
        const usageHideSandbox = {
            console,
            AUTO_SCROLL_PROGRAMMATIC_WINDOW_MS: 100,
            AUTO_SCROLL_ANIMATION_DURATION_MS: 240,
            DIALOG_MESSAGES_ID: 'gemini-qna-messages',
            messagesEl: usageMessagesEl,
            activeDialogState: {
                messagesEl: usageMessagesEl,
                autoScrollSuspended: false,
                isAutoScrolling: false,
                lastProgrammaticScrollTop: 0,
                autoScrollResetTimer: 0,
                autoScrollAnimationFrame: 0
            },
            conversationHistory: [],
            performance: { now: () => nowMs },
            window: { matchMedia: () => ({ matches: false }) },
            document: {
                createElement: () => createFakeMessageNode()
            },
            getActiveDialogElementById: () => usageMessagesEl,
            requestAnimationFrame: scheduleScrollRaf,
            cancelAnimationFrame: cancelScrollRaf,
            setTimeout: () => 42,
            clearTimeout: () => {},
            buildUsagePromptMessage: async () => {
                if (pendingBuildResolve) {
                    return pendingBuildResolve();
                }
                return { text: '使用提示', renderedHtml: '<p>使用提示</p>', copyText: '使用提示' };
            },
            renderAssistantMessageElement: (el, text) => {
                usageAssistantRenderCalls.push({ el, text });
            },
            renderUserMessageElement: (el, text) => {
                usageUserRenderCalls.push({ el, text });
            }
        };
        usageHideSandbox.globalThis = usageHideSandbox;
        vm.createContext(usageHideSandbox);
        vm.runInContext(`
        ${sliceSource('function getActiveMessagesElement(', 'function computeIntelliBoxPlacement(')}
        ${sliceSource('    async function appendUsagePromptMessage(options = {}) {', '\n    if (conversationHistory.length > 0) {')}
        ${sliceSource('    async function refreshUsagePromptMessage(options = {}) {', '    function openScreenshotPreviewWindow(')}
        ${sliceSource('    function appendMessage(role, text, options = {}) {', '    function appendPersistentMessage(')}
        this.appendUsagePromptMessage = appendUsagePromptMessage;
        this.refreshUsagePromptMessage = refreshUsagePromptMessage;
        this.appendMessage = appendMessage;
        `, usageHideSandbox, { filename: 'content.js' });

        await usageHideSandbox.appendUsagePromptMessage();
        assert.strictEqual(usageMessagesEl.children.length, 1);
        assert.ok(hasUsagePromptClass(usageMessagesEl.children[0]), '初始狀態應顯示使用提示區塊');

        // 送出使用者訊息後應將使用提示移除，只保留使用者訊息
        usageHideSandbox.conversationHistory.push({ role: 'user', content: '幫我摘要這頁' });
        usageHideSandbox.appendMessage('user', '幫我摘要這頁');
        assert.strictEqual(usageMessagesEl.children.length, 1, '送出提示後不應保留使用提示區塊');
        assert.strictEqual(usageMessagesEl.querySelector('.askpage-usage-prompt'), null);
        assert.strictEqual(usageMessagesEl.children[0].className, 'gemini-msg-user');
        assert.strictEqual(usageUserRenderCalls.length, 1);

        // 對話已開始後，appendUsagePromptMessage 不得再插回使用提示
        await usageHideSandbox.appendUsagePromptMessage();
        assert.strictEqual(usageMessagesEl.querySelector('.askpage-usage-prompt'), null, '已有對話紀錄時不得事後補插使用提示');
        assert.strictEqual(usageMessagesEl.children.length, 1);

        // 若在建置新使用提示過程中該卡片被移除（!isConnected）或已有對話，refreshUsagePromptMessage 不得重繪
        const renderCountBeforeRefresh = usageAssistantRenderCalls.length;
        const stalePromptNode = createFakeMessageNode();
        stalePromptNode.classList.add('gemini-msg-assistant', 'askpage-usage-prompt');
        usageMessagesEl.appendChild(stalePromptNode);
        pendingBuildResolve = () => new Promise((resolve) => {
            stalePromptNode.remove();
            resolve({ text: '逾期提示', renderedHtml: '<p>逾期提示</p>', copyText: '逾期提示' });
        });
        await usageHideSandbox.refreshUsagePromptMessage();
        assert.strictEqual(usageAssistantRenderCalls.length, renderCountBeforeRefresh, '已斷線或已有對話時不得重繪使用提示');
    }

    // 確認 CSS 規則齊備
    assert.match(styleSheet, /#askpage-todo-panel\b/);
    assert.match(styleSheet, /\.askpage-trace-group\b/);
    assert.match(styleSheet, /\.askpage-trace-group::details-content\b/);
    assert.match(styleSheet, /\.askpage-todo-list\s*\{[^}]*position:\s*relative;/);
    assert.match(styleSheet, /\.askpage-todo-item\.is-scroll-target\s*\{[^}]*scroll-initial-target:\s*nearest;/);
    assert.match(styleSheet, /#gemini-qna-btn\.askpage-submit-steer\b/);
    assert.match(styleSheet, /\.askpage-steer-badge\b/);

    console.log('agent-steering-and-todo: ok');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

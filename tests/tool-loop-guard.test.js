'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const anthropic = require('../src/lib/anthropic-tools.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'content.js'), 'utf8');
function section(start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    assert(from >= 0 && to > from, start);
    return source.slice(from, to);
}

// 保留實際的 provider 迴圈、逐筆執行、工具治理、搜尋與 HTTP 重試，只替換外部服務。
const sandbox = {
    console: { log() {}, debug() {}, warn() {}, error() {} },
    chrome: {
        runtime: { getURL: (file) => file, onMessage: { addListener() {} } },
        storage: { local: { async get() { return { TOOL_CALL_MAX_ROUNDS: 800 }; } } }
    },
    document: { readyState: 'complete' },
    window: { location: { href: 'about:blank' } },
    performance, TextDecoder,
    AskPageToolPolicy: require('../src/lib/tool-policy.js'),
    AskPageToolGovernance: require('../src/lib/tool-governance.js'),
    AskPageAnthropicTools: anthropic,
    getOpenAIPrimaryChoice: (response) => response.choices[0],
    getOpenAIReasoningSummaries: () => [],
    sendRequestWithPromptCacheKeyFallback: (send, body) => send(body),
    buildAnthropicThinkingBlocks: anthropic.buildAnthropicThinkingBlocks,
    buildAnthropicAssistantBlocks: anthropic.buildAnthropicAssistantBlocks,
    buildAnthropicToolResultBlock: anthropic.buildAnthropicToolResultBlock,
    collectAnthropicWebSearchCitations: anthropic.collectAnthropicWebSearchCitations
};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
vm.runInContext([
    section('    function parseApiErrorBody(', '    function buildCopyableCurlCommand('),
    section('    function appendRetrySummary(', '    function escapeSelectorValue('),
    section('    function parseSseJsonEvent(', '    function ensureResponsesStreamOutputItem('),
    section('    function createToolResult(', '    function getWebSearchToolDefinition('),
    section('    function normalizeOllamaCloudWebSearchMaxResults(', '    function describeSnapshotTarget('),
    section('    async function executeToolCallUngoverned(', '    function toResponsesMessageContent('),
    section('    function formatRoundStatus(', '    async function askGemini('),
    section('    async function runAnthropicToolLoop(', '    async function askAnthropic(')
].join('\n'), sandbox);
Object.assign(sandbox, {
    getLocalizedText: (key, params) => key + JSON.stringify(params || {}),
    getPageConversationContext: async () => ({ systemPrompt: 'test', conversationContextText: 'page' }),
    getGeminiMaxOutputTokens: () => 100,
    buildGeminiConversationSteps: () => [],
    buildGeminiThinkingConfig: () => ({}),
    getGeminiToolDefinitions: () => [],
    getGeminiInteractionText: () => '',
    logCopyableCurlCommand() {},
    logDiagnostic() {},
    flushConversationPersist: async () => {},
    sleep: async () => {}
});

function batch(queries, round = 0) {
    return queries.map((query, i) => ({
        id: `call_${round}_${i}`,
        name: 'web_search',
        args: typeof query === 'string' ? { query } : query
    }));
}

function runSearch(batches, fetchImpl = async () => Response.json({ results: [] }), task = null) {
    const http = [];
    const traces = [];
    const requests = [];
    const result = sandbox.runOpenAIStyleToolLoop({
        providerLabel: 'Ollama Cloud (mimo-v2.6-pro)',
        initialMessages: [],
        task,
        signal: task?.signal,
        toolContext: {
            agentModeEnabled: false,
            webSearch: {
                task, signal: task?.signal,
                fetchImpl: async (url, options) => {
                    http.push(JSON.parse(options.body));
                    return fetchImpl(http.length);
                }
            }
        },
        onTrace: (event) => traces.push(event),
        buildRequestBody: (messages) => messages.slice(),
        sendRequest: async (messages) => {
            const round = requests.length;
            requests.push(messages);
            const calls = batches[round];
            const message = calls ? {
                tool_calls: batch(calls, round).map(({ id, name, args }) => ({
                    id, function: { name, arguments: JSON.stringify(args) }
                }))
            } : { content: 'done' };
            return { choices: [{ message }] };
        }
    });
    return { result, http, traces, requests };
}

(async () => {
    // 單輪 1,439 筆、每筆 ID 不同。不得建立滿頁待執行的工具列或發出任何搜尋。
    const alternating = Array.from({ length: 1439 }, (_, i) => i % 2 ? 'A' : 'B');
    const huge = runSearch([alternating]);
    await assert.rejects(huge.result, /toolBatchLimitExceeded.*1439/);
    assert.equal(huge.http.length, 0);
    assert(!huge.traces.some((event) => event.type === 'tool-call'));
    assert.equal(huge.requests.length, 1);

    // Ollama 可能重用 index。兩個片段才是一筆呼叫，超過 32 筆便應取消尚未結束的串流。
    let streamCancelled = false;
    let fragments = 0;
    const stream = new ReadableStream({
        pull(controller) {
            if (fragments >= 70) {
                controller.close();
                return;
            }
            const call = fragments % 2
                ? { index: 0, function: { arguments: '"A"}' } }
                : { index: 0, id: 'c' + fragments, function: { name: 'web_search', arguments: '{"query":' } };
            fragments++;
            const event = { choices: [{ delta: { tool_calls: [call] } }] };
            controller.enqueue(Buffer.from('data: ' + JSON.stringify(event) + '\n\n'));
        },
        cancel() { streamCancelled = true; }
    });
    await assert.rejects(sandbox.fetchOpenAIChatCompletionsStream({
        providerType: 'ollama-cloud', providerLabel: 'Ollama Cloud', requestBody: {},
        fetchImpl: async () => new Response(stream)
    }), /toolBatchLimitExceeded.*33/);
    assert.ok(streamCancelled && fragments >= 65 && fragments < 70);

    // 不同名稱、參數與 ID 的一般工具也受限，不能先執行前 32 筆再報錯。
    const actions = Array.from({ length: 33 }, (_, i) => ({
        id: 'c' + i, name: i % 2 ? 'read_page' : 'click', args: { ref: 'e' + i }
    }));
    const onTrace = (event) => assert.notEqual(event.type, 'tool-call');
    sandbox.createGeminiServiceWorkerFetch = () => async () => Response.json({
        status: 'requires_action',
        steps: actions.map(({ id, name, args }) => ({ type: 'function_call', id, name, arguments: args }))
    });
    await assert.rejects(sandbox.runGeminiToolLoop({ apiKey: 'fixture', selectedModel: 'test', onTrace }), /toolBatchLimitExceeded.*33/);
    await assert.rejects(sandbox.runAnthropicToolLoop({
        providerLabel: 'test', initialMessages: [], onTrace, buildRequestBody: () => ({}),
        sendRequest: async () => ({
            stop_reason: 'tool_use',
            content: actions.map(({ id, name, args }) => ({ type: 'tool_use', id, name, input: args }))
        })
    }), /toolBatchLimitExceeded.*33/);

    // 一般批次以實際送出的查詢及 max_results 判斷重複，保留每個呼叫 ID 的回覆。
    const sameRound = runSearch([['A', 'B', { max_results: 5, query: ' A ' }, { query: 'A', max_results: 8 }]]);
    const { toolSummary } = await sameRound.result;
    assert.deepEqual(sameRound.http, [
        { query: 'A', max_results: 5 }, { query: 'B', max_results: 5 }, { query: 'A', max_results: 8 }
    ]);
    const replies = sameRound.requests[1].filter((message) => message.role === 'tool');
    assert.deepEqual(Array.from(replies, (message) => message.tool_call_id), ['call_0_0', 'call_0_1', 'call_0_2', 'call_0_3']);
    assert.equal(JSON.parse(replies[2].content).data.duplicateOf, 'call_0_0');
    assert.equal(sameRound.traces.filter((event) => event.toolResults?.[0].skippedDuplicate).length, 1);
    assert.equal(toolSummary.match(/web_search: success/g).length, 3);
    assert.doesNotMatch(toolSummary, /webSearchDuplicate/);

    // 無效參數只能讓該筆失敗，不可中止整批或讓後續有效搜尋誤用先前的錯誤。
    const tooDeep = { query: 'A', extra: JSON.parse('['.repeat(40) + '1' + ']'.repeat(40)) };
    for (const invalid of [
        { query: 'A', max_results: { toString: null } },
        { query: 'A', max_results: {} },
        tooDeep,
        { query: 'A', _parseError: 'bad JSON' }
    ]) {
        const corrected = runSearch([[invalid, 'A']]);
        await corrected.result;
        assert.deepEqual(corrected.http, [{ query: 'A', max_results: 5 }]);
        const results = corrected.traces.flatMap((event) => event.toolResults || []);
        assert.deepEqual(results.map((entry) => entry.result.success), [false, true]);
    }
    const blocked = runSearch([[tooDeep, tooDeep, tooDeep, 'A', tooDeep]]);
    await blocked.result;
    assert.deepEqual(blocked.http, [{ query: 'A', max_results: 5 }]);
    assert.deepEqual(blocked.traces.flatMap((event) => event.toolResults || []).map((entry) => entry.result.success),
        [false, false, false, true, false]);
    const coerced = runSearch([[{ query: 5 }, '5']]);
    await coerced.result;
    assert.deepEqual(coerced.http, [{ query: '5', max_results: 5 }]);

    // 換 ID、每輪只要求一筆仍須攔截。正常的新搜尋與下一個任務不受影響。
    const cycle = runSearch(alternating.slice(0, 20).map((query) => [query]));
    await assert.rejects(cycle.result, /toolLoopDetected/);
    assert.equal(cycle.http.length, 6);
    const fullBatch = Array.from({ length: 32 }, (_, i) => 'q' + i);
    const distinct = runSearch([fullBatch]);
    await distinct.result;
    assert.equal(distinct.http.length, 32);
    const repeatedBatch = runSearch([fullBatch, fullBatch, fullBatch, fullBatch]);
    await assert.rejects(repeatedBatch.result, /toolLoopDetected/);
    assert.equal(repeatedBatch.http.length, 3 * fullBatch.length);

    // 使用者中途下新指令時，下一輪可以重新查詢，且取消仍優先於重複檢查。
    const controller = new AbortController();
    const task = { signal: controller.signal, steerBuffer: sandbox.createTaskSteerBuffer() };
    sandbox.testTask = task;
    vm.runInContext('activeAskTask = testTask;', sandbox);
    const steered = runSearch([['A'], ['A'], ['A'], ['A']], async (n) => {
        if (n === 3) {
            task.steerBuffer.enqueue({ question: '請再查一次' });
        }
        return Response.json({ results: [] });
    }, task);
    await steered.result;
    assert.equal(steered.http.length, 4);
    const cancelled = runSearch([['A', 'A']], async () => {
        controller.abort();
        return Response.json({ results: [] });
    }, task);
    await assert.rejects(cancelled.result, { name: 'AbortError' });
    assert.equal(cancelled.http.length, 1);

    // 匿名化的實際錯誤。明確額度耗盡時只送第一次，短暫限流仍可重試。
    const quota = runSearch([['A', 'B'], ['C']], async () => Response.json({
        error: 'you have reached your web search hourly request limit (ref: test)'
    }, { status: 429 }));
    await assert.rejects(quota.result, /webSearchQuotaExceeded/);
    assert.equal(quota.http.length, 1);
    assert.equal(quota.traces.filter((event) => event.type === 'tool-result').length, 1);
    const temporary = runSearch([['A']], async (n) => n === 1
        ? Response.json({ error: 'Too many requests' }, { status: 429 })
        : Response.json({ results: [] }));
    await temporary.result;
    assert.equal(temporary.http.length, 2);
    const persistent = runSearch([['A', 'B']], async () => Response.json({ error: 'Too many requests' }, { status: 429 }));
    await assert.rejects(persistent.result, /retryExhausted/);
    assert.equal(persistent.http.length, 6);

    // 網頁內容會變動，不可只看工具名稱或參數就判斷卡住。
    const reads = actions.slice(0, 6).map(({ id }, i) => ({
        id, name: 'read_page', args: i % 2 ? { mode: 'text', ref: 'e1' } : { ref: 'e1', mode: 'text' }
    }));
    let page = 0;
    sandbox.executeToolCall = async ({ id, name }) => ({ id, name, result: { success: true, data: { page: ++page } } });
    assert.equal((await sandbox.executeToolCalls(reads)).length, 6);
    sandbox.executeToolCall = async ({ id, name }) => ({ id, name, result: { success: false, message: 'not found' } });
    const results = [];
    await assert.rejects(sandbox.executeToolCalls(reads, undefined, {}, (result) => results.push(result)), /toolLoopDetected/);
    assert.equal(results.length, 3);
    console.log('tool-loop-guard: ok');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

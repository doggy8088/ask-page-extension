'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const toolImages = require('../src/lib/tool-images.js');
const compactor = require('../src/lib/context-compaction.js');
const anthropicTools = require('../src/lib/anthropic-tools.js');

const contentSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'content.js'), 'utf8');
const section = (start, end) => {
    const from = contentSource.indexOf(start);
    const to = contentSource.indexOf(end, from);
    assert.ok(from >= 0 && to > from, `找不到區段：${start}`);
    return contentSource.slice(from, to);
};
const plain = (value) => JSON.parse(JSON.stringify(value));
const jpeg = (name) => `data:image/jpeg;base64,${Buffer.from(name).toString('base64')}`;
const countImages = (value) => (JSON.stringify(value).match(/"type":"(?:image|image_url|input_image)"/g) || []).length;
const httpError = (status, body) => Object.assign(new Error(body), { status, body });

// ---------- 拒收圖片的判斷 ----------
for (const [status, body, expected] of [
    [404, 'No endpoints found that support image input', true],
    [400, 'Invalid type for messages[3].content[1].type: image_url', true],
    [400, 'this model does not support multimodal function responses', true],
    [400, 'Unsupported parameter: temperature', false],
    [429, 'image rate limit', false],
    [500, 'image decode failed', false],
    [400, "Invalid type for 'messages[2].content': expected a string, but got an array instead.", true],
    [400, "Invalid type for 'input[2].output': expected a string, but got an array instead.", true],
    [422, '{"loc":["body","messages",2,"content"],"msg":"Input should be a valid string"}', true],
    [400, 'No tool call found for function_call_output with call_id call_1.', false],
    [400, "Invalid type for 'input[2].call_id': expected a string, but got null instead. (function_call_output)", false],
    [400, 'function_result call_id does not match any function_call', false],
    [400, "Invalid 'messages[3].content': string too long.", false],
    [400, 'Unknown model revision', false]
]) {
    assert.strictEqual(toolImages.isImageRejectedError(httpError(status, body)), expected, `${status} ${body}`);
}
assert.strictEqual(toolImages.getGeminiDelivery('gemini-3.5-flash'), 'inline');
assert.strictEqual(toolImages.getGeminiDelivery('gemini-2.5-flash'), 'message');
assert.strictEqual(toolImages.getGeminiDelivery('gemini-flash-lite-latest'), 'message', '別名看不出版本，使用兩者都支援的傳法');

// ---------- 數量控制 ----------
for (const format of ['openai', 'gemini', 'anthropic']) {
    const items = [];
    for (let index = 0; index < toolImages.MAX_TOOL_IMAGES + 1; index++) {
        const results = [{ id: `c${index}`, images: [jpeg(`i${index}`)] }];
        if (format === 'anthropic') {
            const blocks = [{ type: 'tool_result', tool_use_id: `c${index}`, content: '{}' }];
            toolImages.attachToolImages(format, blocks, results, 'inline');
            items.push({ role: 'user', content: blocks });
        } else {
            items.push(format === 'openai'
                ? { role: 'tool', tool_call_id: `c${index}`, content: '{}' }
                : { type: 'function_result', call_id: `c${index}`, result: [{ type: 'text', text: '{}' }] });
            toolImages.attachToolImages(format, items, results, index % 2 ? 'message' : 'inline');
        }
        toolImages.pruneToolImages(format, items);
    }
    assert.strictEqual(countImages(items), toolImages.KEEP_TOOL_IMAGES, `${format} 超過上限時只留最新幾張`);
    assert.ok(JSON.stringify(items).includes(jpeg(`i${toolImages.MAX_TOOL_IMAGES}`).split(',')[1]), '最新的一張必須保留');
}
{
    const userImage = { role: 'user', content: [{ type: 'text', text: '看這張' }, { type: 'image_url', image_url: { url: jpeg('mine') } }] };
    const items = [userImage, { role: 'tool', tool_call_id: 'c', content: '{}' }];
    toolImages.attachToolImages('openai', items, [{ id: 'c', images: [jpeg('tool')] }], 'message');
    assert.strictEqual(toolImages.downgradeDelivery('openai', items, 'message'), 'none');
    assert.strictEqual(countImages(items[0]), 1, '不可移除使用者自己附加的圖片');
    assert.strictEqual(countImages(items.slice(1)), 0);
    assert.strictEqual(toolImages.downgradeDelivery('openai', items, 'none'), null, '沒有工具圖片時不再重試');
}

{
    const items = [{ role: 'tool', tool_call_id: 'call_0', content: 'old' }, { role: 'tool', tool_call_id: 'call_0', content: 'new' }];
    toolImages.attachToolImages('openai', items, [{ id: 'call_0', images: [jpeg('x')] }], 'inline');
    assert.deepStrictEqual([countImages(items[0]), countImages(items[1])], [0, 1], 'call id 重複時要附加到最新一輪');
}

// ---------- 上下文壓縮 ----------
{
    const image = (name) => ({ type: 'image_url', image_url: { url: jpeg(name) } });
    const items = [{ role: 'user', content: [{ type: 'text', text: '看這張' }, image('mine')] }];
    for (const id of ['a', 'b']) {
        items.push({ role: 'assistant', content: null, tool_calls: [{ id, function: { name: 'take_screenshot', arguments: '{}' } }] });
        items.push({ role: 'tool', tool_call_id: id, content: '{}' });
        toolImages.attachToolImages('openai', items, [{ id, images: [jpeg(id)] }], 'message');
    }
    const stripped = compactor.stripImagesAndShrinkToolOutputs('openai', items, 4000);
    assert.strictEqual(countImages(stripped[0]), 1, '截圖訊息不可擠掉使用者最後附上的圖片');
    assert.strictEqual(countImages(stripped[3]), 0, '舊的工具截圖要移除');
    assert.strictEqual(countImages(stripped[6]), 1, '最新的工具截圖要保留');
    assert.strictEqual(countImages(compactor.stripImagesAndShrinkToolOutputs('openai', items, 4000, { stripAllImages: true })), 0);
    assert.deepStrictEqual(compactor.groupAtomicUnits('openai', items).map((unit) => unit.length), [1, 3, 3], '截圖訊息與工具呼叫不可拆開');
}
{
    const items = [
        { type: 'user_input', content: [{ type: 'text', text: 'q' }] },
        { type: 'function_call', id: 'a', name: 'take_screenshot', arguments: {} },
        { type: 'function_result', call_id: 'a', result: [{ type: 'text', text: '{}' }] },
        { type: 'function_call', id: 'b', name: 'take_screenshot', arguments: {} },
        { type: 'function_result', call_id: 'b', result: [{ type: 'text', text: '{}' }] }
    ];
    toolImages.attachToolImages('gemini', items, [{ id: 'a', images: [jpeg('a')] }, { id: 'b', images: [jpeg('b')] }], 'inline');
    const stripped = compactor.stripImagesAndShrinkToolOutputs('gemini', items, 4000);
    assert.strictEqual(countImages(stripped[2]), 0, 'function_result 的舊圖片也要移除');
    assert.strictEqual(countImages(stripped[4]), 1);
    assert.strictEqual(countImages(compactor.stripImagesAndShrinkToolOutputs('gemini', items, 4000, { stripAllImages: true })), 0);
}
{
    const items = [{ role: 'assistant', content: null, tool_calls: [{ id: 'a' }] }, { role: 'tool', tool_call_id: 'a', content: '{"ok":true}' }];
    toolImages.attachToolImages('openai', items, [{ id: 'a', images: [jpeg('secret-base64')] }], 'inline');
    const transcript = compactor.buildCompactionTranscript('openai', [items]);
    assert.ok(transcript.includes('"ok":true'));
    assert.ok(!transcript.includes(jpeg('secret-base64').split(',')[1]), '摘要提示詞不可夾帶 base64');
}

// ---------- 清理過舊圖片後再改用獨立訊息 ----------
{
    const items = [];
    for (let index = 0; index <= toolImages.MAX_TOOL_IMAGES; index++) {
        items.push({ role: 'assistant', content: null, tool_calls: [{ id: `p${index}` }] }, { role: 'tool', tool_call_id: `p${index}`, content: `r${index}` });
        toolImages.attachToolImages('openai', items, [{ id: `p${index}`, images: [jpeg(`p${index}`)] }], 'inline');
    }
    toolImages.pruneToolImages('openai', items);
    assert.strictEqual(toolImages.downgradeDelivery('openai', items, 'inline'), 'message');
    const results = items.filter((item) => item.role === 'tool');
    assert.ok(results.every((item) => typeof item.content === 'string'), '只剩文字的舊結果也要轉回字串');
    assert.match(results[0].content, /^r0\n./, '保留原本的結果與圖片已省略的說明');
    assert.strictEqual(countImages(items), toolImages.KEEP_TOOL_IMAGES, '保留的圖片移到獨立訊息，不可遺失');
}

// ---------- 三個工具迴圈 ----------
function createSandbox() {
    const sandbox = {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        AskPageToolImages: toolImages,
        AskPageAnthropicTools: anthropicTools,
        DEFAULT_OPENAI_STYLE_MAX_OUTPUT_TOKENS: 100,
        GEMINI_INTERACTIONS_URL: 'https://example.invalid',
        GEMINI_API_REVISION: 'test',
        conversationHistory: [],
        getToolCallMaxRounds: async () => 5,
        loadAgentToolOutputLimits: async () => {},
        throwIfAskTaskCancelled() {},
        getLocalizedText: (key) => key,
        formatRoundStatus: (_round, message) => message,
        formatToolNameList: (names) => names.join(', '),
        formatToolDisplayName: (name) => name,
        parseToolArguments: (raw) => (typeof raw === 'string' ? JSON.parse(raw) : raw),
        getModelToolResultText: (value) => JSON.stringify(value),
        buildModelToolResultPayload: (value) => value,
        sendRequestWithPromptCacheKeyFallback: (send, body) => send(body),
        getOpenAIPrimaryChoice: (data) => data.choices[0],
        getOpenAIReasoningSummaries: () => [],
        getAssistantMessageText: (message) => message.content,
        isLikelyToolUnsupportedError: () => false,
        isGeminiFreeTierQuotaError: () => false,
        buildAnthropicThinkingBlocks: anthropicTools.buildAnthropicThinkingBlocks,
        buildAnthropicAssistantBlocks: anthropicTools.buildAnthropicAssistantBlocks,
        buildAnthropicToolResultBlock: anthropicTools.buildAnthropicToolResultBlock,
        collectAnthropicWebSearchCitations: () => [],
        buildToolExecutionSummary: () => '',
        normalizeInputImageDataUrls: () => [],
        getPageConversationContext: async () => ({ conversationContextText: 'page', systemPrompt: 'system' }),
        createGeminiServiceWorkerFetch: () => async () => {},
        getGeminiMaxOutputTokens: () => 100,
        buildGeminiConversationSteps: () => [],
        buildGeminiThinkingConfig: () => ({}),
        getGeminiToolDefinitions: () => [],
        getGeminiInteractionText: (data) => data.text || '',
        getOpenAIResponsesToolDefinitions: () => [],
        executeToolCalls: async (calls) => calls.map((call) => ({
            id: call.id,
            name: call.name,
            result: { success: true, message: call.name },
            ...(call.name === 'take_screenshot' ? { images: [jpeg(call.id)] } : {})
        }))
    };
    vm.createContext(sandbox);
    vm.runInContext([
        section('function toToolSummaryEntry(', 'function buildToolExecutionSummary('),
        section('const MAX_TOOL_CALLS_PER_ROUND', 'function buildTextProviderTurnMessage('),
        section('    function toResponsesMessageContent(', '    function getResponsesApiOutputText('),
        section('    async function runOpenAIStyleToolLoop(', '    async function runGeminiToolLoop('),
        section('    async function runGeminiToolLoop(', '    async function askGemini('),
        section('    async function runAnthropicToolLoop(', '    async function askAnthropic('),
        'Object.assign(globalThis, { runOpenAIStyleToolLoop, runGeminiToolLoop, runAnthropicToolLoop, buildResponsesApiRequestBody });'
    ].join('\n'), sandbox);
    return sandbox;
}

// 第一輪同時呼叫截圖與另一個工具，之後可插入錯誤，最後取得答案。
async function runOpenAI({ delivery, errors = [], responsesApi = false }) {
    const sandbox = createSandbox();
    const bodies = [];
    const toolState = { delivery };
    const result = await sandbox.runOpenAIStyleToolLoop({
        providerLabel: 'test',
        initialMessages: [{ role: 'user', content: 'q' }],
        toolContext: { toolImages: toolState },
        buildRequestBody: (messages) => plain(responsesApi ? sandbox.buildResponsesApiRequestBody(messages, {}) : { messages }),
        sendRequest: async (body) => {
            bodies.push(body);
            if (bodies.length === 1) {
                return { choices: [{ message: { tool_calls: ['take_screenshot', 'find'].map((name, index) => ({ id: `c${index}`, function: { name, arguments: '{}' } })) } }] };
            }
            const error = errors.shift();
            if (error) {
                throw error;
            }
            return { choices: [{ message: { content: 'done' } }] };
        }
    });
    assert.strictEqual(result.answer, 'done');
    return { bodies, toolState, last: bodies[bodies.length - 1] };
}

(async () => {
    // Chat Completions：tool 訊息只能放文字，圖片排在同一輪所有工具結果之後
    {
        const { last } = await runOpenAI({ delivery: 'message' });
        assert.deepStrictEqual(last.messages.map((message) => message.role), ['user', 'assistant', 'tool', 'tool', 'user']);
        assert.ok(last.messages.slice(2, 4).every((message) => typeof message.content === 'string'));
        assert.match(last.messages[4].content[0].text, /not a new user instruction/);
        assert.strictEqual(last.messages[4].content[1].image_url.url, jpeg('c0'));
    }

    // Responses API：圖片放在對應的 function_call_output 內
    {
        const { last } = await runOpenAI({ delivery: 'inline', responsesApi: true });
        const outputs = last.input.filter((item) => item.type === 'function_call_output');
        assert.deepStrictEqual(outputs[0].output.map((part) => part.type), ['input_text', 'input_image']);
        assert.strictEqual(outputs[0].output[1].image_url, jpeg('c0'));
        assert.strictEqual(typeof outputs[1].output, 'string', '沒有圖片的工具結果維持字串');
    }

    // 拒收時依序降級並記住結果
    {
        const rejected = () => httpError(400, 'Invalid image_url in function_call_output');
        const once = await runOpenAI({ delivery: 'inline', responsesApi: true, errors: [rejected()] });
        assert.strictEqual(once.toolState.delivery, 'message');
        assert.strictEqual(typeof once.last.input.find((item) => item.type === 'function_call_output').output, 'string');
        assert.strictEqual(countImages(once.last.input[once.last.input.length - 1]), 1);

        const twice = await runOpenAI({ delivery: 'inline', responsesApi: true, errors: [rejected(), rejected()] });
        assert.strictEqual(twice.toolState.delivery, 'none');
        assert.strictEqual(countImages(twice.last), 0);
        assert.match(JSON.stringify(twice.last), /does not accept images/, '要讓模型知道改用文字工具');

        await assert.rejects(runOpenAI({ delivery: 'message', errors: [rejected(), rejected()] }), /image_url/, '移除圖片後仍失敗就回報原本的錯誤');
        await assert.rejects(runOpenAI({ delivery: 'message', errors: [httpError(400, 'bad temperature')] }), /temperature/, '與圖片無關的錯誤不可重試');
    }

    // Anthropic：圖片放在 tool_result 內；拒收時移除
    for (const reject of [false, true]) {
        const sandbox = createSandbox();
        const bodies = [];
        const toolState = { delivery: 'inline' };
        const result = await sandbox.runAnthropicToolLoop({
            providerLabel: 'test',
            initialMessages: [{ role: 'user', content: 'q' }],
            toolContext: { toolImages: toolState },
            buildRequestBody: (messages) => plain({ messages }),
            sendRequest: async (body) => {
                bodies.push(body);
                if (bodies.length === 1) {
                    return { content: [{ type: 'tool_use', id: 'c0', name: 'take_screenshot', input: {} }] };
                }
                if (reject && bodies.length === 2) {
                    throw httpError(400, 'image input is not supported');
                }
                return { content: [{ type: 'text', text: 'done' }] };
            }
        });
        assert.strictEqual(result.answer, 'done');
        const [block] = bodies[bodies.length - 1].messages[2].content;
        assert.strictEqual(block.type, 'tool_result');
        if (reject) {
            assert.strictEqual(toolState.delivery, 'none');
            assert.strictEqual(countImages(block), 0);
        } else {
            assert.deepStrictEqual(block.content[1], {
                type: 'image',
                source: { type: 'base64', media_type: 'image/jpeg', data: jpeg('c0').split(',')[1] }
            });
        }
    }

    // Gemini：兩種傳法都不可把圖片存進對話紀錄
    for (const delivery of ['inline', 'message']) {
        const sandbox = createSandbox();
        const bodies = [];
        sandbox.fetchJsonWithRetry = async ({ options }) => {
            bodies.push(JSON.parse(options.body));
            return bodies.length === 1
                ? { status: 'requires_action', steps: [{ type: 'function_call', id: 'c0', name: 'take_screenshot', arguments: { mode: 'viewport' } }] }
                : { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'done' }] }], text: 'done' };
        };
        const { steps } = await sandbox.runGeminiToolLoop({
            apiKey: 'k', selectedModel: 'gemini-3.5-flash', toolContext: { toolImages: { delivery } }
        });
        const last = bodies[1].input[bodies[1].input.length - 1];
        assert.strictEqual(last.type, delivery === 'inline' ? 'function_result' : 'user_input');
        const parts = last.type === 'function_result' ? last.result : last.content;
        assert.deepStrictEqual(parts[1], { type: 'image', mime_type: 'image/jpeg', data: jpeg('c0').split(',')[1] });
        assert.deepStrictEqual(plain(steps).map((step) => step.type), ['function_call', 'function_result', 'model_output']);
        assert.strictEqual(countImages(steps), 0, '保存的 geminiSteps 不可含有圖片');
    }

    // Gemini 拒收圖片時依序改用獨立訊息、移除圖片，每次都重送同一輪
    for (const [delivery, rejections, expected] of [['inline', 1, 'message'], ['inline', 2, 'none'], ['message', 1, 'none']]) {
        const sandbox = createSandbox();
        const bodies = [];
        const toolState = { delivery };
        sandbox.fetchJsonWithRetry = async ({ options }) => {
            bodies.push(JSON.parse(options.body));
            if (bodies.length === 1) {
                return { status: 'requires_action', steps: [{ type: 'function_call', id: 'c0', name: 'take_screenshot', arguments: {} }] };
            }
            if (bodies.length <= 1 + rejections) {
                throw httpError(400, 'Multimodal function_result is not supported for this model');
            }
            return { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'done' }] }], text: 'done' };
        };
        const { text, steps } = await sandbox.runGeminiToolLoop({
            apiKey: 'k', selectedModel: 'gemini-flash-lite-latest', toolContext: { toolImages: toolState }
        });
        assert.strictEqual(text, 'done');
        assert.strictEqual(toolState.delivery, expected);
        assert.strictEqual(bodies.length, 2 + rejections, '拒收時要重送同一輪');
        const { input } = bodies[bodies.length - 1];
        assert.strictEqual(countImages(input), expected === 'none' ? 0 : 1);
        assert.strictEqual(input.filter((item) => item.type === 'function_call').length, 1, '重送不可重複工具呼叫');
        assert.strictEqual(countImages(steps), 0);
    }

    console.log('tool-images tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

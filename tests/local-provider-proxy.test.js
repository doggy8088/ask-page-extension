'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');
const base = 'http://localhost:8317/v1';
const ollamaBase = 'http://127.0.0.1:11434/v1';
const localBase = 'http://192.168.1.2:8000/api/v1';
const configured = localBase + '?tenant=test#ui';
const providers = [
    { type: 'openai-compatible', openaiCompatibleEndpoint: base + '/' },
    { type: 'openai-compatible', openaiCompatibleEndpoint: 'https://example.com/v1' },
    { type: 'ollama', ollamaEndpoint: ollamaBase },
    { type: 'openai-compatible', openaiCompatibleEndpoint: configured }
];
let connectWorker;
let request;
const timers = new Map();
let platformChecks = 0;
function connect({ name }) {
    const ports = [0, 1].map(side => ({
        name,
        onMessage: { addListener(fn) { this.receive = fn; } },
        onDisconnect: { addListener(fn) { this.receive = fn; } },
        disconnect() { ports[1 - side].onDisconnect.receive(); },
        postMessage(message) { ports[1 - side].onMessage.receive(message); }
    }));
    connectWorker(ports[1]);
    return ports[0];
}
const sandbox = {
    URL, Response, Headers, ReadableStream, TextEncoder, TextDecoder, AbortController,
    AskPagePlatform: { name: 'chrome' },
    setInterval(fn, delay) {
        timers.set(fn, delay);
        return fn;
    },
    clearInterval(fn) { timers.delete(fn); },
    throwIfAskTaskCancelled() {},
    createAskTaskCancellationError: () => new Error('cancelled'),
    chrome: {
        runtime: {
            connect,
            onConnect: { addListener(fn) { connectWorker = fn; } },
            async getPlatformInfo() { platformChecks++; }
        },
        storage: { local: { get: async () => ({ PROVIDERS: providers }) } }
    },
    fetch: async (url, options) => {
        request = { url, options };
        return new Response('data: 測試\n\n');
    }
};
vm.createContext(sandbox);
vm.runInContext(read('endpoint-utils.js'), sandbox);
const content = read('content.js');
const worker = read('background.js');
vm.runInContext(content.slice(content.indexOf('function createServiceWorkerProxyError('), content.indexOf('function createOllamaCloudServiceWorkerFetch(')), sandbox);
vm.runInContext(worker.slice(worker.indexOf('const LLM_API_FETCH_PORT'), worker.indexOf('// Add message listener for debugging')), sandbox);

function checkWorkerActivity() {
    assert.equal(timers.size, 1, '本機請求等候期間應持續維持背景服務');
    const [[tick, delay]] = timers;
    assert.ok(delay > 0 && delay < 30000);
    const before = platformChecks;
    tick();
    assert.equal(platformChecks, before + 1);
}

(async () => {
    assert.equal(sandbox.getOpenAICompatibleFetch('openai-compatible', 'Remote', '', 'https://example.com/v1'), sandbox.fetch);
    for (const [type, url, key] of [
        ['openai-compatible', base + '/responses', 'test-key'],
        ['openai-compatible', base + '/chat/completions', ''],
        ['ollama', ollamaBase + '/chat/completions', '']
    ]) {
        const proxy = sandbox.getOpenAICompatibleFetch(type, 'Local', key, url);
        assert.notEqual(proxy, sandbox.fetch);
        const body = JSON.stringify({ model: 'test' });
        const response = await proxy(url, { method: 'POST', body });
        assert.equal(await response.text(), 'data: 測試\n\n');
        assert.equal(request.url, url);
        assert.equal(request.options.body, body);
        assert.equal(request.options.redirect, 'error');
        assert.equal(request.options.headers.Authorization, key ? 'Bearer ' + key : undefined);
        assert.equal(timers.size, 0);
    }
    for (const url of [base + '/admin', 'http://localhost:9999/v1/responses', 'https://example.com/v1/responses']) {
        await assert.rejects(sandbox.getServiceWorkerRequestUrl('openai-compatible', url), /端點/);
    }
    // API 名稱必須出現在路徑中，不能附加在查詢參數或片段之後。
    await assert.rejects(sandbox.getServiceWorkerRequestUrl('openai-compatible', configured + '/responses'), /端點/);
    await assert.rejects(sandbox.getServiceWorkerRequestUrl('openai-compatible', localBase + '/responses?tenant=other'), /端點/);
    const urls = sandbox.AskPageEndpoint.getOpenAICompatibleUrls(configured);
    assert.equal(urls.responses, localBase + '/responses?tenant=test');
    assert.equal(urls.chatCompletions, localBase + '/chat/completions?tenant=test');
    for (const url of Object.values(urls)) {
        assert.equal(await sandbox.getServiceWorkerRequestUrl('openai-compatible', url), url);
        assert.deepEqual(sandbox.AskPageEndpoint.getOpenAICompatibleUrls(url), urls);
    }

    const proxy = sandbox.getOpenAICompatibleFetch('openai-compatible', 'Local', '', base);
    const options = { method: 'POST', body: '{}' };
    // 讀取儲存設定期間就取消，不應再發出請求或啟動計時器。
    const early = new AbortController();
    request = null;
    const stopped = proxy(base + '/responses', { ...options, signal: early.signal });
    early.abort();
    await assert.rejects(stopped, /cancelled/);
    await new Promise(setImmediate);
    assert.equal(request, null);
    assert.equal(timers.size, 0);

    // 即使呼叫端尚未關閉 Port，背景服務也必須在請求結束時主動停止計時。
    const port = connect({ name: vm.runInContext('LLM_API_FETCH_PORT', sandbox) });
    const messages = [];
    port.onMessage.addListener(message => messages.push(message.type));
    port.postMessage({ type: 'request', providerType: 'openai-compatible', endpoint: base + '/responses', requestBody: {} });
    await new Promise(setImmediate);
    assert.deepEqual(messages, ['response-start', 'chunk', 'complete']);
    assert.equal(timers.size, 0);
    port.disconnect();

    // 分別停在回應標頭之前及兩段串流之間，觸發背景服務的計時器。
    let sendHeaders;
    let stream;
    sandbox.fetch = () => new Promise(resolve => { sendHeaders = resolve; });
    const pending = proxy(base + '/responses', options);
    await new Promise(setImmediate);
    checkWorkerActivity();
    sendHeaders(new Response(new ReadableStream({ start(controller) { stream = controller; } })));
    const response = await pending;
    stream.enqueue(new TextEncoder().encode('start'));
    await new Promise(setImmediate);
    checkWorkerActivity();
    stream.enqueue(new TextEncoder().encode(' end'));
    stream.close();
    assert.equal(await response.text(), 'start end');
    assert.equal(timers.size, 0);

    // 模擬上游尚未處理取消，Port 中斷時就必須停止計時並取消請求。
    sandbox.AskPagePlatform.name = 'edge';
    let upstreamSignal;
    sandbox.fetch = (_, { signal }) => {
        upstreamSignal = signal;
        return new Promise(() => {});
    };
    const controller = new AbortController();
    const ollama = sandbox.getOpenAICompatibleFetch('ollama', 'Ollama', '', ollamaBase);
    const cancelled = ollama(ollamaBase + '/chat/completions', { ...options, signal: controller.signal });
    await new Promise(setImmediate);
    checkWorkerActivity();
    controller.abort();
    await assert.rejects(cancelled, /cancelled/);
    assert.equal(upstreamSignal.aborted, true);
    assert.equal(timers.size, 0);

    sandbox.fetch = async () => { throw new Error('offline'); };
    await assert.rejects(proxy(base + '/responses', options), /offline/);
    assert.equal(timers.size, 0);

    // 雲端請求與 Safari 背景頁不啟動本機推論的計時器。
    sandbox.fetch = async () => {
        assert.equal(timers.size, 0);
        return new Response('ok');
    };
    const cloud = sandbox.createServiceWorkerFetch({
        providerType: 'ollama-cloud', apiKey: 'test-key', getEndpoint: () => 'chat/completions'
    });
    assert.equal(await (await cloud('https://ollama.com/v1/chat/completions', options)).text(), 'ok');
    sandbox.AskPagePlatform.name = 'safari';
    assert.equal(await (await proxy(base + '/responses', options)).text(), 'ok');
    console.log('local-provider-proxy: ok');
})();

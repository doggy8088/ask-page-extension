'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');
const base = 'http://localhost:8317/v1';
const providers = [
    { type: 'openai-compatible', openaiCompatibleEndpoint: base + '/' },
    { type: 'openai-compatible', openaiCompatibleEndpoint: 'https://example.com/v1' },
    { type: 'ollama', ollamaEndpoint: 'http://127.0.0.1:11434/v1' }
];
let connectWorker;
let request;
function connect({ name }) {
    const ports = [0, 1].map(side => ({
        name,
        onMessage: { addListener(fn) { this.receive = fn; } },
        onDisconnect: { addListener() {} },
        disconnect() {},
        postMessage(message) { ports[1 - side].onMessage.receive(message); }
    }));
    connectWorker(ports[1]);
    return ports[0];
}
const sandbox = {
    URL, Response, Headers, ReadableStream, TextEncoder, TextDecoder, AbortController,
    throwIfAskTaskCancelled() {},
    chrome: {
        runtime: { connect, onConnect: { addListener(fn) { connectWorker = fn; } } },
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

(async () => {
    assert.equal(sandbox.getOpenAICompatibleFetch('openai-compatible', 'Remote', '', 'https://example.com/v1'), sandbox.fetch);
    for (const [type, url, key] of [
        ['openai-compatible', base + '/responses', 'test-key'],
        ['openai-compatible', base + '/chat/completions', ''],
        ['ollama', 'http://127.0.0.1:11434/v1/chat/completions', '']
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
    }
    for (const url of [base + '/admin', 'http://localhost:9999/v1/responses', 'https://example.com/v1/responses']) {
        await assert.rejects(sandbox.getServiceWorkerRequestUrl('openai-compatible', url), /端點/);
    }
    console.log('local-provider-proxy: ok');
})();

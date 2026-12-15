'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
const settingsScript = fs.readFileSync(path.join(rootDir, 'src', 'settings.js'), 'utf8');
const settingsHtml = fs.readFileSync(path.join(rootDir, 'src', 'settings.html'), 'utf8');
const contentScript = fs.readFileSync(path.join(rootDir, 'src', 'content.js'), 'utf8');
const backgroundScript = fs.readFileSync(path.join(rootDir, 'src', 'background.js'), 'utf8');

const sandbox = {
    console,
    document: {
        addEventListener() {}
    }
};

sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(`${settingsScript}\nglobalThis.__ollamaCloudModels = PREDEFINED_MODELS['ollama-cloud'];`, sandbox, {
    filename: 'settings.js'
});

const expectedModels = [
    'deepseek-v4.1-flash:1017',
    'deepseek-v4.1-flash:1214',
    'deepseek-v4-pro',
    'glm-5.4',
    'mimo-v2.6-pro',
    'mimo-v2.6-flash',
    'muse-spark-open',
    'minimax-m3.1-flash',
    'minimax-m3',
    'kimi-k3',
    'gemma4:31b',
    'inkling-2-small'
];

const actualModels = Array.from(sandbox.__ollamaCloudModels);
assert.deepStrictEqual(actualModels, expectedModels);
assert.strictEqual(new Set(actualModels).size, actualModels.length);

// 新增 Ollama Cloud Provider 時，設定頁預設勾選內建清單第一項。
assert.strictEqual(expectedModels[0], 'deepseek-v4.1-flash:1017');
assert.match(settingsScript, /ollamaCloudModels\[0\]/);

assert.match(settingsHtml, /<option value="ollama-cloud"[^>]*data-i18n="providerOllamaCloud"[^>]*>Ollama Cloud<\/option>/);
assert.match(settingsHtml, /id="modalOllamaCloudApiKey"/);
assert.match(settingsHtml, /id="modalOllamaCloudModelsList"/);
assert.match(settingsHtml, /id="modalOllamaCloudWebSearch"/);
assert.match(settingsHtml, /https:\/\/docs\.ollama\.com\/capabilities\/web-search/);
assert.match(settingsHtml, /data-provider-type="ollama-cloud" data-action="fetch-models"/);

assert.match(settingsScript, /url = 'https:\/\/ollama\.com\/v1\/models';/);
assert.match(settingsScript, /headers\['Authorization'\] = `Bearer \$\{apiKey\}`;/);
assert.match(settingsScript, /modalOllamaCloudWebSearch\.checked = !!provider\.webSearchEnabled/);
assert.match(settingsScript, /providerData\.webSearchEnabled = modalOllamaCloudWebSearch\.checked/);
assert.match(contentScript, /providerType === 'ollama-cloud'/);
assert.match(contentScript, /endpoint = 'https:\/\/ollama\.com\/v1';/);
assert.match(contentScript, /'ollama-cloud'\]\.includes\(activeConfig\.type\)/);
assert.match(contentScript, /chrome\.runtime\.connect\(\{ name: LLM_API_FETCH_PORT \}\)/);
assert.match(contentScript, /createOllamaCloudServiceWorkerFetch\(apiKey\)/);
assert.match(contentScript, /name: 'web_search'/);
assert.match(contentScript, /required: \['query'\]/);
assert.match(contentScript, /const OLLAMA_CLOUD_WEB_SEARCH_ENDPOINT = 'api\/web_search';/);
assert.match(contentScript, /\$\{OLLAMA_CLOUD_API_ORIGIN\}\/\$\{OLLAMA_CLOUD_WEB_SEARCH_ENDPOINT\}/);
assert.match(contentScript, /includeWebSearch: webSearchEnabled/);
assert.match(contentScript, /fetchImpl: providerFetch/);

assert.match(backgroundScript, /chrome\.runtime\.onConnect\.addListener/);
assert.match(backgroundScript, /const OLLAMA_CLOUD_API_BASE_URL = 'https:\/\/ollama\.com\/v1';/);
assert.match(backgroundScript, /const OLLAMA_CLOUD_WEB_SEARCH_ENDPOINT = 'api\/web_search';/);
assert.match(backgroundScript, /const OLLAMA_CLOUD_WEB_SEARCH_URL = 'https:\/\/ollama\.com\/api\/web_search';/);
assert.match(backgroundScript, /OLLAMA_CLOUD_ALLOWED_ENDPOINTS = new Set\(\[/);
assert.match(backgroundScript, /getServiceWorkerRequestUrl\(providerType, endpoint\)/);
assert.match(backgroundScript, /'Authorization':\s*'Bearer ' \+ apiKey/);

console.log('ollama-cloud-provider: ok');

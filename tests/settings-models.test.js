'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const settings = fs.readFileSync(path.join(__dirname, '..', 'src', 'settings.js'), 'utf8');
const start = settings.indexOf('    function renderModalModelsList(');
const end = settings.indexOf('    async function migrateOldSettings()', start);
assert.ok(start > 0 && end > start);

const checkboxes = [];
const container = {
    set innerHTML(value) { checkboxes.length = 0; },
    appendChild(label) { checkboxes.push(label.children[0]); },
    querySelectorAll(selector) {
        return selector.endsWith(':checked') ? checkboxes.filter(cb => cb.checked) : checkboxes;
    }
};
const excluded = [
    'lyria-3', 'gemini-transcribe-preview', 'gemini-computer-use-preview',
    'gemini-flash-tts', 'gemini-omni', 'gemini-flash-image-preview',
    'gemini-nano-banana', 'nano-banana-pro', 'gemini-robotics-er', 'antigravity-agent'
];
const sandbox = {
    document: {
        addEventListener() {},
        createElement: () => ({ style: {}, children: [], appendChild(node) { this.children.push(node); } }),
        createTextNode: text => text
    },
    container,
    AskPageEndpoint: { validateEndpoint: normalized => ({ ok: true, normalized }) },
    fetch: async () => Response.json({ models: [
        ...excluded.map(id => ({ name: 'models/' + id, supportedGenerationMethods: ['generateContent'] })),
        { name: 'models/gemini-embedding', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-10', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemma-5' }
    ] }),
    showLocalizedStatus(key, args) { assert.strictEqual(args.count, 2); }
};
vm.createContext(sandbox);
vm.runInContext(`${settings}
    modalGeminiApiKey = { value: 'test' };
    modalGeminiModelsList = container;
    modalOllamaEndpoint = { value: 'http://localhost:11434/v1' };
    modalOllamaModel = { value: 'local-2' };
    ${settings.slice(start, end)}
`, sandbox);

(async () => {
    const models = ['model-2', 'model-10', 'model-2', 'z-custom'];
    sandbox.renderModalModelsList(container, models, ['model-2']);
    assert.deepStrictEqual(checkboxes.map(cb => cb.value), ['z-custom', 'model-10', 'model-2']);
    assert.deepStrictEqual(models, ['model-2', 'model-10', 'model-2', 'z-custom']);
    await sandbox.fetchAndRenderModels('gemini');
    const ids = checkboxes.map(cb => cb.value);
    assert.deepStrictEqual(checkboxes.filter(cb => cb.checked).map(cb => cb.value), ['model-2']);
    assert.ok(ids.includes('gemini-4-helium'));
    assert.ok(ids.includes('gemma-5') && ids.includes('gemini-10'));
    assert.ok(ids.indexOf('gemini-10') < ids.indexOf('gemini-4-carbon'));
    assert.deepStrictEqual(ids.filter(id => excluded.includes(id) || id === 'gemini-embedding'), []);

    sandbox.fetch = async () => Response.json({ data: [{ id: 'local-2' }, { id: 'local-10' }] });
    sandbox.prompt = (message, selected) => {
        assert.ok(message.endsWith('local-10\nlocal-2'));
        assert.strictEqual(selected, 'local-2');
        return null;
    };
    await sandbox.fetchCustomEndpointModels('ollama');
    console.log('settings-models: ok');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

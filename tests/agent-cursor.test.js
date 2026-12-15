'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
for (const platform of ['chrome', 'edge', 'safari']) {
    const scripts = JSON.parse(read(`dist/${platform}/manifest.json`)).content_scripts[0].js;
    assert(scripts.indexOf('agent-glow.js') < scripts.indexOf('agent-cursor.js'));
    assert(scripts.indexOf('agent-cursor.js') < scripts.indexOf('content.js'));
    const build = {};
    vm.runInNewContext(read(`dist/${platform}/agent-glow.js`), build);
    vm.runInNewContext(read(`dist/${platform}/agent-cursor.js`), build);
    assert.strictEqual(build.AskPageAgentCursor.normalize({ color: '#abc' }).color, '#AABBCC');
}

function node() {
    return {
        style: {}, children: [], isConnected: true,
        setAttribute(key, value) { this[key] = value; },
        appendChild(child) { this.children.push(child); },
        prepend(child) { this.children.unshift(child); },
        remove() { this.isConnected = false; },
        animate() {}
    };
}

let reduced = false;
let frame;
let expire;
const document = Object.assign(new EventTarget(), { createElement: node, createElementNS: node });
const sandbox = {
    document,
    window: { innerWidth: 1000, innerHeight: 800, matchMedia: () => ({ matches: reduced }) },
    performance: { now: () => 0 },
    requestAnimationFrame(callback) { frame = callback; return 1; },
    cancelAnimationFrame() { frame = null; },
    setTimeout(callback) { expire = callback; }
};
vm.createContext(sandbox);
vm.runInContext(read('src/agent-glow.js'), sandbox);
vm.runInContext(read('src/agent-cursor.js'), sandbox);
const api = sandbox.AskPageAgentCursor;
const host = node();
const target = { isConnected: true, getBoundingClientRect: () => ({ left: 80, top: 90, width: 40, height: 20 }) };

(async () => {
    const invalid = api.normalize({ style: 'constructor', color: 'red;display:none' });
    assert.strictEqual(invalid.style, 'arrow');
    assert.strictEqual(invalid.color, '#3085FF');
    await api.approach(host, target, { style: 'off' });
    assert.strictEqual(host.children.length, 0);

    const pending = api.approach(host, target, { style: 'hand', color: '#abc' });
    const layer = host.children[0];
    assert.match(layer.style.cssText, /pointer-events:none/);
    assert.strictEqual(layer.children[0].children[0].fill, '#AABBCC');
    assert.strictEqual(layer.style.transform, 'translate3d(240px,190px,0)');
    frame(100);
    assert.notStrictEqual(layer.style.transform, 'translate3d(100px,100px,0)');
    target.getBoundingClientRect = () => ({ left: 300, top: 200, width: 40, height: 20 });
    frame(500);
    await pending;
    assert.strictEqual(layer.style.transform, 'translate3d(320px,210px,0)');
    assert.strictEqual(layer.children.length, 2, '點擊波紋');
    const oldExpire = expire;

    const controller = new AbortController();
    const cancel = api.approach(host, target, {}, controller.signal);
    assert.strictEqual(host.children[1].style.transform, layer.style.transform);
    oldExpire();
    assert(host.children[1].isConnected);
    controller.abort();
    await cancel;
    assert(!host.children[1].isConnected);
    assert.strictEqual(frame, null);

    const move = api.approach(host, target, {}, null, { type: 'mousemove', clientX: 100, clientY: 30 });
    await api.approach(host, target, {}, null, { type: 'mousemove', clientX: 105, clientY: 35 });
    frame(800);
    await move;
    assert.strictEqual(host.children.length, 3);
    assert.strictEqual(host.children[2].style.transform, 'translate3d(105px,35px,0)');
    assert.strictEqual(host.children[2].children.length, 1, '移動不應顯示點擊波紋');

    reduced = true;
    await api.approach(host, target, { style: 'dot' });
    assert.strictEqual(frame, null);
    assert.strictEqual(host.children[3].style.transform, 'translate3d(320px,210px,0)');
    expire();
    assert(!host.children[3].isConnected);
    console.log('agent-cursor: ok');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});

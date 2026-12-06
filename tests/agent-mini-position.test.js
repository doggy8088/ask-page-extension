'use strict';

// 代理執行中指示器的位置：記憶的位置要完整落在視窗內才沿用，否則回到右下角；拖曳時不可拖出視窗。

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

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(`const AGENT_MINI_DEFAULT_MARGIN = 24;
${section(contentSource, 'function getAgentMiniDefaultPosition', 'function closeActiveDialog()')}
globalThis.resolveAgentMiniPosition = resolveAgentMiniPosition;
globalThis.clampAgentMiniPosition = clampAgentMiniPosition;`, sandbox, { filename: 'content.js#agent-mini' });

const viewport = { width: 1280, height: 800 };
const size = { width: 56, height: 56 };
const resolve = (saved, vp = viewport, sz = size) => ({ ...sandbox.resolveAgentMiniPosition(saved, vp, sz) });
const clamp = (left, top, vp = viewport, sz = size) => ({ ...sandbox.clampAgentMiniPosition(left, top, vp, sz) });
const defaultPosition = { left: 1280 - 56 - 24, top: 800 - 56 - 24, isDefault: true };

// 沒有記憶或記憶格式錯誤：放在右下角，距離邊緣 24px
assert.deepStrictEqual(resolve(null), defaultPosition);
assert.deepStrictEqual(resolve(undefined), defaultPosition);
assert.deepStrictEqual(resolve({ left: 'x', top: 10 }), defaultPosition);
assert.deepStrictEqual(resolve({ left: 10 }), defaultPosition, '缺少 top 時視為沒有記憶');

// 記憶的位置完整落在視窗內：沿用
assert.deepStrictEqual(resolve({ left: 100, top: 200 }), { left: 100, top: 200, isDefault: false });
assert.deepStrictEqual(resolve({ left: 0, top: 0 }), { left: 0, top: 0, isDefault: false }, '貼齊左上角仍在視窗內');
assert.deepStrictEqual(
    resolve({ left: 1280 - 56, top: 800 - 56 }),
    { left: 1224, top: 744, isDefault: false },
    '貼齊右下角仍在視窗內'
);

// 記憶的位置有任何一部分超出視窗：重置到預設位置
assert.deepStrictEqual(resolve({ left: 1225, top: 300 }), defaultPosition, '右側超出 1px');
assert.deepStrictEqual(resolve({ left: 300, top: 745 }), defaultPosition, '下方超出 1px');
assert.deepStrictEqual(resolve({ left: -1, top: 300 }), defaultPosition, '左側超出');
assert.deepStrictEqual(resolve({ left: 300, top: -1 }), defaultPosition, '上方超出');
assert.deepStrictEqual(
    resolve({ left: 1500, top: 700 }, { width: 1024, height: 768 }),
    { left: 1024 - 56 - 24, top: 768 - 56 - 24, isDefault: true },
    '在大螢幕記憶的位置，換到小視窗時回到小視窗的右下角'
);

// 視窗比指示器加邊距還小：預設位置不可為負值
assert.deepStrictEqual(
    resolve(null, { width: 60, height: 50 }),
    { left: 0, top: 0, isDefault: true }
);

// 拖曳時限制在視窗內
assert.deepStrictEqual(clamp(100, 200), { left: 100, top: 200 });
assert.deepStrictEqual(clamp(-30, -5), { left: 0, top: 0 });
assert.deepStrictEqual(clamp(5000, 5000), { left: 1224, top: 744 });
assert.deepStrictEqual(clamp(10, 10, { width: 40, height: 40 }), { left: 0, top: 0 }, '視窗比指示器小時固定在左上角');

console.log('agent-mini-position tests passed');

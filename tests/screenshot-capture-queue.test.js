'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const backgroundSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'background.js'), 'utf8');
const contentSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'content.js'), 'utf8');
const section = (text, start, end) => {
    const from = text.indexOf(start);
    const to = text.indexOf(end, from);
    assert.ok(from >= 0 && to > from, `找不到區段：${start}`);
    return text.slice(from, to);
};

// 以假時鐘執行佇列：setTimeout 直接把時間往前推，不需要真的等待。
function createQueue({ tab = { id: 7, active: true, windowId: 3 }, onCapture = () => 'data:image/png;base64,AAAA' } = {}) {
    const state = { now: 1000, tab, captures: [] };
    const sandbox = {
        Date: { now: () => state.now },
        setTimeout: (callback, delay) => {
            state.now += delay;
            callback();
        },
        chrome: {
            tabs: {
                get: async (tabId) => {
                    if (!state.tab || state.tab.id !== tabId) {
                        throw new Error('No tab');
                    }
                    return { ...state.tab };
                },
                captureVisibleTab: async (windowId, options) => {
                    state.captures.push({ windowId, at: state.now, format: options.format });
                    return onCapture(state);
                }
            }
        }
    };
    vm.createContext(sandbox);
    vm.runInContext(`${section(backgroundSource, 'const SCREENSHOT_CAPTURE_INTERVAL_MS', '// 記錄開啟偏好設定時')}
globalThis.captureSenderTab = captureSenderTab;`, sandbox);
    return { state, capture: sandbox.captureSenderTab };
}

(async () => {
    // 同時送出多張時依序執行，任一秒內不超過 2 次
    {
        const { state, capture } = createQueue();
        await Promise.all([capture(7), capture(7), capture(7), capture(7)]);
        assert.deepStrictEqual(state.captures.map((item) => item.windowId), [3, 3, 3, 3], '必須指定分頁所在的視窗');
        for (let index = 2; index < state.captures.length; index++) {
            assert.ok(state.captures[index].at - state.captures[index - 2].at > 1000, '一秒內不可超過 2 次');
        }
    }

    // 分頁不在前景時完全不截圖
    {
        const { state, capture } = createQueue({ tab: { id: 7, active: false, windowId: 3 } });
        await assert.rejects(capture(7), (error) => error.code === 'tab-not-active');
        assert.strictEqual(state.captures.length, 0);
        await assert.rejects(capture(undefined), (error) => error.code === 'tab-not-active', '沒有分頁 ID 時不可退回截作用中分頁');
    }

    // 截圖期間切換分頁或換視窗：丟棄結果
    for (const change of [{ active: false }, { windowId: 9 }]) {
        const { capture } = createQueue({
            onCapture: (state) => {
                Object.assign(state.tab, change);
                return 'data:image/png;base64,OTHER';
            }
        });
        await assert.rejects(capture(7), (error) => error.code === 'tab-not-active');
    }

    // 授權失效有獨立代碼；失敗後佇列仍可繼續
    {
        let attempts = 0;
        const { capture } = createQueue({
            onCapture: () => {
                attempts++;
                if (attempts === 1) {
                    throw new Error('Either the \'<all_urls>\' or \'activeTab\' permission is required.');
                }
                return attempts === 2 ? '' : 'data:image/png;base64,AAAA';
            }
        });
        await assert.rejects(capture(7), (error) => error.code === 'permission-required');
        await assert.rejects(capture(7), (error) => error.code === 'capture-failed', '空白結果視為失敗');
        assert.strictEqual(await capture(7), 'data:image/png;base64,AAAA');
    }

    // 內容腳本保留背景回報的錯誤代碼
    {
        const sandbox = {
            awaitWithAskTaskCancellation: (value) => value,
            chrome: { runtime: { sendMessage: async () => ({ success: false, error: 'denied', errorCode: 'permission-required' }) } }
        };
        vm.createContext(sandbox);
        vm.runInContext(`${section(contentSource, 'async function requestViewportCapture(', 'function getVisibleElementRect(')}
globalThis.requestViewportCapture = requestViewportCapture;`, sandbox);
        await assert.rejects(sandbox.requestViewportCapture(), (error) => error.code === 'permission-required' && error.message === 'denied');
    }

    console.log('screenshot-capture-queue tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

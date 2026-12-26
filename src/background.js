if (typeof globalThis.AskPagePlatform === 'undefined' && typeof importScripts === 'function') {
    try {
        importScripts('platform-adapter.js', 'endpoint-utils.js');
    } catch (error) {
        console.warn('[AskPage] Failed to load platform-adapter.js or endpoint-utils.js:', error);
    }
}

function isIgnorableConnectionError(error) {
    const message = error?.message || String(error || '');
    return message.includes('Could not establish connection') ||
        message.includes('Receiving end does not exist');
}

function logSendMessageError(prefix, error) {
    if (isIgnorableConnectionError(error)) {
        return;
    }

    console.error(prefix, error);

    if (error?.message) {
        console.error('[AskPage] Error details:', error.message);
    }
}

const OPTIONS_SOURCE_TAB_STORAGE = 'OPTIONS_SOURCE_TAB';
const PENDING_OPTIONS_TAB_STORAGE = 'PENDING_OPTIONS_TAB';
const OPTIONS_TAB_IDS = ['provider', 'commands', 'system-prompt', 'general'];
const CONVERSATION_WRITER_PING_TIMEOUT_MS = 1500;

const CONVERSATION_WRITER_PING_TIMEOUT = Symbol('timeout');

// true：該實例回覆仍在執行；false：分頁不存在、沒有實例回覆或回覆沒有在執行；
// null：逾時（分頁可能只是忙碌），呼叫端不據此擋下、也不判定中斷。
async function pingConversationWriter(tabId, writerId) {
    let timer = 0;
    try {
        const response = await Promise.race([
            chrome.tabs.sendMessage(tabId, { action: 'conversation-writer-ping', writerId }),
            new Promise((resolve) => {
                timer = setTimeout(() => resolve(CONVERSATION_WRITER_PING_TIMEOUT), CONVERSATION_WRITER_PING_TIMEOUT_MS);
            })
        ]);
        if (response === CONVERSATION_WRITER_PING_TIMEOUT) {
            return null;
        }
        return response?.writerId === writerId && response.running === true;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

// Chrome 限制 captureVisibleTab 每秒最多 2 次；所有截圖共用一條佇列並保留間隔，避免超過配額。
const SCREENSHOT_CAPTURE_INTERVAL_MS = 550;
let screenshotCaptureQueue = Promise.resolve();
let lastScreenshotCaptureAt = 0;

function createScreenshotError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
}

// captureVisibleTab 截的是視窗目前作用中的分頁，不一定是發出請求的分頁。
async function getCapturableTab(tabId) {
    const tab = Number.isInteger(tabId) ? await chrome.tabs.get(tabId).catch(() => null) : null;
    if (!tab?.active) {
        throw createScreenshotError('tab-not-active', '這個分頁目前不在前景，無法截圖。');
    }
    return tab;
}

async function captureSenderTabNow(tabId) {
    const waitMs = lastScreenshotCaptureAt + SCREENSHOT_CAPTURE_INTERVAL_MS - Date.now();
    if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
    }

    const { windowId } = await getCapturableTab(tabId);
    lastScreenshotCaptureAt = Date.now();
    let dataUrl;
    try {
        dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    } catch (error) {
        const message = error?.message || String(error);
        throw createScreenshotError(
            /activeTab|all_urls/i.test(message) ? 'permission-required' : 'capture-failed',
            message
        );
    }

    // 截圖期間使用者可能切換分頁；再次確認，避免把其他分頁的畫面交給模型。
    const tabAfterCapture = await getCapturableTab(tabId);
    if (tabAfterCapture.windowId !== windowId) {
        throw createScreenshotError('tab-not-active', '截圖期間分頁被移到其他視窗。');
    }
    if (!dataUrl) {
        throw createScreenshotError('capture-failed', '瀏覽器沒有回傳截圖。');
    }
    return dataUrl;
}

function captureSenderTab(tabId) {
    const capture = screenshotCaptureQueue.then(() => captureSenderTabNow(tabId));
    screenshotCaptureQueue = capture.catch(() => {});
    return capture;
}

// 記錄開啟偏好設定時要直接切換到的頁籤，由 settings.js 讀取後清除
async function rememberPendingOptionsTab(tabId) {
    if (!tabId || !OPTIONS_TAB_IDS.includes(tabId)) {
        return;
    }

    try {
        await chrome.storage.local.set({ [PENDING_OPTIONS_TAB_STORAGE]: tabId });
    } catch (error) {
        console.warn('[AskPage] Failed to remember pending options tab:', error);
    }
}

function getSessionStorageArea() {
    return chrome.storage?.session || chrome.storage?.local;
}

async function rememberOptionsSourceTab(tab) {
    if (!tab || typeof tab.id !== 'number') {
        return;
    }

    const storageArea = getSessionStorageArea();
    if (!storageArea) {
        return;
    }

    try {
        await storageArea.set({
            [OPTIONS_SOURCE_TAB_STORAGE]: { id: tab.id }
        });
    } catch (error) {
        console.warn('[AskPage] Failed to remember options source tab:', error);
    }
}

async function reloadOptionsSourceTab() {
    const storageArea = getSessionStorageArea();
    if (!storageArea) {
        return { success: false, reason: 'source-tab-not-found' };
    }

    let result;
    try {
        result = await storageArea.get([OPTIONS_SOURCE_TAB_STORAGE]);
    } catch (error) {
        console.warn('[AskPage] Failed to read options source tab:', error);
        return { success: false, reason: 'source-tab-not-found' };
    }

    const sourceTab = result?.[OPTIONS_SOURCE_TAB_STORAGE];
    if (!sourceTab || typeof sourceTab.id !== 'number') {
        return { success: false, reason: 'source-tab-not-found' };
    }

    let tab;
    try {
        tab = await chrome.tabs.get(sourceTab.id);
    } catch (error) {
        console.warn('[AskPage] Failed to find options source tab:', error);
        return { success: false, reason: 'source-tab-not-found' };
    }

    if (!/^https?:\/\//i.test(tab.url || '')) {
        return { success: false, reason: 'source-tab-not-reloadable' };
    }

    try {
        await chrome.tabs.reload(sourceTab.id);
        return { success: true };
    } catch (error) {
        console.warn('[AskPage] Failed to reload options source tab:', error);
        return { success: false, reason: 'source-tab-reload-failed' };
    }
}

// Listens for the command to toggle the dialog
chrome.commands.onCommand.addListener((command, tab) => {
    console.log('[AskPage] ===== COMMAND RECEIVED =====');
    console.log('[AskPage] Command received:', command);
    console.log('[AskPage] Tab info:', tab);
    console.log('[AskPage] Tab URL:', tab?.url);
    console.log('[AskPage] Tab active:', tab?.active);
    console.log('[AskPage] Tab status:', tab?.status);

    if (command === 'toggle-dialog') {
        console.log('[AskPage] Processing toggle-dialog command');

        // Check if the current URL is github.dev and disable the extension
        if (tab?.url) {
            try {
                const url = new URL(tab.url);
                const hostname = url.hostname.toLowerCase();

                // Check for github.dev and *.github.dev domains
                if (hostname === 'github.dev' || hostname.endsWith('.github.dev')) {
                    console.log('[AskPage] AskPage is disabled on github.dev domains:', hostname);
                    console.log('[AskPage] Current URL:', tab.url);
                    return; // Exit early, do not send message to content script
                }
            } catch (error) {
                console.warn('[AskPage] Error parsing URL:', tab.url, error);
                // Continue execution if URL parsing fails
            }
        }

        console.log('[AskPage] Sending toggle-dialog message to tab:', tab.id);

        // Check if tab is ready
        if (tab.status !== 'complete') {
            console.warn('[AskPage] Tab is not ready, status:', tab.status);
        }

        // Send a message to the content script in the active tab
        chrome.tabs.sendMessage(tab.id, { action: 'toggle-dialog' }).then(
            (response) => {
                console.log('[AskPage] Message sent successfully, response:', response);
            }
        ).catch((error) => {
            logSendMessageError('[AskPage] Error sending message:', error);
        });
    } else if (['switch-provider', 'clear-conversation', 'toggle-mode'].includes(command)) {
        if (!Number.isInteger(tab?.id)) {
            return;
        }
        console.log('[AskPage] Processing command:', command);

        // Check if the current URL is github.dev and disable the extension
        if (tab?.url) {
            try {
                const url = new URL(tab.url);
                const hostname = url.hostname.toLowerCase();

                // Check for github.dev and *.github.dev domains
                if (hostname === 'github.dev' || hostname.endsWith('.github.dev')) {
                    console.log('[AskPage] AskPage is disabled on github.dev domains:', hostname);
                    console.log('[AskPage] Current URL:', tab.url);
                    return; // Exit early, do not send message to content script
                }
            } catch (error) {
                console.warn('[AskPage] Error parsing URL:', tab.url, error);
                // Continue execution if URL parsing fails
            }
        }

        console.log('[AskPage] Sending command to tab:', command, tab.id);

        // Send a message to the content script in the active tab
        chrome.tabs.sendMessage(tab.id, { action: command }).then(
            (response) => {
                console.log('[AskPage] Command sent successfully, response:', response);
            }
        ).catch((error) => {
            logSendMessageError('[AskPage] Error sending command:', error);
        });
    } else {
        console.warn('[AskPage] Unknown command received:', command);
    }
});

// Add listener for service worker startup
chrome.runtime.onStartup.addListener(() => {
    console.log('[AskPage] ===== SERVICE WORKER STARTED =====');
    console.log('[AskPage] Service worker started at:', new Date().toISOString());
});

// 點擊擴充功能圖示：若使用者從未開過設定頁，則先開啟設定頁；否則觸發當前頁面的提問視窗
chrome.action.onClicked.addListener((tab) => {
    chrome.storage.local.get(['SETTINGS_OPENED'], (result) => {
        if (!result.SETTINGS_OPENED) {
            // 第一次使用，開啟設定頁
            rememberOptionsSourceTab(tab).then(() => chrome.runtime.openOptionsPage()).then(() => {
                console.log('[AskPage] First use: opened Options page');
            }).catch((error) => {
                console.error('[AskPage] Failed to open Options page:', error);
            });
            return;
        }

        // 已開過設定頁，觸發當前頁面的提問視窗
        if (!tab?.url) {
            console.warn('[AskPage] No tab URL available');
            return;
        }

        try {
            const url = new URL(tab.url);
            const hostname = url.hostname.toLowerCase();

            if (hostname === 'github.dev' || hostname.endsWith('.github.dev')) {
                console.log('[AskPage] AskPage is disabled on github.dev domains:', hostname);
                return;
            }
        } catch (error) {
            console.warn('[AskPage] Error parsing URL:', tab.url, error);
        }

        console.log('[AskPage] Icon clicked: sending toggle-dialog to tab:', tab.id);
        chrome.tabs.sendMessage(tab.id, { action: 'toggle-dialog' }).then(
            (response) => {
                console.log('[AskPage] toggle-dialog sent via icon click, response:', response);
            }
        ).catch((error) => {
            logSendMessageError('[AskPage] Error sending toggle-dialog via icon click:', error);
        });
    });
});

// Add listener for extension installation
chrome.runtime.onInstalled.addListener((details) => {
    console.log('[AskPage] ===== EXTENSION INSTALLED/UPDATED =====');
    console.log('[AskPage] Extension installed/updated at:', new Date().toISOString());
    console.log('[AskPage] Install reason:', details.reason);
    console.log('[AskPage] Previous version:', details.previousVersion);

    // Check if commands are registered
    chrome.commands.getAll((commands) => {
        console.log('[AskPage] Registered commands:', commands);
        commands.forEach(command => {
            console.log('[AskPage] Command:', command.name, 'Shortcut:', command.shortcut);
        });
    });
});

async function executeMainWorldJavaScript(tabId, code) {
    function truncateToolText(value, maxLength = 400) {
        const text = String(value || '');
        return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
    }

    function createErrorResult(message, errorName = 'Error', stack = '') {
        return {
            success: false,
            message: `JavaScript 執行失敗：${message || '未知錯誤'}`,
            data: {
                executionWorld: 'main',
                errorName,
                errorMessage: message || '未知錯誤',
                stack: truncateToolText(stack || '', 2000)
            },
            warnings: [`${errorName}: ${message || '未知錯誤'}`]
        };
    }

    async function getUserScriptsAvailabilityError() {
        const chromeVersion = Number((navigator.userAgent.match(/(?:Chrome|Chromium)\/([0-9]+)/) || [])[1] || 0);

        if (!chrome.userScripts) {
            if (chromeVersion >= 135) {
                return '目前執行環境沒有提供 User Scripts API。這通常代表擴充功能尚未重新載入以套用最新權限，或您目前使用的瀏覽器發行版尚未支援這個 API。';
            }

            return '目前瀏覽器不支援 User Scripts API，請升級到 Chrome 135 以上版本。';
        }

        if (typeof chrome.userScripts.execute !== 'function') {
            return '目前瀏覽器版本過舊，無法執行 run_js。請升級到 Chrome 135 以上版本。';
        }

        try {
            await chrome.userScripts.getScripts();
            return '';
        } catch (error) {
            if (chromeVersion >= 138) {
                return 'run_js 需要在擴充功能詳細資料頁啟用「Allow User Scripts」後才能使用。';
            }

            return `run_js 需要啟用 User Scripts。請先到 chrome://extensions 開啟開發人員模式，再重新整理目前頁面。${error?.message ? ` (${error.message})` : ''}`;
        }
    }

    function buildMainWorldExecutionScript(sourceCode) {
        return [
            '(async () => {',
            '    function truncateToolText(value, maxLength = 400) {',
            '        const text = String(value || \'\');',
            '        return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;',
            '    }',
            '',
            '    function escapeSelectorValue(value) {',
            '        const rawValue = String(value || \'\');',
            '        if (window.CSS && typeof window.CSS.escape === \'function\') {',
            '            return window.CSS.escape(rawValue);',
            '        }',
            '        return rawValue.replace(/([ !"#$%&\'()*+,./:;<=>?@[\\\\\\]^`{|}~])/g, \'\\\\$1\');',
            '    }',
            '',
            '    function buildElementSelector(element) {',
            '        if (!element || element.nodeType !== Node.ELEMENT_NODE) {',
            '            return \'\';',
            '        }',
            '',
            '        if (element.id) {',
            '            return `#${escapeSelectorValue(element.id)}`;',
            '        }',
            '',
            '        const segments = [];',
            '        let current = element;',
            '        while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.body) {',
            '            let segment = current.tagName.toLowerCase();',
            '            if (current.name) {',
            '                segment += `[name="${String(current.name).replace(/\\\\/g, \'\\\\\\\\\').replace(/"/g, \'\\\\"\')}"]`;',
            '            } else {',
            '                const siblings = Array.from(current.parentElement ? current.parentElement.children : [])',
            '                    .filter((sibling) => sibling.tagName === current.tagName);',
            '                if (siblings.length > 1) {',
            '                    segment += `:nth-of-type(${siblings.indexOf(current) + 1})`;',
            '                }',
            '            }',
            '            segments.unshift(segment);',
            '            current = current.parentElement;',
            '        }',
            '',
            '        return segments.join(\' > \');',
            '    }',
            '',
            '    function getSelectionSnapshot() {',
            '        const selection = window.getSelection();',
            '        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {',
            '            return {',
            '                hasSelection: false,',
            '                source: \'live\',',
            '                text: \'\',',
            '                html: \'\'',
            '            };',
            '        }',
            '',
            '        const range = selection.getRangeAt(0).cloneRange();',
            '        const container = document.createElement(\'div\');',
            '        container.appendChild(range.cloneContents());',
            '',
            '        return {',
            '            hasSelection: true,',
            '            source: \'live\',',
            '            text: range.toString().trim(),',
            '            html: container.innerHTML',
            '        };',
            '    }',
            '',
            '    function serializeJavaScriptResult(value, depth = 0, seen = new WeakSet()) {',
            '        if (value === null || value === undefined) {',
            '            return value;',
            '        }',
            '',
            '        if (typeof value === \'string\' || typeof value === \'number\' || typeof value === \'boolean\') {',
            '            return value;',
            '        }',
            '',
            '        if (typeof value === \'bigint\') {',
            '            return `${value}n`;',
            '        }',
            '',
            '        if (typeof value === \'function\') {',
            '            return `[Function ${value.name || \'anonymous\'}]`;',
            '        }',
            '',
            '        if (value instanceof Date) {',
            '            return value.toISOString();',
            '        }',
            '',
            '        if (value instanceof RegExp) {',
            '            return value.toString();',
            '        }',
            '',
            '        if (value instanceof Node) {',
            '            if (value.nodeType === Node.ELEMENT_NODE) {',
            '                return {',
            '                    nodeType: \'element\',',
            '                    tagName: value.tagName.toLowerCase(),',
            '                    selector: buildElementSelector(value),',
            '                    text: truncateToolText(value.innerText || value.textContent || \'\', 240)',
            '                };',
            '            }',
            '',
            '            if (value.nodeType === Node.TEXT_NODE) {',
            '                return {',
            '                    nodeType: \'text\',',
            '                    text: truncateToolText(value.textContent || \'\', 240)',
            '                };',
            '            }',
            '',
            '            return `[Node type=${value.nodeType}]`;',
            '        }',
            '',
            '        if (value === window) {',
            '            return \'[Window]\';',
            '        }',
            '',
            '        if (value === document) {',
            '            return \'[Document]\';',
            '        }',
            '',
            '        if (depth >= 4) {',
            '            return \'[MaxDepthExceeded]\';',
            '        }',
            '',
            '        if (Array.isArray(value)) {',
            '            return value.slice(0, 20).map((item) => serializeJavaScriptResult(item, depth + 1, seen));',
            '        }',
            '',
            '        if (typeof value === \'object\') {',
            '            if (seen.has(value)) {',
            '                return \'[Circular]\';',
            '            }',
            '            seen.add(value);',
            '',
            '            const result = {};',
            '            Object.keys(value).slice(0, 30).forEach((key) => {',
            '                result[key] = serializeJavaScriptResult(value[key], depth + 1, seen);',
            '            });',
            '            return result;',
            '        }',
            '',
            '        return String(value);',
            '    }',
            '',
            '    // askpage.ref(id) / askpage.refs(id)：以 content script 在執行前暫時標上的 data-askpage-ref 屬性取得快照元素。',
            '    // 限制：querySelector 不會穿透 shadow DOM，位於 shadow root 內的元素需改以其他方式定位。',
            '    function normalizeAskPageRefId(value) {',
            '        const match = String(value ?? \'\').trim().toLowerCase().match(/^#?e?(\\d+)$/);',
            '        return match ? `e${Number(match[1])}` : \'\';',
            '    }',
            '',
            '    const askpage = Object.freeze({',
            '        ref(id) {',
            '            const normalizedId = normalizeAskPageRefId(id);',
            '            return normalizedId ? document.querySelector(`[data-askpage-ref="${normalizedId}"]`) : null;',
            '        },',
            '        refs(id) {',
            '            const normalizedId = normalizeAskPageRefId(id);',
            '            return normalizedId ? Array.from(document.querySelectorAll(`[data-askpage-ref="${normalizedId}"]`)) : [];',
            '        }',
            '    });',
            '',
            '    try {',
            '        const rawResult = await (async (window, document, selection, buildElementSelector, askpage) => {',
            sourceCode,
            '        })(window, document, getSelectionSnapshot(), buildElementSelector, askpage);',
            '',
            '        return {',
            '            success: true,',
            '            message: \'已在頁面主世界執行 JavaScript。\',',
            '            data: {',
            '                executionWorld: \'main\',',
            '                resultType: rawResult === null ? \'null\' : typeof rawResult,',
            '                result: serializeJavaScriptResult(rawResult)',
            '            },',
            '            warnings: []',
            '        };',
            '    } catch (error) {',
            '        return {',
            '            success: false,',
            '            message: `JavaScript 執行失敗：${error?.message || \'未知錯誤\'}`,',
            '            data: {',
            '                executionWorld: \'main\',',
            '                errorName: error?.name || \'Error\',',
            '                errorMessage: error?.message || \'未知錯誤\',',
            '                stack: truncateToolText(error?.stack || \'\', 2000)',
            '            },',
            '            warnings: [`${error?.name || \'Error\'}: ${error?.message || \'未知錯誤\'}`]',
            '        };',
            '    }',
            '})()'
        ].join('\n');
    }

    const wrappedCode = buildMainWorldExecutionScript(code);
    if (globalThis.AskPagePlatform && typeof globalThis.AskPagePlatform.executeMainWorldScript === 'function') {
        return globalThis.AskPagePlatform.executeMainWorldScript({
            tabId,
            code,
            wrappedCode,
            createErrorResult
        });
    }

    const userScriptsError = await getUserScriptsAvailabilityError();
    if (userScriptsError) {
        return createErrorResult(userScriptsError, 'UserScriptsUnavailableError');
    }

    const executionResults = await chrome.userScripts.execute({
        target: { tabId },
        injectImmediately: true,
        world: 'MAIN',
        js: [
            {
                code: wrappedCode
            }
        ]
    });

    return executionResults?.[0]?.result || createErrorResult('沒有取得 JavaScript 執行結果。', 'UserScriptsExecutionError');
}

// 保留既有 Ollama Cloud 通道名稱，讓舊版內容腳本可與新版背景服務工作者相容。
const LLM_API_FETCH_PORT = 'ollama-cloud-fetch';
const OLLAMA_CLOUD_API_BASE_URL = 'https://ollama.com/v1';
const OLLAMA_CLOUD_WEB_SEARCH_ENDPOINT = 'api/web_search';
const OLLAMA_CLOUD_WEB_SEARCH_URL = 'https://ollama.com/api/web_search';
const OLLAMA_CLOUD_ALLOWED_ENDPOINTS = new Set([
    'chat/completions',
    'responses',
    OLLAMA_CLOUD_WEB_SEARCH_ENDPOINT
]);
const ANTHROPIC_API_BASE_URL = 'https://api.anthropic.com/v1';
const ANTHROPIC_ALLOWED_ENDPOINTS = new Set(['messages']);
const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_API_REVISION = '2026-05-20';
const GEMINI_ALLOWED_ENDPOINTS = new Set(['interactions']);
const SERVICE_WORKER_PROVIDER_CONFIG = {
    'openai-compatible': { endpointField: 'openaiCompatibleEndpoint', label: 'OpenAI Compatible' },
    ollama: { endpointField: 'ollamaEndpoint', label: 'Ollama' },
    gemini: {
        baseUrl: GEMINI_API_BASE_URL,
        allowedEndpoints: GEMINI_ALLOWED_ENDPOINTS,
        label: 'Gemini'
    },
    'ollama-cloud': {
        baseUrl: OLLAMA_CLOUD_API_BASE_URL,
        allowedEndpoints: OLLAMA_CLOUD_ALLOWED_ENDPOINTS,
        label: 'Ollama Cloud'
    },
    anthropic: {
        baseUrl: ANTHROPIC_API_BASE_URL,
        allowedEndpoints: ANTHROPIC_ALLOWED_ENDPOINTS,
        label: 'Anthropic'
    }
};

function getServiceWorkerProviderConfig(providerType) {
    const config = SERVICE_WORKER_PROVIDER_CONFIG[providerType];
    if (!config) {
        throw new Error('不支援的 Service Worker 提供者。');
    }
    return config;
}

function getServiceWorkerProxyRequest(message, expectedProviderType = '') {
    if (!message || message.type !== 'request') {
        throw new Error('無效的 Service Worker 請求。');
    }

    const providerType = String(message.providerType || expectedProviderType || '').trim();
    if (expectedProviderType && providerType !== expectedProviderType) {
        throw new Error('Service Worker 提供者與請求通道不一致。');
    }

    const config = getServiceWorkerProviderConfig(providerType);
    const endpoint = String(message.endpoint || '').trim();
    if (!config.endpointField && !config.allowedEndpoints.has(endpoint)) {
        throw new Error('不允許的 ' + config.label + ' API 端點。');
    }

    const apiKey = String(message.apiKey || '').trim();
    if (!apiKey && !config.endpointField) {
        throw new Error(config.label + ' API Key 不可為空。');
    }

    const requestBody = message.requestBody;
    if (!requestBody || typeof requestBody !== 'object' || Array.isArray(requestBody)) {
        throw new Error(config.label + ' 請求內容格式不正確。');
    }

    return { providerType, endpoint, apiKey, requestBody };
}

function getOllamaCloudProxyRequest(message) {
    return getServiceWorkerProxyRequest(message, 'ollama-cloud');
}

function getServiceWorkerRequestHeaders(providerType, apiKey) {
    if (providerType === 'gemini') {
        return {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
            'Api-Revision': GEMINI_API_REVISION
        };
    }
    if (providerType === 'anthropic') {
        return {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
        };
    }

    return {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'Authorization': 'Bearer ' + apiKey } : {})
    };
}

async function getServiceWorkerRequestUrl(providerType, endpoint) {
    if (providerType === 'ollama-cloud' && endpoint === OLLAMA_CLOUD_WEB_SEARCH_ENDPOINT) {
        return OLLAMA_CLOUD_WEB_SEARCH_URL;
    }

    const providerConfig = getServiceWorkerProviderConfig(providerType);
    if (providerConfig.endpointField) {
        const { PROVIDERS = [] } = await chrome.storage.local.get(['PROVIDERS']);
        const utils = globalThis.AskPageEndpoint;
        for (const provider of PROVIDERS) {
            if (provider?.type !== providerType) {
                continue;
            }
            const result = utils.validateEndpoint(provider[providerConfig.endpointField] || 'http://localhost:11434/v1');
            if (!result.ok || !utils.isLoopbackOrPrivateHost(new URL(result.normalized).hostname)) {
                continue;
            }
            const urls = utils.getOpenAICompatibleUrls(result.normalized);
            if (endpoint === urls.responses || endpoint === urls.chatCompletions) {
                return endpoint;
            }
        }
        throw new Error('不允許的 ' + providerConfig.label + ' API 端點。');
    }
    return providerConfig.baseUrl + '/' + endpoint;
}

function postOllamaCloudProxyMessage(port, message) {
    try {
        port.postMessage(message);
        return true;
    } catch (_) {
        return false;
    }
}

async function getMissingHostPermissionError(requestUrl) {
    const originMatch = String(requestUrl || '').match(/^https?:\/\/[^/]+/i);
    if (!originMatch) {
        return null;
    }

    if (typeof chrome === 'undefined' || !chrome.permissions || typeof chrome.permissions.contains !== 'function') {
        return null;
    }

    const origin = originMatch[0];
    try {
        const hasPermission = await chrome.permissions.contains({ origins: [origin + '/*'] });
        if (hasPermission !== false) {
            return null;
        }
    } catch (_) {
        return null;
    }

    const platformMessage = globalThis.AskPagePlatform?.getMissingHostPermissionMessage?.(origin);
    const permissionError = new Error(
        platformMessage || `AskPage 尚未取得連線至 ${origin} 的網站權限，請在瀏覽器的擴充功能設定中允許存取所有網站後再試一次。`
    );
    permissionError.name = 'HostPermissionError';
    return permissionError;
}

chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== LLM_API_FETCH_PORT) {
        return;
    }

    const abortController = new AbortController();
    let requestStarted = false;
    let requestFinished = false;
    let keepAliveTimer = null;
    const stopKeepAlive = () => {
        if (keepAliveTimer !== null) {
            clearInterval(keepAliveTimer);
            keepAliveTimer = null;
        }
    };

    port.onDisconnect.addListener(() => {
        stopKeepAlive();
        if (!requestFinished) {
            abortController.abort();
        }
    });

    port.onMessage.addListener((message) => {
        if (requestStarted) {
            postOllamaCloudProxyMessage(port, {
                type: 'error',
                error: {
                    name: 'InvalidStateError',
                    message: '每個 Service Worker 連線只能處理一個請求。'
                }
            });
            return;
        }

        requestStarted = true;

        (async () => {
            let requestUrl = '';
            try {
                let proxyRequest;
                if (!message?.providerType || message.providerType === 'ollama-cloud') {
                    proxyRequest = getOllamaCloudProxyRequest(message);
                } else {
                    proxyRequest = getServiceWorkerProxyRequest(message);
                }
                const { providerType, endpoint, apiKey, requestBody } = proxyRequest;
                requestUrl = await getServiceWorkerRequestUrl(providerType, endpoint);
                if (abortController.signal.aborted) {
                    return;
                }

                // Chrome / Edge 的 MV3 背景服務閒置 30 秒會終止，開著 Port 並不足以保活。
                // 本機模型可能長時間等候標頭或下一段串流，只在通過端點驗證的請求期間維持活動。
                if (getServiceWorkerProviderConfig(providerType).endpointField && globalThis.AskPagePlatform?.name !== 'safari') {
                    keepAliveTimer = setInterval(() => chrome.runtime.getPlatformInfo(), 25000);
                }
                const response = await fetch(requestUrl, {
                    method: 'POST',
                    headers: getServiceWorkerRequestHeaders(providerType, apiKey),
                    body: JSON.stringify(requestBody),
                    signal: abortController.signal,
                    redirect: 'error'
                });

                if (!postOllamaCloudProxyMessage(port, {
                    type: 'response-start',
                    status: response.status,
                    statusText: response.statusText,
                    headers: {
                        'content-type': response.headers.get('Content-Type') || '',
                        'retry-after': response.headers.get('Retry-After') || ''
                    }
                })) {
                    abortController.abort();
                    return;
                }

                if (response.body && typeof response.body.getReader === 'function') {
                    const reader = response.body.getReader();
                    const decoder = new TextDecoder();

                    for (;;) {
                        const { value, done } = await reader.read();
                        if (done) {
                            break;
                        }

                        const chunk = decoder.decode(value, { stream: true });
                        if (chunk && !postOllamaCloudProxyMessage(port, { type: 'chunk', chunk })) {
                            abortController.abort();
                            return;
                        }
                    }

                    const finalChunk = decoder.decode();
                    if (finalChunk && !postOllamaCloudProxyMessage(port, { type: 'chunk', chunk: finalChunk })) {
                        abortController.abort();
                        return;
                    }
                } else {
                    const responseText = await response.text();
                    if (responseText && !postOllamaCloudProxyMessage(port, { type: 'chunk', chunk: responseText })) {
                        abortController.abort();
                        return;
                    }
                }

                requestFinished = true;
                postOllamaCloudProxyMessage(port, { type: 'complete' });
            } catch (error) {
                requestFinished = true;
                if (abortController.signal.aborted) {
                    return;
                }

                const missingPermissionError = await getMissingHostPermissionError(requestUrl);
                const resolvedError = missingPermissionError || error;
                postOllamaCloudProxyMessage(port, {
                    type: 'error',
                    error: {
                        name: resolvedError?.name || 'Error',
                        message: resolvedError?.message || 'Service Worker 請求失敗。'
                    }
                });
            } finally {
                stopKeepAlive();
            }
        })();
    });
});

// Add message listener for debugging
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    console.log('[AskPage] Background received message:', request);
    console.log('[AskPage] From sender:', sender);

    if (request.action === 'get-locale-catalog') {
        (async () => {
            try {
                const supportedLocales = ['zh_TW', 'en', 'zh_CN', 'ja', 'ko'];
                const locale = String(request.locale || '');
                if (!supportedLocales.includes(locale)) {
                    throw new Error('不支援的語系。');
                }

                const response = await fetch(chrome.runtime.getURL(`_locales/${locale}/messages.json`));
                if (!response.ok) {
                    throw new Error(`語系檔請求失敗：${response.status}`);
                }
                const catalog = await response.json();
                if (!catalog || typeof catalog !== 'object' || Object.keys(catalog).length === 0) {
                    throw new Error('語系檔為空或格式不正確。');
                }
                sendResponse({ success: true, catalog });
            } catch (error) {
                console.warn('[AskPage] Failed to serve locale catalog:', error);
                sendResponse({ success: false, error: error?.message || '語系檔讀取失敗。' });
            }
        })();

        return true;
    }

    if (request.action === 'open-codepen') {
        chrome.tabs.create({ url: chrome.runtime.getURL('codepen.html') });
        sendResponse({ success: true });
        return true;
    }

    if (request.action === 'execute-main-world-javascript') {
        (async () => {
            try {
                const tabId = sender.tab?.id;
                const code = String(request.code || '');
                if (!tabId) {
                    throw new Error('找不到目前頁籤，無法執行 JavaScript。');
                }
                if (!code.trim()) {
                    throw new Error('code 參數不可為空。');
                }

                const result = await executeMainWorldJavaScript(tabId, code);
                if (!result) {
                    throw new Error('沒有取得 JavaScript 執行結果。');
                }

                sendResponse({
                    success: true,
                    result
                });
            } catch (error) {
                console.error('[AskPage] Failed to execute main-world JavaScript:', error);
                sendResponse({
                    success: false,
                    error: error.message || '主世界 JavaScript 執行失敗。'
                });
            }
        })();

        return true;
    }

    // 處理截圖請求
    if (request.action === 'capture-screenshot') {
        captureSenderTab(sender.tab?.id).then((dataUrl) => {
            sendResponse({ success: true, dataUrl });
        }).catch((error) => {
            console.error('[AskPage] Screenshot capture failed:', error);
            sendResponse({
                success: false,
                error: error?.message || String(error),
                errorCode: error?.code || 'capture-failed'
            });
        });

        // 返回 true 表示將異步發送響應
        return true;
    }

    if (request.action === 'reload-options-source-tab') {
        reloadOptionsSourceTab().then((result) => {
            sendResponse(result);
        }).catch((error) => {
            console.error('[AskPage] Failed to reload options source tab:', error);
            sendResponse({ success: false, reason: 'source-tab-reload-failed' });
        });

        return true;
    }

    // 依網域保存對話（#44）：回報呼叫端分頁 ID，並詢問 meta 記錄的寫入者（分頁＋內容腳本實例）是否仍在執行任務。
    // 只有該實例明確回覆「仍在執行」才算活著；分頁已關閉、重新載入（實例不同）或換到別的網域算已結束，逾時回報 null（不確定）。
    // 寫入者沒記下分頁 ID（當時查不到）時無從詢問，也回報 null，不把可能仍在執行的任務判成中斷。
    if (request.action === 'get-conversation-writer-status') {
        const tabId = Number.isInteger(sender.tab?.id) ? sender.tab.id : null;
        const writerTabId = Number.isInteger(request.writerTabId) ? request.writerTabId : null;
        const writerId = typeof request.writerId === 'string' ? request.writerId : '';
        if (!writerId) {
            sendResponse({ tabId, alive: false });
            return false;
        }
        if (writerTabId === null) {
            sendResponse({ tabId, alive: null });
            return false;
        }
        pingConversationWriter(writerTabId, writerId).then((alive) => sendResponse({ tabId, alive }));
        return true;
    }

    if (request.action === 'open-options-page') {
        Promise.all([
            rememberOptionsSourceTab(sender.tab),
            rememberPendingOptionsTab(request.tab)
        ]).then(() => chrome.runtime.openOptionsPage()).then(() => {
            sendResponse({ success: true });
        }).catch((error) => {
            console.error('[AskPage] Failed to open Options page:', error);
            sendResponse({ success: false, error: error.message });
        });

        return true;
    }

});

// Log when service worker starts
console.log('[AskPage] ===== BACKGROUND SCRIPT LOADED =====');
console.log('[AskPage] Background script loaded at:', new Date().toISOString());
console.log('[AskPage] Chrome version:', navigator.userAgent);

// Check commands on startup
chrome.commands.getAll((commands) => {
    console.log('[AskPage] Commands available on startup:', commands);
});

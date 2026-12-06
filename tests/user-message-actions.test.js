'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
const contentScript = fs.readFileSync(path.join(rootDir, 'src', 'content.js'), 'utf8');
const styleSheet = fs.readFileSync(path.join(rootDir, 'src', 'style.css'), 'utf8');
const zhTwCatalog = JSON.parse(fs.readFileSync(path.join(rootDir, 'src', '_locales', 'zh_TW', 'messages.json'), 'utf8'));

function sliceSource(startMarker, endMarker) {
    const start = contentScript.indexOf(startMarker);
    assert.notStrictEqual(start, -1, `找不到 ${startMarker}`);
    const end = contentScript.indexOf(endMarker, start);
    assert.notStrictEqual(end, -1, `找不到 ${endMarker}`);
    return contentScript.slice(start, end);
}

// 1. 驗證不再拼接「你: 」前綴，且具備 hover 圖示與原位編輯樣式
assert.doesNotMatch(
    contentScript,
    /userMessagePrefix/,
    '用戶提問訊息不可再附加 userMessagePrefix（你: ）前綴'
);
assert.match(styleSheet, /#gemini-qna-messages \.gemini-msg-user \.askpage-user-msg-actions \{/);
assert.match(styleSheet, /#gemini-qna-messages \.gemini-msg-user:not\(\.is-editing\):hover \.askpage-user-msg-actions/);
assert.match(styleSheet, /#gemini-qna-messages \.gemini-msg-user \.askpage-user-msg-action-btn\[data-tooltip\]::after/);
assert.match(styleSheet, /#gemini-qna-messages \.gemini-msg-user\.is-editing \{/);

// 2. 以真實 DOM 模擬與 VM 執行驗證複製、原位展開編輯、取消、送出截斷後續對話並重問
class FakeClassList {
    constructor(element) {
        this.element = element;
        this.classes = new Set();
    }

    _sync() {
        this.element._className = Array.from(this.classes).join(' ');
    }

    setFromString(value) {
        this.classes = new Set(String(value || '').split(/\s+/).filter(Boolean));
        this._sync();
    }

    add(...names) {
        names.forEach((name) => {
            if (name) {
                this.classes.add(name);
            }
        });
        this._sync();
    }

    remove(...names) {
        names.forEach((name) => this.classes.delete(name));
        this._sync();
    }

    toggle(name, force) {
        const shouldHave = force === undefined ? !this.classes.has(name) : Boolean(force);
        if (shouldHave) {
            this.classes.add(name);
        } else {
            this.classes.delete(name);
        }
        this._sync();
        return shouldHave;
    }

    contains(name) {
        return this.classes.has(name);
    }
}

class FakeElement {
    constructor(tagName) {
        this.tagName = String(tagName || 'div').toUpperCase();
        this._className = '';
        this.classList = new FakeClassList(this);
        this.dataset = Object.create(null);
        this.attributes = new Map();
        this.style = {};
        this.children = [];
        this.parentNode = null;
        this.listeners = new Map();
        this._textContent = '';
        this._innerHTML = '';
        this.value = '';
        this.disabled = false;
        this.focused = false;
        this.selectionStart = 0;
        this.selectionEnd = 0;
        this.scrollHeight = 44;
    }

    // 往上找到根節點；根節點是對話框的訊息區（_isDocumentRoot）才算還在畫面上
    get isConnected() {
        let node = this;
        while (node.parentNode) {
            node = node.parentNode;
        }
        return node._isDocumentRoot === true;
    }

    get className() {
        return this._className;
    }

    set className(value) {
        this.classList.setFromString(value);
    }

    get textContent() {
        if (this.children.length > 0) {
            return (this._textContent || '') + this.children.map((child) => child.textContent).join('');
        }
        return this._textContent;
    }

    set textContent(value) {
        this.children.forEach((child) => {
            child.parentNode = null;
        });
        this.children = [];
        this._innerHTML = '';
        this._textContent = String(value ?? '');
    }

    get innerHTML() {
        return this._innerHTML;
    }

    set innerHTML(value) {
        this.children.forEach((child) => {
            child.parentNode = null;
        });
        this.children = [];
        this._textContent = '';
        this._innerHTML = String(value ?? '');
    }

    appendChild(child) {
        if (child.parentNode) {
            child.remove();
        }
        child.parentNode = this;
        this.children.push(child);
        return child;
    }

    remove() {
        if (!this.parentNode) {
            return;
        }
        const idx = this.parentNode.children.indexOf(this);
        if (idx !== -1) {
            this.parentNode.children.splice(idx, 1);
        }
        this.parentNode = null;
    }

    get nextSibling() {
        if (!this.parentNode) {
            return null;
        }
        const idx = this.parentNode.children.indexOf(this);
        return idx !== -1 && idx + 1 < this.parentNode.children.length
            ? this.parentNode.children[idx + 1]
            : null;
    }

    get nextElementSibling() {
        return this.nextSibling;
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    addEventListener(type, handler) {
        if (!this.listeners.has(type)) {
            this.listeners.set(type, []);
        }
        this.listeners.get(type).push(handler);
    }

    dispatchEvent(event) {
        const handlers = this.listeners.get(event.type) || [];
        for (const handler of handlers) {
            handler(event);
        }
    }

    click() {
        this.dispatchEvent({
            type: 'click',
            preventDefault() {},
            stopPropagation() {}
        });
    }

    focus() {
        this.focused = true;
    }

    setSelectionRange(start, end) {
        this.selectionStart = start;
        this.selectionEnd = end;
    }

    matches(selector) {
        const parts = selector.split('.').filter(Boolean);
        return parts.every((cls) => this.classList.contains(cls));
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
        const results = [];
        const visit = (node) => {
            node.children.forEach((child) => {
                if (child.matches(selector)) {
                    results.push(child);
                }
                visit(child);
            });
        };
        visit(this);
        return results;
    }
}

const messagesEl = new FakeElement('div');
messagesEl._isDocumentRoot = true;
const clipboardHistory = [];
const askAICalls = [];
const storageWrites = [];
const promptHistory = [];
let historyIndex = 0;
let capturedSelectedText = '選取文字';

const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    conversationHistory: [],
    activeAskTask: null,
    askTaskSequence: 0,
    ASK_TASK_CANCELLED_ERROR_NAME: 'AbortError',
    ASK_TASK_STOP_BUTTON_CLASS: 'askpage-submit-stop',
    PROMPT_HISTORY_STORAGE: 'ASKPAGE_PROMPT_HISTORY',
    promptHistory,
    historyIndex,
    capturedSelectedText,
    messagesEl,
    document: {
        createElement(tag) {
            return new FakeElement(tag);
        }
    },
    navigator: {
        clipboard: {
            async writeText(text) {
                clipboardHistory.push(text);
            }
        }
    },
    getLocalizedText(key, substitutions = {}) {
        const message = zhTwCatalog[key]?.message || key;
        return message.replace(/\$([A-Za-z][A-Za-z0-9_]*)\$/g, (match, name) => substitutions[name] ?? match);
    },
    normalizeInputImageDataUrls(urls) {
        return Array.isArray(urls) ? urls.filter(Boolean) : [];
    },
    isImageDataUrl(url) {
        return typeof url === 'string' && url.startsWith('data:image/');
    },
    setImageDataUrlSource(img, url) {
        img.src = url;
    },
    shouldCollapseTextPreview() {
        return false;
    },
    getAssistantStoredText(text) {
        return String(text ?? '');
    },
    renderAssistantMessageElement(el, text) {
        el.textContent = text;
    },
    appendNodeToActiveMessages(node, container) {
        container.appendChild(node);
        return node;
    },
    getActiveMessagesElement(fallback) {
        return fallback;
    },
    getActiveDialogHost() {
        return {};
    },
    getActiveDialogElementById() {
        return null;
    },
    resumeActiveMessagesAutoScroll() {},
    getActiveSelectedText(text) {
        return text;
    },
    async setValue(key, val) {
        storageWrites.push({ key, val });
    },
    scheduleConversationPersist() {},
    flushConversationPersist() {},
    releaseConversationWriter() {},
    prepareConversationMutation: async () => ({ ok: true, changed: false }),
    async askAI(question, selectedText, screenshotDataUrl, inputImageDataUrls, task) {
        askAICalls.push({ question, selectedText, screenshotDataUrl, inputImageDataUrls, task });
        sandbox.appendPersistentMessage('assistant', `AI 針對「${question}」的回答`);
    }
};

vm.createContext(sandbox);
vm.runInContext(`
${sliceSource('function createAskTaskCancellationError()', 'function doesGeminiModelSupportCombinedTools(')}
${sliceSource('function appendCollapsibleTextPreview(', 'function enhanceCodeBlocks(')}
${sliceSource('function addConversationTurn(', 'function clearConversationHistory()')}
${sliceSource('    function appendUserScreenshotThumbnail(', '    function appendAgentTraceMessage(')}
this.addConversationTurn = addConversationTurn;
this.truncateConversationFromTurn = truncateConversationFromTurn;
this.appendMessage = appendMessage;
this.appendPersistentMessage = appendPersistentMessage;
`, sandbox);

(async () => {
    const { addConversationTurn, appendMessage, appendPersistentMessage, conversationHistory } = sandbox;

    // 建立第一輪與第二輪對話
    const firstQuestion = '請幫我總結這篇文章，並以 Markdown 格式輸出';
    const turn1 = addConversationTurn('user', firstQuestion, firstQuestion, {
        screenshotDataUrl: 'data:image/png;base64,AAA',
        inputImageDataUrls: ['data:image/png;base64,BBB']
    });
    const userEl1 = appendMessage('user', firstQuestion, {
        turn: turn1,
        screenshotDataUrl: turn1.screenshotDataUrl,
        inputImageDataUrls: turn1.inputImageDataUrls
    });
    appendPersistentMessage('assistant', '第一輪 AI 回答');

    const secondQuestion = '第二個問題';
    const turn2 = addConversationTurn('user', secondQuestion, secondQuestion);
    appendMessage('user', secondQuestion, { turn: turn2 });
    appendPersistentMessage('assistant', '第二輪 AI 回答');

    assert.strictEqual(messagesEl.children.length, 4);
    assert.strictEqual(conversationHistory.length, 4);

    // 驗證用戶訊息不帶「你: 」前綴，且包含複製與編輯按鈕
    assert.strictEqual(userEl1._textContent, firstQuestion);
    assert.ok(!userEl1.textContent.startsWith('你:'), '不應有「你:」前綴');

    const copyBtn = userEl1.querySelector('.askpage-user-copy-btn');
    const editBtn = userEl1.querySelector('.askpage-user-edit-btn');
    assert.ok(copyBtn, '應有複製按鈕');
    assert.ok(editBtn, '應有編輯按鈕');
    assert.strictEqual(copyBtn.dataset.tooltip, '複製訊息');
    assert.strictEqual(editBtn.dataset.tooltip, '編輯訊息');

    // 測試點擊複製按鈕
    copyBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepStrictEqual(clipboardHistory, [firstQuestion]);
    assert.strictEqual(copyBtn.dataset.state, 'copied');
    assert.strictEqual(copyBtn.dataset.tooltip, '已複製');
    if (copyBtn._copyResetTimer) {
        clearTimeout(copyBtn._copyResetTimer);
    }

    // 測試點擊編輯按鈕 -> 展開原位編輯框，再點取消 -> 還原原訊息且不影響後續對話
    editBtn.click();
    assert.strictEqual(userEl1.classList.contains('is-editing'), true);
    const textarea1 = userEl1.querySelector('.askpage-user-edit-textarea');
    const cancelBtn1 = userEl1.querySelector('.askpage-user-edit-cancel-btn');
    assert.ok(textarea1, '應顯示原位編輯 textarea');
    assert.strictEqual(textarea1.value, firstQuestion);
    assert.strictEqual(textarea1.focused, true);

    textarea1.value = '修改但取消的文字';
    cancelBtn1.click();
    assert.strictEqual(userEl1.classList.contains('is-editing'), false);
    assert.strictEqual(userEl1._textContent, firstQuestion, '取消後應還原原本文字');
    assert.strictEqual(messagesEl.children.length, 4, '取消編輯不應移除後續對話');
    assert.strictEqual(conversationHistory.length, 4);

    // 測試再次點擊編輯並修改送出 -> 截斷後續對話並重新觸發 askAI
    const editBtnAgain = userEl1.querySelector('.askpage-user-edit-btn');
    editBtnAgain.click();
    const textarea2 = userEl1.querySelector('.askpage-user-edit-textarea');
    const submitBtn2 = userEl1.querySelector('.askpage-user-edit-submit-btn');
    const editedQuestion = '請改用條列式重點整理這篇文章';
    textarea2.value = editedQuestion;
    textarea2.dispatchEvent({ type: 'input' });
    assert.strictEqual(submitBtn2.disabled, false);

    submitBtn2.click();
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.strictEqual(userEl1.classList.contains('is-editing'), false);
    assert.strictEqual(userEl1._textContent, editedQuestion, '送出後訊息文字應更新為編輯後內容');
    assert.ok(userEl1.querySelector('.askpage-message-screenshot-thumb'), '編輯後仍保留原本附帶的截圖縮圖');
    assert.ok(userEl1.querySelector('.askpage-user-context-image-thumb'), '編輯後仍保留原本附帶的圖片上下文');
    assert.strictEqual(askAICalls.length, 1, '送出編輯後應重新呼叫 askAI');
    assert.strictEqual(askAICalls[0].question, editedQuestion);
    assert.strictEqual(askAICalls[0].screenshotDataUrl, 'data:image/png;base64,AAA');
    assert.deepStrictEqual(askAICalls[0].inputImageDataUrls, ['data:image/png;base64,BBB']);

    // 後續原本的訊息與歷史應被截斷，只剩下修改後的第一題與新產生的回答
    assert.strictEqual(conversationHistory.length, 2);
    assert.strictEqual(conversationHistory[0].role, 'user');
    assert.strictEqual(conversationHistory[0].content, editedQuestion);
    assert.strictEqual(conversationHistory[1].role, 'assistant');
    assert.strictEqual(conversationHistory[1].content, `AI 針對「${editedQuestion}」的回答`);
    assert.strictEqual(messagesEl.children.length, 2);

    // 2b. 等待同步期間對話被清除（清除與編輯重送同時等同一次同步）：編輯中的訊息已移出對話框，不重新送出
    {
        const userEl = messagesEl.children[0];
        userEl.querySelector('.askpage-user-edit-btn').click();
        userEl.querySelector('.askpage-user-edit-textarea').value = '清除期間送出的編輯';
        const originalPrepare = sandbox.prepareConversationMutation;
        sandbox.prepareConversationMutation = async () => {
            conversationHistory.length = 0;
            messagesEl.children.slice().forEach((child) => child.remove());
            return { ok: true, changed: false };
        };
        const callsBefore = askAICalls.length;
        userEl.querySelector('.askpage-user-edit-submit-btn').click();
        for (let i = 0; i < 5; i++) {
            await new Promise((resolve) => setImmediate(resolve));
        }
        sandbox.prepareConversationMutation = originalPrepare;
        assert.strictEqual(askAICalls.length, callsBefore, '清除後不重新送出編輯');
        assert.strictEqual(conversationHistory.length, 0, '不把剛清除的問題加回對話');
        assert.strictEqual(sandbox.activeAskTask, null, '沒有建立任務');
    }

    // 3. 回歸測試：驗證重開對話框渲染 conversationHistory 時不會觸發 TDZ ReferenceError，
    //    且點擊 /summary 後關閉再重開對話框期間的串流回答不會遺失
    const createDialogIdx = contentScript.indexOf('async function createDialog()');
    const historyRenderIdx = contentScript.indexOf('if (conversationHistory.length > 0)', createDialogIdx);
    const copyIconIdx = contentScript.indexOf('const USER_MESSAGE_COPY_ICON_SVG =');
    const intelliActiveIdx = contentScript.indexOf('let intelliActive = false;', createDialogIdx);
    const promptHistoryDeclIdx = contentScript.indexOf('let promptHistory = [];', createDialogIdx);
    assert.ok(copyIconIdx !== -1 && copyIconIdx < createDialogIdx, 'USER_MESSAGE_COPY_ICON_SVG 必須在 createDialog 之前定義，避免重開對話框時觸發 TDZ ReferenceError');
    assert.ok(intelliActiveIdx !== -1 && intelliActiveIdx < historyRenderIdx, 'intelliActive 必須在 createDialog 首次 await 與歷史渲染前宣告');
    assert.ok(promptHistoryDeclIdx !== -1 && promptHistoryDeclIdx < historyRenderIdx, 'promptHistory 必須在 createDialog 首次 await 與歷史渲染前宣告');

    let currentActiveMessagesEl = messagesEl;
    sandbox.ASSISTANT_FINAL_MESSAGE_SCROLL_OFFSET_PX = 12;
    sandbox.requestAnimationFrame = (cb) => {
        cb();
        return 1;
    };
    sandbox.cancelAnimationFrame = () => {};
    sandbox.scrollMessagesToMessageTop = () => {};
    sandbox.getActiveMessagesElement = () => currentActiveMessagesEl;
    sandbox.appendNodeToActiveMessages = (node) => {
        if (currentActiveMessagesEl) {
            currentActiveMessagesEl.appendChild(node);
        }
        return node;
    };
    vm.runInContext(`
${sliceSource('    function createStreamingAssistantMessageRenderer() {', '    async function refreshUsagePromptMessage(')}
this.createStreamingAssistantMessageRenderer = createStreamingAssistantMessageRenderer;
`, sandbox);

    const summaryTurn = addConversationTurn('user', '/summary', '/summary');
    appendMessage('user', '/summary', { turn: summaryTurn });
    const renderer = sandbox.createStreamingAssistantMessageRenderer();
    renderer.append('第一段摘要');
    assert.strictEqual(conversationHistory[conversationHistory.length - 1].content, '第一段摘要');
    assert.strictEqual(conversationHistory[conversationHistory.length - 1].includeInModelContext, false);

    // 模擬使用者點擊網頁關閉對話框，接著在串流期間再次啟動 AskPage
    currentActiveMessagesEl = null;
    renderer.append('、第二段摘要');

    const reopenedMessagesEl = new FakeElement('div');
    currentActiveMessagesEl = reopenedMessagesEl;
    conversationHistory.forEach((turn) => {
        appendMessage(turn.role, turn.displayContent || turn.content, {
            renderedHtml: turn.renderedHtml || '',
            suppressCopyButton: turn.suppressCopyButton,
            extraClassName: turn.extraClassName,
            screenshotDataUrl: turn.screenshotDataUrl || '',
            inputImageDataUrls: turn.inputImageDataUrls || [],
            turn
        });
    });
    assert.strictEqual(reopenedMessagesEl.children.length, conversationHistory.length);

    const finalizedEl = renderer.finalize('第一段摘要、第二段摘要（完成）');
    assert.strictEqual(reopenedMessagesEl.children.length, conversationHistory.length, '串流完成時應直接更新重開對話框中的既有訊息節點，而非重複新增');
    assert.strictEqual(finalizedEl, reopenedMessagesEl.children[reopenedMessagesEl.children.length - 1]);
    assert.strictEqual(finalizedEl.textContent, '第一段摘要、第二段摘要（完成）');
    assert.strictEqual(finalizedEl.classList.contains('askpage-streaming-answer'), false);
    assert.strictEqual(conversationHistory[conversationHistory.length - 1].content, '第一段摘要、第二段摘要（完成）');
    assert.strictEqual(conversationHistory[conversationHistory.length - 1].includeInModelContext, true);

    assert.ok(
        contentScript.includes('Boolean(activeAskTask)'),
        'shouldKeepDialogVisible 應在生成答案期間（activeAskTask）保持對話框不進入 dimmed 狀態，避免 hover 閃爍'
    );
    assert.ok(
        contentScript.includes('if (dialog.dataset.askpageDimmed !== nextDimmedValue)'),
        'setDialogDimmed 應只在狀態實際變更時才寫入 dataset.askpageDimmed，避免 mousemove 重複觸發樣式重算'
    );
    assert.ok(
        contentScript.includes('function updateReasoningTraceInPlace('),
        '串流思考軌跡應支援就地更新，避免每幀重建 <details> 導致 hover 閃爍'
    );
    assert.match(
        styleSheet,
        /#gemini-qna-dialog\s*\{[\s\S]*?contain:\s*layout style;/,
        '#gemini-qna-dialog 不應搭配 contain: paint 與 backdrop-filter，避免子節點高頻重繪與 hover 時觸發合成層閃爍'
    );
    assert.doesNotMatch(
        styleSheet,
        /backdrop-filter\s*:/,
        'style.css 不應在對話框或子元件使用 backdrop-filter，避免思考與工具步驟動畫期間 hover 造成整框合成層閃爍'
    );
    assert.match(
        styleSheet,
        /@keyframes askpageTracePulse\s*\{[\s\S]*?opacity:\s*0\.38;/,
        'askpageTracePulse 應使用合成層友善的 opacity 動畫而非每幀重繪 box-shadow'
    );

    console.log('user-message-actions: ok');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});




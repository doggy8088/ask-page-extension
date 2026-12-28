'use strict';

// 內建技能收斂後的行為：/clear 永遠存在、/summary 可停用、/screenshot 與 /agent 已移除；
// 停用的技能以 /名稱 執行時只提示、不送出。

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(rootDir, relativePath), 'utf8');
const contentSource = read('src/content.js');
const locales = ['zh_TW', 'en', 'zh_CN', 'ja', 'ko'];
const catalogs = Object.fromEntries(locales.map((locale) => [locale, JSON.parse(read(`src/_locales/${locale}/messages.json`))]));
const zhTw = catalogs.zh_TW;

function section(source, start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert(first >= 0 && last > first, `Missing source section: ${start}`);
    return source.slice(first, last);
}

function translate(key, substitutions) {
    const message = zhTw[key]?.message || key;
    return message.replace(/\$([A-Za-z][A-Za-z0-9_]*)\$/g, (match, name) => (
        substitutions && substitutions[name] !== undefined ? String(substitutions[name]) : match
    ));
}

let storageData = {};
const storageListeners = [];
const sandbox = {
    AbortController,
    console: { log() {}, debug() {}, warn() {}, error() {}, info() {} },
    DOMPurify: { sanitize: (value) => value },
    AskPageI18n: { t: translate },
    chrome: {
        runtime: { getURL: (resource) => resource, onMessage: { addListener() {} }, sendMessage() {} },
        storage: {
            local: {
                async get(keys) {
                    const list = Array.isArray(keys) ? keys : [keys];
                    return Object.fromEntries(list.filter((key) => key in storageData).map((key) => [key, storageData[key]]));
                },
                async set() {}
            },
            onChanged: { addListener(listener) { storageListeners.push(listener); } }
        }
    },
    document: { addEventListener() {} },
    window: { location: { href: 'about:blank' } }
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read('src/lib/skill-schema.js'), sandbox, { filename: 'lib/skill-schema.js' });
vm.runInContext(contentSource, sandbox, { filename: 'content.js' });

// createDialog 內部函式與其相依的 UI 狀態，以最小替身提供。
const messages = [];
const askCalls = [];
const modeCalls = [];
Object.assign(sandbox, {
    getTemplateBuiltinValues: () => ({ SELECTED_TEXT: '' }),
    templateRequiresMissingSelectedText: () => false,
    rejectForMissingSelectedText: () => { throw new Error('unexpected missing selection'); },
    input: { value: '', focus() {} },
    snippetState: null,
    inputContextImageDataUrls: [],
    capturedSelectedText: '',
    promptHistory: [],
    historyIndex: 0,
    messagesEl: { innerHTML: '' },
    hideIntelliBox() {},
    inputWrapper: { classList: { add() {}, remove() {} } },
    snippetOverlay: {},
    renderSnippetOverlay() {},
    applyActiveSelection() {},
    clearInputContextImages() {},
    setInputValue(value) { sandbox.input.value = value; },
    appendMessage(role, text) { messages.push({ role, text }); },
    appendErrorMessageAndStore(text) { messages.push({ role: 'error', text }); },
    appendUsagePromptMessage: async () => {},
    postLearnDraftCard() {},
    hasPendingAnnotatedScreenshotContext: () => false,
    applyCustomCommandExecutionMode: async (command) => { modeCalls.push(command); },
    getActiveProviderConfig: async () => ({ type: 'gemini' }),
    getAgentGlowColor: async () => '',
    askGemini: async (question) => { askCalls.push(question); },
    prepareConversationMutation: async () => ({ ok: true, changed: false }),
    canUpdateAskTaskUi: () => true
});
vm.runInContext(`${section(contentSource, '    function rejectDisabledSkill(', '    // 沒有選取文字時')}
${section(contentSource, '    function getUserInvocableSkills() {', '    const intelliBox = document.createElement')}
${section(contentSource, '    function createInlineSlashCommandMarkup(', '    function stripInteractiveCommandAttributes(')}
${section(contentSource, '    async function handleAsk() {', '    async function showIntelliBox(')}
${section(contentSource, '    function startSnippetMode(', '    function renderSnippetOverlay(')}
${section(contentSource, '    function exitSnippetMode()', '    function hideIntelliBox()')}
${section(contentSource, '    async function askAI(', '\n    }\n}\n')}
    }
globalThis.__builtin = {
    getIntelliCommands,
    buildUsageCommandsHtml,
    buildPromptCommandListCopyText,
    buildCustomCommandListCopyText,
    handleAsk
};`, sandbox, { filename: 'content.js#dialog' });
const api = sandbox.__builtin;

const skillRecords = [
    { name: 'translate', command: '/翻譯', description: 'Translate text', instructions: 'Translate it', invocation: 'auto' },
    { name: 'secret', command: '/secret', description: 'Secret', instructions: 'TOP SECRET BODY', invocation: 'explicit', askpage: { mode: 'agent', screenshotEnabled: true } },
    { name: 'paused', command: '/paused', description: 'Paused', instructions: 'PAUSED BODY', invocation: 'auto', enabled: false }
];

async function setStorage(data) {
    storageData = data;
    storageListeners.forEach((listener) => listener({ ASKPAGE_SKILLS: {}, CUSTOM_SUMMARY_ENABLED: {} }, 'local'));
    await sandbox.ensureSkillsRuntime();
}

async function ask(question) {
    messages.length = 0;
    askCalls.length = 0;
    modeCalls.length = 0;
    sandbox.input.value = question;
    await api.handleAsk();
}

(async () => {
    // ---------- / 自動完成 ----------
    await setStorage({ ASKPAGE_SKILLS: skillRecords });
    let commands = [...(await api.getIntelliCommands()).map((command) => command.cmd)];
    assert.deepStrictEqual(commands, ['/clear', '/summary', '/learn', '/翻譯', '/secret'], '停用技能不進自動完成');
    assert.ok(!commands.includes('/screenshot') && !commands.includes('/agent'), '/screenshot、/agent 已移除');
    const translateItem = (await api.getIntelliCommands()).find((command) => command.cmd === '/翻譯');
    assert.strictEqual(translateItem.desc, 'Translate text', '描述使用 description');
    assert.strictEqual(translateItem.template, 'Translate it');

    await setStorage({ ASKPAGE_SKILLS: skillRecords, CUSTOM_SUMMARY_ENABLED: false });
    commands = [...(await api.getIntelliCommands()).map((command) => command.cmd)];
    assert.deepStrictEqual(commands, ['/clear', '/learn', '/翻譯', '/secret'], '/summary 停用後不進自動完成');

    // ---------- 使用說明與複製文字 ----------
    const enabledHtml = api.buildUsageCommandsHtml([], { summaryEnabled: true });
    assert.ok(enabledHtml.includes('data-askpage-command="/clear"'));
    assert.ok(enabledHtml.includes('data-askpage-command="/summary"'));
    assert.ok(enabledHtml.includes('data-askpage-command="/learn"'));
    const disabledHtml = api.buildUsageCommandsHtml([], { summaryEnabled: false });
    assert.ok(disabledHtml.includes('data-askpage-command="/clear"'));
    assert.ok(!disabledHtml.includes('/summary'));
    assert.ok(disabledHtml.includes('data-askpage-command="/learn"'));
    for (const html of [enabledHtml, disabledHtml]) {
        assert.ok(!html.includes('/screenshot') && !html.includes('/agent'));
    }

    const enabledCopy = api.buildPromptCommandListCopyText({ summaryEnabled: true });
    assert.strictEqual(enabledCopy, '**內建技能：**\n- /clear - 清除對話與提問紀錄\n- /summary - 總結本頁內容\n- /learn - 從本次工作階段學習並建立技能');
    const disabledCopy = api.buildPromptCommandListCopyText({ summaryEnabled: false });
    assert.strictEqual(disabledCopy, '**內建技能：**\n- /clear - 清除對話與提問紀錄\n- /learn - 從本次工作階段學習並建立技能');

    const customCopy = api.buildCustomCommandListCopyText([{ cmd: '/翻譯', desc: 'Translate text' }]);
    assert.match(customCopy, /- \/翻譯 - Translate text/);
    const customHtml = api.buildUsageCommandsHtml([{ cmd: '/翻譯', desc: 'Translate text' }], { summaryEnabled: true });
    assert.ok(customHtml.includes('data-askpage-command="/翻譯"'));

    // ---------- 執行：/summary 停用 ----------
    await ask('/summary');
    assert.strictEqual(askCalls.length, 0, '/summary 停用時不送出');
    assert.deepStrictEqual(messages.map((message) => message.role), ['user', 'assistant']);
    assert.strictEqual(messages[1].text, translate('skillDisabled', { skill: '/summary' }));

    // ---------- 執行：/summary 啟用 ----------
    await setStorage({ ASKPAGE_SKILLS: skillRecords });
    await ask('/summary');
    assert.deepStrictEqual(askCalls, [zhTw.summaryPrompt.message]);

    // ---------- 執行：停用的使用者技能 ----------
    await ask('/paused');
    assert.strictEqual(askCalls.length, 0, '停用技能不送出');
    assert.strictEqual(messages[1].text, translate('skillDisabled', { skill: '/paused' }));
    assert.ok(!JSON.stringify(messages).includes('PAUSED BODY'));

    // ---------- 執行：明確技能 ----------
    await ask('/secret');
    assert.deepStrictEqual(askCalls, ['TOP SECRET BODY'], '明確技能以本文取代輸入');
    assert.strictEqual(modeCalls.length, 1);
    assert.strictEqual(modeCalls[0].mode, 'agent');
    assert.strictEqual(modeCalls[0].screenshotEnabled, true);

    // ---------- 執行：不帶 / 的技能名稱是一般提問，不觸發技能 ----------
    for (const question of ['secret', 'paused', '翻譯']) {
        await ask(question);
        assert.deepStrictEqual(askCalls, [question], `${question} 當一般提示詞送出`);
        assert.strictEqual(modeCalls.length, 0);
        assert.ok(!messages.some((message) => message.text === translate('skillDisabled', { skill: question })), '不顯示技能已停用');
    }

    // ---------- 執行：已移除的 /screenshot、/agent 與未命中的 /字串 ----------
    for (const question of ['/agent', '/screenshot', '/unknown']) {
        await ask(question);
        assert.deepStrictEqual(askCalls, [question], `${question} 當一般提示詞送出`);
        assert.strictEqual(modeCalls.length, 0);
    }

    // ---------- 執行：/技能名稱 後面接補充文字 ----------
    await setStorage({ ASKPAGE_SKILLS: skillRecords });
    await ask('/secret 語氣輕鬆一點');
    assert.deepStrictEqual(askCalls, ['TOP SECRET BODY\n\n語氣輕鬆一點'], '補充文字接在提示詞最後面，前面補兩個換行');
    assert.strictEqual(modeCalls.length, 1, '仍套用技能的模式設定');

    await ask('/summary 重點放在價格');
    assert.deepStrictEqual(askCalls, [`${zhTw.summaryPrompt.message}\n\n重點放在價格`], '/summary 也接受補充文字');

    await ask('/paused 補充');
    assert.strictEqual(askCalls.length, 0, '停用的技能帶補充文字也不送出');
    assert.strictEqual(messages[1].text, translate('skillDisabled', { skill: '/paused' }));

    await ask('/unknown 補充文字');
    assert.deepStrictEqual(askCalls, ['/unknown 補充文字'], '找不到技能時原文送出');
    assert.strictEqual(modeCalls.length, 0);

    await setStorage({ ASKPAGE_SKILLS: skillRecords, CUSTOM_SUMMARY_ENABLED: false });
    await ask('/summary 重點放在價格');
    assert.strictEqual(askCalls.length, 0, '/summary 停用時帶補充文字也不送出');
    assert.strictEqual(messages[1].text, translate('skillDisabled', { skill: '/summary' }));

    // ---------- 執行：有變數的技能，補充文字依序填入變數 ----------
    await setStorage({ ASKPAGE_SKILLS: [
        { name: 'stylebot', command: '/stylebot', description: 'Restyle', instructions: 'Restyle ${site} so that ${what}', invocation: 'explicit' },
        { name: 'greet', command: '/greet', description: 'Greet', instructions: 'Hi ${name} from ${country:TW}', invocation: 'explicit' }
    ] });
    await ask('/stylebot example.com make the header blue');
    assert.deepStrictEqual(askCalls, ['Restyle example.com so that make the header blue']);
    await ask('/greet Will');
    assert.deepStrictEqual(askCalls, ['Hi Will from TW'], '沒給的變數用預設值');
    await ask('/stylebot example.com');
    assert.strictEqual(askCalls.length, 0, '缺少必填變數時不送出');
    assert.strictEqual(messages[1].text, translate('customCommandTemplateVariablesError', { command: '/stylebot', usage: '/stylebot [site] [what]' }));
    assert.ok(!messages[1].text.includes('Tab'), '錯誤訊息不再要求按 Tab 展開');

    let captures = 0;
    sandbox.captureViewportScreenshot = async () => { captures++; return null; };
    sandbox.snippetState = { screenshotEnabled: true, promptValue: '已填好的技能內容', executeCustomCommand: async () => {} };
    await ask('已填好的技能內容');
    await ask('下一個一般提問');
    assert.strictEqual(captures, 1);

    const notices = [];
    sandbox.setLocalizedInputImageNotice = (key) => notices.push(key);
    vm.runInContext('activeAskTask = { steerBuffer: { enqueue() { throw new Error("unexpected steer"); } } };', sandbox);
    await ask('/learn summarize');
    assert.deepStrictEqual(notices, ['learnWaitForTask']);
    assert.strictEqual(sandbox.input.value, '/learn summarize');
    assert.deepStrictEqual(askCalls, []);
    vm.runInContext('activeAskTask = null;', sandbox);

    let visibleSkills;
    sandbox.getLearnTraceStore = () => ({});
    sandbox.AskPageLearnContext = {
        summarizeStore: () => ({ taskCount: 1, eventCount: 1 }),
        buildLearnPrompt(store, options) {
            visibleSkills = options.existingSkills.map((skill) => skill.name);
            return 'Learn prompt';
        }
    };
    await setStorage({ ASKPAGE_SKILLS: [...skillRecords, {
        ...skillRecords[0], name: 'other-site', command: '/other', askpage: { urlPrefix: 'https://other.example/' }
    }] });
    await ask('/learn');
    assert.deepStrictEqual(Array.from(visibleSkills), ['translate']);

    // 模擬模型嘗試操作網頁，確認內建技能仍保持展開。
    let minimizeCount = 0;
    sandbox.recordMinimize = () => { minimizeCount++; };
    const openDialog = () => vm.runInContext('activeDialogState = { minimizeForAgentTask: recordMinimize };', sandbox);
    const answer = sandbox.askGemini;
    const attemptPageAction = async (question, selectedText, screenshot, images, task) => {
        await answer(question);
        sandbox.minimizeDialogForPageAction(task);
    };
    await setStorage({
        ASKPAGE_SKILLS: skillRecords,
        HTML_MODE_ENABLED: true,
        AGENT_GLOW_EFFECT_ENABLED: false
    });
    openDialog();
    sandbox.askGemini = attemptPageAction;
    await sandbox.triggerInlineSlashCommand('/summary');
    assert.strictEqual(askCalls.at(-1), zhTw.summaryPrompt.message);
    assert.strictEqual(minimizeCount, 0, '點擊 /summary 時保持展開');
    vm.runInContext('activeDialogState = null;', sandbox);
    openDialog();
    sandbox.askGemini = answer;
    await ask('孔子故鄉?');
    assert.deepStrictEqual(askCalls, ['孔子故鄉?']);
    assert.strictEqual(minimizeCount, 0, '摘要完成後關閉再開啟對話框，追問不應自動縮小');

    sandbox.askGemini = attemptPageAction;
    storageData.CUSTOM_SUMMARY_PROMPT = '摘要重點為 ${主題:價格}';
    await ask('/summary 規格');
    assert.deepStrictEqual(askCalls, ['摘要重點為 規格']);
    assert.strictEqual(minimizeCount, 0, '/summary 帶參數時保持展開');
    sandbox.startSnippetMode((await api.getIntelliCommands()).find((item) => item.cmd === '/summary'));
    let retry;
    const prepare = sandbox.prepareConversationMutation;
    sandbox.prepareConversationMutation = async (callback) => {
        retry = callback;
        return { ok: false };
    };
    await api.handleAsk();
    assert.strictEqual(askCalls.length, 1, '另一分頁忙碌時暫停送出');
    sandbox.prepareConversationMutation = prepare;
    await retry();
    assert.strictEqual(askCalls.at(-1), '摘要重點為 價格');
    assert.strictEqual(minimizeCount, 0, '從選單填完 /summary 變數，跨分頁同步後重送也保持展開');
    await ask('/learn 表單');
    assert.deepStrictEqual(askCalls, ['Learn prompt']);
    assert.strictEqual(minimizeCount, 0, '/learn 有軌跡並呼叫模型時保持展開');
    sandbox.askGemini = answer;
    await ask('繼續');
    assert.strictEqual(minimizeCount, 0, '/learn 之後追問也不縮小');

    sandbox.AskPageLearnContext.summarizeStore = () => ({ taskCount: 0, eventCount: 0 });
    await ask('/learn');
    assert.deepStrictEqual(askCalls, []);
    assert.strictEqual(messages.at(-1).text, zhTw.learnNoTraceMessage.message);
    await ask('繼續');
    assert.strictEqual(minimizeCount, 0, '/learn 由本機回覆沒有軌跡後，追問也不縮小');

    // 執行自訂技能與追加指示都維持展開，直到模型開始操作網頁。
    let steer;
    sandbox.askGemini = async (question, selectedText, screenshot, images, task) => {
        askCalls.push(question);
        assert.strictEqual(minimizeCount, 0);
        sandbox.input.value = '再補充一點';
        await api.handleAsk();
        [steer] = task.steerBuffer.drain();
        assert.strictEqual(minimizeCount, 0, '追加指示不觸發縮小');
        sandbox.minimizeDialogForPageAction(task);
    };
    await ask('/翻譯');
    assert.deepStrictEqual(askCalls, ['Translate it']);
    assert.strictEqual(steer?.question, '再補充一點');
    assert.strictEqual(minimizeCount, 1, '先前執行過內建技能仍可在操作網頁時縮小');

    // ---------- 語系 ----------
    const removedKeys = ['builtInCommandCopyText', 'commandScreenshot', 'commandAgent', 'enableScreenshot', 'disableScreenshot', 'switchToInquiryMode', 'switchToAgentMode'];
    for (const locale of locales) {
        for (const key of removedKeys) {
            assert.ok(!(key in catalogs[locale]), `${locale} 不應保留孤兒 key ${key}`);
        }
        for (const key of ['skillDisabled', 'builtInSkillsCopyHeading']) {
            assert.ok(catalogs[locale][key]?.message, `${locale} 缺少 ${key}`);
        }
    }
    for (const key of removedKeys) {
        assert.ok(!contentSource.includes(`'${key}'`), `content.js 不應再使用 ${key}`);
        assert.ok(!read('src/settings.js').includes(`'${key}'`), `settings.js 不應再使用 ${key}`);
    }

    console.log('builtin-skills: ok');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

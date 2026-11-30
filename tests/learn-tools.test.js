'use strict';

// /learn 在內容腳本裡的接線與兩個工具的實際行為。
// 這裡刻意不提供 chrome 物件：任何「順手寫入 storage」的實作都會直接爆掉。

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(rootDir, relativePath), 'utf8');
const contentSource = read('src/content.js');
const locales = ['zh_TW', 'en', 'zh_CN', 'ja', 'ko'];

const Learn = require(path.join(rootDir, 'src', 'lib', 'learn-context.js'));
const Skills = require(path.join(rootDir, 'src', 'lib', 'skill-schema.js'));
const Policy = require(path.join(rootDir, 'src', 'lib', 'tool-policy.js'));

// ---------- 模組與清單接線 ----------
{
    assert.ok(Skills.RESERVED_COMMANDS.includes('/learn'), '/learn 必須是保留技能');
    assert.strictEqual(Policy.classifyToolRisk('inspect_learning_context'), Policy.TOOL_RISK.READ_ONLY);
    assert.strictEqual(Policy.classifyToolRisk('propose_skill'), Policy.TOOL_RISK.READ_ONLY);
    assert.strictEqual(Policy.requiresExplicitApproval('inspect_learning_context'), false);
    assert.strictEqual(Policy.requiresExplicitApproval('propose_skill'), false);
}

{
    const manifest = JSON.parse(read('platforms/base/manifest.base.json'));
    const scripts = manifest.content_scripts[0].js;
    const learnIndex = scripts.indexOf('lib/learn-context.js');
    assert.ok(learnIndex > -1, 'manifest 必須載入 lib/learn-context.js');
    assert.ok(learnIndex > scripts.indexOf('lib/debug-logger.js'), 'learn-context 需要 debug-logger 的 redactText');
    assert.strictEqual(scripts[learnIndex + 1], 'content.js', 'learn-context 必須在 content.js 之前載入');
}

{
    const settingsSource = read('src/settings.js');
    assert.match(settingsSource, /\{ cmd: '\/learn', descKey: 'commandLearnSkills', builtin: true \}/);
}

{
    assert.match(contentSource, /const builtInCommands = \[/);
    assert.match(contentSource, /builtInCommands\.push\(\{ cmd: '\/learn', desc: getLocalizedText\('commandLearnSkills'\) \}\)/);
    assert.match(contentSource, /lines\.push\(`- \/learn - \$\{getLocalizedText\('commandLearnSkills'\)\}`\)/);
    assert.match(contentSource, /createUsageCommandHtml\('\/learn', getLocalizedText\('commandLearnSkills'\)\)/);
}

// ---------- 軌跡收集與生命週期 ----------
{
    assert.match(
        contentSource,
        /recordTrace\([^;]*?\);\s*\n(?:\s*\/\/[^\n]*\n)*\s*collectLearnTrace\(traceEvent\);/,
        'handleExecutionTraceEvent 必須在記錄後收集軌跡'
    );
    assert.match(contentSource, /function clearConversationHistory\([\s\S]*?resetLearnTraceStore\(\);/);
    assert.match(
        contentSource,
        /const learnTaskRecord = globalThis\.AskPageLearnContext\?\.beginTask\?\.\(getLearnTraceStore\(\)[\s\S]{0,1600}?endTask\?\.\(getLearnTraceStore\(\), learnTaskRecord\?\.id/,
        'askAI 必須在邊界開始與結束軌跡任務'
    );
    assert.match(contentSource, /function isLearnModeEnabled\(task\) {\s*\n\s*return Boolean\(task && task\.learnMode === true\);/);
}

// ---------- 工具注入只發生在 learn 模式 ----------
{
    const callSites = contentSource.match(/(?:=\s*|\()buildTaskToolOptions\(taskContext/g) || [];
    assert.strictEqual(callSites.length, 4, 'OpenAI、Azure、相容端點、Anthropic 四個呼叫端都要經過 buildTaskToolOptions');
    assert.match(contentSource, /function buildTaskToolOptions\(taskContext, base = \{\}\) {[\s\S]*?includeLearnTools: learnMode/);
    assert.match(contentSource, /includeLearnTools: learnMode,/);
    assert.match(contentSource, /includePageTools: learnMode \? false : /);
    assert.match(contentSource, /includeSkillTools: learnMode \? false : /);
    assert.match(contentSource, /anthropicWebSearchEnabled && !isLearnModeEnabled\(taskContext\)/);
    assert.match(contentSource, /const isLearnTool = globalThis\.AskPageLearnContext\?\.LEARN_TOOL_NAMES\?\.includes\?\.\(name\) === true;/);
    assert.match(
        contentSource,
        /if \(name === 'inspect_learning_context'\) \{[\s\S]{0,200}?buildInspectLearningContextResult\(toolArgs\)/
    );
    assert.match(
        contentSource,
        /if \(name === 'propose_skill'\) \{[\s\S]{0,200}?buildProposeSkillResult\(toolArgs, toolContext\)/
    );
}

// ---------- /learn 分派與回合還原 ----------
{
    assert.match(contentSource, /if \(invokedCommand === '\/learn'\) \{/, 'resolveSubmissionPayload 必須有 /learn 分支');
    assert.match(contentSource, /getLocalizedText\('learnNoTraceMessage'\)/);
    assert.match(contentSource, /learnRequested: true/);
    assert.match(contentSource, /learnUserTurn\.content = preresolvedPayload\.displayedQuestion/);
    assert.match(contentSource, /postLearnDraftCard\(task\);/);
    assert.match(contentSource, /data-askpage-learn-action/);
    assert.match(contentSource, /async function createSkillFromLearnDraft\(draft\)/);
    assert.match(
        contentSource,
        /chrome\.storage\.local\.set\(\{ \[library\.SKILLS_STORAGE_KEY\]: \[\.\.\.existing, skill\] \}\)/,
        '寫入技能管理時必須存陣列（與設定頁一致）'
    );
}

// ---------- 五個 locale 的文案對齊 ----------
{
    const requiredKeys = [
        'commandLearnSkills',
        'learnNoTraceMessage',
        'learnDraftCardTitle',
        'learnDraftCardSubtitle',
        'learnDraftCardBodyLabel',
        'learnDraftCommandLabel',
        'learnDraftNameLabel',
        'learnDraftModeLabel',
        'learnDraftScopeLabel',
        'learnDraftScopeAll',
        'learnDraftEvidenceLabel',
        'learnDraftCreateButton',
        'learnDraftEditButton',
        'learnDraftDiscardButton',
        'learnDraftCreatedMessage',
        'learnDraftDiscardMessage',
        'learnDraftConflictMessage',
        'learnDraftSaveFailedMessage'
    ];
    for (const locale of locales) {
        const catalog = JSON.parse(read(`src/_locales/${locale}/messages.json`));
        for (const key of requiredKeys) {
            assert.ok(catalog[key], `${locale} 缺少 ${key}`);
            assert.ok(String(catalog[key].message).trim().length > 0, `${locale}.${key} 不可為空`);
        }
        ['learnDraftCreatedMessage', 'learnDraftConflictMessage', 'learnDraftSaveFailedMessage'].forEach((key) => {
            assert.ok(catalog[key].placeholders, `${locale}.${key} 需要 placeholders`);
        });
    }
}

// ---------- 草稿卡 HTML：所有模型輸出一律轉義 ----------
{
    const zhTw = JSON.parse(read('src/_locales/zh_TW/messages.json'));
    const sandbox = {
        console: { log() {}, warn() {}, error() {} },
        getLocalizedText: (key) => zhTw[key]?.message || key
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);

    const escapeHtmlSource = contentSource.slice(
        contentSource.indexOf('function escapeHtml(value) {'),
        contentSource.indexOf('function getSafeMarkdownCodeLanguageClass(')
    );
    const cardStart = contentSource.indexOf('    function getLearnDraftModeText(mode) {');
    const cardEnd = contentSource.indexOf('    // 任務結束後才貼卡片：');
    assert.ok(cardStart > 0 && cardEnd > cardStart, '草稿卡來源切片失敗');
    vm.runInContext(`${escapeHtmlSource}
${contentSource.slice(cardStart, cardEnd)}
this.buildLearnDraftCardHtml = buildLearnDraftCardHtml;`, sandbox, { filename: 'content.js#learn-card' });

    const hostile = {
        draftId: 'learn-1"><script>alert(1)</script>',
        name: 'x"><img src=x onerror=alert(1)>',
        command: '/x<b>bold</b>',
        description: '<script>alert(2)</script>',
        instructions: '## </pre><script>alert(3)</script>',
        mode: 'agent',
        urlPrefix: '"><svg onload=alert(4)>',
        evidence: [{ taskId: 1, round: 2, reason: '<script>alert(5)</script>' }]
    };
    const html = sandbox.buildLearnDraftCardHtml(hostile);
    assert.ok(!html.includes('<script'), '模型輸出的 script 必須被轉義');
    assert.ok(!html.includes('<svg'), '模型輸出的 svg 必須被轉義');
    assert.ok(!html.includes('<img'), '模型輸出的 img 必須被轉義');
    assert.ok(html.includes('&lt;script&gt;'));

    // 卡片只能出現固定的結構標籤；模型輸出的任何標籤都必須變成文字。
    const allowedTags = new Set(['div', 'dl', 'dt', 'dd', 'p', 'details', 'summary', 'pre', 'ul', 'li', 'button', 'code', 'span']);
    const tags = html.match(/<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g) || [];
    assert.ok(tags.length > 0);
    tags.forEach((tag) => {
        const name = tag.match(/<\/?([a-zA-Z][a-zA-Z0-9]*)/)[1].toLowerCase();
        assert.ok(allowedTags.has(name), `草稿卡出現了預期外的標籤：${tag}`);
    });

    // 卡片只產生固定的結構標記，按鈕與草稿 id 是唯一交給 DOM 的資料。
    assert.ok(html.includes('data-askpage-learn-card="true"'));
    assert.ok(html.includes('data-askpage-learn-draft-id="learn-1&quot;&gt;&lt;script&gt;'));
    ['create', 'edit', 'discard'].forEach((action) => {
        assert.ok(html.includes(`data-askpage-learn-action="${action}"`), `缺少 ${action} 按鈕`);
    });
    assert.ok(html.includes('<details class="askpage-learn-card-body">'), '本文要有 <details> 收合');
    assert.ok(html.includes('<code>/x&lt;b&gt;bold&lt;/b&gt;</code>'), '觸發名稱以 <code> 呈現');

    // 沒有 urlPrefix 時顯示「所有網站」；沒有 evidence 時不渲染區塊。
    const plain = sandbox.buildLearnDraftCardHtml({ ...hostile, urlPrefix: '', evidence: [] });
    assert.ok(plain.includes(zhTw.learnDraftScopeAll.message));
    assert.ok(!plain.includes('askpage-learn-card-evidence'));
}

// ---------- 草稿卡樣式 ----------
{
    const style = read('src/style.css');
    ['.askpage-learn-card', '.askpage-learn-card-actions', '.askpage-learn-card-primary', '.askpage-learn-card-status']
        .forEach((selector) => assert.ok(style.includes(selector), `style.css 缺少 ${selector}`));
}

// ---------- 兩個工具的實際行為 ----------
function createSandbox() {
    const sandbox = {
        console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
        AskPageLearnContext: Learn,
        MIN_TOOL_RESULT_MAX_CHARS: 1000,
        toolResultMaxChars: 6000,
        TOOL_RESULT_PREVIEW_MAX_CHARS: 6000,
        skillsRuntime: { skills: [] },
        learnDrafts: new Map(),
        learnDraftSequence: 0,
        store: Learn.createTraceStore({ pageUrl: 'https://example.com/checkout?token=sk-SECRET123456' }),
        getLearnTraceStore: () => sandbox.store,
        createToolResult: (success, message, data = {}, warnings = [], matchedTargets = []) => ({
            success, message, data, warnings, matchedTargets
        })
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    const start = contentSource.indexOf('    function getLearnPageBudgetChars() {');
    const end = contentSource.indexOf('    async function executeToolCallUngoverned(');
    assert.ok(start > 0 && end > start, '來源切片失敗');
    vm.runInContext(`${contentSource.slice(start, end)}
this.getLearnPageBudgetChars = getLearnPageBudgetChars;
this.buildInspectLearningContextResult = buildInspectLearningContextResult;
this.buildProposeSkillResult = buildProposeSkillResult;`, sandbox, { filename: 'content.js#learn-tools' });
    return sandbox;
}

{
    const sandbox = createSandbox();
    assert.strictEqual(sandbox.chrome, undefined, 'learn 工具不得依賴 chrome 才能運作');

    // 沒有任何軌跡時直接說明，不編造內容。
    const empty = sandbox.buildInspectLearningContextResult({ scope: 'overview' });
    assert.strictEqual(empty.success, false);
    assert.match(empty.message, /還沒有任何工具呼叫紀錄/);

    Learn.beginTask(sandbox.store, { id: 1, provider: 'gemini', model: 'gemini-x', question: '填寫結帳' });
    Learn.recordToolCalls(sandbox.store, 1, {
        round: 1,
        toolCalls: [{ id: 'c1', name: 'click', args: { ref: 'e1' } }]
    });
    Learn.recordToolResults(sandbox.store, 1, {
        round: 1,
        toolResults: [{ id: 'c1', name: 'click', durationMs: 8, result: { success: false, message: 'ref not found' } }]
    });

    const overview = sandbox.buildInspectLearningContextResult({ scope: 'overview' });
    assert.strictEqual(overview.success, true);
    assert.strictEqual(typeof overview.data.payload, 'string', 'payload 是緊湊 JSON 字串');
    assert.ok(!overview.data.payload.includes('\n'), 'payload 不可有換行，避免二次序列化膨脹');
    const payload = JSON.parse(overview.data.payload);
    assert.strictEqual(payload.scope, 'overview');
    assert.strictEqual(payload.taskCount, 1);
    assert.strictEqual(payload.tasks[0].failedCalls, 1);
    assert.ok(
        overview.data.payload.length <= sandbox.getLearnPageBudgetChars(),
        `payload 必須在分頁預算內：${overview.data.payload.length}`
    );
    assert.strictEqual(overview.data.truncated, false);
    assert.strictEqual(overview.data.nextCursor, '');

    const detail = sandbox.buildInspectLearningContextResult({ scope: 'task', task_id: 1 });
    assert.strictEqual(detail.success, true);
    const detailPayload = JSON.parse(detail.data.payload);
    assert.strictEqual(detailPayload.scope, 'task');
    assert.strictEqual(detailPayload.events.length, 2);
    assert.strictEqual(detailPayload.events[1].results[0].message, 'ref not found');

    // 未知任務不會拋錯，而是回一個可讀的錯誤頁。
    const missing = sandbox.buildInspectLearningContextResult({ scope: 'task', task_id: 404 });
    assert.strictEqual(missing.success, true);
    assert.strictEqual(JSON.parse(missing.data.payload).error, 'task-not-found');
}

{
    const sandbox = createSandbox();
    Learn.beginTask(sandbox.store, { id: 1 });
    const task = { learnSession: null };

    const valid = {
        name: 'Fill Checkout',
        description: '填寫結帳表單並送出。',
        instructions: '## 步驟\n1. 讀取頁面\n2. 填寫欄位',
        evidence: [{ task_id: 1, round: 1, reason: 'ref not found' }]
    };

    const created = sandbox.buildProposeSkillResult(valid, { task });
    assert.strictEqual(created.success, true, JSON.stringify(created.data));
    assert.strictEqual(created.data.command, '/fill-checkout');
    assert.strictEqual(created.data.draftId, 'learn-1');
    assert.ok(sandbox.learnDrafts.has('learn-1'), '草稿只放在記憶體，等使用者確認');
    assert.strictEqual(sandbox.learnDrafts.get('learn-1').name, 'fill-checkout');
    assert.ok(task.learnSession && task.learnSession.draft, '草稿要掛在任務上，才能在回合結束後貼卡片');
    assert.match(created.message, /要等使用者按下「建立技能」才會寫入技能管理/);

    const second = sandbox.buildProposeSkillResult({ ...valid, name: 'fill-checkout-two' }, { task });
    assert.strictEqual(second.data.draftId, 'learn-2', '每次提案都有獨立的草稿 id');

    // 保留指令
    const reserved = sandbox.buildProposeSkillResult({ ...valid, command: '/learn' }, { task });
    assert.strictEqual(reserved.success, false);
    assert.ok(reserved.data.errors.includes('command-reserved: /learn'), JSON.stringify(reserved.data.errors));

    // 與執行期技能撞名
    sandbox.skillsRuntime.skills = [{ name: 'fill-checkout', command: '/fill-checkout', description: 'x', instructions: 'y' }];
    const conflict = sandbox.buildProposeSkillResult(valid, { task });
    assert.strictEqual(conflict.success, false);
    assert.ok(conflict.data.errors.some((error) => error.startsWith('conflict:')), JSON.stringify(conflict.data.errors));
    sandbox.skillsRuntime.skills = [];

    // 沒有軌跡依據時不得提案
    const noEvidence = sandbox.buildProposeSkillResult({ ...valid, evidence: [] }, { task });
    assert.strictEqual(noEvidence.success, false);
    assert.ok(noEvidence.data.errors.includes('evidence-required'));

    assert.strictEqual(sandbox.buildProposeSkillResult(valid, {}).success, true, '沒有 task 時仍可回傳草稿');
}

{
    // 沒有載入軌跡模組時要優雅退化，而不是拋錯。
    const sandbox = createSandbox();
    sandbox.AskPageLearnContext = null;
    assert.strictEqual(sandbox.buildInspectLearningContextResult({}).success, false);
    assert.strictEqual(sandbox.buildProposeSkillResult({}).success, false);
}

{
    // 預算公式：預覽上限調低時，分頁預算也要跟著下修。
    const sandbox = createSandbox();
    const wide = sandbox.getLearnPageBudgetChars();
    sandbox.toolResultMaxChars = 1600;
    const narrow = sandbox.getLearnPageBudgetChars();
    assert.ok(narrow < wide, `${narrow} 應小於 ${wide}`);
    assert.ok(narrow >= 400, '再小也要留 400 字元');
}

console.log('learn-tools: ok');

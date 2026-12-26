'use strict';

// src/lib/learn-context.js：/learn 的軌跡收集、摘要、分頁輸出與提案驗證。
// 這裡用替身 AskPageDebug.redactText 只驗證「有接上脫敏」與「脫敏後才截斷」，
// 真正的機密樣式由 tests/debug-logger.test.js 覆蓋。

const assert = require('assert');
const path = require('path');

const libDir = path.join(__dirname, '..', 'src', 'lib');
const originalSkills = globalThis.AskPageSkills;
const originalDebug = globalThis.AskPageDebug;

globalThis.AskPageSkills = require(path.join(libDir, 'skill-schema.js'));
globalThis.AskPageDebug = {
    redactText(value) {
        return String(value === null || value === undefined ? '' : value).replace(/sk-[A-Za-z0-9]{6,}/g, '[REDACTED]');
    }
};

const Learn = require(path.join(libDir, 'learn-context.js'));

const parse = (text) => JSON.parse(text);

// ---------- 常數 ----------
{
    assert.deepStrictEqual([...Learn.LEARN_TOOL_NAMES], ['inspect_learning_context', 'propose_skill']);
    assert.strictEqual(Learn.LIMITS.maxTasks, 20);
    assert.ok(Learn.LIMITS.maxTotalChars > Learn.LIMITS.maxEventsPerTask, '總量上限必須大於單任務上限');
}

// ---------- store 與任務生命週期 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/a/b?token=sk-SECRET123456#hash', now: 1000 });
    assert.strictEqual(store.pageUrl, 'https://example.com/a/b', '頁面 URL 去 query 與 hash');
    assert.strictEqual(store.startedAt, 1000);
    assert.deepStrictEqual(store.tasks, []);

    const task = Learn.beginTask(store, { id: 1, provider: 'gemini', model: 'gemini-x', question: '幫我填表', now: 1100 });
    assert.strictEqual(task.outcome, 'running');
    assert.strictEqual(task.question, '幫我填表');
    assert.deepStrictEqual(Learn.summarizeStore(store), { taskCount: 1, eventCount: 0, charCount: 0 });

    Learn.endTask(store, 1, { outcome: 'error', now: 2000 });
    assert.strictEqual(task.outcome, 'error');
    assert.strictEqual(task.endedAt, 2000);
    Learn.endTask(store, 1, { outcome: 'completed', now: 3000 });
    assert.strictEqual(task.outcome, 'error', '已結束的任務不再被覆寫');
    assert.strictEqual(task.endedAt, 3000);

    assert.strictEqual(Learn.endTask(store, 99), null);

    Learn.resetTraceStore(store);
    assert.deepStrictEqual(store.tasks, []);
    assert.strictEqual(store.totalChars, 0);
}

// ---------- 任務數上限 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    for (let id = 1; id <= 25; id += 1) {
        Learn.beginTask(store, { id });
    }
    assert.strictEqual(store.tasks.length, Learn.LIMITS.maxTasks);
    assert.strictEqual(store.tasks[0].id, 6, '超出上限時丟掉最舊的任務');
}

// ---------- 工具呼叫：脫敏、截斷、巨型參數 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    Learn.beginTask(store, { id: 1 });
    Learn.recordToolCalls(store, 1, {
        round: 3,
        toolCalls: [
            {
                id: 'c1',
                name: 'type_text',
                args: { selector: '#card', text: 'token sk-ABCDEF123456', nested: { a: 1 }, list: [1, 2, 3] }
            }
        ]
    });
    const event = store.tasks[0].events[0];
    assert.strictEqual(event.type, 'tool-call');
    assert.strictEqual(event.round, 3);
    assert.strictEqual(event.seq, 1);
    const call = event.calls[0];
    assert.strictEqual(call.id, 'c1');
    assert.strictEqual(call.name, 'type_text');
    assert.strictEqual(call.args.text, 'token [REDACTED]', '參數必須先脫敏');
    assert.deepStrictEqual(call.args.nested, { a: 1 });
    assert.deepStrictEqual(call.args.list, [1, 2, 3]);
    assert.ok(call.argsChars > 0);

    // 單筆事件參數總量過大時只留鍵名，避免吃掉整頁預算。
    const many = {};
    for (let index = 0; index < 24; index += 1) {
        many[`k${index}`] = 'y'.repeat(80);
    }
    Learn.recordToolCalls(store, 1, { round: 4, toolCalls: [{ id: 'c2', name: 'bulk', args: many }] });
    const bulkCall = store.tasks[0].events[1].calls[0];
    assert.strictEqual(bulkCall.args._truncated, true);
    assert.strictEqual(bulkCall.args.keys.length, 24);

    assert.strictEqual(Learn.recordToolCalls(store, 1, { round: 5, toolCalls: [] }), false);
    assert.strictEqual(Learn.recordToolCalls(store, 404, { round: 1, toolCalls: [{ id: 'x', name: 'y' }] }), false);
}

// ---------- 工具結果：只記鍵名，不記 payload ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    Learn.beginTask(store, { id: 1 });
    Learn.recordToolResults(store, 1, {
        round: 1,
        toolResults: [{
            id: 'c1',
            name: 'type_text',
            durationMs: 12.6,
            result: {
                success: false,
                message: 'Element not found',
                data: { html: 'SECRET PAGE CONTENT', governance: { blocked: true } },
                warnings: ['slow']
            }
        }]
    });
    const result = store.tasks[0].events[0].results[0];
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.message, 'Element not found');
    assert.strictEqual(result.durationMs, 13);
    assert.deepStrictEqual(result.warnings, ['slow']);
    assert.deepStrictEqual(result.dataKeys, ['html', 'governance']);
    assert.ok(result.dataChars > 0);
    assert.ok(!JSON.stringify(result).includes('SECRET PAGE CONTENT'), '頁面內容不得進軌跡');
    assert.strictEqual(Learn.recordToolResults(store, 1, { round: 1, toolResults: [] }), false);
}

// ---------- 失敗摘要 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    Learn.beginTask(store, { id: 1, provider: 'openai', model: 'gpt-x', question: '填表' });
    Learn.recordToolCalls(store, 1, {
        round: 1,
        toolCalls: [
            { id: 'c1', name: 'click', args: { ref: 'e1' } },
            { id: 'c2', name: 'type_text', args: { ref: 'e2' } }
        ]
    });
    Learn.recordToolResults(store, 1, {
        round: 1,
        toolResults: [
            { id: 'c1', name: 'click', durationMs: 5, result: { success: true } },
            { id: 'c2', name: 'type_text', durationMs: 9, result: { success: false, message: 'ref not found', data: { governance: {} } } }
        ]
    });
    Learn.recordToolCalls(store, 1, {
        round: 2,
        toolCalls: [
            { id: 'c3', name: 'click', args: { ref: 'e1' } },
            { id: 'c4', name: 'scroll', args: { direction: 'down' } },
            { id: 'c6', name: 'web_search', args: { query: 'A' } }
        ]
    });
    Learn.recordToolResults(store, 1, {
        round: 2,
        toolResults: [
            { id: 'c4', name: 'scroll', skippedBySteer: true, result: { success: true } },
            { id: 'c6', name: 'web_search', skippedDuplicate: true, result: { success: false } }
        ]
    });
    Learn.recordToolCalls(store, 1, {
        round: 3,
        toolCalls: [{ id: 'c5', name: 'read_page', args: { _parseError: 'bad json' } }]
    });

    const digest = Learn.analyzeTask(store.tasks[0]);
    assert.strictEqual(digest.taskId, 1);
    assert.strictEqual(digest.totalCalls, 6);
    assert.strictEqual(digest.failedCalls, 1);
    assert.strictEqual(digest.blockedCalls, 1);
    assert.strictEqual(digest.skippedCalls, 2);
    assert.match(Learn.buildLearnPrompt(store), /blocked: 1, skipped: 2, orphaned: 2/);
    assert.strictEqual(digest.orphanCalls, 2, 'c3 與 c5 沒有對應結果');
    assert.strictEqual(digest.parseErrors, 1);
    assert.deepStrictEqual(digest.failures.map((item) => [item.name, item.count]), [['type_text', 1]]);
    assert.strictEqual(digest.failures[0].firstMessage, 'ref not found');
    assert.deepStrictEqual(digest.repeated.map((item) => [item.name, item.count]), [['click', 2]]);
    assert.deepStrictEqual(digest.topErrors, ['ref not found']);

    const failureDigest = Learn.buildFailureDigest(store);
    assert.strictEqual(failureDigest.taskCount, 1);
    assert.strictEqual(failureDigest.eventCount, 5);
    assert.strictEqual(failureDigest.tasks.length, 1);
}

// ---------- 事件上限保留失敗事件 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    Learn.beginTask(store, { id: 1 });
    const filler = (index) => ({ id: `ok${index}`, name: 'read_page', result: { success: true } });
    for (let index = 0; index < Learn.LIMITS.maxEventsPerTask + 2; index += 1) {
        Learn.recordToolResults(store, 1, { round: 1, toolResults: [filler(index)] });
    }
    Learn.recordToolResults(store, 1, { round: 2, toolResults: [{ id: 'bad', name: 'click', result: { success: false, message: 'boom' } }] });

    const task = store.tasks[0];
    assert.strictEqual(task.events.length, Learn.LIMITS.maxEventsPerTask);
    assert.strictEqual(task.omittedSuccessCount, 3, '額滿後成功事件只計數');
    const last = task.events[task.events.length - 1];
    assert.strictEqual(last.results[0].ok, false, '失敗事件必須留下');
    assert.strictEqual(Learn.recordToolResults(store, 1, {
        round: 2,
        toolResults: [{ id: 'duplicate', name: 'web_search', skippedDuplicate: true, result: { success: false } }]
    }), false, '重複搜尋被略過，不能佔用失敗事件的保留額度');
    assert.ok(Learn.analyzeTask(task).omittedSuccessCount > 0);
}

// ---------- 總量上限 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    Learn.LIMITS.maxTotalChars; // 只讀，不動常數
    for (let id = 1; id <= 20; id += 1) {
        Learn.beginTask(store, { id });
        Learn.recordToolCalls(store, id, {
            round: 1,
            toolCalls: Array.from({ length: 10 }, (_, index) => ({
                id: `c${id}-${index}`,
                name: 'type_text',
                args: { text: 'z'.repeat(400) }
            }))
        });
    }
    assert.ok(store.totalChars <= Learn.LIMITS.maxTotalChars, '總量必須收斂在上限內');
    assert.ok(store.tasks.length >= 1, '至少保留一個任務');
}

// ---------- 分頁輸出 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    for (let id = 1; id <= 12; id += 1) {
        Learn.beginTask(store, { id, question: `任務 ${id}` });
        Learn.recordToolResults(store, id, {
            round: 1,
            toolResults: [{ id: `c${id}`, name: 'read_page', result: { success: false, message: `boom ${id}` } }]
        });
    }

    const first = Learn.renderOverview(store);
    const firstPayload = parse(first.text);
    assert.strictEqual(firstPayload.scope, 'overview');
    assert.strictEqual(firstPayload.taskCount, 12);
    assert.strictEqual(firstPayload.tasks.length, 8);
    assert.strictEqual(first.truncated, true);
    assert.strictEqual(first.nextCursor, '8');

    const second = Learn.renderOverview(store, { cursor: first.nextCursor });
    const secondPayload = parse(second.text);
    assert.strictEqual(secondPayload.tasks.length, 4);
    assert.strictEqual(second.truncated, false);
    assert.strictEqual(second.nextCursor, '');

    const bounded = Learn.renderOverview(store, { maxChars: 600 });
    assert.ok(bounded.text.length <= 600, `輸出必須在預算內：${bounded.text.length}`);
    assert.ok(Array.isArray(parse(bounded.text).tasks));

    const tiny = Learn.renderOverview(store, { maxChars: 10 });
    assert.ok(tiny.text.length <= Learn.LIMITS.minPageChars, '預算過小時夾到最小值');

    const detail = Learn.renderTaskDetail(store, 3, { limit: 1 });
    const detailPayload = parse(detail.text);
    assert.strictEqual(detailPayload.scope, 'task');
    assert.strictEqual(detailPayload.taskId, 3);
    assert.strictEqual(detailPayload.summary.failedCalls, 1);

    const missing = parse(Learn.renderTaskDetail(store, 999).text);
    assert.strictEqual(missing.error, 'task-not-found');

    const empty = parse(Learn.renderOverview(Learn.createTraceStore({ pageUrl: 'https://example.com/' })).text);
    assert.strictEqual(empty.taskCount, 0);
    assert.deepStrictEqual(empty.tasks, []);
}

// ---------- 提示詞 ----------
{
    const emptyPrompt = Learn.buildLearnPrompt(Learn.createTraceStore({ pageUrl: 'https://example.com/' }));
    assert.match(emptyPrompt, /inspect_learning_context/);
    assert.match(emptyPrompt, /propose_skill/);
    assert.match(emptyPrompt, /No tasks recorded in this page session yet\./);
    assert.match(emptyPrompt, /- \(none\)/);
    assert.ok(!emptyPrompt.includes('example.com'), '沒有頁面就不再描述頁面');

    const store = Learn.createTraceStore({ pageUrl: 'https://shop.example.com/cart?token=sk-SECRET123456' });
    Learn.beginTask(store, { id: 1, provider: 'gemini', model: 'gemini-x', question: '填寫結帳表單' });
    Learn.recordToolCalls(store, 1, { round: 1, toolCalls: [{ id: 'c1', name: 'click', args: { ref: 'e1' } }] });
    Learn.recordToolResults(store, 1, { round: 1, toolResults: [{ id: 'c1', name: 'click', result: { success: false, message: 'ref not found' } }] });

    const prompt = Learn.buildLearnPrompt(store, {
        focus: '專注在表單欄位定位 token sk-SECRET123456',
        pageUrl: 'https://shop.example.com/cart?token=sk-SECRET123456',
        existingSkills: [{ name: 'fill-form', command: '/fill-form', description: '填表', instructions: 'x' }]
    });
    assert.match(prompt, /task 1 \| running \| gemini \| gemini-x/);
    assert.match(prompt, /calls: 1, failed: 1/);
    assert.match(prompt, /failing tools: click x1/);
    assert.match(prompt, /"ref not found"/);
    assert.match(prompt, /Page: https:\/\/shop\.example\.com\/cart$/m, '頁面 URL 去 query');
    assert.match(prompt, /- fill-form \(\/fill-form\): 填表/);
    assert.match(prompt, /User focus: .*\[REDACTED\]/);
    assert.ok(!prompt.includes('sk-SECRET123456'), '提示詞不得夾帶機密');
}

// ---------- 工具定義 ----------
{
    const definitions = Learn.buildLearnToolDefinitions();
    assert.deepStrictEqual(definitions.map((tool) => tool.name), [...Learn.LEARN_TOOL_NAMES]);
    definitions.forEach((tool) => {
        assert.strictEqual(tool.parameters.type, 'object');
        assert.ok(tool.description.length > 10);
        assert.ok(Array.isArray(tool.parameters.required) && tool.parameters.required.length > 0);
    });
    const propose = definitions[1];
    assert.deepStrictEqual(propose.parameters.properties.mode.enum, ['agent', 'inquiry', 'unspecified']);
    assert.deepStrictEqual(propose.parameters.properties.invocation.enum, ['auto', 'explicit']);
}

// ---------- 提案驗證 ----------
{
    const store = Learn.createTraceStore({ pageUrl: 'https://example.com/' });
    Learn.beginTask(store, { id: 1 });

    const base = {
        name: 'Fill Form',
        description: '填寫頁面表單並送出。',
        instructions: '## 步驟\n1. 讀取頁面\n2. 填寫欄位',
        evidence: [{ task_id: 1, round: 1, reason: 'ref not found' }]
    };

    const ok = Learn.validateSkillProposal(base, { store });
    assert.strictEqual(ok.ok, true, JSON.stringify(ok.errors));
    assert.strictEqual(ok.draft.name, 'fill-form', 'name 會被 slug 化');
    assert.strictEqual(ok.draft.command, '/fill-form', 'command 由 name 推導');
    assert.strictEqual(ok.draft.mode, 'agent');
    assert.strictEqual(ok.draft.invocation, 'auto');
    assert.strictEqual(ok.draft.urlPrefix, '');
    assert.deepStrictEqual(ok.draft.evidence, [{ taskId: 1, round: 1, reason: 'ref not found' }]);

    // /learn 是保留指令，草案不得佔用。
    const reserved = Learn.validateSkillProposal({ ...base, command: '/learn' }, { store });
    assert.strictEqual(reserved.ok, false);
    assert.ok(reserved.errors.includes('command-reserved: /learn'), JSON.stringify(reserved.errors));

    const reservedViaOption = Learn.validateSkillProposal(base, { store, reservedCommands: ['/fill-form'] });
    assert.strictEqual(reservedViaOption.ok, false);
    assert.ok(reservedViaOption.errors.includes('command-reserved: /fill-form'));

    const conflict = Learn.validateSkillProposal(base, {
        store,
        existingSkills: [{ name: 'fill-form', command: '/fill-form', description: 'x', instructions: 'y' }]
    });
    assert.strictEqual(conflict.ok, false);
    assert.ok(conflict.errors.some((error) => error.startsWith('conflict: name')), JSON.stringify(conflict.errors));
    assert.ok(conflict.errors.some((error) => error.startsWith('conflict: command')), JSON.stringify(conflict.errors));

    const noEvidence = Learn.validateSkillProposal({ ...base, evidence: [] }, { store });
    assert.strictEqual(noEvidence.ok, false);
    assert.ok(noEvidence.errors.includes('evidence-required'));

    const unknownEvidence = Learn.validateSkillProposal({ ...base, evidence: [{ task_id: 99 }] }, { store });
    assert.strictEqual(unknownEvidence.ok, false);
    assert.ok(unknownEvidence.errors.includes('evidence-task-not-found: 99'));

    const noInstructions = Learn.validateSkillProposal({ ...base, instructions: '   ' }, { store });
    assert.strictEqual(noInstructions.ok, false);
    assert.ok(noInstructions.errors.includes('instructions-required'));

    const tooLong = Learn.validateSkillProposal({ ...base, instructions: 'x'.repeat(Learn.LIMITS.maxInstructionChars + 1) }, { store });
    assert.strictEqual(tooLong.ok, false);
    assert.ok(tooLong.errors.some((error) => error.startsWith('instructions-too-long')), JSON.stringify(tooLong.errors));

    const badMode = Learn.validateSkillProposal({ ...base, mode: 'nonsense', invocation: 'nonsense' }, { store });
    assert.strictEqual(badMode.ok, true);
    assert.strictEqual(badMode.draft.mode, 'agent', '未知模式退回預設值');

    const badPrefix = Learn.validateSkillProposal({ ...base, url_prefix: 'not a url' }, { store });
    assert.strictEqual(badPrefix.ok, false);
    assert.ok(badPrefix.errors.some((error) => error.startsWith('url-prefix-')), JSON.stringify(badPrefix.errors));
}

// ---------- 雜湊 ----------
{
    assert.strictEqual(Learn.hashArgs({ a: 1, b: [2, 3] }), Learn.hashArgs({ b: [2, 3], a: 1 }));
    assert.notStrictEqual(Learn.hashArgs({ a: 1 }), Learn.hashArgs({ a: 2 }));
    assert.strictEqual(Learn.stableStringify({ b: 1, a: 2 }), '{"a":2,"b":1}');
    assert.strictEqual(Learn.stableStringify(null), 'null');
}

globalThis.AskPageSkills = originalSkills;
globalThis.AskPageDebug = originalDebug;

console.log('learn-context: ok');

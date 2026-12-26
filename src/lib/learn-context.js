'use strict';

// /learn 的工具軌跡儲存與分析。全部是純函式：不碰 DOM、不碰 chrome.*，
// 因此可以用 Node require 直接測試。內容腳本只負責決定呼叫時機，
// 這個模組負責「有界保存」「脫敏」「摘要」「分頁」與「提示詞／工具 schema」。
//
// 刻意不重用 lib/debug-logger.js 的 recordTrace：那份紀錄受除錯開關控制、
// 目的是匯出下載，而且沒有任務邊界，算不出 orphan 與「同工具同參數重複」。
// 這裡只借用它的 redactText 脫敏規則，不動它的行為。

(function initAskPageLearnContext(root) {

    const LIMITS = Object.freeze({
        // 有界：只保留最近 20 個任務、每任務 60 個事件、總量 120k 字元。
        maxTasks: 20,
        maxEventsPerTask: 60,
        maxArgChars: 400,
        maxArgsJsonChars: 1200,
        maxMessageChars: 300,
        maxWarnings: 4,
        maxWarningChars: 160,
        maxTotalChars: 120000,
        maxQuestionChars: 200,
        maxCallsPerEvent: 20,
        maxResultsPerEvent: 20,
        maxInstructionChars: 12000,
        defaultPageChars: 3200,
        hardPageChars: 4000,
        minPageChars: 400,
        // 保留給 truncated / nextCursor / 外層欄位的 JSON 預算。
        pageReserveChars: 160
    });

    const LEARN_TOOL_NAMES = Object.freeze(['inspect_learning_context', 'propose_skill']);

    const VALID_MODES = Object.freeze(['agent', 'inquiry', 'unspecified']);
    const VALID_INVOCATIONS = Object.freeze(['auto', 'explicit']);

    // ---------- 基本工具 ----------

    function toText(value) {
        return value === null || value === undefined ? '' : String(value);
    }

    function safeJsonLength(value) {
        try {
            const text = JSON.stringify(value);
            return typeof text === 'string' ? text.length : 0;
        } catch {
            return 0;
        }
    }

    // 脫敏規則與除錯紀錄共用；模組不存在時退化成只做型別轉換，不阻斷流程。
    function redact(value) {
        const text = toText(value);
        if (!text) {
            return '';
        }
        // redactText 內部有 2000 字元上限，超長字串先切一段再交給它處理。
        const head = text.length > 4000 ? text.slice(0, 4000) : text;
        const fn = root && root.AskPageDebug && root.AskPageDebug.redactText;
        try {
            return typeof fn === 'function' ? toText(fn(head)) : head;
        } catch {
            return head;
        }
    }

    function truncate(value, maxLength) {
        const text = toText(value);
        if (!Number.isFinite(maxLength) || maxLength <= 0) {
            return '';
        }
        return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
    }

    function normalizeInteger(value, fallback = 0) {
        const number = Number(value);
        return Number.isFinite(number) ? Math.trunc(number) : fallback;
    }

    function clampInteger(value, min, max, fallback) {
        const number = Number(value);
        if (!Number.isFinite(number)) {
            return fallback;
        }
        return Math.min(max, Math.max(min, Math.trunc(number)));
    }

    function normalizePageUrl(url) {
        const text = toText(url);
        if (!text) {
            return '';
        }
        try {
            const parsed = new URL(text);
            return `${parsed.origin}${parsed.pathname}`;
        } catch {
            return truncate(redact(text), 200);
        }
    }

    // 穩定序列化：鍵排序，讓同一個 args 物件永遠得到同一個字串。
    function stableStringify(value, depth = 0) {
        if (depth > 6) {
            return '"[deep]"';
        }
        if (value === null || value === undefined) {
            return 'null';
        }
        if (typeof value === 'number' || typeof value === 'boolean') {
            return JSON.stringify(value);
        }
        if (typeof value === 'string') {
            return JSON.stringify(value);
        }
        if (Array.isArray(value)) {
            return `[${value.map((item) => stableStringify(item, depth + 1)).join(',')}]`;
        }
        if (typeof value === 'object') {
            const keys = Object.keys(value).sort();
            const body = keys
                .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key], depth + 1)}`)
                .join(',');
            return `{${body}}`;
        }
        return 'null';
    }

    // djb2：只用來做「同工具同參數出現幾次」的統計鍵，不保存原文。
    function hashArgs(args) {
        const text = args && typeof args === 'object' ? stableStringify(args) : toText(args);
        let hash = 5381;
        for (let index = 0; index < text.length; index += 1) {
            hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
        }
        return hash.toString(16).padStart(8, '0');
    }

    // ---------- 儲存區 ----------

    function createTraceStore({ pageUrl = '', now = Date.now() } = {}) {
        return {
            pageUrl: normalizePageUrl(pageUrl),
            startedAt: normalizeInteger(now, Date.now()),
            tasks: [],
            totalChars: 0
        };
    }

    function resetTraceStore(store) {
        if (!store) {
            return store;
        }
        store.tasks.length = 0;
        store.totalChars = 0;
        return store;
    }

    function findTask(store, taskId) {
        if (!store || !Array.isArray(store.tasks)) {
            return null;
        }
        const target = normalizeInteger(taskId, -1);
        return store.tasks.find((task) => task.id === target) || null;
    }

    function enforceTotalChars(store) {
        // 至少留一個任務，避免正在寫入的任務被自己擠掉。
        while (store.totalChars > LIMITS.maxTotalChars && store.tasks.length > 1) {
            const dropped = store.tasks.shift();
            store.totalChars -= dropped.chars || 0;
        }
    }

    function isFailureEvent(event) {
        if (!event || event.type !== 'tool-result' || !Array.isArray(event.results)) {
            return false;
        }
        return event.results.some((result) => !result.skippedDuplicate && result.ok !== true);
    }

    function appendEvent(store, task, event) {
        const failure = isFailureEvent(event);
        if (task.events.length >= LIMITS.maxEventsPerTask) {
            if (!failure) {
                // 成功事件在額滿後只計數，把額度留給失敗事件。
                task.omittedSuccessCount += 1;
                return false;
            }
            const successIndex = task.events.findIndex((item) => !isFailureEvent(item));
            if (successIndex >= 0) {
                const removed = task.events.splice(successIndex, 1)[0];
                task.omittedSuccessCount += 1;
                task.chars -= removed.chars || 0;
                store.totalChars -= removed.chars || 0;
            } else {
                const removed = task.events.shift();
                task.omittedFailureCount += 1;
                task.chars -= removed.chars || 0;
                store.totalChars -= removed.chars || 0;
            }
        }
        task.events.push(event);
        task.chars += event.chars || 0;
        store.totalChars += event.chars || 0;
        enforceTotalChars(store);
        return true;
    }

    function beginTask(store, {
        id,
        provider = '',
        model = '',
        question = '',
        agentModeEnabled = false,
        now = Date.now()
    } = {}) {
        if (!store) {
            return null;
        }
        const task = {
            id: normalizeInteger(id, store.tasks.length + 1),
            provider: truncate(redact(provider), 60),
            model: truncate(redact(model), 80),
            startedAt: normalizeInteger(now, Date.now()),
            endedAt: null,
            outcome: 'running',
            question: truncate(redact(question), LIMITS.maxQuestionChars),
            agentModeEnabled: agentModeEnabled === true,
            events: [],
            chars: 0,
            nextSeq: 1,
            omittedSuccessCount: 0,
            omittedFailureCount: 0
        };
        store.tasks.push(task);
        while (store.tasks.length > LIMITS.maxTasks) {
            const dropped = store.tasks.shift();
            store.totalChars -= dropped.chars || 0;
        }
        enforceTotalChars(store);
        return task;
    }

    function endTask(store, taskId, { outcome = 'completed', now = Date.now() } = {}) {
        const task = findTask(store, taskId);
        if (!task) {
            return null;
        }
        if (task.outcome === 'running') {
            task.outcome = outcome === 'stopped' || outcome === 'error' ? outcome : 'completed';
        }
        task.endedAt = normalizeInteger(now, Date.now());
        return task;
    }

    // ---------- 記錄 ----------

    function redactArgs(args, depth = 0) {
        if (depth > 3) {
            return '[nested]';
        }
        if (args === null || args === undefined) {
            return null;
        }
        if (typeof args === 'string') {
            return truncate(redact(args), LIMITS.maxArgChars);
        }
        if (typeof args === 'number' || typeof args === 'boolean') {
            return args;
        }
        if (Array.isArray(args)) {
            return args.slice(0, 12).map((item) => redactArgs(item, depth + 1));
        }
        if (typeof args === 'object') {
            const out = {};
            Object.keys(args).slice(0, 24).forEach((key) => {
                out[truncate(redact(key), 64)] = redactArgs(args[key], depth + 1);
            });
            return out;
        }
        return null;
    }

    function normalizeCall(call) {
        const source = call && typeof call === 'object' ? call : {};
        const rawArgs = source.args && typeof source.args === 'object' ? source.args : {};
        let args = redactArgs(rawArgs);
        if (safeJsonLength(args) > LIMITS.maxArgsJsonChars) {
            // 參數過大時只留鍵名，避免單一事件吃掉整個頁面預算。
            args = { _truncated: true, keys: Object.keys(rawArgs).slice(0, 24) };
        }
        return {
            id: truncate(toText(source.id), 80),
            name: truncate(redact(source.name), 64),
            args,
            argsChars: safeJsonLength(rawArgs)
        };
    }

    function normalizeResult(toolResult) {
        const container = toolResult && typeof toolResult === 'object' ? toolResult : {};
        const result = container.result && typeof container.result === 'object' ? container.result : container;
        const data = result ? result.data : null;
        const hasData = data && typeof data === 'object' && !Array.isArray(data);
        const warnings = Array.isArray(result && result.warnings)
            ? result.warnings.slice(0, LIMITS.maxWarnings).map((warning) => truncate(
                redact(typeof warning === 'string' ? warning : (warning && warning.message) || warning),
                LIMITS.maxWarningChars
            ))
            : [];
        const durationMs = Number(container.durationMs);
        return {
            id: truncate(toText(container.id), 80),
            name: truncate(redact(container.name || (result && result.name)), 64),
            ok: Boolean(result && result.success === true),
            message: truncate(redact(result && result.message), LIMITS.maxMessageChars),
            warnings,
            durationMs: Number.isFinite(durationMs) ? Math.round(durationMs) : null,
            skippedBySteer: container.skippedBySteer === true,
            skippedDuplicate: container.skippedDuplicate === true,
            // 只記 data 的鍵名與長度；頁面內容、截圖、選取文字都不進軌跡。
            dataKeys: hasData ? Object.keys(data).slice(0, 20) : [],
            dataChars: data === null || data === undefined ? 0 : safeJsonLength(data)
        };
    }

    function finalizeEvent(event) {
        event.chars = safeJsonLength(event);
        return event;
    }

    function recordToolCalls(store, taskId, { round = 0, toolCalls = [] } = {}) {
        const task = findTask(store, taskId);
        if (!task || !Array.isArray(toolCalls) || !toolCalls.length) {
            return false;
        }
        const event = finalizeEvent({
            seq: task.nextSeq,
            at: Date.now(),
            type: 'tool-call',
            round: Math.max(0, normalizeInteger(round, 0)),
            calls: toolCalls.slice(0, LIMITS.maxCallsPerEvent).map(normalizeCall)
        });
        task.nextSeq += 1;
        return appendEvent(store, task, event);
    }

    function recordToolResults(store, taskId, { round = 0, toolResults = [] } = {}) {
        const task = findTask(store, taskId);
        if (!task || !Array.isArray(toolResults) || !toolResults.length) {
            return false;
        }
        const event = finalizeEvent({
            seq: task.nextSeq,
            at: Date.now(),
            type: 'tool-result',
            round: Math.max(0, normalizeInteger(round, 0)),
            results: toolResults.slice(0, LIMITS.maxResultsPerEvent).map(normalizeResult)
        });
        task.nextSeq += 1;
        return appendEvent(store, task, event);
    }

    function summarizeStore(store) {
        if (!store || !Array.isArray(store.tasks)) {
            return { taskCount: 0, eventCount: 0, charCount: 0 };
        }
        const eventCount = store.tasks.reduce((total, task) => total + task.events.length, 0);
        return {
            taskCount: store.tasks.length,
            eventCount,
            charCount: store.totalChars
        };
    }

    // ---------- 失敗摘要 ----------

    function analyzeTask(task) {
        const pending = new Map();
        const failureCounts = new Map();
        const failureFirst = new Map();
        const repeatCounts = new Map();
        const errorMessages = [];
        let totalCalls = 0;
        let failedCalls = 0;
        let blockedCalls = 0;
        let skippedCalls = 0;
        let parseErrors = 0;

        (task.events || []).forEach((event) => {
            if (event.type === 'tool-call') {
                (event.calls || []).forEach((call) => {
                    totalCalls += 1;
                    if (call.args && call.args._parseError) {
                        parseErrors += 1;
                    }
                    const key = `${call.name}:${hashArgs(call.args)}`;
                    repeatCounts.set(key, (repeatCounts.get(key) || 0) + 1);
                    pending.set(call.id, call.name);
                });
                return;
            }
            if (event.type === 'tool-result') {
                (event.results || []).forEach((result) => {
                    pending.delete(result.id);
                    if (result.skippedBySteer || result.skippedDuplicate) {
                        skippedCalls += 1;
                        return;
                    }
                    if (result.ok) {
                        return;
                    }
                    failedCalls += 1;
                    const name = result.name || 'unknown';
                    failureCounts.set(name, (failureCounts.get(name) || 0) + 1);
                    if (!failureFirst.has(name)) {
                        failureFirst.set(name, result.message || '');
                    }
                    if (result.message) {
                        errorMessages.push(result.message);
                    }
                    // 治理層阻擋的結果會帶 governance 區塊，與一般工具錯誤分開統計。
                    if (Array.isArray(result.dataKeys) && result.dataKeys.includes('governance')) {
                        blockedCalls += 1;
                    }
                });
            }
        });

        const failures = [...failureCounts.entries()]
            .map(([name, count]) => ({ name, count, firstMessage: failureFirst.get(name) || '' }))
            .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name))
            .slice(0, 6);

        const repeated = [...repeatCounts.entries()]
            .map(([key, count]) => {
                const splitAt = key.lastIndexOf(':');
                return {
                    name: key.slice(0, splitAt),
                    argsHash: key.slice(splitAt + 1),
                    count
                };
            })
            .filter((item) => item.count >= 2)
            .sort((left, right) => right.count - left.count)
            .slice(0, 5);

        const topErrors = [...new Set(errorMessages.filter(Boolean))].slice(0, 3);

        return {
            taskId: task.id,
            outcome: task.outcome,
            provider: task.provider,
            model: task.model,
            question: task.question,
            totalCalls,
            failedCalls,
            blockedCalls,
            skippedCalls,
            orphanCalls: pending.size,
            parseErrors,
            failures,
            repeated,
            topErrors,
            omittedSuccessCount: task.omittedSuccessCount || 0,
            omittedFailureCount: task.omittedFailureCount || 0
        };
    }

    function buildFailureDigest(store) {
        if (!store || !Array.isArray(store.tasks)) {
            return { taskCount: 0, eventCount: 0, tasks: [] };
        }
        const summary = summarizeStore(store);
        return {
            taskCount: summary.taskCount,
            eventCount: summary.eventCount,
            tasks: store.tasks.map(analyzeTask)
        };
    }

    // ---------- 分頁輸出 ----------

    function clampBudget(maxChars) {
        const value = Number(maxChars);
        if (!Number.isFinite(value) || value <= 0) {
            return LIMITS.defaultPageChars;
        }
        return clampInteger(value, LIMITS.minPageChars, LIMITS.hardPageChars, LIMITS.defaultPageChars);
    }

    function safePayload(payload, budget) {
        let text = JSON.stringify(payload);
        if (text.length <= budget) {
            return text;
        }
        // 最後防線：只留骨架，保證永遠是合法 JSON。
        const skeleton = {
            scope: payload.scope,
            taskCount: payload.taskCount,
            tasks: [],
            events: [],
            truncated: true,
            nextCursor: payload.nextCursor || '',
            note: 'payload exceeded the tool result budget'
        };
        text = JSON.stringify(skeleton);
        return text.length <= budget ? text : JSON.stringify({ scope: payload.scope, truncated: true });
    }

    function renderOverview(store, { cursor = '', limit = 8, maxChars = LIMITS.defaultPageChars } = {}) {
        const budget = clampBudget(maxChars);
        const innerBudget = Math.max(LIMITS.minPageChars, budget - LIMITS.pageReserveChars);
        const digests = store && Array.isArray(store.tasks) ? store.tasks.map(analyzeTask) : [];
        const pageSize = clampInteger(limit, 1, 20, 8);
        let index = Math.max(0, normalizeInteger(cursor, 0));
        const tasks = [];
        const payload = {
            scope: 'overview',
            taskCount: digests.length,
            tasks,
            truncated: false
        };
        while (index < digests.length && tasks.length < pageSize) {
            tasks.push(digests[index]);
            if (JSON.stringify(payload).length > innerBudget && tasks.length > 1) {
                tasks.pop();
                break;
            }
            index += 1;
        }
        payload.truncated = index < digests.length;
        if (payload.truncated) {
            payload.nextCursor = String(index);
        }
        return {
            text: safePayload(payload, budget),
            truncated: payload.truncated === true,
            nextCursor: payload.nextCursor || ''
        };
    }

    // 單一事件過大時逐步降級細節，避免一筆就吃掉整頁。
    function shrinkEvent(event, maxChars) {
        if (safeJsonLength(event) <= maxChars) {
            return event;
        }
        const stripped = { ...event };
        if (Array.isArray(stripped.calls)) {
            stripped.calls = stripped.calls.map((call) => ({
                id: call.id,
                name: call.name,
                argsChars: call.argsChars
            }));
        }
        if (Array.isArray(stripped.results)) {
            stripped.results = stripped.results.map((result) => ({
                id: result.id,
                name: result.name,
                ok: result.ok,
                message: truncate(result.message, 120),
                skippedBySteer: result.skippedBySteer,
                skippedDuplicate: result.skippedDuplicate
            }));
        }
        return stripped;
    }

    function renderTaskDetail(store, taskId, { cursor = '', limit = 12, maxChars = LIMITS.defaultPageChars } = {}) {
        const budget = clampBudget(maxChars);
        const innerBudget = Math.max(LIMITS.minPageChars, budget - LIMITS.pageReserveChars);
        const task = findTask(store, taskId);
        if (!task) {
            const payload = { scope: 'task', taskId: normalizeInteger(taskId, -1), error: 'task-not-found' };
            return {
                text: safePayload(payload, budget),
                truncated: false,
                nextCursor: ''
            };
        }
        const pageSize = clampInteger(limit, 1, 30, 12);
        const startSeq = Math.max(1, normalizeInteger(cursor, 1));
        const pending = (task.events || []).filter((event) => event.seq >= startSeq);
        const payload = {
            scope: 'task',
            taskId: task.id,
            taskCount: store.tasks.length,
            summary: analyzeTask(task),
            events: [],
            truncated: false
        };
        let index = 0;
        while (index < pending.length && payload.events.length < pageSize) {
            const event = shrinkEvent(pending[index], Math.floor(innerBudget / 2));
            payload.events.push(event);
            if (JSON.stringify(payload).length > innerBudget && payload.events.length > 1) {
                payload.events.pop();
                break;
            }
            index += 1;
        }
        const consumed = index;
        const hasMore = consumed < pending.length;
        if (hasMore) {
            payload.truncated = true;
            const lastPushed = payload.events[payload.events.length - 1];
            payload.nextCursor = String((lastPushed ? lastPushed.seq : startSeq) + 1);
        }
        return {
            text: safePayload(payload, budget),
            truncated: payload.truncated === true,
            nextCursor: payload.nextCursor || ''
        };
    }

    // ---------- 提示詞 ----------

    function buildDigestLines(digest) {
        if (!digest.tasks.length) {
            return 'No tasks recorded in this page session yet.';
        }
        const lines = [];
        digest.tasks.forEach((task) => {
            const parts = [
                `task ${task.taskId}`,
                task.outcome,
                task.provider || 'unknown-provider',
                task.model || 'unknown-model'
            ];
            lines.push(parts.join(' | '));
            if (task.question) {
                lines.push(`  question: ${task.question}`);
            }
            lines.push(
                `  calls: ${task.totalCalls}, failed: ${task.failedCalls}, blocked: ${task.blockedCalls}, `
                + `skipped: ${task.skippedCalls}, orphaned: ${task.orphanCalls}, parse-errors: ${task.parseErrors}`
            );
            if (task.failures.length) {
                lines.push(`  failing tools: ${task.failures.map((item) => `${item.name} x${item.count}`).join(', ')}`);
            }
            if (task.repeated.length) {
                lines.push(`  repeated calls: ${task.repeated.map((item) => `${item.name} x${item.count} (args ${item.argsHash})`).join(', ')}`);
            }
            if (task.topErrors.length) {
                lines.push(`  errors: ${task.topErrors.map((message) => `"${truncate(message, 120)}"`).join(' / ')}`);
            }
            if (task.omittedFailureCount) {
                lines.push(`  note: ${task.omittedFailureCount} failure events were dropped by the trace cap`);
            }
        });
        return truncate(lines.join('\n'), 2500);
    }

    function buildLearnPrompt(store, { focus = '', existingSkills = [], pageUrl = '' } = {}) {
        const digest = buildFailureDigest(store);
        const library = root && root.AskPageSkills;
        const skills = Array.isArray(existingSkills) ? existingSkills : [];
        const skillLines = skills.length
            ? skills.slice(0, 40).map((skill) => {
                const description = library && typeof library.getSkillDescription === 'function'
                    ? library.getSkillDescription(skill)
                    : toText(skill && skill.description);
                return `- ${toText(skill && skill.name)} (${toText(skill && skill.command)}): ${truncate(description, 120)}`;
            }).join('\n')
            : '- (none)';
        const page = normalizePageUrl(pageUrl) || '(unknown)';
        const focusText = toText(focus).trim();

        const sections = [
            'You are AskPage\'s skill author. You are reviewing the tool-call trace of the',
            'current page session and turning what went wrong into one reusable Agent Skill.',
            '',
            'Protocol:',
            '1. Read the trace overview below.',
            '2. Call inspect_learning_context with scope="task" and task_id=<n> for any task',
            '   that shows a failure worth learning from. If the response has truncated=true,',
            '   continue with the returned nextCursor. Stop when you have enough evidence.',
            '3. A finding only counts if it points at a specific tool call and its result.',
            '   Never infer behaviour that is not in the trace.',
            '4. When you have a finding, call propose_skill exactly once with a complete,',
            '   reusable procedure in `instructions`. Describe how to do the task',
            '   correctly - do not merely describe the past mistake.',
            '5. Never duplicate an existing skill (list below). If the trace has nothing',
            '   reusable, say so in one short paragraph and do not call propose_skill.',
            '6. You are not creating the skill. The user must confirm. Do not claim you',
            '   already created or saved anything.',
            '',
            `Scope: this trace only covers the current page session. Tasks recorded: ${digest.taskCount}.`,
            `Page: ${page}`,
            '',
            'Existing skills:',
            skillLines,
            '',
            'Trace overview:',
            buildDigestLines(digest)
        ];

        if (focusText) {
            sections.push('', `User focus: ${truncate(redact(focusText), 500)}`);
        }

        return sections.join('\n');
    }

    // ---------- 工具定義 ----------

    function buildLearnToolDefinitions() {
        return [
            {
                name: 'inspect_learning_context',
                description: '讀取本次頁面工作階段的工具呼叫軌跡。scope="overview" 回傳各任務的失敗摘要；scope="task" 回傳單一任務的逐筆工具呼叫與結果。內容有界，truncated=true 時用 nextCursor 續讀。只讀，不會修改頁面或技能。',
                parameters: {
                    type: 'object',
                    properties: {
                        scope: {
                            type: 'string',
                            enum: ['overview', 'task'],
                            description: 'overview（預設）為全部任務的摘要；task 需要 task_id。'
                        },
                        task_id: {
                            type: 'integer',
                            description: 'scope="task" 時必填。'
                        },
                        cursor: {
                            type: 'string',
                            description: '上一頁回傳的 nextCursor。'
                        },
                        limit: {
                            type: 'integer',
                            description: '本頁最多幾筆事件，預設 12，最大 30。'
                        }
                    },
                    required: ['scope']
                }
            },
            {
                name: 'propose_skill',
                description: '提出一份新的 Agent Skill 草稿給使用者確認。不會寫入技能管理；使用者按下「建立技能」後才會建立。驗證失敗時回傳具體錯誤，修正後可重新呼叫。',
                parameters: {
                    type: 'object',
                    properties: {
                        name: {
                            type: 'string',
                            description: 'kebab-case 名稱，例如 fill-checkout-form。'
                        },
                        command: {
                            type: 'string',
                            description: '斜線指令，省略時由 name 推導為 /name。'
                        },
                        description: {
                            type: 'string',
                            description: '一句話說明這個技能做什麼、何時該用。'
                        },
                        instructions: {
                            type: 'string',
                            description: 'SKILL.md 的 Markdown 本文，寫可重用的操作步驟。'
                        },
                        mode: {
                            type: 'string',
                            enum: VALID_MODES,
                            description: 'agent 表示需要操作頁面；inquiry 表示只需閱讀。預設 agent。'
                        },
                        invocation: {
                            type: 'string',
                            enum: VALID_INVOCATIONS,
                            description: 'auto 讓模型可自動載入；explicit 只由使用者以 /指令 觸發。預設 auto。'
                        },
                        url_prefix: {
                            type: 'string',
                            description: '只有站點特定時才填，例如 https://example.com/。留空表示所有網站。'
                        },
                        evidence: {
                            type: 'array',
                            description: '這個技能依據哪些軌跡。至少一筆。',
                            items: {
                                type: 'object',
                                properties: {
                                    task_id: { type: 'integer' },
                                    round: { type: 'integer' },
                                    reason: { type: 'string' }
                                }
                            }
                        }
                    },
                    required: ['name', 'description', 'instructions', 'evidence']
                }
            }
        ];
    }

    // ---------- 提案驗證 ----------

    function normalizeEvidence(evidence, store) {
        if (!Array.isArray(evidence) || !evidence.length) {
            return { errors: ['evidence-required'], value: [] };
        }
        const errors = [];
        const value = [];
        evidence.slice(0, 8).forEach((item) => {
            const taskId = normalizeInteger(item && item.task_id, -1);
            if (store && !findTask(store, taskId)) {
                errors.push(`evidence-task-not-found: ${taskId}`);
                return;
            }
            value.push({
                taskId,
                round: normalizeInteger(item && item.round, 0),
                reason: truncate(redact(item && item.reason), 200)
            });
        });
        return { errors: value.length ? errors : [...errors, 'evidence-required'], value };
    }

    function validateSkillProposal(args, { existingSkills = [], store = null, reservedCommands = null } = {}) {
        const library = root && root.AskPageSkills;
        const errors = [];
        if (!library) {
            return { ok: false, errors: ['skills-library-unavailable'] };
        }
        const input = args && typeof args === 'object' ? args : {};

        let name = toText(input.name).trim();
        if (library.validateSkillName(name)) {
            const slug = library.slugifySkillName(name);
            if (!library.validateSkillName(slug)) {
                name = slug;
            } else {
                errors.push('name-invalid');
            }
        }

        const command = library.normalizeSkillCommand(input.command || `/${name}`);
        const commandError = library.validateSkillCommand(command);
        if (commandError === 'reserved') {
            errors.push(`command-reserved: ${command}`);
        } else if (commandError) {
            errors.push(`command-${commandError}`);
        }
        const reserved = Array.isArray(reservedCommands) ? reservedCommands : [];
        if (reserved.includes(command)) {
            errors.push(`command-reserved: ${command}`);
        }

        const description = toText(input.description).trim();
        const descriptionError = library.validateSkillDescription(description);
        if (descriptionError) {
            errors.push(`description-${descriptionError}`);
        }

        const urlPrefix = library.normalizeSkillUrlPrefix(input.url_prefix);
        const urlPrefixError = library.validateSkillUrlPrefix(urlPrefix);
        if (urlPrefixError) {
            errors.push(`url-prefix-${urlPrefixError}`);
        }

        const instructions = toText(input.instructions);
        if (!instructions.trim()) {
            errors.push('instructions-required');
        } else if (instructions.length > LIMITS.maxInstructionChars) {
            errors.push(`instructions-too-long: ${instructions.length}`);
        }

        const evidence = normalizeEvidence(input.evidence, store);
        errors.push(...evidence.errors);

        const mode = VALID_MODES.includes(input.mode) ? input.mode : 'agent';
        const invocation = VALID_INVOCATIONS.includes(input.invocation) ? input.invocation : 'auto';

        if (name && library.findSkillByName(existingSkills, name, { includeDisabled: true })) {
            errors.push(`conflict: name ${name}`);
        }
        if (command && library.findSkillByCommand(existingSkills, command, { includeDisabled: true })) {
            errors.push(`conflict: command ${command}`);
        }

        if (errors.length) {
            return { ok: false, errors };
        }

        return {
            ok: true,
            draft: {
                name,
                command,
                description,
                instructions,
                mode,
                invocation,
                urlPrefix,
                evidence: evidence.value
            }
        };
    }

    const AskPageLearnContext = Object.freeze({
        LIMITS,
        LEARN_TOOL_NAMES,
        createTraceStore,
        resetTraceStore,
        beginTask,
        endTask,
        recordToolCalls,
        recordToolResults,
        summarizeStore,
        analyzeTask,
        buildFailureDigest,
        renderOverview,
        renderTaskDetail,
        buildLearnPrompt,
        buildLearnToolDefinitions,
        validateSkillProposal,
        hashArgs,
        stableStringify
    });

    if (root) {
        root.AskPageLearnContext = AskPageLearnContext;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = AskPageLearnContext;
    }

})(typeof globalThis !== 'undefined' ? globalThis : null);

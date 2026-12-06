'use strict';

// 依網域保存對話紀錄（#44）：序列化、驗證、匯出入格式的純函式。

const assert = require('assert');
const persistence = require('../src/lib/conversation-persistence.js');

const identity = (html) => html;
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

// ---------- 網域與 storage key ----------
assert.strictEqual(persistence.getConversationHost({ hostname: 'WWW.Example.com', protocol: 'https:' }), 'www.example.com');
assert.strictEqual(persistence.getConversationHost({ hostname: 'a.example.com', protocol: 'https:' }), 'a.example.com', '子網域各自獨立');
assert.strictEqual(persistence.getConversationHost({ hostname: '', protocol: 'file:' }), 'file:', 'file:// 頁面共用一份');
assert.strictEqual(persistence.getStorageKey('example.com'), 'ASKPAGE_CONVERSATION:example.com');
assert.strictEqual(persistence.isConversationStorageKey('ASKPAGE_CONVERSATION:example.com'), true);
assert.strictEqual(persistence.getMetaKey('example.com'), 'ASKPAGE_CONVERSATION_META:example.com');
assert.strictEqual(persistence.isConversationStorageKey('ASKPAGE_CONVERSATION_META:example.com'), true, '設定匯出也要排除 meta');
assert.strictEqual(persistence.isConversationStorageKey('ASKPAGE_PROMPT_HISTORY'), false);
assert.strictEqual(persistence.isConversationStorageKey(undefined), false);

// ---------- 序列化只保留白名單欄位 ----------
const fullHistory = [
    {
        role: 'user',
        content: '這頁在講什麼？',
        displayContent: '這頁在講什麼？',
        renderedHtml: '',
        includeInModelContext: true,
        hiddenFromUi: false,
        suppressCopyButton: false,
        extraClassName: '',
        screenshotDataUrl: PNG,
        inputImageDataUrls: [PNG],
        isSteer: true,
        _runtimeOnly: { circular: null }
    },
    {
        role: 'assistant',
        content: '工具 · 2',
        displayContent: '工具 · 2',
        renderedHtml: '<details class="askpage-trace-group" data-state="done"></details>',
        includeInModelContext: false,
        suppressCopyButton: true,
        extraClassName: 'askpage-agent-trace askpage-agent-trace-group',
        screenshotDataUrl: '',
        inputImageDataUrls: []
    },
    {
        role: 'assistant',
        content: '回答',
        displayContent: '回答',
        anthropicBlocks: [{ type: 'text', text: '回答' }],
        geminiSteps: [{ type: 'model_output', content: [{ type: 'text', text: '回答' }] }],
        toolSummary: 'read_page ×1'
    },
    { role: 'system', content: '不該被保存' },
    null
];
fullHistory[0]._runtimeOnly.circular = fullHistory[0];

const snapshot = persistence.buildStorageSnapshot({
    history: fullHistory,
    compaction: { summaryText: ' 摘要 ', compactedTurnCount: 2, updatedAt: 123 },
    selectedText: '選取文字',
    host: 'example.com',
    revision: 'w1:1',
    now: 1000
});
assert.strictEqual(snapshot.version, 1);
assert.strictEqual(snapshot.host, 'example.com');
assert.strictEqual(snapshot.revision, 'w1:1');
assert.strictEqual(snapshot.updatedAt, 1000);
assert.strictEqual(snapshot.interrupted, false, '預設不是中斷狀態');
assert.strictEqual(persistence.buildStorageSnapshot({ history: [], interrupted: true }).interrupted, true);

// meta：寫入前比對 revision、判斷誰在執行任務
{
    const meta = persistence.buildStorageMeta({ revision: 'w1:1', writerId: 'w1', tabId: 7, running: true, now: 5 });
    assert.deepStrictEqual(meta, { revision: 'w1:1', writerId: 'w1', tabId: 7, running: true, updatedAt: 5 });
    assert.deepStrictEqual(persistence.normalizeStorageMeta(meta), meta);
    assert.deepStrictEqual(
        persistence.buildStorageMeta({ revision: 'w1:2', writerId: 'w1', tabId: 'x', running: 'yes', now: 6 }),
        { revision: 'w1:2', writerId: 'w1', tabId: null, running: false, updatedAt: 6 }
    );
    for (const bad of [null, 'w1:1', [], {}, { revision: '' }, { revision: 3 }]) {
        assert.strictEqual(persistence.normalizeStorageMeta(bad), null, JSON.stringify(bad));
    }
    assert.deepStrictEqual(
        persistence.normalizeStorageMeta({ revision: 'w2:1', writerId: 1, tabId: 1.5, running: 1 }),
        { revision: 'w2:1', writerId: '', tabId: null, running: false, updatedAt: 0 }
    );
}
assert.strictEqual(snapshot.history.length, 3, '只保存 user／assistant turn');
assert.ok(!('_runtimeOnly' in snapshot.history[0]), '執行期欄位不寫入');
assert.strictEqual(snapshot.history[0].isSteer, true);
assert.deepStrictEqual(snapshot.history[0].inputImageDataUrls, [PNG]);
assert.strictEqual(snapshot.history[2].toolSummary, 'read_page ×1');
assert.deepStrictEqual(snapshot.history[2].anthropicBlocks, [{ type: 'text', text: '回答' }]);
assert.notStrictEqual(snapshot.history[2].anthropicBlocks, fullHistory[2].anthropicBlocks, '工具回合資料要深拷貝');
assert.deepStrictEqual(snapshot.compaction, { summaryText: '摘要', compactedTurnCount: 2, updatedAt: 123 });
assert.strictEqual(snapshot.selectedText, '選取文字');
assert.doesNotThrow(() => JSON.stringify(snapshot), '快照必須可直接存入 chrome.storage');

// 壓縮的 turn 數超過紀錄長度時不保存，避免還原後指到不存在的 turn。
assert.strictEqual(
    persistence.buildStorageSnapshot({ history: [fullHistory[0]], compaction: { summaryText: 's', compactedTurnCount: 3 } }).compaction,
    null
);

// ---------- 還原：storage 快照往返 ----------
{
    const sanitized = [];
    const restored = persistence.normalizeConversation(JSON.parse(JSON.stringify(snapshot)), {
        sanitizeHtml: (html) => {
            sanitized.push(html);
            return html;
        }
    });
    assert.strictEqual(restored.ok, true);
    assert.strictEqual(restored.history.length, 3);
    assert.deepStrictEqual(restored.history.map((turn) => turn.role), ['user', 'assistant', 'assistant']);
    assert.strictEqual(restored.history[0].screenshotDataUrl, PNG);
    assert.strictEqual(restored.history[1].includeInModelContext, false);
    assert.strictEqual(restored.history[1].extraClassName, 'askpage-agent-trace askpage-agent-trace-group');
    assert.deepStrictEqual(restored.history[2].geminiSteps, fullHistory[2].geminiSteps);
    assert.deepStrictEqual(restored.compaction, snapshot.compaction);
    assert.strictEqual(restored.selectedText, '選取文字');
    assert.strictEqual(restored.interrupted, false);
    assert.deepStrictEqual(sanitized, [snapshot.history[1].renderedHtml], 'renderedHtml 一律經過消毒函式');

    const interrupted = persistence.normalizeConversation({ ...snapshot, interrupted: true }, { sanitizeHtml: identity });
    assert.strictEqual(interrupted.interrupted, true, 'storage 快照保留中斷標記');
    const importedInterrupted = persistence.parseImportText(
        JSON.stringify({ format: 'askpage-conversation', version: 1, history: [], interrupted: true }),
        { sanitizeHtml: identity }
    );
    assert.strictEqual(importedInterrupted.interrupted, false, '匯入檔不帶任務狀態');
}

assert.throws(() => persistence.normalizeConversation(snapshot, {}), /sanitizeHtml/, '呼叫端必須提供消毒函式');

// ---------- 匯出與匯入 ----------
{
    const payload = persistence.buildExportPayload({
        history: fullHistory,
        compaction: null,
        selectedText: '',
        host: 'example.com',
        now: Date.UTC(2026, 11, 6, 8, 0, 0)
    });
    assert.strictEqual(payload.format, 'askpage-conversation');
    assert.strictEqual(payload.version, 1);
    assert.strictEqual(payload.exportedAt, '2026-12-06T08:00:00.000Z');
    assert.strictEqual(payload.host, 'example.com');
    assert.strictEqual(payload.history.length, 3);

    const imported = persistence.parseImportText(JSON.stringify(payload), { sanitizeHtml: identity });
    assert.strictEqual(imported.ok, true);
    const storedShape = persistence.normalizeConversation(payload, { sanitizeHtml: identity }).history;
    assert.ok(storedShape.every((turn) => !('imported' in turn)), 'storage 快照的 turn 不會被標成匯入');
    assert.ok(imported.history.every((turn) => turn.imported === true), '匯入的 turn 一律標記 imported');
    assert.deepStrictEqual(imported.history.map(({ imported: _flag, ...turn }) => turn), storedShape);

    // 匯入標記會跟著保存，重新整理後仍在
    const resaved = persistence.buildStorageSnapshot({ history: imported.history, host: 'example.com' });
    assert.ok(resaved.history.every((turn) => turn.imported === true));
    assert.ok(persistence.normalizeConversation(resaved, { sanitizeHtml: identity }).history.every((turn) => turn.imported === true));

    assert.strictEqual(
        persistence.buildExportFileName('example.com', Date.UTC(2026, 11, 6, 8, 0, 0)),
        'askpage-conversation-example.com-2026-12-06T08-00-00.json'
    );
    assert.strictEqual(
        persistence.buildExportFileName('file:', Date.UTC(2026, 11, 6, 8, 0, 0)),
        'askpage-conversation-file-2026-12-06T08-00-00.json'
    );
}

// 匯入只接受本擴充功能匯出的檔案；storage 快照（沒有 format）不能當匯入檔。
assert.deepStrictEqual(persistence.parseImportText('{oops', { sanitizeHtml: identity }), { ok: false, reason: 'invalid-json' });
assert.deepStrictEqual(persistence.parseImportText(JSON.stringify(snapshot), { sanitizeHtml: identity }), { ok: false, reason: 'invalid-format' });
assert.deepStrictEqual(persistence.parseImportText('[]', { sanitizeHtml: identity }), { ok: false, reason: 'invalid-format' });
assert.deepStrictEqual(
    persistence.parseImportText(JSON.stringify({ format: 'askpage-conversation', version: 2, history: [] }), { sanitizeHtml: identity }),
    { ok: false, reason: 'unsupported-version' }
);
assert.deepStrictEqual(
    persistence.parseImportText(JSON.stringify({ format: 'askpage-conversation', version: 1, history: {} }), { sanitizeHtml: identity }),
    { ok: false, reason: 'invalid-format' }
);

// 任何一筆 turn 不合法就整份拒絕，不做部分匯入。
for (const badTurn of [
    { role: 'system', content: 'x' },
    { role: 'user', content: 42 },
    { role: 'user', content: 'x', renderedHtml: { html: '<b>' } },
    { role: 'user', content: 'x', hiddenFromUi: 'yes' },
    { role: 'user', content: 'x', inputImageDataUrls: 'data:image/png;base64,AA' },
    { role: 'assistant', content: 'x', anthropicBlocks: { type: 'text' } },
    'not-an-object'
]) {
    const result = persistence.parseImportText(JSON.stringify({
        format: 'askpage-conversation',
        version: 1,
        history: [{ role: 'user', content: 'ok' }, badTurn]
    }), { sanitizeHtml: identity });
    assert.deepStrictEqual(result, { ok: false, reason: 'invalid-turn' }, JSON.stringify(badTurn));
}

// 工具回合資料的元素不合格：只捨棄該欄位（追問時改用 content 文字），其餘照常匯入
for (const badBlocks of [[null], ['text'], [{ text: 'no type' }], [{ type: 1 }], [[{ type: 'text' }]], [{ type: 'image_url', image_url: { url: 123 } }], [{ type: 'image_url' }]]) {
    const result = persistence.parseImportText(JSON.stringify({
        format: 'askpage-conversation',
        version: 1,
        history: [
            { role: 'user', content: 'ok' },
            { role: 'assistant', content: '回答', anthropicBlocks: badBlocks, geminiSteps: badBlocks }
        ]
    }), { sanitizeHtml: identity });
    assert.strictEqual(result.ok, true, JSON.stringify(badBlocks));
    assert.strictEqual(result.history[1].content, '回答');
    assert.ok(!('anthropicBlocks' in result.history[1]), JSON.stringify(badBlocks));
    assert.ok(!('geminiSteps' in result.history[1]), JSON.stringify(badBlocks));
}

// 合法的 image_url 區塊照常保留
{
    const blocks = [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }, { type: 'text', text: 'x' }];
    const result = persistence.parseImportText(JSON.stringify({
        format: 'askpage-conversation',
        version: 1,
        history: [{ role: 'user', content: 'ok' }, { role: 'assistant', content: '回答', anthropicBlocks: blocks }]
    }), { sanitizeHtml: identity });
    assert.deepStrictEqual(result.history[1].anthropicBlocks, blocks);
}

// ---------- 匯入值的清理 ----------
{
    const result = persistence.parseImportText(JSON.stringify({
        format: 'askpage-conversation',
        version: 1,
        history: [{
            role: 'user',
            content: 'x',
            screenshotDataUrl: 'javascript:alert(1)',
            inputImageDataUrls: [PNG, 'https://evil.example/a.png', PNG, PNG, PNG, PNG],
            extraClassName: 'askpage-msg" onclick="alert(1) askpage-streaming-answer ok-class'
        }, {
            role: 'assistant',
            content: 'y',
            renderedHtml: '<img src=x onerror=alert(1)>'
        }]
    }), { sanitizeHtml: () => '<p>clean</p>' });
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.history[0].screenshotDataUrl, '', '圖片只接受 data:image/');
    assert.deepStrictEqual(result.history[0].inputImageDataUrls, [PNG, PNG, PNG, PNG], '附加圖片最多 4 張且只接受 data:image/');
    assert.strictEqual(result.history[0].extraClassName, 'ok-class', 'class 只保留安全字元，並移除串流中的 class');
    assert.strictEqual(result.history[0].displayContent, 'x', '沒有 displayContent 時沿用 content');
    assert.strictEqual(result.history[1].renderedHtml, '<p>clean</p>', 'renderedHtml 換成消毒後的結果');
}

// ---------- 中斷的任務 ----------
assert.strictEqual(
    persistence.settleInterruptedTraceHtml(
        '<details class="askpage-trace-group" data-state="running"><details class="askpage-tool-trace" data-state="pending"></details>'
        + '<details class="askpage-tool-trace" data-state="success"></details></details>'
    ),
    '<details class="askpage-trace-group" data-state="done"><details class="askpage-tool-trace" data-state="stopped"></details>'
    + '<details class="askpage-tool-trace" data-state="success"></details></details>'
);

assert.deepStrictEqual(
    [...persistence.FORBIDDEN_HTML_ATTRIBUTES].sort(),
    ['data-askpage-command', 'data-askpage-learn-action', 'data-askpage-learn-draft-id', 'data-askpage-open-options', 'data-askpage-options-tab']
);

console.log('conversation-persistence tests passed');

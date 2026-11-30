'use strict';

const assert = require('assert');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const compactor = require(path.join(rootDir, 'src', 'lib', 'context-compaction.js'));

const HEADER = compactor.COMPACTION_SUMMARY_HEADER;

function openAiItems() {
    return [
        { role: 'user', content: '第一個問題' },
        { role: 'assistant', content: '第一個回答' },
        { role: 'user', content: '第二個問題' },
        { role: 'assistant', content: '第二個回答' },
        { role: 'user', content: '第三個問題' }
    ];
}

async function run() {
    // 1. 尾巴取樣：沒有尾巴時為空，有內容時帶入最新回合並受 token 上限約束。
    assert.strictEqual(compactor.buildRetainedTailExcerpt('openai', []), '');

    const tailUnits = [
        [{ role: 'user', content: '最新問題' }],
        [{ role: 'assistant', content: '最新回答' }]
    ];
    const excerpt = compactor.buildRetainedTailExcerpt('openai', tailUnits);
    assert.match(excerpt, /最新問題/);
    assert.match(excerpt, /最新回答/);

    const hugeTail = [[{ role: 'user', content: '中'.repeat(4000) }]];
    const clipped = compactor.buildRetainedTailExcerpt('openai', hugeTail, 200);
    assert.ok(
        compactor.estimateTextTokens(clipped) <= 200,
        `尾巴取樣要受上限約束，實際 ${compactor.estimateTextTokens(clipped)}`
    );

    const geminiTail = [[{ type: 'user_input', content: [{ type: 'text', text: 'Gemini 最新問題' }] }]];
    assert.match(compactor.buildRetainedTailExcerpt('gemini', geminiTail), /Gemini 最新問題/);

    // 2. 提示：長度預算與硬切警告要出現，且區塊順序是重要性降冪。
    const prompt = compactor.buildCompactionPrompt('User: x', '', { maxSummaryTokens: 1200 });
    assert.match(prompt.systemPrompt, /Length budget: at most 1200 tokens/);
    assert.match(prompt.systemPrompt, /Hard limit: anything beyond that budget is cut off and the end of your reply is lost first/);
    assert.match(prompt.systemPrompt, /GOAL:.*NEXT:.*CONSTRAINTS:.*STATE:.*OPEN:/);
    assert.match(prompt.systemPrompt, /Do not pad/);
    assert.doesNotMatch(prompt.systemPrompt, /ALREADY_RETAINED/, '沒有尾巴取樣時不該提到保留區塊');

    // 3. 提示：有尾巴取樣時要附在最後，並要求不得重述或矛盾。
    const promptWithTail = compactor.buildCompactionPrompt('User: x', '舊摘要', {
        retainedTailExcerpt: 'User: 最新問題',
        maxSummaryTokens: 900
    });
    assert.match(promptWithTail.systemPrompt, /ALREADY_RETAINED is the recent tail that stays after your summary/);
    assert.match(promptWithTail.systemPrompt, /Do not restate it, do not list it as pending work, and do not contradict it/);
    assert.match(promptWithTail.userPrompt, /ALREADY_RETAINED \(recent tail kept after your summary/);
    assert.ok(
        promptWithTail.userPrompt.trimEnd().endsWith('User: 最新問題'),
        '尾巴取樣要放在提示最後，模型才會把它當成已保留的內容'
    );

    // 4. 壓縮流程：尾巴取樣要進提示，輸出上限要跟著長度預算（預算 × 1.3）。
    let captured = null;
    const result = await compactor.compactWorkingContext({
        format: 'openai',
        items: openAiItems(),
        prefixItem: null,
        systemPrompt: '',
        effectiveContextWindow: 4096,
        maxOutputTokens: 1024,
        useTools: false,
        requestSummary: async (payload) => {
            captured = payload;
            return 'GOAL: 回答第三個問題';
        }
    });

    assert.ok(captured, '應呼叫 LLM 摘要');
    assert.match(captured.userPrompt, /ALREADY_RETAINED/, '摘要模型必須看得到被保留的尾巴');
    assert.match(captured.userPrompt, /第三個問題/, '尾巴取樣要涵蓋最新回合');
    assert.match(captured.systemPrompt, /Length budget: at most 655 tokens/);
    assert.strictEqual(captured.maxOutputTokens, 852, '輸出上限應為長度預算的 1.3 倍');
    assert.doesNotMatch(captured.userPrompt, new RegExp(HEADER.replace(/[[\]]/g, '\\$&')));
    assert.strictEqual(result.summaryCondensed, false);

    // 5. 模型寫爆預算時要壓回上限，且保留頭尾（最新狀態不能在尾端被砍掉）。
    const oversize = `START${'中'.repeat(1900)}END`;
    const condensed = await compactor.compactWorkingContext({
        format: 'openai',
        items: openAiItems(),
        prefixItem: null,
        systemPrompt: '',
        effectiveContextWindow: 4096,
        maxOutputTokens: 1024,
        useTools: false,
        requestSummary: async () => oversize
    });

    assert.strictEqual(condensed.usedLlmSummary, true);
    assert.strictEqual(condensed.summaryCondensed, true, '超長摘要要被標記為已壓縮');
    assert.ok(
        compactor.estimateTextTokens(condensed.summaryText) <= Math.ceil(655 * 1.15),
        `壓回後不可超過上限，實際 ${compactor.estimateTextTokens(condensed.summaryText)}`
    );
    assert.match(condensed.summaryText, /START/);
    assert.match(condensed.summaryText, /END/, '最新狀態在尾端，壓回時必須保留');
    assert.match(condensed.summaryText, /summary condensed/);

    console.log('compaction-retained-tail: ok');
}

run().catch((error) => {
    console.error(error);
    process.exit(1);
});

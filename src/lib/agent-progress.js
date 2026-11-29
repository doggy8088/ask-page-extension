(function () {
    'use strict';

    const TODO_TOOL_NAME = 'update_todo';
    const MAX_TODO_ITEMS = 20;
    const MAX_TODO_ITEM_TEXT_CHARS = 140;

    const TODO_STATUS = Object.freeze({
        PENDING: 'pending',
        IN_PROGRESS: 'in_progress',
        COMPLETED: 'completed',
        SKIPPED: 'skipped',
        STOPPED: 'stopped'
    });

    const STATUS_ALIASES = Object.freeze({
        pending: TODO_STATUS.PENDING,
        todo: TODO_STATUS.PENDING,
        queued: TODO_STATUS.PENDING,
        waiting: TODO_STATUS.PENDING,
        in_progress: TODO_STATUS.IN_PROGRESS,
        'in-progress': TODO_STATUS.IN_PROGRESS,
        inprogress: TODO_STATUS.IN_PROGRESS,
        active: TODO_STATUS.IN_PROGRESS,
        running: TODO_STATUS.IN_PROGRESS,
        doing: TODO_STATUS.IN_PROGRESS,
        completed: TODO_STATUS.COMPLETED,
        complete: TODO_STATUS.COMPLETED,
        done: TODO_STATUS.COMPLETED,
        finished: TODO_STATUS.COMPLETED,
        skipped: TODO_STATUS.SKIPPED,
        skip: TODO_STATUS.SKIPPED,
        cancelled: TODO_STATUS.SKIPPED,
        canceled: TODO_STATUS.SKIPPED,
        stopped: TODO_STATUS.STOPPED
    });

    function buildUpdateTodoToolDefinition() {
        return {
            name: TODO_TOOL_NAME,
            description: '建立或更新呈現給使用者看的進度清單（TODO List）。僅在需要 2 個步驟以上或要操作網頁的任務中使用，單純一問一答不要呼叫。每次送入完整清單以覆蓋更新。title 必須是給非技術人員看的簡短白話說明（使用使用者語言，嚴禁出現工具名稱、eN ref、CSS selector、JSON 或程式碼）；同時最多只有一個項目為 in_progress；收到使用者新的引導（steering）指示時，應優先呼叫此工具調整計畫。',
            parameters: {
                type: 'object',
                properties: {
                    items: {
                        type: 'array',
                        description: '依執行順序排列的完整待辦步驟清單（最多 20 項）。',
                        items: {
                            type: 'object',
                            properties: {
                                id: {
                                    type: 'string',
                                    description: '步驟識別碼（可選，例如 step-1）。'
                                },
                                title: {
                                    type: 'string',
                                    description: '給非技術人員看的簡短白話步驟說明（不含工具名稱、ref、selector 或程式碼）。'
                                },
                                status: {
                                    type: 'string',
                                    enum: [
                                        TODO_STATUS.PENDING,
                                        TODO_STATUS.IN_PROGRESS,
                                        TODO_STATUS.COMPLETED,
                                        TODO_STATUS.SKIPPED
                                    ],
                                    description: '步驟狀態：pending（待處理）、in_progress（進行中，同時最多一項）、completed（已完成）、skipped（已略過）。'
                                }
                            },
                            required: ['title', 'status']
                        }
                    }
                },
                required: ['items']
            }
        };
    }

    function normalizeTodoTitle(rawItem) {
        const candidate = typeof rawItem === 'string'
            ? rawItem
            : (rawItem?.title ?? rawItem?.text ?? rawItem?.label ?? rawItem?.content ?? '');
        const compact = String(candidate || '').replace(/\s+/g, ' ').trim();
        if (!compact) {
            return '';
        }
        if (compact.length <= MAX_TODO_ITEM_TEXT_CHARS) {
            return compact;
        }
        return `${compact.slice(0, MAX_TODO_ITEM_TEXT_CHARS - 1).trimEnd()}…`;
    }

    function normalizeTodoStatus(rawStatus) {
        const key = String(rawStatus || '').trim().toLowerCase();
        return STATUS_ALIASES[key] || TODO_STATUS.PENDING;
    }

    function normalizeTodoItems(rawItems) {
        if (!Array.isArray(rawItems)) {
            return [];
        }

        const normalized = [];
        let hasInProgress = false;

        for (const rawItem of rawItems) {
            if (normalized.length >= MAX_TODO_ITEMS) {
                break;
            }
            if (!rawItem || (typeof rawItem !== 'object' && typeof rawItem !== 'string')) {
                continue;
            }

            const title = normalizeTodoTitle(rawItem);
            if (!title) {
                continue;
            }

            let status = typeof rawItem === 'object'
                ? normalizeTodoStatus(rawItem.status)
                : TODO_STATUS.PENDING;

            if (status === TODO_STATUS.IN_PROGRESS) {
                if (hasInProgress) {
                    status = TODO_STATUS.PENDING;
                } else {
                    hasInProgress = true;
                }
            }

            const rawId = typeof rawItem === 'object' && typeof rawItem.id === 'string'
                ? rawItem.id.trim()
                : '';
            const id = rawId || `todo-${normalized.length + 1}`;

            normalized.push({
                id,
                title,
                status
            });
        }

        return normalized;
    }

    function computeTodoSummary(items = [], phase = 'idle') {
        const list = Array.isArray(items) ? items : [];
        if (!list.length) {
            return {
                total: 0,
                completed: 0,
                skipped: 0,
                inProgressCount: 0,
                percent: 0,
                currentItem: null,
                hasItems: false,
                phase
            };
        }

        const skipped = list.filter((item) => item?.status === TODO_STATUS.SKIPPED).length;
        const activeItems = list.filter((item) => item?.status !== TODO_STATUS.SKIPPED);
        const countedItems = activeItems.length ? activeItems : list;
        const completed = countedItems.filter((item) => item?.status === TODO_STATUS.COMPLETED).length;
        const inProgressItems = countedItems.filter((item) => item?.status === TODO_STATUS.IN_PROGRESS);
        const pendingItems = countedItems.filter((item) => item?.status === TODO_STATUS.PENDING);
        const stoppedItems = countedItems.filter((item) => item?.status === TODO_STATUS.STOPPED);
        const total = countedItems.length;
        const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
        const currentItem = inProgressItems[0] || pendingItems[0] || stoppedItems[0] || null;

        return {
            total,
            completed,
            skipped,
            inProgressCount: inProgressItems.length,
            percent,
            currentItem,
            hasItems: true,
            phase
        };
    }

    function finalizeTodoItemsOnTaskEnd(items = [], outcome = 'completed') {
        const list = normalizeTodoItems(items);
        if (!list.length) {
            return [];
        }

        const terminalStatus = outcome === 'completed'
            ? TODO_STATUS.COMPLETED
            : TODO_STATUS.STOPPED;

        return list.map((item) => ({
            ...item,
            status: item.status === TODO_STATUS.IN_PROGRESS ? terminalStatus : item.status
        }));
    }

    function findTodoScrollTargetIndex(items = [], phase = 'running') {
        if (!Array.isArray(items) || !items.length) {
            return -1;
        }
        const inProgressIndex = items.findIndex((item) => item?.status === TODO_STATUS.IN_PROGRESS);
        if (inProgressIndex >= 0) {
            return inProgressIndex;
        }
        if (phase === 'stopped') {
            const stoppedIndex = items.findIndex((item) => item?.status === TODO_STATUS.STOPPED);
            if (stoppedIndex >= 0) {
                return stoppedIndex;
            }
        }
        if (phase === 'running') {
            const pendingIndex = items.findIndex((item) => item?.status === TODO_STATUS.PENDING);
            if (pendingIndex >= 0) {
                return pendingIndex;
            }
            for (let i = items.length - 1; i >= 0; i--) {
                if (items[i]?.status === TODO_STATUS.COMPLETED) {
                    return i;
                }
            }
        }
        return -1;
    }

    function computeTodoScrollTop({ itemTop = 0, itemHeight = 0, containerHeight = 0, scrollHeight = 0 } = {}) {
        const safeContainerHeight = Math.max(0, Number(containerHeight) || 0);
        const safeScrollHeight = Math.max(0, Number(scrollHeight) || 0);
        const maxScrollTop = Math.max(0, safeScrollHeight - safeContainerHeight);
        if (safeContainerHeight <= 0 || maxScrollTop <= 0) {
            return 0;
        }
        const safeItemTop = Math.max(0, Number(itemTop) || 0);
        const safeItemHeight = Math.max(0, Number(itemHeight) || 0);
        const centered = Math.round(safeItemTop - Math.max(0, (safeContainerHeight - safeItemHeight) / 2));
        return Math.max(0, Math.min(maxScrollTop, centered));
    }

    function createSteerBuffer() {
        const queue = [];

        return {
            enqueue(entry) {
                if (!entry || !String(entry.question || '').trim()) {
                    return 0;
                }
                queue.push({
                    question: String(entry.question).trim(),
                    displayedQuestion: String(entry.displayedQuestion ?? entry.question).trim(),
                    screenshotDataUrl: entry.screenshotDataUrl || null,
                    inputImageDataUrls: Array.isArray(entry.inputImageDataUrls)
                        ? entry.inputImageDataUrls.filter(Boolean)
                        : [],
                    turn: entry.turn || null,
                    createdAt: Number(entry.createdAt) || Date.now()
                });
                return queue.length;
            },
            hasPending() {
                return queue.length > 0;
            },
            peekCount() {
                return queue.length;
            },
            drain() {
                if (!queue.length) {
                    return [];
                }
                return queue.splice(0, queue.length);
            }
        };
    }

    function buildSteerPromptPayload(entries = [], { agentModeEnabled = false, hasTodoList = false } = {}) {
        const list = Array.isArray(entries) ? entries.filter((entry) => entry && String(entry.question || '').trim()) : [];
        if (!list.length) {
            return {
                text: '',
                screenshotDataUrl: null,
                inputImageDataUrls: []
            };
        }

        const instructions = list.map((entry, index) => {
            const text = String(entry.question).trim();
            return list.length > 1 ? `${index + 1}. ${text}` : text;
        }).join('\n');

        const todoDirective = agentModeEnabled
            ? (hasTodoList
                ? `\nPlease immediately call ${TODO_TOOL_NAME} to adjust the user-facing progress checklist to reflect this steering update before executing further page actions.`
                : `\nIf this updated instruction requires 2+ steps or page actions, call ${TODO_TOOL_NAME} first to share a plain-language progress checklist before executing further page actions.`)
            : '';

        const header = '[User steering update — follow this new instruction immediately]';
        const promptText = `${header}\n${instructions}${todoDirective}`;

        const collectedInputImages = [];
        let latestScreenshot = null;
        for (const entry of list) {
            if (Array.isArray(entry.inputImageDataUrls)) {
                for (const url of entry.inputImageDataUrls) {
                    if (url && !collectedInputImages.includes(url)) {
                        collectedInputImages.push(url);
                    }
                }
            }
            if (entry.screenshotDataUrl) {
                if (latestScreenshot && !collectedInputImages.includes(latestScreenshot)) {
                    collectedInputImages.push(latestScreenshot);
                }
                latestScreenshot = entry.screenshotDataUrl;
            }
        }

        return {
            text: promptText,
            screenshotDataUrl: latestScreenshot,
            inputImageDataUrls: collectedInputImages
        };
    }

    function buildSkippedBySteerToolResult(toolCall = {}) {
        return {
            id: toolCall?.id || '',
            name: toolCall?.name || '',
            durationMs: 0,
            skippedBySteer: true,
            result: {
                success: false,
                skipped: true,
                message: 'Skipped because the user sent a new steering instruction. Follow the latest user instruction and update the plan first.',
                data: {
                    skippedBySteer: true
                },
                warnings: [],
                matchedTargets: []
            }
        };
    }

    const AskPageAgentProgress = Object.freeze({
        TODO_TOOL_NAME,
        TODO_STATUS,
        MAX_TODO_ITEMS,
        MAX_TODO_ITEM_TEXT_CHARS,
        buildUpdateTodoToolDefinition,
        normalizeTodoItems,
        computeTodoSummary,
        finalizeTodoItemsOnTaskEnd,
        findTodoScrollTargetIndex,
        computeTodoScrollTop,
        createSteerBuffer,
        buildSteerPromptPayload,
        buildSkippedBySteerToolResult
    });

    if (typeof globalThis !== 'undefined') {
        globalThis.AskPageAgentProgress = AskPageAgentProgress;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = AskPageAgentProgress;
    }
})();

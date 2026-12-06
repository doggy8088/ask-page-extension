'use strict';

// 依網域保存對話紀錄（#44）的純函式：序列化、驗證、匯出入格式。
// 不碰 DOM、不碰 chrome.*，可用 Node require 直接測試。
// 讀寫 chrome.storage、HTML 消毒（DOMPurify）與重繪由內容腳本負責；
// 消毒函式由呼叫端傳入，這裡只決定「哪些欄位、什麼型別、哪些值」可以進入對話紀錄。

(function initAskPageConversationPersistence(root) {

    const STORAGE_KEY_PREFIX = 'ASKPAGE_CONVERSATION:';
    // 每個網域另存一份很小的 meta（revision、寫入者、是否有任務在跑），寫入前比對、判斷誰在執行任務時
    // 都只讀這一份，不用讀可能數 MB 的對話本體。
    const META_KEY_PREFIX = 'ASKPAGE_CONVERSATION_META:';
    const EXPORT_FORMAT = 'askpage-conversation';
    const FORMAT_VERSION = 1;
    const MAX_INPUT_IMAGES = 4;
    // 串流中的回答帶著這個 class；還原後任務早已結束，留著會顯示成仍在輸出。
    const STREAMING_ANSWER_CLASS = 'askpage-streaming-answer';
    // 匯入的檔案不可信任：這些屬性會讓訊息裡的元素一點擊就執行斜線指令、開啟設定頁或操作 /learn 草稿。
    // 從 storage 還原時一併移除：/learn 草稿編號重新整理後從 1 重來，舊草稿卡不可指到新草稿。
    const FORBIDDEN_HTML_ATTRIBUTES = Object.freeze([
        'data-askpage-command',
        'data-askpage-open-options',
        'data-askpage-options-tab',
        'data-askpage-learn-action',
        'data-askpage-learn-draft-id'
    ]);

    function getConversationHost(locationLike) {
        const hostname = String(locationLike?.hostname || '').trim().toLowerCase();
        if (hostname) {
            return hostname;
        }
        // file:// 等沒有 hostname 的頁面以協定為單位共用一份。
        return String(locationLike?.protocol || 'file:').trim().toLowerCase() || 'file:';
    }

    function getStorageKey(host) {
        return `${STORAGE_KEY_PREFIX}${host}`;
    }

    function getMetaKey(host) {
        return `${META_KEY_PREFIX}${host}`;
    }

    function isConversationStorageKey(key) {
        return typeof key === 'string' && (key.startsWith(STORAGE_KEY_PREFIX) || key.startsWith(META_KEY_PREFIX));
    }

    function isPlainObject(value) {
        return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    }

    function isImageDataUrl(value) {
        return typeof value === 'string' && /^data:image\/[a-z0-9.+-]+[;,]/i.test(value);
    }

    // 深拷貝成純 JSON；循環參照或不可序列化的值回傳 undefined。
    function cloneJson(value) {
        try {
            const json = JSON.stringify(value);
            return json === undefined ? undefined : JSON.parse(json);
        } catch {
            return undefined;
        }
    }

    function normalizeClassName(value) {
        if (typeof value !== 'string') {
            return '';
        }
        return value
            .split(/\s+/)
            .filter((token) => /^[A-Za-z0-9_-]+$/.test(token) && token !== STREAMING_ANSWER_CLASS)
            .join(' ');
    }

    // 只保存白名單欄位，執行期掛在 turn 上的其他屬性不寫入。
    function serializeTurn(turn) {
        const serialized = {
            role: turn.role,
            content: String(turn.content ?? ''),
            displayContent: String(turn.displayContent ?? turn.content ?? ''),
            renderedHtml: String(turn.renderedHtml || ''),
            includeInModelContext: turn.includeInModelContext !== false,
            hiddenFromUi: turn.hiddenFromUi === true,
            suppressCopyButton: turn.suppressCopyButton === true,
            extraClassName: String(turn.extraClassName || ''),
            screenshotDataUrl: String(turn.screenshotDataUrl || ''),
            inputImageDataUrls: Array.isArray(turn.inputImageDataUrls) ? turn.inputImageDataUrls.slice() : []
        };
        if (turn.isSteer === true) {
            serialized.isSteer = true;
        }
        if (turn.imported === true) {
            serialized.imported = true;
        }
        for (const field of ['geminiSteps', 'anthropicBlocks']) {
            if (Array.isArray(turn[field])) {
                const cloned = cloneJson(turn[field]);
                if (Array.isArray(cloned)) {
                    serialized[field] = cloned;
                }
            }
        }
        if (turn.toolSummary) {
            serialized.toolSummary = String(turn.toolSummary);
        }
        return serialized;
    }

    function serializeCompaction(compaction, historyLength) {
        if (!isPlainObject(compaction)) {
            return null;
        }
        const summaryText = typeof compaction.summaryText === 'string' ? compaction.summaryText.trim() : '';
        const count = compaction.compactedTurnCount;
        if (!summaryText || !Number.isInteger(count) || count <= 0 || count > historyLength) {
            return null;
        }
        return {
            summaryText,
            compactedTurnCount: count,
            updatedAt: Number.isFinite(compaction.updatedAt) ? compaction.updatedAt : 0
        };
    }

    function serializeConversation({ history, compaction, selectedText }) {
        const turns = (Array.isArray(history) ? history : [])
            .filter((turn) => isPlainObject(turn) && (turn.role === 'user' || turn.role === 'assistant'))
            .map(serializeTurn);
        return {
            history: turns,
            compaction: serializeCompaction(compaction, turns.length),
            selectedText: typeof selectedText === 'string' ? selectedText : ''
        };
    }

    // 寫入 chrome.storage 的快照；revision 與 meta 相同；interrupted 表示保存時任務還在執行。
    function buildStorageSnapshot({ history, compaction, selectedText, host, revision, interrupted = false, now }) {
        return {
            version: FORMAT_VERSION,
            host: String(host || ''),
            revision: String(revision || ''),
            updatedAt: Number.isFinite(now) ? now : Date.now(),
            interrupted: interrupted === true,
            ...serializeConversation({ history, compaction, selectedText })
        };
    }

    // 與快照一起寫入的 meta：writerId 是寫入的內容腳本實例，tabId 是它所在的分頁，
    // running 表示寫入時它有任務在跑；其他分頁據此詢問該實例是否仍在執行。
    function buildStorageMeta({ revision, writerId, tabId = null, running = false, now }) {
        return {
            revision: String(revision || ''),
            writerId: String(writerId || ''),
            tabId: Number.isInteger(tabId) ? tabId : null,
            running: running === true,
            updatedAt: Number.isFinite(now) ? now : Date.now()
        };
    }

    // 讀回 meta：格式不符視為沒有 meta（revision 為 null）。
    function normalizeStorageMeta(raw) {
        if (!isPlainObject(raw) || typeof raw.revision !== 'string' || !raw.revision) {
            return null;
        }
        return {
            revision: raw.revision,
            writerId: typeof raw.writerId === 'string' ? raw.writerId : '',
            tabId: Number.isInteger(raw.tabId) ? raw.tabId : null,
            running: raw.running === true,
            updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
        };
    }

    function buildExportPayload({ history, compaction, selectedText, host, now }) {
        const timestamp = Number.isFinite(now) ? now : Date.now();
        return {
            format: EXPORT_FORMAT,
            version: FORMAT_VERSION,
            exportedAt: new Date(timestamp).toISOString(),
            host: String(host || ''),
            ...serializeConversation({ history, compaction, selectedText })
        };
    }

    function buildExportFileName(host, now) {
        const timestamp = new Date(Number.isFinite(now) ? now : Date.now())
            .toISOString()
            .replace(/[:.]/g, '-')
            .slice(0, 19);
        const safeHost = String(host || 'page').replace(/[^A-Za-z0-9.-]+/g, '_').replace(/^[._]+|[._]+$/g, '') || 'page';
        return `askpage-conversation-${safeHost}-${timestamp}.json`;
    }

    function isValidModelTurnBlock(item) {
        if (!isPlainObject(item) || typeof item.type !== 'string') {
            return false;
        }
        if (item.type === 'image_url') {
            return isPlainObject(item.image_url) && typeof item.image_url.url === 'string';
        }
        return true;
    }

    // 驗證一筆 turn 並轉成可直接放回 conversationHistory 的物件；任何欄位型別不符就回傳 null。
    function normalizeTurn(raw, sanitizeHtml, markImported = false) {
        if (!isPlainObject(raw) || (raw.role !== 'user' && raw.role !== 'assistant')) {
            return null;
        }
        if (typeof raw.content !== 'string') {
            return null;
        }
        const optionalStrings = ['displayContent', 'renderedHtml', 'extraClassName', 'screenshotDataUrl', 'toolSummary'];
        if (optionalStrings.some((field) => raw[field] !== undefined && typeof raw[field] !== 'string')) {
            return null;
        }
        const optionalBooleans = ['includeInModelContext', 'hiddenFromUi', 'suppressCopyButton', 'isSteer', 'imported'];
        if (optionalBooleans.some((field) => raw[field] !== undefined && typeof raw[field] !== 'boolean')) {
            return null;
        }
        const optionalArrays = ['inputImageDataUrls', 'geminiSteps', 'anthropicBlocks'];
        if (optionalArrays.some((field) => raw[field] !== undefined && !Array.isArray(raw[field]))) {
            return null;
        }

        const renderedHtml = raw.renderedHtml ? String(sanitizeHtml(raw.renderedHtml) || '') : '';
        const turn = {
            role: raw.role,
            content: raw.content,
            displayContent: raw.displayContent ?? raw.content,
            renderedHtml,
            includeInModelContext: raw.includeInModelContext !== false,
            hiddenFromUi: raw.hiddenFromUi === true,
            suppressCopyButton: raw.suppressCopyButton === true,
            extraClassName: normalizeClassName(raw.extraClassName),
            screenshotDataUrl: isImageDataUrl(raw.screenshotDataUrl) ? raw.screenshotDataUrl : '',
            inputImageDataUrls: (raw.inputImageDataUrls || []).filter(isImageDataUrl).slice(0, MAX_INPUT_IMAGES)
        };
        if (raw.isSteer === true) {
            turn.isSteer = true;
        }
        // 匯入的訊息即使存回 storage 也維持標記：重繪時不綁定斜線指令等互動元素。
        if (raw.imported === true || markImported) {
            turn.imported = true;
        }
        for (const field of ['geminiSteps', 'anthropicBlocks']) {
            if (raw[field]) {
                const cloned = cloneJson(raw[field]);
                if (!Array.isArray(cloned)) {
                    return null;
                }
                // 送給模型的回合資料：每個元素都必須是帶字串 type 的物件，image_url 的 url 必須是字串，
                // 否則追問時組裝請求會拋出例外。不合格時只捨棄這個欄位（追問時改用 content 文字），不讓整段對話無法還原。
                if (cloned.every(isValidModelTurnBlock)) {
                    turn[field] = cloned;
                }
            }
        }
        if (raw.toolSummary) {
            turn.toolSummary = raw.toolSummary;
        }
        return turn;
    }

    // 驗證 storage 快照或匯出檔，回傳 { ok, history, compaction, selectedText, interrupted } 或 { ok: false, reason }。
    // requireExportFormat 用於匯入：必須是本擴充功能匯出的檔案。
    function normalizeConversation(raw, { sanitizeHtml, requireExportFormat = false } = {}) {
        if (typeof sanitizeHtml !== 'function') {
            throw new TypeError('sanitizeHtml is required');
        }
        if (!isPlainObject(raw)) {
            return { ok: false, reason: 'invalid-format' };
        }
        if (requireExportFormat && raw.format !== EXPORT_FORMAT) {
            return { ok: false, reason: 'invalid-format' };
        }
        if (!Number.isInteger(raw.version) || raw.version < 1) {
            return { ok: false, reason: 'invalid-format' };
        }
        if (raw.version > FORMAT_VERSION) {
            return { ok: false, reason: 'unsupported-version' };
        }
        if (!Array.isArray(raw.history)) {
            return { ok: false, reason: 'invalid-format' };
        }
        if (raw.selectedText !== undefined && typeof raw.selectedText !== 'string') {
            return { ok: false, reason: 'invalid-format' };
        }

        const history = [];
        for (const rawTurn of raw.history) {
            const turn = normalizeTurn(rawTurn, sanitizeHtml, requireExportFormat);
            if (!turn) {
                return { ok: false, reason: 'invalid-turn' };
            }
            history.push(turn);
        }

        return {
            ok: true,
            history,
            compaction: serializeCompaction(raw.compaction, history.length),
            selectedText: raw.selectedText || '',
            // 匯入檔不帶任務狀態；只有 storage 快照才會標記中斷。
            interrupted: !requireExportFormat && raw.interrupted === true
        };
    }

    // 重新整理時任務被中斷：存檔中的工具列停在 pending、軌跡群組停在 running。
    // 還原時沒有任何任務在跑，改成已停止／已完成，避免一直轉圈。
    function settleInterruptedTraceHtml(html) {
        return String(html || '')
            .replace(/\bdata-state="pending"/g, 'data-state="stopped"')
            .replace(/\bdata-state="running"/g, 'data-state="done"');
    }

    function parseImportText(text, options) {
        let raw;
        try {
            raw = JSON.parse(String(text || ''));
        } catch {
            return { ok: false, reason: 'invalid-json' };
        }
        return normalizeConversation(raw, { ...options, requireExportFormat: true });
    }

    const AskPageConversationPersistence = Object.freeze({
        STORAGE_KEY_PREFIX,
        META_KEY_PREFIX,
        EXPORT_FORMAT,
        FORMAT_VERSION,
        FORBIDDEN_HTML_ATTRIBUTES,
        getConversationHost,
        getStorageKey,
        getMetaKey,
        isConversationStorageKey,
        serializeConversation,
        buildStorageSnapshot,
        buildStorageMeta,
        normalizeStorageMeta,
        buildExportPayload,
        buildExportFileName,
        normalizeConversation,
        settleInterruptedTraceHtml,
        parseImportText
    });

    if (root) {
        root.AskPageConversationPersistence = AskPageConversationPersistence;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = AskPageConversationPersistence;
    }

})(typeof globalThis !== 'undefined' ? globalThis : null);

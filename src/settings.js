/* global AskPageAgentGlow, AskPageAgentCursor */
// AES-256-GCM encryption functions (reused from popup.js)
async function generateEncryptionKey() {
    const key = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
    );
    return key;
}

async function encryptApiKey(apiKey, key) {
    const encoder = new TextEncoder();
    const data = encoder.encode(apiKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));

    const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        data
    );

    return {
        encrypted: Array.from(new Uint8Array(encrypted)),
        iv: Array.from(iv)
    };
}

async function decryptApiKey(encryptedData, key) {
    const encrypted = new Uint8Array(encryptedData.encrypted);
    const iv = new Uint8Array(encryptedData.iv);

    const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv },
        key,
        encrypted
    );

    const decoder = new TextDecoder();
    return decoder.decode(decrypted);
}

function normalizeModelIdentifier(model = '') {
    return String(model || '')
        .trim()
        .toLowerCase()
        .replace(/-\d{4}-\d{2}-\d{2}$/, '');
}

function isGpt5FamilyModel(model = '') {
    const normalized = normalizeModelIdentifier(model);
    return normalized.startsWith('gpt-5') || normalized.includes('gpt-5');
}

function isGpt41FamilyModel(model = '') {
    const normalized = normalizeModelIdentifier(model);
    return normalized.startsWith('gpt-4.1') || normalized.includes('gpt-4.1');
}

function shouldUseResponsesApi(model = '') {
    return isGpt5FamilyModel(model) || isGpt41FamilyModel(model);
}

function getAzureResponsesApiVersion(apiVersion = '') {
    const normalizedVersion = String(apiVersion || '').trim().toLowerCase();
    if (normalizedVersion === 'preview' || normalizedVersion === 'v1') {
        return normalizedVersion;
    }
    return 'preview';
}


async function getOrCreateEncryptionKey() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['ENCRYPTION_KEY'], async (result) => {
            if (result.ENCRYPTION_KEY) {
                const key = await crypto.subtle.importKey(
                    'jwk',
                    result.ENCRYPTION_KEY,
                    { name: 'AES-GCM', length: 256 },
                    true,
                    ['encrypt', 'decrypt']
                );
                resolve(key);
            } else {
                const key = await generateEncryptionKey();
                const exportedKey = await crypto.subtle.exportKey('jwk', key);
                chrome.storage.local.set({ 'ENCRYPTION_KEY': exportedKey }, () => {
                    resolve(key);
                });
            }
        });
    });
}

function t(key, substitutions) {
    const i18n = typeof window !== 'undefined' ? window.AskPageI18n : null;
    if (i18n?.t) {
        return i18n.t(key, substitutions);
    }

    return String(key || '').replace(/\$([A-Za-z][A-Za-z0-9_]*)\$/g, (match, name) => {
        const value = substitutions?.[name];
        return value === undefined || value === null ? match : String(value);
    });
}

function validateEndpointOrThrow(endpoint) {
    if (typeof AskPageEndpoint === 'undefined' || typeof AskPageEndpoint.validateEndpoint !== 'function') {
        throw new Error(t('apiEndpointInvalid'));
    }

    const result = AskPageEndpoint.validateEndpoint(endpoint);
    if (!result.ok) {
        throw new Error(t(result.messageKey));
    }

    return result.normalized;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

const PROVIDER_LABEL_KEYS = Object.freeze({
    gemini: 'providerGemini',
    openai: 'providerOpenAI',
    azure: 'providerAzure',
    anthropic: 'providerAnthropic',
    deepseek: 'providerDeepSeek',
    openrouter: 'providerOpenRouter',
    groq: 'providerGroq',
    mistral: 'providerMistral',
    meta: 'providerMeta',
    ollama: 'providerOllamaLocal',
    'ollama-cloud': 'providerOllamaCloud',
    'openai-compatible': 'providerOpenAICompatible'
});
const PROVIDER_DEFAULT_NAMES = Object.freeze({
    gemini: 'Google Gemini',
    openai: 'OpenAI',
    azure: 'Azure OpenAI',
    anthropic: 'Anthropic Claude',
    deepseek: 'DeepSeek',
    openrouter: 'OpenRouter',
    groq: 'Groq',
    mistral: 'Mistral AI',
    meta: 'Meta AI',
    ollama: 'Ollama (Local)',
    'ollama-cloud': 'Ollama Cloud',
    'openai-compatible': 'OpenAI Compatible'
});

function getProviderTypeLabel(type) {
    return t(PROVIDER_LABEL_KEYS[type] || 'providerOpenAICompatible');
}

function getProviderDefaultName(type) {
    return PROVIDER_DEFAULT_NAMES[type] || getProviderTypeLabel(type);
}

function getProviderDisplayName(provider) {
    const typeLabel = getProviderTypeLabel(provider?.type);
    const providerName = String(provider?.name || '').trim();
    return !providerName || providerName === getProviderDefaultName(provider?.type)
        ? typeLabel
        : providerName;
}

// 設定頁清單依顯示名稱升冪排列；只排序副本，不改動儲存的 PROVIDERS 順序。
function sortProvidersByDisplayName(providerList) {
    return [...providerList].sort((a, b) => getProviderDisplayName(a)
        .localeCompare(getProviderDisplayName(b), undefined, { numeric: true, sensitivity: 'base' }));
}

const modelIdCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

function sortModelIdsDescending(models) {
    return [...new Set(models)].sort((a, b) => modelIdCollator.compare(b, a));
}

function isGeminiChatModel(entry) {
    const id = entry?.name?.replace(/^models\//, '');
    if (!id || /^(lyria-|antigravity-|nano-banana)/i.test(id)) {
        return false;
    }
    if (/-(transcribe|computer-use|tts|omni|image|nano-banana|robotics)/i.test(id)) {
        return false;
    }
    const methods = entry.supportedGenerationMethods;
    return !Array.isArray(methods) || methods.includes('generateContent') || methods.includes('createInteraction');
}

const GEMINI_KEY_TIERS_STORAGE = 'GEMINI_KEY_TIERS';
const GEMINI_INTERACTIONS_PROBE_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_INTERACTIONS_API_REVISION = '2026-05-20';
const GEMINI_TIER_PROBE_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FREE_TIER_PATTERN = /free[_-\s]?tier/i;
const inFlightGeminiTierProbes = new Map();

function isGeminiFreeTierErrorText(text = '') {
    return GEMINI_FREE_TIER_PATTERN.test(String(text || ''));
}

function classifyGeminiTierProbeResponse(status, bodyText = '') {
    const numericStatus = Number(status || 0);
    if (numericStatus >= 200 && numericStatus < 300) {
        return 'paid';
    }
    if ((numericStatus === 429 || numericStatus === 403 || numericStatus === 400) && isGeminiFreeTierErrorText(bodyText)) {
        return 'free';
    }
    return 'unknown';
}

async function hashGeminiApiKey(apiKey = '') {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed || typeof crypto === 'undefined' || !crypto?.subtle?.digest) {
        return '';
    }
    const data = new TextEncoder().encode(trimmed);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
}

async function getCachedGeminiApiKeyTier(apiKey = '') {
    const fingerprint = await hashGeminiApiKey(apiKey);
    if (!fingerprint || typeof chrome === 'undefined' || !chrome?.storage?.local?.get) {
        return 'unknown';
    }
    const result = await chrome.storage.local.get([GEMINI_KEY_TIERS_STORAGE]);
    const tiers = result?.[GEMINI_KEY_TIERS_STORAGE];
    const cached = tiers && typeof tiers === 'object' && Object.prototype.hasOwnProperty.call(tiers, fingerprint)
        ? tiers[fingerprint]
        : '';
    return cached === 'free' || cached === 'paid' ? cached : 'unknown';
}

async function setCachedGeminiApiKeyTier(apiKey = '', tier = '') {
    if (tier !== 'free' && tier !== 'paid') {
        return;
    }
    const fingerprint = await hashGeminiApiKey(apiKey);
    if (!fingerprint || typeof chrome === 'undefined' || !chrome?.storage?.local?.get || !chrome?.storage?.local?.set) {
        return;
    }
    const result = await chrome.storage.local.get([GEMINI_KEY_TIERS_STORAGE]);
    const existing = result?.[GEMINI_KEY_TIERS_STORAGE];
    const nextTiers = existing && typeof existing === 'object' && !Array.isArray(existing)
        ? { ...existing }
        : {};
    if (Object.prototype.hasOwnProperty.call(nextTiers, fingerprint) && nextTiers[fingerprint] === tier) {
        return;
    }
    nextTiers[fingerprint] = tier;
    await chrome.storage.local.set({ [GEMINI_KEY_TIERS_STORAGE]: nextTiers });
}

async function saveDiscoveredModelContextWindows(providerType = '', rawModels = []) {
    const compactor = typeof globalThis !== 'undefined' ? globalThis.AskPageContextCompaction : null;
    if (!compactor || !Array.isArray(rawModels) || !rawModels.length) {
        return;
    }
    if (typeof chrome === 'undefined' || !chrome?.storage?.local?.get || !chrome?.storage?.local?.set) {
        return;
    }

    const discovered = {};
    for (const entry of rawModels) {
        if (!entry || typeof entry !== 'object') {
            continue;
        }
        const rawModelName = entry.id || entry.name || '';
        const cacheKey = compactor.buildContextWindowCacheKey(providerType, rawModelName);
        const contextWindow = compactor.extractContextWindowFromModelEntry(providerType, entry);
        if (cacheKey && contextWindow) {
            discovered[cacheKey] = contextWindow;
        }
    }

    if (!Object.keys(discovered).length) {
        return;
    }

    try {
        const storageKey = compactor.MODEL_CONTEXT_WINDOWS_STORAGE;
        const result = await chrome.storage.local.get([storageKey]);
        const existing = result?.[storageKey];
        const nextLimits = existing && typeof existing === 'object' && !Array.isArray(existing)
            ? { ...existing, ...discovered }
            : discovered;
        await chrome.storage.local.set({ [storageKey]: nextLimits });
    } catch (storageError) {
        console.warn('[AskPage] Failed to cache model context windows:', storageError);
    }
}

async function probeGeminiApiKeyTier(apiKey = '', options = {}) {
    const { forceRefresh = false, fetchImpl = typeof fetch === 'function' ? fetch : null } = options;
    const trimmed = String(apiKey || '').trim();
    if (!trimmed || !fetchImpl) {
        return 'unknown';
    }
    if (!forceRefresh) {
        const cachedTier = await getCachedGeminiApiKeyTier(trimmed);
        if (cachedTier === 'free' || cachedTier === 'paid') {
            return cachedTier;
        }
    }
    const fingerprint = await hashGeminiApiKey(trimmed);
    const inflightKey = `${forceRefresh ? 'refresh' : 'cache'}:${fingerprint || trimmed}`;
    if (inFlightGeminiTierProbes.has(inflightKey)) {
        return inFlightGeminiTierProbes.get(inflightKey);
    }
    const probePromise = (async () => {
        try {
            const response = await fetchImpl(GEMINI_INTERACTIONS_PROBE_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': trimmed,
                    'Api-Revision': GEMINI_INTERACTIONS_API_REVISION
                },
                body: JSON.stringify({
                    model: GEMINI_TIER_PROBE_MODEL,
                    store: false,
                    input: 'OK',
                    tools: [{ type: 'google_search' }],
                    generation_config: {
                        thinking_level: 'minimal',
                        max_output_tokens: 1
                    }
                })
            });
            let bodyText = '';
            if (!response.ok) {
                try {
                    bodyText = await response.text();
                } catch (_) {
                    bodyText = '';
                }
            }
            const tier = classifyGeminiTierProbeResponse(response.status, bodyText);
            if (tier === 'free' || tier === 'paid') {
                await setCachedGeminiApiKeyTier(trimmed, tier);
            }
            return tier;
        } catch (_) {
            return 'unknown';
        } finally {
            inFlightGeminiTierProbes.delete(inflightKey);
        }
    })();
    inFlightGeminiTierProbes.set(inflightKey, probePromise);
    return probePromise;
}

// DOM elements - 將在 DOMContentLoaded 中初始化
let resetButton, exportButton, importButton, importFileInput, statusDiv, appVersionSpan;
let localePreferenceSelect;
let commandsList, addCommandBtn, commandModal, modalTitle, modalCommandName, modalCommandPrompt;
let modalCommandModeAgent, modalCommandModeInquiry, modalCommandModeUnspecified, modalCommandScreenshotEnabled, modalCommandShowVariableLabels, modalCommandAutoSubmit;
let modalSave, modalCancel, modalCommandNameError, modalCommandPromptError;
let modalSkillDescription, modalSkillDescriptionError;
let modalSkillUrlPrefix, modalSkillUrlPrefixError;
let modalSkillInvocationAuto, modalSkillInvocationExplicit, modalSkillInstructionsWarning;
let importSkillBtn, importSkillFileInput;
let customSystemPromptTextarea, customSystemPromptCount;
let agentAutoMinimizeCheckbox;
let agentGlowEffectEnabledCheckbox;
let toolCallMaxRoundsInput, readPageDefaultMaxCharsInput, toolResultMaxCharsInput;
let autoCompactionEnabledCheckbox, autoCompactionThresholdPercentInput, autoCompactionMaxTriggerTokensInput;
let agentContextFormatSelect, agentSnapshotTokenBudgetInput;

// Multi-provider UI elements
let providersList, addProviderBtn, providerModal, providerModalTitle, modalProviderName, modalProviderType;
let modalProviderCancel, modalProviderSave, modalProviderTest, modalProviderTestResult;
let modalGeminiFields, modalOpenaiFields, modalAzureFields, modalOpenaiCompatibleFields;
let modalAnthropicFields, modalDeepseekFields, modalOpenrouterFields, modalGroqFields, modalMistralFields, modalMetaFields, modalOllamaFields, modalOllamaCloudFields;
let modalGeminiApiKey, modalOpenaiApiKey, modalAzureApiKey, modalAzureEndpoint, modalAzureDeployment, modalAzureApiVersion;
let modalOpenaiCompatibleEndpoint, modalOpenaiCompatibleApiKey, modalOpenaiCompatibleModel;
let modalOpenaiCompatibleModelInputGroup, modalOpenaiCompatibleModelsListGroup, modalOpenaiCompatibleModelsList;
let modalAnthropicApiKey, modalDeepseekApiKey, modalOpenrouterApiKey, modalGroqApiKey, modalMistralApiKey, modalMetaApiKey, modalOllamaCloudApiKey;
let modalOllamaEndpoint, modalOllamaModel;
let modalGeminiModelsList, modalOpenaiModelsList;
let modalGeminiGoogleSearch, modalGeminiGoogleSearchWarning;
let modalAnthropicWebSearch;
let modalOllamaCloudWebSearch;
let modalAnthropicModelsList, modalDeepseekModelsList, modalOpenrouterModelsList, modalGroqModelsList, modalMistralModelsList, modalMetaModelsList, modalOllamaCloudModelsList;
let currentEditingProvider = null;
let providers = [];
let activeProviderId = '';
let activeModel = '';

// Storage keys
const CUSTOM_COMMANDS_STORAGE = 'CUSTOM_COMMANDS';
const ASKPAGE_SKILLS_STORAGE = 'ASKPAGE_SKILLS';
const CUSTOM_COMMAND_USAGE_STORAGE = 'CUSTOM_COMMAND_USAGE';
const CUSTOM_SUMMARY_ENABLED_STORAGE = 'CUSTOM_SUMMARY_ENABLED';
const CUSTOM_SUMMARY_PROMPT_STORAGE = 'CUSTOM_SUMMARY_PROMPT';
const CUSTOM_SUMMARY_SHOW_VARIABLE_LABELS_STORAGE = 'CUSTOM_SUMMARY_SHOW_VARIABLE_LABELS';
const CUSTOM_SUMMARY_AUTO_SUBMIT_STORAGE = 'CUSTOM_SUMMARY_AUTO_SUBMIT';
const CUSTOM_SYSTEM_PROMPT_STORAGE = 'CUSTOM_SYSTEM_PROMPT';
const LAST_ACTIVE_TAB_STORAGE = 'LAST_ACTIVE_TAB';
const PENDING_OPTIONS_TAB_STORAGE = 'PENDING_OPTIONS_TAB';
const TOOL_CALL_MAX_ROUNDS_STORAGE = 'TOOL_CALL_MAX_ROUNDS';
const DEFAULT_TOOL_CALL_MAX_ROUNDS = 50;
const AGENT_AUTO_MINIMIZE_STORAGE = 'AGENT_AUTO_MINIMIZE';
const AGENT_GLOW_EFFECT_ENABLED_STORAGE = 'AGENT_GLOW_EFFECT_ENABLED';
const AGENT_CONTEXT_FORMAT_STORAGE = 'AGENT_CONTEXT_FORMAT';
const AGENT_SNAPSHOT_TOKEN_BUDGET_STORAGE = 'AGENT_SNAPSHOT_TOKEN_BUDGET';
const DEFAULT_AGENT_SNAPSHOT_TOKEN_BUDGET = 8000;
const MIN_AGENT_SNAPSHOT_TOKEN_BUDGET = 2000;
const MAX_AGENT_SNAPSHOT_TOKEN_BUDGET = 60000;
const READ_PAGE_DEFAULT_MAX_CHARS_STORAGE = 'READ_PAGE_DEFAULT_MAX_CHARS';
const DEFAULT_READ_PAGE_MAX_CHARS = 12000;
const MIN_READ_PAGE_MAX_CHARS = 200;
const MAX_READ_PAGE_MAX_CHARS = 60000;
const TOOL_RESULT_MAX_CHARS_STORAGE = 'TOOL_RESULT_MAX_CHARS';
const DEFAULT_TOOL_RESULT_MAX_CHARS = 6000;
const MIN_TOOL_RESULT_MAX_CHARS = 1000;
const MAX_TOOL_RESULT_MAX_CHARS = 200000;
const AUTO_COMPACTION_ENABLED_STORAGE = (typeof AskPageContextCompaction !== 'undefined' && AskPageContextCompaction.AUTO_COMPACTION_ENABLED_STORAGE)
    || 'AUTO_COMPACTION_ENABLED';
const AUTO_COMPACTION_THRESHOLD_PERCENT_STORAGE = (typeof AskPageContextCompaction !== 'undefined' && AskPageContextCompaction.AUTO_COMPACTION_THRESHOLD_PERCENT_STORAGE)
    || 'AUTO_COMPACTION_THRESHOLD_PERCENT';
const AUTO_COMPACTION_MAX_TRIGGER_TOKENS_STORAGE = (typeof AskPageContextCompaction !== 'undefined' && AskPageContextCompaction.AUTO_COMPACTION_MAX_TRIGGER_TOKENS_STORAGE)
    || 'AUTO_COMPACTION_MAX_TRIGGER_TOKENS';
const DEFAULT_AUTO_COMPACTION_THRESHOLD_PERCENT = 80;
const MIN_AUTO_COMPACTION_THRESHOLD_PERCENT = 50;
const MAX_AUTO_COMPACTION_THRESHOLD_PERCENT = 95;
const MIN_AUTO_COMPACTION_MAX_TRIGGER_TOKENS = 8000;
const MAX_AUTO_COMPACTION_MAX_TRIGGER_TOKENS = 2000000;

function normalizeToolCallMaxRounds(value) {
    const numericValue = Number(value);
    return Number.isSafeInteger(numericValue) && numericValue > 0 ? numericValue : DEFAULT_TOOL_CALL_MAX_ROUNDS;
}

function normalizeAgentSnapshotTokenBudget(value) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
        return DEFAULT_AGENT_SNAPSHOT_TOKEN_BUDGET;
    }
    return Math.max(MIN_AGENT_SNAPSHOT_TOKEN_BUDGET, Math.min(MAX_AGENT_SNAPSHOT_TOKEN_BUDGET, Math.round(numericValue)));
}

function normalizeBoundedIntegerSetting(value, defaultValue, min, max) {
    if (value === undefined || value === null || value === '') {
        return defaultValue;
    }
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
        return defaultValue;
    }
    return Math.max(min, Math.min(max, Math.round(numericValue)));
}

function normalizeReadPageDefaultMaxChars(value) {
    return normalizeBoundedIntegerSetting(value, DEFAULT_READ_PAGE_MAX_CHARS, MIN_READ_PAGE_MAX_CHARS, MAX_READ_PAGE_MAX_CHARS);
}

function normalizeToolResultMaxChars(value) {
    return normalizeBoundedIntegerSetting(value, DEFAULT_TOOL_RESULT_MAX_CHARS, MIN_TOOL_RESULT_MAX_CHARS, MAX_TOOL_RESULT_MAX_CHARS);
}

function normalizeAutoCompactionEnabled(value) {
    if (typeof AskPageContextCompaction !== 'undefined' && typeof AskPageContextCompaction.normalizeAutoCompactionEnabled === 'function') {
        return AskPageContextCompaction.normalizeAutoCompactionEnabled(value);
    }
    return value !== false;
}

function normalizeAutoCompactionThresholdPercent(value) {
    if (typeof AskPageContextCompaction !== 'undefined' && typeof AskPageContextCompaction.normalizeAutoCompactionThresholdPercent === 'function') {
        return AskPageContextCompaction.normalizeAutoCompactionThresholdPercent(value);
    }
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
        return DEFAULT_AUTO_COMPACTION_THRESHOLD_PERCENT;
    }
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
        return DEFAULT_AUTO_COMPACTION_THRESHOLD_PERCENT;
    }
    return Math.max(
        MIN_AUTO_COMPACTION_THRESHOLD_PERCENT,
        Math.min(MAX_AUTO_COMPACTION_THRESHOLD_PERCENT, Math.round(numericValue))
    );
}

function normalizeAutoCompactionMaxTriggerTokens(value) {
    if (typeof AskPageContextCompaction !== 'undefined' && typeof AskPageContextCompaction.normalizeAutoCompactionMaxTriggerTokens === 'function') {
        return AskPageContextCompaction.normalizeAutoCompactionMaxTriggerTokens(value);
    }
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
        return null;
    }
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
        return null;
    }
    return Math.max(
        MIN_AUTO_COMPACTION_MAX_TRIGGER_TOKENS,
        Math.min(MAX_AUTO_COMPACTION_MAX_TRIGGER_TOKENS, Math.round(numericValue))
    );
}

function syncAutoCompactionInputsDisabled() {
    const disabled = Boolean(autoCompactionEnabledCheckbox && !autoCompactionEnabledCheckbox.checked);
    if (autoCompactionThresholdPercentInput) {
        autoCompactionThresholdPercentInput.disabled = disabled;
    }
    if (autoCompactionMaxTriggerTokensInput) {
        autoCompactionMaxTriggerTokensInput.disabled = disabled;
    }
}

const CUSTOM_COMMAND_MODE_AGENT = 'agent';
const CUSTOM_COMMAND_MODE_INQUIRY = 'inquiry';
const CUSTOM_COMMAND_MODE_UNSPECIFIED = 'unspecified';
const DEFAULT_CUSTOM_COMMAND_MODE = CUSTOM_COMMAND_MODE_UNSPECIFIED;
const CUSTOM_COMMAND_PREVIEW_LENGTH = 50;

// 內建技能：不進 ASKPAGE_SKILLS、不可刪除；/clear 沒有停用開關，/summary 可停用
const BUILT_IN_COMMANDS = [
    { cmd: '/clear', descKey: 'commandClearHistory', builtin: true },
    { cmd: '/summary', descKey: 'commandSummaryPage', builtin: true, editable: true, toggleable: true, enabled: true },
    { cmd: '/learn', descKey: 'commandLearnSkills', builtin: true }
];

const SKILL_COMMAND_ERROR_KEYS = {
    'required': 'commandNameRequired',
    'missing-slash': 'commandNameInvalid',
    'too-long': 'commandNameTooLong',
    'invalid': 'commandNameInvalid',
    'reserved': 'commandNameBuiltinDuplicate'
};
const SKILL_DESCRIPTION_ERROR_KEYS = {
    'required': 'skillDescriptionRequired',
    'too-long': 'skillDescriptionTooLong'
};
const SKILL_URL_PREFIX_ERROR_KEYS = {
    'too-long': 'skillUrlPrefixTooLong',
    'invalid': 'skillUrlPrefixInvalid'
};

// 技能編輯表單驗證：回傳各欄位的 locale key，空字串代表合法。
// 技能名稱欄位不需要輸入 /（輸入了也接受）；editingName 為正在編輯的技能 name，比對重複時排除自己。
function getSkillFieldErrors(fields, skills, editingName = '') {
    const others = (Array.isArray(skills) ? skills : []).filter((skill) => skill.name !== editingName);
    const command = AskPageSkills.normalizeSkillCommand(fields.command);
    const errors = { command: '', description: '', urlPrefix: '' };

    const commandError = AskPageSkills.validateSkillCommand(command);
    if (commandError) {
        errors.command = SKILL_COMMAND_ERROR_KEYS[commandError];
    } else if (others.some((skill) => skill.command === command)) {
        errors.command = 'commandNameCustomDuplicate';
    }

    const descriptionError = AskPageSkills.validateSkillDescription(fields.description);
    if (descriptionError) {
        errors.description = SKILL_DESCRIPTION_ERROR_KEYS[descriptionError];
    }

    const urlPrefixError = AskPageSkills.validateSkillUrlPrefix(fields.urlPrefix);
    if (urlPrefixError) {
        errors.urlPrefix = SKILL_URL_PREFIX_ERROR_KEYS[urlPrefixError];
    }
    return errors;
}

// 啟用開關只改這一筆的 enabled。
function setSkillEnabled(skills, name, enabled) {
    return skills.map((skill) => (skill.name === name ? { ...skill, enabled: enabled === true } : skill));
}

const PREDEFINED_MODELS = {
    gemini: [
        'gemini-4-carbon',
        'gemini-4-argon',
        'gemini-4-helium',
        'gemini-4-hydrogen',
        'gemini-4-neon',
        'gemini-3.8-flash',
        'gemini-3.6-flash',
        'gemini-3.5-flash-lite',
        'gemini-3.1-pro-preview',
        'gemini-3.1-flash-lite',
        'gemini-2.5-pro',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-flash-lite-latest',
        'gemma-4-31b-it',
        'gemma-4-26b-a4b-it'
    ],
    openai: [
        'gpt-6-astra',
        'gpt-6-sol',
        'gpt-6-luna',
        'gpt-5.6-sol',
        'gpt-5.6-terra',
        'gpt-5.6-luna',
        'gpt-4o',
        'gpt-4o-mini',
        'gpt-4.1',
        'gpt-4.1-mini'
    ],
    anthropic: [
        'claude-haiku-5-5',
        'claude-sonnet-5-5',
        'claude-opus-5-5',
        'claude-fable-5-1'
    ],
    deepseek: [
        'deepseek-flash',
        'deepseek-v4-pro'
    ],
    openrouter: [
        'openai/gpt-6.1-sol',
        'openai/gpt-6-luna',
        'openai/gpt-6-sol',
        'openai/gpt-6-astra',
        'qwen/qwen3.8-flash',
        'qwen/qwen3.8-27b',
        'z-ai/glm-5.3-flashx',
        'z-ai/glm-5.3',
        'deepseek/deepseek-v4.1-flash-1017',
        'deepseek/deepseek-v4.1-flash'
    ],
    groq: [
        'qwen/qwen3.8-27b',
        'openai/gpt-oss-120b'
    ],
    mistral: [
        'mistral-large-latest',
        'mistral-medium-latest',
        'mistral-small-latest',
        'codestral-latest',
        'devstral-latest'
    ],
    meta: [
        'muse-spark-1.3-contributor',
        'muse-spark-1.3',
        'muse-spark-1.2-contributor',
        'muse-spark-1.2',
        'muse-spark-1.1'
    ],
    'ollama-cloud': [
        'deepseek-v4.1-flash:1214',
        'deepseek-v4.1-flash:1017',
        'deepseek-v4-pro',
        'glm-5.4',
        'mimo-v2.6-pro',
        'mimo-v2.6-flash',
        'muse-spark-open',
        'minimax-m3.1-flash',
        'minimax-m3',
        'kimi-k3',
        'gemma4:31b',
        'inkling-2-small'
    ]
};

// Current edit state
let currentEditingCommand = null;
let skills = [];
let statusMessageSource = null;

// Load the saved settings when the page loads
document.addEventListener('DOMContentLoaded', async () => {
    await window.AskPageI18n?.ready;
    window.AskPageI18n?.observe(document);

    // 標記設定頁已被開啟過，供 background.js 判斷圖示點擊行為
    chrome.storage.local.set({ 'SETTINGS_OPENED': true });

    // 初始化 DOM 元素
    providersList = document.getElementById('providersList');
    addProviderBtn = document.getElementById('addProvider');
    providerModal = document.getElementById('providerModal');
    providerModalTitle = document.getElementById('providerModalTitle');
    modalProviderName = document.getElementById('modalProviderName');
    modalProviderType = document.getElementById('modalProviderType');
    modalProviderCancel = document.getElementById('modalProviderCancel');
    modalProviderSave = document.getElementById('modalProviderSave');
    modalProviderTest = document.getElementById('modalProviderTest');
    modalProviderTestResult = document.getElementById('modalProviderTestResult');

    modalGeminiFields = document.getElementById('modal-gemini-fields');
    modalOpenaiFields = document.getElementById('modal-openai-fields');
    modalAzureFields = document.getElementById('modal-azure-fields');
    modalOpenaiCompatibleFields = document.getElementById('modal-openai-compatible-fields');
    modalAnthropicFields = document.getElementById('modal-anthropic-fields');
    modalDeepseekFields = document.getElementById('modal-deepseek-fields');
    modalOpenrouterFields = document.getElementById('modal-openrouter-fields');
    modalGroqFields = document.getElementById('modal-groq-fields');
    modalMistralFields = document.getElementById('modal-mistral-fields');
    modalMetaFields = document.getElementById('modal-meta-fields');
    modalOllamaFields = document.getElementById('modal-ollama-fields');
    modalOllamaCloudFields = document.getElementById('modal-ollama-cloud-fields');

    modalGeminiApiKey = document.getElementById('modalGeminiApiKey');
    modalOpenaiApiKey = document.getElementById('modalOpenaiApiKey');
    modalAzureApiKey = document.getElementById('modalAzureApiKey');
    modalAzureEndpoint = document.getElementById('modalAzureEndpoint');
    modalAzureDeployment = document.getElementById('modalAzureDeployment');
    modalAzureApiVersion = document.getElementById('modalAzureApiVersion');

    modalOpenaiCompatibleEndpoint = document.getElementById('modalOpenaiCompatibleEndpoint');
    modalOpenaiCompatibleApiKey = document.getElementById('modalOpenaiCompatibleApiKey');
    modalOpenaiCompatibleModel = document.getElementById('modalOpenaiCompatibleModel');
    modalOpenaiCompatibleModelInputGroup = document.getElementById('modalOpenaiCompatibleModelInputGroup');
    modalOpenaiCompatibleModelsListGroup = document.getElementById('modalOpenaiCompatibleModelsListGroup');
    modalOpenaiCompatibleModelsList = document.getElementById('modalOpenaiCompatibleModelsList');

    modalAnthropicApiKey = document.getElementById('modalAnthropicApiKey');
    modalAnthropicWebSearch = document.getElementById('modalAnthropicWebSearch');
    modalDeepseekApiKey = document.getElementById('modalDeepseekApiKey');
    modalOpenrouterApiKey = document.getElementById('modalOpenrouterApiKey');
    modalGroqApiKey = document.getElementById('modalGroqApiKey');
    modalMistralApiKey = document.getElementById('modalMistralApiKey');
    modalMetaApiKey = document.getElementById('modalMetaApiKey');
    modalOllamaCloudApiKey = document.getElementById('modalOllamaCloudApiKey');

    modalOllamaEndpoint = document.getElementById('modalOllamaEndpoint');
    modalOllamaModel = document.getElementById('modalOllamaModel');

    modalGeminiModelsList = document.getElementById('modalGeminiModelsList');
    modalGeminiGoogleSearch = document.getElementById('modalGeminiGoogleSearch');
    modalGeminiGoogleSearchWarning = document.getElementById('modalGeminiGoogleSearchWarning');
    modalOllamaCloudWebSearch = document.getElementById('modalOllamaCloudWebSearch');
    modalOpenaiModelsList = document.getElementById('modalOpenaiModelsList');
    modalAnthropicModelsList = document.getElementById('modalAnthropicModelsList');
    modalDeepseekModelsList = document.getElementById('modalDeepseekModelsList');
    modalOpenrouterModelsList = document.getElementById('modalOpenrouterModelsList');
    modalGroqModelsList = document.getElementById('modalGroqModelsList');
    modalMistralModelsList = document.getElementById('modalMistralModelsList');
    modalMetaModelsList = document.getElementById('modalMetaModelsList');
    modalOllamaCloudModelsList = document.getElementById('modalOllamaCloudModelsList');

    resetButton = document.getElementById('reset');
    exportButton = document.getElementById('export');
    importButton = document.getElementById('import');
    importFileInput = document.getElementById('importFile');
    statusDiv = document.getElementById('status');
    appVersionSpan = document.getElementById('appVersion');
    localePreferenceSelect = document.getElementById('localePreference');

    // Display footer and version
    const manifest = chrome.runtime.getManifest();
    const footerPrefix = document.getElementById('footerPrefix');
    const footerSuffix = document.getElementById('footerSuffix');
    const renderFooter = () => {
        if (footerPrefix) {
            footerPrefix.textContent = t('footerPrefix');
        }
        if (footerSuffix) {
            footerSuffix.textContent = t('footerVersion', { version: manifest.version });
        }
        if (appVersionSpan) {
            appVersionSpan.textContent = '';
        }
    };
    renderFooter();

    commandsList = document.getElementById('commandsList');
    addCommandBtn = document.getElementById('addCommand');
    commandModal = document.getElementById('commandModal');
    modalTitle = document.getElementById('modalTitle');
    modalCommandName = document.getElementById('modalCommandName');
    modalCommandNameError = document.getElementById('modalCommandNameError');
    modalCommandPrompt = document.getElementById('modalCommandPrompt');
    modalCommandPromptError = document.getElementById('modalCommandPromptError');
    modalCommandModeAgent = document.getElementById('modalCommandModeAgent');
    modalCommandModeInquiry = document.getElementById('modalCommandModeInquiry');
    modalCommandModeUnspecified = document.getElementById('modalCommandModeUnspecified');
    modalCommandScreenshotEnabled = document.getElementById('modalCommandScreenshotEnabled');
    modalCommandShowVariableLabels = document.getElementById('modalCommandShowVariableLabels');
    modalCommandAutoSubmit = document.getElementById('modalCommandAutoSubmit');
    modalSkillDescription = document.getElementById('modalSkillDescription');
    modalSkillDescriptionError = document.getElementById('modalSkillDescriptionError');
    modalSkillUrlPrefix = document.getElementById('modalSkillUrlPrefix');
    modalSkillUrlPrefixError = document.getElementById('modalSkillUrlPrefixError');
    modalSkillInvocationAuto = document.getElementById('modalSkillInvocationAuto');
    modalSkillInvocationExplicit = document.getElementById('modalSkillInvocationExplicit');
    modalSkillInstructionsWarning = document.getElementById('modalSkillInstructionsWarning');
    importSkillBtn = document.getElementById('importSkill');
    importSkillFileInput = document.getElementById('importSkillFile');
    modalSave = document.getElementById('modalSave');
    modalCancel = document.getElementById('modalCancel');
    customSystemPromptTextarea = document.getElementById('customSystemPrompt');
    customSystemPromptCount = document.getElementById('customSystemPromptCount');
    toolCallMaxRoundsInput = document.getElementById('toolCallMaxRounds');
    readPageDefaultMaxCharsInput = document.getElementById('readPageDefaultMaxChars');
    toolResultMaxCharsInput = document.getElementById('toolResultMaxChars');
    autoCompactionEnabledCheckbox = document.getElementById('autoCompactionEnabled');
    autoCompactionThresholdPercentInput = document.getElementById('autoCompactionThresholdPercent');
    autoCompactionMaxTriggerTokensInput = document.getElementById('autoCompactionMaxTriggerTokens');
    agentAutoMinimizeCheckbox = document.getElementById('agentAutoMinimize');
    agentGlowEffectEnabledCheckbox = document.getElementById('agentGlowEffectEnabled');
    agentContextFormatSelect = document.getElementById('agentContextFormat');
    agentSnapshotTokenBudgetInput = document.getElementById('agentSnapshotTokenBudget');

    if (localePreferenceSelect) {
        localePreferenceSelect.value = window.AskPageI18n?.preference || 'auto';
        localePreferenceSelect.addEventListener('change', () => {
            window.AskPageI18n?.setLocalePreference(localePreferenceSelect.value);
        });
    }

    window.AskPageI18n?.onLocaleChanged?.(({ preference }) => {
        if (localePreferenceSelect) {
            localePreferenceSelect.value = preference;
        }
        renderFooter();
        updateCustomSystemPromptCount();
        if (statusMessageSource && statusDiv?.textContent) {
            statusDiv.textContent = t(statusMessageSource.key, statusMessageSource.substitutions);
        }
        if (commandsList) {
            renderCommands();
        }
        if (providersList) {
            renderProviders(activeProviderId, activeModel);
        }
        if (providerModalTitle && providerModal.style.display !== 'none') {
            providerModalTitle.textContent = currentEditingProvider ? t('editProviderTitle') : t('addProviderTitle');
        }
        if (modalTitle && commandModal.style.display !== 'none') {
            modalTitle.textContent = currentEditingCommand
                ? (currentEditingCommand.builtin ? t('editBuiltInCommand') : t('editCustomCommand'))
                : t('addCustomCommand');
        }
    });

    // Tab navigation
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabPanes = document.querySelectorAll('.tab-pane');

    // 切換到指定頁籤，回傳是否成功切換
    function activateTab(targetTab) {
        if (!targetTab) {
            return false;
        }

        const tabButton = document.querySelector(`.tab-btn[data-tab="${targetTab}"]`);
        if (!tabButton) {
            return false;
        }

        tabButton.click();
        return true;
    }

    // 取出外部要求的頁籤並立即清除，避免下次開啟時又被強制切換
    function consumePendingOptionsTab(pendingTab) {
        if (!pendingTab) {
            return '';
        }

        chrome.storage.local.remove(PENDING_OPTIONS_TAB_STORAGE);
        return pendingTab;
    }

    // Handle tab switching
    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const targetTab = button.dataset.tab;

            // Update tab buttons
            tabButtons.forEach(btn => btn.classList.remove('active'));
            button.classList.add('active');

            // Update tab panes
            tabPanes.forEach(pane => pane.classList.remove('active'));
            document.getElementById(`${targetTab}-tab`).classList.add('active');

            if (targetTab === 'commands') {
                scheduleSkillDescriptionToggleUpdate();
            }

            // Save active tab
            chrome.storage.local.set({ [LAST_ACTIVE_TAB_STORAGE]: targetTab });
        });
    });

    // Handle modal provider type switching
    modalProviderType.addEventListener('change', handleProviderTypeChange);

    // Modal event listeners
    addCommandBtn.addEventListener('click', () => openModal());
    modalCancel.addEventListener('click', closeModal);
    modalSave.addEventListener('click', saveCommand);
    modalCommandName.addEventListener('input', () => {
        validateCommandNameInput({ showEmptyError: true });
    });
    modalCommandPrompt.addEventListener('input', () => {
        validateCommandPromptInput({ showEmptyError: false });
        updateSkillInstructionsWarning();
        updateModalAutoSubmitState();
    });
    modalSkillDescription.addEventListener('input', () => {
        validateSkillDescriptionInput({ showEmptyError: false });
        updateSkillInstructionsWarning();
    });
    modalSkillUrlPrefix.addEventListener('input', () => {
        validateSkillUrlPrefixInput();
    });
    [modalSkillInvocationAuto, modalSkillInvocationExplicit].forEach((radio) => {
        radio.addEventListener('change', updateSkillInstructionsWarning);
    });
    importSkillBtn.addEventListener('click', () => importSkillFileInput.click());
    importSkillFileInput.addEventListener('change', handleSkillImport);
    let promptSaveTimeout;
    customSystemPromptTextarea.addEventListener('input', () => {
        updateCustomSystemPromptCount();
        clearTimeout(promptSaveTimeout);
        promptSaveTimeout = setTimeout(async () => {
            await saveCustomSystemPrompt();
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        }, 500);
    });

    if (toolCallMaxRoundsInput) {
        toolCallMaxRoundsInput.addEventListener('change', async () => {
            const rounds = normalizeToolCallMaxRounds(toolCallMaxRoundsInput.value);
            toolCallMaxRoundsInput.value = String(rounds);
            await chrome.storage.local.set({ [TOOL_CALL_MAX_ROUNDS_STORAGE]: rounds });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (readPageDefaultMaxCharsInput) {
        readPageDefaultMaxCharsInput.addEventListener('change', async () => {
            const maxChars = normalizeReadPageDefaultMaxChars(readPageDefaultMaxCharsInput.value);
            readPageDefaultMaxCharsInput.value = String(maxChars);
            await chrome.storage.local.set({ [READ_PAGE_DEFAULT_MAX_CHARS_STORAGE]: maxChars });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (toolResultMaxCharsInput) {
        toolResultMaxCharsInput.addEventListener('change', async () => {
            const maxChars = normalizeToolResultMaxChars(toolResultMaxCharsInput.value);
            toolResultMaxCharsInput.value = String(maxChars);
            await chrome.storage.local.set({ [TOOL_RESULT_MAX_CHARS_STORAGE]: maxChars });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (autoCompactionEnabledCheckbox) {
        autoCompactionEnabledCheckbox.addEventListener('change', async () => {
            syncAutoCompactionInputsDisabled();
            await chrome.storage.local.set({
                [AUTO_COMPACTION_ENABLED_STORAGE]: autoCompactionEnabledCheckbox.checked
            });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (autoCompactionThresholdPercentInput) {
        autoCompactionThresholdPercentInput.addEventListener('change', async () => {
            const percent = normalizeAutoCompactionThresholdPercent(autoCompactionThresholdPercentInput.value);
            autoCompactionThresholdPercentInput.value = String(percent);
            await chrome.storage.local.set({ [AUTO_COMPACTION_THRESHOLD_PERCENT_STORAGE]: percent });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (autoCompactionMaxTriggerTokensInput) {
        autoCompactionMaxTriggerTokensInput.addEventListener('change', async () => {
            const cap = normalizeAutoCompactionMaxTriggerTokens(autoCompactionMaxTriggerTokensInput.value);
            if (cap === null) {
                autoCompactionMaxTriggerTokensInput.value = '';
                await chrome.storage.local.remove(AUTO_COMPACTION_MAX_TRIGGER_TOKENS_STORAGE);
            } else {
                autoCompactionMaxTriggerTokensInput.value = String(cap);
                await chrome.storage.local.set({ [AUTO_COMPACTION_MAX_TRIGGER_TOKENS_STORAGE]: cap });
            }
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (agentAutoMinimizeCheckbox) {
        agentAutoMinimizeCheckbox.addEventListener('change', async () => {
            await chrome.storage.local.set({ [AGENT_AUTO_MINIMIZE_STORAGE]: agentAutoMinimizeCheckbox.checked });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (agentGlowEffectEnabledCheckbox) {
        agentGlowEffectEnabledCheckbox.addEventListener('change', async () => {
            await chrome.storage.local.set({ [AGENT_GLOW_EFFECT_ENABLED_STORAGE]: agentGlowEffectEnabledCheckbox.checked });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    const debugEnabledInput = document.getElementById('debugEnabled');
    debugEnabledInput.addEventListener('change', async () => {
        await chrome.storage.local.set({ ASKPAGE_DEBUG_ENABLED: debugEnabledInput.checked });
        showLocalizedStatus('settingsAutoSaved', undefined, 'success');
    });
    document.getElementById('copyDebugCommand').addEventListener('click', async () => {
        await navigator.clipboard.writeText('askpageDebug.download()');
        showLocalizedStatus('debugCommandCopied', undefined, 'success');
    });

    const cursorStyle = document.getElementById('agentCursorStyle');
    const cursorColor = document.getElementById('agentCursorColor');
    const cursorPreview = document.getElementById('agentCursorPreview');
    function previewCursor() {
        const settings = AskPageAgentCursor.normalize({ style: cursorStyle.value, color: cursorColor.value });
        cursorColor.disabled = settings.style === 'off';
        cursorPreview.replaceChildren();
        if (!cursorColor.disabled) {
            cursorPreview.appendChild(AskPageAgentCursor.createIcon(settings));
        }
        return settings;
    }
    async function saveCursor() {
        await chrome.storage.local.set({ AGENT_CURSOR: previewCursor() });
        showLocalizedStatus('settingsAutoSaved', undefined, 'success');
    }
    cursorStyle.addEventListener('change', saveCursor);
    cursorColor.addEventListener('input', previewCursor);
    cursorColor.addEventListener('change', saveCursor);

    const glowColorPreset = document.getElementById('agentGlowColorPreset');
    const glowCustomGroup = document.getElementById('agentGlowCustomColorGroup');
    const glowCustomInput = document.getElementById('agentGlowCustomColor');
    const glowColorError = document.getElementById('agentGlowColorError');
    const glowPreview = document.getElementById('agentGlowColorPreview');

    for (const preset of [...AskPageAgentGlow.PRESETS, { key: 'agentGlowCustom', color: 'custom' }]) {
        const option = document.createElement('option');
        option.value = preset.color;
        option.dataset.i18n = preset.key;
        option.textContent = t(preset.key);
        glowColorPreset.appendChild(option);
    }

    function updateGlowPreview(color) {
        glowPreview.style.setProperty('--agent-glow-preview-shadow', AskPageAgentGlow.buildShadow(color));
    }

    function setGlowColorError(invalid) {
        glowColorError.hidden = !invalid;
        glowCustomInput.setAttribute('aria-invalid', String(invalid));
        glowCustomInput.setCustomValidity(invalid ? t('agentGlowColorInvalid') : '');
    }

    function loadGlowColor(value) {
        const color = AskPageAgentGlow.normalizeColor(value) || AskPageAgentGlow.DEFAULT_COLOR;
        const preset = AskPageAgentGlow.PRESETS.find((item) => item.color === color);
        glowColorPreset.value = preset ? color : 'custom';
        glowCustomGroup.hidden = !!preset;
        glowCustomInput.value = color;
        updateGlowPreview(color);
    }

    async function saveGlowColor(color) {
        updateGlowPreview(color);
        await chrome.storage.local.set({ [AskPageAgentGlow.STORAGE_KEY]: color });
        showLocalizedStatus('settingsAutoSaved', undefined, 'success');
    }

    glowColorPreset.addEventListener('change', async () => {
        glowCustomGroup.hidden = glowColorPreset.value !== 'custom';
        setGlowColorError(false);
        if (glowColorPreset.value !== 'custom') {
            glowCustomInput.value = glowColorPreset.value;
            await saveGlowColor(glowColorPreset.value);
        }
    });
    glowCustomInput.addEventListener('input', () => {
        setGlowColorError(false);
        const color = AskPageAgentGlow.normalizeColor(glowCustomInput.value);
        if (color) {
            updateGlowPreview(color);
        }
    });
    glowCustomInput.addEventListener('change', async () => {
        const color = AskPageAgentGlow.normalizeColor(glowCustomInput.value);
        setGlowColorError(!color);
        if (color) {
            glowCustomInput.value = color;
            await saveGlowColor(color);
        }
    });

    if (agentContextFormatSelect) {
        agentContextFormatSelect.addEventListener('change', async () => {
            const format = agentContextFormatSelect.value === 'html' ? 'html' : 'snapshot';
            await chrome.storage.local.set({ [AGENT_CONTEXT_FORMAT_STORAGE]: format });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    if (agentSnapshotTokenBudgetInput) {
        agentSnapshotTokenBudgetInput.addEventListener('change', async () => {
            const budget = normalizeAgentSnapshotTokenBudget(agentSnapshotTokenBudgetInput.value);
            agentSnapshotTokenBudgetInput.value = String(budget);
            await chrome.storage.local.set({ [AGENT_SNAPSHOT_TOKEN_BUDGET_STORAGE]: budget });
            showLocalizedStatus('settingsAutoSaved', undefined, 'success');
        });
    }

    let geminiWarningSyncSequence = 0;
    let geminiApiKeyInputTimer = null;

    function resetGeminiWarningSync() {
        geminiWarningSyncSequence += 1;
        if (geminiApiKeyInputTimer) {
            clearTimeout(geminiApiKeyInputTimer);
            geminiApiKeyInputTimer = null;
        }
        if (modalGeminiGoogleSearchWarning) {
            modalGeminiGoogleSearchWarning.hidden = true;
        }
    }

    async function syncGeminiGoogleSearchWarning(options = {}) {
        const { probeIfNeeded = false } = options;
        const syncId = ++geminiWarningSyncSequence;
        if (geminiApiKeyInputTimer) {
            clearTimeout(geminiApiKeyInputTimer);
            geminiApiKeyInputTimer = null;
        }
        const isGeminiSelected = modalProviderType?.value === 'gemini';
        const isChecked = Boolean(modalGeminiGoogleSearch?.checked);
        const apiKey = String(modalGeminiApiKey?.value || '').trim();
        if (!isGeminiSelected || !isChecked || !apiKey) {
            modalGeminiGoogleSearchWarning.hidden = true;
            return;
        }

        const cachedTier = await getCachedGeminiApiKeyTier(apiKey);
        if (syncId !== geminiWarningSyncSequence) {
            return;
        }
        if (cachedTier === 'free') {
            modalGeminiGoogleSearchWarning.hidden = false;
            return;
        }
        modalGeminiGoogleSearchWarning.hidden = true;
        if (cachedTier === 'paid' || !probeIfNeeded) {
            return;
        }

        const probedTier = await probeGeminiApiKeyTier(apiKey);
        if (syncId !== geminiWarningSyncSequence) {
            return;
        }
        modalGeminiGoogleSearchWarning.hidden = !(
            modalProviderType?.value === 'gemini'
            && modalGeminiGoogleSearch?.checked
            && probedTier === 'free'
        );
    }

    // Provider modal listeners
    addProviderBtn.addEventListener('click', () => openProviderModal());
    modalProviderCancel.addEventListener('click', () => {
        resetGeminiWarningSync();
        providerModal.style.display = 'none';
        currentEditingProvider = null;
    });
    modalProviderSave.addEventListener('click', saveProvider);
    modalProviderTest.addEventListener('click', testProviderConnection);
    modalGeminiGoogleSearch.addEventListener('change', () => {
        syncGeminiGoogleSearchWarning({ probeIfNeeded: modalGeminiGoogleSearch.checked });
    });
    modalGeminiApiKey.addEventListener('input', () => {
        syncGeminiGoogleSearchWarning({ probeIfNeeded: false });
        if (modalGeminiGoogleSearch.checked && modalGeminiApiKey.value.trim()) {
            geminiApiKeyInputTimer = setTimeout(() => {
                syncGeminiGoogleSearchWarning({ probeIfNeeded: true });
            }, 400);
        }
    });

    // Model actions event listeners (fetch models, manually input models, etc.)
    document.querySelectorAll('.btn-action-models').forEach(btn => {
        btn.addEventListener('click', handleModelAction);
    });

    // Keyboard shortcuts for modals
    document.addEventListener('keydown', (e) => {
        if (commandModal.style.display === 'block') {
            if (e.key === 'Escape') {
                closeModal();
            } else if (e.key === 'Enter' && e.ctrlKey) {
                saveCommand();
            }
        } else if (providerModal.style.display === 'block') {
            if (e.key === 'Escape') {
                resetGeminiWarningSync();
                providerModal.style.display = 'none';
                currentEditingProvider = null;
            } else if (e.key === 'Enter' && e.ctrlKey) {
                saveProvider();
            }
        }
    });

    // Reset settings functionality
    resetButton.addEventListener('click', () => {
        if (confirm(t('resetSettingsConfirm'))) {
            chrome.storage.local.clear(() => {
                showLocalizedStatus('settingsReset', undefined, 'success');
                setTimeout(() => {
                    window.location.reload();
                }, 1000);
            });
        }
    });

    // Export Settings
    exportButton.addEventListener('click', () => {
        chrome.storage.local.get(null, (items) => {
            // 各網域保存的對話紀錄（#44）不屬於設定：體積大且含瀏覽內容，不放進設定檔。
            const settings = Object.fromEntries(Object.entries(items)
                .filter(([key]) => !globalThis.AskPageConversationPersistence?.isConversationStorageKey(key)));
            const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            a.download = `ask-page-settings-${timestamp}.json`;
            a.click();
            URL.revokeObjectURL(url);
            showLocalizedStatus('settingsExported', undefined, 'success');
        });
    });

    // Import Settings Trigger
    importButton.addEventListener('click', () => {
        importFileInput.click();
    });

    // Handle File Import
    importFileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) {
            return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            let importErrorKey = 'importInvalid';
            try {
                const settings = JSON.parse(event.target.result);
                // Basic validation
                if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
                    throw new Error('Invalid settings format');
                }

                const endpointCheck = typeof AskPageEndpoint !== 'undefined' && typeof AskPageEndpoint.validateConfig === 'function'
                    ? AskPageEndpoint.validateConfig(settings)
                    : { ok: false, reason: 'invalid' };
                if (!endpointCheck.ok) {
                    importErrorKey = 'importInvalidEndpoint';
                    throw new Error('Invalid API endpoint in imported settings');
                }

                // 舊版備份只有 CUSTOM_COMMANDS：轉成技能，否則已存在的 ASKPAGE_SKILLS 會讓舊資料被忽略
                if (Array.isArray(settings[CUSTOM_COMMANDS_STORAGE]) && !Array.isArray(settings[ASKPAGE_SKILLS_STORAGE])) {
                    settings[ASKPAGE_SKILLS_STORAGE] = AskPageSkills.migrateLegacyCommands(settings[CUSTOM_COMMANDS_STORAGE]);
                }

                if (Object.prototype.hasOwnProperty.call(settings, 'ASKPAGE_UI_LOCALE')) {
                    settings.ASKPAGE_UI_LOCALE = window.AskPageI18n?.normalizePreference?.(settings.ASKPAGE_UI_LOCALE) || 'auto';
                }

                const hasCustomEndpoints = Boolean(
                    settings.AZURE_OPENAI_ENDPOINT
                    || settings.OPENAI_COMPATIBLE_ENDPOINT
                    || (Array.isArray(settings.PROVIDERS) && settings.PROVIDERS.some((provider) => provider
                        && AskPageEndpoint.PROVIDER_ENDPOINT_FIELDS.some((field) => provider[field])))
                );
                const confirmKey = hasCustomEndpoints ? 'importCustomEndpointWarning' : 'importSettingsConfirm';

                if (confirm(t(confirmKey))) {
                    chrome.storage.local.set(settings, () => {
                        showLocalizedStatus('settingsImported', undefined, 'success');
                        chrome.runtime.sendMessage({ action: 'reload-options-source-tab' }).catch((error) => {
                            console.warn('Failed to reload the source webpage after import:', error);
                        });
                        setTimeout(() => {
                            window.location.reload();
                        }, 1500);
                    });
                }
            } catch (error) {
                console.error('Import error:', error);
                showLocalizedStatus(importErrorKey, undefined, 'error');
            }
            // Reset input value to allow importing same file again
            importFileInput.value = '';
        };
        reader.readAsText(file);
    });

    // 載入設定的其餘代碼
    await getOrCreateEncryptionKey();

    function validateTemplateVariables(prompt) {
        const template = String(prompt || '');
        const pattern = /\$\{([^}]*)\}/g;
        const defaultsByName = new Map();
        let match;
        while ((match = pattern.exec(template)) !== null) {
            const inner = match[1];
            const colonIndex = inner.indexOf(':');
            const rawName = colonIndex === -1 ? inner : inner.slice(0, colonIndex);
            const name = rawName.normalize('NFC');
            if (!name) {
                continue;
            }
            if (!/^[\p{L}_][\p{L}\p{Nd}_]*$/u.test(name)) {
                return t('invalidVariableName', { name });
            }
            const hasDefault = colonIndex !== -1;
            const defaultValue = hasDefault ? inner.slice(colonIndex + 1) : '';
            if (defaultsByName.has(name)) {
                const existing = defaultsByName.get(name);
                if (hasDefault && existing.hasDefault && existing.defaultValue !== defaultValue) {
                    return t('inconsistentVariableDefault', {
                        name,
                        first: existing.defaultValue,
                        second: defaultValue
                    });
                }
                if (hasDefault && !existing.hasDefault) {
                    defaultsByName.set(name, { hasDefault, defaultValue });
                }
            } else {
                defaultsByName.set(name, { hasDefault, defaultValue });
            }
        }
        return '';
    }

    function hasActiveTemplateVariables(prompt) {
        const template = String(prompt || '');
        const pattern = /\$\{([^}]*)\}/g;
        let match;
        while ((match = pattern.exec(template)) !== null) {
            const inner = match[1];
            const colonIndex = inner.indexOf(':');
            const rawName = colonIndex === -1 ? inner : inner.slice(0, colonIndex);
            const name = rawName.normalize('NFC');
            if (name && name !== 'SELECTED_TEXT') {
                return true;
            }
        }
        return false;
    }

    function updateModalAutoSubmitState() {
        if (!modalCommandAutoSubmit) {
            return;
        }
        modalCommandAutoSubmit.disabled = hasActiveTemplateVariables(modalCommandPrompt.value);
    }

    function isEditingBuiltIn() {
        return Boolean(currentEditingCommand && currentEditingCommand.builtin);
    }

    function openModal(command = null) {
        currentEditingCommand = command;
        const isBuiltIn = Boolean(command && command.builtin);

        if (command) {
            modalTitle.textContent = command.builtin ? t('editBuiltInCommand') : t('editCustomCommand');
            // 欄位前方固定顯示 /，這裡只填名稱本身
            modalCommandName.value = (command.builtin ? command.cmd : command.command).replace(/^\//, '');
            modalCommandName.disabled = command.builtin;
            modalCommandPrompt.value = (command.builtin ? command.prompt : command.instructions) || '';
            modalCommandShowVariableLabels.checked = Boolean(command.builtin ? command.showVariableLabels : command.askpage.showVariableLabels);
            if (modalCommandAutoSubmit) {
                const rawAutoSubmit = Boolean(command.builtin ? command.autoSubmit : command.askpage.autoSubmit);
                modalCommandAutoSubmit.checked = rawAutoSubmit && !hasActiveTemplateVariables(modalCommandPrompt.value);
            }

            if (!isBuiltIn) {
                modalSkillDescription.value = command.description;
                modalSkillUrlPrefix.value = command.askpage.urlPrefix || '';
                setSkillInvocation(command.invocation);
                setCustomCommandMode(normalizeCustomCommandMode(command.askpage.mode));
                modalCommandScreenshotEnabled.checked = Boolean(command.askpage.screenshotEnabled);
            } else {
                setCustomCommandMode(DEFAULT_CUSTOM_COMMAND_MODE);
                modalCommandScreenshotEnabled.checked = false;
            }
        } else {
            modalTitle.textContent = t('addCustomCommand');
            modalCommandName.value = '';
            modalCommandName.disabled = false;
            modalCommandPrompt.value = '';
            modalCommandShowVariableLabels.checked = false;
            if (modalCommandAutoSubmit) {
                modalCommandAutoSubmit.checked = false;
            }
            modalSkillDescription.value = '';
            modalSkillUrlPrefix.value = '';
            setSkillInvocation(AskPageSkills.SKILL_INVOCATION.AUTO);
            setCustomCommandMode(DEFAULT_CUSTOM_COMMAND_MODE);
            modalCommandScreenshotEnabled.checked = false;
        }

        updateModalAutoSubmitState();
        toggleModalCommandModeInputs(!isBuiltIn);
        commandModal.querySelectorAll('.skill-only-field').forEach((field) => {
            field.style.display = isBuiltIn ? 'none' : '';
        });

        clearCommandNameValidation();
        clearCommandPromptValidation();
        setFieldValidationError(modalSkillDescription, modalSkillDescriptionError, '');
        setFieldValidationError(modalSkillUrlPrefix, modalSkillUrlPrefixError, '');
        updateSkillInstructionsWarning();
        commandModal.style.display = 'block';
        if (!modalCommandName.disabled) {
            modalCommandName.focus();
        } else {
            modalCommandPrompt.focus();
        }
    }

    function closeModal() {
        commandModal.style.display = 'none';
        currentEditingCommand = null;
        clearCommandNameValidation();
        clearCommandPromptValidation();
    }

    function getSkillInvocation() {
        return modalSkillInvocationExplicit.checked
            ? AskPageSkills.SKILL_INVOCATION.EXPLICIT
            : AskPageSkills.SKILL_INVOCATION.AUTO;
    }

    function setSkillInvocation(invocation) {
        const isExplicit = invocation === AskPageSkills.SKILL_INVOCATION.EXPLICIT;
        modalSkillInvocationExplicit.checked = isExplicit;
        modalSkillInvocationAuto.checked = !isExplicit;
    }

    function getEditingSkillName() {
        return currentEditingCommand && !currentEditingCommand.builtin ? currentEditingCommand.name : '';
    }

    function getSkillFormFields() {
        return {
            command: AskPageSkills.normalizeSkillCommand(modalCommandName.value),
            description: modalSkillDescription.value.trim(),
            urlPrefix: AskPageSkills.normalizeSkillUrlPrefix(modalSkillUrlPrefix.value)
        };
    }

    function setFieldValidationError(field, errorElement, message) {
        if (message) {
            field.classList.add('input-error');
            field.setAttribute('aria-invalid', 'true');
        } else {
            field.classList.remove('input-error');
            field.removeAttribute('aria-invalid');
        }
        errorElement.textContent = message || '';
        return !message;
    }

    function clearCommandNameValidation() {
        setFieldValidationError(modalCommandName, modalCommandNameError, '');
    }

    function getCommandNameValidationMessage({ showEmptyError = true } = {}) {
        if (modalCommandName.disabled) {
            return '';
        }
        const fields = getSkillFormFields();
        if (!fields.command && !showEmptyError) {
            return '';
        }
        const errorKey = getSkillFieldErrors(fields, skills, getEditingSkillName()).command;
        return errorKey ? t(errorKey) : '';
    }

    function validateCommandNameInput(options = {}) {
        const message = getCommandNameValidationMessage({ showEmptyError: options.showEmptyError !== false });
        return setFieldValidationError(modalCommandName, modalCommandNameError, message);
    }

    function validateSkillDescriptionInput({ showEmptyError = true } = {}) {
        if (isEditingBuiltIn()) {
            return true;
        }
        const fields = getSkillFormFields();
        const errorKey = !fields.description && !showEmptyError
            ? ''
            : getSkillFieldErrors(fields, skills, getEditingSkillName()).description;
        return setFieldValidationError(modalSkillDescription, modalSkillDescriptionError, errorKey ? t(errorKey) : '');
    }

    function validateSkillUrlPrefixInput() {
        if (isEditingBuiltIn()) {
            return true;
        }
        const fields = getSkillFormFields();
        const errorKey = getSkillFieldErrors(fields, skills, getEditingSkillName()).urlPrefix;
        return setFieldValidationError(modalSkillUrlPrefix, modalSkillUrlPrefixError, errorKey ? t(errorKey) : '');
    }

    // 自動技能的本文經由 load_skill 工具結果回傳；內容腳本會把整個結果 JSON 化（換行、引號會被跳脫）
    // 後依工具結果上限截斷。這裡以同樣的 JSON 化方式估算，另外保留訊息、技能名稱與欄位結構的額度。
    const LOAD_SKILL_RESULT_OVERHEAD_CHARS = 400;
    function updateSkillInstructionsWarning() {
        const estimatedLength = JSON.stringify({
            description: modalSkillDescription.value.trim(),
            instructions: modalCommandPrompt.value.trim()
        }, null, 2).length + LOAD_SKILL_RESULT_OVERHEAD_CHARS;
        const limit = normalizeToolResultMaxChars(toolResultMaxCharsInput?.value);
        const shouldWarn = !isEditingBuiltIn()
            && getSkillInvocation() === AskPageSkills.SKILL_INVOCATION.AUTO
            && estimatedLength > limit;
        modalSkillInstructionsWarning.textContent = shouldWarn
            ? t('skillInstructionsTooLong', { count: estimatedLength, limit })
            : '';
    }

    function clearCommandPromptValidation() {
        setFieldValidationError(modalCommandPrompt, modalCommandPromptError, '');
    }

    function getCommandPromptValidationMessage(prompt, { showEmptyError = true } = {}) {
        if (!prompt) {
            const isSummaryBuiltin = currentEditingCommand
                && currentEditingCommand.builtin
                && currentEditingCommand.cmd === '/summary';
            if (isSummaryBuiltin || !showEmptyError) {
                return '';
            }
            return t('promptContentRequired');
        }

        return validateTemplateVariables(prompt);
    }

    function validateCommandPromptInput(options = {}) {
        const prompt = modalCommandPrompt.value.trim();
        const message = getCommandPromptValidationMessage(prompt, {
            showEmptyError: options.showEmptyError !== false
        });
        return setFieldValidationError(modalCommandPrompt, modalCommandPromptError, message);
    }

    // 技能名稱改名時，把用量計數搬到新名稱，避免使用說明中的常用排序歸零。
    async function moveSkillUsage(oldCommand, newCommand) {
        if (!oldCommand || oldCommand === newCommand) {
            return;
        }
        const result = await chrome.storage.local.get(CUSTOM_COMMAND_USAGE_STORAGE);
        const usageMap = result[CUSTOM_COMMAND_USAGE_STORAGE];
        if (!usageMap || typeof usageMap !== 'object' || !Object.prototype.hasOwnProperty.call(usageMap, oldCommand)) {
            return;
        }
        const nextUsageMap = { ...usageMap };
        nextUsageMap[newCommand] = (Number(nextUsageMap[newCommand]) || 0) + (Number(nextUsageMap[oldCommand]) || 0);
        delete nextUsageMap[oldCommand];
        await chrome.storage.local.set({ [CUSTOM_COMMAND_USAGE_STORAGE]: nextUsageMap });
    }

    // Save command from modal
    function saveCommand() {
        const prompt = modalCommandPrompt.value.trim();
        const showVariableLabels = Boolean(modalCommandShowVariableLabels && modalCommandShowVariableLabels.checked);
        const autoSubmit = !hasActiveTemplateVariables(prompt) && Boolean(modalCommandAutoSubmit && modalCommandAutoSubmit.checked);

        if (isEditingBuiltIn()) {
            if (!validateCommandPromptInput({ showEmptyError: true })) {
                return;
            }
            if (currentEditingCommand.cmd === '/summary') {
                chrome.storage.local.set({
                    [CUSTOM_SUMMARY_PROMPT_STORAGE]: prompt,
                    [CUSTOM_SUMMARY_SHOW_VARIABLE_LABELS_STORAGE]: showVariableLabels,
                    [CUSTOM_SUMMARY_AUTO_SUBMIT_STORAGE]: autoSubmit
                });
                currentEditingCommand.prompt = prompt;
                currentEditingCommand.showVariableLabels = showVariableLabels;
                currentEditingCommand.autoSubmit = autoSubmit;
            }
            renderCommands();
            closeModal();
            showLocalizedStatus('commandSaved', undefined, 'success');
            return;
        }

        const isCommandValid = validateCommandNameInput({ showEmptyError: true });
        const isDescriptionValid = validateSkillDescriptionInput({ showEmptyError: true });
        const isUrlPrefixValid = validateSkillUrlPrefixInput();
        const isPromptValid = validateCommandPromptInput({ showEmptyError: true });
        if (!isCommandValid || !isDescriptionValid || !isUrlPrefixValid || !isPromptValid) {
            return;
        }

        const fields = getSkillFormFields();
        const editingSkill = currentEditingCommand;
        const editingName = getEditingSkillName();
        const takenNames = skills.filter((skill) => skill.name !== editingName).map((skill) => skill.name);
        const name = AskPageSkills.resolveSkillNameForCommand(fields.command, { previous: editingSkill, takenNames });
        const skill = AskPageSkills.normalizeSkill({
            // 保留匯入時帶進來、但表單沒有編輯的欄位（license、metadata 等）與啟用狀態
            ...(editingSkill || {}),
            name,
            command: fields.command,
            description: fields.description,
            instructions: prompt,
            invocation: getSkillInvocation(),
            askpage: {
                mode: getCustomCommandMode(),
                screenshotEnabled: Boolean(modalCommandScreenshotEnabled && modalCommandScreenshotEnabled.checked),
                showVariableLabels,
                autoSubmit,
                urlPrefix: fields.urlPrefix
            }
        });

        if (editingSkill) {
            const index = skills.findIndex((item) => item.name === editingName);
            if (index !== -1) {
                skills[index] = skill;
            }
            moveSkillUsage(editingSkill.command, skill.command).catch((error) => {
                console.warn('Failed to move skill usage count:', error);
            });
        } else {
            skills.push(skill);
        }

        saveSkills();
        renderCommands();
        closeModal();
        showLocalizedStatus('commandSaved', undefined, 'success');
    }

    // Delete skill
    function deleteCommand(skill) {
        if (confirm(t('deleteCommandConfirm', { command: skill.command }))) {
            skills = skills.filter((item) => item.name !== skill.name);
            saveSkills();
            renderCommands();
            showLocalizedStatus('commandDeleted', undefined, 'success');
        }
    }

    // ASKPAGE_SKILLS 只由設定頁寫入；內容腳本透過 storage 變更事件同步。
    function saveSkills() {
        chrome.storage.local.set({ [ASKPAGE_SKILLS_STORAGE]: skills });
    }

    function toggleSkillEnabled(name, enabled) {
        const skill = AskPageSkills.findSkillByName(skills, name, { includeDisabled: true });
        if (!skill) {
            return;
        }
        skills = setSkillEnabled(skills, skill.name, enabled);
        saveSkills();
        renderCommands();
        showLocalizedStatus(enabled ? 'skillEnabledStatus' : 'skillDisabledStatus', { skill: skill.command }, 'success');
    }

    function toggleSummaryEnabled(enabled) {
        const summaryCommand = BUILT_IN_COMMANDS.find((command) => command.cmd === '/summary');
        summaryCommand.enabled = enabled;
        chrome.storage.local.set({ [CUSTOM_SUMMARY_ENABLED_STORAGE]: enabled });
        renderCommands();
        showLocalizedStatus(enabled ? 'skillEnabledStatus' : 'skillDisabledStatus', { skill: '/summary' }, 'success');
    }

    const SKILL_IMPORT_ERROR_KEYS = {
        'missing-frontmatter': 'skillImportMissingFrontmatter',
        'missing-description': 'skillImportMissingDescription',
        'invalid-name': 'skillImportInvalidName'
    };

    function importSkillFromText(text, fileName) {
        const fallbackName = String(fileName || '').replace(/\.(md|markdown)$/i, '');
        const { skill, error } = AskPageSkills.createSkillFromMarkdown(text, { fallbackName });
        if (error) {
            showLocalizedStatus(SKILL_IMPORT_ERROR_KEYS[error] || 'skillImportReadFailed', undefined, 'error');
            return;
        }
        if (AskPageSkills.validateSkillCommand(skill.command)) {
            showLocalizedStatus('skillImportInvalidTrigger', { trigger: skill.command }, 'error');
            return;
        }
        if (AskPageSkills.findSkillByCommand(skills, skill.command, { includeDisabled: true })) {
            showLocalizedStatus('skillImportTriggerConflict', { trigger: skill.command }, 'error');
            return;
        }
        // name 由系統維護、使用者看不到，與既有技能重複時自動加後綴，不讓匯入失敗
        skill.name = AskPageSkills.makeUniqueSkillName(skill.name, skills.map((item) => item.name.toLowerCase()));

        skills.push(skill);
        saveSkills();
        renderCommands();
        showLocalizedStatus('skillImported', { skill: skill.command }, 'success');
    }

    function handleSkillImport(event) {
        const file = event.target.files?.[0];
        if (!file) {
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            importSkillFromText(String(reader.result || ''), file.name);
        };
        reader.onerror = () => {
            showLocalizedStatus('skillImportReadFailed', undefined, 'error');
        };
        reader.readAsText(file);
        // 清空以便重複匯入同一個檔案
        importSkillFileInput.value = '';
    }

    function updateCustomSystemPromptCount() {
        const textLength = customSystemPromptTextarea.value.length;
        customSystemPromptCount.textContent = t('characterCount', { count: textLength });
    }

    async function saveCustomSystemPrompt() {
        const customSystemPrompt = customSystemPromptTextarea.value.trim();
        await chrome.storage.local.set({ [CUSTOM_SYSTEM_PROMPT_STORAGE]: customSystemPrompt });
    }

    function createSkillsGroupTitle(key) {
        const title = document.createElement('div');
        title.className = 'skills-group-title';
        title.textContent = t(key);
        return title;
    }

    // Render skills list
    function renderCommands() {
        commandsList.innerHTML = '';

        commandsList.appendChild(createSkillsGroupTitle('builtInSkillsGroup'));
        BUILT_IN_COMMANDS.forEach(command => {
            commandsList.appendChild(createCommandElement(command));
        });

        commandsList.appendChild(createSkillsGroupTitle('userSkillsGroup'));
        if (!skills.length) {
            const empty = document.createElement('div');
            empty.className = 'skills-empty';
            empty.textContent = t('noUserSkills');
            commandsList.appendChild(empty);
        }
        skills.forEach(skill => {
            commandsList.appendChild(createSkillElement(skill));
        });
        scheduleSkillDescriptionToggleUpdate();
    }

    function createEnabledToggleHtml(label, enabled, dataAttributes) {
        const escapedLabel = escapeHtml(t('skillEnabledToggleLabel', { skill: label }));
        return `<input type="checkbox" class="skill-switch" role="switch" data-action="toggle" ${dataAttributes} ${enabled ? 'checked' : ''} title="${escapedLabel}" aria-label="${escapedLabel}">`;
    }

    // /clear 不能停用：顯示鎖定在開啟狀態的開關，讓每列左側都有同樣的控制項
    function createLockedToggleHtml() {
        const escapedLabel = escapeHtml(t('skillAlwaysEnabled'));
        return `<input type="checkbox" class="skill-switch" role="switch" checked disabled title="${escapedLabel}" aria-label="${escapedLabel}">`;
    }

    function createSkillBadgeHtml(variant, labelKey) {
        return `<span class="skill-badge skill-badge--${variant}">${escapeHtml(t(labelKey))}</span>`;
    }

    // 內建與使用者技能共用同一個三欄版面：開關｜標題與描述｜操作按鈕
    function createSkillRowElement({ isDisabled, toggleHtml, titleHtml, description, urlPrefix = '', actionsHtml }) {
        const div = document.createElement('div');
        div.className = `command-item skill-row${isDisabled ? ' is-disabled' : ''}`;
        const escapedDescription = escapeHtml(description);
        const escapedUrlPrefix = escapeHtml(urlPrefix);
        div.innerHTML = `
            <div class="skill-toggle-cell">${toggleHtml}</div>
            <div class="skill-body">
                <div class="skill-title-line">${titleHtml}</div>
                ${escapedUrlPrefix ? `<p class="skill-url-prefix"><span aria-hidden="true">🌐</span> ${escapedUrlPrefix}</p>` : ''}
                ${escapedDescription ? `<p class="skill-desc">${escapedDescription}</p>
                <button type="button" class="skill-desc-toggle" data-action="toggle-description" aria-expanded="false" hidden>${escapeHtml(t('skillDescriptionShowMore'))}</button>` : ''}
            </div>
            <div class="skill-actions">${actionsHtml}</div>
        `;
        return div;
    }

    // 每列都有同名的「編輯」「刪除」，可及名稱帶上技能名稱，螢幕閱讀器才分得出是哪個技能
    function createSkillActionButtonHtml(action, dataAttributes, labelKey, { icon, className = 'btn-secondary', ariaLabelKey = '', skillLabel = '' } = {}) {
        const ariaLabel = ariaLabelKey ? escapeHtml(t(ariaLabelKey, { skill: skillLabel })) : '';
        const title = ariaLabel ? ` title="${ariaLabel}" aria-label="${ariaLabel}"` : '';
        return `<button type="button" class="${className} btn-small" data-action="${action}" ${dataAttributes}${title}>
            <span class="icon" aria-hidden="true">${icon}</span>${escapeHtml(t(labelKey))}
        </button>`;
    }

    // Create built-in skill element
    function createCommandElement(command) {
        const isDisabled = command.toggleable && command.enabled === false;
        const escapedCommand = escapeHtml(command.cmd);
        const commandData = `data-command="${escapedCommand}"`;

        return createSkillRowElement({
            isDisabled,
            toggleHtml: command.toggleable
                ? createEnabledToggleHtml(command.cmd, command.enabled !== false, commandData)
                : createLockedToggleHtml(),
            titleHtml: `
                <span class="command-name">${escapedCommand}</span>
                ${createSkillBadgeHtml('builtin', 'builtin')}
                ${isDisabled ? createSkillBadgeHtml('disabled', 'skillDisabledBadge') : ''}
            `,
            description: getCommandListDescription(command),
            actionsHtml: command.editable
                ? createSkillActionButtonHtml('edit', commandData, 'edit', { icon: '✏️', ariaLabelKey: 'skillEditLabel', skillLabel: command.cmd })
                : ''
        });
    }

    function createSkillElement(skill) {
        const skillData = `data-skill="${escapeHtml(skill.name)}"`;
        const isAuto = skill.invocation === AskPageSkills.SKILL_INVOCATION.AUTO;
        // 另外標示匯入檔自帶的 name，方便對照模型的技能清單。

        return createSkillRowElement({
            isDisabled: !skill.enabled,
            toggleHtml: createEnabledToggleHtml(skill.command, skill.enabled, skillData),
            titleHtml: `
                <span class="command-name">${escapeHtml(skill.command)}</span>
                ${AskPageSkills.isAutoSkillName(skill.name, skill.command) ? '' : `<span class="skill-id"><span class="skill-id-label">ID</span>${escapeHtml(skill.name)}</span>`}
                ${isAuto ? createSkillBadgeHtml('auto', 'skillInvocationAutoBadge') : createSkillBadgeHtml('explicit', 'skillInvocationExplicitBadge')}
                ${skill.enabled ? '' : createSkillBadgeHtml('disabled', 'skillDisabledBadge')}
            `,
            description: AskPageSkills.getSkillDescription(skill),
            urlPrefix: skill.askpage.urlPrefix,
            actionsHtml: [
                createSkillActionButtonHtml('edit', skillData, 'edit', { icon: '✏️', ariaLabelKey: 'skillEditLabel', skillLabel: skill.command }),
                createSkillActionButtonHtml('delete', skillData, 'delete', { icon: '✕', className: 'btn-ghost-danger', ariaLabelKey: 'skillDeleteLabel', skillLabel: skill.command })
            ].join('')
        });
    }

    function normalizeCustomCommandMode(mode) {
        if (mode === CUSTOM_COMMAND_MODE_INQUIRY || mode === CUSTOM_COMMAND_MODE_AGENT || mode === CUSTOM_COMMAND_MODE_UNSPECIFIED) {
            return mode;
        }

        return DEFAULT_CUSTOM_COMMAND_MODE;
    }

    function getCustomCommandMode() {
        if (modalCommandModeInquiry && modalCommandModeInquiry.checked) {
            return CUSTOM_COMMAND_MODE_INQUIRY;
        }
        if (modalCommandModeAgent && modalCommandModeAgent.checked) {
            return CUSTOM_COMMAND_MODE_AGENT;
        }
        if (modalCommandModeUnspecified && modalCommandModeUnspecified.checked) {
            return CUSTOM_COMMAND_MODE_UNSPECIFIED;
        }

        return DEFAULT_CUSTOM_COMMAND_MODE;
    }

    function setCustomCommandMode(mode) {
        const normalizedMode = normalizeCustomCommandMode(mode);

        if (modalCommandModeAgent) {
            modalCommandModeAgent.checked = normalizedMode === CUSTOM_COMMAND_MODE_AGENT;
        }
        if (modalCommandModeInquiry) {
            modalCommandModeInquiry.checked = normalizedMode === CUSTOM_COMMAND_MODE_INQUIRY;
        }
        if (modalCommandModeUnspecified) {
            modalCommandModeUnspecified.checked = normalizedMode === CUSTOM_COMMAND_MODE_UNSPECIFIED;
        }
    }

    function toggleModalCommandModeInputs(enabled) {
        if (modalCommandModeAgent && modalCommandModeAgent.closest) {
            const modeSection = modalCommandModeAgent.closest('.form-group');
            if (modeSection) {
                modeSection.style.display = enabled ? 'block' : 'none';
            }
        }
        if (modalCommandScreenshotEnabled && modalCommandScreenshotEnabled.closest) {
            const screenshotSection = modalCommandScreenshotEnabled.closest('.form-group');
            if (screenshotSection) {
                screenshotSection.style.display = enabled ? 'block' : 'none';
            }
        }
    }

    function getPromptPreview(text, maxLength = CUSTOM_COMMAND_PREVIEW_LENGTH) {
        const safeText = String(text || '')
            .replace(/\s+/g, ' ')
            .trim();

        if (!safeText) {
            return '';
        }

        return safeText.length > maxLength
            ? `${safeText.slice(0, maxLength)}...`
            : safeText;
    }

    function getCommandListDescription(command) {
        if (command.descKey) {
            return t(command.descKey);
        }

        const promptText = command.prompt;
        if (!promptText) {
            return '';
        }

        return getPromptPreview(promptText);
    }

    // 描述預設最多三行；只有實際被截斷時才顯示「顯示全文」按鈕。
    // 頁籤隱藏時量不到高度，因此在切到技能頁籤與視窗縮放時重新判斷。
    function updateSkillDescriptionToggles() {
        commandsList.querySelectorAll('.skill-desc-toggle').forEach((toggle) => {
            const description = toggle.previousElementSibling;
            if (description.classList.contains('is-expanded')) {
                toggle.hidden = false;
                return;
            }
            if (!description.clientHeight) {
                return;
            }
            toggle.hidden = description.scrollHeight <= description.clientHeight + 1;
        });
    }

    let descriptionToggleFrame = 0;
    function scheduleSkillDescriptionToggleUpdate() {
        cancelAnimationFrame(descriptionToggleFrame);
        descriptionToggleFrame = requestAnimationFrame(updateSkillDescriptionToggles);
    }
    window.addEventListener('resize', scheduleSkillDescriptionToggleUpdate);

    function toggleSkillDescription(toggle) {
        const expanded = toggle.previousElementSibling.classList.toggle('is-expanded');
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.textContent = t(expanded ? 'skillDescriptionShowLess' : 'skillDescriptionShowMore');
    }

    // Add event delegation for skill buttons
    commandsList.addEventListener('click', (e) => {
        const descriptionToggle = e.target.closest('[data-action="toggle-description"]');
        if (descriptionToggle) {
            toggleSkillDescription(descriptionToggle);
            return;
        }

        const button = e.target.closest('button[data-action]');
        if (!button) {
            return;
        }

        const action = button.dataset.action;
        if (button.dataset.command) {
            const command = BUILT_IN_COMMANDS.find(cmd => cmd.cmd === button.dataset.command);
            if (command && action === 'edit') {
                openModal(command);
            }
            return;
        }

        const skill = AskPageSkills.findSkillByName(skills, button.dataset.skill, { includeDisabled: true });
        if (!skill) {
            return;
        }
        if (action === 'edit') {
            openModal(skill);
        } else if (action === 'delete') {
            deleteCommand(skill);
        }
    });

    // 啟用開關直接寫入，不需按儲存
    commandsList.addEventListener('change', (e) => {
        const toggle = e.target.closest('input[data-action="toggle"]');
        if (!toggle) {
            return;
        }
        if (toggle.dataset.command === '/summary') {
            toggleSummaryEnabled(toggle.checked);
        } else if (toggle.dataset.skill) {
            toggleSkillEnabled(toggle.dataset.skill, toggle.checked);
        }
    });

    // Show status message
    function showStatus(message, type = 'success', source = null) {
        statusMessageSource = source;
        statusDiv.textContent = message;
        statusDiv.className = `status ${type}`;

        setTimeout(() => {
            statusDiv.textContent = '';
            statusDiv.className = 'status';
            statusMessageSource = null;
        }, 3000);
    }

    function showLocalizedStatus(key, substitutions, type = 'success') {
        showStatus(
            t(key, substitutions),
            type,
            { key, substitutions: substitutions ? { ...substitutions } : undefined }
        );
    }

    chrome.storage.local.get([
        'PROVIDERS', 'ACTIVE_PROVIDER_ID', 'ACTIVE_MODEL',
        CUSTOM_SUMMARY_PROMPT_STORAGE, CUSTOM_SUMMARY_SHOW_VARIABLE_LABELS_STORAGE, CUSTOM_SUMMARY_AUTO_SUBMIT_STORAGE,
        CUSTOM_COMMANDS_STORAGE, ASKPAGE_SKILLS_STORAGE, CUSTOM_SUMMARY_ENABLED_STORAGE, CUSTOM_SYSTEM_PROMPT_STORAGE,
        LAST_ACTIVE_TAB_STORAGE, PENDING_OPTIONS_TAB_STORAGE, AGENT_AUTO_MINIMIZE_STORAGE, AGENT_GLOW_EFFECT_ENABLED_STORAGE,
        AGENT_CONTEXT_FORMAT_STORAGE, AGENT_SNAPSHOT_TOKEN_BUDGET_STORAGE, TOOL_CALL_MAX_ROUNDS_STORAGE,
        READ_PAGE_DEFAULT_MAX_CHARS_STORAGE, TOOL_RESULT_MAX_CHARS_STORAGE,
        AUTO_COMPACTION_ENABLED_STORAGE, AUTO_COMPACTION_THRESHOLD_PERCENT_STORAGE, AUTO_COMPACTION_MAX_TRIGGER_TOKENS_STORAGE,
        AskPageAgentGlow.STORAGE_KEY, 'AGENT_CURSOR', 'ASKPAGE_DEBUG_ENABLED'
    ], async (result) => {
        activeProviderId = result.ACTIVE_PROVIDER_ID || '';
        activeModel = result.ACTIVE_MODEL || '';
        providers = result.PROVIDERS;

        if (!providers || !Array.isArray(providers)) {
            providers = await migrateOldSettings();
            // Refetch active values
            const activeResult = await chrome.storage.local.get(['ACTIVE_PROVIDER_ID', 'ACTIVE_MODEL']);
            activeProviderId = activeResult.ACTIVE_PROVIDER_ID || '';
            activeModel = activeResult.ACTIVE_MODEL || '';
        }

        // Render providers list
        renderProviders(activeProviderId, activeModel);

        // 載入技能；ASKPAGE_SKILLS 不存在時由舊版 CUSTOM_COMMANDS 遷移並寫入（設定頁是唯一的遷移寫入者）。
        // 已存在的空陣列代表使用者刪光了技能，不可再從舊資料復活。
        if (Array.isArray(result[ASKPAGE_SKILLS_STORAGE])) {
            skills = AskPageSkills.normalizeSkills(result[ASKPAGE_SKILLS_STORAGE]);
            // 舊格式（技能名稱少了 /、name 不合規則或重複）在正規化時已修正；有變動才寫回，避免多個設定分頁互相觸發寫入
            if (JSON.stringify(skills) !== JSON.stringify(result[ASKPAGE_SKILLS_STORAGE])) {
                saveSkills();
            }
        } else {
            skills = AskPageSkills.migrateLegacyCommands(result[CUSTOM_COMMANDS_STORAGE]);
            saveSkills();
        }

        // Load custom summary prompt for built-in /summary command
        const summaryCommand = BUILT_IN_COMMANDS.find(cmd => cmd.cmd === '/summary');
        if (summaryCommand) {
            const customSummaryPrompt = result[CUSTOM_SUMMARY_PROMPT_STORAGE];
            if (customSummaryPrompt) {
                summaryCommand.prompt = customSummaryPrompt;
            }
            summaryCommand.showVariableLabels = result[CUSTOM_SUMMARY_SHOW_VARIABLE_LABELS_STORAGE] === true;
            summaryCommand.autoSubmit = result[CUSTOM_SUMMARY_AUTO_SUBMIT_STORAGE] === true;
            summaryCommand.enabled = result[CUSTOM_SUMMARY_ENABLED_STORAGE] !== false;
        }

        renderCommands();

        customSystemPromptTextarea.value = result[CUSTOM_SYSTEM_PROMPT_STORAGE] || '';
        updateCustomSystemPromptCount();

        if (toolCallMaxRoundsInput) {
            toolCallMaxRoundsInput.value = String(normalizeToolCallMaxRounds(result[TOOL_CALL_MAX_ROUNDS_STORAGE]));
        }

        if (readPageDefaultMaxCharsInput) {
            readPageDefaultMaxCharsInput.value = String(normalizeReadPageDefaultMaxChars(result[READ_PAGE_DEFAULT_MAX_CHARS_STORAGE]));
        }

        if (toolResultMaxCharsInput) {
            toolResultMaxCharsInput.value = String(normalizeToolResultMaxChars(result[TOOL_RESULT_MAX_CHARS_STORAGE]));
        }

        if (autoCompactionEnabledCheckbox) {
            autoCompactionEnabledCheckbox.checked = normalizeAutoCompactionEnabled(result[AUTO_COMPACTION_ENABLED_STORAGE]);
        }

        if (autoCompactionThresholdPercentInput) {
            autoCompactionThresholdPercentInput.value = String(
                normalizeAutoCompactionThresholdPercent(result[AUTO_COMPACTION_THRESHOLD_PERCENT_STORAGE])
            );
        }

        if (autoCompactionMaxTriggerTokensInput) {
            const cap = normalizeAutoCompactionMaxTriggerTokens(result[AUTO_COMPACTION_MAX_TRIGGER_TOKENS_STORAGE]);
            autoCompactionMaxTriggerTokensInput.value = cap === null ? '' : String(cap);
        }

        syncAutoCompactionInputsDisabled();

        const cursorSettings = AskPageAgentCursor.normalize(result.AGENT_CURSOR);
        cursorStyle.value = cursorSettings.style;
        cursorColor.value = cursorSettings.color;
        previewCursor();
        loadGlowColor(result[AskPageAgentGlow.STORAGE_KEY]);
        debugEnabledInput.checked = result.ASKPAGE_DEBUG_ENABLED === true;

        if (agentAutoMinimizeCheckbox) {
            agentAutoMinimizeCheckbox.checked = result[AGENT_AUTO_MINIMIZE_STORAGE] !== false;
        }

        if (agentGlowEffectEnabledCheckbox) {
            agentGlowEffectEnabledCheckbox.checked = result[AGENT_GLOW_EFFECT_ENABLED_STORAGE] !== false;
        }

        if (agentContextFormatSelect) {
            agentContextFormatSelect.value = result[AGENT_CONTEXT_FORMAT_STORAGE] === 'html' ? 'html' : 'snapshot';
        }

        if (agentSnapshotTokenBudgetInput) {
            agentSnapshotTokenBudgetInput.value = String(normalizeAgentSnapshotTokenBudget(result[AGENT_SNAPSHOT_TOKEN_BUDGET_STORAGE]));
        }

        // 優先切換到呼叫端指定的頁籤，其次還原上次使用的頁籤
        const pendingTab = consumePendingOptionsTab(result[PENDING_OPTIONS_TAB_STORAGE]);
        if (!activateTab(pendingTab)) {
            activateTab(result[LAST_ACTIVE_TAB_STORAGE]);
        }
    });

    // 其他設定分頁修改了技能或 /summary 開關時同步畫面；以 JSON 比對略過自己剛寫入的變更。
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') {
            return;
        }
        let shouldRender = false;
        if (changes[ASKPAGE_SKILLS_STORAGE] && Array.isArray(changes[ASKPAGE_SKILLS_STORAGE].newValue)) {
            const nextSkills = AskPageSkills.normalizeSkills(changes[ASKPAGE_SKILLS_STORAGE].newValue);
            if (JSON.stringify(nextSkills) !== JSON.stringify(skills)) {
                skills = nextSkills;
                shouldRender = true;
            }
        }
        if (changes[CUSTOM_SUMMARY_ENABLED_STORAGE]) {
            const summaryCommand = BUILT_IN_COMMANDS.find(cmd => cmd.cmd === '/summary');
            const nextEnabled = changes[CUSTOM_SUMMARY_ENABLED_STORAGE].newValue !== false;
            if (summaryCommand && summaryCommand.enabled !== nextEnabled) {
                summaryCommand.enabled = nextEnabled;
                shouldRender = true;
            }
        }
        if (shouldRender) {
            renderCommands();
        }
    });

    // 偏好設定頁已開啟時，仍要能因為外部要求而切換頁籤
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local' || !changes[PENDING_OPTIONS_TAB_STORAGE]) {
            return;
        }

        const requestedTab = consumePendingOptionsTab(changes[PENDING_OPTIONS_TAB_STORAGE].newValue);
        activateTab(requestedTab);
    });

    // Render providers list
    function renderProviders(selectedProviderId = activeProviderId, selectedModel = activeModel) {
        activeProviderId = selectedProviderId || '';
        activeModel = selectedModel || '';
        providersList.innerHTML = '';

        if (providers.length === 0) {
            providersList.innerHTML = `
                <div style="text-align: center; padding: 24px; color: var(--text-secondary);">
                    ${escapeHtml(t('noProviders'))}
                </div>
            `;
            return;
        }

        sortProvidersByDisplayName(providers).forEach(p => {
            const div = document.createElement('div');
            div.className = 'command-item';
            const providerDisplayName = getProviderDisplayName(p);

            let borderColor = 'rgba(117, 216, 255, 0.48)';
            let typeLabel = '';
            if (p.type === 'gemini') {
                borderColor = '#4285F4';
                typeLabel = t('providerGemini');
            } else if (p.type === 'openai') {
                borderColor = '#10a37f';
                typeLabel = t('providerOpenAI');
            } else if (p.type === 'azure') {
                borderColor = '#0078d4';
                typeLabel = t('providerAzure');
            } else if (p.type === 'anthropic') {
                borderColor = '#d97706';
                typeLabel = t('providerAnthropic');
            } else if (p.type === 'deepseek') {
                borderColor = '#3b82f6';
                typeLabel = t('providerDeepSeek');
            } else if (p.type === 'openrouter') {
                borderColor = '#fc521f';
                typeLabel = t('providerOpenRouter');
            } else if (p.type === 'groq') {
                borderColor = '#f59e0b';
                typeLabel = t('providerGroq');
            } else if (p.type === 'mistral') {
                borderColor = '#f35f22';
                typeLabel = t('providerMistral');
            } else if (p.type === 'meta') {
                borderColor = '#0081fb';
                typeLabel = t('providerMeta');
            } else if (p.type === 'ollama') {
                borderColor = '#374151';
                typeLabel = t('providerOllamaLocal');
            } else if (p.type === 'ollama-cloud') {
                borderColor = '#111827';
                typeLabel = t('providerOllamaCloud');
            } else if (p.type === 'openai-compatible') {
                borderColor = '#a855f7';
                typeLabel = t('providerOpenAICompatible');
            }
            div.style.borderLeft = `4px solid ${borderColor}`;

            let modelsHtml = '';
            if (['gemini', 'openai', 'anthropic', 'deepseek', 'openrouter', 'groq', 'mistral', 'meta', 'ollama-cloud', 'openai-compatible'].includes(p.type)) {
                const models = sortModelIdsDescending(p.models || []);
                modelsHtml = models.map(m => {
                    const isActive = (p.id === activeProviderId && m === activeModel);
                    return `<span class="model-badge ${isActive ? 'active' : ''}" data-action="set-active" data-provider-id="${escapeHtml(p.id)}" data-model="${escapeHtml(m)}">${isActive ? '✓ ' : ''}${escapeHtml(m)}</span>`;
                }).join(' ');
            } else if (p.type === 'azure') {
                const isActive = (p.id === activeProviderId && p.azureDeployment === activeModel);
                modelsHtml = `<span class="model-badge ${isActive ? 'active' : ''}" data-action="set-active" data-provider-id="${escapeHtml(p.id)}" data-model="${escapeHtml(p.azureDeployment)}">${isActive ? '✓ ' : ''}${escapeHtml(p.azureDeployment)}</span>`;
            } else if (p.type === 'ollama') {
                const isActive = (p.id === activeProviderId && p.ollamaModel === activeModel);
                const model = p.ollamaModel || t('modelUnspecified');
                modelsHtml = `<span class="model-badge ${isActive ? 'active' : ''}" data-action="set-active" data-provider-id="${escapeHtml(p.id)}" data-model="${escapeHtml(p.ollamaModel || '')}">${isActive ? '✓ ' : ''}${escapeHtml(model)}</span>`;
            }

            let details = '';
            if (p.type === 'azure') {
                details = `<div style="font-size: 12px; opacity: 0.7; margin-top: 4px;"><span>${escapeHtml(t('endpoint'))}</span>: ${escapeHtml(p.azureEndpoint || '')}</div>`;
            } else if (p.type === 'ollama') {
                details = `<div style="font-size: 12px; opacity: 0.7; margin-top: 4px;"><span>${escapeHtml(t('endpoint'))}</span>: ${escapeHtml(p.ollamaEndpoint || 'http://localhost:11434/v1')}</div>`;
            } else if (p.type === 'ollama-cloud') {
                details = `<div style="font-size: 12px; opacity: 0.7; margin-top: 4px;"><span>${escapeHtml(t('endpoint'))}</span>: https://ollama.com/v1</div>`;
            } else if (p.type === 'openai-compatible') {
                details = `<div style="font-size: 12px; opacity: 0.7; margin-top: 4px;"><span>${escapeHtml(t('endpoint'))}</span>: ${escapeHtml(p.openaiCompatibleEndpoint || '')}</div>`;
            }

            div.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: flex-start; width: 100%;">
                    <div style="flex: 1; min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <span class="command-name" style="font-size: 16px; font-weight: 700; color: var(--text-primary);">${escapeHtml(providerDisplayName)}</span>
                            <span style="font-size: 12px; opacity: 0.8; padding: 2px 6px; background: rgba(255,255,255,0.08); border-radius: 4px; font-weight: 600;">${escapeHtml(typeLabel)}</span>
                        </div>
                        ${details}
                        <div style="margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px;">
                            ${modelsHtml}
                        </div>
                    </div>
                    <div class="command-actions" style="flex-shrink: 0; margin-left: 16px; display: flex; gap: 8px;">
                        <button class="btn-secondary btn-small" data-action="edit-provider" data-id="${escapeHtml(p.id)}">
                            ✏️ ${escapeHtml(t('edit'))}
                        </button>
                        <button class="btn-danger btn-small" data-action="delete-provider" data-id="${escapeHtml(p.id)}">
                            ✕ ${escapeHtml(t('delete'))}
                        </button>
                    </div>
                </div>
            `;

            providersList.appendChild(div);
        });
    }

    // Provider modal handling
    async function openProviderModal(provider = null) {
        currentEditingProvider = provider;
        const encryptionKey = await getOrCreateEncryptionKey();

        // Reset fields
        if (modalProviderTestResult) {
            modalProviderTestResult.textContent = '';
            modalProviderTestResult.style.display = 'none';
        }
        modalProviderName.value = '';
        modalProviderType.value = 'gemini';
        modalGeminiApiKey.value = '';
        modalGeminiGoogleSearch.checked = false;
        resetGeminiWarningSync();
        modalAnthropicWebSearch.checked = false;
        modalOllamaCloudWebSearch.checked = false;
        modalOpenaiApiKey.value = '';
        modalAzureApiKey.value = '';
        modalAzureEndpoint.value = '';
        modalAzureDeployment.value = '';
        modalAzureApiVersion.value = '2024-10-21';
        modalOpenaiCompatibleEndpoint.value = 'http://localhost:11434/v1';
        modalOpenaiCompatibleApiKey.value = '';
        modalOpenaiCompatibleModel.value = '';

        modalAnthropicApiKey.value = '';
        modalDeepseekApiKey.value = '';
        modalOpenrouterApiKey.value = '';
        modalGroqApiKey.value = '';
        modalMistralApiKey.value = '';
        modalMetaApiKey.value = '';
        modalOllamaCloudApiKey.value = '';
        modalOllamaEndpoint.value = 'http://localhost:11434/v1';
        modalOllamaModel.value = '';

        // Uncheck checkboxes
        modalGeminiModelsList.innerHTML = '';
        modalOpenaiModelsList.innerHTML = '';
        modalAnthropicModelsList.innerHTML = '';
        modalDeepseekModelsList.innerHTML = '';
        modalOpenrouterModelsList.innerHTML = '';
        modalGroqModelsList.innerHTML = '';
        modalMistralModelsList.innerHTML = '';
        modalMetaModelsList.innerHTML = '';
        modalOllamaCloudModelsList.innerHTML = '';
        modalOpenaiCompatibleModelsList.innerHTML = '';

        modalOpenaiCompatibleModelInputGroup.style.display = 'block';
        modalOpenaiCompatibleModelsListGroup.style.display = 'none';

        if (provider) {
            providerModalTitle.textContent = t('editProviderTitle');
            modalProviderName.value = provider.name || '';
            modalProviderType.value = provider.type;

            let decryptedKey = '';
            if (provider.apiKey) {
                try {
                    decryptedKey = await decryptApiKey(provider.apiKey, encryptionKey);
                } catch (e) {
                    console.error('Decryption failed', e);
                    decryptedKey = typeof provider.apiKey === 'string' ? provider.apiKey : '';
                }
            }

            const configuredModels = provider.models || [];
            const predefinedModels = PREDEFINED_MODELS[provider.type] || [];
            const combinedModels = Array.from(new Set([...predefinedModels, ...configuredModels]));

            if (provider.type === 'gemini') {
                modalGeminiApiKey.value = decryptedKey;
                renderModalModelsList(modalGeminiModelsList, combinedModels, configuredModels);
                modalGeminiGoogleSearch.checked = !!provider.googleSearchEnabled;
                syncGeminiGoogleSearchWarning({ probeIfNeeded: modalGeminiGoogleSearch.checked });
            } else if (provider.type === 'openai') {
                modalOpenaiApiKey.value = decryptedKey;
                renderModalModelsList(modalOpenaiModelsList, combinedModels, configuredModels);
            } else if (provider.type === 'azure') {
                modalAzureApiKey.value = decryptedKey;
                modalAzureEndpoint.value = provider.azureEndpoint || '';
                modalAzureDeployment.value = provider.azureDeployment || '';
                modalAzureApiVersion.value = provider.azureApiVersion || '2024-10-21';
            } else if (provider.type === 'openai-compatible') {
                modalOpenaiCompatibleEndpoint.value = provider.openaiCompatibleEndpoint || 'http://localhost:11434/v1';
                modalOpenaiCompatibleApiKey.value = decryptedKey;
                const configuredModels = provider.models || [];
                if (configuredModels.length > 1) {
                    modalOpenaiCompatibleModelInputGroup.style.display = 'none';
                    modalOpenaiCompatibleModelsListGroup.style.display = 'block';
                    renderModalModelsList(modalOpenaiCompatibleModelsList, configuredModels, configuredModels);
                    modalOpenaiCompatibleModel.value = '';
                } else {
                    modalOpenaiCompatibleModelInputGroup.style.display = 'block';
                    modalOpenaiCompatibleModelsListGroup.style.display = 'none';
                    modalOpenaiCompatibleModel.value = provider.openaiCompatibleModel || (configuredModels[0] || '');
                }
            } else if (provider.type === 'anthropic') {
                modalAnthropicApiKey.value = decryptedKey;
                renderModalModelsList(modalAnthropicModelsList, combinedModels, configuredModels);
                modalAnthropicWebSearch.checked = !!provider.webSearchEnabled;
            } else if (provider.type === 'deepseek') {
                modalDeepseekApiKey.value = decryptedKey;
                renderModalModelsList(modalDeepseekModelsList, combinedModels, configuredModels);
            } else if (provider.type === 'openrouter') {
                modalOpenrouterApiKey.value = decryptedKey;
                renderModalModelsList(modalOpenrouterModelsList, combinedModels, configuredModels);
            } else if (provider.type === 'groq') {
                modalGroqApiKey.value = decryptedKey;
                renderModalModelsList(modalGroqModelsList, combinedModels, configuredModels);
            } else if (provider.type === 'mistral') {
                modalMistralApiKey.value = decryptedKey;
                renderModalModelsList(modalMistralModelsList, combinedModels, configuredModels);
            } else if (provider.type === 'meta') {
                modalMetaApiKey.value = decryptedKey;
                renderModalModelsList(modalMetaModelsList, combinedModels, configuredModels);
            } else if (provider.type === 'ollama') {
                modalOllamaEndpoint.value = provider.ollamaEndpoint || 'http://localhost:11434/v1';
                modalOllamaModel.value = provider.ollamaModel || '';
            } else if (provider.type === 'ollama-cloud') {
                modalOllamaCloudApiKey.value = decryptedKey;
                renderModalModelsList(modalOllamaCloudModelsList, combinedModels, configuredModels);
                modalOllamaCloudWebSearch.checked = !!provider.webSearchEnabled;
            }
        } else {
            providerModalTitle.textContent = t('addProviderTitle');
            modalProviderName.value = getProviderDefaultName(modalProviderType.value);

            // Set Gemini defaults
            const geminiModels = [...(PREDEFINED_MODELS['gemini'] || [])];
            renderModalModelsList(modalGeminiModelsList, geminiModels, [geminiModels[0]]);

            // Set OpenAI defaults
            const openaiModels = [...(PREDEFINED_MODELS['openai'] || [])];
            renderModalModelsList(modalOpenaiModelsList, openaiModels, [openaiModels[0]]);

            // Set Anthropic defaults
            const anthropicModels = [...(PREDEFINED_MODELS['anthropic'] || [])];
            renderModalModelsList(modalAnthropicModelsList, anthropicModels, [anthropicModels[0]]);

            // Set DeepSeek defaults
            const deepseekModels = [...(PREDEFINED_MODELS['deepseek'] || [])];
            renderModalModelsList(modalDeepseekModelsList, deepseekModels, [deepseekModels[0]]);

            // Set OpenRouter defaults
            const openrouterModels = [...(PREDEFINED_MODELS['openrouter'] || [])];
            renderModalModelsList(modalOpenrouterModelsList, openrouterModels, [openrouterModels[0]]);

            // Set Groq defaults
            const groqModels = [...(PREDEFINED_MODELS['groq'] || [])];
            renderModalModelsList(modalGroqModelsList, groqModels, [groqModels[0]]);

            // Set Mistral defaults
            const mistralModels = [...(PREDEFINED_MODELS['mistral'] || [])];
            renderModalModelsList(modalMistralModelsList, mistralModels, [mistralModels[0]]);

            // Set Meta AI defaults
            const metaModels = [...(PREDEFINED_MODELS['meta'] || [])];
            renderModalModelsList(modalMetaModelsList, metaModels, [metaModels[0]]);

            // Set Ollama Cloud defaults
            const ollamaCloudModels = [...(PREDEFINED_MODELS['ollama-cloud'] || [])];
            renderModalModelsList(modalOllamaCloudModelsList, ollamaCloudModels, [ollamaCloudModels[0]]);
        }

        updateModalFieldsVisibility();
        providerModal.style.display = 'block';
    }

    function updateModalFieldsVisibility() {
        const type = modalProviderType.value;
        modalGeminiFields.style.display = type === 'gemini' ? 'block' : 'none';
        modalOpenaiFields.style.display = type === 'openai' ? 'block' : 'none';
        modalAzureFields.style.display = type === 'azure' ? 'block' : 'none';
        modalAnthropicFields.style.display = type === 'anthropic' ? 'block' : 'none';
        modalDeepseekFields.style.display = type === 'deepseek' ? 'block' : 'none';
        modalOpenrouterFields.style.display = type === 'openrouter' ? 'block' : 'none';
        modalGroqFields.style.display = type === 'groq' ? 'block' : 'none';
        modalMistralFields.style.display = type === 'mistral' ? 'block' : 'none';
        modalMetaFields.style.display = type === 'meta' ? 'block' : 'none';
        modalOllamaFields.style.display = type === 'ollama' ? 'block' : 'none';
        modalOllamaCloudFields.style.display = type === 'ollama-cloud' ? 'block' : 'none';
        modalOpenaiCompatibleFields.style.display = type === 'openai-compatible' ? 'block' : 'none';
    }

    function handleProviderTypeChange() {
        const optionTexts = Array.from(modalProviderType.options).map(opt => opt.text);
        const currentName = modalProviderName.value.trim();

        if (currentName === '' || optionTexts.includes(currentName) || Object.values(PROVIDER_DEFAULT_NAMES).includes(currentName)) {
            modalProviderName.value = getProviderDefaultName(modalProviderType.value);
        }

        updateModalFieldsVisibility();
        syncGeminiGoogleSearchWarning({ probeIfNeeded: modalProviderType.value === 'gemini' && modalGeminiGoogleSearch.checked });

        if (modalProviderTestResult) {
            modalProviderTestResult.textContent = '';
            modalProviderTestResult.style.display = 'none';
        }
    }

    async function saveProvider() {
        const name = modalProviderName.value.trim();
        const type = modalProviderType.value;
        const encryptionKey = await getOrCreateEncryptionKey();

        const providerData = {
            id: currentEditingProvider ? currentEditingProvider.id : 'provider_' + Date.now(),
            name: name || getProviderDefaultName(type),
            type: type
        };

        let apiKeyRaw = '';
        if (type === 'gemini') {
            apiKeyRaw = modalGeminiApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalGeminiModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
            providerData.googleSearchEnabled = modalGeminiGoogleSearch.checked;
        } else if (type === 'openai') {
            apiKeyRaw = modalOpenaiApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalOpenaiModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
        } else if (type === 'azure') {
            apiKeyRaw = modalAzureApiKey.value.trim();
            const rawEndpoint = modalAzureEndpoint.value.trim();
            const deployment = modalAzureDeployment.value.trim();
            const apiVersion = modalAzureApiVersion.value;

            if (!apiKeyRaw || !rawEndpoint || !deployment) {
                alert(t('azureFieldsRequired'));
                return;
            }
            let endpoint;
            try {
                endpoint = validateEndpointOrThrow(rawEndpoint);
            } catch (error) {
                alert(error.message);
                return;
            }
            providerData.azureEndpoint = endpoint;
            providerData.azureDeployment = deployment;
            providerData.azureApiVersion = apiVersion;
            providerData.models = [deployment];
        } else if (type === 'openai-compatible') {
            const rawEndpoint = modalOpenaiCompatibleEndpoint.value.trim();
            apiKeyRaw = modalOpenaiCompatibleApiKey.value.trim();

            if (!rawEndpoint) {
                alert(t('apiEndpointRequired'));
                return;
            }
            let endpoint;
            try {
                endpoint = validateEndpointOrThrow(rawEndpoint);
            } catch (error) {
                alert(error.message);
                return;
            }

            if (modalOpenaiCompatibleModelsListGroup.style.display !== 'none') {
                const selectedModels = [];
                modalOpenaiCompatibleModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                    selectedModels.push(cb.value);
                });
                if (selectedModels.length === 0) {
                    alert(t('modelSelectionRequired'));
                    return;
                }
                providerData.openaiCompatibleEndpoint = endpoint;
                providerData.openaiCompatibleModel = selectedModels[0];
                providerData.models = selectedModels;
            } else {
                const modelStr = modalOpenaiCompatibleModel.value.trim();
                if (!modelStr) {
                    alert(t('modelNameRequired'));
                    return;
                }
                const models = modelStr.split(/[,，]/).map(m => m.trim()).filter(Boolean);
                if (models.length === 0) {
                    alert(t('modelNameRequired'));
                    return;
                }
                providerData.openaiCompatibleEndpoint = endpoint;
                providerData.openaiCompatibleModel = models[0];
                providerData.models = models;
            }
        } else if (type === 'anthropic') {
            apiKeyRaw = modalAnthropicApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalAnthropicModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
            providerData.webSearchEnabled = modalAnthropicWebSearch.checked;
        } else if (type === 'deepseek') {
            apiKeyRaw = modalDeepseekApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalDeepseekModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
        } else if (type === 'openrouter') {
            apiKeyRaw = modalOpenrouterApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalOpenrouterModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
        } else if (type === 'groq') {
            apiKeyRaw = modalGroqApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalGroqModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
        } else if (type === 'mistral') {
            apiKeyRaw = modalMistralApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalMistralModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
        } else if (type === 'meta') {
            apiKeyRaw = modalMetaApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalMetaModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
        } else if (type === 'ollama') {
            const rawEndpoint = modalOllamaEndpoint.value.trim();
            const model = modalOllamaModel.value.trim();

            if (!rawEndpoint || !model) {
                alert(t('ollamaFieldsRequired'));
                return;
            }
            let endpoint;
            try {
                endpoint = validateEndpointOrThrow(rawEndpoint);
            } catch (error) {
                alert(error.message);
                return;
            }
            providerData.ollamaEndpoint = endpoint;
            providerData.ollamaModel = model;
            providerData.models = [model];
            apiKeyRaw = '';
        } else if (type === 'ollama-cloud') {
            apiKeyRaw = modalOllamaCloudApiKey.value.trim();
            if (!apiKeyRaw) {
                alert(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            const selectedModels = [];
            modalOllamaCloudModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                selectedModels.push(cb.value);
            });
            if (selectedModels.length === 0) {
                alert(t('providerModelRequired', { provider: getProviderTypeLabel(type) }));
                return;
            }
            providerData.models = selectedModels;
            providerData.webSearchEnabled = modalOllamaCloudWebSearch.checked;
        }

        if (apiKeyRaw) {
            try {
                providerData.apiKey = await encryptApiKey(apiKeyRaw, encryptionKey);
            } catch (err) {
                console.error('Encryption failed', err);
                providerData.apiKey = apiKeyRaw;
            }
        } else {
            providerData.apiKey = '';
        }

        if (currentEditingProvider) {
            const index = providers.findIndex(p => p.id === currentEditingProvider.id);
            if (index !== -1) {
                providers[index] = providerData;
            }
        } else {
            providers.push(providerData);
        }

        await chrome.storage.local.set({ PROVIDERS: providers });

        const activeResult = await chrome.storage.local.get(['ACTIVE_PROVIDER_ID', 'ACTIVE_MODEL']);
        let activeProviderId = activeResult.ACTIVE_PROVIDER_ID || '';
        let activeModel = activeResult.ACTIVE_MODEL || '';

        let activeValid = false;
        const currentActiveProvider = providers.find(p => p.id === activeProviderId);
        if (currentActiveProvider) {
            if (currentActiveProvider.models && currentActiveProvider.models.includes(activeModel)) {
                activeValid = true;
            }
        }

        if (!activeValid && providers.length > 0) {
            activeProviderId = providers[0].id;
            activeModel = providers[0].models ? providers[0].models[0] : '';
            await chrome.storage.local.set({
                ACTIVE_PROVIDER_ID: activeProviderId,
                ACTIVE_MODEL: activeModel
            });
        }

        resetGeminiWarningSync();
        providerModal.style.display = 'none';
        currentEditingProvider = null;
        renderProviders(activeProviderId, activeModel);
        showLocalizedStatus('providerSaved', undefined, 'success');
    }

    async function testProviderConnection() {
        const type = modalProviderType.value;

        // Clear previous results
        modalProviderTestResult.textContent = '';
        modalProviderTestResult.style.display = 'none';

        // Disable button and show status
        modalProviderTest.disabled = true;
        const originalText = modalProviderTest.textContent;
        modalProviderTest.textContent = t('testing');

        try {
            let response;
            let url = '';
            const headers = {};
            let method = 'GET';
            let body = null;

            if (type === 'gemini') {
                const apiKey = modalGeminiApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;
            } else if (type === 'openai') {
                const apiKey = modalOpenaiApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://api.openai.com/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
            } else if (type === 'anthropic') {
                const apiKey = modalAnthropicApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://api.anthropic.com/v1/models';
                headers['x-api-key'] = apiKey;
                headers['anthropic-version'] = '2023-06-01';
                headers['anthropic-dangerous-direct-browser-access'] = 'true';
            } else if (type === 'deepseek') {
                const apiKey = modalDeepseekApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://api.deepseek.com/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
            } else if (type === 'openrouter') {
                const apiKey = modalOpenrouterApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://openrouter.ai/api/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
            } else if (type === 'groq') {
                const apiKey = modalGroqApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://api.groq.com/openai/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
            } else if (type === 'mistral') {
                const apiKey = modalMistralApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://api.mistral.ai/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
            } else if (type === 'meta') {
                const apiKey = modalMetaApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://api.meta.ai/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
            } else if (type === 'ollama-cloud') {
                const apiKey = modalOllamaCloudApiKey.value.trim();
                if (!apiKey) {
                    throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(type) }));
                }
                url = 'https://ollama.com/v1/models';
                headers['Authorization'] = `Bearer ${apiKey}`;
            } else if (type === 'azure') {
                const apiKey = modalAzureApiKey.value.trim();
                const endpoint = modalAzureEndpoint.value.trim();
                const deployment = modalAzureDeployment.value.trim();
                const apiVersion = modalAzureApiVersion.value;

                if (!apiKey || !endpoint || !deployment) {
                    throw new Error(t('azureFieldsRequired'));
                }

                const useResponsesApi = shouldUseResponsesApi(deployment);
                const azureApiVersionForRequest = useResponsesApi ? getAzureResponsesApiVersion(apiVersion) : apiVersion;
                const azureEndpoint = validateEndpointOrThrow(endpoint).replace(/\/$/, '');

                if (useResponsesApi) {
                    url = `${azureEndpoint}/openai/v1/responses?api-version=${azureApiVersionForRequest}`;
                    method = 'POST';
                    headers['Content-Type'] = 'application/json';
                    headers['api-key'] = apiKey;
                    body = JSON.stringify({
                        model: deployment,
                        input: [{
                            type: 'message',
                            role: 'user',
                            content: [{ type: 'input_text', text: 'Ping' }]
                        }],
                        max_output_tokens: 16
                    });
                } else {
                    url = `${azureEndpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;
                    method = 'POST';
                    headers['Content-Type'] = 'application/json';
                    headers['api-key'] = apiKey;
                    body = JSON.stringify({
                        messages: [{ role: 'user', content: 'Ping' }],
                        max_tokens: 1
                    });
                }
            } else if (type === 'ollama') {
                const endpoint = validateEndpointOrThrow(modalOllamaEndpoint.value.trim() || 'http://localhost:11434/v1');
                const model = modalOllamaModel.value.trim();
                if (!model) {
                    throw new Error(t('ollamaModelRequired'));
                }
                url = `${endpoint}/models`;
            } else if (type === 'openai-compatible') {
                const endpoint = modalOpenaiCompatibleEndpoint.value.trim();
                const apiKey = modalOpenaiCompatibleApiKey.value.trim();

                if (!endpoint) {
                    throw new Error(t('apiEndpointRequired'));
                }

                const validatedEndpoint = validateEndpointOrThrow(endpoint);
                url = validatedEndpoint.endsWith('/models') ? validatedEndpoint : `${validatedEndpoint.replace(/\/$/, '')}/models`;
                if (apiKey) {
                    headers['Authorization'] = `Bearer ${apiKey}`;
                }
            } else {
                throw new Error(t('unknownProviderType'));
            }

            // Perform request
            const fetchOptions = { method, headers, redirect: 'error' };
            if (body) {
                fetchOptions.body = body;
            }

            if (type === 'ollama') {
                try {
                    response = await fetch(url, fetchOptions);
                    if (!response.ok) {
                        throw new Error();
                    }
                } catch (e) {
                    const baseUrl = url.replace(/\/models$/, '').replace(/\/v1\/?$/, '');
                    response = await fetch(`${baseUrl}/api/tags`, { redirect: 'error' });
                }
            } else {
                response = await fetch(url, fetchOptions);
            }

            if (!response.ok) {
                let errText = '';
                try {
                    errText = await response.text();
                    try {
                        const parsed = JSON.parse(errText);
                        if (parsed.error && parsed.error.message) {
                            errText = parsed.error.message;
                        } else if (parsed.error && typeof parsed.error === 'string') {
                            errText = parsed.error;
                        } else if (parsed.message) {
                            errText = parsed.message;
                        }
                    } catch (_) {
                        // ignore JSON parsing errors
                    }
                } catch (_) {
                    // ignore response reading errors
                }

                throw new Error(errText || t('httpError', {
                    status: response.status,
                    statusText: response.statusText
                }));
            }

            if (type === 'gemini') {
                await probeGeminiApiKeyTier(modalGeminiApiKey.value.trim(), { forceRefresh: true });
                await syncGeminiGoogleSearchWarning({ probeIfNeeded: false });
            }

            // Connection test succeeded!
            modalProviderTestResult.textContent = t('connectionTestSucceeded');
            modalProviderTestResult.style.color = 'var(--success-color)';
            modalProviderTestResult.style.display = 'inline-block';
        } catch (err) {
            console.error('Connection test failed details:', err);

            const errorMsg = err.message || err;
            modalProviderTestResult.textContent = t('connectionTestFailed', { error: errorMsg });
            modalProviderTestResult.style.color = 'var(--danger-color)';
            modalProviderTestResult.style.display = 'inline-block';
        } finally {
            modalProviderTest.disabled = false;
            modalProviderTest.textContent = originalText;
        }
    }

    async function deleteProvider(id) {
        const providerName = getProviderDisplayName(providers.find(p => p.id === id));
        if (confirm(t('deleteProviderConfirm', { provider: providerName }))) {
            const index = providers.findIndex(p => p.id === id);
            if (index !== -1) {
                providers.splice(index, 1);
                await chrome.storage.local.set({ PROVIDERS: providers });

                const activeResult = await chrome.storage.local.get(['ACTIVE_PROVIDER_ID', 'ACTIVE_MODEL']);
                let activeProviderId = activeResult.ACTIVE_PROVIDER_ID || '';
                let activeModel = activeResult.ACTIVE_MODEL || '';

                if (activeProviderId === id || providers.length === 0) {
                    if (providers.length > 0) {
                        activeProviderId = providers[0].id;
                        activeModel = providers[0].models ? providers[0].models[0] : '';
                    } else {
                        activeProviderId = '';
                        activeModel = '';
                    }
                    await chrome.storage.local.set({
                        ACTIVE_PROVIDER_ID: activeProviderId,
                        ACTIVE_MODEL: activeModel
                    });
                }

                renderProviders(activeProviderId, activeModel);
                showLocalizedStatus('providerDeleted', undefined, 'success');
            }
        }
    }

    providersList.addEventListener('click', async (e) => {
        const target = e.target;

        if (target.classList.contains('model-badge')) {
            const providerId = target.dataset.providerId;
            const model = target.dataset.model;

            await chrome.storage.local.set({
                ACTIVE_PROVIDER_ID: providerId,
                ACTIVE_MODEL: model
            });

            renderProviders(providerId, model);
            showLocalizedStatus('activeModelChanged', { model }, 'success');
            return;
        }

        const button = target.closest('button');
        if (!button) {return;}

        const action = button.dataset.action;
        const id = button.dataset.id;

        if (action === 'edit-provider') {
            const provider = providers.find(p => p.id === id);
            if (provider) {
                openProviderModal(provider);
            }
        } else if (action === 'delete-provider') {
            deleteProvider(id);
        }
    });

    function renderModalModelsList(container, models, checkedModels = []) {
        container.innerHTML = '';

        sortModelIdsDescending(models).forEach(modelName => {
            const isChecked = checkedModels.includes(modelName);
            const label = document.createElement('label');
            label.style.fontWeight = 'normal';
            label.style.display = 'flex';
            label.style.alignItems = 'center';
            label.style.gap = '8px';
            label.style.fontSize = '13px';
            label.style.color = 'var(--text-primary)';
            label.style.cursor = 'pointer';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = modelName;
            checkbox.checked = isChecked;

            label.appendChild(checkbox);
            label.appendChild(document.createTextNode(' ' + modelName));
            container.appendChild(label);
        });
    }

    async function handleModelAction(e) {
        const btn = e.currentTarget;
        const providerType = btn.dataset.providerType;
        const action = btn.dataset.action;

        if (action === 'switch-to-manual-input') {
            switchToManualInput(providerType);
            return;
        }

        btn.disabled = true;
        const originalText = btn.textContent;
        btn.textContent = t('processing');

        try {
            if (action === 'fetch-models') {
                await fetchAndRenderModels(providerType);
            } else if (action === 'add-custom-model') {
                addCustomModelName(providerType);
            } else if (action === 'fetch-custom-models') {
                await fetchCustomEndpointModels(providerType);
            }
        } catch (err) {
            console.error('Model action failed', err);
            alert(t('modelActionFailed', { error: err.message || err }));
        } finally {
            btn.disabled = false;
            btn.textContent = originalText;
        }
    }

    function switchToManualInput(providerType) {
        if (providerType === 'openai-compatible') {
            const checkedModels = [];
            modalOpenaiCompatibleModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                checkedModels.push(cb.value);
            });

            modalOpenaiCompatibleModelInputGroup.style.display = 'block';
            modalOpenaiCompatibleModelsListGroup.style.display = 'none';

            if (checkedModels.length > 0) {
                modalOpenaiCompatibleModel.value = checkedModels.join(', ');
            }
        }
    }

    async function fetchAndRenderModels(providerType) {
        let apiKey = '';
        let url = '';
        const headers = {};

        // 1. Get API Key based on providerType
        if (providerType === 'gemini') {
            apiKey = modalGeminiApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;
        } else if (providerType === 'openai') {
            apiKey = modalOpenaiApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://api.openai.com/v1/models';
            headers['Authorization'] = `Bearer ${apiKey}`;
        } else if (providerType === 'anthropic') {
            apiKey = modalAnthropicApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://api.anthropic.com/v1/models';
            headers['x-api-key'] = apiKey;
            headers['anthropic-version'] = '2023-06-01';
            headers['anthropic-dangerous-direct-browser-access'] = 'true';
        } else if (providerType === 'deepseek') {
            apiKey = modalDeepseekApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://api.deepseek.com/v1/models';
            headers['Authorization'] = `Bearer ${apiKey}`;
        } else if (providerType === 'openrouter') {
            apiKey = modalOpenrouterApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://openrouter.ai/api/v1/models';
            headers['Authorization'] = `Bearer ${apiKey}`;
        } else if (providerType === 'groq') {
            apiKey = modalGroqApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://api.groq.com/openai/v1/models';
            headers['Authorization'] = `Bearer ${apiKey}`;
        } else if (providerType === 'mistral') {
            apiKey = modalMistralApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://api.mistral.ai/v1/models';
            headers['Authorization'] = `Bearer ${apiKey}`;
        } else if (providerType === 'meta') {
            apiKey = modalMetaApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://api.meta.ai/v1/models';
            headers['Authorization'] = `Bearer ${apiKey}`;
        } else if (providerType === 'ollama-cloud') {
            apiKey = modalOllamaCloudApiKey.value.trim();
            if (!apiKey) {throw new Error(t('providerApiKeyRequired', { provider: getProviderTypeLabel(providerType) }));}
            url = 'https://ollama.com/v1/models';
            headers['Authorization'] = `Bearer ${apiKey}`;
        }

        // 2. Fetch from API
        const response = await fetch(url, { headers, redirect: 'error' });
        if (!response.ok) {
            const errText = await response.text();
            throw new Error(t('apiResponseError', { status: response.status, error: errText || '' }));
        }

        const data = await response.json();
        let models = [];
        let rawModelEntries = [];

        if (providerType === 'gemini') {
            if (data.models && Array.isArray(data.models)) {
                rawModelEntries = data.models.filter(isGeminiChatModel);
                models = rawModelEntries.map(m => m.name.replace(/^models\//, ''));
            }
        } else if (['openai', 'deepseek', 'openrouter', 'groq', 'anthropic', 'mistral', 'meta', 'ollama-cloud'].includes(providerType)) {
            const list = data.data || data.models || [];
            if (Array.isArray(list)) {
                rawModelEntries = list;
                models = list.map(m => m.id || m.name).filter(Boolean);
            }
        }

        if (models.length === 0) {
            throw new Error(t('noModelsFound'));
        }

        await saveDiscoveredModelContextWindows(providerType, rawModelEntries);

        // Get container
        const container = getModelListContainer(providerType);
        if (!container) {return;}

        // Get current checked states
        const checkedModels = [];
        container.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
            checkedModels.push(cb.value);
        });

        // Get all models current in container
        const currentModels = [];
        container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            currentModels.push(cb.value);
        });

        // Merge, deduplicate, sort
        const combinedModels = Array.from(new Set([
            ...(PREDEFINED_MODELS[providerType] || []),
            ...currentModels,
            ...models
        ]));

        renderModalModelsList(container, combinedModels, checkedModels);
        showLocalizedStatus('modelsLoaded', { count: models.length }, 'success');
    }

    function addCustomModelName(providerType) {
        const modelName = prompt(t('customModelNamePrompt'));
        if (modelName === null) {return;} // User cancelled
        const trimmed = modelName.trim();
        if (!trimmed) {
            alert(t('modelNameRequired'));
            return;
        }

        const container = getModelListContainer(providerType);
        if (!container) {return;}

        // Get current checked states
        const checkedModels = [];
        container.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
            checkedModels.push(cb.value);
        });

        // Get all models current in container
        const currentModels = [];
        container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            currentModels.push(cb.value);
        });

        // Add the new custom model if it's not already in the list
        if (!currentModels.includes(trimmed)) {
            currentModels.push(trimmed);
        }

        // Also check it automatically as standard UX
        if (!checkedModels.includes(trimmed)) {
            checkedModels.push(trimmed);
        }

        // Re-render
        renderModalModelsList(container, currentModels, checkedModels);
        showLocalizedStatus('customModelAdded', { model: trimmed }, 'success');
    }

    async function fetchCustomEndpointModels(providerType) {
        let endpoint = '';
        let apiKey = '';
        const headers = {};

        if (providerType === 'ollama') {
            endpoint = validateEndpointOrThrow(modalOllamaEndpoint.value.trim() || 'http://localhost:11434/v1');
        } else if (providerType === 'openai-compatible') {
            const rawEndpoint = modalOpenaiCompatibleEndpoint.value.trim();
            if (!rawEndpoint) {throw new Error(t('apiEndpointRequired'));}
            endpoint = validateEndpointOrThrow(rawEndpoint);
            apiKey = modalOpenaiCompatibleApiKey.value.trim();
            if (apiKey) {
                headers['Authorization'] = `Bearer ${apiKey}`;
            }
        }

        let models = [];
        if (providerType === 'ollama') {
            try {
                const response = await fetch(`${endpoint}/models`, { redirect: 'error' });
                if (response.ok) {
                    const data = await response.json();
                    if (data.data && Array.isArray(data.data)) {
                        models = data.data.map(m => m.id || m.name).filter(Boolean);
                    }
                } else {
                    throw new Error();
                }
            } catch (e) {
                const baseUrl = endpoint.replace(/\/v1\/?$/, '');
                const response = await fetch(`${baseUrl}/api/tags`, { redirect: 'error' });
                if (!response.ok) {throw new Error(t('ollamaConnectionFailed'));}
                const data = await response.json();
                if (data.models && Array.isArray(data.models)) {
                    models = data.models.map(m => m.name || m.model).filter(Boolean);
                }
            }
        } else {
            const url = endpoint.endsWith('/models') ? endpoint : `${endpoint.replace(/\/$/, '')}/models`;
            const response = await fetch(url, { headers, redirect: 'error' });
            if (!response.ok) {
                const errText = await response.text();
                throw new Error(t('apiResponseError', { status: response.status, error: errText || '' }));
            }
            const data = await response.json();
            const list = data.data || data.models || [];
            if (Array.isArray(list)) {
                await saveDiscoveredModelContextWindows(providerType, list);
                models = list.map(m => m.id || m.name).filter(Boolean);
            }
        }

        if (models.length === 0) {
            throw new Error(t('noModelsFound'));
        }

        if (providerType === 'ollama') {
            models = sortModelIdsDescending(models);
            const promptMsg = `${t('loadedModelsPrompt')}\n\n${models.join('\n')}`;
            const currentVal = modalOllamaModel.value;
            const choice = prompt(promptMsg, currentVal || models[0]);
            if (choice !== null) {
                const trimmedChoice = choice.trim();
                if (trimmedChoice) {
                    modalOllamaModel.value = trimmedChoice;
                    showLocalizedStatus('modelSelected', { model: trimmedChoice }, 'success');
                }
            }
        } else {
            modalOpenaiCompatibleModelInputGroup.style.display = 'none';
            modalOpenaiCompatibleModelsListGroup.style.display = 'block';

            const checkedModels = [];
            const textVal = modalOpenaiCompatibleModel.value.trim();
            if (textVal) {
                const parsedTextModels = textVal.split(/[,，]/).map(m => m.trim()).filter(Boolean);
                parsedTextModels.forEach(m => {
                    if (!checkedModels.includes(m)) {
                        checkedModels.push(m);
                    }
                });
            }
            modalOpenaiCompatibleModelsList.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
                const val = cb.value.trim();
                if (val && !checkedModels.includes(val)) {
                    checkedModels.push(val);
                }
            });

            // Merge fetched models list with checked/manual models and deduplicate
            const combinedModels = Array.from(new Set([...models, ...checkedModels]));

            renderModalModelsList(modalOpenaiCompatibleModelsList, combinedModels, checkedModels);
            showLocalizedStatus('modelsLoaded', { count: models.length }, 'success');
        }
    }

    function getModelListContainer(providerType) {
        if (providerType === 'gemini') {return modalGeminiModelsList;}
        if (providerType === 'openai') {return modalOpenaiModelsList;}
        if (providerType === 'anthropic') {return modalAnthropicModelsList;}
        if (providerType === 'deepseek') {return modalDeepseekModelsList;}
        if (providerType === 'openrouter') {return modalOpenrouterModelsList;}
        if (providerType === 'groq') {return modalGroqModelsList;}
        if (providerType === 'mistral') {return modalMistralModelsList;}
        if (providerType === 'meta') {return modalMetaModelsList;}
        if (providerType === 'ollama-cloud') {return modalOllamaCloudModelsList;}
        if (providerType === 'openai-compatible') {return modalOpenaiCompatibleModelsList;}
        return null;
    }

    async function migrateOldSettings() {
        const result = await chrome.storage.local.get([
            'PROVIDERS',
            'PROVIDER',
            'GEMINI_API_KEY', 'GEMINI_MODEL',
            'OPENAI_API_KEY', 'OPENAI_MODEL',
            'AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_DEPLOYMENT', 'AZURE_OPENAI_API_VERSION',
            'OPENAI_COMPATIBLE_API_KEY', 'OPENAI_COMPATIBLE_ENDPOINT', 'OPENAI_COMPATIBLE_MODEL'
        ]);

        if (result.PROVIDERS && Array.isArray(result.PROVIDERS)) {
            return result.PROVIDERS;
        }

        const migratedProviders = [];
        let activeProviderId = '';
        let activeModel = '';

        if (result.GEMINI_API_KEY || result.GEMINI_MODEL) {
            const id = 'provider_gemini_default';
            const model = result.GEMINI_MODEL || 'gemini-flash-lite-latest';
            migratedProviders.push({
                id,
                name: 'Google Gemini',
                type: 'gemini',
                apiKey: result.GEMINI_API_KEY || '',
                models: [model]
            });
            if (result.PROVIDER === 'gemini' || !result.PROVIDER) {
                activeProviderId = id;
                activeModel = model;
            }
        }

        if (result.OPENAI_API_KEY || result.OPENAI_MODEL) {
            const id = 'provider_openai_default';
            const model = result.OPENAI_MODEL || 'gpt-4o-mini';
            migratedProviders.push({
                id,
                name: 'OpenAI',
                type: 'openai',
                apiKey: result.OPENAI_API_KEY || '',
                models: [model]
            });
            if (result.PROVIDER === 'openai') {
                activeProviderId = id;
                activeModel = model;
            }
        }

        if (result.AZURE_OPENAI_API_KEY || result.AZURE_OPENAI_ENDPOINT) {
            const id = 'provider_azure_default';
            const deployment = result.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o-mini';
            migratedProviders.push({
                id,
                name: 'Azure OpenAI',
                type: 'azure',
                apiKey: result.AZURE_OPENAI_API_KEY || '',
                azureEndpoint: result.AZURE_OPENAI_ENDPOINT || '',
                azureDeployment: deployment,
                azureApiVersion: result.AZURE_OPENAI_API_VERSION || '2024-10-21',
                models: [deployment]
            });
            if (result.PROVIDER === 'azure') {
                activeProviderId = id;
                activeModel = deployment;
            }
        }

        if (result.OPENAI_COMPATIBLE_ENDPOINT || result.OPENAI_COMPATIBLE_MODEL) {
            const id = 'provider_openai_compatible_default';
            const model = result.OPENAI_COMPATIBLE_MODEL || '';
            migratedProviders.push({
                id,
                name: 'OpenAI Compatible',
                type: 'openai-compatible',
                apiKey: result.OPENAI_COMPATIBLE_API_KEY || '',
                openaiCompatibleEndpoint: result.OPENAI_COMPATIBLE_ENDPOINT || 'http://localhost:11434/v1',
                openaiCompatibleModel: model,
                models: [model]
            });
            if (result.PROVIDER === 'openai-compatible') {
                activeProviderId = id;
                activeModel = model;
            }
        }

        if (migratedProviders.length === 0) {
            const id = 'provider_gemini_default';
            const model = 'gemini-flash-lite-latest';
            migratedProviders.push({
                id,
                name: 'Google Gemini',
                type: 'gemini',
                apiKey: '',
                models: [model]
            });
            activeProviderId = id;
            activeModel = model;
        }

        if (!activeProviderId) {
            activeProviderId = migratedProviders[0].id;
            activeModel = migratedProviders[0].models ? migratedProviders[0].models[0] : '';
        }

        await chrome.storage.local.set({
            PROVIDERS: migratedProviders,
            ACTIVE_PROVIDER_ID: activeProviderId,
            ACTIVE_MODEL: activeModel
        });

        return migratedProviders;
    }
});

'use strict';

// take_screenshot 的純函式（#46）：參數整理、輸出尺寸、切圖與標籤位置。
// 不碰 DOM、不碰 chrome.*，可用 Node require 直接測試；實際擷取由 screenshot-capture.js 負責。

(function initAskPageScreenshotPlan(root) {

    const MODES = Object.freeze(['viewport', 'full_page', 'scroll', 'element', 'region', 'selection']);

    const LIMITS = Object.freeze({
        // 供應商會自動縮小過大的圖片（Claude 標準解析度：長邊 1568 px、1568 tokens）。
        // 1280×896 約為 1472 tokens，維持在門檻內，圖片不會再被縮小。
        readableWidth: 1280,
        readableHeight: 896,
        readableMaxImages: 6,
        overviewEdge: 1568,
        overviewTokens: 1568,
        tokenPatch: 28,
        // 總覽圖的單欄寬度低於這個值時改用多欄排列，避免長頁面縮成細長條。
        overviewMinColumnWidth: 480,
        overviewMaxColumns: 6,
        overviewColumnGap: 16,
        // 內容只比單張上限高一些時，縮小成一張比切成兩張好讀。
        fitSingleRatio: 1.5,
        defaultSegments: 4,
        maxSegments: 10,
        fullPageMaxSegments: 20,
        maxPadding: 200,
        defaultPadding: 8,
        maxWaitMs: 3000,
        maxLabels: 80,
        // 瀏覽器對單張畫布的邊長與面積都有上限，合併原圖時超過就分成多張。
        originalMaxEdge: 16384,
        originalMaxPixels: 64 * 1024 * 1024
    });

    // 各 mode 會用到的參數；其餘參數忽略並提醒模型。
    const MODE_PARAMS = Object.freeze({
        viewport: ['label_refs'],
        full_page: [],
        scroll: ['ref', 'selector', 'start_y', 'max_segments'],
        element: ['ref', 'selector', 'padding', 'label_refs'],
        region: ['x', 'y', 'width', 'height', 'label_refs'],
        selection: ['padding']
    });
    const COMMON_PARAMS = Object.freeze(['mode', 'detail', 'wait_ms']);

    function isProvided(value) {
        return value !== undefined && value !== null && value !== '';
    }

    function toFiniteNumber(value) {
        if (!isProvided(value) || typeof value === 'boolean') {
            return null;
        }
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function toBoolean(value) {
        return value === true || String(value ?? '').trim().toLowerCase() === 'true';
    }

    // 模型送來的參數不可信任：缺少必要參數時回傳可修正的錯誤，超出範圍時調整並提醒。
    function normalizeScreenshotArgs(args = {}) {
        const warnings = [];
        const mode = String(args?.mode ?? '').trim().toLowerCase();
        if (!MODES.includes(mode)) {
            return { error: `mode 必須是 ${MODES.join('、')} 其中之一。`, warnings };
        }

        const readInteger = (name, { min, max, fallback }) => {
            if (!isProvided(args[name])) {
                return fallback;
            }
            const number = toFiniteNumber(args[name]);
            if (number === null) {
                warnings.push(`${name} 不是有效的數字，已改用預設值。`);
                return fallback;
            }
            const clamped = Math.min(max, Math.max(min, Math.round(number)));
            if (clamped !== Math.round(number)) {
                warnings.push(`${name} 超出範圍，已調整為 ${clamped}。`);
            }
            return clamped;
        };

        const allowed = [...COMMON_PARAMS, ...MODE_PARAMS[mode]];
        const known = new Set([...COMMON_PARAMS, ...Object.values(MODE_PARAMS).flat()]);
        // 模型常把所有參數都填上預設值；只提醒真的有填值的項目。
        const ignored = Object.keys(args).filter((name) => (
            known.has(name) && !allowed.includes(name) && isProvided(args[name]) && args[name] !== false
        ));
        if (ignored.length) {
            warnings.push(`mode 為 ${mode} 時不使用 ${ignored.join('、')}，已忽略。`);
        }

        const defaultDetail = mode === 'full_page' ? 'overview' : 'readable';
        let detail = String(args.detail ?? '').trim().toLowerCase();
        if (detail !== 'readable' && detail !== 'overview') {
            if (detail) {
                warnings.push(`detail 只接受 readable 或 overview，已改用 ${defaultDetail}。`);
            }
            detail = defaultDetail;
        }

        const options = {
            mode,
            detail,
            waitMs: readInteger('wait_ms', { min: 0, max: LIMITS.maxWaitMs, fallback: 0 })
        };

        if (allowed.includes('ref')) {
            options.ref = String(args.ref ?? '').trim();
            options.selector = options.ref ? '' : String(args.selector ?? '').trim();
        }
        if (mode === 'element' && !options.ref && !options.selector) {
            return { error: 'mode 為 element 時必須提供 ref 或 selector，請先用 find 取得 ref。', warnings };
        }
        if (allowed.includes('padding')) {
            options.padding = readInteger('padding', { min: 0, max: LIMITS.maxPadding, fallback: LIMITS.defaultPadding });
        }
        if (allowed.includes('label_refs')) {
            options.labelRefs = toBoolean(args.label_refs);
        }
        if (mode === 'scroll') {
            options.startY = readInteger('start_y', { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: null });
            options.maxSegments = readInteger('max_segments', { min: 1, max: LIMITS.maxSegments, fallback: LIMITS.defaultSegments });
        }
        if (mode === 'region') {
            const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => toFiniteNumber(args[name]));
            if ([x, y, width, height].includes(null) || width <= 0 || height <= 0) {
                return { error: 'mode 為 region 時必須提供 x、y、width、height，且 width 與 height 要大於 0。', warnings };
            }
            options.region = { x, y, width, height };
        }

        return { options, warnings };
    }

    function intersectRects(a, b) {
        const x = Math.max(a.x, b.x);
        const y = Math.max(a.y, b.y);
        const width = Math.min(a.x + a.width, b.x + b.width) - x;
        const height = Math.min(a.y + a.height, b.y + b.height) - y;
        return width > 0 && height > 0 ? { x, y, width, height } : null;
    }

    // CSS px 矩形換算成截圖上的像素矩形。比例由截圖實際寬度推算，同時涵蓋 DPR 與瀏覽器縮放。
    // 依 CSS 的裁切規則縮小矩形。position 為目標的定位方式；ancestors 由內而外，每項為
    // { position, transformed, clipsX, clipsY, box }。absolute 與 fixed 不受非包含區塊的上層裁切。
    // 完全被裁掉時回傳 null。
    function clipRectByAncestors(rect, position, ancestors) {
        let clipped = rect;
        let current = position;
        for (const ancestor of ancestors) {
            const isContainingBlock = ancestor.transformed
                || (current !== 'fixed' && (current !== 'absolute' || ancestor.position !== 'static'));
            if (!isContainingBlock) {
                continue;
            }
            current = ancestor.position;
            const { box, clipsX, clipsY } = ancestor;
            clipped = intersectRects(clipped, {
                x: clipsX ? box.x : clipped.x,
                width: clipsX ? box.width : clipped.width,
                y: clipsY ? box.y : clipped.y,
                height: clipsY ? box.height : clipped.height
            });
            if (!clipped) {
                return null;
            }
        }
        return clipped;
    }

    function toBitmapRect(rect, scale, bitmap) {
        const x = Math.max(0, Math.round(rect.x * scale));
        const y = Math.max(0, Math.round(rect.y * scale));
        return {
            x,
            y,
            width: Math.max(1, Math.min(bitmap.width, Math.round((rect.x + rect.width) * scale)) - x),
            height: Math.max(1, Math.min(bitmap.height, Math.round((rect.y + rect.height) * scale)) - y)
        };
    }

    // 把各段原始截圖由上往下排進一張或多張畫布，不縮放。sources 為各段在自己影像上的矩形。
    function planOriginalPieces(sources) {
        const { originalMaxEdge, originalMaxPixels } = LIMITS;
        const width = Math.max(...sources.map((source) => source.width));
        const maxHeight = Math.min(originalMaxEdge, Math.floor(originalMaxPixels / width));
        const pieces = [];
        sources.forEach((source, index) => {
            let piece = pieces[pieces.length - 1];
            if (!piece || piece.height + source.height > maxHeight) {
                piece = { width, height: 0, strips: [] };
                pieces.push(piece);
            }
            piece.strips.push({ index, y: piece.height });
            piece.height += source.height;
        });
        return pieces;
    }

    // 決定可閱讀輸出的縮放比例。maxScale 大於 1 時保留高 DPR 的細節，但仍受單張上限約束。
    function getReadableScale({ width, height, maxScale = 1 }) {
        const { readableWidth, readableHeight, fitSingleRatio } = LIMITS;
        const widthScale = Math.min(1, readableWidth / width);
        if (height * widthScale > readableHeight * fitSingleRatio) {
            return widthScale;
        }
        return Math.min(maxScale, readableWidth / width, readableHeight / height);
    }

    // 可閱讀輸出最多涵蓋多高的內容（CSS px），用來避免擷取用不到的分段。
    function getReadableMaxHeight(width) {
        const scale = Math.min(1, LIMITS.readableWidth / width);
        return Math.floor((LIMITS.readableHeight * LIMITS.readableMaxImages) / scale);
    }

    // 把內容由上往下切成數張。findCut(from, to) 可回傳 [from, to] 之間較適合切開的位置（例如行距），
    // 避免把一行文字切成兩半。
    function planReadableTiles({ width, height, maxScale = 1, findCut = null }) {
        const scale = getReadableScale({ width, height, maxScale });
        // 容許不到 1 px 的誤差，避免縮放後的捨入多切出一張細條。
        const tileHeight = LIMITS.readableHeight / scale;
        const tiles = [];
        let y = 0;
        while (height - y > 0.5 && tiles.length < LIMITS.readableMaxImages) {
            let end = Math.min(height, y + tileHeight);
            if (height - end <= 0.5) {
                end = height;
            } else {
                const cut = findCut ? findCut(end - tileHeight * 0.1, end) : null;
                end = Math.floor(Number.isFinite(cut) && cut > y ? Math.min(end, cut) : end);
            }
            tiles.push({
                y,
                height: end - y,
                outputWidth: Math.max(1, Math.round(width * scale)),
                outputHeight: Math.max(1, Math.min(LIMITS.readableHeight, Math.round((end - y) * scale)))
            });
            y = end;
        }
        return { scale, tiles, coveredHeight: y };
    }

    function estimateImageTokens(width, height) {
        return Math.ceil(width / LIMITS.tokenPatch) * Math.ceil(height / LIMITS.tokenPatch);
    }

    function fitOverview(width, height, columnCount) {
        const { overviewEdge, overviewTokens, overviewColumnGap, tokenPatch } = LIMITS;
        const gaps = overviewColumnGap * (columnCount - 1);
        const columnHeight = Math.ceil(height / columnCount);
        let scale = Math.min(
            1,
            (overviewEdge - gaps) / (width * columnCount),
            overviewEdge / columnHeight,
            Math.sqrt((overviewTokens * tokenPatch * tokenPatch) / (width * columnCount * columnHeight))
        );
        const measure = () => ({
            columnWidth: Math.max(1, Math.floor(width * scale)),
            outputHeight: Math.max(1, Math.floor(columnHeight * scale))
        });
        let size = measure();
        while (estimateImageTokens(size.columnWidth * columnCount + gaps, size.outputHeight) > overviewTokens && scale > 0.01) {
            scale *= 0.98;
            size = measure();
        }
        return { scale, columnHeight, ...size, outputWidth: size.columnWidth * columnCount + gaps };
    }

    // 總覽圖只輸出一張。單欄太窄時改為由左至右多欄，取能讓內容最大的欄數。
    function planOverview({ width, height }) {
        let columnCount = 1;
        let best = fitOverview(width, height, 1);
        if (best.columnWidth < Math.min(width, LIMITS.overviewMinColumnWidth)) {
            for (let count = 2; count <= LIMITS.overviewMaxColumns; count++) {
                const candidate = fitOverview(width, height, count);
                if (candidate.scale > best.scale) {
                    best = candidate;
                    columnCount = count;
                }
            }
        }
        const columns = [];
        for (let index = 0; index < columnCount; index++) {
            const y = index * best.columnHeight;
            if (y >= height) {
                break;
            }
            columns.push({
                x: index * (best.columnWidth + LIMITS.overviewColumnGap),
                y,
                height: Math.min(best.columnHeight, height - y)
            });
        }
        return {
            scale: best.scale,
            columnWidth: best.columnWidth,
            outputWidth: best.outputWidth,
            outputHeight: best.outputHeight,
            columns
        };
    }

    // 從下往上找顏色最一致的一列當成切點。pixels 為 RGBA 陣列，每列取樣比較，回傳列索引。
    function findQuietRow(pixels, width, height) {
        const step = Math.max(1, Math.floor(width / 160));
        let bestRow = height - 1;
        let bestScore = Infinity;
        for (let row = height - 1; row >= 0; row--) {
            let score = 0;
            let previous = row * width * 4;
            for (let column = step; column < width; column += step) {
                const current = (row * width + column) * 4;
                score += Math.abs(pixels[current] - pixels[previous])
                    + Math.abs(pixels[current + 1] - pixels[previous + 1])
                    + Math.abs(pixels[current + 2] - pixels[previous + 2]);
                previous = current;
            }
            if (score < bestScore) {
                bestScore = score;
                bestRow = row;
            }
            if (score === 0) {
                break;
            }
        }
        return bestRow;
    }

    function getOverlapArea(a, b) {
        const overlap = intersectRects(a, b);
        return overlap ? overlap.width * overlap.height : 0;
    }

    // 為每個元素框挑選標籤位置：依序嘗試框的上方、下方、內側左上與右側，選擇與既有標籤重疊最少的位置。
    function placeLabels(items, bounds, measureText) {
        const placed = [];
        return items.map((item) => {
            const size = measureText(item.text);
            const { rect } = item;
            const candidates = [
                { x: rect.x, y: rect.y - size.height },
                { x: rect.x, y: rect.y + rect.height },
                { x: rect.x, y: rect.y },
                { x: rect.x + rect.width, y: rect.y },
                { x: rect.x + rect.width - size.width, y: rect.y + rect.height - size.height }
            ].map((position) => ({
                x: Math.min(Math.max(0, position.x), Math.max(0, bounds.width - size.width)),
                y: Math.min(Math.max(0, position.y), Math.max(0, bounds.height - size.height)),
                ...size
            }));
            let best = candidates[0];
            let bestOverlap = Infinity;
            for (const candidate of candidates) {
                const overlap = placed.reduce((total, label) => total + getOverlapArea(candidate, label), 0);
                if (overlap < bestOverlap) {
                    best = candidate;
                    bestOverlap = overlap;
                }
            }
            placed.push(best);
            return { ...item, label: best };
        });
    }

    const api = Object.freeze({
        MODES,
        LIMITS,
        normalizeScreenshotArgs,
        intersectRects,
        clipRectByAncestors,
        toBitmapRect,
        planOriginalPieces,
        getReadableMaxHeight,
        planReadableTiles,
        planOverview,
        estimateImageTokens,
        findQuietRow,
        placeLabels
    });

    root.AskPageScreenshotPlan = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);

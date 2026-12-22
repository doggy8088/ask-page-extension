'use strict';

// take_screenshot 的擷取引擎（#46）：捲動、分段截圖、裁切、合併與還原。
// 頁面以外的能力（實際截圖、隱藏頁問介面、ref 登錄、取消）由 content.js 傳入；
// 參數、尺寸與切圖的計算在 screenshot-plan.js。

(function initAskPageScreenshotCapture(root) {

    const SCROLL_SETTLE_MS = 120;
    const FRAME_WAIT_MS = 200;
    const IMAGE_WAIT_MS = 1500;
    const JPEG_QUALITY = 0.85;
    const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
    const THUMBNAIL_EDGE = 480;
    const getPlan = () => root.AskPageScreenshotPlan;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    class ScreenshotInputError extends Error {}

    // ---------- 頁面量測 ----------

    function getDocumentScroller() {
        return document.scrollingElement || document.documentElement;
    }

    function isDocumentScroller(element) {
        return element === getDocumentScroller() || element === document.documentElement || element === document.body;
    }

    function getViewport() {
        const scroller = getDocumentScroller();
        // 扣除捲軸；captureVisibleTab 的影像包含捲軸，因此另外保留 innerWidth 推算比例。
        return {
            x: 0,
            y: 0,
            width: Math.min(window.innerWidth, scroller.clientWidth || window.innerWidth),
            height: Math.min(window.innerHeight, scroller.clientHeight || window.innerHeight)
        };
    }

    function toRect(domRect) {
        return { x: domRect.left, y: domRect.top, width: domRect.width, height: domRect.height };
    }

    function isScrollable(element) {
        if (element.scrollHeight <= element.clientHeight + 1 || element.clientHeight < 1) {
            return false;
        }
        return /^(auto|scroll|overlay)$/.test(getComputedStyle(element).overflowY);
    }

    function getParent(element) {
        return element.parentElement || element.getRootNode?.().host || null;
    }

    function findScrollParent(element) {
        for (let current = getParent(element); current; current = getParent(current)) {
            if (isDocumentScroller(current)) {
                break;
            }
            if (isScrollable(current)) {
                return current;
            }
        }
        return getDocumentScroller();
    }

    // 捲動容器內容區在可視範圍中的位置，以及內容座標與畫面座標的對應。
    function measureScroller(scroller) {
        const viewport = getViewport();
        if (isDocumentScroller(scroller)) {
            return { visible: viewport, originX: -scroller.scrollLeft, originY: -scroller.scrollTop };
        }
        const rect = scroller.getBoundingClientRect();
        const content = {
            x: rect.left + scroller.clientLeft,
            y: rect.top + scroller.clientTop,
            width: scroller.clientWidth,
            height: scroller.clientHeight
        };
        return {
            visible: getPlan().intersectRects(content, viewport),
            originX: content.x - scroller.scrollLeft,
            originY: content.y - scroller.scrollTop
        };
    }

    // ---------- 暫時改寫樣式與還原 ----------

    function createPageState() {
        const styles = new Map();
        const scrolls = new Map();
        return {
            // 只能傳入個別屬性：縮寫屬性（inset、transition）讀不到頁面只設定其中一項的值，還原時會誤刪。
            setStyle(element, name, value) {
                if (!styles.has(element)) {
                    styles.set(element, { hadAttribute: element.hasAttribute('style'), values: new Map() });
                }
                const { values } = styles.get(element);
                if (!values.has(name)) {
                    values.set(name, [element.style.getPropertyValue(name), element.style.getPropertyPriority(name)]);
                }
                element.style.setProperty(name, value, 'important');
            },
            // 記下元素與所有祖先的捲動位置：scrollIntoView 可能同時捲動好幾層。
            rememberScroll(element) {
                const remember = (target) => {
                    if (!scrolls.has(target)) {
                        scrolls.set(target, [target.scrollLeft, target.scrollTop]);
                    }
                };
                remember(getDocumentScroller());
                for (let current = element; current; current = getParent(current)) {
                    remember(current);
                }
            },
            restore() {
                for (const [element, { hadAttribute, values }] of styles) {
                    for (const [name, [value, priority]] of values) {
                        if (value) {
                            element.style.setProperty(name, value, priority);
                        } else {
                            element.style.removeProperty(name);
                        }
                    }
                    if (!hadAttribute && !element.getAttribute('style')) {
                        element.removeAttribute('style');
                    }
                }
                for (const [element, [left, top]] of scrolls) {
                    if (element.scrollLeft !== left || element.scrollTop !== top) {
                        element.scrollTo({ left, top, behavior: 'instant' });
                    }
                }
            }
        };
    }

    // ---------- 等待 ----------

    // 分頁在背景時 requestAnimationFrame 不會執行，必須有逾時才不會卡住。
    function waitForFrames() {
        return Promise.race([
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
            sleep(FRAME_WAIT_MS)
        ]);
    }

    async function waitForVisibleImages() {
        const viewport = getViewport();
        const pending = Array.from(document.images).filter((image) => (
            !image.complete && getPlan().intersectRects(toRect(image.getBoundingClientRect()), viewport)
        ));
        if (!pending.length) {
            return;
        }
        await Promise.race([
            Promise.all(pending.map((image) => new Promise((resolve) => {
                image.addEventListener('load', resolve, { once: true });
                image.addEventListener('error', resolve, { once: true });
            }))),
            sleep(IMAGE_WAIT_MS)
        ]);
    }

    async function settle(context) {
        await context.wait(sleep(SCROLL_SETTLE_MS));
        await context.wait(waitForVisibleImages());
        await context.wait(waitForFrames());
    }

    // ---------- 截圖與畫布 ----------

    function createCanvas(width, height) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width));
        canvas.height = Math.max(1, Math.round(height));
        const canvasContext = canvas.getContext('2d');
        canvasContext.imageSmoothingQuality = 'high';
        return { canvas, canvasContext };
    }

    // createImageBitmap 不經過資源載入，因此不受頁面 CSP 的 img-src 限制。
    async function decodeCapture(dataUrl) {
        const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
        return await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    }

    // 截取畫面上的一塊矩形。先縮小再保存，長頁面才不會在高 DPR 螢幕累積過大的畫布。
    async function captureRect(context, rect, { maxScale = 1 } = {}) {
        const bitmap = await decodeCapture(await context.wait(context.deps.requestCapture()));
        try {
            const scale = bitmap.width / window.innerWidth;
            const source = getPlan().toBitmapRect(rect, scale, bitmap);
            const outputScale = Math.min(scale, maxScale);
            const { canvas, canvasContext } = createCanvas(rect.width * outputScale, rect.height * outputScale);
            canvasContext.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height);
            return { canvas, scale: outputScale };
        } finally {
            bitmap.close();
        }
    }

    function getBase64Bytes(dataUrl) {
        return Math.floor((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);
    }

    function encodeCanvas(canvas) {
        let quality = JPEG_QUALITY;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (getBase64Bytes(dataUrl) > MAX_IMAGE_BYTES && quality > 0.4) {
            quality -= 0.15;
            dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        return dataUrl;
    }

    function encodeThumbnail(canvas) {
        const scale = Math.min(1, THUMBNAIL_EDGE / Math.max(canvas.width, canvas.height));
        const { canvas: thumbnail, canvasContext } = createCanvas(canvas.width * scale, canvas.height * scale);
        canvasContext.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
        return thumbnail.toDataURL('image/jpeg', 0.7);
    }

    // segments 的 y 與 height 都是相對於擷取範圍頂端的 CSS px。
    function drawSegments(canvasContext, segments, { y, height, x = 0, outputWidth, scale }) {
        for (const segment of segments) {
            const top = Math.max(y, segment.y);
            const bottom = Math.min(y + height, segment.y + segment.height);
            if (bottom <= top) {
                continue;
            }
            const rowScale = segment.canvas.height / segment.height;
            canvasContext.drawImage(
                segment.canvas,
                0, (top - segment.y) * rowScale, segment.canvas.width, (bottom - top) * rowScale,
                x, (top - y) * scale, outputWidth, (bottom - top) * scale
            );
        }
    }

    function findCutInSegments(segments, from, to) {
        const segment = segments.find((item) => item.y <= from && item.y + item.height >= to);
        if (!segment) {
            return null;
        }
        const rowScale = segment.canvas.height / segment.height;
        const top = Math.max(0, Math.floor((from - segment.y) * rowScale));
        const height = Math.min(segment.canvas.height - top, Math.floor((to - from) * rowScale));
        if (height < 2) {
            return null;
        }
        const { data } = segment.canvas.getContext('2d').getImageData(0, top, segment.canvas.width, height);
        return segment.y + (top + getPlan().findQuietRow(data, segment.canvas.width, height)) / rowScale;
    }

    // ---------- 輸出 ----------

    // capture：{ width, height, segments, origin: { x, y }, maxScale }
    function renderOutput(capture, detail) {
        const { width, height, segments, origin } = capture;
        const plan = getPlan();
        const outputs = [];
        const toPageRect = (y, partHeight) => ({
            x: Math.round(origin.x),
            y: Math.round(origin.y + y),
            width: Math.round(width),
            height: Math.round(partHeight)
        });

        if (detail === 'overview') {
            const overview = plan.planOverview({ width, height });
            const { canvas, canvasContext } = createCanvas(overview.outputWidth, overview.outputHeight);
            canvasContext.fillStyle = '#808080';
            canvasContext.fillRect(0, 0, canvas.width, canvas.height);
            for (const column of overview.columns) {
                drawSegments(canvasContext, segments, {
                    ...column, outputWidth: overview.columnWidth, scale: overview.scale
                });
            }
            outputs.push({
                canvas,
                info: {
                    index: 1, width: canvas.width, height: canvas.height, scale: Number(overview.scale.toFixed(3)),
                    pageRect: toPageRect(0, height),
                    ...(overview.columns.length > 1
                        ? { columns: overview.columns.map((column) => ({ x: column.x, pageY: Math.round(origin.y + column.y), pageHeight: Math.round(column.height) })) }
                        : {})
                }
            });
            return { outputs, coveredHeight: height };
        }

        const { scale, tiles, coveredHeight } = plan.planReadableTiles({
            width, height, maxScale: capture.maxScale, findCut: (from, to) => findCutInSegments(segments, from, to)
        });
        tiles.forEach((tile, index) => {
            const { canvas, canvasContext } = createCanvas(tile.outputWidth, tile.outputHeight);
            drawSegments(canvasContext, segments, { y: tile.y, height: tile.height, outputWidth: canvas.width, scale: canvas.height / tile.height });
            outputs.push({
                canvas,
                info: {
                    index: index + 1, width: canvas.width, height: canvas.height, scale: Number(scale.toFixed(3)),
                    pageRect: toPageRect(tile.y, tile.height)
                }
            });
        });
        return { outputs, coveredHeight };
    }

    // ---------- 擷取方式 ----------

    async function captureOnScreen(context, rect, { maxScale = 1 } = {}) {
        await context.wait(waitForFrames());
        const { canvas, scale } = await captureRect(context, rect, { maxScale });
        return {
            width: rect.width,
            height: rect.height,
            segments: [{ canvas, y: 0, height: rect.height }],
            maxScale: scale
        };
    }

    // element 與 selection 共用：捲到目標後截一張。
    async function captureTarget(context, { anchor, getRect, padding }) {
        const { pageState, warnings } = context;
        const plan = getPlan();
        const expand = (rect) => ({
            x: rect.x - padding, y: rect.y - padding, width: rect.width + padding * 2, height: rect.height + padding * 2
        });
        const scroller = findScrollParent(anchor);
        pageState.rememberScroll(anchor);
        const viewport = getViewport();
        const isFullyVisible = () => {
            const rect = expand(getRect());
            const visible = measureScroller(scroller).visible;
            return Boolean(visible) && rect.y >= visible.y && rect.y + rect.height <= visible.y + visible.height
                && getRect().x >= visible.x && getRect().x + getRect().width <= visible.x + visible.width;
        };
        if (!isFullyVisible()) {
            anchor.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
            await settle(context);
        }

        const rect = expand(getRect());
        const { visible } = measureScroller(scroller);
        const canScroll = isDocumentScroller(scroller) ? scroller.scrollHeight > scroller.clientHeight + 1 : true;
        if (!visible || (rect.height > visible.height + 1 && canScroll)) {
            throw new ScreenshotInputError('目標超出一個畫面，目前無法擷取；請改為指定較小的元素。');
        }

        const clip = plan.intersectRects(rect, viewport);
        if (!clip) {
            throw new ScreenshotInputError('目標無法捲動到可視範圍內，可能被隱藏或固定在畫面外。');
        }
        if (clip.height < rect.height - 1 - padding * 2 || clip.width < rect.width - 1 - padding * 2) {
            warnings.push('目標有一部分在可視範圍外，只截到看得見的部分。');
        }
        const documentScroller = getDocumentScroller();
        const origin = { x: clip.x + documentScroller.scrollLeft, y: clip.y + documentScroller.scrollTop };
        const capture = await captureOnScreen(context, clip, { maxScale: Infinity });
        return { ...capture, origin, reachedEnd: true };
    }

    function resolveElementTarget(context, options) {
        const target = context.deps.resolveTarget(options);
        if (target.error) {
            throw new ScreenshotInputError(target.error);
        }
        return target.element;
    }

    async function runMode(context, options) {
        const plan = getPlan();
        const documentScroller = getDocumentScroller();
        const { mode } = options;

        if (mode === 'viewport' || mode === 'region') {
            const viewport = getViewport();
            const rect = mode === 'region' ? plan.intersectRects(options.region, viewport) : viewport;
            if (!rect) {
                throw new ScreenshotInputError(`指定的矩形完全在可視範圍外；目前可視範圍為 ${viewport.width}×${viewport.height}。`);
            }
            const capture = await captureOnScreen(context, rect, {
                maxScale: mode === 'region' ? Infinity : 1
            });
            return {
                ...capture,
                origin: { x: rect.x + documentScroller.scrollLeft, y: rect.y + documentScroller.scrollTop },
                viewportRect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
                reachedEnd: true
            };
        }

        if (mode === 'element' || mode === 'selection') {
            const range = mode === 'selection' ? context.deps.getSelectionRange() : null;
            if (mode === 'selection' && !range) {
                throw new ScreenshotInputError('目前沒有選取文字。請改用其他 mode，或請使用者先選取內容。');
            }
            const commonNode = range?.commonAncestorContainer;
            const anchor = range
                ? (commonNode.nodeType === 1 ? commonNode : commonNode.parentElement)
                : resolveElementTarget(context, options);
            const getRect = () => toRect((range || anchor).getBoundingClientRect());
            const { width, height } = getRect();
            if (width < 1 || height < 1) {
                throw new ScreenshotInputError('目標目前不可見（尺寸為 0），無法截圖。');
            }
            return await captureTarget(context, { anchor, getRect, padding: options.padding });
        }

        throw new ScreenshotInputError(`目前尚未支援 mode=${mode}。`);
    }

    // 執行一次截圖。成功時回傳 { message, data, warnings, images, thumbnails }；
    // 參數或頁面狀態造成的失敗擲出 ScreenshotInputError，其餘錯誤原樣擲出。
    async function takeScreenshot(options, deps) {
        const warnings = [];
        const pageState = createPageState();
        const context = { deps, warnings, pageState, wait: deps.wait };
        if (options.waitMs) {
            await context.wait(sleep(options.waitMs));
        }

        let capture;
        const restoreUi = deps.hideUi();
        try {
            await context.wait(waitForFrames());
            capture = await runMode(context, options);
        } finally {
            pageState.restore();
            restoreUi();
        }

        const { outputs, coveredHeight } = renderOutput(capture, options.detail);
        const truncated = !capture.reachedEnd || coveredHeight < capture.height - 1;
        const { scroller } = capture;
        const isContainer = Boolean(scroller) && !isDocumentScroller(scroller);
        const containerRef = isContainer ? deps.registerRef(scroller) : '';
        const nextStartY = Math.round(capture.origin.y + coveredHeight);
        if (truncated && options.mode !== 'scroll') {
            warnings.push(`內容過長，尚未截完；其餘部分請用 mode=scroll、start_y=${nextStartY}${containerRef ? `、ref=${containerRef}` : ''}。`);
        }
        const viewport = getViewport();
        const isMultiColumn = outputs[0].info.columns?.length > 1;
        const segmentText = capture.segments.length > 1 ? `擷取 ${capture.segments.length} 段並合併，` : '';
        return {
            message: `已${segmentText}輸出 ${outputs.length} 張截圖${isMultiColumn ? `；內容分成 ${outputs[0].info.columns.length} 欄，由左至右閱讀` : ''}。`,
            data: {
                mode: options.mode,
                detail: options.detail,
                images: outputs.map((output) => output.info),
                viewport: { width: Math.round(viewport.width), height: Math.round(viewport.height) },
                ...(capture.viewportRect ? { viewportRect: capture.viewportRect } : {}),
                // pageRect 的座標基準：一般為文件，捲動容器時為容器內容。
                ...(isContainer ? { containerRef } : {}),
                ...(scroller ? {
                    contentHeight: Math.round(capture.contentHeight),
                    coveredHeight: Math.round(coveredHeight)
                } : {}),
                truncated,
                ...(truncated ? { nextStartY } : {})
            },
            warnings,
            images: outputs.map((output) => encodeCanvas(output.canvas)),
            thumbnails: outputs.map((output) => encodeThumbnail(output.canvas))
        };
    }

    root.AskPageScreenshotCapture = Object.freeze({ takeScreenshot, ScreenshotInputError });
})(typeof globalThis !== 'undefined' ? globalThis : this);

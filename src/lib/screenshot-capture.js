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
    const INTERACTIVE_SELECTOR = [
        'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary', 'label[for]',
        '[contenteditable=""]', '[contenteditable="true"]', '[onclick]', '[tabindex]:not([tabindex="-1"])',
        '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="radio"]', '[role="switch"]', '[role="tab"]',
        '[role="menuitem"]', '[role="option"]', '[role="combobox"]', '[role="textbox"]', '[role="slider"]'
    ].join(',');

    const getPlan = () => root.AskPageScreenshotPlan;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    class ScreenshotInputError extends Error {}

    // ---------- 頁面量測 ----------

    function getDocumentScroller() {
        return document.scrollingElement || document.documentElement;
    }

    // html 也設定了 overflow 時，body 的 overflow 不會套用到視窗，body 會自己捲動。
    function isBodyScroller() {
        const { body, documentElement } = document;
        return Boolean(body) && getDocumentScroller() !== body && isScrollable(body)
            && getComputedStyle(documentElement).overflowY !== 'visible';
    }

    function isDocumentScroller(element) {
        return element === getDocumentScroller() || element === document.documentElement
            || (element === document.body && !isBodyScroller());
    }

    // 沒有指定容器時要捲動的對象。
    function getPageScroller() {
        const scroller = getDocumentScroller();
        return scroller.scrollHeight <= scroller.clientHeight + 1 && isBodyScroller() ? document.body : scroller;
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

    // 固定在畫面上、不隨任何內容捲動的元素。
    function isPinned(element) {
        return getComputedStyle(element).position === 'fixed' && !scrollsWithContent(element, getDocumentScroller());
    }

    // 找出捲動後會帶動 element 的容器；element 固定在畫面上時回傳 null。
    function findScrollParent(element) {
        for (let current = element; current && !isDocumentScroller(current); current = getParent(current)) {
            if (current !== element && isScrollable(current)) {
                return current;
            }
            if (isPinned(current)) {
                return null;
            }
        }
        return getDocumentScroller();
    }

    // 元素內容區在畫面上的矩形。clientWidth 等屬性不含 transform 或 zoom 的縮放，要換算成畫面座標。
    function getContentBox(element) {
        const bounds = element.getBoundingClientRect();
        // offsetWidth 是整數，差距不到 1 px 只是捨入誤差。
        const getScale = (rendered, layout) => (layout > 0 && Math.abs(rendered - layout) >= 1 ? rendered / layout : 1);
        const scaleX = getScale(bounds.width, element.offsetWidth);
        const scaleY = getScale(bounds.height, element.offsetHeight);
        return {
            x: bounds.left + element.clientLeft * scaleX,
            y: bounds.top + element.clientTop * scaleY,
            width: element.clientWidth * scaleX,
            height: element.clientHeight * scaleY,
            scaleX,
            scaleY
        };
    }

    // 這些屬性會讓元素成為 fixed 子孫的包含區塊，fixed 子孫因此跟著它移動，而不是固定在畫面上。
    function isFixedContainingBlock(style) {
        return [style.transform, style.translate, style.scale, style.rotate, style.perspective, style.filter, style.backdropFilter]
            .some((value) => value && value !== 'none')
            || /paint|layout|strict|content/.test(style.contain || '')
            || /transform|translate|scale|rotate|perspective|filter/.test(style.willChange || '');
    }

    // fixed 元素是否跟著 scroller 的內容捲動。
    function scrollsWithContent(element, scroller) {
        for (let current = getParent(element); current; current = getParent(current)) {
            if (isFixedContainingBlock(getComputedStyle(current))) {
                return isDocumentScroller(scroller) ? !isDocumentScroller(current) : scroller.contains(current);
            }
            if (current === scroller) {
                return false;
            }
        }
        return false;
    }

    // 目標在畫面上實際看得到的矩形：排除被上層 overflow 裁掉的部分，否則會截到容器外的其他內容。
    // includeSelf 用於選取範圍：anchor 是選取內容的共同上層，它本身也可能裁切內容。
    function clipToAncestors(anchor, rect, { stopAt = null, includeSelf = false } = {}) {
        const ancestors = [];
        for (let current = includeSelf ? anchor : getParent(anchor); current && current !== stopAt; current = getParent(current)) {
            if (isDocumentScroller(current)) {
                break;
            }
            const style = getComputedStyle(current);
            const canClip = !/^(inline|contents)$/.test(style.display);
            ancestors.push({
                position: style.position,
                transformed: isFixedContainingBlock(style),
                clipsX: canClip && style.overflowX !== 'visible',
                clipsY: canClip && style.overflowY !== 'visible',
                box: getContentBox(current)
            });
        }
        return getPlan().clipRectByAncestors(rect, includeSelf ? 'static' : getComputedStyle(anchor).position, ancestors);
    }

    // 捲動容器內容區在可視範圍中的位置，以及內容座標與畫面座標的對應。
    function measureScroller(scroller) {
        const viewport = getViewport();
        if (isDocumentScroller(scroller)) {
            return { visible: viewport, originX: -scroller.scrollLeft, originY: -scroller.scrollTop };
        }
        const content = getContentBox(scroller);
        // 容器本身也可能被外層裁切；每一段只能前進看得到的高度，否則會漏掉內容。
        const shown = clipToAncestors(scroller, content);
        return {
            visible: shown && getPlan().intersectRects(shown, viewport),
            originX: content.x - scroller.scrollLeft,
            originY: content.y - scroller.scrollTop,
            isScaled: content.scaleX !== 1 || content.scaleY !== 1
        };
    }

    // Range 沒有 scrollIntoView；共同上層可能比選取內容大很多，因此依選取範圍的位置由內而外逐層捲動。
    function scrollRangeIntoView(anchor, getRect) {
        const getOffset = (start, size, boxStart, boxSize) => (
            size > boxSize ? start - boxStart : start + size / 2 - (boxStart + boxSize / 2)
        );
        const reveal = (scroller, box, rect) => rect && scroller.scrollBy({
            left: getOffset(rect.x, rect.width, box.x, box.width) / (box.scaleX || 1),
            top: getOffset(rect.y, rect.height, box.y, box.height) / (box.scaleY || 1),
            behavior: 'instant'
        });
        for (let current = anchor; current && !isDocumentScroller(current); current = getParent(current)) {
            const { overflowX, overflowY } = getComputedStyle(current);
            if (/auto|scroll|hidden/.test(`${overflowX} ${overflowY}`)) {
                reveal(current, getContentBox(current), clipToAncestors(anchor, getRect(), { stopAt: current, includeSelf: true }));
            }
        }
        reveal(getDocumentScroller(), getViewport(), clipToAncestors(anchor, getRect(), { includeSelf: true }));
    }

    function* walkElements(rootNode) {
        for (const element of rootNode.querySelectorAll('*')) {
            yield element;
            if (element.shadowRoot) {
                yield* walkElements(element.shadowRoot);
            }
        }
    }

    // SPA 常由內部容器捲動，文件本身只有一個視窗高；找出主要容器供模型改用 scroll。
    function findMainScroller(isExtensionNode) {
        const viewport = getViewport();
        let best = null;
        let bestArea = viewport.width * viewport.height * 0.3;
        for (const element of walkElements(document)) {
            if (isDocumentScroller(element) || isExtensionNode(element) || element.scrollHeight <= element.clientHeight + 50) {
                continue;
            }
            const visible = getPlan().intersectRects(toRect(element.getBoundingClientRect()), viewport);
            const area = visible ? visible.width * visible.height : 0;
            if (area > bestArea && isScrollable(element)) {
                best = element;
                bestArea = area;
            }
        }
        return best;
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

    // 固定與黏性元素會在每一段重複出現。sticky 改成一般定位後只出現在原本的位置；
    // fixed 用 opacity 隱藏，不影響版面，也不會被子元素的 visibility 蓋過。
    function suppressRepeatedElements(context, { scroller, keep, isFirst, startY }) {
        const { deps, pageState } = context;
        const viewport = getViewport();
        let hiddenCount = 0;
        for (const element of walkElements(document)) {
            const position = getComputedStyle(element).position;
            if ((position !== 'fixed' && position !== 'sticky') || deps.isExtensionNode(element)) {
                continue;
            }
            if (position === 'sticky') {
                pageState.setStyle(element, 'position', 'relative');
                ['top', 'right', 'bottom', 'left'].forEach((side) => pageState.setStyle(element, side, 'auto'));
                continue;
            }
            const holdsTarget = [scroller, keep].some((target) => target && !isDocumentScroller(target) && element.contains(target));
            if (holdsTarget || scrollsWithContent(element, scroller)) {
                continue;
            }
            // 從頭擷取時，第一段保留畫面上半部的固定元素（通常是頁首），讓它剛好出現一次。
            // 從中間接續，或固定元素不屬於擷取的容器時，它只會蓋住內容，因此隱藏。
            const belongsToCapture = keep
                ? keep.contains(element)
                : startY < 1 && (isDocumentScroller(scroller) || scroller.contains(element));
            const rect = element.getBoundingClientRect();
            if (isFirst && belongsToCapture && rect.top + rect.height / 2 < viewport.height / 2) {
                continue;
            }
            if (rect.width > 0 && rect.height > 0) {
                hiddenCount++;
            }
            pageState.setStyle(element, 'transition-property', 'none');
            pageState.setStyle(element, 'opacity', '0');
        }
        return hiddenCount;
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

    function toPngBlob(dataUrl) {
        const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
        return new Blob([bytes], { type: 'image/png' });
    }

    // 截取畫面上的一塊矩形。先縮小再保存，長頁面才不會在高 DPR 螢幕累積過大的畫布。
    // 給使用者看的原圖另外保留壓縮過的 PNG（original），需要時才由 composeOriginal 解碼合併。
    async function captureRect(context, rect, { maxScale = 1 } = {}) {
        const blob = toPngBlob(await context.wait(context.deps.requestCapture()));
        // createImageBitmap 不經過資源載入，因此不受頁面 CSP 的 img-src 限制。
        const bitmap = await createImageBitmap(blob);
        try {
            const scale = bitmap.width / window.innerWidth;
            const source = getPlan().toBitmapRect(rect, scale, bitmap);
            const outputScale = Math.min(scale, maxScale);
            const { canvas, canvasContext } = createCanvas(rect.width * outputScale, rect.height * outputScale);
            canvasContext.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height);
            return { canvas, scale: outputScale, original: { blob, source } };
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

    function drawLabels(canvasContext, tile, scale, labels, canvas) {
        const { placeLabels } = getPlan();
        const items = labels
            .map(({ ref, rect }) => ({
                text: ref,
                rect: { x: rect.x * scale, y: (rect.y - tile.y) * scale, width: rect.width * scale, height: rect.height * scale }
            }))
            .filter(({ rect }) => rect.y + rect.height > 0 && rect.y < canvas.height);
        canvasContext.font = 'bold 12px sans-serif';
        canvasContext.textBaseline = 'middle';
        const placed = placeLabels(items, canvas, (text) => ({
            width: Math.ceil(canvasContext.measureText(text).width) + 6,
            height: 15
        }));
        for (const { rect } of placed) {
            canvasContext.strokeStyle = '#d6006c';
            canvasContext.lineWidth = 1.5;
            canvasContext.strokeRect(rect.x, rect.y, rect.width, rect.height);
        }
        for (const { text, label } of placed) {
            canvasContext.fillStyle = '#d6006c';
            canvasContext.fillRect(label.x, label.y, label.width, label.height);
            canvasContext.fillStyle = '#ffffff';
            canvasContext.fillText(text, label.x + 3, label.y + label.height / 2 + 0.5);
        }
    }

    // capture：{ width, height, segments, origin: { x, y }, maxScale, labels }
    function renderOutput(capture, detail) {
        const { width, height, segments, origin, labels = [] } = capture;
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
            if (overview.columns.length === 1) {
                drawLabels(canvasContext, { y: 0 }, overview.scale, labels, canvas);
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
            drawLabels(canvasContext, tile, scale, labels, canvas);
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

    // ---------- 標籤 ----------

    function collectLabels(context, rect) {
        const { deps } = context;
        const plan = getPlan();
        const labels = [];
        for (const element of walkElements(document)) {
            if (!element.matches(INTERACTIVE_SELECTOR) || deps.isExtensionNode(element)) {
                continue;
            }
            const visible = plan.intersectRects(toRect(element.getBoundingClientRect()), rect);
            if (!visible || visible.width < 4 || visible.height < 4) {
                continue;
            }
            // 被其他內容蓋住的元素不標示，避免模型點到看不見的東西。
            const top = element.getRootNode().elementFromPoint?.(visible.x + visible.width / 2, visible.y + visible.height / 2);
            if (!top || !(element.contains(top) || top.contains(element) || (top.tagName === 'LABEL' && top.control === element))) {
                continue;
            }
            if (getComputedStyle(element).visibility === 'hidden') {
                continue;
            }
            if (labels.length >= plan.LIMITS.maxLabels) {
                context.warnings.push(`可互動元素過多，只標示前 ${plan.LIMITS.maxLabels} 個；可改用 region 縮小範圍。`);
                break;
            }
            labels.push({
                ref: deps.registerRef(element),
                name: deps.describeElement(element),
                rect: { ...visible, x: visible.x - rect.x, y: visible.y - rect.y }
            });
        }
        return labels;
    }

    // ---------- 擷取方式 ----------

    async function captureOnScreen(context, rect, { labelRefs = false, maxScale = 1 } = {}) {
        await context.wait(waitForFrames());
        const labels = labelRefs ? collectLabels(context, rect) : [];
        const { canvas, scale, original } = await captureRect(context, rect, { maxScale });
        return {
            width: rect.width,
            height: rect.height,
            segments: [{ canvas, original, y: 0, height: rect.height }],
            maxScale: scale,
            labels
        };
    }

    // 由上往下捲動並逐段截圖。startY、endY 為 scroller 的內容座標；endY 為 null 時跟著內容長度變化。
    async function captureByScrolling(context, { scroller, startY, endY = null, maxSegments, xRange = null, keep = null }) {
        if (measureScroller(scroller).isScaled) {
            throw new ScreenshotInputError('這個捲動容器經過縮放（CSS transform 或 zoom），無法分段合併。請改用 mode=viewport 或 region 截取目前畫面。');
        }
        const { pageState, warnings } = context;
        const segments = [];
        let nextY = startY;
        let hiddenCount = 0;
        let width = 0;
        let left = 0;
        // 內容不能捲動時只會截一張，沒有重複的問題；此時整個版面可能就放在 fixed 容器內，不可隱藏。
        const canRepeat = scroller.scrollHeight > scroller.clientHeight + 1;
        const suppress = (isFirst) => {
            if (canRepeat) {
                hiddenCount = Math.max(hiddenCount, suppressRepeatedElements(context, { scroller, keep, isFirst, startY }));
            }
        };
        const getEnd = () => (endY === null ? scroller.scrollHeight : Math.min(endY, scroller.scrollHeight));

        pageState.rememberScroll(scroller);
        pageState.setStyle(scroller, 'scroll-snap-type', 'none');
        while (nextY < getEnd() - 0.5 && segments.length < maxSegments) {
            const isFirst = segments.length === 0;
            suppress(isFirst);
            let captured = null;
            // 使用者可能在擷取期間自行捲動；截圖前後位置不同時重截一次。
            for (let attempt = 0; attempt < 2 && !captured; attempt++) {
                scrollToContentY(scroller, nextY);
                await settle(context);
                suppress(isFirst);
                await context.wait(waitForFrames());
                const before = measureScroller(scroller);
                if (!before.visible) {
                    throw new ScreenshotInputError('捲動容器目前不在可視範圍內，無法截圖。');
                }
                const visibleTop = before.visible.y - before.originY;
                const visibleBottom = visibleTop + before.visible.height;
                const top = Math.max(nextY, visibleTop);
                const bottom = Math.min(getEnd(), visibleBottom);
                if (bottom - top < 1 || top - nextY > 1) {
                    break;
                }
                if (isFirst) {
                    const from = xRange ? Math.max(xRange.x, before.visible.x - before.originX) : before.visible.x - before.originX;
                    const to = Math.min(
                        xRange ? xRange.x + xRange.width : Infinity,
                        before.visible.x - before.originX + before.visible.width
                    );
                    left = from;
                    width = to - from;
                    if (width < 1) {
                        break;
                    }
                }
                const rect = { x: left + before.originX, y: top + before.originY, width, height: bottom - top };
                const { canvas, original } = await captureRect(context, rect);
                const after = measureScroller(scroller);
                if (Math.abs(after.originY - before.originY) <= 1 && Math.abs(after.originX - before.originX) <= 1) {
                    captured = { canvas, original, y: top - startY, height: bottom - top, bottom };
                }
            }
            if (!captured) {
                if (!segments.length) {
                    throw new ScreenshotInputError('無法捲動到指定位置，可能是頁面限制捲動，或擷取期間有人捲動了頁面。');
                }
                warnings.push('擷取期間無法繼續往下捲動，只回傳已完成的部分。');
                break;
            }
            segments.push(captured);
            nextY = captured.bottom;
        }
        if (!segments.length) {
            throw new ScreenshotInputError(`起始位置超出內容高度（${Math.round(getEnd())}）。`);
        }
        if (hiddenCount) {
            warnings.push(`合併時已隱藏 ${hiddenCount} 個固定在畫面上的元素；需要查看時請用 mode=viewport。`);
        }
        return {
            width,
            height: nextY - startY,
            segments,
            origin: { x: left, y: startY },
            contentHeight: scroller.scrollHeight,
            reachedEnd: nextY >= getEnd() - 0.5
        };
    }

    function scrollToContentY(scroller, y) {
        // 容器可能只有一部分在視窗內，要讓目標位置對齊「看得到的」頂端。
        const { visible, originY } = measureScroller(scroller);
        const hiddenTop = visible ? visible.y - originY - scroller.scrollTop : 0;
        scroller.scrollTo({ left: scroller.scrollLeft, top: Math.max(0, y - hiddenTop), behavior: 'instant' });
        // 容器比畫面高時，捲到底仍看不到最後一段（或捲到頂仍看不到開頭），要再捲動外層。
        for (let outer = findScrollParent(scroller); outer; outer = isDocumentScroller(outer) ? null : findScrollParent(outer)) {
            const current = measureScroller(scroller);
            const screenY = current.originY + y;
            if (current.visible && screenY >= current.visible.y - 1 && screenY < current.visible.y + current.visible.height - 1) {
                return;
            }
            const outerTop = isDocumentScroller(outer) ? 0 : getContentBox(outer).y;
            outer.scrollBy({ top: screenY - outerTop, behavior: 'instant' });
        }
    }

    // element 與 selection 共用：放得進畫面就截一張，放不下才捲動合併。
    async function captureTarget(context, { anchor, getRect, isRange = false, padding, labelRefs = false, detail }) {
        const { pageState, warnings } = context;
        const plan = getPlan();
        const expand = (rect) => ({
            x: rect.x - padding, y: rect.y - padding, width: rect.width + padding * 2, height: rect.height + padding * 2
        });
        // 選取範圍的共同上層可能就是捲動容器本身。
        const scrollParent = isRange && !isDocumentScroller(anchor) && isScrollable(anchor) ? anchor : findScrollParent(anchor);
        const scroller = scrollParent || getDocumentScroller();
        pageState.rememberScroll(anchor);
        const viewport = getViewport();
        const isFullyVisible = () => {
            const rect = expand(getRect());
            const visible = measureScroller(scroller).visible;
            return Boolean(visible) && rect.y >= visible.y && rect.y + rect.height <= visible.y + visible.height
                && getRect().x >= visible.x && getRect().x + getRect().width <= visible.x + visible.width;
        };
        if (!isFullyVisible()) {
            if (isRange) {
                scrollRangeIntoView(anchor, getRect);
            } else {
                anchor.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
            }
            await settle(context);
        }

        const fullRect = expand(getRect());
        const rect = clipToAncestors(anchor, fullRect, { stopAt: scroller, includeSelf: isRange });
        if (!rect) {
            throw new ScreenshotInputError('目標被外層容器裁切，目前看不到，無法截圖。');
        }
        const warnIfClipped = ({ width, height }) => {
            if (height < fullRect.height - 1 - padding * 2 || width < fullRect.width - 1 - padding * 2) {
                warnings.push('目標有一部分被外層容器裁切或在可視範圍外，只截到看得見的部分。');
            }
        };
        const { visible, originX, originY } = measureScroller(scroller);
        const canScroll = Boolean(scrollParent) && (isDocumentScroller(scroller) ? scroller.scrollHeight > scroller.clientHeight + 1 : true);
        if (!visible || (rect.height > visible.height + 1 && canScroll)) {
            if (labelRefs) {
                warnings.push('目標超出一個畫面，合併擷取時不標示 ref；需要標籤請改用 mode=viewport 或 region。');
            }
            const startY = Math.max(0, rect.y - originY);
            const endY = Math.min(scroller.scrollHeight, rect.y - originY + rect.height);
            const wanted = detail === 'readable' ? Math.min(endY, startY + plan.getReadableMaxHeight(rect.width)) : endY;
            const capture = await captureByScrolling(context, {
                scroller, startY, endY: wanted, maxSegments: plan.LIMITS.fullPageMaxSegments,
                xRange: { x: rect.x - originX, width: rect.width }, keep: anchor
            });
            warnIfClipped({ width: capture.width, height: rect.height });
            return { ...capture, scroller, reachedEnd: capture.reachedEnd && wanted >= endY - 0.5 };
        }

        const shown = clipToAncestors(anchor, fullRect, { includeSelf: isRange });
        const clip = shown && plan.intersectRects(shown, viewport);
        if (!clip) {
            throw new ScreenshotInputError('目標無法捲動到可視範圍內，可能被隱藏或固定在畫面外。');
        }
        warnIfClipped(clip);
        const documentScroller = getDocumentScroller();
        const origin = { x: clip.x + documentScroller.scrollLeft, y: clip.y + documentScroller.scrollTop };
        const capture = await captureOnScreen(context, clip, { labelRefs, maxScale: Infinity });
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
        const { mode, detail } = options;

        if (mode === 'viewport' || mode === 'region') {
            const viewport = getViewport();
            const rect = mode === 'region' ? plan.intersectRects(options.region, viewport) : viewport;
            if (!rect) {
                throw new ScreenshotInputError(`指定的矩形完全在可視範圍外；目前可視範圍為 ${viewport.width}×${viewport.height}。`);
            }
            const capture = await captureOnScreen(context, rect, {
                labelRefs: options.labelRefs, maxScale: mode === 'region' ? Infinity : 1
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
            return await captureTarget(context, { anchor, getRect, isRange: Boolean(range), padding: options.padding, labelRefs: options.labelRefs, detail });
        }

        let scroller = getPageScroller();
        if (mode === 'scroll' && (options.ref || options.selector)) {
            const element = resolveElementTarget(context, options);
            // ref 常指向容器內的內容，往上找到真正會捲動的那一層。
            scroller = isDocumentScroller(element) ? getPageScroller() : (isScrollable(element) ? element : findScrollParent(element) || getPageScroller());
            if (scroller !== element && !isDocumentScroller(element)) {
                context.warnings.push('指定的元素本身不能捲動，已改用包含它的捲動容器。');
            }
            if (!isDocumentScroller(scroller)) {
                context.pageState.rememberScroll(scroller);
                scroller.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
            }
        } else if (scroller.scrollHeight <= scroller.clientHeight + 4) {
            const mainScroller = findMainScroller(context.deps.isExtensionNode);
            if (mainScroller) {
                context.warnings.push(`這個頁面由內部容器捲動，這次只截到目前畫面；請改用 mode=scroll、ref=${context.deps.registerRef(mainScroller)}、start_y=0。`);
            }
        }

        const measured = measureScroller(scroller);
        const width = measured.visible?.width || getViewport().width;
        const startY = mode === 'full_page' ? 0 : (options.startY ?? scroller.scrollTop);
        const readableEnd = detail === 'readable' ? startY + plan.getReadableMaxHeight(width) : Infinity;
        // 整頁的高度在開始時就固定，不追逐無限捲動載入的內容。
        const fullEnd = mode === 'full_page' ? scroller.scrollHeight : null;
        const endY = Number.isFinite(readableEnd) ? Math.min(readableEnd, fullEnd ?? readableEnd) : fullEnd;
        if (mode === 'full_page') {
            context.pageState.rememberScroll(scroller);
            scroller.scrollTo({ left: 0, top: scroller.scrollTop, behavior: 'instant' });
        }
        const capture = await captureByScrolling(context, {
            scroller, startY, endY, maxSegments: mode === 'full_page' ? plan.LIMITS.fullPageMaxSegments : options.maxSegments
        });
        return {
            ...capture,
            scroller,
            reachedEnd: startY + capture.height >= (fullEnd ?? scroller.scrollHeight) - 1
        };
    }

    // 執行一次截圖。成功時回傳 { message, data, warnings, images, thumbnails, original }；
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
                ...(truncated ? { nextStartY } : {}),
                ...(capture.labels?.length ? { labels: capture.labels.map(({ ref, name }) => `${ref} ${name}`.trim()) } : {})
            },
            warnings,
            images: outputs.map((output) => encodeCanvas(output.canvas)),
            thumbnails: outputs.map((output) => encodeThumbnail(output.canvas)),
            original: { cssWidth: capture.width, strips: capture.segments.map((segment) => segment.original) }
        };
    }

    // 把 takeScreenshot 保留的原始截圖合併成螢幕原始解析度的 PNG；超過畫布上限時分成上下相接的多張。
    async function composeOriginal({ cssWidth, strips }) {
        const images = [];
        for (const piece of getPlan().planOriginalPieces(strips.map((strip) => strip.source))) {
            const { canvas, canvasContext } = createCanvas(piece.width, piece.height);
            for (const { index, y } of piece.strips) {
                const { blob, source } = strips[index];
                const bitmap = await createImageBitmap(blob);
                canvasContext.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, y, source.width, source.height);
                bitmap.close();
            }
            // 開啟預覽後這個分頁會退到背景，toBlob 可能被延後，因此使用同步的 toDataURL。
            const dataUrl = canvas.toDataURL('image/png');
            if (!dataUrl.startsWith('data:image/png')) {
                throw new Error('無法輸出原始截圖。');
            }
            images.push({ dataUrl, cssWidth });
        }
        return images;
    }

    root.AskPageScreenshotCapture = Object.freeze({ takeScreenshot, composeOriginal, ScreenshotInputError });
})(typeof globalThis !== 'undefined' ? globalThis : this);

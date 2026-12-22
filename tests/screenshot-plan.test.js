'use strict';

const assert = require('assert');
const plan = require('../src/lib/screenshot-plan.js');

const { LIMITS, normalizeScreenshotArgs, planReadableTiles, planOverview, estimateImageTokens } = plan;

// ---------- 參數 ----------
assert.match(normalizeScreenshotArgs({}).error, /mode 必須是/);
assert.match(normalizeScreenshotArgs({ mode: 'element' }).error, /ref 或 selector/);
assert.match(normalizeScreenshotArgs({ mode: 'region', x: 0, y: 0, width: 10 }).error, /width 與 height/);
assert.match(normalizeScreenshotArgs({ mode: 'region', x: 0, y: 0, width: 0, height: 10 }).error, /大於 0/);

assert.strictEqual(normalizeScreenshotArgs({ mode: 'viewport' }).options.detail, 'readable');
assert.strictEqual(normalizeScreenshotArgs({ mode: 'full_page' }).options.detail, 'overview');
assert.strictEqual(normalizeScreenshotArgs({ mode: 'full_page', detail: 'readable' }).options.detail, 'readable');

{
    const { options, warnings } = normalizeScreenshotArgs({ mode: 'scroll' });
    assert.strictEqual(options.startY, null, '省略時從目前位置開始');
    assert.strictEqual(options.maxSegments, LIMITS.defaultSegments);
    assert.deepStrictEqual(warnings, []);
}
{
    const { options, warnings } = normalizeScreenshotArgs({ mode: 'scroll', start_y: -20, max_segments: 99, wait_ms: 'abc' });
    assert.strictEqual(options.startY, 0);
    assert.strictEqual(options.maxSegments, LIMITS.maxSegments);
    assert.strictEqual(options.waitMs, 0);
    assert.strictEqual(warnings.length, 3, '每個調整都要提醒');
}
{
    const { options, warnings } = normalizeScreenshotArgs({ mode: 'viewport', ref: 'e1', padding: '', label_refs: 'true', max_segments: 0 });
    assert.strictEqual(options.labelRefs, true);
    assert.strictEqual(options.ref, undefined);
    assert.match(warnings[0], /ref、max_segments/);
    assert.doesNotMatch(warnings[0], /padding/, '空值不算有提供');
}
assert.strictEqual(normalizeScreenshotArgs({ mode: 'element', ref: 'e1', selector: '.a' }).options.selector, '', '同時提供時以 ref 為準');

// ---------- 裁切 ----------
assert.strictEqual(plan.intersectRects({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 5, height: 5 }), null);
assert.deepStrictEqual(
    plan.toBitmapRect({ x: 10, y: 20, width: 100, height: 50 }, 2, { width: 2000, height: 1000 }),
    { x: 20, y: 40, width: 200, height: 100 },
    'DPR 2 的位置與尺寸都要加倍'
);
assert.deepStrictEqual(
    plan.toBitmapRect({ x: 950, y: 0, width: 100, height: 10 }, 1, { width: 1000, height: 500 }),
    { x: 950, y: 0, width: 50, height: 10 },
    '不可超出截圖邊界'
);

// ---------- 可閱讀輸出 ----------
const assertTilesValid = ({ tiles, coveredHeight }) => {
    let y = 0;
    for (const tile of tiles) {
        assert.strictEqual(tile.y, y, '相鄰圖片不可缺漏或重複');
        assert.ok(tile.outputWidth <= LIMITS.readableWidth && tile.outputHeight <= LIMITS.readableHeight);
        assert.ok(estimateImageTokens(tile.outputWidth, tile.outputHeight) <= LIMITS.overviewTokens);
        y += tile.height;
    }
    assert.strictEqual(coveredHeight, y);
};
for (const [width, height, count] of [
    [1280, 720, 1], [1440, 900, 1], [1920, 1080, 1], [900, 1200, 1], [300, 3000, 4], [1280, 2880, 4]
]) {
    const result = planReadableTiles({ width, height });
    assertTilesValid(result);
    assert.strictEqual(result.tiles.length, count, `${width}×${height}`);
    assert.strictEqual(result.coveredHeight, height);
}
{
    const long = planReadableTiles({ width: 1280, height: 20000 });
    assertTilesValid(long);
    assert.strictEqual(long.tiles.length, LIMITS.readableMaxImages);
    assert.strictEqual(long.coveredHeight, plan.getReadableMaxHeight(1280));
}
assert.strictEqual(planReadableTiles({ width: 100, height: 50, maxScale: 2 }).scale, 2, '小範圍保留高 DPR 細節');
assert.strictEqual(planReadableTiles({ width: 1280, height: 720, maxScale: 2 }).scale, 1, '不可因高 DPR 超過單張上限');
assert.strictEqual(planReadableTiles({ width: 100, height: 50 }).scale, 1, '低 DPR 不放大');
{
    const cut = planReadableTiles({ width: 1280, height: 2000, findCut: (from, to) => to - 30 });
    assertTilesValid(cut);
    assert.strictEqual(cut.tiles[0].height, 866, '切點由 findCut 決定');
    assert.strictEqual(cut.coveredHeight, 2000);
}

// ---------- 總覽輸出 ----------
for (const [width, height] of [[1280, 720], [1280, 10000], [1920, 30000], [390, 9000], [1280, 100]]) {
    const overview = planOverview({ width, height });
    assert.ok(Math.max(overview.outputWidth, overview.outputHeight) <= LIMITS.overviewEdge, `${width}×${height} 長邊`);
    assert.ok(estimateImageTokens(overview.outputWidth, overview.outputHeight) <= LIMITS.overviewTokens, `${width}×${height} tokens`);
    assert.strictEqual(overview.columns.reduce((total, column) => total + column.height, 0), height, '所有內容都要出現一次');
}
assert.strictEqual(planOverview({ width: 1280, height: 720 }).columns.length, 1);
{
    const long = planOverview({ width: 1280, height: 10000 });
    assert.ok(long.columns.length > 1, '長頁面改為多欄');
    assert.ok(long.columnWidth > 300, `多欄後單欄寬度 ${long.columnWidth} 要明顯大於單欄排列的約 200 px`);
}

// ---------- 切點 ----------
{
    // 4 列：第 0、2 列全白，第 1、3 列黑白相間 → 選最靠下的安靜列
    const width = 4;
    const rows = [[255, 255, 255, 255], [0, 255, 0, 255], [255, 255, 255, 255], [0, 255, 0, 255]];
    const pixels = rows.flat().flatMap((value) => [value, value, value, 255]);
    assert.strictEqual(plan.findQuietRow(pixels, width, rows.length), 2);
}

// ---------- 上層容器的裁切 ----------
{
    const rect = { x: 100, y: 100, width: 600, height: 150 };
    const pane = { position: 'relative', transformed: false, clipsX: true, clipsY: true, box: { x: 100, y: 50, width: 300, height: 300 } };
    const clip = (position, ...ancestors) => plan.clipRectByAncestors(rect, position, ancestors);
    const paneClip = { x: 100, y: 100, width: 300, height: 150 };

    assert.deepStrictEqual(clip('static', pane), paneClip, '比容器寬的元素只保留容器內的部分');
    assert.deepStrictEqual(clip('static', { ...pane, clipsY: false, box: { ...pane.box, height: 20 } }), paneClip, '只裁切橫向的容器不影響高度');
    assert.deepStrictEqual(clip('static', { ...pane, clipsX: false, clipsY: false }), rect, '不裁切的上層不影響結果');
    assert.deepStrictEqual(clip('fixed', pane), rect, 'fixed 元素不受容器裁切');
    assert.deepStrictEqual(clip('fixed', { ...pane, transformed: true }), paneClip, '有 transform 的上層是 fixed 的包含區塊');
    assert.deepStrictEqual(clip('absolute', { ...pane, position: 'static' }), rect, 'absolute 不受 static 上層裁切');
    assert.deepStrictEqual(clip('absolute', pane), paneClip);
    const fixedLayer = { position: 'fixed', transformed: false, clipsX: false, clipsY: false, box: rect };
    assert.deepStrictEqual(clip('static', fixedLayer, pane), rect, 'fixed 圖層內的元素也不受外層容器裁切');
    assert.strictEqual(clip('static', { ...pane, box: { x: 0, y: 0, width: 50, height: 50 } }), null, '完全被裁掉');
}

// ---------- 合併原圖 ----------
{
    const strip = (width, height) => ({ x: 0, y: 0, width, height });
    assert.deepStrictEqual(plan.planOriginalPieces([strip(3024, 1720), strip(3024, 1700), strip(3024, 300)]), [
        { width: 3024, height: 3720, strips: [{ index: 0, y: 0 }, { index: 1, y: 1720 }, { index: 2, y: 3420 }] }
    ], '一般長度合併成一張，各段緊密相接');

    const sources = Array.from({ length: 20 }, () => strip(7680, 2160));
    const pieces = plan.planOriginalPieces(sources);
    assert.ok(pieces.length > 1, '超過畫布上限時分成多張');
    pieces.forEach((piece) => {
        assert.ok(piece.height <= plan.LIMITS.originalMaxEdge && piece.width * piece.height <= plan.LIMITS.originalMaxPixels);
    });
    assert.deepStrictEqual(pieces.flatMap((piece) => piece.strips.map((item) => item.index)), sources.map((_, index) => index), '每一段都保留且順序不變');
}

// ---------- 標籤 ----------
{
    const bounds = { width: 200, height: 100 };
    const items = [
        { text: 'e1', rect: { x: 10, y: 40, width: 40, height: 20 } },
        { text: 'e2', rect: { x: 10, y: 40, width: 40, height: 20 } },
        { text: 'e3', rect: { x: 190, y: 0, width: 10, height: 10 } }
    ];
    const labels = plan.placeLabels(items, bounds, () => ({ width: 20, height: 12 })).map((item) => item.label);
    assert.strictEqual(plan.intersectRects(labels[0], labels[1]), null, '相同位置的元素，標籤不可重疊');
    labels.forEach((label) => {
        assert.ok(label.x >= 0 && label.y >= 0 && label.x + label.width <= 200 && label.y + label.height <= 100, '標籤要留在圖片內');
    });
}

console.log('screenshot-plan tests passed');

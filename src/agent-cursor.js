/* global AskPageAgentGlow */
(() => {
    'use strict';

    // SVG 的尖端（圓點則為圓心）對準實際點擊位置，設定頁也使用同一組圖形。
    const shapes = {
        arrow: { x: 4, y: 3, path: 'M4 3 L5 28 L11 22 L16 33 L21 31 L16 20 L26 20 Z' },
        hand: { x: 13, y: 3, path: 'M13 3 Q16 3 16 6 V14 C16 10 21 10 21 14 V16 C21 12 26 13 26 17 V18 C27 15 31 16 31 20 V23 Q31 28 27 33 H13 L4 21 C2 17 6 15 10 20 V6 Q10 3 13 3 Z' },
        dot: { x: 18, y: 18, path: 'M10 18 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0' }
    };

    function normalize(value) {
        return {
            style: ['arrow', 'hand', 'dot', 'off'].includes(value?.style) ? value.style : 'arrow',
            color: AskPageAgentGlow.normalizeColor(value?.color) || '#3085FF'
        };
    }

    function createIcon({ style, color }) {
        const ns = 'http://www.w3.org/2000/svg';
        const icon = document.createElementNS(ns, 'svg');
        icon.setAttribute('viewBox', '0 0 36 36');
        icon.setAttribute('aria-hidden', 'true');
        icon.style.cssText = 'width:36px;height:36px;display:block;filter:drop-shadow(0 2px 2px #0007)';
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', shapes[style].path);
        path.setAttribute('fill', color);
        const [r, g, b] = color.slice(1).match(/../g).map(channel => parseInt(channel, 16));
        path.setAttribute('stroke', 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#152337' : '#fff');
        path.setAttribute('stroke-width', '1.8');
        path.setAttribute('stroke-linejoin', 'round');
        icon.appendChild(path);
        return icon;
    }

    let position;
    let activeLayer;
    let movingTarget;

    function clear() {
        activeLayer?.remove();
        activeLayer = null;
        movingTarget = null;
    }

    function center(element) {
        const rect = element.getBoundingClientRect();
        if (!rect.width || !rect.height) {
            return null;
        }
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }

    // 游標放在擴充功能的 shadow root，避免改變頁面快照或攔截網頁事件。
    async function approach(root, element, settings, signal, event) {
        const { style, color } = normalize(settings);
        if (!root || style === 'off' || document.hidden || signal?.aborted) {
            return;
        }
        // 主世界事件已發生，鎖定當時的座標，避免點擊後選單收合把游標帶走。
        const click = !event || event.type === 'click';
        const target = event && (event.clientX || event.clientY)
            ? { x: event.clientX, y: event.clientY }
            : center(element);
        if (!target) {
            return;
        }
        // 合併同一段連續移動，避免每個 mousemove 都重建圖層並重新加速。
        if (!click && movingTarget) {
            Object.assign(movingTarget, target);
            return;
        }
        clear();
        if (!click) {
            movingTarget = target;
        }
        const layer = document.createElement('div');
        activeLayer = layer;
        layer.setAttribute('aria-hidden', 'true');
        layer.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483647';
        const icon = createIcon({ style, color });
        const tip = shapes[style];
        icon.style.transformOrigin = `${tip.x}px ${tip.y}px`;
        icon.style.position = 'absolute';
        icon.style.left = `-${tip.x}px`;
        icon.style.top = `-${tip.y}px`;
        layer.appendChild(icon);
        root.appendChild(layer);

        const startX = Math.max(0, Math.min(window.innerWidth, position?.x ?? target.x + 140));
        const startY = Math.max(0, Math.min(window.innerHeight, position?.y ?? target.y + 90));
        const distance = Math.hypot(target.x - startX, target.y - startY);
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const duration = reduced || distance < 1.5 ? 0 : Math.min(650, Math.max(220, distance * 1.4));
        const press = reduced || !click ? 0 : 110;
        const started = performance.now();
        let previous = started;

        // 背景分頁可能停發動畫幀，切換分頁或停止任務時立即解除等待。
        await new Promise(resolve => {
            let frame;
            function finish() {
                cancelAnimationFrame(frame);
                signal?.removeEventListener('abort', finish);
                document.removeEventListener('visibilitychange', finish);
                resolve();
            }
            function draw(now) {
                if (!layer.isConnected || (!event && !element.isConnected)) {
                    finish();
                    return;
                }
                const live = event ? null : center(element);
                const elapsed = Math.max(0, now - started);
                const done = elapsed >= duration + press;
                if (live && (done || Math.hypot(live.x - target.x, live.y - target.y) > 1.5)) {
                    const weight = done ? 1 : 1 - Math.exp(-0.014 * (now - previous));
                    target.x += (live.x - target.x) * weight;
                    target.y += (live.y - target.y) * weight;
                }
                previous = now;
                const ease = duration ? 1 - Math.pow(1 - Math.min(1, elapsed / duration), 3) : 1;
                position = { x: startX + (target.x - startX) * ease, y: startY + (target.y - startY) * ease };
                layer.style.transform = `translate3d(${position.x}px,${position.y}px,0)`;
                if (press && elapsed >= duration) {
                    icon.style.transform = `scale(${1 - 0.22 * Math.min(1, (elapsed - duration) / press)})`;
                }
                if (done) {
                    finish();
                } else {
                    frame = requestAnimationFrame(draw);
                }
            }
            signal?.addEventListener('abort', finish, { once: true });
            document.addEventListener('visibilitychange', finish);
            draw(started);
        });
        if (movingTarget === target) {
            movingTarget = null;
        }
        if (signal?.aborted || document.hidden || (!event && !element.isConnected) || !layer.isConnected) {
            layer.remove();
            return;
        }
        if (!reduced && click) {
            const ripple = document.createElement('div');
            ripple.style.cssText = `position:absolute;inset:-10px;border-radius:50%;border:2px solid ${color};background:${color}33`;
            layer.prepend(ripple);
            ripple.animate([{ transform: 'scale(.4)' }, { transform: 'scale(2.2)', opacity: 0 }], { duration: 380, fill: 'forwards' });
            icon.animate([{ transform: 'scale(.78)' }, { transform: 'scale(1)' }], { duration: 140, fill: 'forwards' });
        }
        if (!reduced) {
            layer.animate([{ opacity: 1 }, { opacity: 0 }], { delay: 240, duration: 140, fill: 'forwards' });
        }
        setTimeout(() => {
            if (layer === activeLayer) {
                clear();
            }
        }, 380);
    }

    globalThis.AskPageAgentCursor = Object.freeze({ normalize, createIcon, approach, clear });
})();

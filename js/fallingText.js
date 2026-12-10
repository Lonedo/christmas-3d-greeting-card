/**
 * 飘落的文字雪：热梗 / emo 金句 / 句子像雪一样从天而降，按页面主题随机。
 * DOM 层实现（不在 3D 场景里），文字清晰可读，不挡操作。
 */
import { CONFIG } from './config.js';

let container = null;

/** 切到照片时飘落文字也一起藏起来（背景全清），恢复时再放出来。 */
export function setFallingVisible(v) {
    if (container) container.style.display = v ? '' : 'none';
}

export function initFallingText() {
    if (container) return;
    container = document.createElement('div');
    container.id = 'falling-text-layer';
    document.body.appendChild(container);
    scheduleNext();
}

function scheduleNext() {
    setTimeout(() => { spawnOne(); scheduleNext(); }, 2200 + Math.random() * 2200);
}

function spawnOne() {
    const list = CONFIG.fallingPhrases || [];
    if (!list.length || !container) return;
    const text = list[Math.floor(Math.random() * list.length)];
    const el = document.createElement('span');
    el.className = 'falling-text';
    el.textContent = text;
    const isLong = text.length > 10;
    el.style.left = (4 + Math.random() * 86) + 'vw';
    el.style.fontSize = (isLong ? 17 : 20 + Math.random() * 9) + 'px';
    el.style.setProperty('--fall-dur', (isLong ? 13 : 9 + Math.random() * 5) + 's');
    el.style.setProperty('--sway', (Math.random() * 40 - 20) + 'px');
    container.appendChild(el);
    el.addEventListener('animationend', () => el.remove());
}

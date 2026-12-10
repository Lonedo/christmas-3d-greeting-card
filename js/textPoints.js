/**
 * 把客户输入的文字采样成粒子目标点。
 * 做法：把字画到离屏画布上，读像素，取不透明的点，再映射到场景坐标。
 * 这样「散开」时粒子就能聚成客户写的词语，而不是随机乱飞。
 */
import * as THREE from 'three';

const CW = 1400;
const CH = 760;
const canvas = document.createElement('canvas');
canvas.width = CW;
canvas.height = CH;
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const FONT_STACK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';

/** 把文字采样成 count 个目标点（世界坐标，x -13..13，y 约 -3..5，z 带一点厚度）。支持 \n 换行：多行时每行单独算字号，字更大、更好认。 */
/** 长句自动断成两行：单行超过 7 个字，字号就缩得太小、看不清；在逗号处或中间断开。 */
function splitLongText(t) {
    if (t.includes('\n')) return t;
    if (t.length <= 7) return t;
    const commaAt = t.search(/[,，、；;]/);
    if (commaAt > 0 && commaAt < t.length - 1) {
        return t.slice(0, commaAt + 1) + '\n' + t.slice(commaAt + 1);
    }
    const mid = Math.ceil(t.length / 2);
    return t.slice(0, mid) + '\n' + t.slice(mid);
}

export function sampleTextPoints(text, count) {
    const t = splitLongText((text || '').trim() || '想你');
    const lines = t.split('\n').map((s) => s.trim()).filter(Boolean);
    ctx.clearRect(0, 0, CW, CH);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 字号自适应：先大后小，直到最长的一行能塞进画布（多行时按行算，字比单行长句大得多）
    let size = 320;
    const setFont = (s) => { ctx.font = `bold ${s}px ${FONT_STACK}`; };
    setFont(size);
    let longest = lines.reduce((m, s) => Math.max(m, ctx.measureText(s).width), 0);
    while (longest > CW * 0.92 && size > 40) {
        size -= 10;
        setFont(size);
        longest = lines.reduce((m, s) => Math.max(m, ctx.measureText(s).width), 0);
    }
    const lineH = size * 1.25;
    const totalH = lines.length * lineH;
    lines.forEach((ln, i) => {
        ctx.fillText(ln, CW / 2, CH / 2 - totalH / 2 + lineH * (i + 0.5));
    });

    const data = ctx.getImageData(0, 0, CW, CH).data;
    const opaque = [];
    const step = 1; // 采样更密，字母更实、更清楚
    for (let y = 0; y < CH; y += step) {
        for (let x = 0; x < CW; x += step) {
            if (data[(y * CW + x) * 4 + 3] > 128) opaque.push([x, y]);
        }
    }
    // 打乱后取点，字形覆盖均匀；点不够就循环复用
    for (let i = opaque.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = opaque[i];
        opaque[i] = opaque[j];
        opaque[j] = tmp;
    }
    const worldW = 32; // 字再放大：15 -> 19.5 -> 24 -> 32（客户嫌小，一路加到 32）
    const worldH = (worldW * CH) / CW;
    const out = [];
    for (let i = 0; i < count; i++) {
        const pt = opaque.length ? opaque[i % opaque.length] : [CW / 2, CH / 2];
        out.push(new THREE.Vector3(
            (pt[0] / CW - 0.5) * worldW,
            (0.5 - pt[1] / CH) * worldH + 1,
            (Math.random() - 0.5) * 1.6
        ));
    }
    return out;
}

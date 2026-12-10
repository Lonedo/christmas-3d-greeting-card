/**
 * 录视频：两种录法，都带背景音乐，一键下载（mp4 优先，不支持就 webm）。
 * 用 canvas.captureStream + MediaRecorder，边播边录，不用服务器。
 * 1. 自由录（客户自己定）：点“录视频”开始，自己随便玩（切、散开、聚形、换模板都行），
 *    点“停止”结束；中间点“暂停”可以分段录——暂停那段不进成片，点“继续”就是下一段，
 *    最后是一段接好的完整视频。
 * 2. 自动演示：35 秒分镜，聚形 10s → 散开成字 15s → 聚回来 10s，录完自动下载。
 */
import { renderer } from './scene.js';
import { CONFIG } from './config.js';
import { getMusicAudio, getRecordingAudioTrack } from './music.js';

/* ---------- 录像水印：文字水印（品牌名，改品牌去 js/config.js 改 brand） ---------- */
/* 录制只抓 WebGL 画布，DOM 浮层录不进去，所以水印要画进录制流里：
 * 用一张 2D 合成画布，每帧先把 WebGL 画面画上去，再在右下角画水印，
 * 录制抓的是这张合成画布。平时页面上看不到水印，只有录出来的视频带水印。 */
let compCanvas = null;
let compCtx = null;
/** 水印开关：客户可以选不要水印，记在本地，下次还按这个来。默认开。 */
let watermarkOn = (function () { try { return localStorage.getItem('langone_rec_watermark') !== 'off'; } catch (e) { return true; } })();
export function isWatermarkOn() { return watermarkOn; }
export function setWatermarkOn(on) {
    watermarkOn = !!on;
    try { localStorage.setItem('langone_rec_watermark', watermarkOn ? 'on' : 'off'); } catch (e) {}
    return watermarkOn;
}
/** 水印不固定一个位置：每 8 秒换一个角（右下→左下→左上→右上），不一直挡同一个地方。 */
const WM_CORNERS = ['br', 'bl', 'tl', 'tr'];
let wmStartedAt = 0;
function wmCorner() {
    if (!wmStartedAt) wmStartedAt = performance.now();
    const idx = Math.floor((performance.now() - wmStartedAt) / 8000) % WM_CORNERS.length;
    return WM_CORNERS[idx];
}
function drawWatermark(ctx, W, H) {
    if (!watermarkOn) return; // 客户选了不要水印，就不画
    const pad = Math.round(W * 0.02); // 离边 2%
    const fontSize = Math.round(H * 0.035);
    // 文字水印：品牌名，8 秒换一个角，不一直挡同一个地方
    const corner = wmCorner();
    const text = CONFIG.brand;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.fillStyle = '#ffffff';
    const tw = ctx.measureText(text).width;
    let bx, by;
    if (corner === 'br') { bx = W - pad - tw; by = H - pad; }
    else if (corner === 'bl') { bx = pad; by = H - pad; }
    else if (corner === 'tl') { bx = pad; by = pad + fontSize; }
    else { bx = W - pad - tw; by = pad + fontSize; }
    ctx.fillText(text, bx, by);
    ctx.restore();
}
/** 录制时把 DOM 浮层也画进合成画布：不然灯箱照片、词句面板、集齐汇总录不进去。
 * 画三样：(1) 灯箱正打开的照片 + 它那句专属的话；(2) 右边「发现词句」面板；
 * (3) 集齐的汇总/深情对白和「全部收集完成」惊喜。画在 WebGL 画面上面、水印下面。 */
function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}
function drawDomOverlays(ctx, W, H) {
    // (1) 灯箱照片：切了照片会开灯箱（DOM），同时 WebGL 场景藏起来了，
    // 不画的话录出来就是黑屏。把照片居中画出来，下面配它那句专属的话。
    try {
        const lb = document.getElementById('lightbox');
        const img = document.getElementById('lightbox-img');
        if (lb && !lb.hidden && img && img.src && img.complete && img.naturalWidth > 0) {
            ctx.save();
            ctx.fillStyle = 'rgba(0,0,0,0.72)';
            ctx.fillRect(0, 0, W, H);
            const maxW = W * 0.72, maxH = H * 0.68;
            const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
            const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
            const dx = (W - dw) / 2, dy = (H - dh) / 2 - H * 0.03;
            ctx.fillStyle = '#d4af37';
            ctx.fillRect(dx - 6, dy - 6, dw + 12, dh + 12);
            ctx.drawImage(img, dx, dy, dw, dh);
            const sweet = document.getElementById('lightbox-sweet');
            const line = sweet ? (sweet.textContent || '').trim() : '';
            if (line) {
                ctx.font = `${Math.round(H * 0.032)}px sans-serif`;
                ctx.fillStyle = '#ffe9a8';
                ctx.textAlign = 'center';
                ctx.fillText(line, W / 2, dy + dh + H * 0.06);
            }
            ctx.restore();
        }
    } catch (e) {}
    // (2) 右边「发现词句」面板：已发现 X/10 + 金色小药丸，画在右中
    try {
        const panel = document.getElementById('word-panel');
        if (panel && !panel.hidden) {
            const pills = Array.from(panel.querySelectorAll('#word-list .word-pill')).map((el) => (el.textContent || '').trim()).filter(Boolean);
            const countEl = document.getElementById('word-count');
            const count = countEl ? (countEl.textContent || '').trim() : '';
            const pw = Math.round(W * 0.16), px = W - pw - Math.round(W * 0.015);
            const ph = Math.round(H * 0.045) + pills.length * Math.round(H * 0.042) + Math.round(H * 0.02);
            let py = H * 0.5 - ph / 2;
            ctx.save();
            ctx.fillStyle = 'rgba(0,0,0,0.65)';
            roundRectPath(ctx, px, py, pw, ph, 12);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,215,0,0.35)';
            ctx.stroke();
            ctx.fillStyle = '#ffe9a8';
            ctx.font = `bold ${Math.round(H * 0.022)}px sans-serif`;
            ctx.textAlign = 'left';
            ctx.fillText(count, px + 12, py + Math.round(H * 0.032));
            let yy = py + Math.round(H * 0.032) + Math.round(H * 0.028);
            ctx.font = `${Math.round(H * 0.02)}px sans-serif`;
            pills.forEach((wd) => {
                const pillH = Math.round(H * 0.034);
                ctx.fillStyle = '#d4af37';
                roundRectPath(ctx, px + 12, yy, pw - 24, pillH, pillH / 2);
                ctx.fill();
                ctx.fillStyle = '#3a2a00';
                ctx.textAlign = 'center';
                ctx.fillText(wd, px + pw / 2, yy + pillH * 0.72);
                ctx.textAlign = 'left';
                yy += Math.round(H * 0.042);
            });
            ctx.restore();
        }
    } catch (e) {}
    // (3) 集齐的汇总 + 深情对白 / 「全部收集完成」惊喜：居中画出来。
    // 读页面上实际显示的内容（to:、词 pill、随机抽到的那段对白、客户署名），
    // 不要写死——不然录出来的对白和屏幕上的不是同一段。
    try {
        const wc = document.getElementById('word-complete-overlay');
        if (wc && !wc.hidden) {
            ctx.save();
            ctx.fillStyle = 'rgba(0,0,0,0.72)';
            ctx.fillRect(0, 0, W, H);
            ctx.textAlign = 'center';
            let y = H * 0.09;
            const toEl = document.getElementById('word-complete-to');
            const toText = toEl && !toEl.hidden ? (toEl.textContent || '').trim() : '';
            if (toText) {
                ctx.fillStyle = '#ffd76a';
                ctx.font = `${Math.round(H * 0.032)}px sans-serif`;
                ctx.fillText(toText, W / 2, y);
                y += H * 0.05;
            }
            ctx.fillStyle = '#ffe9a8';
            ctx.font = `bold ${Math.round(H * 0.034)}px sans-serif`;
            ctx.fillText('10 个词，集齐了', W / 2, y);
            y += H * 0.055;
            // 10 个词 pill：两行，金底深字
            const pills = Array.from(document.querySelectorAll('#word-complete-list .word-pill')).map((el) => (el.textContent || '').trim()).filter(Boolean);
            if (pills.length) {
                const pillH = Math.round(H * 0.038);
                const gap = Math.round(W * 0.006);
                ctx.font = `${Math.round(H * 0.02)}px sans-serif`;
                const rows = [pills.slice(0, 6), pills.slice(6)];
                rows.forEach((row) => {
                    if (!row.length) return;
                    const widths = row.map((wd) => ctx.measureText(wd).width + pillH * 1.6);
                    const total = widths.reduce((a, b) => a + b, 0) + gap * (row.length - 1);
                    let x = (W - total) / 2;
                    row.forEach((wd, i) => {
                        ctx.fillStyle = '#d4af37';
                        roundRectPath(ctx, x, y, widths[i], pillH, pillH / 2);
                        ctx.fill();
                        ctx.fillStyle = '#3a2a00';
                        ctx.fillText(wd, x + widths[i] / 2, y + pillH * 0.72);
                        x += widths[i] + gap;
                    });
                    y += pillH + H * 0.015;
                });
            }
            // 对白：读页面上的那段（随机模板），最后一行「—— 署名」画金色
            const dlg = document.getElementById('word-complete-dialogue');
            const dlgLines = dlg ? (dlg.innerText || '').split('\n').map((t) => t.trim()).filter(Boolean) : [];
            ctx.font = `${Math.round(H * 0.023)}px sans-serif`;
            dlgLines.forEach((ln) => {
                y += H * 0.048;
                ctx.fillStyle = ln.startsWith('——') ? '#ffd977' : '#f5e9c8';
                ctx.fillText(ln, W / 2, y);
            });
            ctx.restore();
        } else {
            const sp = document.getElementById('surprise-overlay');
            if (sp && !sp.hidden) {
                ctx.save();
                ctx.fillStyle = 'rgba(0,0,0,0.45)';
                ctx.fillRect(0, 0, W, H);
                ctx.fillStyle = '#ffe9a8';
                ctx.font = `bold ${Math.round(H * 0.045)}px sans-serif`;
                ctx.textAlign = 'center';
                ctx.fillText('全部收集完成！', W / 2, H * 0.45);
                ctx.font = `${Math.round(H * 0.026)}px sans-serif`;
                ctx.fillStyle = '#f5e9c8';
                ctx.fillText('你把所有的美好都收集齐啦', W / 2, H * 0.52);
                ctx.restore();
            }
        }
    } catch (e) {}
    // (4) 最后的海报：生成海报后预览图开着，录像也要把它录进去（竖版海报，居中）。
    try {
        const pv = document.getElementById('poster-preview-overlay');
        const pimg = document.getElementById('poster-preview-img');
        if (pv && !pv.hidden && pimg && pimg.src && pimg.complete && pimg.naturalWidth > 0) {
            ctx.save();
            ctx.fillStyle = 'rgba(0,0,0,0.78)';
            ctx.fillRect(0, 0, W, H);
            const maxW = W * 0.62, maxH = H * 0.9;
            const scale = Math.min(maxW / pimg.naturalWidth, maxH / pimg.naturalHeight, 1);
            const dw = pimg.naturalWidth * scale, dh = pimg.naturalHeight * scale;
            const dx = (W - dw) / 2, dy = (H - dh) / 2;
            ctx.fillStyle = '#d4af37';
            ctx.fillRect(dx - 5, dy - 5, dw + 10, dh + 10);
            ctx.drawImage(pimg, dx, dy, dw, dh);
            ctx.restore();
        }
    } catch (e) {}
}
/** 合成循环：录制时每帧把 WebGL 画面 + DOM 浮层 + 水印画到合成画布上。 */
function compositeLoop() {
    if (!recorder || !compCanvas || !compCtx) return;
    try {
        compCtx.drawImage(renderer.domElement, 0, 0, compCanvas.width, compCanvas.height);
        drawDomOverlays(compCtx, compCanvas.width, compCanvas.height);
        drawWatermark(compCtx, compCanvas.width, compCanvas.height);
    } catch (e) { /* 合成失败也不中断录制 */ }
    requestAnimationFrame(compositeLoop);
}

const AUTO_DURATION = 35; // 自动演示总秒数
let recorder = null;
let chunks = [];
let timer = null;
let onDone = null;
let mode = null; // 'free' | 'auto'
let elapsed = 0; // 已录秒数
let paused = false;

export function isRecording() { return !!recorder; }
export function isPaused() { return paused; }

/** 建一个录制器：画面 + 背景音乐，mp4 优先 */
function createRecorder() {
    const canvas = renderer.domElement;
    if (!canvas.captureStream || !window.MediaRecorder) {
        alert('这个浏览器不支持录视频，换 Chrome 或 Edge 试试');
        return null;
    }
    // 录制抓合成画布（WebGL 画面 + 右下角水印），不是原画布
    if (!compCanvas) {
        compCanvas = document.createElement('canvas');
        compCtx = compCanvas.getContext('2d');
    }
    compCanvas.width = canvas.width;
    compCanvas.height = canvas.height;
    const stream = compCanvas.captureStream(30);
    // 先画一帧打底，再启动合成循环
    try {
        compCtx.drawImage(canvas, 0, 0, compCanvas.width, compCanvas.height);
        drawDomOverlays(compCtx, compCanvas.width, compCanvas.height);
        drawWatermark(compCtx, compCanvas.width, compCanvas.height);
    } catch (e) {}
    requestAnimationFrame(compositeLoop);
    // 背景音乐也录进去：走 AudioContext 的稳定音轨，换歌（圣诞→冬至）不断流，录出来不卡；
    // AudioContext 不可用时再退回 audio.captureStream() 的老办法
    let audioAdded = false;
    try {
        const track = getRecordingAudioTrack();
        if (track) { stream.addTrack(track); audioAdded = true; }
    } catch (e) {}
    if (!audioAdded) {
        try {
            const a = getMusicAudio();
            if (a && !a.paused && a.captureStream) {
                const atracks = a.captureStream().getAudioTracks();
                if (atracks.length) stream.addTrack(atracks[0]);
            }
        } catch (e) {}
    }
    // 只认带 AAC 的 mp4：裸写 video/mp4 时 Chrome 会偷偷把音频编成 Opus 塞进 mp4，
    // 外部播放器（Windows 播放器、抖音）认不出这种非标准组合，就会显示“无效”。
    // 所以候选里不要裸 video/mp4；AAC mp4 不支持就直接用 webm，别存假 mp4。
    const candidates = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const mime = candidates.find((m) => {
        try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; }
    }) || '';
    chunks = [];
    let rec = null;
    try {
        rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
    } catch (e) {
        alert('录视频启动失败，换个浏览器试试');
        return false;
    }
    // 兜底：就算写了 AAC，浏览器也可能偷偷把音频换成 Opus 却还叫 mp4。
    // 发现这种“假 mp4”就地改用 webm 重建，绝不存一个外部播放器打不开的 .mp4。
    if (rec && rec.mimeType && rec.mimeType.indexOf('mp4') >= 0 && rec.mimeType.indexOf('opus') >= 0) {
        const webm = candidates.find((m) => m.indexOf('webm') >= 0 && (() => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } })());
        if (webm) {
            try { rec = new MediaRecorder(stream, { mimeType: webm, videoBitsPerSecond: 8_000_000 }); } catch (e) { /* 保持原 recorder */ }
        }
    }
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = finishRecording;
    return rec;
}

/** 自由录：客户自己定录什么、录多久；点停止才结束 */
export function startFreeRecording(done) {
    if (recorder) return false;
    recorder = createRecorder();
    if (!recorder) return false;
    onDone = done;
    mode = 'free';
    elapsed = 0;
    paused = false;
    wmStartedAt = performance.now(); // 水印从右下角开始走，8 秒换一个角
    recorder.start(250);
    updateRecLabel();
    timer = setInterval(() => {
        if (paused) return;
        elapsed++;
        updateRecLabel();
    }, 1000);
    return true;
}

/** 自动演示：35 秒分镜，聚形 10s → 散开成字 15s → 聚回来 10s，录完自动下载 */
export function startAutoRecording(gatherFn, scatterFn, done) {
    if (recorder) return false;
    recorder = createRecorder();
    if (!recorder) return false;
    onDone = done;
    mode = 'auto';
    elapsed = 0;
    paused = false;
    wmStartedAt = performance.now(); // 水印从右下角开始走，8 秒换一个角
    recorder.start(250);
    if (gatherFn) setTimeout(gatherFn, 300);
    if (scatterFn) setTimeout(scatterFn, 10300);
    if (gatherFn) setTimeout(gatherFn, 25300);
    updateRecLabel();
    timer = setInterval(() => {
        if (paused) return;
        elapsed++;
        if (elapsed >= AUTO_DURATION) { stopRecording(); return; }
        updateRecLabel();
    }, 1000);
    return true;
}

/** 暂停：分段录的关键——暂停那段不进成片，继续就是下一段 */
export function pauseRecording() {
    if (!recorder || recorder.state !== 'recording') return false;
    try { recorder.pause(); } catch (e) { return false; }
    paused = true;
    updateRecLabel();
    return true;
}
export function resumeRecording() {
    if (!recorder || recorder.state !== 'paused') return false;
    try { recorder.resume(); } catch (e) { return false; }
    paused = false;
    updateRecLabel();
    return true;
}

export function stopRecording() {
    if (timer) { clearInterval(timer); timer = null; }
    if (recorder && recorder.state !== 'inactive') recorder.stop();
}

function fmt(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m + ':' + String(s).padStart(2, '0');
}

function updateRecLabel() {
    const btn = document.getElementById('record-btn');
    if (btn) {
        if (!recorder) btn.textContent = '录视频';
        else if (mode === 'auto') {
            const left = Math.max(0, AUTO_DURATION - elapsed);
            btn.textContent = paused ? `已暂停 ${left}s…` : `录制中 ${left}s…`;
        } else {
            btn.textContent = paused ? `已暂停 ${fmt(elapsed)}…` : `■ 停止 ${fmt(elapsed)}`;
        }
    }
    const pauseBtn = document.getElementById('record-pause-btn');
    if (pauseBtn) {
        pauseBtn.hidden = !recorder;
        if (recorder) pauseBtn.textContent = paused ? '▶ 继续' : '⏸ 暂停';
    }
}

function finishRecording() {
    const rec = recorder;
    recorder = null;
    mode = null;
    paused = false;
    updateRecLabel();
    const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
    chunks = [];
    if (!blob.size) { alert('录出来是空的，再试一次'); return; }
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const a = document.createElement('a');
    a.href = url;
    const ext = (rec.mimeType || '').indexOf('mp4') >= 0 ? 'mp4' : 'webm';
    a.download = `shapes-${stamp}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (onDone) { const cb = onDone; onDone = null; cb(); }
}

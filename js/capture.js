/**
 * 把当前画面导出成一张可以直接发出去的图片。
 *
 * 用户把自己的照片挂上树之后，最自然的下一步就是截图分享 —— 与其让他们
 * 用系统截图拍到一堆按钮，不如直接给一张干净的、带标题的成品图。
 */
import { composer, renderer } from './scene.js';
import { CONFIG, STATE } from './config.js';

const WATERMARK = CONFIG.brand; // 保存的图片右下角小字水印，改品牌去 js/config.js 改 brand
/** 手写体：行书（志莽行书）+ 毛笔字（马善政），加载不到就用系统楷体兜底。 */
const HAND_FONT = '"Zhi Mang Xing", "Ma Shan Zheng", "Kaiti SC", "KaiTi", "STKaiti", "楷体", "PingFang SC", "Microsoft YaHei", sans-serif';
/** 画卡片字之前先等手写体加载好（最多等 2 秒），不然画出来还是黑体。 */
async function ensureHandwritingFont() {
    try {
        await Promise.race([
            Promise.all([
                document.fonts.load('40px "Zhi Mang Xing"'),
                document.fonts.load('40px "Ma Shan Zheng"'),
            ]),
            new Promise((r) => setTimeout(r, 2000)),
        ]);
    } catch { /* 加载不到就用楷体兜底 */ }
}

/**
 * @returns {Promise<boolean>} 是否成功触发保存
 */
export async function saveImage() {
    const gl = renderer.domElement;

    // WebGL 默认会在合成后清空绘制缓冲，所以必须在同一个任务里先重绘再取像素
    composer.render();

    const canvas = document.createElement('canvas');
    canvas.width = gl.width;
    canvas.height = gl.height;
    const ctx = canvas.getContext('2d');

    ctx.drawImage(gl, 0, 0);
    await ensureHandwritingFont();
    drawCardText(ctx, canvas.width, canvas.height);
    drawWatermark(ctx, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;

    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `shapes-${stamp}.png`;

    // 不能用 `'download' in link` 做特性检测 —— 这个属性在所有浏览器上都存在，
    // 包括那些会直接忽略它的 iOS Safari，所以分支永远走不到 else。
    // 只能认平台：iOS 上直接开新标签，让用户长按保存。
    const opened = isIOS() ? window.open(url, '_blank') : clickDownload(url, filename);

    // 给浏览器一点时间读完 blob 再释放
    setTimeout(() => URL.revokeObjectURL(url), 10000);

    // 弹窗被拦截时如实返回 false，不然界面会显示「已保存」但其实什么也没发生
    return Boolean(opened);
}

/**
 * 生成一张海报：客户的设计（场景截图 + 照片缩略图 + 题字 + 署名）+ 朋友玩之后的数据（回礼 + 收集数 + 用时）。
 * 海报只保存在本地（下载到客户/朋友的设备），不上传服务器；同步到客户邮箱要等 SMTP 配好。
 *
 * @param {Object} [friendData] { reply, collected, total, playSeconds, thumbs: [canvas...] }
 * @returns {Promise<{url, filename}|null>} 海报文件的 blob 链接和文件名（失败返回 null）；不在这里下载，由预览浮层展示
 */
export async function generatePoster(friendData = null) {
    const gl = renderer.domElement;
    // 海报要截场景图：如果画布正被藏起来（切照片时清掉背景），先临时恢复，截完再藏回去
    const wasHidden = gl.style.display === 'none';
    if (wasHidden) gl.style.display = '';
    composer.render();
    // 再等一帧，确保 WebGL 画完再取像素（display 刚恢复时第一帧可能还是空的）
    await new Promise((resolve) => requestAnimationFrame(resolve));
    composer.render();

    const W = 1080, H = 1440;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // 底色：深紫渐变
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#1a1033');
    bg.addColorStop(0.6, '#241a4a');
    bg.addColorStop(1, '#120a24');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 金框
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, W - 40, H - 40);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(32, 32, W - 64, H - 64);

    // 收件人提前读：要写在海报最上面
    const recInputTop = document.getElementById('recipient-input');
    const recipientTop = recInputTop ? recInputTop.value.trim() : '';

    // 上面写 to: 对方名称
    if (recipientTop) {
        ctx.textAlign = 'center';
        ctx.font = '44px ' + HAND_FONT;
        ctx.fillStyle = '#ffd76a';
        ctx.fillText('to: ' + recipientTop, W / 2, 72);
    }

    // 场景截图（盖满顶部区域）
    const imgH = 540;
    const imgY = 110;
    try {
        const scene = document.createElement('canvas');
        scene.width = gl.width;
        scene.height = gl.height;
        scene.getContext('2d').drawImage(gl, 0, 0);
        // cover 裁剪：按宽高比居中裁
        const sw = scene.width, sh = scene.height;
        const targetRatio = (W - 80) / imgH;
        const srcRatio = sw / sh;
        let sx = 0, sy = 0, sW = sw, sH = sh;
        if (srcRatio > targetRatio) { sW = sh * targetRatio; sx = (sw - sW) / 2; }
        else { sH = sw / targetRatio; sy = (sh - sH) / 2; }
        ctx.drawImage(scene, sx, sy, sW, sH, 40, imgY, W - 80, imgH);
    } catch { /* 截图失败就留空底色 */ }
    // 场景图截完了，把画布恢复回藏起来的状态
    if (wasHidden) gl.style.display = 'none';

    await ensureHandwritingFont();
    // 客户给的照片缩略图（一排，最多 8 张）
    const thumbs = (friendData && friendData.thumbs) || [];
    let y = imgY + imgH + 30;
    if (thumbs.length) {
        const tw = 112, th = 140, gap = 12;
        const shown = thumbs.slice(0, 8);
        const rowW = shown.length * tw + (shown.length - 1) * gap;
        let x = (W - rowW) / 2;
        for (const t of shown) {
            try {
                // cover 裁剪成竖版小图
                const sw = t.width, sh = t.height;
                const tr = tw / th, sr = sw / sh;
                let sx2 = 0, sy2 = 0, sW2 = sw, sH2 = sh;
                if (sr > tr) { sW2 = sh * tr; sx2 = (sw - sW2) / 2; }
                else { sH2 = sw / tr; sy2 = (sh - sH2) / 2; }
                ctx.drawImage(t, sx2, sy2, sW2, sH2, x, y, tw, th);
                ctx.strokeStyle = 'rgba(212, 175, 55, 0.8)';
                ctx.lineWidth = 2;
                ctx.strokeRect(x, y, tw, th);
            } catch { /* 单张缩略图失败就跳过 */ }
            x += tw + gap;
        }
        y += th + 36;
    }

    // 客户要说的话：给谁 + 题字 + 祝福语 + 署名，全打到海报上，汇总成一张
    const capInput = document.getElementById('caption-input');
    const caption = capInput ? capInput.value.trim() : '';
    const signInput = document.getElementById('sign-input');
    const signature = signInput && signInput.value.trim() ? signInput.value.trim() : '我';
    const recInput = document.getElementById('recipient-input');
    const recipient = recInput ? recInput.value.trim() : '';

    ctx.textAlign = 'center';
    // 祝福语
    ctx.font = '40px ' + HAND_FONT;
    ctx.fillStyle = '#f5e6c4';
    const lines = STATE.blessing || ['愿你被世界温柔以待', '所有的美好都如期而至', '想你的时候，就看看这些照片'];
    for (const line of lines) {
        ctx.fillText(line, W / 2, y);
        y += 56;
    }

    // 朋友玩之后的数据
    if (friendData && (friendData.reply || friendData.collected != null)) {
        y += 24;
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.4)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 160, y);
        ctx.lineTo(W / 2 + 160, y);
        ctx.stroke();
        y += 56;
        ctx.font = '38px ' + HAND_FONT;
        ctx.fillStyle = '#ffd76a';
        ctx.fillText('朋友的回礼', W / 2, y);
        y += 56;
        ctx.font = '36px ' + HAND_FONT;
        ctx.fillStyle = '#f5e6c4';
        if (friendData.reply) {
            const reply = friendData.reply.length > 30 ? friendData.reply.slice(0, 30) + '…' : friendData.reply;
            ctx.fillText('「' + reply + '」', W / 2, y);
            y += 52;
        }
        if (friendData.collected != null && friendData.total) {
            ctx.fillText(`收集了 ${friendData.collected} / ${friendData.total} 张照片`, W / 2, y);
            y += 52;
        }
        if (friendData.playSeconds != null) {
            ctx.fillText('朋友用了 ' + formatPlayTime(friendData.playSeconds) + '集齐', W / 2, y);
            y += 52;
        }
    }

    // 署名
    ctx.textAlign = 'right';
    ctx.font = '36px ' + HAND_FONT;
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText('— ' + signature, W - 70, H - 110);

    // 品牌
    ctx.textAlign = 'center';
    ctx.font = '24px ui-monospace, Menlo, monospace';
    ctx.fillStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.fillText(CONFIG.brand, W / 2, H - 60);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `greeting-card-poster-${stamp}.jpg`;
    // 只返回海报文件（blob 链接 + 文件名），不在这里直接下载；
    // 由页面上的海报预览浮层展示，客户点“下载海报”才下载。
    return { url, filename };
}

/** 海报预览浮层里的“下载海报”按钮用：触发一次下载（iOS 打开新标签长按保存）。 */
export function downloadPoster(url, filename) {
    if (!url) return false;
    const opened = isIOS() ? window.open(url, '_blank') : clickDownload(url, filename);
    return Boolean(opened);
}

/** 把秒数写成人话：65 → "1 分 5 秒"，45 → "45 秒"。 */
function formatPlayTime(sec) {
    const s = Math.max(0, Math.round(sec));
    if (s < 60) return s + ' 秒';
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} 分 ${r} 秒` : `${m} 分钟`;
}

function clickDownload(url, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    return true;
}

function isIOS() {
    // iPadOS 13 起 userAgent 伪装成 Mac，得靠触摸点数量再确认一次
    const ua = navigator.userAgent;
    return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** 保存图片只画右下角小水印，不再画顶上的场景标题（「圣诞场景」那行字不要了）。 */
/** 保存的图片是一张完整的贺卡：上面 to: 对方名称，下面一块底板写题字 + 祝福语 + 右下角自己的名字。
 * 朋友收到一打开就看明白，不是一张空场景。 */
function drawCardText(ctx, width, height) {
    const scale = width / 1600;
    const recInput = document.getElementById('recipient-input');
    const recipient = recInput ? recInput.value.trim() : '';
    const signInput = document.getElementById('sign-input');
    const signature = signInput && signInput.value.trim() ? signInput.value.trim() : '我';
    const capInput = document.getElementById('caption-input');
    const caption = capInput ? capInput.value.trim() : '';
    const blessings = (typeof STATE !== 'undefined' && STATE.blessing && STATE.blessing.length)
        ? STATE.blessing.slice(0, 3) : [];
    ctx.shadowBlur = 0;
    ctx.letterSpacing = '0px';
    // 上面：to: 对方名称
    if (recipient) {
        ctx.textAlign = 'center';
        ctx.font = `${Math.round(44 * scale)}px ${HAND_FONT}`;
        ctx.fillStyle = '#ffd76a';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 12 * scale;
        ctx.fillText('to: ' + recipient, width / 2, 64 * scale);
        ctx.shadowBlur = 0;
    }
    // 下面：明信片的米白纸面 + 深色墨水手写祝福语（题字场景里已经写了一遍，这里不重复）
    if (blessings.length) {
        const panelH = 28 + blessings.length * 52 + 110;
        const panelY = height - panelH * scale;
        // 纸面：暖米白，顶部一条细金线，像明信片的背面
        ctx.fillStyle = '#f7efdc';
        ctx.fillRect(0, panelY, width, height - panelY);
        ctx.fillStyle = 'rgba(212, 175, 55, 0.9)';
        ctx.fillRect(0, panelY, width, 3 * scale);
        ctx.textAlign = 'center';
        let y = panelY + 40 * scale;
        ctx.font = `${Math.round(34 * scale)}px ${HAND_FONT}`;
        ctx.fillStyle = '#4a3f30';
        for (const line of blessings) {
            ctx.fillText(line, width / 2, y);
            y += 52 * scale;
        }
    }
    // 右下角：自己的名字（墨水手写，写在纸面上）
    ctx.textAlign = 'right';
    ctx.font = `${Math.round(40 * scale)}px ${HAND_FONT}`;
    ctx.fillStyle = '#3a2e22';
    ctx.shadowBlur = 0;
    ctx.fillText('— ' + signature, width - 40 * scale, height - 58 * scale);
    // 整张图一圈细金边，像明信片的边
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.85)';
    ctx.lineWidth = 4 * scale;
    ctx.strokeRect(2 * scale, 2 * scale, width - 4 * scale, height - 4 * scale);
}

function drawWatermark(ctx, width, height) {
    const scale = width / 1600;
    ctx.shadowBlur = 0;
    ctx.letterSpacing = '0px';
    ctx.font = `400 ${Math.round(14 * scale)}px ui-monospace, Menlo, monospace`;
    ctx.fillStyle = 'rgba(212, 175, 55, 0.35)';
    ctx.textAlign = 'right';
    ctx.fillText(WATERMARK, width - 28 * scale, height - 24 * scale);
}

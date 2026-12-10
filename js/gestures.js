/**
 * MediaPipe 手势识别。
 *
 * 设计前提：这一整块都是「锦上添花」。没有摄像头、用户拒绝授权、CDN 连不上，
 * 都只会让手势失效，绝不能影响 3D 场景的渲染 —— 旧版本把 `await initMediaPipe()`
 * 放在 init() 里且没有兜底，模型下载一失败就永远停在 loading 界面。
 */
import { CONFIG, STATE } from './config.js';
import { getShapeLabel } from './shapePoints.js';
import { particleSystem } from './particle.js';
import { setStatus, setDebug, setMode, triggerMelancholy } from './ui.js';
import { playClip, getHeartClip } from './music.js';

// MediaPipe 从 CDN 加载（和上游原仓库一样）：手势模型和 wasm 都走 jsDelivr / Google 模型库，打开页面需要联网。
const WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm';
const MODEL_PATH = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const MODE_LABEL = {
    SHAPE: '握拳 · 聚成形',
    SCATTER: '张开 · 星云',
    FOCUS: '捏合 · 看照片',
};

// 连续出错多少帧才提示用户（偶发单帧失败不值得打扰）
const ERROR_LIMIT = 30;

let handLandmarker = null;
let video = null;
let lastVideoTime = -1;
let consecutiveErrors = 0;

let facingMode = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) ? 'user' : 'environment';  // 手机默认前置（手势要对着自己），桌面默认后置
let mirrored = false;         // 前置镜像，后置不镜像
let lastHeartAt = 0;          // 比心触发节流：3 秒内只触发一次
let fistStreak = 0;   // 握拳连续认出的次数（要认 2 次才聚形）
let openStreak = 0;   // 张开连续认出的次数（要认 2 次才散开）
let lastGestureAt = 0;        // 聚合/散开上次触发时间（成型后等 2 秒再捕捉下一个动作）
let currentStream = null;
let loopStarted = false;

/** @returns {Promise<boolean>} 手势是否成功启用 */
export async function initGestures() {
    video = document.getElementById('webcam');

    try {
        // 只有用户点「开启摄像头」时才拉 0.9MB 的手势库，首屏不加载
        const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
        const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
        handLandmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numHands: 1,
        });
    } catch (err) {
        console.warn('[tree] 手势模型加载失败，仅鼠标模式可用', err);
        disableWebcamUI('手势模型加载失败 · 鼠标仍可操作');
        return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
        disableWebcamUI('此浏览器不支持摄像头 · 鼠标仍可操作');
        return false;
    }

    if (!(await startCamera())) {
        disableWebcamUI('摄像头不可用 · 鼠标仍可操作');
        return false;
    }
    setStatus('摄像头已开启，伸手试试');
    return true;
}

/** 打开当前 facingMode 的摄像头；失败返回 false（不改 UI，由调用方决定）。 */
export async function startCamera() {
    if (currentStream) {
        currentStream.getTracks().forEach((t) => t.stop());
        currentStream = null;
    }
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 30 },
                facingMode: { ideal: facingMode },
            },
        });
        // 有些设备没有后置摄像头，ideal 会静默回落到前置 —— 以实际拿到的
        // facingMode 为准，不符就当失败，让调用方回滚。
        const got = stream.getVideoTracks()[0]?.getSettings().facingMode;
        if (got && got !== facingMode) {
            stream.getTracks().forEach((t) => t.stop());
            return false;
        }
        currentStream = stream;
        video.srcObject = stream;
        video.classList.toggle('mirrored', mirrored);
        const wrapper = document.getElementById('webcam-wrapper');
        if (wrapper) wrapper.style.display = '';
        if (!loopStarted) {
            loopStarted = true;
            if (video.readyState >= 2) predictWebcam();
            else video.addEventListener('loadeddata', predictWebcam, { once: true });
        }
        return true;
    } catch (err) {
        console.warn('[tree] 摄像头不可用', err);
        return false;
    }
}

/** 关闭摄像头：停掉视频流，藏起预览框。 */
export function stopCamera() {
    if (currentStream) {
        currentStream.getTracks().forEach((t) => t.stop());
        currentStream = null;
    }
    if (video) video.srcObject = null;
    hideWebcamWrapper();
    setStatus('摄像头已关闭 · 鼠标仍可操作');
}

/** 藏起摄像头预览框（页面启动时默认关闭，不弹权限）。 */
export function hideWebcamWrapper() {
    const wrapper = document.getElementById('webcam-wrapper');
    if (wrapper) wrapper.style.display = 'none';
}

/** 前置 / 后置切换。失败时回滚到原来的摄像头，返回 false。 */
export async function switchCamera() {
    const prevMode = facingMode;
    const prevMirrored = mirrored;
    facingMode = facingMode === 'user' ? 'environment' : 'user';
    mirrored = facingMode === 'user';
    if (await startCamera()) {
        setStatus(facingMode === 'environment' ? '已切换到后置摄像头' : '已切换到前置摄像头');
        return true;
    }
    facingMode = prevMode;
    mirrored = prevMirrored;
    await startCamera();
    setStatus('没有后置摄像头 · 仍用前置');
    return false;
}

/** 当前用的摄像头：'user' 前置 / 'environment' 后置。 */
export function currentFacingMode() {
    return facingMode;
}

function disableWebcamUI(message) {
    const wrapper = document.getElementById('webcam-wrapper');
    if (wrapper) wrapper.style.display = 'none';
    setStatus(message);
}

function predictWebcam() {
    // rAF 必须排在最前：一旦 detectForVideo 抛错（video 尚未就绪、GPU 上下文
    // 丢失、ROI 异常），循环就再也排不上队，手势会在余下的整个会话里静默失效。
    requestAnimationFrame(predictWebcam);

    if (!handLandmarker || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;

    try {
        processGestures(handLandmarker.detectForVideo(video, performance.now()));
    } catch (err) {
        // 偶发一帧失败无所谓，下一帧再来；连续失败才值得提醒
        if (++consecutiveErrors === ERROR_LIMIT) {
            console.warn(`[tree] 手势识别连续 ${ERROR_LIMIT} 帧出错，已降级为鼠标操作`, err);
            setStatus('手势识别异常 · 鼠标仍可操作');
        }
        return;
    }

    consecutiveErrors = 0;
}

/** 摄像头背景虚化：整帧模糊变暗，手按关键点包围盒抠出来清晰画在上面（人像模式）。 */
let camCanvas = null, camCtx = null;
function drawCamBlur(lm) {
    try {
        if (!video || video.readyState < 2 || !video.videoWidth) return;
        if (!camCanvas) {
            camCanvas = document.getElementById('webcam-blur');
            if (!camCanvas) return;
            camCtx = camCanvas.getContext('2d');
            const wrapper = document.getElementById('webcam-wrapper');
            if (wrapper) wrapper.classList.add('blur-on');
        }
        const w = video.videoWidth, h = video.videoHeight;
        if (camCanvas.width !== w || camCanvas.height !== h) {
            camCanvas.width = w; camCanvas.height = h;
        }
        camCtx.save();
        if (mirrored) { camCtx.translate(w, 0); camCtx.scale(-1, 1); } // 前置镜像：视频和手一起翻，位置才对得上
        // 背景：整帧模糊 + 稍暗
        camCtx.filter = 'blur(10px) brightness(0.7)';
        camCtx.drawImage(video, 0, 0, w, h);
        camCtx.filter = 'none';
        // 手：按关键点包围盒抠出来，清晰画在上面
        if (lm && lm.length) {
            let minX = 1, minY = 1, maxX = 0, maxY = 0;
            for (const p of lm) {
                if (p.x < minX) minX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.x > maxX) maxX = p.x;
                if (p.y > maxY) maxY = p.y;
            }
            const pad = 0.12;
            const sx = Math.max(0, (minX - pad) * w), sy = Math.max(0, (minY - pad) * h);
            const sw = Math.min(w, (maxX + pad) * w) - sx, sh = Math.min(h, (maxY + pad) * h) - sy;
            if (sw > 10 && sh > 10) camCtx.drawImage(video, sx, sy, sw, sh, sx, sy, sw, sh);
        }
        camCtx.restore();
    } catch (e) { /* 虚化失败不影响手势识别，下一帧再试 */ }
}

/**
 * 用「相对比例」而非绝对像素距离判定手势，
 * 这样手离摄像头远近不同也能稳定识别。
 */
function processGestures(result) {
    if (!result.landmarks?.length) {
        STATE.hand.detected = false;
        setStatus('未检测到手');
        setDebug('—');
        drawCamBlur(null); // 没手也把背景虚化掉
        return;
    }

    const lm = result.landmarks[0];
    drawCamBlur(lm); // 每帧都画：背景模糊、手清晰
    const wrist = lm[0];
    const middleMCP = lm[9];   // 中指指根

    // 以「手腕→中指指根」为基准长度，抵消远近带来的尺度差异。
    // 这道门槛必须在写 STATE.hand 之前：手太小说明人离得很远或识别不稳，
    // 此时的坐标抖得厉害，一旦写进去就会直接甩动 SCATTER 模式下的视角。
    const handSize = Math.hypot(middleMCP.x - wrist.x, middleMCP.y - wrist.y);
    if (handSize < CONFIG.gestures.minHandSize) {
        STATE.hand.detected = false;
        return;
    }

    STATE.hand.detected = true;

    // 取负号做镜像：预览画面用 CSS scaleX(-1) 翻转过（照镜子的直觉），
    // 而 MediaPipe 给的是未翻转的原始坐标。不翻的话，用户看着预览里手往右移，
    // 树却往反方向转 —— 画面和操作对不上。
    // 前置预览是镜像过的，要取负号；后置不镜像，不取负。
    STATE.hand.x = (mirrored ? -1 : 1) * (middleMCP.x - 0.5) * 2;
    STATE.hand.y = (middleMCP.y - 0.5) * 2;

    const tips = [lm[8], lm[12], lm[16], lm[20]];
    const avgTipDist =
        tips.reduce((sum, t) => sum + Math.hypot(t.x - wrist.x, t.y - wrist.y), 0) / tips.length;

    const extensionRatio = avgTipDist / handSize;
    const pinchRatio = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / handSize;
    // 比心（手指比心）：拇指和食指尖捏在一起，其余三指卷着，食指是伸出来的（不是握拳）。
    // 不能用拇指到食指第二关节的距离来判——真做比心时拇指不一定贴到第二关节，
    // 而且比心时四指尖平均离手腕近，会被前面的「握拳」分支抢先认成拳。
    // 改判：拇指食指捏住 + 其余三指卷 + 食指尖离手腕不算太近（食指伸着）。
    const _d = (p) => Math.hypot(p.x - wrist.x, p.y - wrist.y) / handSize;
    const otherCurl = (_d(lm[12]) + _d(lm[16]) + _d(lm[20])) / 3;
    const indexTipDist = _d(lm[8]);
    const isHeart = pinchRatio < g.pinchRatio && otherCurl < 1.35 && indexTipDist > 0.9;

    setDebug(
        `size ${handSize.toFixed(3)} · ext ${extensionRatio.toFixed(2)} · pinch ${pinchRatio.toFixed(2)}`
    );

    const g = CONFIG.gestures;

    // 聚合（握拳）/ 散开（张开）：连续认出 2 次才做（单帧一闪的误判不触发），
    // 不要求保持时间，手势一认出来就做；做完等 2 秒再捕捉下一个动作，
    // 让粒子有时间聚成形、客户能看清成型效果，不会被下一个手势打断。
    const now = performance.now();
    // 比心先判：比心时其余三指卷着，四指尖平均离手腕近，放握拳前面会被误认成拳
    if (isHeart) {
        fistStreak = 0; openStreak = 0;
        // 比心：拇指食指相触、其余三指卷 → 隐藏的忧郁 + 唱「若生命直到这里从此没有我」
        if (now - lastHeartAt > 3000) {
            lastHeartAt = now;
            triggerMelancholy();
            const hc = getHeartClip();
            if (hc) playClip(hc);
            setStatus('比心 · 隐藏的忧郁');
        }
    } else if (extensionRatio < g.fistExtensionRatio) {
        // 先判握拳：否则大拇指贴近食指时会被误判成「捏合」
        openStreak = 0;
        fistStreak++;
        if (fistStreak >= 2 && now - lastGestureAt > 2000) {
            lastGestureAt = now;
            fistStreak = 0;
            setMode('SHAPE');
        }
    } else if (pinchRatio < g.pinchRatio) {
        fistStreak = 0; openStreak = 0;
        if (STATE.mode !== 'FOCUS') {
            setMode('FOCUS');
            const photos = particleSystem.filter((p) => p.type === 'PHOTO');
            STATE.focusTarget = photos.length
                ? photos[Math.floor(Math.random() * photos.length)].mesh
                : null;
        }
    } else if (extensionRatio > g.openExtensionRatio) {
        fistStreak = 0;
        openStreak++;
        if (openStreak >= 2 && now - lastGestureAt > 2000) {
            lastGestureAt = now;
            openStreak = 0;
            setMode('SCATTER');
        }
    } else {
        fistStreak = 0; openStreak = 0;
    }

    // 聚形时报当前形状的名字（比如「握拳 · 聚成爱心」）
    const label = STATE.mode === 'SHAPE'
        ? `握拳 · 聚成${getShapeLabel(STATE.shape)}`
        : (MODE_LABEL[STATE.mode] ?? STATE.mode);
    setStatus(label);
}

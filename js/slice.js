/**
 * 切一切（水果忍者玩法）：不用按钮，划过去就切。
 * - 鼠标：悬停快速划过就切（按住拖动是转镜头，不切）。
 * - 触摸：按住快速划过就切，慢拖是转镜头。
 * - 切照片：照片沿刀口切成两半飞开、淡出，2 秒后长回来。
 * - 切粒子：刀口两侧的星星 / 装饰粒子沿刀口垂直方向分开，慢慢聚回原形。
 */
import * as THREE from 'three';
import { STATE, CONFIG } from './config.js';
import { PRESETS } from './presets.js';
import { scene, camera, renderer, mainGroup, setSceneVisible } from './scene.js';
import { particleSystem, shakeAll, setScatterText } from './particle.js';
import { spawnBurst, spawnBurstCluster } from './burst.js';
import { playClip, stopMusic, resumeMusic, getSliceClip, isSfxOn, getRecordingAudioNodes } from './music.js';
import { setFallingVisible } from './fallingText.js';
import { showLightbox, notePhotoCut, showSliceAction, showSweetLine, triggerMelancholy, discoverWord, getNextUndiscoveredWord } from './ui.js';

/** 划多快才算「切」：慢拖是转镜头，快划才是切。 */
const SLICE_SPEED = 200; // px/s

let bladeCanvas = null;
let bladeCtx = null;
let trail = []; // {x, y, t} 最近 150ms 的刀光轨迹
let pointerDown = false;
let lastMove = null; // {x, y, t} 上一次划动位置（算速度用）
let lastParticleSlice = 0;
let audioCtx = null;
// 一次划动只切一张照片：一划过去连切好几张，看着像把照片剁碎了；切完一张就等下一次划动
let photoCutThisSwipe = false;
let modeBeforePhotoCut = null; // 切照片前是什么模式（聚形/散开），关大图后要回到它
export function getModeBeforePhotoCut() { return modeBeforePhotoCut; }
export function clearModeBeforePhotoCut() { modeBeforePhotoCut = null; }

/** 飞开的两半照片：{group, vel, axis, spin, life, maxLife, planeLocal, clipPlane, mats} */
const halves = [];
/** 被切掉的照片：{group}（不再自动长回来，等「再玩一次」统一恢复） */
const slicedPhotos = [];

/** 「再玩一次」：把所有切掉的照片恢复回场景里。 */
/** 一键收集用：把一张还没切的照片直接收走（藏起来、记成已切），不经过划刀；
 * 这样「再玩一次」也能把它恢复回来。 */
export function collectPhotoGroup(group) {
    if (!group || group.userData.sliced) return;
    group.visible = false;
    group.userData.sliced = true;
    slicedPhotos.push({ group });
}
export function restorePhotos() {
    for (const s of slicedPhotos) {
        s.group.visible = true;
        s.group.userData.sliced = false;
    }
    slicedPhotos.length = 0;
    restoreBackground();
}

/** 大图关掉后：背景和音乐回来（切照片时清掉的）。照片本身不回来，留在收集角里。 */
export function restoreBackground() {
    // 背景和音乐一起回来（切照片时清掉的）
    setSceneVisible(true);
    setFallingVisible(true);
    resumeMusic();
}

const _tmpV = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();

/** 摇一摇：摇树（按钮 + 手机摇晃都走这里）。 */
export function shakeTree() {
    shakeAll(5);
    spawnBurstCluster(window.innerWidth / 2, window.innerHeight * 0.4, 3);
    spawnSwipeWord(window.innerWidth / 2, window.innerHeight * 0.4);
}

/** 双击：爱心大爆发（金色烟花 + 一句心里话）。 */
let lastTapAt = 0, lastTapX = 0, lastTapY = 0;
function onDoubleTap(e) {
    const now = performance.now();
    if (now - lastTapAt < 350) return; // 防连点
    lastTapAt = now;
    // 双击/双点：转回正面（老问题：拖转之后字/树歪着，双击就该正回来）
    STATE.rotation.y = 0;
    STATE.rotation.x = 0;
    spawnBurstCluster(e.clientX, e.clientY, 5);
    const words = WORD_POOL;
    const el = document.createElement('div');
    el.className = 'swipe-word';
    el.textContent = '❤ ' + words[Math.floor(Math.random() * words.length)];
    el.style.left = e.clientX + 'px';
    el.style.top = e.clientY + 'px';
    el.style.setProperty('--drift', '0px');
    document.body.appendChild(el);
    setTimeout(() => { el.classList.add('fade'); setTimeout(() => el.remove(), 1200); }, 6000);
}

export function initSlice() {
    ensureBladeCanvas();
    // 监听 window 而不是只监听画布：划过「散开 / 聚成」按钮也要能触发功能。
    // 输入框、滑杆不参与（拖音量、打字不算切）。
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('dblclick', onDoubleTap);
    // 手机双点：两次 pointerup 间隔 < 300ms 且位置接近，就当双击（恢复正面）
    let _lastTapUp = 0, _lastTapX = 0, _lastTapY = 0;
    window.addEventListener('pointerup', (e) => {
        if (e.target && (e.target.closest('input, select, textarea, button, a'))) return;
        const now = performance.now();
        const dx = e.clientX - _lastTapX, dy = e.clientY - _lastTapY;
        if (now - _lastTapUp < 300 && dx * dx + dy * dy < 900) {
            _lastTapUp = 0;
            onDoubleTap(e);
        } else {
            _lastTapUp = now; _lastTapX = e.clientX; _lastTapY = e.clientY;
        }
    });
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
}

/** 输入框 / 滑杆 / 下拉框：拖动、打字都不算切。 */
function isUIControlTarget(e) {
    const t = e.target;
    if (!t || !t.closest) return false;
    return !!t.closest('input, textarea, select');
}

function ensureBladeCanvas() {
    if (bladeCanvas) return;
    bladeCanvas = document.createElement('canvas');
    bladeCanvas.id = 'blade-canvas';
    bladeCanvas.style.cssText = 'position:fixed;inset:0;z-index:6;pointer-events:none;';
    document.body.appendChild(bladeCanvas);
    bladeCtx = bladeCanvas.getContext('2d');
    const resize = () => {
        const dpr = Math.min(window.devicePixelRatio, 2);
        bladeCanvas.width = Math.round(window.innerWidth * dpr);
        bladeCanvas.height = Math.round(window.innerHeight * dpr);
        bladeCanvas.style.width = window.innerWidth + 'px';
        bladeCanvas.style.height = window.innerHeight + 'px';
    };
    resize();
    window.addEventListener('resize', resize);
}

function onPointerMove(e) {
    if (STATE.isDrawing) return; // 画画模式：拖动是在画画，不切
    if (STATE.paused) return;
    if (isUIControlTarget(e)) return;  // 拖滑杆、打字不算切
    const now = performance.now();
    // 鼠标：悬停（没按住）不切 —— 光把鼠标移过去不能散；
    // 只有按住左键快速划过才切（和触屏一样，快划=切、慢拖=转镜头）。
    if (e.pointerType === 'mouse') {
        if (e.buttons === 0) { lastMove = { x: e.clientX, y: e.clientY, t: now }; return; }
        if (isFast(e.clientX, e.clientY, now)) pushTrail(e.clientX, e.clientY);
        lastMove = { x: e.clientX, y: e.clientY, t: now };
        return;
    }
    // 触摸 / 手写笔：按住快速划过才切，慢拖是转镜头
    if (!pointerDown) return;
    if (isFast(e.clientX, e.clientY, now)) pushTrail(e.clientX, e.clientY);
    lastMove = { x: e.clientX, y: e.clientY, t: now };
}

/** 这次划动够不够快（快划 = 切，慢拖 = 转镜头）。 */
function isFast(x, y, now) {
    if (!lastMove) return false;
    const dt = Math.max(1, now - lastMove.t);
    const speed = Math.hypot(x - lastMove.x, y - lastMove.y) / dt * 1000;
    return speed > SLICE_SPEED;
}

function onPointerDown(e) {
    if (STATE.isDrawing) return; // 画画模式：按下是在画画，不切
    if (STATE.paused) return;
    if (isUIControlTarget(e)) return;  // 点输入框、滑杆不算切
    pointerDown = true;
    photoCutThisSwipe = false; // 新的一划，可以再切一张
    lastMove = { x: e.clientX, y: e.clientY, t: performance.now() };
}

function onPointerUp() {
    pointerDown = false;
    lastMove = null;
}

function pushTrail(x, y) {
    const now = performance.now();
    trail.push({ x, y, t: now });
    while (trail.length && now - trail[0].t > 150) trail.shift();
}

/** 每帧：画刀光、沿刀光做切的判定、推飞开的两半。 */
export function updateSlice(dt) {
    updateHalves(dt);
    if (!trail.length) {
        if (bladeCtx) bladeCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        photoCutThisSwipe = false; // 刀光停了，下一划可以再切一张（鼠标悬停划切也按这个算）
        return;
    }
    drawBlade();
    trySlice();
    const now = performance.now();
    while (trail.length && now - trail[0].t > 150) trail.shift();
}

function drawBlade() {
    if (!bladeCtx) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    bladeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bladeCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (trail.length < 2) return;
    const now = performance.now();
    bladeCtx.lineCap = 'round';
    bladeCtx.lineJoin = 'round';
    for (let i = 1; i < trail.length; i++) {
        const p0 = trail[i - 1], p1 = trail[i];
        const age = (now - p1.t) / 150; // 0 新 → 1 旧
        if (age >= 1) continue;
        const alpha = (1 - age) * 0.9;
        const width = 2 + (1 - age) * 7;
        bladeCtx.strokeStyle = `rgba(255, 220, 120, ${alpha * 0.5})`;
        bladeCtx.lineWidth = width + 6;
        bladeCtx.beginPath(); bladeCtx.moveTo(p0.x, p0.y); bladeCtx.lineTo(p1.x, p1.y); bladeCtx.stroke();
        bladeCtx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
        bladeCtx.lineWidth = width;
        bladeCtx.beginPath(); bladeCtx.moveTo(p0.x, p0.y); bladeCtx.lineTo(p1.x, p1.y); bladeCtx.stroke();
    }
}

/** 沿这帧刀光划过的线段采样，快速挥刀也不会漏切。 */
function trySlice() {
    if (STATE.paused || trail.length < 2) return;
    // 点一下不算切：只有划过的总距离够长（一次真正的挥动）才切，
    // 否则手指/鼠标点一下带的那点抖动也会误触发。
    let total = 0;
    for (let i = 1; i < trail.length; i++) {
        total += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].y - trail[i - 1].y);
    }
    if (total < 156) return; // 划的幅度要够大（156px = 120px 再加 30%）才算切，小划不算，免得轻轻一碰就切
    const a = trail[trail.length - 2], b = trail[trail.length - 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;
    const steps = Math.min(12, Math.max(1, Math.ceil(dist / 12)));
    for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        sliceAt(a.x + dx * k, a.y + dy * k, dx, dy);
    }
}


/** 划过出字：一划，字就留在那儿（不像流沙一下就没了）。
 * 字从客户的输入框里取（一个字一个字轮着出），没写就用默认的祝福词；
 * 字飘起来、慢慢淡，6 秒后才消失，够看清、够握住。 */
// 飘词池：本页的 CONFIG.swipeWords（冬至页是冬至词，圣诞页是圣诞词）+ 预设库全部短句（6 组 × 15 = 90 句），去重打乱，200+ 句轮着出，不再只有 5 个。
function buildWordPool() {
    const pool = new Set(CONFIG.swipeWords || []);
    for (const g of Object.values(PRESETS)) for (const w of (g.short || [])) pool.add(w);
    return [...pool];
}
const WORD_POOL = buildWordPool();
const SWIPE_WORDS = WORD_POOL;
let swipeWordIdx = 0;
function spawnSwipeWord(x, y) {
    const input = document.getElementById('caption-input');
    const cap = (input ? input.value.trim() : '') || CONFIG.textDefault || '';
    // 客户写了字：把字拆开一个一个出；没写：用默认祝福词轮着出
    const chars = cap.replace(/\s+/g, '').split('');
    let word;
    if (chars.length) {
        word = chars[swipeWordIdx % chars.length];
    } else {
        word = SWIPE_WORDS[swipeWordIdx % SWIPE_WORDS.length];
    }
    swipeWordIdx++;
    const el = document.createElement('div');
    el.className = 'swipe-word';
    el.textContent = word;
    el.style.left = (x + (Math.random() - 0.5) * 40) + 'px';
    el.style.top = (y + (Math.random() - 0.5) * 20) + 'px';
    el.style.setProperty('--drift', ((Math.random() - 0.5) * 60) + 'px');
    document.body.appendChild(el);
    // 6 秒后淡出移除
    setTimeout(() => { el.classList.add('fade'); setTimeout(() => el.remove(), 1200); }, 6000);
}

const _proj = new THREE.Vector3();

/** 世界坐标投影到屏幕像素；跑到镜头后面返回 null。 */
function worldToScreen(wx, wy, wz) {
    _proj.set(wx, wy, wz).project(camera);
    if (_proj.z > 1) return null;
    return {
        x: (_proj.x + 1) / 2 * window.innerWidth,
        y: (-_proj.y + 1) / 2 * window.innerHeight,
    };
}

/* ---------- 切到功能：划过按钮 / 散开的字，触发对应的功能，角落里显示 ---------- */
let lastSliceActionAt = 0;
/** 刀口落在这个点：先看是不是切到了功能（按钮 / 散开的字）。 */
function checkSliceTriggers(x, y) {
    const now = performance.now();
    if (now - lastSliceActionAt < 800) return false;  // 一次挥刀只触发一次功能
    // 1) 切到「散开」按钮 → 立马散开；切到「聚成」按钮 → 聚起来
    for (const id of ['scatter-btn', 'gather-btn']) {
        const btn = document.getElementById(id);
        if (!btn) continue;
        const r = btn.getBoundingClientRect();
        if (x >= r.left - 10 && x <= r.right + 10 && y >= r.top - 10 && y <= r.bottom + 10) {
            lastSliceActionAt = now;
            btn.click();
            showSliceAction('✂ 已' + (btn.textContent || '').trim());
            return true;
        }
    }
    // 2) 散开时切到粒子拼的字 → 如果拼的是 miss you，触发「隐藏的忧郁」彩蛋（忧郁蓝 I miss you, Do you know?，固定文案，不受输入框影响）；否则自动收起（聚形）
    if (STATE.mode === 'SCATTER') {
        const box = getWordBox();
        if (box && x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
            lastSliceActionAt = now;
            const input = document.getElementById('caption-input');
            const cur = (input ? input.value.trim() : '') || CONFIG.textDefault;
            if (cur.toLowerCase() === 'miss you') {
                triggerMelancholy();
                showSliceAction('✂ 隐藏的忧郁 · I miss you');
                return true;
            }
            const gatherBtn = document.getElementById('gather-btn');
            if (gatherBtn) {
                gatherBtn.click();
                showSliceAction('✂ 已' + (gatherBtn.textContent || '').trim());
                return true;
            }
        }
    }
    return false;
}

/** 散开时粒子拼的字在屏幕上的包围盒（每 500ms 最多算一次，采样 1/3 粒子）。 */
let cachedWordBox = null, cachedWordBoxAt = 0;
function getWordBox() {
    const now = performance.now();
    if (cachedWordBox && now - cachedWordBoxAt < 500) return cachedWordBox;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, n = 0;
    for (let i = 0; i < particleSystem.length; i += 3) {
        const p = particleSystem[i];
        if (p.type === 'PHOTO' || p.type === 'TANGYUAN' || p.isDust) continue;
        const wp = mainGroup.localToWorld(_tmpV.copy(p.mesh.position));
        const sp = worldToScreen(wp.x, wp.y, wp.z);
        if (!sp) continue;
        if (sp.x < minX) minX = sp.x;
        if (sp.y < minY) minY = sp.y;
        if (sp.x > maxX) maxX = sp.x;
        if (sp.y > maxY) maxY = sp.y;
        n++;
    }
    cachedWordBox = n ? { minX: minX - 24, minY: minY - 24, maxX: maxX + 24, maxY: maxY + 24 } : null;
    cachedWordBoxAt = now;
    return cachedWordBox;
}

function sliceAt(x, y, dx, dy) {
    // 先看是不是切到了功能（按钮 / 散开的字），功能优先于切粒子
    if (checkSliceTriggers(x, y)) return;
    // 先看照片：屏幕上离刀口够近就切（不用射线，薄平面射线容易漏，实例网格的包围球还会过期）
    // 一次划动只切一张：切完就标记，同一划里再划过别的照片也不切，免得一划剁碎好几张
    if (!photoCutThisSwipe) {
        for (const p of particleSystem) {
            if (p.type !== 'PHOTO' || !p.mesh.visible || p.mesh.userData.sliced) continue;
            const wp = p.mesh.getWorldPosition(_tmpV);
            const sp = worldToScreen(wp.x, wp.y, wp.z);
            if (!sp) continue;
            if (Math.hypot(sp.x - x, sp.y - y) < 50) {
                photoCutThisSwipe = true;
                slicePhoto(p.mesh, wp.clone(), x, y, dx, dy);
                return;
            }
        }
    }
    // 再看粒子：屏幕上离刀口够近的，沿刀口垂直方向分开
    sliceParticlesNear(x, y, dx, dy);
}

/**
 * 切粒子：屏幕上离刀口够近的粒子，沿「垂直于刀口」的方向分开，
 * 位移写进 sliceOffset（慢慢衰减聚回），不是直接改位置 ——
 * 直接改位置会被每帧的 lerp 瞬间拉回去，根本看不到分离。
 */
function sliceParticlesNear(x, y, dx, dy) {
    const now = performance.now();
    if (now - lastParticleSlice < 50) return;
    // 刀的世界方向 + 分离方向（垂直于刀口、在画面平面内）
    const depth = camera.position.distanceTo(mainGroup.position);
    const bladeDir = screenDirToWorld(x, y, dx, dy, depth);
    const camDir = camera.getWorldDirection(new THREE.Vector3());
    const sepDir = new THREE.Vector3().crossVectors(bladeDir, camDir);
    if (sepDir.lengthSq() < 0.01) sepDir.set(0, 1, 0);
    sepDir.normalize();
    // 换到 mainGroup 本地坐标（粒子位置 / sliceOffset 都是本地坐标）
    const q = mainGroup.getWorldQuaternion(new THREE.Quaternion());
    const sepLocal = sepDir.clone().applyQuaternion(q.clone().invert());
    // 刀口在世界里的参考点：屏幕点反投影到树中心深度
    const bladePoint = screenToWorld(x, y, depth);
    let pushed = 0;
    let cutBall = null; // 切到大球（汤圆/灯笼）：记下它的身份，切完按身份出字
    for (const p of particleSystem) {
        if (p.type === 'PHOTO') continue;  // 流沙（金尘）也跟着刀口散开：手一伸出去，沙就没了
        if (now - p.lastSlicedAt < 600) continue;
        // 粒子世界位置 → 屏幕，离刀口够近才算切到
        const wp = mainGroup.localToWorld(_tmpV.copy(p.mesh.position));
        const sp = worldToScreen(wp.x, wp.y, wp.z);
        if (!sp) continue;
        // 大球（汤圆/灯笼）个头大，刀口划过球面就算切到，检测半径放宽到 120
        const radius = p.type === 'TANGYUAN' ? 120 : 80;
        const dScreen = Math.hypot(sp.x - x, sp.y - y);
        if (dScreen > radius) continue;
        // 在刀口哪一边：粒子相对刀口参考点的偏移，在分离方向上的投影正负
        const side = _tmpV2.copy(wp).sub(bladePoint).dot(sepDir) >= 0 ? 1 : -1;
        const strength = (1 - dScreen / radius) * 6.0 + 1.5;
        p.sliceOffset.addScaledVector(sepLocal, side * strength);
        p.sliceOffset.y += strength * 0.15;
        p.lastSlicedAt = now;
        pushed++;
        if (p.type === 'TANGYUAN' && !cutBall) cutBall = p;
    }
    if (pushed > 0) {
        spawnBurstCluster(x, y, 2);
        spawnSwipeWord(x, y);
        playWhoosh();
        playSliceSong();
        lastParticleSlice = now;
    }
    // 切到球/物就触发对应玩法：金球=散成字，冰蓝物=撒开，粉球=聚成形（任何模式都生效）
    // 汤圆照旧：前 3 个出客户的字，后 5 个出忧郁蓝（触发「隐藏的忧郁」）；忧郁蓝时切球聚回来
    if (cutBall && now - lastSliceActionAt > 800) {
        lastSliceActionAt = now;
        const bt = cutBall.mesh.userData.ballText;
        if (bt === 'text') {
            const b = document.getElementById('scatter-text-btn');
            if (b) { b.click(); showSliceAction('✂ 散成字'); }
        } else if (bt === 'scatter') {
            const b = document.getElementById('scatter-btn');
            if (b) { b.click(); showSliceAction('✂ 撒开'); }
        } else if (bt === 'gather') {
            const b = document.getElementById('gather-btn');
            if (b) { b.click(); showSliceAction('✂ 聚回来'); }
        } else if (STATE.mode === 'SCATTER' && STATE.isMelancholy) {
            const gatherBtn = document.getElementById('gather-btn');
            if (gatherBtn) {
                gatherBtn.click();
                showSliceAction('✂ 聚回来');
            }
        } else if (STATE.mode !== 'SCATTER' && bt === 'melancholy') {
            triggerMelancholy();
            showSliceAction('✂ I miss you');
        } else if (STATE.mode !== 'SCATTER') {
            const scatterBtn = document.getElementById('scatter-btn');
            if (scatterBtn) {
                scatterBtn.click();
                showSliceAction('✂ 散开成字');
            }
        }
    }
}

/** 切到东西就唱「划过我无边的思量」一句；1.5 秒内只唱一次，免得一划就重播。 */
function playSliceSong() {
    // 粒子切不唱了：划一下就唱太吵（电脑上拖着转场景也会误触）。只有切到照片才唱歌。
    return;
}

/** 屏幕上一点 + 挥刀方向，反投影到指定深度，得到刀的世界方向。 */
function screenDirToWorld(x, y, dx, dy, depth) {
    const p1 = screenToWorld(x, y, depth);
    const p2 = screenToWorld(x + dx, y + dy, depth);
    return p2.sub(p1).normalize();
}

function screenToWorld(x, y, depth) {
    const ndc = new THREE.Vector2(
        (x / window.innerWidth) * 2 - 1,
        -(y / window.innerHeight) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    return ray.ray.at(depth, new THREE.Vector3());
}

/**
 * 切照片：沿刀口把照片切成两半。
 * 两半用裁剪面（clipping plane）切出来，本地坐标的裁剪面每帧跟着
 * half 的朝向更新成世界坐标，翻滚时切口不会跑偏。
 */
function slicePhoto(group, hitPointWorld, screenX, screenY, dx, dy) {
    const worldPos = group.getWorldPosition(new THREE.Vector3());
    const q = group.getWorldQuaternion(new THREE.Quaternion());
    const N = new THREE.Vector3(0, 0, 1).applyQuaternion(q); // 照片法线
    const depth = camera.position.distanceTo(worldPos);
    const Dworld = screenDirToWorld(screenX, screenY, dx, dy, depth);
    // 刀在照片平面上的方向
    let Dp = Dworld.clone().sub(N.clone().multiplyScalar(Dworld.dot(N)));
    if (Dp.lengthSq() < 0.01) Dp = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    Dp.normalize();
    const Perp = new THREE.Vector3().crossVectors(N, Dp).normalize(); // 两半分开的方向

    // 切口在照片本地坐标里
    const P_local = group.worldToLocal(hitPointWorld.clone());
    const Dp_local = Dp.clone().applyQuaternion(new THREE.Quaternion().copy(q).invert());
    const Perp_local = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), Dp_local).normalize();
    const planeA_local = new THREE.Plane().setFromNormalAndCoplanarPoint(Perp_local, P_local);
    const planeB_local = new THREE.Plane().setFromNormalAndCoplanarPoint(Perp_local.clone().negate(), P_local);

    // 藏起原照片，不再长回来（切掉就是收集走了，留在右下角收集角里）；
    // 集齐全部、看完对朋友说的话、点「再玩一次」才会全部恢复
    group.visible = false;
    group.userData.sliced = true;
    slicedPhotos.push({ group });

    for (const [planeLocal, sign] of [[planeA_local, 1], [planeB_local, -1]]) {
        const half = group.clone(true);
        const mats = [];
        const clipPlane = new THREE.Plane();
        half.traverse((o) => {
            if (o.isMesh) {
                o.material = o.material.clone();
                o.material.transparent = true;
                o.material.clippingPlanes = [clipPlane];
                mats.push(o.material);
            }
        });
        half.position.copy(worldPos);
        half.quaternion.copy(q);
        half.scale.copy(group.getWorldScale(new THREE.Vector3()));
        scene.add(half);
        halves.push({
            group: half,
            vel: Perp.clone().multiplyScalar(sign * (3.5 + Math.random() * 1.5))
                .add(N.clone().multiplyScalar(1.2))
                .add(new THREE.Vector3(0, 1.2, 0)),
            axis: Dp.clone(),
            spin: (Math.random() * 0.6 + 0.4) * sign * 2.2,
            life: 1.15,
            maxLife: 1.15,
            planeLocal,
            clipPlane,
            mats,
        });
    }
    playWhoosh();
    modeBeforePhotoCut = STATE.mode; // 记下切之前的模式，关大图后回到它（同划可能顺带切了球、触发了散开/忧郁）
    // 切到照片：背景全部清空（3D 场景 + 飘落文字都藏起来），背景音乐停掉，
    // 直接唱「划过我无边的思量」。恢复照片 / 再玩一次时背景和音乐再回来。
    setSceneVisible(false);
    setFallingVisible(false);
    stopMusic();
    // 切到照片：按照片编号唱不同的「划过我」（歌里有 3 段，1/2/3 号轮着来）；新文件名，不会被旧缓存挡住
    const photoIdx = (group.userData && typeof group.userData.photoIndex === 'number') ? group.userData.photoIndex : 0;
    const clip = getSliceClip(photoIdx);
    if (clip) { playClip(clip, 0.45); spawnMeteorShower(); }  // 划过我一响就下流星雨
    showCutWord(screenX, screenY, randomCutWord());
    changeScatterTextOnCut(); // 切一下换一句散开文字，更好玩
    // 切到的照片弹出来放大看：客户做好要分享给朋友，分享时照片会临时存到服务器，先让客户看清是哪张图
    // 看完关掉大图后，这张照片会缩进右下角的收集角（集齐全部出惊喜）
    if (group.userData && group.userData.photoCanvas) {
        notePhotoCut(group.userData.photoCanvas);
        showLightbox(group.userData.photoCanvas);
        showSweetLine(group.userData.photoIndex || 0);  // 每张照片浮它专属的一句话，给朋友看
    }
    spawnBurstCluster(screenX, screenY, 3);
}

/** 切照片时随机浮一个词：想念 / 思念 / 回忆 / 珍藏 / 牵挂 / 惦记 / 心动 / 念念不忘。 */
const CUT_WORDS = ['想念', '思念', '回忆', '珍藏', '牵挂', '惦记', '心动', '念念不忘'];

/** 切一下换一句散开文字：轮动顺序，I miss you 永远排第一（打开先显示 I miss you，
    切一张换下一句，轮完 16 句回到 I miss you）。 */
const CUT_TEXTS = ['I miss you', '想你', '念念不忘', '此情可待', '山水有相逢', '天涯若比邻', '心有灵犀', '一眼万年', '岁月静好', '来日方长', '不期而遇', '久别重逢', '灯火可亲', '人间值得', '温柔以待', '星河滚烫', '人间烟火', '念念不忘必有回响', '念念不忘必无回应'];
/** 悲伤主题（逆流成河）专用的散开/切出来的字：别再出「岁月静好」「人间值得」这种安好的句子。 */
const DESPAIR_TEXTS = ['悲伤逆流成河', '逆流成河', '眼泪成河', '泪流成河', '青春大雨', '雨一直下', '心里下雨', '河水倒流', '物是人非', '曲终人散', '泪如雨下', '黯然神伤', '青春散场', '再见青春', '流年似水', '每当我想起分离时刻', '每当我想起你的选择', '每当我深夜辗转反侧'];
let _cutTextIdx = 0; // 当前是第几句（0 = I miss you，页面默认就是它）
function nextCutText() {
    // 悲伤主题（逆流成河）切出来的字也走悲伤那套，别出安好的句子
    if (typeof STATE !== 'undefined' && STATE.theme === 'despair') {
        _cutTextIdx = (_cutTextIdx + 1) % DESPAIR_TEXTS.length;
        return DESPAIR_TEXTS[_cutTextIdx];
    }
    _cutTextIdx = (_cutTextIdx + 1) % CUT_TEXTS.length;
    return CUT_TEXTS[_cutTextIdx];
}
/** 随机出一句散开文字（不跟当前那句重复），给中间那句自动轮换用 */
export function randomScatterPhrase(exclude) {
    // 悲伤主题（逆流成河）轮换也走悲伤那套，别出「岁月静好」这种安好的句子
    const base = (typeof STATE !== 'undefined' && STATE.theme === 'despair') ? DESPAIR_TEXTS : CUT_TEXTS;
    // 轮换池 = 通用/悲伤文案 + 当前模板那句（比如悲伤逆流成河），不然模板一换上，
    // 5 秒一到就被通用句换掉，模板那句再也回不来了
    const pool = base.slice();
    const tpl = (typeof STATE !== 'undefined' && STATE.templateText) ? STATE.templateText : '';
    if (tpl && !pool.includes(tpl)) pool.push(tpl);
    const rest = pool.filter((x) => x !== exclude);
    if (!rest.length) return pool[0];
    return rest[Math.floor(Math.random() * rest.length)];
}
/** 切一张照片就换一句散开文字：写进文案输入框 + 重采样散开字；
    在散开模式下字立刻变新句，在聚形模式下次散开时就是新句。 */
function changeScatterTextOnCut() {
    // 还有没发现的词就优先出那个（切一次出一个新词，10 次集齐）；集齐了再按原来顺序轮
    const undiscovered = getNextUndiscoveredWord();
    const text = undiscovered || nextCutText();
    const input = document.getElementById('caption-input');
    if (input) input.value = text;
    try { setScatterText(text); } catch (e) { /* 散开字未初始化时跳过 */ }
    discoverWord(text); // 切出来的字是 10 个发现词里的，就记一个，右边显示 1/10
}
function randomCutWord() {
    return CUT_WORDS[Math.floor(Math.random() * CUT_WORDS.length)];
}

/** 刀口处浮起一个词，飘上去淡出。 */
function showCutWord(clientX, clientY, word) {
    const el = document.createElement('div');
    el.className = 'cut-word';
    el.textContent = word;
    el.style.left = clientX + 'px';
    el.style.top = clientY + 'px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2200);
}

/** 飞开的两半：重力下落 + 绕刀口轴翻滚 + 淡出；到点长回被切的照片。 */
function updateHalves(dt) {
    for (let i = halves.length - 1; i >= 0; i--) {
        const h = halves[i];
        h.life -= dt;
        if (h.life <= 0) {
            scene.remove(h.group);
            h.mats.forEach((m) => m.dispose());
            halves.splice(i, 1);
            continue;
        }
        h.vel.y -= 7.0 * dt;
        h.group.position.addScaledVector(h.vel, dt);
        h.group.rotateOnWorldAxis(h.axis, h.spin * dt);
        const k = Math.max(0, h.life / h.maxLife);
        const opacity = k < 0.35 ? k / 0.35 : 1;
        h.mats.forEach((m) => { m.opacity = opacity; });
        h.group.updateMatrixWorld(true);
        h.clipPlane.copy(h.planeLocal).applyMatrix4(h.group.matrixWorld);
    }
    // 切掉的照片不再自动长回来（等「再玩一次」统一恢复），这里不用再轮询 respawn
}

/** 挥刀的「嗖」声：WebAudio 合成滤波噪声，不用音频文件。音效关了（含一键静音）就不响。 */
function playWhoosh() {
    if (!isSfxOn()) return;
    try {
        // 录像要录到划一下的「嗖」声：录制时用录制那个 AudioContext 来合成，
        // 一路进录制目标（录得上），一路进扬声器（照样听得到）。
        // 没在录制就用原来自己的 AudioContext，只进扬声器。
        const rec = getRecordingAudioNodes();
        let ctx = null;
        let recDest = null;
        if (rec && rec.ctx) {
            ctx = rec.ctx;
            recDest = rec.dest;
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        } else {
            if (!audioCtx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (!AC) return;
                audioCtx = new AC();
            }
            if (audioCtx.state === 'suspended') audioCtx.resume();
            ctx = audioCtx;
        }
        const dur = 0.25;
        const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 1.2;
        bp.frequency.setValueAtTime(3200, ctx.currentTime);
        bp.frequency.exponentialRampToValueAtTime(300, ctx.currentTime + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.4, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
        src.connect(bp);
        bp.connect(g);
        g.connect(ctx.destination);
        if (recDest) g.connect(recDest); // 录制目标也接一份，录像里才有「嗖」声
        src.start();
    } catch (e) { /* 没声音也不影响切 */ }
}

/** 流星雨：切到「划过我幸福的过往」时，流星从右上划过屏幕（约 4 秒）。 */
function spawnMeteorShower() {
    let layer = document.getElementById('meteor-shower');
    if (!layer) {
        layer = document.createElement('div');
        layer.id = 'meteor-shower';
        document.body.appendChild(layer);
    }
    for (let i = 0; i < 14; i++) {
        const m = document.createElement('div');
        m.className = 'meteor';
        m.style.left = (55 + Math.random() * 45) + 'vw';
        m.style.top = (Math.random() * 45) + 'vh';
        m.style.animationDelay = (Math.random() * 2.2) + 's';
        m.style.animationDuration = (0.9 + Math.random() * 0.7) + 's';
        layer.appendChild(m);
        setTimeout(() => m.remove(), 3800);
    }
    setTimeout(() => { if (layer) layer.innerHTML = ''; }, 4000);
}

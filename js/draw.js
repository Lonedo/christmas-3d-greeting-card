/**
 * 画形状：客户在屏幕上画（拖）出任意形状，粒子就慢慢聚成他画的样子。
 * 画个 S，粒子就聚成 S；画个心，粒子就聚成心。
 * 点面板里的「✏️ 画形状」进画画模式，画完抬手就开始聚；再点一次退出。
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { camera, controls } from './scene.js';
import { particleSystem, beginGather } from './particle.js';
import { updateTopper, setTangyuanVisible, refreshSpiral } from './shapes.js';

let drawCanvas = null;
let drawCtx = null;
let drawing = false; // 手指/鼠标正按着在画
let path = []; // [{x, y}] 屏幕坐标

const _ray = new THREE.Raycaster();
const _planeZ0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

function ensureDrawCanvas() {
    if (drawCanvas) return;
    drawCanvas = document.createElement('canvas');
    drawCanvas.id = 'draw-canvas';
    drawCanvas.style.cssText = 'position:fixed;inset:0;z-index:7;pointer-events:none;';
    document.body.appendChild(drawCanvas);
    drawCtx = drawCanvas.getContext('2d');
    const resize = () => {
        const dpr = Math.min(window.devicePixelRatio, 2);
        drawCanvas.width = Math.round(window.innerWidth * dpr);
        drawCanvas.height = Math.round(window.innerHeight * dpr);
    };
    resize();
    window.addEventListener('resize', resize);
}

/** 进 / 出画画模式。 */
export function setDrawMode(on) {
    STATE.isDrawing = !!on;
    if (controls) controls.enabled = !on; // 画画时不转镜头
    ensureDrawCanvas();
    const btn = document.getElementById('draw-btn');
    if (btn) btn.classList.toggle('active', !!on);
    if (!on) clearDrawTrail();
    const statusEl = document.getElementById('status-info');
    if (statusEl) statusEl.textContent = on ? '画形状 · 在屏幕上画，抬手粒子就聚成你画的样子' : '已退出画形状';
}

export function isDrawMode() {
    return !!STATE.isDrawing;
}

function clearDrawTrail() {
    if (!drawCtx) return;
    drawCtx.setTransform(1, 0, 0, 1, 0, 0);
    drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
    path = [];
}

/** 把正在画的轨迹画在 draw-canvas 上（粉色发光线）。 */
function paintTrail() {
    if (!drawCtx || path.length < 2) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    drawCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    drawCtx.lineCap = 'round';
    drawCtx.lineJoin = 'round';
    drawCtx.strokeStyle = 'rgba(255,126,182,0.95)';
    drawCtx.shadowColor = 'rgba(255,46,109,0.9)';
    drawCtx.shadowBlur = 12;
    drawCtx.lineWidth = 4;
    drawCtx.beginPath();
    drawCtx.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) drawCtx.lineTo(path[i].x, path[i].y);
    drawCtx.stroke();
}

function isUIControlTarget(e) {
    const t = e.target;
    if (!t || !t.closest) return false;
    return !!t.closest('input, textarea, select, button, a');
}

function onPointerDown(e) {
    if (!STATE.isDrawing) return;
    if (isUIControlTarget(e)) return;
    // 捕获阶段就拦住：OrbitControls 在画布上监听 pointerdown，
    // 只靠 controls.enabled 有时会拦不住，stopPropagation 才能保证拖动不转镜头。
    e.stopPropagation();
    e.preventDefault();
    drawing = true;
    path = [{ x: e.clientX, y: e.clientY }];
    paintTrail();
}

function onPointerMove(e) {
    if (!STATE.isDrawing || !drawing) return;
    const last = path[path.length - 1];
    if (last && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 4) return;
    path.push({ x: e.clientX, y: e.clientY });
    paintTrail();
}

function onPointerUp() {
    if (!STATE.isDrawing || !drawing) return;
    drawing = false;
    finalizeDraw();
}

export function initDraw() {
    ensureDrawCanvas();
    // pointerdown 用捕获阶段：先于画布上的 OrbitControls 拿到事件，才能拦住旋转。
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
}

function pathLength(pts) {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return L;
}

function screenToWorld(x, y) {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    _ray.setFromCamera(ndc, camera);
    const pt = new THREE.Vector3();
    if (!_ray.ray.intersectPlane(_planeZ0, pt)) return null;
    return pt;
}

/** 按弧长重采样：轨迹上均匀取 count 个点，粒子一人一个，沿轨迹排好。 */
function resamplePath(worldPts, count) {
    const cum = [0];
    for (let i = 1; i < worldPts.length; i++) cum.push(cum[i - 1] + worldPts[i].distanceTo(worldPts[i - 1]));
    const total = cum[cum.length - 1];
    if (!total || total <= 0) return worldPts.slice(0, 1).concat(Array(Math.max(0, count - 1)).fill(worldPts[0].clone()));
    const out = [];
    let seg = 0;
    for (let i = 0; i < count; i++) {
        const d = (i / Math.max(1, count - 1)) * total;
        while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
        const segLen = Math.max(1e-6, cum[seg + 1] - cum[seg]);
        const k = Math.min(1, Math.max(0, (d - cum[seg]) / segLen));
        out.push(new THREE.Vector3().lerpVectors(worldPts[seg], worldPts[seg + 1], k));
    }
    return out;
}

/** 抬手：把画的轨迹变成粒子的目标点，粒子沿着轨迹慢慢聚过去。 */
function finalizeDraw() {
    // 太短的当误触，不画，但留在画画模式里，让客户再画一笔（别因为一笔没画好就踢出去）
    if (path.length < 3 || pathLength(path) < 60) {
        clearDrawTrail();
        return;
    }
    // 屏幕点 -> 世界点（z=0 平面，树所在的平面）
    const world = path.map(p => screenToWorld(p.x, p.y)).filter(v => v);
    if (world.length < 3) {
        clearDrawTrail();
        return;
    }
    // 形状粒子一人一个点，沿轨迹排好
    const shapeParticles = particleSystem.filter(p => p.type !== 'PHOTO' && p.type !== 'TANGYUAN' && !p.isDust);
    const pts = resamplePath(world, shapeParticles.length);
    const col = new THREE.Color();
    const palette = STATE.theme === 'pink'
        ? [0xff8fb3, 0xffd6e8, 0xff5e8a, 0xffffff]
        : [0xffd76a, 0xffe9a8, 0xffb300, 0xfff6e8];
    shapeParticles.forEach((p, i) => {
        p.posShape.copy(pts[i]);
        if (p.instanced) {
            col.setHex(palette[i % palette.length]);
            p.savedColor = col.getHex();
            if (STATE.mode !== 'SCATTER') p.instanced.mesh.setColorAt(p.instanced.index, col);
        }
    });
    // 顶饰、汤圆都收掉：画的是客户自己的形状，不是树/月亮
    STATE.shape = 'custom';
    updateTopper();
    setTangyuanVisible(false);
    document.querySelectorAll('.shape-btn').forEach(b => b.classList.remove('active'));
    // 聚成形 + 慢聚合：沿轨迹从头到尾慢慢聚，画出来的形状自己长出来
    STATE.mode = 'SHAPE';
    STATE.focusTarget = null;
    refreshSpiral();
    const delayByIndex = new Map();
    shapeParticles.forEach((p, i) => delayByIndex.set(p, (i / Math.max(1, shapeParticles.length - 1)) * 2.5));
    beginGather(p => delayByIndex.get(p) ?? 0);
    // 轨迹线留一会再消失，让客户看清自己画的和粒子聚成的对照
    setTimeout(clearDrawTrail, 1200);
    setDrawMode(false);
    const statusEl = document.getElementById('status-info');
    if (statusEl) statusEl.textContent = '已画成你的形状 · 点 聚成形 回到圣诞树';
}

/**
 * 点一下画面，放一朵金色烟花 —— 提高可玩性。
 * 只在轻点（按下抬起移动 < 6px）时触发，拖拽旋转不会误触。
 */
import * as THREE from 'three';
import { scene, camera } from './scene.js';
import { STATE } from './config.js';

const MAX = 600;
let points = null;
let geom = null;
const velocities = new Float32Array(MAX * 3);
const life = new Float32Array(MAX);
/** 烟花要炫酷：单色金太素，每朵换一个鲜艳色（红/粉/金/橙/蓝/紫/绿/青）。 */
const FIREWORK_COLORS = [0xff4d6d, 0xff8fb3, 0xffd76a, 0xff9f1c, 0x4dc3ff, 0x9fc5e8, 0xc77dff, 0x7bf1a8, 0xff6b9d, 0x00e5ff];
/** 忧郁蓝限定：逆流成河主题只有蓝/灰/白，烟花也不许有别的颜色。 */
const DESPAIR_FIREWORK_COLORS = [0xd6e8ff, 0x9fc5e8, 0x7aa5d2, 0x4a90d9, 0x8a9bb0, 0xffffff, 0x2e5f8a];
const _tmpColor = new THREE.Color();

export function initBursts() {
    geom = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX * 3);
    for (let i = 0; i < MAX; i++) pos[i * 3 + 1] = -9999;
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
    const mat = new THREE.PointsMaterial({
        size: 0.65, map: makeCircleTexture(), transparent: true, opacity: 0.95,
        vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, alphaTest: 0.01,
    });
    points = new THREE.Points(geom, mat);
    points.frustumCulled = false;
    scene.add(points);
}

/** 圆形柔光贴图：粒子画出来是圆点不是方块，不然切一切满屏黄方块。 */
function makeCircleTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

export function spawnBurst(clientX, clientY, colorHex) {
    if (!points) return;
    const ndc = new THREE.Vector2(
        (clientX / window.innerWidth) * 2 - 1,
        -(clientY / window.innerHeight) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const origin = ray.ray.at(12, new THREE.Vector3());
    // 每朵一个鲜艳色（不传就随机），整朵同色才像真烟花
    // 忧郁蓝主题：烟花只用蓝/灰/白
    const palette = STATE.theme === 'despair' ? DESPAIR_FIREWORK_COLORS : FIREWORK_COLORS;
    _tmpColor.setHex(colorHex !== undefined ? colorHex : palette[Math.floor(Math.random() * palette.length)]);
    const pos = geom.attributes.position.array;
    const col = geom.attributes.color.array;
    let spawned = 0;
    for (let i = 0; i < MAX && spawned < 140; i++) {
        if (life[i] > 0) continue;
        life[i] = 2.2 + Math.random() * 1.0;
        pos[i * 3] = origin.x;
        pos[i * 3 + 1] = origin.y;
        pos[i * 3 + 2] = origin.z;
        col[i * 3] = _tmpColor.r;
        col[i * 3 + 1] = _tmpColor.g;
        col[i * 3 + 2] = _tmpColor.b;
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);
        const sp = 4 + Math.random() * 5;
        velocities[i * 3] = Math.sin(ph) * Math.cos(th) * sp;
        velocities[i * 3 + 1] = Math.cos(ph) * sp;
        velocities[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
        spawned++;
    }
    geom.attributes.position.needsUpdate = true;
    geom.attributes.color.needsUpdate = true;
}

/** 一处连放几朵不同色的烟花（双击/切照片/摇一摇用），比单朵炸得过瘾。 */
export function spawnBurstCluster(clientX, clientY, count = 3) {
    for (let i = 0; i < count; i++) {
        const ox = clientX + (Math.random() - 0.5) * 260;
        const oy = clientY + (Math.random() - 0.5) * 160;
        spawnBurst(ox, oy);
    }
}

export function updateBursts(dt) {
    if (!points) return;
    const pos = geom.attributes.position.array;
    let any = false;
    for (let i = 0; i < MAX; i++) {
        if (life[i] <= 0) continue;
        any = true;
        life[i] -= dt;
        if (life[i] <= 0) { pos[i * 3 + 1] = -9999; continue; }
        velocities[i * 3 + 1] -= 1.2 * dt;
        pos[i * 3] += velocities[i * 3] * dt;
        pos[i * 3 + 1] += velocities[i * 3 + 1] * dt;
        pos[i * 3 + 2] += velocities[i * 3 + 2] * dt;
    }
    if (any) geom.attributes.position.needsUpdate = true;
}

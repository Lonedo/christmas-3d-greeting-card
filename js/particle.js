/**
 * 单个粒子的行为：在「聚形」「散开」「聚焦」三种目标位置之间插值。
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { camera, mainGroup, clock } from './scene.js';
import { damp } from './utils.js';
import { sampleTextPoints } from './textPoints.js';
import { sampleShapePoint } from './shapePoints.js';

/**
 * 复用的临时对象。
 * 原来的实现每个粒子每帧都 `new THREE.Vector3(s,s,s)`，FOCUS 模式下还要再
 * `new THREE.Matrix4().invert()` —— 3500 个粒子 × 60fps 就是每秒二十多万个
 * 一次性对象，GC 压力全浪费在这上面了。
 */
const _tmpScale = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _invMatrix = new THREE.Matrix4();

/** FOCUS 模式下被选中照片飞到的位置（世界坐标）。 */
const FOCUS_WORLD_POS = new THREE.Vector3(0, 2, 35);

export const particleSystem = [];

/** 所有 InstancedMesh，每帧统一置一次 needsUpdate。 */
export const instancedMeshes = [];

export function registerInstancedMesh(mesh) {
    instancedMeshes.push(mesh);
    return mesh;
}

/** 把非照片、非汤圆粒子（装饰物 + 金尘）的散开目标改成客户文字的采样点。 */
let currentScatterText = '想你';
/** 金粉字浮层：粒子字认不清，加一层真字在上面（金粉渐变 + 流光），只在散开时显示。 */
function syncGoldTextOverlay() {
    const el = document.getElementById('scatter-gold-text');
    if (!el) return;
    el.textContent = currentScatterText;
    el.hidden = STATE.mode !== 'SCATTER';
}
export function setGoldTextVisible(visible) {
    const el = document.getElementById('scatter-gold-text');
    if (!el) return;
    el.hidden = !visible;
}
export function setScatterText(text) {
    currentScatterText = (text || '').trim() || '想你';
    const cur = document.getElementById('template-current-text');
    if (cur) cur.textContent = currentScatterText;
    const targets = particleSystem.filter((p) => p.type !== 'PHOTO' && p.type !== 'TANGYUAN' && p.type !== 'STOCKING' && p.type !== 'SANTA' && p.type !== 'DECOR');
    if (!targets.length) return;
    // 散开两种：散成字=粒子拼成字（一粒粒=随机位置，原版）；字都由金粉浮层显示
    if (STATE.scatterAsText) {
        const pts = sampleTextPoints(text, targets.length);
        targets.forEach((p, i) => p.posScatter.copy(pts[i]));
    } else {
        targets.forEach((p) => p.randomizeScatterPosition(8, 12));
    }
    clearTimeout(wordRefreshTimer);
    wordRefreshTimer = setTimeout(refreshWordSprites, 400);
    syncGoldTextOverlay();
}
/* ---------- 放大粒子文字时能看到的小字 / 表情（只在散开模式显示） ---------- */
let wordGroup = null;
let wordTextures = [];
let wordRefreshTimer = null;

function makeWordTexture(str, color = '#fff') {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 128);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(str)) {
        ctx.font = '96px sans-serif';
        ctx.fillText(str, 128, 64);
    } else {
        ctx.font = 'bold 56px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.strokeText(str, 128, 64);
        ctx.fillStyle = color;
        ctx.fillText(str, 128, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

export function initWordSprites() {
    const list = CONFIG.wordSprites || [];
    if (!list.length) return;
    wordTextures = list.map(makeWordTexture);
    wordGroup = new THREE.Group();
    wordGroup.visible = false;
    mainGroup.add(wordGroup);
}

let scatterCharTextures = []; // 散开文字逐字的金色贴图（和白色词条只用颜色区分）
let scatterCharText = '';
/** 关联词组：散开文字里出现触发词，周边就飘它那一家的梗。 */
const RELATED_WORDS = [
    { keys: ['念念不忘'], phrases: ['念念不忘必有回响', '念念不忘必无回应', '念念不忘', '此情可待', '一眼万年', '来日方长'] },
    { keys: ['想你', '想念', '思念'], phrases: ['想你的时候，星星都亮了', '想念', '思念', '牵挂', '惦记', '心动'] },
    { keys: ['不开心', '难过'], phrases: ['不开心就出图啊', '不开心就去看海', '想你的时候，星星都亮了', '开心就好'] },
    { keys: ['圣诞'], phrases: ['圣诞快乐', '平安喜乐', '雪花飞舞', '星光点点', '圣诞结'] },
    { keys: ['冬至'], phrases: ['冬至快乐', '冬至大如年', '这个冬天，温暖常伴', '差不多冬至'] },
    { keys: ['爱'], phrases: ['我爱你', '遇见你，是最美的意外', '心有灵犀', '一眼万年', '温柔以待'] },
    { keys: ['友情', '朋友', '老朋友'], phrases: ['某种老朋友', '山水有相逢', '久别重逢', '灯火可亲', '人间值得'] },
];
let relatedTextures = [];
let relatedText = '';
function relatedPhrasesFor(text) {
    const out = [];
    RELATED_WORDS.forEach((g) => {
        if (g.keys.some((k) => text.includes(k))) out.push(...g.phrases);
    });
    return [...new Set(out)];
}
function refreshWordSprites() {
    if (!wordGroup) return;
    while (wordGroup.children.length) {
        const s = wordGroup.children.pop();
        wordGroup.remove(s);
        s.material.dispose();
    }
    // 散开文字改成漂浮小字：逐字做金色贴图，和白色词条混在一起漂（多几个）
    if (currentScatterText !== scatterCharText) {
        scatterCharText = currentScatterText;
        scatterCharTextures.forEach((t) => t.dispose());
        // 忧郁蓝主题：散开的字是冰蓝，不是金
        scatterCharTextures = [...currentScatterText].filter((c) => c.trim()).map((c) => makeWordTexture(c, STATE.theme === 'despair' ? '#d6e8ff' : '#ffd76a'));
    }
    // 外面飘的字和中间拼的字是同一句：散开文字的金字占多数（每个字重复出现），
    // 白字优先用它那一家的关联梗（比如念念不忘 → 必有回响 / 必无回应 / 不开心就出图啊），没命中才用通用白词条
    if (currentScatterText !== relatedText) {
        relatedText = currentScatterText;
        relatedTextures.forEach((t) => t.dispose());
        relatedTextures = relatedPhrasesFor(currentScatterText).map((w) => makeWordTexture(w, '#fff'));
    }
    const scatterPool = scatterCharTextures.length ? [...scatterCharTextures, ...scatterCharTextures, ...scatterCharTextures] : [];
    const whitePool = relatedTextures.length ? relatedTextures : wordTextures;
    const pool = [...scatterPool, ...whitePool];
    const targets = particleSystem.filter((p) => p.type !== 'PHOTO' && p.type !== 'TANGYUAN' && p.type !== 'STOCKING' && p.type !== 'SANTA' && p.type !== 'DECOR');
    if (!targets.length || !pool.length) return;
    const N = Math.min(28, targets.length);
    const used = new Set();
    for (let i = 0; i < N; i++) {
        let idx = Math.floor(Math.random() * targets.length);
        let guard = 0;
        while (used.has(idx) && guard++ < 50) idx = Math.floor(Math.random() * targets.length);
        used.add(idx);
        const tex = pool[Math.floor(Math.random() * pool.length)];
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
        const sp = new THREE.Sprite(mat);
        sp.position.copy(targets[idx].posScatter);
        sp.scale.set(1.6, 0.8, 1);
        wordGroup.add(sp);
    }
}


/** 开始一次慢聚合：所有形状粒子按 delayFn(p) 给的秒数 staggered 到位（如下往上长）。 */
export function beginGather(delayFn) {
    STATE.gatherStartAt = clock.elapsedTime;
    for (const p of particleSystem) {
        if (p.type === 'PHOTO' || p.type === 'TANGYUAN' || p.isDust) continue;
        p.gatherDelay = delayFn ? delayFn(p) : 0;
    }
}

/** 默认的慢聚合：目标点越低越先到，整棵树约 2.5 秒从下往上长满。 */
export function delayByHeight(p) {
    const y = p.posShape.y; // 树高 -12 ~ +12
    const t = Math.min(1, Math.max(0, (y + 12) / 24));
    return t * 2.5;
}

export class Particle {
    /**
     * @param {THREE.Object3D} mesh
     *   照片是真正在场景图里的 Group；装饰物和金尘则是**游离的 Object3D**
     *   —— 它不进场景图，只当一个持久的变换容器（位置 / 旋转 / 缩放），
     *   每帧把合成好的矩阵写进对应 InstancedMesh 的第 index 个实例。
     *   这样 3500 个粒子从 3500 次 draw call 压缩到 6 次。
     * @param {{mesh: THREE.InstancedMesh, index: number} | null} instanced
     */
    constructor(mesh, type, isDust = false, instanced = null, isBox = false) {
        this.mesh = mesh;
        this.type = type;
        this.isDust = isDust;
        this.instanced = instanced;
        this.isBox = isBox; // 方块装饰物：散开成字时藏起来，只留圆球拼字，不然满屏黄方块太闪

        this.posShape = new THREE.Vector3();
        this.posScatter = new THREE.Vector3();
        this.gatherDelay = 0; // 慢聚合：这颗粒子要等几秒才开始往目标飞
        this.baseScale = mesh.scale.x;
        // 流沙寿命：每颗金尘活 5~9 秒，慢慢缩小消失，然后换个位置重生
        this.dustLife = Math.random();
        this.dustMaxLife = 5 + Math.random() * 4;
        /** 切开的位移：单独存、慢慢衰减，不然每帧 lerp 回目标点会把切开的效果瞬间抹掉。 */
        this.sliceOffset = new THREE.Vector3();
        this.appliedSliceOffset = new THREE.Vector3(); // 非 instanced 大球已加到位置上的位移，下一帧先减回来
        this.lastSlicedAt = 0;

        const speedMult = type === 'PHOTO' ? 0.3 : 2.0;
        this.spinSpeed = new THREE.Vector3(
            (Math.random() - 0.5) * speedMult,
            (Math.random() - 0.5) * speedMult,
            (Math.random() - 0.5) * speedMult
        );

        this.calculatePositions();
    }

    calculatePositions() {
        this.randomizeScatterPosition(this.isDust ? 12 : 8, this.isDust ? 20 : 12);

        if (this.type === 'PHOTO') {
            // 照片的环绕位置由 photos.js 的 updatePhotoLayout() 统一排布
            this.posShape.set(0, 0, 0);
            return;
        }

        // 装饰物 / 汤圆：按当前形状采样聚形目标点（换形时由 setShape() 重算）
        sampleShapePoint(STATE.shape, this.posShape);
    }

    /** 在一个球壳里均匀取点，作为散开时的位置。 */
    randomizeScatterPosition(minR, spread) {
        const r = minR + Math.random() * spread;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        this.posScatter.set(
            r * Math.sin(phi) * Math.cos(theta),
            r * Math.sin(phi) * Math.sin(theta),
            r * Math.cos(phi)
        );
    }

    update(dt, mode, focusTargetMesh) {
        const isFocused = mode === 'FOCUS' && this.mesh === focusTargetMesh;

        // 非 instanced 大球（汤圆）：先把上一帧加的切开位移减回来，恢复基准位置再 lerp
        if (this.appliedSliceOffset.lengthSq() > 0.0001) {
            this.mesh.position.sub(this.appliedSliceOffset);
            this.appliedSliceOffset.set(0, 0, 0);
        }

        let target;
        if (isFocused) {
            // 把世界坐标换算回 mainGroup 的局部坐标，这样树怎么转照片都停在镜头前
            _invMatrix.copy(mainGroup.matrixWorld).invert();
            target = _tmpTarget.copy(FOCUS_WORLD_POS).applyMatrix4(_invMatrix);
        } else if (mode === 'SCATTER' || mode === 'FOCUS') {
            // 袜子/圣诞老人是挂饰：散开时原地不动，不飞进文字里
            target = (this.type === 'STOCKING' || this.type === 'SANTA' || this.type === 'DECOR') ? this.posShape : this.posScatter;
        } else {
            target = this.posShape;
        }

        // 慢聚合：聚形时粒子按各自的 delay staggered 到位，而不是一下子全到。
        // 没轮到的粒子先停在原地，等轮到它再飞过去，整棵树就慢慢长出来。
        // 聚字时前 1 秒加速：粒子快速飞回字形，贴在字上（附庸在文字上）
        let dampK = isFocused ? 5.0 : 2.0;
        if (mode === 'SCATTER' && STATE.scatterAsText && STATE.textGatherAt && (performance.now() - STATE.textGatherAt < 1000)) dampK = 4.5;
        let lerpK = damp(dampK, dt);
        if (target === this.posShape && !isFocused) {
            const waited = clock.elapsedTime - (STATE.gatherStartAt || 0);
            if (waited < (this.gatherDelay || 0)) lerpK = 0;
        }
        this.mesh.position.lerp(target, lerpK);

        if (this.isDust) {
            // 流沙慢慢消失：寿命走完就缩小到看不见，换个位置重生
            this.dustLife += dt / this.dustMaxLife;
            if (this.dustLife >= 1) {
                this.dustLife = 0;
                this.dustMaxLife = 5 + Math.random() * 4;
                this.randomizeScatterPosition(12, 20);
            }
        }

        if (mode === 'SCATTER') {
            if (this.type === 'PHOTO') {
                // 照片散开时正对镜头、不翻滚，字才能看清
                this.mesh.lookAt(camera.position);
            } else {
                // 散开成字时粒子停转（之前一直翻滚，字糊成一团看不清）
            }
        } else if (mode === 'SHAPE') {
            if (this.type === 'PHOTO') {
                this.mesh.lookAt(0, this.mesh.position.y, 0);
                this.mesh.rotateY(Math.PI);
            } else {
                const k = damp(1.0, dt);
                this.mesh.rotation.x = THREE.MathUtils.lerp(this.mesh.rotation.x, 0, k);
                this.mesh.rotation.z = THREE.MathUtils.lerp(this.mesh.rotation.z, 0, k);
                this.mesh.rotation.y += 0.5 * dt;
            }
        }

        if (isFocused) this.mesh.lookAt(camera.position);

        this.mesh.scale.lerp(_tmpScale.setScalar(this.targetScale(mode, isFocused)), damp(4, dt));

        if (this.instanced) {
            // 切开的位移：加到渲染位置上，慢慢衰减回 0（约 2 秒聚回），切开才看得见、才留得住
            const hasSlice = this.sliceOffset.lengthSq() > 0.0001;
            if (hasSlice) {
                this.sliceOffset.multiplyScalar(Math.exp(-0.15 * dt));
                this.mesh.position.add(this.sliceOffset);
            }
            this.mesh.updateMatrix();
            this.instanced.mesh.setMatrixAt(this.instanced.index, this.mesh.matrix);
            if (hasSlice) {
                // 把位移减回来：下帧 lerp 从基准位置出发，不把偏移算进目标插值里
                this.mesh.position.sub(this.sliceOffset);
            }
        } else {
            // 非 instanced 大球（汤圆）：位移直接加到位置上渲染，下一帧开头再减回来
            if (this.sliceOffset.lengthSq() > 0.0001) {
                this.sliceOffset.multiplyScalar(Math.exp(-0.15 * dt));
                this.mesh.position.add(this.sliceOffset);
                this.appliedSliceOffset.copy(this.sliceOffset);
            }
        }
    }

    targetScale(mode, isFocused) {
        // 忧郁蓝状态：留 3 颗客户的球在场上（切了能聚回来），其余球藏起来
        if (mode === 'SCATTER' && this.type === 'TANGYUAN') {
            if (STATE.isMelancholy && this.mesh.userData.ballText === 'custom') return this.baseScale;
            return 0;
        }
        // 袜子/圣诞老人：散开成字时也亮着（原地不动，不溶解进文字）
        if (this.isDust) {
            // 流金散开成字时：金尘不消失（和装饰粒子一起拼字），但不放大——3 倍太亮会糊成一团黄光
            if (STATE.theme === 'flowgold' && mode === 'SCATTER') {
                return this.baseScale * (0.8 + 0.4 * Math.sin(clock.elapsedTime * 4 + this.mesh.id));
            }
            // 金尘一直闪烁（数量由「闪光」滑杆控制），寿命越长越小、慢慢消失
            const fade = Math.max(0, 1 - this.dustLife);
            return this.baseScale * (0.8 + 0.4 * Math.sin(clock.elapsedTime * 4 + this.mesh.id)) * fade;
        }
        if (mode === 'SCATTER' && this.type === 'PHOTO') return this.baseScale * 3.5;
        if (mode === 'FOCUS') return isFocused ? 4.5 : this.baseScale * 0.8;
        // 散开成字：全部装饰粒子都变成发光小圆点拼字（材质由 setTextDotMode 换）；
        // 方块也不藏了（扁平发光材质下就是小方点，不闪），字更密更实。
        // 点改小到 0.2~0.35：之前 0.35~0.7 太大，点和点糊在一起，字认不出来；
        // 点小笔画才分得开，字才读得清。
        if (mode === 'SCATTER' && this.type !== 'PHOTO' && this.type !== 'TANGYUAN' && !this.isDust) {
            const idx = this.instanced ? this.instanced.index : this.mesh.id;
            const h = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
            return this.baseScale * (0.2 + 0.15 * h);
        }
        // 人像：金粉点，直径 0.25-0.35（球半径 0.5，scale 就是直径）——之前 0.1-0.2 太小太稀，友情看着太空
        if (mode === 'SHAPE' && STATE.shape === 'person' && !this.isDust && this.type !== 'PHOTO' && this.type !== 'TANGYUAN') {
            const idx = this.instanced ? this.instanced.index : this.mesh.id;
            const h = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
            return 0.25 + 0.1 * h;
        }
        return this.baseScale;
    }
}

/** 每帧更新全部粒子，最后统一提交实例矩阵。 */
/** 摇一摇：全场粒子随机抖一下（借 sliceOffset，慢慢聚回去），树像被摇晃一样。 */
export function shakeAll(strength = 4) {
    const now = performance.now();
    for (const p of particleSystem) {
        if (p.type === 'PHOTO' || p.isDust) continue;
        p.sliceOffset.set(
            (Math.random() - 0.5) * strength,
            (Math.random() - 0.5) * strength * 0.7,
            (Math.random() - 0.5) * strength * 0.5
        );
        p.lastSlicedAt = now;
    }
}

const _flowCol = new THREE.Color();
/** 流金主题：亮的金带沿 x 方向缓慢横向流动（按粒子 x 坐标 + 时间的正弦亮度波）。
 * 散开成字时波扫过文字（底色是 setOrnamentTextMode 存的金色 flowBase），聚形时波扫过形状（底色是 savedColor）。
 * 波幅拉大：亮带很亮（1.7x）、暗处很暗（0.35x），金河才流动得明显，像参考图那样密而亮。 */
let flowActive = false;
function applyFlowGold(mode) {
    const t = clock.elapsedTime;
    for (const p of particleSystem) {
        if (!p.instanced || p.isDust || p.savedColor === undefined) continue;
        if (p.type === 'PHOTO' || p.type === 'TANGYUAN' || p.type === 'STOCKING' || p.type === 'SANTA' || p.type === 'DECOR') continue;
        const base = (mode === 'SCATTER' && p.flowBase !== undefined) ? p.flowBase : p.savedColor;
        const w = 0.5 + 0.5 * Math.sin(p.mesh.position.x * 0.35 - t * 1.5);
        const f = 0.35 + 1.35 * w; // 0.35~1.7：亮带很亮、暗处很暗，金河流动明显
        _flowCol.setHex(base).multiplyScalar(f);
        p.instanced.mesh.setColorAt(p.instanced.index, _flowCol);
    }
    for (const m of instancedMeshes) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
}
/** 切出流金主题时把粒子颜色一次性恢复成 savedColor（不然上次波的暗色会残留）。 */
function restoreFlowGoldColors() {
    for (const p of particleSystem) {
        if (!p.instanced || p.savedColor === undefined) continue;
        _flowCol.setHex(p.savedColor);
        p.instanced.mesh.setColorAt(p.instanced.index, _flowCol);
    }
    for (const m of instancedMeshes) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
}

export function updateParticles(dt, mode, focusTarget) {
    for (const p of particleSystem) p.update(dt, mode, focusTarget);
    for (const m of instancedMeshes) m.instanceMatrix.needsUpdate = true;
    if (wordGroup) wordGroup.visible = (mode === 'SCATTER');
    // 流金主题 / 金粉形状（星星）：聚形和散开成字都跑亮度波（文字才是金河）；切走时恢复一次颜色
    // （散开时 setTheme 已重染文字，不用恢复，否则会把彩虹字冲回形状色）
    if (STATE.theme === 'flowgold' || STATE.shape === 'person') {
        applyFlowGold(mode);
        flowActive = true;
    } else if (flowActive) {
        if (mode !== 'SCATTER') restoreFlowGoldColors();
        flowActive = false;
    }
}

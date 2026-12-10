/**
 * 形状系统：装饰粒子、树顶星星、环绕汤圆、悬浮金尘，以及换形。
 *
 * 换形 = 每个装饰物重新采样聚形目标点 + 按新形状的配色重上色
 * （InstancedMesh 的 instanceColor），粒子系统再平滑插值过去。
 * 几何体和材质是中性的白色，颜色全部由 instanceColor 决定，
 * 所以同一个粒子可以在圣诞树里是绿盒子，在爱心里是粉盒子。
 */
import * as THREE from 'three';
import { CONFIG, STATE } from './config.js';
import { mainGroup, camera, clock, scene , setBloomStrength} from './scene.js';
import { beginGather, delayByHeight } from './particle.js';
import { Particle, particleSystem, registerInstancedMesh, instancedMeshes } from './particle.js';
import { SHAPES, getShape, pickPaletteColor, sampleStocking, sampleSanta } from './shapePoints.js';
import { setMusicGroup } from './music.js';
import { createStarTexture, createSnowflakeTexture, createSnowflakeShapeTexture } from './utils.js';

export { SHAPES };

let star = null;

/** 汤圆轨道参数：{ particle, angle, radius, y, speed, bobPhase } */
const tangyuan = [];

export function currentShapeId() {
    return STATE.shape;
}

/** 换形：重算目标点 + 重上色 + 切换顶饰/音乐/按钮高亮。 */
export function setShape(id) {
    const shape = getShape(id);
    STATE.shape = shape.id;

    // 自定义色优先（客户在面板选的粒子颜色）；金粉形状（星星）永远纯金，不跟主题走；
    // 没有就按主题：粉色用 pinkPalette，绝望用 despairPalette，流金用纯金 FLOW_PALETTE，金色用 palette
    const pal = customParticleColor ? [[customParticleColor, 1]]
        : shape.glitter ? FLOW_PALETTE
        : (STATE.theme === 'pink' && shape.pinkPalette) ? shape.pinkPalette
        : (STATE.theme === 'despair' && shape.despairPalette) ? shape.despairPalette
        : (STATE.theme === 'flowgold') ? FLOW_PALETTE : shape.palette;
    const col = new THREE.Color();
    for (const p of particleSystem) {
        if (p.type === 'PHOTO' || p.type === 'TANGYUAN' || p.type === 'STOCKING' || p.type === 'SANTA' || p.type === 'DECOR' || p.isDust) continue;
        shape.sample(p.posShape);
        // 月亮的云丝（离圆心 >1.1R）打个标记：盈亏重采时不动它，彩云追月时只转它
        p.isMoonCloud = shape.id === 'goldmoon'
            && (p.posShape.x * p.posShape.x + p.posShape.y * p.posShape.y) > 119;
        if (p.instanced) {
            col.setHex(pickPaletteColor(pal));
            p.savedColor = col.getHex();
            // 散开成字时保持统一金色，字才看得清
            if (STATE.mode !== 'SCATTER') p.instanced.mesh.setColorAt(p.instanced.index, col);
        }
    }
    for (const m of instancedMeshes) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }

    // 月亮：从弯月开始，慢慢长成满月，再彩云追月
    if (shape.id === 'goldmoon') animateMoonPhase();

    // 慢聚合：换形不是一下子全变，而是粒子从下往上慢慢聚成新形状
    beginGather(delayByHeight);

    // 顶饰：星星只在圣诞树，汤圆只在冬至（满月）；粉色主题树顶换成爱心
    updateTopper();
    setTangyuanVisible(shape.id === 'moon');
    // 雪花碗只属于月亮：切到冬至/月亮形状碗就出现，切回树/爱心/星星碗就藏起来
    setBowlVisible(shape.id === 'moon' || shape.id === 'goldmoon');

    // 音乐跟形状走（只在已播放时切歌，未播放只换下次要放的曲子）
    setMusicGroup(shape.song);
    // 形状自带主题就切过去（比如雪人→忧郁蓝）；主题已经是它就不重复切，
    // 否则 setTheme 里又调 setShape，会无限递归栈溢出
    if (shape.theme && STATE.theme !== shape.theme) setTheme(shape.theme);

    // 选形按钮高亮 + 状态提示
    document.querySelectorAll('.shape-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.shape === shape.id);
    });
    const statusEl = document.getElementById('status-info');
    if (statusEl) statusEl.textContent = `已换成${shape.label} · 点一点再换个形状`;
}

let moonPhaseTimer = null;
/** 按当前月相重采所有装饰粒子的月亮目标点（颜色不动），粒子自己飞过去，月牙就慢慢长圆。 */
export function resampleMoon() {
    if (STATE.shape !== 'goldmoon') return;
    const shape = getShape('goldmoon');
    for (const p of particleSystem) {
        if (p.type === 'PHOTO' || p.type === 'TANGYUAN' || p.type === 'STOCKING' || p.type === 'SANTA' || p.type === 'DECOR' || p.isDust || p.isMoonCloud) continue;
        shape.sample(p.posShape);
    }
}
/** 选月亮时从弯月开始，6 秒内慢慢长成满月（每 300ms 月相 +0.05，重采一次目标点）。 */
export function animateMoonPhase() {
    if (moonPhaseTimer) { clearInterval(moonPhaseTimer); moonPhaseTimer = null; }
    STATE.moonPhase = 0;
    resampleMoon();
    moonPhaseTimer = setInterval(() => {
        STATE.moonPhase = Math.min(1, STATE.moonPhase + 0.05);
        resampleMoon();
        if (STATE.moonPhase >= 1) { clearInterval(moonPhaseTimer); moonPhaseTimer = null; }
    }, 300);
}
/** 彩云追月：月亮形状下，绕在月外的云丝（离圆心 >1.1R 的粒子）慢慢绕着月亮转，像云在追月。 */
export function driftMoonClouds(dt) {
    if (STATE.shape !== 'goldmoon' || STATE.mode !== 'SHAPE') return;
    const ang = 0.05 * dt; // 慢速，追忆的节奏
    const cos = Math.cos(ang), sin = Math.sin(ang);
    for (const p of particleSystem) {
        if (!p.isMoonCloud) continue;
        const x = p.posShape.x, y = p.posShape.y;
        p.posShape.x = x * cos - y * sin;
        p.posShape.y = x * sin + y * cos;
    }
}

/** 随机换一个和当前不同的形状。 */
export function randomShape() {
    const others = SHAPES.filter((s) => s.id !== STATE.shape);
    const id = others[Math.floor(Math.random() * others.length)].id;
    setShape(id);
    return id;
}

const ornamentMats = { shiny: null, matte: null };
// 散开成字用的发光小圆点材质（扁平、无立体阴影，字像光点拼的）：
// 散开时把 4 个装饰 InstancedMesh 的材质换成它，聚回形状时再换回原来的 shiny/matte。
// 颜色用白色，让实例颜色（金色 0xffd76a）原样透出来。
let textDotMat = null;
const ornamentMeshes = []; // { mesh: InstancedMesh, originalMat, originalGeo }
let particleSnowflake = false; // 粒子是不是雪花形状（客户要散开的粒子能选雪花）
let snowflakeGeo = null;
let snowflakeMat = null;
let textDotModeOn = false; // 是不是散开成字（圆点材质）状态
let wordTexture = null;

/** 把一个词画成 256x256 白底深字纹理，贴在粒子表面当刻字。 */
function makeWordTexture(word) {
    const w = (word || '').trim() || CONFIG.textDefault;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#2a2a2a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const size = w.length <= 2 ? 110 : w.length <= 4 ? 84 : w.length <= 6 ? 60 : 44;
    ctx.font = `900 ${size}px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
    ctx.fillText(w, 128, 132, 240);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

/** 换刻字：客户改输入框的字，粒子上的刻字跟着换。 */
export function setEngravedWord(word) {
    const tex = makeWordTexture(word);
    if (wordTexture) wordTexture.dispose();
    wordTexture = tex;
    for (const m of [ornamentMats.shiny, ornamentMats.matte]) {
        if (!m) continue;
        m.bumpMap = tex;
        m.needsUpdate = true;
    }
}

/** 创建装饰粒子：中性白材质 + instanceColor 上色，4 种几何/质感组合。 */
export function createShapeParticles() {
    const geo = {
        sphere: new THREE.SphereGeometry(0.5, 32, 32),
        box: new THREE.BoxGeometry(0.55, 0.55, 0.55),
    };

    const shiny = new THREE.MeshStandardMaterial({
        color: 0xffffff, metalness: 1.0, roughness: 0.1,
        envMapIntensity: 1.4, emissive: 0x222222, emissiveIntensity: 0.25,
    });
    const matte = new THREE.MeshStandardMaterial({
        color: 0xffffff, metalness: 0.2, roughness: 0.8,
        emissive: 0x111111, emissiveIntensity: 0.2,
    });

    // 把字刻在粒子表面：只当 bumpMap 压浮雕，不改颜色 ——
    // 白底 map 会让整颗粒子变黄（满屏黄方块），所以颜色纹理不用
    const wordTex = makeWordTexture(CONFIG.textDefault);
    shiny.bumpMap = wordTex; shiny.bumpScale = 0.02;
    matte.bumpMap = wordTex; matte.bumpScale = 0.02;
    ornamentMats.shiny = shiny; ornamentMats.matte = matte;

    const kinds = [
        { geo: geo.sphere, mat: shiny, weight: 0.35 },
        { geo: geo.box, mat: shiny, weight: 0.30 },
        { geo: geo.sphere, mat: matte, weight: 0.15 },
        { geo: geo.box, mat: matte, weight: 0.20 },
    ];

    const assignments = rollKinds(kinds, CONFIG.particles.count);

    kinds.forEach((kind, k) => {
        const total = assignments[k];
        if (!total) return;

        const instanced = makeInstancedMesh(kind.geo, kind.mat, total);
        ornamentMeshes.push({ mesh: instanced, originalMat: kind.mat, originalGeo: kind.geo });

        for (let i = 0; i < total; i++) {
            const holder = new THREE.Object3D();
            holder.scale.setScalar(0.4 + Math.random() * 0.5);
            holder.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
            // 从树底长出来：所有粒子一开始都挤在树根，聚合时再从下往上飞到各自的位置，
            // 像视频里那样从一颗点长成一棵树，而不是一开始就散在半空。
            holder.position.set(0, -CONFIG.particles.treeHeight / 2, 0);
            particleSystem.push(new Particle(holder, 'ORNAMENT', false, { mesh: instanced, index: i }, kind.geo === geo.box));
        }
    });

    star = createStar();
    mainGroup.add(star);
    spiral = createSpiral();
    mainGroup.add(spiral);
    if (!textDotMat) {
        textDotMat = new THREE.MeshBasicMaterial({
            color: 0xffffff, transparent: true,
            blending: THREE.AdditiveBlending, depthWrite: false,
        });
    }
}

/** 散开成字：装饰粒子换成发光小圆点（字干净、像光点）；聚回形状：换回原来的立体材质。 */
export function setTextDotMode(on) {
    textDotModeOn = !!on;
    if (!textDotMat) return;
    if (particleSnowflake) return; // 雪花粒子不换圆点材质，一直是雪花
    for (const o of ornamentMeshes) {
        o.mesh.material = on ? textDotMat : o.originalMat;
    }
}

/** 粒子换雪花：散开的粒子（圆球/方块）换成雪花形状，颜色还是各粒子的主题色；关掉就换回原来的球/方块。 */
export function setParticleSnowflake(on) {
    particleSnowflake = !!on;
    if (!snowflakeGeo) {
        snowflakeGeo = new THREE.PlaneGeometry(1, 1);
        snowflakeMat = new THREE.MeshBasicMaterial({
            map: createSnowflakeShapeTexture(), transparent: true,
            side: THREE.DoubleSide, depthWrite: false,
        });
    }
    for (const o of ornamentMeshes) {
        if (particleSnowflake) {
            o.mesh.geometry = snowflakeGeo;
            o.mesh.material = snowflakeMat;
        } else {
            o.mesh.geometry = o.originalGeo;
            o.mesh.material = textDotModeOn ? textDotMat : o.originalMat;
        }
    }
}
export function isParticleSnowflake() { return particleSnowflake; }

/** 散开成字的颜色：默认金色；输入 miss you 的彩蛋改成忧郁蓝。 */
let textColor = 0xff8fb3; // 默认粉色主题（视频里的粉树），切金色时 setTheme 会改回来

/** 流金主题的粒子配色：纯金色系（亮金/浅金/金黄/深金），不要粉不要蓝。 */
const FLOW_PALETTE = [[0xffd700, 0.35], [0xffc860, 0.30], [0xfff2b0, 0.20], [0xffb52e, 0.15]];

/** 客户自选的粒子主色（localStorage 恢复）：盖过主题配色，null = 跟主题走。 */
let customParticleColor = null;

/** 设粒子主色并立即生效（复用换形同一条路：setShape 按新配色重上色）。 */
export function setParticleColor(hex) {
    customParticleColor = hex;
    setShape(STATE.shape);
}

/** 清除自定义色，回到当前主题色。 */
export function clearParticleColor() {
    customParticleColor = null;
    setShape(STATE.shape);
}

/** 流金文字的金色板：亮金 / 浅金 / 金橙 / 深金，按序号固定取色，字有金色深浅才像流动的金河。 */
const FLOWGOLD_TEXT = [0xffd700, 0xfff2b0, 0xffb52e, 0xffc860, 0xffe27a, 0xffdf80];
/** 散开成字时装饰粒子按位置染成彩虹渐变（左红→右紫），字才炫；流金主题则染成金色，亮度波每帧在 particle.js 里流动；聚回形状时恢复各形状的配色。 */
export function setOrnamentTextMode(on) {
    const col = new THREE.Color();
    for (const p of particleSystem) {
        if (p.type !== 'ORNAMENT' || p.isDust || !p.instanced) continue;
        if (on) {
            if (STATE.theme === 'flowgold') {
                // 流金：文字染成金色（按序号固定取色，不闪），亮度波每帧在 particle.js 里流动
                const idx = p.instanced.index;
                const h = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
                const hex = FLOWGOLD_TEXT[Math.floor(h * FLOWGOLD_TEXT.length) % FLOWGOLD_TEXT.length];
                col.setHex(hex);
                p.flowBase = hex; // 流金波的底色
            } else if (STATE.shape === 'person') {
                // 人像（友情）：散开全是金粉，不掺粉、不掺蓝
                const PERSONGOLD = [0xffd76a, 0xffd76a, 0xffd76a, 0xffe9a8, 0xffc860, 0xfff2b0, 0xffb52e];
                const idx = p.instanced.index;
                const h = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
                const hex = PERSONGOLD[Math.floor(h * PERSONGOLD.length) % PERSONGOLD.length];
                col.setHex(hex);
                p.flowBase = hex;
            } else {
                // 金+蓝为主、粉只一点：客户嫌太粉——粉太艳，在深色底上最抢眼，
                // 哪怕只占 2/7 看着也满屏粉。改成金 4 / 蓝 2 / 粉 1，
                // 金是主色，忧郁蓝（冰蓝 0xd6e8ff / 忧郁蓝 0x9fc5e8）第二，粉只留一点点缀
                const PINKGOLD = [0xffd76a, 0xffd76a, 0xffd76a, 0xffe9a8, 0xff8fb3, 0xd6e8ff, 0x9fc5e8];
                const idx = p.instanced.index;
                const h = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
                const hex = PINKGOLD[Math.floor(h * PINKGOLD.length) % PINKGOLD.length];
                col.setHex(hex);
                p.flowBase = hex;
            }
        } else if (p.savedColor !== undefined) {
            col.setHex(p.savedColor);
            p.flowBase = undefined;
        } else continue;
        p.instanced.mesh.setColorAt(p.instanced.index, col);
    }
    for (const m of instancedMeshes) {
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
}

/** 改散开成字的颜色（miss you 彩蛋用忧郁蓝）；正在散开时立即生效。 */
export function setTextColor(hex) {
    textColor = hex;
    if (STATE.mode === 'SCATTER') setOrnamentTextMode(true);
}

/** 按权重把 total 个名额分配给各种装饰物。 */
function rollKinds(kinds, total) {
    const counts = new Array(kinds.length).fill(0);

    for (let i = 0; i < total; i++) {
        let r = Math.random();
        let k = 0;
        while (k < kinds.length - 1 && (r -= kinds[k].weight) >= 0) k++;
        counts[k]++;
    }

    return counts;
}

function makeInstancedMesh(geometry, material, count) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 粒子散开后会远超初始包围球，交给 GPU 画就好，不值得每帧重算
    mesh.frustumCulled = false;
    mainGroup.add(mesh);
    return registerInstancedMesh(mesh);
}

/**
 * 让星星始终正对镜头。
 *
 * 星星是一个沿 Z 轴挤出的扁平五角星，而整个场景是持续自转的 —— 每转过 90°
 * 就会看到它的侧面，变成一块没有形状的金片。做成 billboard 之后，
 * 无论场景怎么转、用户怎么拖动视角，星星都保持完整的五角形。
 */
export function updateStar() {
    if (!star || !star.visible) return;

    star.lookAt(camera.position);

    // 轻微的明暗呼吸，让树顶不至于死板
    star.material.emissiveIntensity = 0.7 + 0.2 * Math.sin(clock.elapsedTime * 1.6);
}

/** 粉色主题的树顶爱心（视频里树顶是粉色爱心，不是星星），和星星一样 billboard + 呼吸。 */
let heart = null;
export function updateHeart() {
    if (!heart || !heart.visible) return;
    heart.lookAt(camera.position);
    heart.material.emissiveIntensity = 0.8 + 0.3 * Math.sin(clock.elapsedTime * 1.6);
    // 爱心最后才亮：树长到七成，爱心才从小长到大，像视频里树长满爱心才亮起，
    // 不是树还没长好爱心就先飘在顶上。
    const t = Math.min(1, Math.max(0, (clock.elapsedTime - (STATE.gatherStartAt || 0)) / 2.5));
    const s = t < 0.7 ? 0 : (t - 0.7) / 0.3;
    heart.scale.setScalar(Math.max(0.001, s));
}

function createHeart() {
    const shape = new THREE.Shape();
    const x = 0, y = 0;
    // 标准爱心贝塞尔曲线
    shape.moveTo(x, y + 0.9);
    shape.bezierCurveTo(x, y + 1.2, x - 0.9, y + 1.2, x - 0.9, y + 0.45);
    shape.bezierCurveTo(x - 0.9, y - 0.2, x, y - 0.5, x, y - 1.0);
    shape.bezierCurveTo(x, y - 0.5, x + 0.9, y - 0.2, x + 0.9, y + 0.45);
    shape.bezierCurveTo(x + 0.9, y + 1.2, x, y + 1.2, x, y + 0.9);
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: 0.4, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 2,
    });
    geometry.center();
    const material = new THREE.MeshStandardMaterial({
        color: 0xff5e8a,
        emissive: 0xff2e6d, emissiveIntensity: 2.2, // 视频里的爱心是发光的，亮度拉高让它透过 Bloom 发光
        metalness: 0.6, roughness: 0.2,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, CONFIG.particles.treeHeight / 2 + 1.2, 0);
    // 爱心光晕：一圈粉色柔光贴在爱心后面，远远看就是视频里那个发光的爱心
    const glow = makeGlowSprite(0xff5e8a, 6.5, 0.55);
    glow.position.set(0, 0, -0.4);
    mesh.add(glow);
    return mesh;
}

/** 粉色柔光贴（径向渐变），给爱心、光点这类要发光的东西做光晕。 */
function makeGlowSprite(colorHex, size, opacity) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const col = '#' + colorHex.toString(16).padStart(6, '0');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.3, col + 'cc');
    grad.addColorStop(1, col + '00');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({
        map: tex, transparent: true, opacity,
        blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const s = new THREE.Sprite(mat);
    s.scale.setScalar(size);
    return s;
}

/** 粉色螺旋光带：绕着树身盘旋上升的发光粉点（视频里最显眼的那条光带）。 */
let spiral = null;
function createSpiral() {
    const H = CONFIG.particles.treeHeight;      // 24
    const R = CONFIG.particles.treeRadius;      // 8
    const turns = 3.5;                          // 盘 3.5 圈
    // 螺旋线取样点（和原来同一种螺旋公式）
    const pts = [];
    const N = 140;
    for (let i = 0; i <= N; i++) {
        const t = i / N;                        // 0 底 → 1 顶
        const ang = t * turns * Math.PI * 2;
        const r = R * (1 - t) * 0.92 + 0.35;    // 圆锥收窄，贴着树身
        const y = -H / 2 + t * H;
        pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
    }
    // 不再是实心粉管：改成一串金色小灯（沿同一条螺旋线排布，点状不连线）
    const geo = new THREE.SphereGeometry(0.14, 8, 8);
    const mat = new THREE.MeshBasicMaterial({
        color: 0xffd76a, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const lights = new THREE.InstancedMesh(geo, mat, pts.length);
    const m = new THREE.Matrix4();
    pts.forEach((pt, i) => {
        m.makeTranslation(pt.x, pt.y, pt.z);
        lights.setMatrixAt(i, m);
    });
    lights.instanceMatrix.needsUpdate = true;
    // 初始状态：粉色主题 + 聚形模式就整串亮着（灯串是树的一部分）
    lights.visible = STATE.theme === 'pink' && STATE.mode === 'SHAPE';
    // 慢慢出来：灯一开始 0 颗，跟着树的聚合从下往上一点点亮起来
    lights.count = 0;
    lights.userData.totalIndex = pts.length;
    return lights;
}

/** 螺旋光带是树的一部分，跟着树的聚散走：树聚着（SHAPE + 粉色主题）就亮着，
 * 散开成字（SCATTER）或看照片（FOCUS）就消失，聚回来又出现。 */
let spiralProgress = 1; // 光带的揭示量（0 藏 → 1 整条亮），默认整条亮
export function setSpiralProgress(t) {
    if (!spiral) return;
    spiralProgress = Math.min(1, Math.max(0, t));
    refreshSpiral();
}
/** 按当前主题 + 模式 + 揭示量，重新决定光带显不显示（聚散切换时调这个）。 */
export function refreshSpiral() {
    if (!spiral) return;
    spiral.visible = (STATE.theme === 'pink' || STATE.theme === 'despair') && STATE.mode === 'SHAPE' && spiralProgress > 0;
}

/** 每帧调：光带跟着树的聚合慢慢长出来（从下往上，和粒子 2.5 秒的聚合同步）。
 * 管子是按曲线从底到顶建的，drawRange 从 0 加到满就是从下往上长出来。 */
export function updateSpiral() {
    if (!spiral || !spiral.visible) return;
    const total = spiral.userData.totalIndex || 0;
    if (!total) return;
    // 跟着聚合走：聚合开始后 2.5 秒内从 0 亮到整串；聚合完了就整串亮着
    const t = Math.min(1, Math.max(0, (clock.elapsedTime - (STATE.gatherStartAt || 0)) / 2.5));
    spiral.count = Math.floor(total * spiralProgress * t);
}

/** 顶饰切换：金色/流金主题树顶是星星，粉色主题树顶是爱心；非圣诞树形状都不显示。 */
export function updateTopper() {
    const isTree = STATE.shape === 'tree';
    if (star) star.visible = isTree && (STATE.theme === 'gold' || STATE.theme === 'flowgold');
}

/** 切换主题：gold 金色 | pink 粉色（视频里的粉树 + 爱心 + 螺旋光带）| despair 绝望（冷蓝灰）| flowgold 流金（金色 + 流动金光）。 */
export function setTheme(name) {
    STATE.theme = (name === 'pink' || name === 'despair' || name === 'flowgold') ? name : 'gold';
    // 散开成字的颜色跟着主题走
    textColor = STATE.theme === 'pink' ? 0xff8fb3 : STATE.theme === 'despair' ? 0xd6e8ff : STATE.theme === 'flowgold' ? 0xffe27a : 0xffd76a;
    // 正在散开时立即刷新成主题色
    if (STATE.mode === 'SCATTER') setOrnamentTextMode(true);
    // 重新按主题配色上色
    setShape(STATE.shape);
    // 光带跟着主题走：粉色/绝望就整条亮出来，金色就收掉（聚散切换时 refreshSpiral 再定）
    spiralProgress = (STATE.theme === 'pink' || STATE.theme === 'despair') ? 1 : 0;
    // 绝望主题：光带变冷蓝，爱心变深灰蓝、藏起粉色光晕
    if (spiral && spiral.material) spiral.material.color.setHex(STATE.theme === 'despair' ? 0x9fc5e8 : 0xffd76a);
    refreshSpiral();
    // 粉色/绝望主题的汤圆也换色
    setTangyuanTheme(STATE.theme);
    updateTopper();
    // 玩法球：忧郁蓝主题只留蓝/灰（金球变冰蓝，粉球变灰蓝），别的主题恢复原色
    for (const o of actionItems) {
        const m = o.particle && o.particle.mesh && o.particle.mesh.material;
        if (!m) continue;
        const kind = o.particle.mesh.userData.ballText;
        if (STATE.theme === 'despair') {
            if (kind === 'text') { m.color.setHex(0x9fc5e8); m.emissive.setHex(0x3a6a9a); }
            else if (kind === 'scatter') { m.color.setHex(0xd6e8ff); m.emissive.setHex(0x5a7aa0); }
            else { m.color.setHex(0x8a9bb0); m.emissive.setHex(0x4a5a6a); }
        } else {
            if (kind === 'text') { m.color.setHex(0xffd700); m.emissive.setHex(0xaa8800); }
            else if (kind === 'scatter') { m.color.setHex(0x9fc5e8); m.emissive.setHex(0x3a6a9a); }
            else { m.color.setHex(0xff8fb3); m.emissive.setHex(0xcc3366); }
        }
    }
    // body 挂 despair class：歌词、漂浮字等 DOM 文字在忧郁蓝主题下变冰蓝
    document.body.classList.toggle('despair-theme', STATE.theme === 'despair');
    return STATE.theme;
}

export function currentTheme() {
    return STATE.theme;
}

function createStar() {
    const shape = new THREE.Shape();
    const points = 5;
    const outerRadius = 1.5;
    const innerRadius = 0.7;

    for (let i = 0; i < points * 2; i++) {
        const angle = (i * Math.PI) / points + Math.PI / 2;
        const r = i % 2 === 0 ? outerRadius : innerRadius;
        const x = Math.cos(angle) * r;
        const y = Math.sin(angle) * r;
        if (i === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
    }
    shape.closePath();

    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: 0.4,
        bevelEnabled: true,
        bevelThickness: 0.1,
        bevelSize: 0.1,
        bevelSegments: 2,
    });
    geometry.center();

    const material = new THREE.MeshStandardMaterial({
        color: 0xffdd88,
        emissive: 0xffaa00, emissiveIntensity: 1.0,
        metalness: 1.0, roughness: 0,
    });

    const star = new THREE.Mesh(geometry, material);
    star.position.set(0, CONFIG.particles.treeHeight / 2 + 1.2, 0);
    return star;
}

/**
 * 8 颗汤圆沿各自的轨道环绕冬至满月：6 颗白色汤圆 + 2 颗红灯笼。
 * 每颗都是一个真正的场景网格 + Particle，聚散逻辑与装饰物完全一致。
 * 只有冬至（满月）形状时显示。
 */
/** 汤圆的两种材质，主题切换时改色用。 */
let tangyuanWhiteMat = null;
let tangyuanRedMat = null;

/** 粉色主题：白汤圆变粉白，红灯笼变玫红；切回金色恢复。 */
export function setTangyuanTheme(theme) {
    if (!tangyuanWhiteMat || !tangyuanRedMat) return;
    if (theme === 'pink') {
        tangyuanWhiteMat.color.setHex(0xffd6e8);
        tangyuanWhiteMat.emissive.setHex(0xff8fb3);
        tangyuanRedMat.color.setHex(0xe75480);
        tangyuanRedMat.emissive.setHex(0xc2185b);
    } else if (theme === 'despair') {
        tangyuanWhiteMat.color.setHex(0x9fc5e8);
        tangyuanWhiteMat.emissive.setHex(0x4a90d9);
        tangyuanRedMat.color.setHex(0x2e5f8a);
        tangyuanRedMat.emissive.setHex(0x1e3a5c);
    } else {
        tangyuanWhiteMat.color.setHex(0xfff6e8);
        tangyuanWhiteMat.emissive.setHex(0xffe9bb);
        tangyuanRedMat.color.setHex(0xcc2200);
        tangyuanRedMat.emissive.setHex(0xaa1100);
    }
}

export function createTangyuan() {
    const whiteMat = new THREE.MeshStandardMaterial({
        color: 0xfff6e8, metalness: 0.1, roughness: 0.25,
        emissive: 0xffe9bb, emissiveIntensity: 0.7,
    });
    const redMat = new THREE.MeshStandardMaterial({
        color: 0xcc2200, metalness: 0.2, roughness: 0.3,
        emissive: 0xaa1100, emissiveIntensity: 0.8,
    });
    tangyuanWhiteMat = whiteMat;
    tangyuanRedMat = redMat;

    for (let i = 0; i < 8; i++) {
        const isLantern = i >= 6;
        const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.85, 24, 24),
            isLantern ? redMat : whiteMat
        );
        mainGroup.add(mesh);

        const p = new Particle(mesh, 'TANGYUAN');
        // 球的身份：前 3 个切了出客户自己设的字，后 5 个切了触发「隐藏的忧郁」（忧郁蓝）
        mesh.userData.ballText = i < 3 ? 'custom' : 'melancholy';
        particleSystem.push(p);
        tangyuan.push({
            particle: p,
            angle: (i / 8) * Math.PI * 2 + Math.random() * 0.5,
            radius: 12.5 + Math.random() * 2,
            y: -4 + Math.random() * 8,
            speed: 0.05 + Math.random() * 0.07,
            bobPhase: Math.random() * Math.PI * 2,
        });
    }
    setTangyuanVisible(false);
}

export function setTangyuanVisible(visible) {
    for (const o of tangyuan) o.particle.mesh.visible = visible;
}

/** ---------- 玩法球/物：切了触发不同玩法，一直可见、围着树转 ---------- */
// 金球切了散成字，冰蓝八面体（不是球，是“物体”）切了撒开，粉球切了聚成形。
// 汤圆只在冬至形状才出现，玩法球/物在任何形状都出现，客户随时能切着玩。
const actionItems = [];
const ACTION_DEFS = [
    { kind: 'text',    geo: 'sphere', color: 0xffd700, emissive: 0xaa8800, ei: 0.9, angle: 0.0, y: 2 },
    { kind: 'scatter', geo: 'octa',   color: 0x9fc5e8, emissive: 0x3a6a9a, ei: 0.8, angle: 2.1, y: -2 },
    { kind: 'gather',  geo: 'sphere', color: 0xff8fb3, emissive: 0xcc3366, ei: 0.8, angle: 4.2, y: 6 },
];
export function createActionItems() {
    for (const d of ACTION_DEFS) {
        const mat = new THREE.MeshStandardMaterial({
            color: d.color, metalness: 0.2, roughness: 0.3,
            emissive: d.emissive, emissiveIntensity: d.ei,
        });
        const geo = d.geo === 'octa'
            ? new THREE.OctahedronGeometry(1.05)
            : new THREE.SphereGeometry(0.95, 24, 24);
        const mesh = new THREE.Mesh(geo, mat);
        mainGroup.add(mesh);
        const pt = new Particle(mesh, 'TANGYUAN');
        mesh.userData.ballText = d.kind; // 切了按 kind 触发：text=散成字，scatter=撒开，gather=聚成形
        particleSystem.push(pt);
        actionItems.push({
            particle: pt,
            angle: d.angle,
            radius: 14,
            y: d.y,
            speed: 0.06,
            bobPhase: Math.random() * Math.PI * 2,
        });
    }
}
/** 玩法球/物每帧绕树转（不像汤圆只在冬至形状才转）。 */
export function updateActionItems(dt) {
    const t = performance.now() / 1000;
    for (const o of actionItems) {
        o.angle += o.speed * dt;
        const y = o.y + Math.sin(t * 0.5 + o.bobPhase) * 1.2;
        o.particle.posShape.set(
            Math.cos(o.angle) * o.radius,
            y,
            Math.sin(o.angle) * o.radius
        );
    }
}

/** 每帧推进汤圆的轨道位置（posShape），粒子系统再平滑跟过去。 */
/** ---------- 雪花碗（只属于月亮形状） ---------- */
// 碗口半径（直径 1.6R，R=8）；碗深 0.6R；碗口在月亮下沿（月亮半径 9）再往下 2，不挡月亮
const BOWL_R = 8;
const BOWL_DEPTH = 4.8;
const BOWL_RIM_Y = -9.5; // 碗上移过：之前碗底离视口底只剩 10px，小屏容易被切掉
let bowlVisible = false; // 只有冬至/月亮形状才有碗，默认树形没有
let bowlPoints = null;
const BOWL_COLORS = [[0xffffff, 0.5], [0xd6e8ff, 0.3], [0xa8c8e8, 0.2]];

/** 雪花碗采样：一个点写进 out（抛物面碗壁 + 碗底 + 碗口边）。 */
function sampleBowl(out, R = BOWL_R) {
    const depth = 0.6 * R;
    const r = Math.random();
    if (r < 0.15) {
        const a = Math.random() * Math.PI * 2;
        out.set(Math.cos(a) * R, BOWL_RIM_Y + (Math.random() - 0.5) * 0.3, Math.sin(a) * R);
        return;
    }
    if (r < 0.30) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * R * 0.35;
        out.set(Math.cos(a) * rr, BOWL_RIM_Y - depth + Math.random() * 0.4, Math.sin(a) * rr);
        return;
    }
    const u = Math.random();
    const rr = R * Math.sqrt(u);
    const a = Math.random() * Math.PI * 2;
    out.set(Math.cos(a) * rr, BOWL_RIM_Y - depth * (1 - (rr / R) * (rr / R)), Math.sin(a) * rr);
}

/** 雪花碗：月亮下方的固定装饰（不是可切换的形状），雪花质感，白/冰蓝。 */
export function createBowl(count = 2000, R = BOWL_R) {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const out = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
        sampleBowl(out, R);
        pos[i * 3] = out.x; pos[i * 3 + 1] = out.y; pos[i * 3 + 2] = out.z;
        let r = Math.random(), acc = 0, hex = 0xffffff;
        for (const [h, w] of BOWL_COLORS) { acc += w; if (r <= acc) { hex = h; break; } }
        c.setHex(hex);
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
        color: 0xffffff, size: 0.9, map: createSnowflakeTexture(),
        vertexColors: true, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
    });
    bowlPoints = new THREE.Points(geo, mat);
    bowlPoints.frustumCulled = false;
    bowlPoints.visible = false;
    mainGroup.add(bowlPoints);
}

export function setBowlVisible(visible) {
    bowlVisible = !!visible;
}

/** 每帧：月亮形状 + 聚形时碗亮着，散开成字或切走形状时淡出（淡到 0 就不画）。 */
export function updateBowl(dt) {
    if (!bowlPoints) return;
    const target = (bowlVisible && STATE.mode !== 'SCATTER') ? 0.95 : 0;
    const m = bowlPoints.material;
    m.opacity += (target - m.opacity) * Math.min(1, dt * 3);
    bowlPoints.visible = m.opacity > 0.02;
}

export function updateTangyuan(dt) {
    if (STATE.shape !== 'moon') return;
    const t = performance.now() / 1000;
    for (const o of tangyuan) {
        o.angle += o.speed * dt;
        const y = o.y + Math.sin(t * 0.5 + o.bobPhase) * 1.5;
        o.particle.posShape.set(
            Math.cos(o.angle) * o.radius,
            y,
            Math.sin(o.angle) * o.radius
        );
    }
}

/** 树上挂的圣诞袜（装饰品，不是独立形状）：200 颗红白小球拼成一只小袜子，
 * 挂在树身前侧偏下（树高中下部、朝镜头一面，半嵌进树身表面）。
 * 聚形和散开都亮着（SCATTER 时原地不动，不溶解进文字）。
 * 换形/换主题都不碰它：setShape、resampleMoon 里都跳过 STOCKING，颜色只在这里定一次。 */
const STOCKING_COUNT = 200;
const STOCKING_SCALE = 0.22; // 采样袜高约 16 → 缩到约 3.5，更大、看得清
const STOCKING_CENTER = new THREE.Vector3(-0.3, -4.5, 5.6);

export function createStocking() {
    const geo = new THREE.SphereGeometry(0.5, 16, 16);
    const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff, metalness: 0.1, roughness: 0.6,
        emissive: 0x222222, emissiveIntensity: 0.25,
    });
    const instanced = makeInstancedMesh(geo, mat, STOCKING_COUNT);
    const out = new THREE.Vector3();
    const col = new THREE.Color();
    const golds = [0xffd700, 0xffc860, 0xffb52e, 0xffe27a, 0xfff2b0]; // 金色金粉：袜子不再是红色，全部染金
    for (let i = 0; i < STOCKING_COUNT; i++) {
        sampleStocking(out);
        // 全染金色金粉（毛边浅金、袜身深金，略带深浅变化）
        col.setHex(golds[Math.floor(Math.random() * golds.length)]);
        instanced.setColorAt(i, col);
        const holder = new THREE.Object3D();
        holder.scale.setScalar(0.3 + Math.random() * 0.25);
        // 从树根长出来：和装饰粒子一样，聚合时从下往上飞到袜子位置
        holder.position.set(0, -CONFIG.particles.treeHeight / 2, 0);
        const p = new Particle(holder, 'STOCKING', false, { mesh: instanced, index: i });
        // 固定挂在树上：聚形目标点就是袜子位置（setShape 不重算它）
        p.posShape.copy(out).multiplyScalar(STOCKING_SCALE).add(STOCKING_CENTER);
        particleSystem.push(p);
    }
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
}

/** 树上挂的圣诞老人（装饰品，不是独立形状）：250 颗粒子拼成一个小圣诞老人，
 * 挂在树身前侧右侧（袜子旁边），红帽红衣、白胡子白帽边、金扣黑腰带。
 * 聚形和散开都亮着（SCATTER 时原地不动，不溶解进文字），换形/换主题都不碰它。 */
const SANTA_COUNT = 250;
const SANTA_SCALE = 0.22; // 采样高约 17 → 缩到约 3.7
const SANTA_CENTER = new THREE.Vector3(2.8, -2.5, 5.6);

export function createSanta() {
    const geo = new THREE.SphereGeometry(0.5, 16, 16);
    const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff, metalness: 0.1, roughness: 0.6,
        emissive: 0x222222, emissiveIntensity: 0.25,
    });
    const instanced = makeInstancedMesh(geo, mat, SANTA_COUNT);
    const out = new THREE.Vector3();
    const col = new THREE.Color();
    const golds = [0xffd700, 0xffc860, 0xffb52e, 0xffe27a, 0xfff2b0];
    for (let i = 0; i < SANTA_COUNT; i++) {
        const region = sampleSanta(out);
        // 全染金色金粉：帽边/胡子浅金、脸金、腰带暗金、扣亮金、帽/衣深金
        if (region === 'brim' || region === 'pom' || region === 'beard') col.setHex(Math.random() < 0.5 ? 0xfff2b0 : 0xffe27a);
        else if (region === 'face') col.setHex(0xffc860);
        else if (region === 'belt') col.setHex(0x8a6d1b);
        else if (region === 'buckle') col.setHex(0xffd700);
        else col.setHex(golds[Math.floor(Math.random() * golds.length)]);
        instanced.setColorAt(i, col);
        const holder = new THREE.Object3D();
        holder.scale.setScalar(0.3 + Math.random() * 0.25);
        holder.position.set(0, -CONFIG.particles.treeHeight / 2, 0);
        const p = new Particle(holder, 'SANTA', false, { mesh: instanced, index: i });
        p.posShape.copy(out).multiplyScalar(SANTA_SCALE).add(SANTA_CENTER);
        particleSystem.push(p);
    }
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
}

/** 悬浮的金色尘埃，数量由「闪光」滑杆控制。 */
let dustMesh = null;
let dustTotal = 0;

/** 闪光点数量调节：frac 0~1，0 = 没有闪光，1 = 全部。 */
export function setDustAmount(frac) {
    if (!dustMesh) return;
    const n = Math.max(0, Math.min(1, frac));
    dustMesh.count = Math.round(dustTotal * n);
    // 闪光滑杆同时控辉光和金尘亮度：拉到最小就真的暗下来
    setBloomStrength(0.05 + 0.85 * n); // 闪光拉满到 0.9，粉树才够亮
    if (dustMesh.material) dustMesh.material.opacity = 0.12 + 0.33 * n;
}

// 背景浅蓝星星：固定星空（不是粒子），浅蓝 0x87ceeb，大小 0.2，约 350 颗，
// 散在场景周围的大球壳里（半径 35~70），fog:false 让远星也不被雾吃掉。
let starPoints = null;
export function createStars(count = 350) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        // 球壳里均匀取点
        const r = 35 + Math.random() * 35;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        pos[i * 3 + 2] = r * Math.cos(phi);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
        color: 0x87ceeb, size: 0.2, map: createStarTexture(),
        transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    starPoints = new THREE.Points(geo, mat);
    starPoints.frustumCulled = false;
    mainGroup.add(starPoints);
}

/* ---------- 散开成字时的星星衬托 ---------- */
let textStars = null;
/** 金白小星星，铺在散开文字周围一圈（宽扁区域，正对镜头），衬得字亮起来。只在散开时亮。 */
export function createTextStars(count = 90) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        pos[i * 3] = (Math.random() * 2 - 1) * 17;      // x: -17 ~ 17（字宽 32，星星比字略宽一圈）
        pos[i * 3 + 1] = (Math.random() * 2 - 1) * 5.5; // y: -5.5 ~ 5.5
        pos[i * 3 + 2] = (Math.random() * 2 - 1) * 1.5; // z: -1.5 ~ 1.5
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
        color: 0xffd977, size: 0.38, map: createStarTexture(),
        transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    textStars = new THREE.Points(geo, mat);
    textStars.frustumCulled = false;
    textStars.visible = false; // 只在散开成字时亮
    mainGroup.add(textStars);
}
export function setTextStarsVisible(v) {
    if (textStars) textStars.visible = !!v;
}
/** 星星闪烁：明暗呼吸，衬得字有生气。 */
export function updateTextStars() {
    if (!textStars || !textStars.visible) return;
    textStars.material.opacity = 0.65 + 0.3 * Math.sin(clock.elapsedTime * 2.2);
}

export function createDust() {
    const count = CONFIG.particles.dustCount;
    if (!count) return;

    const geometry = new THREE.TetrahedronGeometry(0.09, 0);
    const material = new THREE.MeshBasicMaterial({ color: 0xffeebb, transparent: true, opacity: 0.45 });
    const instanced = makeInstancedMesh(geometry, material, count);
    dustMesh = instanced;
    dustTotal = count;

    for (let i = 0; i < count; i++) {
        const holder = new THREE.Object3D();
        holder.scale.setScalar(0.5 + Math.random());
        particleSystem.push(new Particle(holder, 'DUST', true, { mesh: instanced, index: i }));
    }
}

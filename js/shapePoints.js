/**
 * 9 种粒子形状：采样函数 + 配色。
 *
 * 纯几何，不依赖场景 —— particle.js（算目标点）和 shapes.js（换形上色）都用它。
 * 每个采样函数把一个点写进传入的 out（Vector3），分布在约 ±10 的盒子里，
 * 只有圣诞树是高的（24），相机取景按这个尺度调。
 */

/** [颜色, 权重]，权重加起来是 1。换形时每个粒子按权重随机取一个颜色。 */
export const SHAPES = [
    {
        id: 'tree', label: '圣诞树', song: 'xmas', text: '圣诞快乐', blessing: ['圣诞快乐', '愿你眼里有光，心里有爱', '这个冬天，温暖常伴'],
        palette: [[0x1e6b34, 0.36], [0xffd966, 0.34], [0xfff3c4, 0.12], [0x990000, 0.10], [0x0a3d1a, 0.08]],
        pinkPalette: [[0xff5e8a, 0.35], [0xff8fb3, 0.30], [0xffffff, 0.15], [0xffc2d4, 0.12], [0xe75480, 0.08]],
        despairPalette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        sample: sampleTree,
    },
    {
        id: 'moon', label: '冬至', song: 'dongzhi', text: '冬至快乐', blessing: ['冬至快乐', '冬至大如年', '这个冬天，温暖常伴'],
        palette: [[0xffd966, 0.45], [0xf7ecd4, 0.30], [0xfff6e8, 0.15], [0x990000, 0.10]],
        pinkPalette: [[0xff8fb3, 0.45], [0xffc2d4, 0.30], [0xffffff, 0.15], [0xff5e8a, 0.10]],
        despairPalette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        sample: sampleMoon,
    },
    {
        id: 'heart', label: '爱心', song: 'dongzhi', text: '我爱你', blessing: ['遇见你，是最美的意外', '愿我们的故事，永远有续集', '我爱你'],
        palette: [[0xd21f3c, 0.35], [0xff6b9d, 0.30], [0x8f0f2a, 0.15], [0xffd966, 0.12], [0xffc2d4, 0.08]],
        pinkPalette: [[0xff5e8a, 0.35], [0xff8fb3, 0.30], [0xe75480, 0.15], [0xffffff, 0.12], [0xffc2d4, 0.08]],
        despairPalette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        sample: sampleHeart,
    },
    {
        id: 'goldmoon', label: '月亮', song: 'xmas', text: '冬至快乐', blessing: ['冬至快乐', '冬至大如年', '这个冬天，温暖常伴'],
        palette: [[0xffd966, 0.40], [0xffe9a8, 0.20], [0xffb52e, 0.12], [0xff8fb3, 0.12], [0xc9a0ff, 0.08], [0xfff6e8, 0.08]],
        pinkPalette: [[0xffd966, 0.40], [0xffe9a8, 0.20], [0xffb52e, 0.12], [0xff8fb3, 0.12], [0xc9a0ff, 0.08], [0xfff6e8, 0.08]],
        despairPalette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        sample: sampleGoldMoon,
    },
    {
        id: 'person', label: '人像', song: 'xmas', text: '愿你眼里有光，心里有爱', blessing: ['愿你被世界温柔以待', '所有的美好都如期而至', '想你的时候，就看看这些照片'], glitter: true, // 金粉人像：纯金 + 小金点，不跟主题走
        palette: [[0xffd700, 0.35], [0xffc860, 0.30], [0xfff2b0, 0.20], [0xffb52e, 0.15]],
        pinkPalette: [[0xffd76a, 0.35], [0xffe9a8, 0.30], [0xff8fb3, 0.20], [0xfff2b0, 0.15]],
        despairPalette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        sample: samplePerson,
    },
    {
        id: 'river', label: '逆流成河', song: 'beishang', theme: 'despair', text: '悲伤逆流成河', blessing: ['悲伤像一条河，逆流而上，淹没了整个青春', '愿你在悲伤的河里，也能找到一叶小舟', '青春是一场大雨，淋湿了所有来不及说的话'],
        // 河永远是忧郁蓝/灰，不跟粉色主题走（不定义 pinkPalette）
        palette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        despairPalette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        sample: sampleRiver,
    },
    {
        id: 'tianhe', label: '天河', song: 'dongzhi', theme: 'gold', text: '鹊桥相会', blessing: ['鹊桥相会，一年一度，愿你们的爱跨过天河', '牛郎织女隔河相望，爱却从未断过', '金风玉露一相逢，便胜却人间无数'],
        // 天河永远是金星 + 冰蓝（爱情 + 悲伤），不跟主题走
        palette: [[0xffd76a, 0.30], [0xfff2b0, 0.20], [0x9fc5e8, 0.20], [0xd6e8ff, 0.15], [0xffffff, 0.15]],
        sample: sampleTianhe,
    },
    {
        id: 'bell', label: '铃铛', song: 'xmas', text: '圣诞快乐', blessing: ['圣诞快乐', '愿你眼里有光，心里有爱', '这个冬天，温暖常伴'],
        palette: [[0xffd966, 0.50], [0xffe9a8, 0.25], [0xcc2200, 0.15], [0xfff6e8, 0.10]],
        pinkPalette: [[0xff8fb3, 0.50], [0xffc2d4, 0.25], [0xff5e8a, 0.15], [0xffffff, 0.10]],
        despairPalette: [[0x7aa5d2, 0.35], [0x4a90d9, 0.30], [0x2e5f8a, 0.15], [0xa8c8e8, 0.12], [0x1e3a5c, 0.08]],
        sample: sampleBell,
    },
];

export function getShape(id) {
    return SHAPES.find((s) => s.id === id) || SHAPES[0];
}

export function getShapeLabel(id) {
    return getShape(id).label;
}

/** 按形状 id 采样一个聚形目标点，写进 out。 */
export function sampleShapePoint(id, out) {
    getShape(id).sample(out);
}

/** 按权重从配色表里随机取一个颜色（十六进制）。 */
export function pickPaletteColor(palette) {
    let r = Math.random();
    for (let i = 0; i < palette.length - 1; i++) {
        if ((r -= palette[i][1]) < 0) return palette[i][0];
    }
    return palette[palette.length - 1][0];
}

/* ---------------- 采样函数 ---------------- */

/** 圣诞树：沿锥面螺旋上升（原来的树形分布）。 */
function sampleTree(out) {
    const h = 24;
    const t = Math.pow(Math.random(), 0.8);
    const y = t * h - h / 2;
    const rMax = Math.max(8 * (1.0 - t), 0.5);
    const angle = t * 50 * Math.PI + Math.random() * Math.PI;
    const r = rMax * (0.8 + Math.random() * 0.4);
    out.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
}

/** 天河（牛郎织女）：一条斜跨夜空的星带，两头各有一颗亮星（牛郎、织女隔河相望）。 */
function sampleTianhe(out) {
    const r = Math.random();
    let t;
    if (r < 0.25) t = 0.10 + Math.random() * 0.08;      // 牛郎星团
    else if (r < 0.5) t = 0.82 + Math.random() * 0.08;  // 织女星团
    else t = Math.random();                              // 星带
    const x = -12 + t * 24;
    const y = -8 + t * 16;
    // 垂直于星带的散布（星带方向 0.83/0.55，垂直方向 -0.55/0.83）
    const spread = (Math.random() * 2 - 1) * 3 * (1 - Math.abs(t - 0.5) * 0.6);
    out.set(
        x - 0.55 * spread,
        y + 0.83 * spread,
        (Math.random() * 2 - 1) * 2.5
    );
}

/** 逆流成河：横向波浪河带，左右流淌，中间厚、两头收。 */
function sampleRiver(out) {
    const x = (Math.random() * 2 - 1) * 14;
    const wave = Math.sin(x * 0.32) * 2.2;
    const thick = (1 - Math.abs(x) / 16) * 1.6 + 0.4;
    out.set(
        x,
        wave + (Math.random() * 2 - 1) * thick,
        (Math.random() * 2 - 1) * 2.5
    );
}

/** 冬至（满月）：球壳上均匀取点，月面略带厚度。 */
function sampleMoon(out) {
    const R = 9;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = R * (0.88 + Math.random() * 0.12);
    out.set(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.sin(phi) * Math.sin(theta),
        r * Math.cos(phi)
    );
}

/** 爱心：经典心形参数曲线，填满内部，再给一点厚度。 */
function sampleHeart(out) {
    const t = Math.random() * Math.PI * 2;
    const s = 0.55;
    const x = 16 * Math.pow(Math.sin(t), 3) * s;
    const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s;
    const fill = Math.sqrt(Math.random()); // 均匀填满面积
    const z = (Math.random() - 0.5) * 3.5 * (1 - fill * 0.4);
    out.set(x * fill, y * fill + 1, z);
}

/** 星星：五角星多边形内均匀取点（拒绝采样），略带厚度。 */
const STAR_OUTER = 10;
const STAR_INNER = 4.2;
const STAR_VERTS = (() => {
    const verts = [];
    for (let i = 0; i < 10; i++) {
        const angle = (i * Math.PI) / 5 + Math.PI / 2;
        const r = i % 2 === 0 ? STAR_OUTER : STAR_INNER;
        verts.push([Math.cos(angle) * r, Math.sin(angle) * r]);
    }
    return verts;
})();

function pointInPolygon(x, y, verts) {
    let inside = false;
    for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
        const [xi, yi] = verts[i];
        const [xj, yj] = verts[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}

function sampleStar(out) {
    let x = 0;
    let y = 0;
    let tries = 0;
    do {
        x = (Math.random() * 2 - 1) * STAR_OUTER;
        y = (Math.random() * 2 - 1) * STAR_OUTER;
        tries++;
    } while (!pointInPolygon(x, y, STAR_VERTS) && tries < 20);
    out.set(x, y, (Math.random() - 0.5) * 10); // 星星加厚：原来只有 5 个单位深，转到侧面就剩一条竖柱，看不出星星
}

/** 金月亮·彩云追月：75% 金色满月圆盘 + 25% 彩云（粉紫金三色云丝绕在月亮周围）。 */
// 月亮盈亏：STATE.moonPhase 0=弯月（细月牙）→1=满月。
// 原理：满月圆盘减去一个等大圆盘（咬掉一块）；咬盘圆心沿 x 轴从 R 移到 2R，
// 咬掉的部分越来越少，月牙就慢慢长成满月。彩云不受咬盘影响，一直绕在月亮外面。
function sampleGoldMoon(out) {
    const R = 9;
    const r = Math.random();
    if (r < 0.25) {
        // 彩云：绕月亮的几缕云丝（下半圈多，上半圈少），粉紫金
        const cloud = Math.floor(Math.random() * 3);
        const baseA = [Math.PI * 1.15, Math.PI * 1.6, Math.PI * 0.25][cloud];
        const a = baseA + (Math.random() - 0.5) * 1.1;
        const rad = R * (1.15 + Math.random() * 0.55);
        const wob = Math.sin(a * 3) * 0.8;
        out.set(Math.cos(a) * rad, Math.sin(a) * rad + wob, (Math.random() - 0.5) * 2.5);
        return;
    }
    // 咬盘圆心：月相 0 时在 R（细月牙），月相 1 时在 2R（咬不到，满月）
    const biteX = R * (1 + (typeof STATE !== 'undefined' && STATE.moonPhase !== undefined ? STATE.moonPhase : 1));
    let x, y;
    for (let tries = 0; tries < 20; tries++) {
        let rad, a;
        if (r < 0.35 + 0.25 * 0.35 / 0.75) {
            // 边缘亮环
            rad = R * (0.88 + Math.random() * 0.12);
            a = Math.random() * Math.PI * 2;
        } else {
            // 盘面：均匀撒点
            rad = R * Math.sqrt(Math.random());
            a = Math.random() * Math.PI * 2;
        }
        x = Math.cos(a) * rad;
        y = Math.sin(a) * rad;
        // 在咬盘里的点不要（被咬掉），重采
        if ((x - biteX) * (x - biteX) + y * y >= R * R) break;
        if (tries === 19) { x = -R * 0.9; y = 0; } // 实在采不到就放左边缘（月牙最亮处）
    }
    out.set(x, y, (Math.random() - 0.5) * 1.2);
}

/** 礼物盒：立方体盒身 + 十字丝带 + 顶部蝴蝶结。 */
function samplePerson(out) {
    // 人像：头（圆）+ 躯干（肩宽腰窄梯形）+ 双臂（斜线）+ 双腿（两条），正面站立的人形
    const r = Math.random();
    if (r < 0.15) {
        // 头：圆盘，中心 (0, 7.5)，半径 2.2
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * 2.2;
        out.set(Math.cos(a) * rr, 7.5 + Math.sin(a) * rr, (Math.random() - 0.5) * 1.6);
        return;
    }
    if (r < 0.50) {
        // 躯干：肩宽腰窄的梯形，y -1 到 5.5，半宽 1.8→2.2
        const y = -1 + Math.random() * 6.5;
        const t = (y + 1) / 6.5;
        const hw = 1.8 + t * 0.4;
        out.set((Math.random() * 2 - 1) * hw, y, (Math.random() - 0.5) * 1.8);
        return;
    }
    if (r < 0.70) {
        // 手臂：肩 (±2, 5) 到手 (±4.2, 0.5)，粗 0.7
        const side = Math.random() < 0.5 ? -1 : 1;
        const t = Math.random();
        const x = side * (2 + t * 2.2);
        const y = 5 - t * 4.5;
        const perp = (Math.random() * 2 - 1) * 0.7;
        out.set(x + 0.9 * perp, y + 0.44 * perp, (Math.random() - 0.5) * 1.4);
        return;
    }
    // 腿：胯 (±1, -1) 到脚 (±1.5, -8.5)，粗 0.9
    const side = Math.random() < 0.5 ? -1 : 1;
    const t = Math.random();
    const x = side * (1 + t * 0.5);
    const y = -1 - t * 7.5;
    const perp = (Math.random() * 2 - 1) * 0.9;
    out.set(x + perp, y, (Math.random() - 0.5) * 1.6);
}

/** 雪人：下大上小三个雪球 + 胡萝卜鼻子 + 煤炭纽扣。 */
function sampleSnowman(out) {
    const r = Math.random();
    if (r < 0.05) {
        // 胡萝卜鼻子：头前方一根小锥
        const t = Math.random();
        out.set(2.2 + t * 1.8, 4.8 + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5);
        return;
    }
    if (r < 0.10) {
        // 煤炭纽扣：中球前面竖排两点
        const y = Math.random() < 0.5 ? -0.8 : 0.8;
        out.set(3.4, y, (Math.random() - 0.5) * 0.5);
        return;
    }
    // 三个雪球：下 r=5 中心 y=-6，中 r=3.5 中心 y=0，头 r=2.5 中心 y=4.5
    const pick = Math.random();
    let R, cy;
    if (pick < 0.5) { R = 5; cy = -6; }
    else if (pick < 0.82) { R = 3.5; cy = 0; }
    else { R = 2.5; cy = 4.5; }
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const rr = R * (0.92 + Math.random() * 0.08);
    out.set(
        rr * Math.sin(phi) * Math.cos(theta),
        cy + rr * Math.sin(phi) * Math.sin(theta),
        rr * Math.cos(phi)
    );
}

/** 铃铛：上小下大的钟形 + 顶部吊环 + 底部铃舌小球。 */
function sampleBell(out) {
    const r = Math.random();
    if (r < 0.06) {
        // 顶部吊环
        const a = Math.random() * Math.PI * 2;
        out.set(Math.cos(a) * 0.9, 8.5 + Math.sin(a) * 0.9, (Math.random() - 0.5) * 0.8);
        return;
    }
    if (r < 0.12) {
        // 底部铃舌小球
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * 1.2;
        out.set(Math.cos(a) * rr, -7.5 + (Math.random() - 0.5) * 0.8, Math.sin(a) * rr);
        return;
    }
    // 钟身：y 从 -7 到 7.5，半径从底部 7 收窄到顶部 1.5
    const t = Math.random();  // 0 底 → 1 顶
    const y = -7 + t * 14.5;
    const rad = 1.5 + 5.5 * Math.pow(1 - t, 1.6);
    const a = Math.random() * Math.PI * 2;
    const rr = rad * (0.94 + Math.random() * 0.06);
    out.set(Math.cos(a) * rr, y, Math.sin(a) * rr);
}

/** 圣诞袜：顶部白毛边 + 竖袜筒 + 底部向右横出的袜脚 + 脚跟凸起（R=8，总高约 2R，整体居中）。
 * 现在只做树上挂饰用（createStocking 采样），不再是独立形状。 */
export function sampleStocking(out) {
    const CX = -2.4; // 袜脚向右伸出 11.2，整体横向居中
    const r = Math.random();
    if (r < 0.18) {
        // 顶部毛边：横向圆筒带（宽约 1.6R、高 0.25R，y 在顶部）
        const a = Math.random() * Math.PI * 2;
        const y = 7 + (Math.random() - 0.5) * 2;
        const rr = 6.4 * (0.96 + Math.random() * 0.04);
        out.set(CX + Math.cos(a) * rr, y, Math.sin(a) * rr);
        return;
    }
    if (r < 0.58) {
        // 袜筒：竖直圆筒（宽约 1.1R，从毛边下方往下约 1.2R）
        const a = Math.random() * Math.PI * 2;
        const y = -3.6 + Math.random() * 9.6;
        const rr = 4.4 * (0.94 + Math.random() * 0.06);
        out.set(CX + Math.cos(a) * rr, y, Math.sin(a) * rr);
        return;
    }
    if (r < 0.90) {
        // 袜脚：底部向右横出的圆筒（长约 1.4R）
        const a = Math.random() * Math.PI * 2;
        const x = CX + Math.random() * 11.2;
        const rr = 3.4 * (0.94 + Math.random() * 0.06);
        out.set(x, -5.4 + Math.cos(a) * rr, Math.sin(a) * rr);
        return;
    }
    // 脚跟：袜筒与袜脚交界处、后侧一个圆角凸起
    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * 2;
    out.set(CX + Math.cos(a) * rr * 0.8, -4.5 + Math.sin(a) * rr * 0.6, -4.2 - Math.random() * 1.2);
}

/** 圣诞老人正面剪影采样（挂树上用，不是独立形状）：返回部位名，调用方按部位上色。
 * 帽红 / 帽边白 / 绒球白 / 脸肤色 / 胡子白 / 大衣红 / 腰带黑 / 扣金。
 * 采样高约 17（y -5 到 12），调用方乘 SANTA_SCALE 缩到约 3.7。 */
export function sampleSanta(out) {
    const r = Math.random();
    let region;
    if (r < 0.20) {
        region = 'hat';
        const y = 9 + Math.random() * 3;
        const t = (y - 9) / 3;
        const halfW = 2.5 * (1 - t * 0.85);
        const cx = 1.2 * t;
        out.set(cx + (Math.random() - 0.5) * 2 * halfW, y, (Math.random() - 0.5) * 1.0);
    } else if (r < 0.28) {
        region = 'brim';
        out.set((Math.random() - 0.5) * 5, 8.5 + Math.random(), (Math.random() - 0.5) * 1.0);
    } else if (r < 0.32) {
        region = 'pom';
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * 0.9;
        out.set(3.2 + Math.cos(a) * rr, 12 + Math.sin(a) * rr, (Math.random() - 0.5) * 0.8);
    } else if (r < 0.42) {
        region = 'face';
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * 1.8;
        out.set(Math.cos(a) * rr, 7 + Math.sin(a) * rr, (Math.random() - 0.5) * 0.8);
    } else if (r < 0.64) {
        region = 'beard';
        const y = 2 + Math.random() * 4.5;
        const t = (6.5 - y) / 4.5;
        const halfW = 0.8 + 1.4 * t;
        out.set((Math.random() - 0.5) * 2 * halfW, y, (Math.random() - 0.5) * 1.0);
    } else if (r < 0.92) {
        region = 'coat';
        const y = -5 + Math.random() * 7;
        const t = (2 - y) / 7;
        const halfW = 2.2 + 1.0 * t;
        out.set((Math.random() - 0.5) * 2 * halfW, y, (Math.random() - 0.5) * 1.0);
    } else if (r < 0.97) {
        region = 'belt';
        out.set((Math.random() - 0.5) * 6.4, -1.5 + Math.random(), (Math.random() - 0.5) * 1.0);
    } else {
        region = 'buckle';
        out.set((Math.random() - 0.5) * 0.9, -1 + (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.8);
    }
    return region;
}

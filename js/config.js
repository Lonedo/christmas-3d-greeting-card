/**
 * 全局配置与运行时状态。
 * 想调效果基本只改这一个文件就够了。
 */

export const CONFIG = {
    /** 品牌名：显示在水印、保存的图片和海报上。改成你自己的名字即可。 */
    brand: 'Greeting Card',
    /** 赞赏码：默认没有。想加自己的收款码，把图片放到 images/tip-qr.jpg，
     * 再在 index.html 里恢复 #tip-modal 弹窗（见 README「赞赏码」一节）。 */
    tipQr: '',
    colors: {
        bg: 0x050d1a,            // 深邃午夜蓝
        fog: 0x050d1a,
        champagneGold: 0xffd966,
        deepGreen: 0x03180a,
        accentRed: 0x990000,
        moonWhite: 0xf7ecd4,
    },

    /**
     * 粒子数量按设备能力分档。
     * 全部装饰物 + 金尘都走 InstancedMesh，所以数量再大也只有个位数 draw call，
     * 真正的瓶颈是每帧要在 JS 里合成多少个矩阵 —— 手机上降档就是降这个。
     */
    quality: {
        high:   { count: 1800, dustCount: 1200, snowCount: 400, pixelRatio: 2 },
        medium: { count: 1300, dustCount: 800, snowCount: 300,  pixelRatio: 1.5 },
        low:    { count: 900,  dustCount: 500, snowCount: 200,  pixelRatio: 1 },
    },

    /**
     * 背景音乐：本地 mp3（music/ 目录）。开源版不带任何音乐文件，
     * 想放歌就把 mp3 放进 music/，再在下面的 songs 里加一行。
     * 初始曲子跟默认形状（圣诞树）走；换形时由 music.js 的 setMusicGroup() 切换。
     */
    /** 散开时粒子聚成的默认词语（客户在输入框里改字后用他写的）。 */
    textDefault: '想你',

    /** 飘落的文字雪：热梗 / emo / 句子，按主题随机出现。 */
    fallingPhrases: ['今天也要开心',
        '爱你哟',
        'emo了，抱抱',
        '你是最棒的',
        '心动预警',
        '好想你',
        '加油，打工人',
        '生活需要仪式感',
        '你笑起来真好看',
        '今天的月亮真圆',
        '想你想到失眠',
        '生活不止眼前的苟且，还有诗和远方',
        '愿你眼里有光，心里有爱',
        '世界那么大，我想去看看'],

    /** 放大粒子文字时能看到的小字 / 表情（只在散开模式显示）。 */
    wordSprites: ['❤️', '💕', '✨', '🌸', '🦋', '🌙', '爱', '开心', '加油', '想你'],

    /** 默认音乐。开源版不带音乐文件：把你自己的 mp3 放进 music/，在这里填名字和路径。 */
    music: {
        name: '',
        file: '',
    },
    /** 客户可选的歌曲（选歌下拉框）。空 = 没有自带音乐；加歌：在这里和 js/music.js 的 SONGS 里各加一行 { name, file }。 */
    // 划动/双点时飘出的词：圣诞页用圣诞词
    swipeWords: ['圣诞快乐', '平安喜乐', '好想你', '我爱你', '想你', '爱你', '平安', '幸福', '愿你眼里有光', '心里有爱', '心动', '念念不忘'],
    songs: [],

    /** 一键模板：客户选一个主题，文案/形状/歌一次配好，传照片就能用。 */
    templates: {
        friendship: { label: '友情', text: '愿你眼里有光，心里有爱', shape: 'person', song: '圣诞纯音乐', theme: 'pink', blessing: ['愿你被世界温柔以待', '所有的美好都如期而至', '想你的时候，就看看这些照片'] },
        love: { label: '爱情', text: '我爱你', shape: 'heart', song: '圣诞纯音乐', theme: 'pink', blessing: ['遇见你，是最美的意外', '愿我们的故事，永远有续集', '愿得一人心，白首不相离'] },
        family: { label: '亲情', text: '平安喜乐', shape: 'tree', song: '圣诞纯音乐', theme: 'pink', blessing: ['家是最温暖的地方', '愿你平安喜乐，岁岁无忧', '想家的时候，就看看这些照片'] },
        birthday: { label: '生日', text: '生日快乐', shape: 'bell', song: '圣诞纯音乐', theme: 'pink', blessing: ['愿你每一年都比上一年更闪亮', '所有的愿望都能实现', '愿你每年都如此刻，笑靥如花'] },
        christmas: { label: '圣诞', text: '圣诞快乐', shape: 'tree', song: '圣诞纯音乐', theme: 'pink', blessing: ['愿你眼里有光，心里有爱', '这个冬天，温暖常伴', '圣诞的雪，落在想你的人身上'] },
        beishang: { label: '逆流成河', text: '悲伤逆流成河', shape: 'river', song: '圣诞纯音乐', theme: 'despair', blessing: ['悲伤像一条河，逆流而上，淹没了整个青春', '愿你在悲伤的河里，也能找到一叶小舟', '青春是一场大雨，淋湿了所有来不及说的话'] },
        tianhe: { label: '牛郎织女', text: '鹊桥相会', shape: 'tianhe', song: '圣诞纯音乐', theme: 'gold', blessing: ['鹊桥相会，一年一度，愿你们的爱跨过天河', '牛郎织女隔河相望，爱却从未断过', '金风玉露一相逢，便胜却人间无数'] },
    },

    particles: {
        // count / dustCount / snowCount 由 applyQuality() 在启动时按设备填入
        treeHeight: 24,
        treeRadius: 8,
        moonRadius: 9,     // 满月球壳半径
        photoOrbit: 15,    // 照片环绕形状的球壳半径
    },

    render: {
        // pixelRatio 同样由 applyQuality() 填入
    },

    camera: {
        z: 50,
        minDistance: 15,
        maxDistance: 120,
    },

    photos: {
        maxCount: 120,           // 上限，防止选中一个上千张的文件夹后显存爆掉
        placeholderCount: 5,     // 一张照片都加载不到时挂几张占位图
    },

    preload: {
        /**
         * 把照片放进 ./images/，再建一个 images/manifest.json 列出文件名即可自动加载。
         * 参考 images/manifest.example.json。没有这个文件就静默跳过 —— 不会产生 404 刷屏。
         */
        manifest: './images/manifest.json',

        // 本页不拉任何外链图片：manifest 为空时直接用本地生成的占位图兜底
        fallbackImages: [],
    },

    gestures: {
        fistExtensionRatio: 1.5,   // 低于此值判定为握拳
        openExtensionRatio: 1.7,   // 高于此值判定为张开
        pinchRatio: 0.35,          // 低于此值判定为捏合
        minHandSize: 0.02,         // 手太小（太远）时忽略，避免抖动
    },
};

/** 运行时状态，模块之间共享读写。 */
export const STATE = {
    mode: 'SHAPE',                 // SHAPE | SCATTER | FOCUS
    scatterAsText: false,          // 散开方式：false=一粒粒（原版），true=粒子拼成字
    textGatherAt: 0,               // 最近一次开始聚字的时间（毫秒），前 1 秒加速贴字
    purePlay: false,               // 纯玩版：不收集、不出惊喜、不弹分享，一直玩
    gatherStartAt: 0,              // 慢聚合开始的时间（clock 秒）；粒子按各自 delay staggered 到位
    isDrawing: false,              // 画形状模式：拖动是在画画，不转镜头也不切
    shape: 'tree',                 // 当前形状：tree | moon | heart | star | goldmoon | gift | snowman | bell
    theme: 'pink',                 // 主题：默认粉色（视频里的粉树 + 爱心 + 螺旋光带），客户能切回金色
    focusTarget: null,
    blessing: null,               // 当前模板的祝福语（行数组）；没选模板就用默认三行
    isMelancholy: false,           // 忧郁蓝状态：散开成「I miss you, Do you know?」时为 true，球要留几个聚合回来
    hand: { detected: false, x: 0, y: 0 },
    rotation: { x: 0, y: 0 },
    moonPhase: 1, // 月亮盈亏：0=弯月（细月牙），1=满月；选月亮时从 0 慢慢长到 1
    userControllingCamera: false,  // 鼠标拖拽期间暂停自转
    paused: false,  // 点开大图时暂停自转，方便看照片
};

/**
 * 按设备能力挑一档画质，并把结果写回 CONFIG.particles。
 *
 * 判断依据有意保守：手机上跑满 1500 个装饰物 + 2000 粒金尘 + Bloom 会直接掉到
 * 十几帧，宁可少一点也要保证顺滑 —— 卡顿比粒子少更劝退。
 * 想强制某一档可以加 URL 参数：?quality=high|medium|low
 */
export function applyQuality() {
    const forced = new URLSearchParams(location.search).get('quality');
    // 必须用 hasOwnProperty：CONFIG.quality 是普通对象字面量，?quality=toString
    // 之类会顺着原型链取到函数，通过真值判断后解构出一堆 undefined，
    // 最终 setPixelRatio(NaN) 把画布尺寸变成 0，用户看到的是一片空白。
    const valid = forced !== null && Object.prototype.hasOwnProperty.call(CONFIG.quality, forced);
    const tier = valid ? forced : detectTier();

    const { count, dustCount, snowCount, pixelRatio } = CONFIG.quality[tier];
    Object.assign(CONFIG.particles, { count, dustCount, snowCount });
    Object.assign(CONFIG.render, { pixelRatio });
    CONFIG.activeQuality = tier;

    return tier;
}

function detectTier() {
    // 粗略指针 = 触摸屏，基本等同于手机 / 平板
    const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    const narrow = Math.min(window.innerWidth, window.innerHeight) < 500;

    if (isTouch && (narrow || cores <= 4)) return 'low';
    if (isTouch || cores <= 4) return 'medium';
    return 'high';
}

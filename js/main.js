/**
 * 入口：按顺序搭好场景，先跑起渲染循环，再去后台加载手势模型。
 */
import * as THREE from 'three';
import { CONFIG, STATE, applyQuality } from './config.js';
import { initScene, composer, controls, mainGroup, clock, renderer, camera, recenterCamera } from './scene.js';
import { createShapeParticles, createTangyuan, createActionItems, createBowl, createDust, createStars, createTextStars, updateStar, updateTextStars, updateHeart, updateTangyuan, updateActionItems, updateBowl, updateSpiral, setShape, setTheme, driftMoonClouds } from './shapes.js';
import { createSnow, updateSnow } from './snow.js';
import { initFallingText } from './fallingText.js';
import { initWordSprites } from './particle.js';
import { initPhotos, loadInitialPhotos } from './photos.js';
import { updateParticles } from './particle.js';
import { initGestures, startCamera, stopCamera, hideWebcamWrapper, switchCamera, currentFacingMode } from './gestures.js';
import { initBursts, updateBursts, spawnBurstCluster } from './burst.js';
import { initSlice, updateSlice, restoreBackground } from './slice.js';
import { initUI, hideLoader, setStatus, applyShareParams, showLightbox, applyTemplate, syncCollectTray } from './ui.js';
import { initDemo, isDemoMode, updateDemo } from './demo.js';
import { startMusic, duckMusic } from './music.js';
import { particleSystem } from './particle.js';

function boot() {
    // 兜底：10 秒后无论如何去掉加载画面
    setTimeout(() => { try { hideLoader(); } catch (e) {} }, 10000);
    try {
        bootInner();
    } catch (err) {
        console.error('[tree] 启动失败', err);
        try { setStatus('启动失败 · 请刷新页面重试'); } catch (e) {}
        try { hideLoader(); } catch (e) {}
        const msg = 'BOOT ERROR: ' + (err && err.message ? err.message : err) + ' @ ' + (err && err.stack ? (err.stack.split('\n')[1] || '').trim() : '');
        if (window.__showErr) window.__showErr(msg);
        document.title = 'ERR: ' + msg.slice(0, 80);
        const el = document.getElementById('status-info');
        if (el) el.textContent = msg;
    }
}

function bootInner() {
    const tier = applyQuality();
    console.info(
        `[shapes] 画质档位：${tier}（装饰物 ${CONFIG.particles.count} / 金尘 ${CONFIG.particles.dustCount} / 雪花 ${CONFIG.particles.snowCount}）` +
        ' · 可用 ?quality=high|medium|low 强制指定'
    );

    // 要在 initUI 之前确定，否则首次引导会盖在演示画面上
    initDemo(pickRandomPhoto);

    initScene();
    initBursts();
    initFallingText();
    initWordSprites();
    wireBursts();
    createShapeParticles();
    createTangyuan();
    createActionItems(); // 玩法球/物：金球散成字、冰蓝物撒开、粉球聚成形
    createBowl(); // 雪花碗：只在冬至/月亮形状时显示，树形默认藏着
    createDust();
    createStars(); // 背景浅蓝星星
    createTextStars(); // 散开成字时文字周围的金星星衬托
    createSnow();
    initPhotos();
    initUI();
    initSlice();
    wireCameraSwitch();

    // 首屏自动套模板：不是分享链接打开时，直接套圣诞模板（字/形状/歌/祝福都配好），客户不用先填表单，划几下就能玩
    if (!new URLSearchParams(location.search).get('share')) {
        applyTemplate('christmas');
    }

    // 初始形状：上色 + 顶饰 + 音乐分组一次到位
    setShape(STATE.shape);
    setTheme(STATE.theme); // 主题初始化一次：汤圆配色、散开文字色、螺旋光带都跟着默认主题走

    // 关键：先让画面动起来再做别的。
    // 旧版本要 await 完 MediaPipe 才调 animate()，模型下载失败就是一片永久黑屏。
    animate();
    hideLoader();

    // 树聚好就放一簇烟花庆祝：不然烟花只靠双击/摇一摇/切照片触发，客户不点就永远看不到
    setTimeout(() => {
        if (STATE.mode === 'SHAPE' && !STATE.paused) {
            spawnBurstCluster(window.innerWidth / 2, window.innerHeight * 0.35, 5);
        }
    }, 13500);

    // 手机黑屏兜底：切照片会把 3D 画布藏起来，大图关掉时才恢复。
    // 微信里点黑底/划掉/双击等关大图路径可能走丢，画布就一直藏着 = 黑屏。
    // 每 2 秒检查一次：大图已关但画布还藏着，就强制把背景和音乐恢复回来。
    setInterval(() => {
        try {
            const box = document.getElementById('lightbox');
            const lbClosed = !box || box.hidden;
            if (lbClosed && mainGroup && !mainGroup.visible) {
                console.warn('[main] canvas stuck hidden, forcing restore');
                restoreBackground();
            }
        } catch (e) { /* 看门狗自己不报错 */ }
    }, 2000);

    // 开场不再自动播：客户要的是随时能玩的效果，不是进页面就放一遍视频。
    // 螺旋光带、视频开场都改成按钮触发（面板里的按钮 + 右上角常驻按钮）。
    const params = new URLSearchParams(location.search);
    const shareCode = params.get('share');
    if (shareCode) {
        // 分享链接打开：不加载默认示例图，等 applyShareParams 拉分享的照片
        applyShareParams(shareCode);
    } else {
        loadInitialPhotos().then(() => syncCollectTray()).catch(() => {});
    }

    if (isDemoMode()) return;

    // 摄像头默认关闭：不加载模型、不请求权限，等客户点「开启摄像头」。
    setStatus('摄像头未开启 · 点「开启摄像头」试试手势');
    hideWebcamWrapper();
    wireCameraToggle();
    wireMusicAutoStart();
}

let gesturesReady = false;
let cameraOn = false;

/** 摄像头开关：默认关闭；第一次点才加载模型并打开（默认后置）。 */
function wireCameraToggle() {
    const btn = document.getElementById('camera-btn');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        if (cameraOn) {
            stopCamera();
            cameraOn = false;
            btn.textContent = '📷 开启摄像头';
            duckMusic(false); // 关摄像头，音乐恢复正常音量
            return;
        }
        btn.disabled = true;
        btn.textContent = '正在开启…';
        if (!gesturesReady) {
            gesturesReady = await initGestures();
            if (!gesturesReady) {
                btn.disabled = false;
                btn.textContent = '📷 开启摄像头';
                return;
            }
        } else if (!(await startCamera())) {
            setStatus('摄像头不可用 · 鼠标仍可操作');
            btn.disabled = false;
            btn.textContent = '📷 开启摄像头';
            return;
        }
        cameraOn = true;
        btn.disabled = false;
        btn.textContent = '📷 关闭摄像头';
        duckMusic(true); // 开摄像头，音乐自动调小，方便听手势提示
    });
}

/** 客户第一次点页面就开始放音乐（浏览器只允许用户操作后播放有声内容）。 */
function wireMusicAutoStart() {
    document.addEventListener('pointerdown', (e) => {
        // 点音乐按钮本身时别自动开，让按钮自己的开关接管；
        // 否则一次点击会先自动开、再被开关关掉，音乐永远出不来。
        if (e.target.closest && e.target.closest('#music-btn')) return;
        startMusic();
    }, { once: true });
}

/** 点一下画面：点中照片 → 看大图；点中空白 → 放烟花（轻点才触发，拖拽不触发）。 */
function wireBursts() {
    let downX = 0, downY = 0;
    renderer.domElement.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
    renderer.domElement.addEventListener('pointerup', (e) => {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 6) return;
        const canvas = pickPhoto(e.clientX, e.clientY);
        if (canvas) { showLightbox(canvas); return; }
        // 点空白处不再放烟花：只有划过才切西瓜，点一下不闪
    });
}

/** 从点击处射线检测照片（PHOTO 粒子组），返回它的大图画布。 */
function pickPhoto(clientX, clientY) {
    const ndc = new THREE.Vector2(
        (clientX / window.innerWidth) * 2 - 1,
        -(clientY / window.innerHeight) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const groups = particleSystem.filter((p) => p.type === 'PHOTO').map((p) => p.mesh);
    const hits = ray.intersectObjects(groups, true);
    for (const hit of hits) {
        let obj = hit.object;
        while (obj) {
            if (obj.userData && obj.userData.photoCanvas) return obj.userData.photoCanvas;
            obj = obj.parent;
        }
    }
    return null;
}

/** 摄像头切换按钮：前置 / 后置，点一下换一个。 */
function wireCameraSwitch() {
    const btn = document.getElementById('cam-switch');
    if (!btn) return;
    btn.addEventListener('click', async () => {
        btn.disabled = true;
        await switchCamera();
        btn.textContent =
            currentFacingMode() === 'user' ? '切换到后置摄像头' : '切换到前置摄像头';
        btn.disabled = false;
    });
}

/** 随机挑一张照片作为 FOCUS 目标。 */
function pickRandomPhoto() {
    const photos = particleSystem.filter((p) => p.type === 'PHOTO');
    return photos.length ? photos[Math.floor(Math.random() * photos.length)].mesh : null;
}

function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.1); // 切回标签页时 dt 会很大，钳一下防止粒子瞬移

    updateDemo(dt, pickRandomPhoto);
    updateRotation(dt);

    // 必须在 updateParticles 之前刷新：FOCUS 模式要把世界坐标换算回 mainGroup
    // 的局部坐标，而 matrixWorld 默认要等到 render() 才更新 —— 那样用的就是上一帧
    // 的朝向，被选中的照片在树旋转时会跟着飘而不是钉在镜头前。
    mainGroup.updateMatrixWorld(true);

    updateParticles(dt, STATE.mode, STATE.focusTarget);
    driftMoonClouds(dt); // 彩云追月：云丝慢慢绕着月亮转
    updateSlice(dt);
    updateSnow(dt);
    updateBursts(dt);
    updateStar();
    updateTextStars(); // 散开文字周围的星星闪烁
    updateHeart();
    updateSpiral();
    updateTangyuan(dt);
    updateActionItems(dt);
    updateBowl(dt); // 月亮形状时碗淡入，散开/切走时淡出

    controls.update();
    composer.render();
}

/** 手势散开时由手的位置驱动旋转，否则缓慢自转。 */
function updateRotation(dt) {
    if (STATE.paused) return;  // 看大图时定住
    if (STATE.mode === 'SCATTER' && !STATE.hand.detected) {
        // 散开成字时每帧强制正面：只靠 setMode 里锁一次不够，
        // 实测拖动仍能把字斜成对角线（controls.enabled 没拦住）。
        // 这里每帧把整组转角和相机都钉回正面，字永远水平可读；
        // 手势旋转时除外（手在动就是客户自己在转，留给手势分支）。
        STATE.rotation.y = 0;
        STATE.rotation.x = 0;
        if (controls) controls.enabled = false;
        recenterCamera();
        mainGroup.rotation.y = 0;
        mainGroup.rotation.x = 0;
        return;
    }
    if (STATE.mode === 'SCATTER' && STATE.hand.detected) {
        const targetY = STATE.hand.x * Math.PI * 0.9;
        const targetX = STATE.hand.y * Math.PI * 0.25;
        STATE.rotation.y += (targetY - STATE.rotation.y) * 3.0 * dt;
        STATE.rotation.x += (targetX - STATE.rotation.x) * 3.0 * dt;
    } else if (!STATE.userControllingCamera) {
        const spin = STATE.mode === 'SHAPE' ? 0.1 : 0;
        STATE.rotation.y += spin * dt;
        if (STATE.mode === 'SHAPE') {
            STATE.rotation.x += (0 - STATE.rotation.x) * 2.0 * dt;
        }
        // 散开成字时，松手后整组快速转回正对镜头，字默认就是正面对着客户的
        if (STATE.mode === 'SCATTER') {
            STATE.rotation.y += (0 - STATE.rotation.y) * 4.0 * dt;
            STATE.rotation.x += (0 - STATE.rotation.x) * 4.0 * dt;
        }
    }

    mainGroup.rotation.y = STATE.rotation.y;
    mainGroup.rotation.x = STATE.rotation.x;
}

boot();

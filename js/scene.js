/**
 * Three.js 场景搭建：渲染器、相机、灯光、环境贴图、Bloom 后期、鼠标轨道控制。
 *
 * 这里导出的 scene / camera / mainGroup 等是 ES Module 的 live binding，
 * 其他模块 import 后拿到的始终是 initScene() 赋值之后的实例。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CONFIG, STATE } from './config.js';

export let scene;
export let camera;
export let renderer;
export let composer;
export let controls;
/** 整棵树（装饰物 + 金尘 + 照片）都挂在这个 group 上，方便整体旋转。 */
export let mainGroup;

export const clock = new THREE.Clock();

/** 切到照片时把 3D 场景整个藏起来（背景全清），恢复照片时再放出来。 */
export function setSceneVisible(v) {
    // 别再用 canvas display:none 藏场景：浏览器会趁机回收 WebGL 上下文，
    // 切照片关掉大图后画布回来还是黑的，只有重载才好。改藏 mainGroup，
    // 画布一直显示、一直渲染（只剩深色背景 + 飘雪），上下文不会丢。
    if (mainGroup) mainGroup.visible = v;
}

export function initScene() {
    const container = document.getElementById('canvas-container');

    scene = new THREE.Scene();
    scene.background = new THREE.Color(CONFIG.colors.bg);
    scene.fog = new THREE.FogExp2(CONFIG.colors.fog, 0.015);

    camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 1000);
    fitCameraToAspect();  // 手机竖屏把相机拉远，整棵树才能完整放进画面
    lastAspect = camera.aspect;
    camera.position.set(0, 2, fitCameraZ);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.render.pixelRatio));
    renderer.toneMapping = THREE.ReinhardToneMapping;
    renderer.toneMappingExposure = 2.2;
    // 手机/微信里 WebGL 上下文可能被系统回收（切后台、内存紧张），丢了就黑屏。
    // preventDefault 让 Three.js 保留恢复能力，恢复后强制重设尺寸再渲染。
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        console.warn('[scene] WebGL context lost');
    }, false);
    renderer.domElement.addEventListener('webglcontextrestored', () => {
        console.info('[scene] WebGL context restored');
        renderer.setSize(window.innerWidth, window.innerHeight);
    }, false);
    // 切一切：照片切成两半用裁剪面实现，需要开局部裁剪
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    mainGroup = new THREE.Group();
    scene.add(mainGroup);

    setupEnvironment();
    setupLights();
    setupControls();
    setupPostProcessing();

    window.addEventListener('resize', onResize);
}

function setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
}

function setupLights() {
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));

    const innerLight = new THREE.PointLight(0xffaa00, 1.5, 20);
    innerLight.position.set(0, 5, 0);
    mainGroup.add(innerLight);

    const spotGold = new THREE.SpotLight(0xffcc66, 1200);
    spotGold.position.set(30, 40, 40);
    spotGold.angle = 0.5;
    spotGold.penumbra = 0.5;
    scene.add(spotGold);

    // 蓝色背光，营造月光感
    const spotBlue = new THREE.SpotLight(0x6688ff, 800);
    spotBlue.position.set(-30, 20, -30);
    scene.add(spotBlue);

    const fill = new THREE.DirectionalLight(0xffeebb, 0.8);
    fill.position.set(0, 0, 50);
    scene.add(fill);
}

/**
 * 鼠标 / 触摸控制。
 * 之前的版本 import 了 OrbitControls 却从未实例化，所以没有摄像头时整个项目是不能交互的。
 */
function setupControls() {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.screenSpacePanning = true; // 双指拖动上下左右移动整棵树
    controls.minDistance = CONFIG.camera.minDistance;
    controls.maxDistance = CONFIG.camera.maxDistance;
    controls.target.set(0, 2, 0);

    // 用户拖拽时暂停树的自转，松手后恢复，避免两种旋转叠加导致晕眩。
    controls.addEventListener('start', () => { STATE.userControllingCamera = true; });
    controls.addEventListener('end', () => { STATE.userControllingCamera = false; });

    controls.update();
}

let bloomPass = null;

/** 闪光滑杆用：0 很暗，1 最亮。 */
export function setBloomStrength(v) {
    if (bloomPass) bloomPass.strength = Math.max(0.02, Math.min(1.0, v));
}

function setupPostProcessing() {
    // Bloom 在所有档位都保留：这套「香槟金辉光」是项目的整个视觉基调，
    // 关掉之后画面会立刻发灰发平。它的开销主要跟分辨率走，
    // 所以低配档是靠降 pixelRatio 和粒子数来省，而不是砍掉辉光。
    bloomPass = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        1.5, 0.4, 0.85
    );
    bloomPass.threshold = 0.65;
    bloomPass.strength = 0.7; // 默认更亮：视频里的粉树是发光的，辉光要够才像
    bloomPass.radius = 0.4;

    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloomPass);
}

/** 手机竖屏视野窄，相机拉远才能装下整棵树；横屏/桌面保持默认距离。 */
let fitCameraZ = CONFIG.camera.z;
function fitCameraToAspect() {
    const aspect = window.innerWidth / window.innerHeight;
    // 手机竖屏：相机拉远的倍数跟着宽高比走，不封顶（窄屏要拉得更远整棵树才进得去）
    fitCameraZ = aspect >= 1 ? CONFIG.camera.z : CONFIG.camera.z / aspect;
    // 雾跟着相机距离走：相机拉远了雾就变淡，不然手机上树会被雾吃掉看不见
    // （FogExp2 在深度 d 的可见度是 exp(-(density*d)^2)，桌面 z=50 时 density 0.015 正好，拉远要等比减淡）
    if (scene && scene.fog) scene.fog.density = 0.015 * (CONFIG.camera.z / fitCameraZ);
}
/** 居中：把相机和视角目标复位到正中间（树被拖偏了点一下就回来）。 */
export function recenterCamera() {
    fitCameraToAspect();
    camera.position.set(0, 2, fitCameraZ);
    if (controls) {
        controls.target.set(0, 2, 0);
        controls.update(); // 同步 OrbitControls 内部球面状态，否则下次 update 会把相机拉回旧角度
    }
}

// 散开成字时彻底锁死相机（旋转/平移/缩放全禁），字才永远正对、水平；
// 只锁 enableRotate 不够：ui.js 直接 import 的 controls 可能拿不到实例，
// 而且 recenterCamera 不调 update 时 OrbitControls 会把相机拉回旧角度。
export function setCameraControlsEnabled(enabled) {
    if (controls) controls.enabled = enabled;
}

let lastAspect = 0;
function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    // 手机上地址栏收起/弹出、键盘出现都会触发 resize，只改高度不改宽高比时别动相机，
    // 否则散开的文字和整棵树会跟着跳。只有宽高比真的变了（比如转屏）才重新拉远 + 居中。
    if (Math.abs(camera.aspect - lastAspect) > 0.03) {
        lastAspect = camera.aspect;
        recenterCamera();
    }
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
}

/**
 * 界面：加载遮罩、上传按钮、首次引导、保存图片、快捷键、状态条。
 */
import { CONFIG, STATE } from './config.js';
import { setFallingVisible } from './fallingText.js';
import { setDustAmount, setShape, randomShape, SHAPES , setEngravedWord, setOrnamentTextMode, setTextColor, setTheme, refreshSpiral, currentTheme, setParticleColor, clearParticleColor, setTextDotMode, setTextStarsVisible, setParticleSnowflake, isParticleSnowflake } from './shapes.js';
import { beginGather, delayByHeight } from './particle.js';
import { initDraw, setDrawMode, isDrawMode } from './draw.js';
import { toggleMusic, populateSongSelect, toggleMute , toggleGlobalMute, selectSong, getCurrentSong, setVolume, playClip, nextSong, addCustomSong, toggleSfx, getCompleteClip, getSfxSetting, setSfxSetting, previewClip, getSliceClip, getHeartClip, restartCurrentSong } from './music.js';
import { handleImageUpload, setPhotoCaption, getSharePhotos, loadSharedPhotos, loadInitialPhotos, addTextCard, clearAllPhotos, removePhoto, photoCount, getPhotoCanvases } from './photos.js';
import { setScatterText, setGoldTextVisible, particleSystem } from './particle.js';
import { saveImage, generatePoster, downloadPoster } from './capture.js';
import { isDemoMode } from './demo.js';
import { spawnBurst } from './burst.js';
import { restorePhotos, restoreBackground, getModeBeforePhotoCut, clearModeBeforePhotoCut, shakeTree, randomScatterPhrase, collectPhotoGroup } from './slice.js';
import { startFreeRecording, startAutoRecording, pauseRecording, resumeRecording, isRecording, isPaused, stopRecording, isWatermarkOn, setWatermarkOn } from './record.js';
import { recenterCamera, setCameraControlsEnabled } from './scene.js';
import { PRESETS, randomPreset } from './presets.js';

const SEEN_KEY = 'grand-luxury-tree:onboarded';

let statusEl = null;
let debugEl = null;
let onboardingEl = null;

let uiLayerEl = null;
let uiToggleEl = null;
let controlsCollapsed = false;
let autoHideTimer = null;
const AUTO_HIDE_MS = 10000;

function resetAutoHide() {
    // 向导删了，面板常驻：客户一打开就看到全部选择，不再 10 秒自动藏起来；
    // 想收起就点右上角「收起」，手动控制。
    clearTimeout(autoHideTimer);
    if (!uiLayerEl) return;
    uiLayerEl.classList.remove('auto-hidden');
}

function onUserActivity(e) {
    if (controlsCollapsed) return;
    // 拖拽旋转时不反复唤醒面板，松手（pointerup）再计时
    if (e.type === 'mousemove' && e.buttons !== 0) return;
    resetAutoHide();
}

function toggleControls() {
    controlsCollapsed = !controlsCollapsed;
    uiLayerEl.classList.toggle('collapsed', controlsCollapsed);
    uiToggleEl.textContent = controlsCollapsed ? '展开配置 \u203a' : '收起 \u2039';
    if (controlsCollapsed) {
        clearTimeout(autoHideTimer);
        uiLayerEl.classList.remove('auto-hidden');
    } else {
        resetAutoHide();
    }
}

export function initUI() {
    statusEl = document.getElementById('status-info');
    debugEl = document.getElementById('debug-info');
    onboardingEl = document.getElementById('onboarding');

    document.getElementById('file-input').addEventListener('change', handleImageUpload);
    document.getElementById('folder-input').addEventListener('change', handleImageUpload);
    document.getElementById('add-textcard-btn').addEventListener('click', () => {
        const input = document.getElementById('textcard-input');
        const v = input ? input.value.trim() : '';
        if (!v) { setStatus('先写一句想对朋友说的话'); return; }
        if (addTextCard(v)) {
            input.value = '';
            setStatus('文字卡已添加到场景');
        } else {
            setStatus('卡片已满，先删掉一些照片再加');
        }
    });
    document.getElementById('save-btn').addEventListener('click', onSave);
    // 录视频：从头开始录——点一下先把场子恢复到开头（照片回来、收集归零、词归零、
    // 形状重新聚、歌从头放），再开始录，这样视频里从头到尾都有，前面不再丢
    const recBtn = document.getElementById('record-btn');
    if (recBtn) recBtn.addEventListener('click', () => {
        if (isRecording()) { stopRecording(); return; }
        resetForRecording();
        const ok = startFreeRecording(() => { setStatus('视频已下载 · 发给朋友就能看'); });
        if (ok) setStatus('正在录视频… 从头开始录，随便玩，点停止结束，点暂停可以分段录');
    });
    // 暂停/继续：分段录——暂停那段不进成片，继续就是下一段
    const recPauseBtn = document.getElementById('record-pause-btn');
    if (recPauseBtn) recPauseBtn.addEventListener('click', () => {
        if (!isRecording()) return;
        if (isPaused()) { resumeRecording(); setStatus('继续录…'); }
        else { pauseRecording(); setStatus('已暂停，点继续录下一段'); }
    });
    // 自动演示：35 秒分镜（聚形→散开成字→聚回来），录完自动下载
    const recAutoBtn = document.getElementById('record-auto-btn');
    if (recAutoBtn) recAutoBtn.addEventListener('click', () => {
        if (isRecording()) return;
        const ok = startAutoRecording(
            () => { const b = document.getElementById('gather-btn'); if (b) b.click(); },
            () => setMode('SCATTER'),
            () => { setStatus('视频已下载 · 发给朋友就能看'); }
        );
        if (ok) setStatus('正在录自动演示… 35 秒，聚形→散开→聚回来');
    });
    const collectAllBtn = document.getElementById('collect-all-btn');
    if (collectAllBtn) collectAllBtn.addEventListener('click', () => { collectAllPhotos(); });
    // 赞赏：藏在按钮后面没人点，改成分享成功、录完视频时自动弹出来
    initCollectTrayDrag();
    // 词句一键集齐：点一下，剩下的词全出来
    const collectAllWordsBtn = document.getElementById('collect-all-words-btn');
    if (collectAllWordsBtn) collectAllWordsBtn.addEventListener('click', () => { collectAllWords(); });
    // 词句集齐的汇总 + 深情对白：点「知道了」或点黑处关掉
    const wcOv = document.getElementById('word-complete-overlay');
    const wcClose = document.getElementById('word-complete-close');
    const closeWc = () => {
        if (wcOv) wcOv.hidden = true;
        // 词汇总关了，照片和词都齐了：这才出最终的「全部收集完成」
        if (pendingFinalSurprise) { pendingFinalSurprise = false; maybeShowFinalSurprise(); }
    };
    if (wcClose) wcClose.addEventListener('click', closeWc);
    if (wcOv) wcOv.addEventListener('click', (e) => { if (e.target === wcOv) closeWc(); });
    // 录像水印开关：客户可以选不要水印，状态记在本地；
    // 开关同时管网站上玩的时候左下角那个水印（#page-watermark），关了两个一起没
    const wmBtn = document.getElementById('watermark-btn');
    const pageWm = document.getElementById('page-watermark');
    const syncWmBtn = () => {
        if (wmBtn) wmBtn.textContent = isWatermarkOn() ? '水印：开' : '水印：关';
        if (pageWm) pageWm.hidden = !isWatermarkOn();
    };
    if (wmBtn) {
        syncWmBtn();
        wmBtn.addEventListener('click', () => { setWatermarkOn(!isWatermarkOn()); syncWmBtn(); });
    } else if (pageWm) {
        pageWm.hidden = !isWatermarkOn();
    }
    document.getElementById('poster-btn').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = '生成中…';
        const result = await generatePoster({ thumbs: getPhotoCanvases() });
        btn.disabled = false;
        btn.textContent = '生成海报';
        if (result) showPosterPreview(result);
        else setStatus('海报生成失败');
    });
    // 常驻海报按钮（面板隐藏时也能点，解决“点生成海报没反应”）
    document.getElementById('poster-fab').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = '生成中…';
        const result = await generatePoster({ thumbs: getPhotoCanvases() });
        btn.disabled = false;
        btn.textContent = '生成海报';
        if (result) showPosterPreview(result);
        else setStatus('海报生成失败');
    });
    // 海报预览浮层：点下载才保存，点黑底或关闭就收起
    document.getElementById('poster-download-btn').addEventListener('click', () => {
        if (currentPoster) { downloadPoster(currentPoster.url, currentPoster.filename); setStatus('海报已保存到本地'); }
    });
    document.getElementById('poster-close-btn').addEventListener('click', hidePosterPreview);
    document.getElementById('poster-preview-overlay').addEventListener('click', (e) => {
        if (e.target.id === 'poster-preview-overlay') hidePosterPreview();
    });
    document.getElementById('share-btn').addEventListener('click', onShare);
    document.getElementById('share-consent-cancel-btn').addEventListener('click', () => { document.getElementById('share-consent-overlay').hidden = true; });
    document.getElementById('share-consent-ok-btn').addEventListener('click', (e) => { document.getElementById('share-consent-overlay').hidden = true; doShare(e); });
    document.getElementById('share-consent-save-btn').addEventListener('click', async () => { await saveImage(); setStatus('贺卡已保存到相册'); });
    document.getElementById('lightbox-close').addEventListener('click', hideLightbox);
    document.getElementById('surprise-overlay').addEventListener('click', () => { clearTimeout(surpriseTimer); document.getElementById('surprise-overlay').hidden = true; showFriendMessage(); });
    document.getElementById('friend-copy-btn').addEventListener('click', async (e) => {
        const txt = document.getElementById('friend-message-text');
        const btn = e.currentTarget;
        const full = (txt ? txt.textContent : '') + '\n— ' + getSignature();
        try { await navigator.clipboard.writeText(full); btn.textContent = '已复制'; }
        catch { btn.textContent = '复制失败'; }
        setTimeout(() => { btn.textContent = '复制祝福'; }, 2000);
    });
    document.getElementById('friend-share-btn').addEventListener('click', (e) => {
        document.getElementById('friend-message-overlay').hidden = true;
        doShare(e);
    });
    document.getElementById('friend-poster-btn').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const replyInput = document.getElementById('friend-reply-input');
        const reply = replyInput ? replyInput.value.trim() : '';
        // 朋友玩之后的数据只存本地（localStorage），不上传服务器；同步到客户邮箱要等 SMTP 配好
        try {
            localStorage.setItem('langone_last_play', JSON.stringify({
                reply, collected: lastCollectedCount, total: lastCollectedTotal,
                playSeconds: lastPlaySeconds,
                caption: (document.getElementById('caption-input') || {}).value || '',
                sign: getSignature(), at: new Date().toISOString(),
            }));
        } catch { /* 隐私模式 localStorage 不可用也不影响生成海报 */ }
        btn.disabled = true;
        btn.textContent = '生成中…';
        const result = await generatePoster({ reply, collected: lastCollectedCount, total: lastCollectedTotal, playSeconds: lastPlaySeconds, thumbs: getPhotoCanvases() });
        btn.disabled = false;
        btn.textContent = '生成海报';
        if (result) { document.getElementById('friend-message-overlay').hidden = true; showPosterPreview(result); }
        else setStatus('海报生成失败');
    });
    document.getElementById('friend-again-btn').addEventListener('click', () => { document.getElementById('friend-message-overlay').hidden = true; restorePhotos(); });
    lbInitZoom();
    lbInitPanelDrag();
    document.getElementById('lightbox').addEventListener('click', (e) => { if (e.target.id === 'lightbox') hideLightbox(); });
    // 点黑底也能回来：切照片后背景是黑的，微信里大图万一没看清，点一下黑的地方就关掉大图、背景和音乐回来（兜底，免得卡在黑屏）
    document.addEventListener('pointerdown', (e) => {
        const box = document.getElementById('lightbox');
        if (!box || box.hidden) return;
        if (box.contains(e.target)) return;
        if (e.target.closest && e.target.closest('button, input, select, textarea, a')) return;
        hideLightbox();
    });
    document.getElementById('lightbox-prev').addEventListener('click', (e) => { e.stopPropagation(); lightboxIdx--; renderLightbox(); });
    document.getElementById('lightbox-next').addEventListener('click', (e) => { e.stopPropagation(); lightboxIdx++; renderLightbox(); });
    document.getElementById('help-btn').addEventListener('click', () => toggleOnboarding(true));
    document.getElementById('gather-btn').addEventListener('click', () => setMode('SHAPE'));
    document.getElementById('focus-btn').addEventListener('click', () => {
        // 看照片（FOCUS 模式）：随机挑一张照片飞到镜头前放大，其他照片缩小；再点换下一张
        setMode('FOCUS');
        const photos = particleSystem.filter((p) => p.type === 'PHOTO');
        STATE.focusTarget = photos.length
            ? photos[Math.floor(Math.random() * photos.length)].mesh
            : null;
        setStatus(photos.length ? '看照片 · 再点换下一张' : '还没有照片');
    });
    document.getElementById('restore-btn').addEventListener('click', () => { restorePhotos(); clearCollection(); setStatus('照片已恢复'); });
    document.getElementById('reset-btn').addEventListener('click', onResetAll);
    document.getElementById('quicksetup-btn').addEventListener('click', onQuickSetup);
    document.getElementById('next-song-btn').addEventListener('click', () => nextSong());
    document.getElementById('fullscreen-btn').addEventListener('click', () => {
        if (document.fullscreenElement) { document.exitFullscreen(); }
        else { document.documentElement.requestFullscreen().catch(() => {}); }
    });
    document.getElementById('recenter-btn').addEventListener('click', () => { recenterCamera(); setStatus('已居中'); });
    // 主题切换：粉色 → 金色 → 绝望（冷蓝灰）→ 流金 → 粉色…
    document.getElementById('theme-btn').addEventListener('click', (e) => {
        const order = ['pink', 'gold', 'despair', 'flowgold'];
        const next = order[(order.indexOf(currentTheme()) + 1) % order.length];
        const t = setTheme(next);
        const label = t === 'pink' ? '主题：粉色' : t === 'despair' ? '主题：绝望' : t === 'flowgold' ? '主题：流金' : '主题：金色';
        e.currentTarget.textContent = label;
        setStatus('已换成' + label.replace('主题：', '') + '主题');
    });
    // 粒子颜色：自选主色（盖过主题色），记到 localStorage，下次打开恢复
    const pcInput = document.getElementById('particle-color');
    // 粒子雪花开关：散开的粒子换成雪花形状，选择存在本机
    const SNOW_KEY = 'langone_particle_snowflake';
    const snowBtn = document.getElementById('particle-snowflake-btn');
    const applySnowBtn = () => { if (snowBtn) snowBtn.textContent = isParticleSnowflake() ? '粒子：雪花' : '粒子：圆点'; };
    try { if (localStorage.getItem(SNOW_KEY) === '1') setParticleSnowflake(true); } catch { /* ignore */ }
    applySnowBtn();
    if (snowBtn) snowBtn.addEventListener('click', () => {
        const next = !isParticleSnowflake();
        setParticleSnowflake(next);
        try { localStorage.setItem(SNOW_KEY, next ? '1' : '0'); } catch { /* ignore */ }
        applySnowBtn();
        setStatus(next ? '粒子换成雪花了' : '粒子换回圆点');
        resetAutoHide();
    });
    const pcReset = document.getElementById('particle-color-reset');
    const PC_KEY = 'langone_particle_color';
    const pcSaved = localStorage.getItem(PC_KEY);
    if (pcSaved) {
        if (pcInput) pcInput.value = pcSaved;
        setParticleColor(parseInt(pcSaved.slice(1), 16));
    }
    // 用 change（选好关闭取色器才生效）：input 每动一下就重聚一次太卡
    if (pcInput) pcInput.addEventListener('change', (e) => {
        const v = e.currentTarget.value;
        localStorage.setItem(PC_KEY, v);
        setParticleColor(parseInt(v.slice(1), 16));
    });
    if (pcReset) pcReset.addEventListener('click', () => {
        localStorage.removeItem(PC_KEY);
        clearParticleColor();
        const t = currentTheme();
        if (pcInput) pcInput.value = t === 'pink' ? '#ff8fb3' : t === 'despair' ? '#7aa5d2' : t === 'flowgold' ? '#ffd700' : '#ffd76a';
        setStatus('已恢复主题色');
    });
    // 选形：事件委托，点哪个形状就换成哪个；文案和祝福语也跟着形状走，卡片不再串味
    document.getElementById('shape-picker').addEventListener('click', (e) => {
        const btn = e.target.closest('.shape-btn');
        if (!btn) return;
        setShape(btn.dataset.shape);
        applyShapeText(btn.dataset.shape);
        resetAutoHide();
    });
    document.getElementById('random-shape-btn').addEventListener('click', () => {
        const id = randomShape();
        if (id) applyShapeText(id);
        resetAutoHide();
    });
    // 一键模板：事件委托，点哪个主题就套哪个
    document.getElementById('template-picker').addEventListener('click', (e) => {
        const btn = e.target.closest('.template-btn');
        if (!btn) return;
        applyTemplate(btn.dataset.template);
        resetAutoHide();
    });
    // 一键模板：事件委托，点哪个主题就套哪个
    document.getElementById('template-picker').addEventListener('click', (e) => {
        const btn = e.target.closest('.template-btn');
        if (!btn) return;
        applyTemplate(btn.dataset.template);
        resetAutoHide();
    });
    initDraw();
    document.getElementById('draw-btn').addEventListener('click', () => { setDrawMode(!isDrawMode()); resetAutoHide(); });
    document.getElementById('scatter-btn').addEventListener('click', () => { STATE.scatterAsText = false; setMode('SCATTER'); });
    const pureBtn = document.getElementById('pureplay-btn');
    if (pureBtn) pureBtn.addEventListener('click', () => {
        STATE.purePlay = !STATE.purePlay;
        pureBtn.classList.toggle('on', STATE.purePlay);
        pureBtn.textContent = STATE.purePlay ? '纯玩版·开' : '纯玩版';
        if (STATE.purePlay) {
            collectedSet.clear();
            pendingCollectSet.clear();
            const tray = document.getElementById('collect-tray');
            if (tray) tray.hidden = true;
            const list = document.getElementById('collect-list');
            if (list) list.innerHTML = '';
            setStatus('纯玩版：一直玩，不收集、不出惊喜');
        } else {
            setStatus('已退出纯玩版');
        }
    });
    const scatterTextBtn = document.getElementById('scatter-text-btn');
    if (scatterTextBtn) scatterTextBtn.addEventListener('click', () => { STATE.scatterAsText = true; setMode('SCATTER'); });
    document.getElementById('sparkle-range').addEventListener('input', (e) => {
        setDustAmount(e.target.value / 100);
        resetAutoHide();
    });
    document.getElementById('caption-input').addEventListener('input', (e) => {
        const v = e.target.value;
        // 隐藏彩蛋「隐藏的忧郁」：输入 miss you，自动跳出忧郁蓝的 I miss you, Do you know?
        if (v.trim().toLowerCase() === 'miss you') {
            triggerMelancholy();
        } else {
            STATE.isMelancholy = false; // 客户改了自己的字，退出忧郁状态
            setOrnamentTextMode(false); // 恢复原来的颜色，不变金
            setPhotoCaption(v);
            setScatterText(v);
            setEngravedWord(v);
        }
        resetAutoHide();
    });
    // 图片上的字跟着署名走：改署名，粒子拼的字、刻字、照片上的字都一起变（不用刷新页面）
    const applySign = () => {
        const v = (document.getElementById('sign-input') || {}).value.trim() || '我';
        setScatterText(v);
        setEngravedWord(v);
        setPhotoCaption(v);
        setStatus('署名已更新到图片：' + v);
    };
    document.getElementById('sign-input').addEventListener('input', (e) => {
        const v = e.target.value.trim() || '我';
        setScatterText(v);
        setEngravedWord(v);
        setPhotoCaption(v);
        resetAutoHide();
    });
    const applyBtn = document.getElementById('apply-sign-btn');
    if (applyBtn) applyBtn.addEventListener('click', () => { applySign(); resetAutoHide(); });
    document.getElementById('music-btn').addEventListener('click', toggleMusic);
    document.getElementById('mute-btn').addEventListener('click', toggleMute);
    const sfxBtn = document.getElementById('sfx-btn');
    if (sfxBtn) sfxBtn.addEventListener('click', () => {
        const on = toggleSfx();
        sfxBtn.textContent = on ? '音效：开' : '音效：关';
    });
    // 音效设置：客户自己选每个场合播什么，存在本地，下次打开还记得
    const sfxBind = (id, key) => {
        const sel = document.getElementById(id);
        if (!sel) return;
        sel.value = getSfxSetting(key);
        sel.addEventListener('change', () => {
            setSfxSetting(key, sel.value);
            // 试听：选了就马上放一遍，客户不用等到集齐才知道是什么声
            if (key === 'slice') previewClip(getSliceClip(0));
            else if (key === 'heart') previewClip(getHeartClip());
            else if (key === 'complete') previewClip(getCompleteClip(0));
        });
    };
    sfxBind('sfx-slice-select', 'slice');
    sfxBind('sfx-heart-select', 'heart');
    sfxBind('sfx-complete-select', 'complete');
    const volSlider = document.getElementById('volume-slider');
    if (volSlider) volSlider.addEventListener('input', (e) => setVolume(Number(e.target.value) / 100));
    showMusicToast();
    showCameraToast();
    populateSongSelect();
    // 摇一摇：点按钮摇树；手机上摇晃手机也摇（要先点一下页面授权动作感应）
    const shakeBtn = document.getElementById('shake-btn');
    if (shakeBtn) shakeBtn.addEventListener('click', shakeTree);
    let lastShakeAt = 0;
    window.addEventListener('devicemotion', (e) => {
        const a = e.accelerationIncludingGravity;
        if (!a) return;
        const mag = Math.abs(a.x || 0) + Math.abs(a.y || 0) + Math.abs(a.z || 0);
        const now = performance.now();
        if (mag > 45 && now - lastShakeAt > 1500) { lastShakeAt = now; shakeTree(); }
    });
    // 上传自己的音乐
    const upBtn = document.getElementById('upload-music-btn');
    const fileInput = document.getElementById('music-file-input');
    if (upBtn && fileInput) {
        upBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async () => {
            const f = fileInput.files && fileInput.files[0];
            if (!f) return;
            if (f.size > 8 * 1024 * 1024) { alert('音乐文件太大，请选 8MB 以内的'); fileInput.value = ''; return; }
            try {
                const name = await addCustomSong(f);
                upBtn.textContent = '音乐：' + name.replace('🎵 ', '');
            } catch (e) { alert('读不到这个音乐文件，换一个试试'); }
            fileInput.value = '';
        });
    }
    const capInput = document.getElementById('caption-input');
    if (capInput && !capInput.value) capInput.value = CONFIG.textDefault;
    document.getElementById('onboarding-close').addEventListener('click', () => toggleOnboarding(false));

    const controlsEl = document.querySelector('.controls-wrapper');
    if (controlsEl) {
        controlsEl.addEventListener('mouseenter', () => clearTimeout(autoHideTimer));
        controlsEl.addEventListener('mouseleave', resetAutoHide);
    }
    uiLayerEl = document.getElementById('ui-layer');
    uiToggleEl = document.getElementById('ui-toggle');
    uiToggleEl.addEventListener('click', toggleControls);
    // 一键静音：右上角，背景音乐 + 全部音效一起静掉，再点恢复
    const muteAllBtn = document.getElementById('mute-all-btn');
    if (muteAllBtn) muteAllBtn.addEventListener('click', () => {
        const muted = toggleGlobalMute();
        setStatus(muted ? '已静音（音乐 + 音效都关了）' : '声音恢复了');
        resetAutoHide();
    });
    bindSectionHelp();
    window.addEventListener('pointerdown', onUserActivity);
    window.addEventListener('pointerup', onUserActivity);
    window.addEventListener('mousemove', onUserActivity);

    window.addEventListener('keydown', onKeyDown);

    // 向导已删：直接进场景，面板常驻，所有选择一眼可见；首次引导只弹一次简单说明
    if (!isDemoMode() && !hasSeenOnboarding()) toggleOnboarding(true);
    renderPresets(currentTemplateKey);
    bindPresetRandomButtons();
    bindBulkAdd();
}

/* ---------- 预设词条（面板直选，不用进向导） ---------- */
let currentTemplateKey = 'christmas';
/* ---------- 词条收集：随机显示 5 个不重复，点选收集，集够就完成 ---------- */
const PICK_SHOW = 5;        // 一次随机显示几个词条
const BLESSING_TARGET = 3;  // 文案集够几句算完成
let pickedCaption = null;   // 已选的显示文字（单选）
let pickedBlessing = [];    // 已选的文案（多选，最多 3 句）
let tplDefaultCaption = ''; // 当前模板默认的显示文字（取消就回到它）
let tplDefaultBlessing = null; // 当前模板默认的文案（选空了就回到它）
let presetPools = { caption: [], blessing: [] }; // 当前模板可选的词条池
let presetCustom = { caption: new Set(), blessing: new Set() };

function shuffleArr(a) {
    const r = a.slice();
    for (let i = r.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
}
/** 随机取 n 个不重复：已选的永远在前面，剩下的随机补 */
function randomSubset(pool, n, mustInclude) {
    const inc = (mustInclude || []).filter((x) => pool.includes(x));
    const rest = shuffleArr(pool.filter((x) => !inc.includes(x)));
    return inc.concat(rest).slice(0, n);
}
/** 换一批用的取词：优先抽当前没显示的（点一次基本全是新词，不会看着像没换），不够再补显示过的。 */
let lastShownPresets = { caption: [], blessing: [] };
function nextPresetBatch(pool, n, mustInclude, kind) {
    const inc = (mustInclude || []).filter((x) => pool.includes(x));
    const shown = lastShownPresets[kind] || [];
    const unseen = shuffleArr(pool.filter((x) => !inc.includes(x) && !shown.includes(x)));
    const seen = shuffleArr(pool.filter((x) => !inc.includes(x) && shown.includes(x)));
    return inc.concat(unseen, seen).slice(0, n);
}
function renderPresets(key) {
    currentTemplateKey = key;
    const group = (PRESETS && PRESETS[key]) || PRESETS.general || { short: [], long: [] };
    // 爱情模板：这两句永远排最前面（词条是打乱的，不然 8 个里不一定轮到它俩）
    let shorts = (group.short || []).slice();
    if (key === 'love') {
        const pinned = ['念念不忘必有回响', '念念不忘必无回应'];
        shorts = [...pinned, ...shorts.filter((x) => !pinned.includes(x))];
    }
    const capPool = shorts.filter((x) => !getDeletedLines('caption').includes(x));
    const blessPool = (group.long || []).filter((x) => !getDeletedLines('blessing').includes(x));
    presetPools = { caption: capPool.concat(getCustomLines('caption')), blessing: blessPool.concat(getCustomLines('blessing')) };
    presetCustom = { caption: new Set(getCustomLines('caption')), blessing: new Set(getCustomLines('blessing')) };
    // 删掉的词条顺手把已选也清掉，别留一个不存在的
    if (pickedCaption && !presetPools.caption.includes(pickedCaption)) pickedCaption = null;
    pickedBlessing = pickedBlessing.filter((x) => presetPools.blessing.includes(x));
    // 客户自己加的词条全部排最前面（不占 5 条名额，永远看得见）；预设每次换一批优先抽没显示的
    const customCap = getCustomLines('caption').filter((x) => presetPools.caption.includes(x));
    const customBless = getCustomLines('blessing').filter((x) => presetPools.blessing.includes(x));
    const capMust = [];
    if (pickedCaption && capPool.includes(pickedCaption)) capMust.push(pickedCaption);
    if (key === 'love') {
        ['念念不忘必有回响', '念念不忘必无回应'].forEach((x) => { if (capPool.includes(x) && !capMust.includes(x)) capMust.push(x); });
    }
    const blessMust = pickedBlessing.filter((x) => blessPool.includes(x));
    const capShow = [...customCap];
    nextPresetBatch(capPool, PICK_SHOW, capMust, 'caption').forEach((x) => { if (!capShow.includes(x)) capShow.push(x); });
    const blessShow = [...customBless];
    nextPresetBatch(blessPool, PICK_SHOW, blessMust, 'blessing').forEach((x) => { if (!blessShow.includes(x)) blessShow.push(x); });
    lastShownPresets = { caption: capShow.filter((x) => capPool.includes(x)), blessing: blessShow.filter((x) => blessPool.includes(x)) };
    renderPresetChips('caption-presets', capShow, onPickCaption, 'caption');
    renderPresetChips('blessing-presets', blessShow, onPickBlessing, 'blessing');
    updatePickCount('caption');
    updatePickCount('blessing');
}
/** 显示文字：单选，再点一次就是取消，回到模板默认 */
function onPickCaption(line) {
    const input = document.getElementById('caption-input');
    if (pickedCaption === line) {
        pickedCaption = null;
        const def = tplDefaultCaption || '圣诞快乐';
        if (input) input.value = def;
        applyCaptionLine(def);
    } else {
        pickedCaption = line;
        if (input) input.value = line;
        applyCaptionLine(line);
    }
    renderPresets(currentTemplateKey);
    resetAutoHide();
}
function applyCaptionLine(line) {
    STATE.isMelancholy = false;
    setOrnamentTextMode(false);
    setPhotoCaption(line);
    setScatterText(line);
    setEngravedWord(line);
}
/** 显示的文案：多选，最多 3 句；选好的直接进海报的祝福语 */
function onPickBlessing(line) {
    const input = document.getElementById('textcard-input');
    const i = pickedBlessing.indexOf(line);
    if (i >= 0) {
        pickedBlessing.splice(i, 1);
    } else {
        if (pickedBlessing.length >= BLESSING_TARGET) {
            setStatus('文案已经集齐 ' + BLESSING_TARGET + ' 句了');
            return;
        }
        pickedBlessing.push(line);
    }
    if (input) input.value = pickedBlessing[pickedBlessing.length - 1] || '';
    STATE.blessing = pickedBlessing.length ? pickedBlessing.slice() : (tplDefaultBlessing || ['愿你被世界温柔以待', '所有的美好都如期而至', '想你的时候，就看看这些照片']);
    renderPresets(currentTemplateKey);
    resetAutoHide();
}
/** 计数：已选几个，集够了变绿打勾 */
function updatePickCount(kind) {
    const el = document.getElementById(kind === 'caption' ? 'caption-pick-count' : 'blessing-pick-count');
    if (!el) return;
    if (kind === 'caption') {
        const n = pickedCaption ? 1 : 0;
        el.textContent = n ? '已选 1 个 ✓' : '已选 0 个';
        el.classList.toggle('done', n === 1);
    } else {
        const n = pickedBlessing.length;
        el.textContent = n >= BLESSING_TARGET ? '已集齐 ' + n + ' / ' + BLESSING_TARGET + ' 个 ✓' : '已选 ' + n + ' / ' + BLESSING_TARGET + ' 个';
        el.classList.toggle('done', n >= BLESSING_TARGET);
    }
}
/** 换一批：重新随机显示 5 个，已选的不会丢 */
function shuffleChips(kind) {
    renderPresets(currentTemplateKey);
    resetAutoHide();
}
/** 一键集齐：随机抽满一套（显示文字 1 句，文案 3 句） */
function collectAll(kind) {
    if (kind === 'caption') {
        const pool = presetPools.caption;
        if (!pool.length) return;
        const line = pool[Math.floor(Math.random() * pool.length)];
        pickedCaption = line;
        const input = document.getElementById('caption-input');
        if (input) input.value = line;
        applyCaptionLine(line);
    } else {
        pickedBlessing = shuffleArr(presetPools.blessing).slice(0, BLESSING_TARGET);
        const input = document.getElementById('textcard-input');
        if (input) input.value = pickedBlessing[pickedBlessing.length - 1] || '';
        STATE.blessing = pickedBlessing.slice();
    }
    renderPresets(currentTemplateKey);
    setStatus(kind === 'caption' ? '显示文字已集齐' : '文案已集齐 ' + BLESSING_TARGET + ' 句');
    resetAutoHide();
}
function renderPresetChips(containerId, lines, onPick, kind) {
    const box = document.getElementById(containerId);
    if (!box) return;
    box.innerHTML = '';
    kind = kind || (containerId === 'caption-presets' ? 'caption' : 'blessing');
    const isPicked = (line) => kind === 'caption' ? pickedCaption === line : pickedBlessing.includes(line);
    // 内置/自定义都在词条池里，× 删按身份走不同的删除（只对当前模板生效）
    lines.forEach((line) => {
        const custom = !!(presetCustom[kind] && presetCustom[kind].has(line));
        const onRemove = custom ? () => removeCustomLine(kind, line) : () => deleteBuiltinLine(kind, line);
        box.appendChild(makePresetChip(line, onPick, custom, onRemove, isPicked(line)));
    });
}
/** 一个词条芯片；custom=true 时带 × 删除钮，点 × 只删词条不触发选用。 */
function makePresetChip(line, onPick, custom, onRemove, picked) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-chip' + (custom ? ' custom-chip' : '') + (picked ? ' picked' : '');
    b.textContent = line;
    if (picked) {
        const c = document.createElement('span');
        c.className = 'chip-check';
        c.textContent = ' ✓';
        b.appendChild(c);
    }
    if (onRemove) {
        const x = document.createElement('span');
        x.className = 'chip-del';
        x.textContent = '×';
        x.title = '删除这句';
        x.addEventListener('click', (e) => { e.stopPropagation(); onRemove(); });
        b.appendChild(x);
    }
    b.addEventListener('click', () => { onPick(line); resetAutoHide(); });
    return b;
}
/** 7、8 的词条收进模板里：每个模板自己一套自定义 + 自己一份删除记录，存在本机（刷新还在）。 */
function tplStoreKey(kind) { return 'langone_tpl_' + currentTemplateKey + '_' + kind; }
function tplDelKey(kind) { return 'langone_tpl_del_' + currentTemplateKey + '_' + kind; }
function readLines(key) {
    try {
        const v = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : [];
    } catch { return []; }
}
function writeLines(key, lines) {
    try { localStorage.setItem(key, JSON.stringify(lines)); } catch { /* 存不下就算了 */ }
}
/** 自定义词条（客户批量加的），一行一句，全模板共用：换模板也不丢。
 * 旧的按模板存的记录（langone_tpl_<模板>_<kind>）第一次读的时候并进来，之后只存全局。 */
const CUSTOM_KEY = (kind) => 'langone_custom_' + kind;
const ALL_TPL_KEYS = ['friendship', 'love', 'family', 'birthday', 'christmas', 'beishang', 'tianhe', 'general', 'dongzhi'];
function getCustomLines(kind) {
    const merged = [];
    const pushAll = (arr) => { (arr || []).forEach((x) => { if (x && !merged.includes(x)) merged.push(x); }); };
    pushAll(readLines(CUSTOM_KEY(kind)));
    ALL_TPL_KEYS.forEach((k) => pushAll(readLines('langone_tpl_' + k + '_' + kind)));
    return merged;
}
function saveCustomLines(kind, lines) {
    writeLines(CUSTOM_KEY(kind), lines);
}
function removeCustomLine(kind, line) {
    saveCustomLines(kind, getCustomLines(kind).filter((x) => x !== line));
    renderPresets(currentTemplateKey);
}
/** 本模板删掉的内置词条（点 × 藏起来，换模板不受影响）。 */
function getDeletedLines(kind) { return readLines(tplDelKey(kind)); }
function deleteBuiltinLine(kind, line) {
    const cur = getDeletedLines(kind);
    if (!cur.includes(line)) cur.push(line);
    writeLines(tplDelKey(kind), cur);
    renderPresets(currentTemplateKey);
}
/** 一键恢复：清掉本模板的自定义和删除记录，回到默认词条。 */
function resetTemplateLines(kind) {
    try { localStorage.removeItem(tplStoreKey(kind)); localStorage.removeItem(tplDelKey(kind)); } catch { /* ignore */ }
    if (kind === 'caption') {
        pickedCaption = null;
        applyCaptionLine(tplDefaultCaption || '圣诞快乐');
    } else {
        pickedBlessing = [];
        STATE.blessing = (tplDefaultBlessing || []).slice();
    }
    renderPresets(currentTemplateKey);
}
/** 批量添加：多行文本框里一行一句，去重、去空行，清空输入框后重渲染。 */
/** 批量添加改弹窗：点按钮跳个弹窗，里面多行输入，一行一句，确认才加上。 */
let bulkKind = 'caption';
function bindBulkAdd() {
    const modal = document.getElementById('bulk-modal');
    const input = document.getElementById('bulk-modal-input');
    const title = document.getElementById('bulk-modal-title');
    if (!modal || !input) return;
    const open = (kind, label) => {
        bulkKind = kind;
        if (title) title.textContent = '批量添加' + label;
        input.value = '';
        modal.hidden = false;
        input.focus();
    };
    const close = () => { modal.hidden = true; };
    const confirm = () => {
        const lines = input.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        if (lines.length) {
            const cur = getCustomLines(bulkKind);
            const merged = [...cur];
            lines.forEach((x) => { if (!merged.includes(x)) merged.push(x); });
            saveCustomLines(bulkKind, merged);
            renderPresets(currentTemplateKey);
        }
        close();
    };
    const capBtn = document.getElementById('caption-bulk-btn');
    if (capBtn) capBtn.addEventListener('click', () => open('caption', '短句'));
    const blessBtn = document.getElementById('blessing-bulk-btn');
    if (blessBtn) blessBtn.addEventListener('click', () => open('blessing', '祝福语'));
    const tplEditBtn = document.getElementById('template-edit-btn');
    const tplModal = document.getElementById('template-edit-modal');
    if (tplEditBtn && tplModal) {
        const openTpl = () => {
            const title = document.getElementById('template-edit-title');
            const names = { friendship: '友情', love: '爱情', family: '亲情', birthday: '生日', christmas: '圣诞', beishang: '逆流成河', tianhe: '牛郎织女', general: '通用', dongzhi: '冬至' };
            if (title) title.textContent = '编辑模板文字 · ' + (names[currentTemplateKey] || currentTemplateKey);
            renderPresets(currentTemplateKey);
            tplModal.hidden = false;
        };
        const closeTpl = () => { tplModal.hidden = true; };
        tplEditBtn.addEventListener('click', openTpl);
        const done = document.getElementById('template-edit-close');
        if (done) done.addEventListener('click', closeTpl);
        tplModal.addEventListener('click', (e) => { if (e.target === tplModal) closeTpl(); });
    }
    const capReset = document.getElementById('caption-reset-btn');
    if (capReset) capReset.addEventListener('click', () => { resetTemplateLines('caption'); setStatus('显示文字已恢复默认'); });
    const blessReset = document.getElementById('blessing-reset-btn');
    if (blessReset) blessReset.addEventListener('click', () => { resetTemplateLines('blessing'); setStatus('显示的文案已恢复默认'); });
    const cancel = document.getElementById('bulk-modal-cancel');
    if (cancel) cancel.addEventListener('click', close);
    const ok = document.getElementById('bulk-modal-confirm');
    if (ok) ok.addEventListener('click', confirm);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
}
function bindPresetRandomButtons() {
    const capShuffle = document.getElementById('caption-shuffle-btn');
    if (capShuffle) capShuffle.addEventListener('click', () => shuffleChips('caption'));
    const blessShuffle = document.getElementById('blessing-shuffle-btn');
    if (blessShuffle) blessShuffle.addEventListener('click', () => shuffleChips('blessing'));
    const capCollect = document.getElementById('caption-collect-btn');
    if (capCollect) capCollect.addEventListener('click', () => collectAll('caption'));
    const blessCollect = document.getElementById('blessing-collect-btn');
    if (blessCollect) blessCollect.addEventListener('click', () => collectAll('blessing'));
    const capBtn = document.getElementById('caption-random-btn');
    if (capBtn) capBtn.addEventListener('click', () => {
        const line = randomPreset(currentTemplateKey, 'short');
        if (!line) return;
        const input = document.getElementById('caption-input');
        if (input) input.value = line;
        STATE.isMelancholy = false;
        setOrnamentTextMode(false);
        setPhotoCaption(line);
        setScatterText(line);
        setEngravedWord(line);
        resetAutoHide();
    });
    const blessBtn = document.getElementById('blessing-random-btn');
    if (blessBtn) blessBtn.addEventListener('click', () => {
        const line = randomPreset(currentTemplateKey, 'long');
        if (!line) return;
        const input = document.getElementById('textcard-input');
        if (input) input.value = line;
        STATE.blessing = [line];
        resetAutoHide();
    });
}


/* ---------- 每节标题边上的“！”：点一下讲清楚这节是干嘛的、怎么设 ---------- */
const SECTION_HELP = {
    template: ['模板', '模板就是一套配好的贺卡：文字、形状、音乐、祝福都配好了。点一个模板，整页就换成它的样子。想改文字就点「编辑模板文字」，里面的词条可以点选、换一批、一键集齐。'],
    recipient: ['写给谁', '对方称呼会出现在朋友卡片和海报上（「给 XXX」），本人署名会印在海报右下角。填好点「更新到图片」，照片上的字就跟着换。称呼不限字数，署名最多 20 个字。'],
    shape: ['位置 · 形状和照片', '形状就是粒子聚成的样子：圣诞树、爱心、月亮、人像……点一个就换。传自己的照片（选照片 / 文件夹），照片会飘在场景里，划一下就能切开看大图。「随机换形」是随便换一个，「画形状」是自己画一个形状出来。'],
    music: ['音乐', '背景音乐：点歌名换歌，「下一首」切歌，也可以上传自己的音乐（不超过 8MB）。音量条调大小，喇叭是静音。音乐在第一次点页面后开始放。'],
    sfx: ['切片音乐', '切片音乐就是动手时的声音：切照片时唱哪句、集齐照片时放哪首、比心时响什么，下拉框里选。「音效：开 / 关」可以一键关掉所有音效（背景音乐不受影响）。悲伤的歌只有「逆流成河」模板能用。'],
    play: ['玩一玩', '玩一玩就是动手玩：聚成形是把粒子聚回形状，散开是散成一粒粒，散成字是散成你写的字。看照片是把照片飞到前面，摇一摇是抖一下加烟花。纯玩版是只玩不收集，不会弹出分享。'],
};
function bindSectionHelp() {
    const modal = document.getElementById('sec-help-modal');
    const title = document.getElementById('sec-help-title');
    const body = document.getElementById('sec-help-body');
    if (!modal || !title || !body) return;
    const close = () => { modal.hidden = true; };
    const closeBtn = document.getElementById('sec-help-close');
    if (closeBtn) closeBtn.addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.querySelectorAll('.sec-help-btn').forEach((b) => {
        b.addEventListener('click', (e) => {
            e.stopPropagation();
            const h = SECTION_HELP[b.dataset.help] || ['帮助', ''];
            title.textContent = h[0];
            body.textContent = h[1];
            modal.hidden = false;
            resetAutoHide();
        });
    });
}

/* ---------- 首次引导 ---------- */

function hasSeenOnboarding() {
    // 隐私模式下 localStorage 会直接抛异常，读不到就当没看过，无伤大雅
    try {
        return localStorage.getItem(SEEN_KEY) === '1';
    } catch {
        return false;
    }
}

function toggleOnboarding(show) {
    if (!onboardingEl) return;
    onboardingEl.hidden = !show;

    if (show) return;
    resetAutoHide();
    try {
        localStorage.setItem(SEEN_KEY, '1');
    } catch {
        // 存不下就算了，下次再弹一遍也不是什么大问题
    }
}


/* ---------- 形态切换按钮：不用键盘、不用摄像头，点一下就行 ---------- */

/** 隐藏彩蛋「隐藏的忧郁」：输入 miss you，粒子字自动变成忧郁蓝的 I miss you, Do you know? */
export function triggerMelancholy() {
    discoverWord('I miss you'); // 忧郁彩蛋也是 10 个发现词之一
    setTextColor(0xd6e8ff); // 忧郁蓝
    STATE.isMelancholy = true; // 忧郁状态：留几个球，客户切了能聚回来
    if (STATE.mode !== 'SCATTER') setMode('SCATTER');
    setScatterText('I miss you,\nDo you know?');
    setPhotoCaption('想你');
    setEngravedWord('想你');
    setStatus('隐藏的忧郁 · I miss you, Do you know?');
}

let scatterGatherTimer = null; // 散开后自动聚字的定时器（切模式/再点散开就取消）
/* ---------- 中间那句散开文字：不固定一句，隔几秒就随机跳一句 ---------- */
const SCATTER_ROTATE_MS = 5000; // 隔 5 秒换一句（字要 1 秒多才聚成形，太短了看不清）
let scatterRotateTimer = null;
function clearScatterRotate() {
    if (scatterRotateTimer) { clearTimeout(scatterRotateTimer); scatterRotateTimer = null; }
}
function scheduleScatterRotate() {
    clearScatterRotate();
    scatterRotateTimer = setTimeout(() => {
        scatterRotateTimer = null;
        // 只在散开成字时轮换：聚回形状、看照片、演示模式都不换
        if (STATE.mode !== 'SCATTER' || !STATE.scatterAsText || isDemoMode()) return;
        const cur = document.getElementById('caption-input');
        const curText = cur ? cur.value.trim() : '';
        const next = randomScatterPhrase(curText);
        if (cur) cur.value = next;
        STATE.textGatherAt = performance.now(); // 新字 1 秒内快速贴上去，别慢悠悠地飘
        try { setScatterText(next); } catch (e) { /* 散开字未初始化时跳过 */ }
        scheduleScatterRotate(); // 换完再约下一句
    }, SCATTER_ROTATE_MS);
}
export function setMode(mode) {
    // 演示模式接管了形态切换，按钮点下去也不掺和
    if (isDemoMode()) return;
    if (scatterGatherTimer) { clearTimeout(scatterGatherTimer); scatterGatherTimer = null; }
    clearScatterRotate(); // 换模式就停掉轮换，别在树形里偷偷换字
    STATE.mode = mode;
    setTextStarsVisible(mode === 'SCATTER'); // 散开成字时文字周围亮起金星星衬托
    setGoldTextVisible(mode === 'SCATTER'); // 金粉字只在散开时浮在粒子字上面，聚回形状就藏起来
    setTextDotMode(mode === 'SCATTER'); // 散开就换扁平发光小圆点（金粉/星星），一粒粒也不留立体彩色大球
    setOrnamentTextMode(mode === 'SCATTER'); // 散开就染成散开色（金粉），聚回形状再恢复形状色
    refreshSpiral(); // 光带跟着聚散走：散开就消失，聚回来又出现
    // 聚回形状时也是慢慢聚：粒子从下往上 staggered 回来，不是唰一下全到
    if (mode === 'SHAPE') beginGather(delayByHeight);
    STATE.focusTarget = null;
    // 散开成字：默认保留原来的图形和颜色，不统一变金（太闪）；
    // 只有输入 miss you 的彩蛋才变忧郁蓝
    setFallingVisible(true); // 飘落白字一直都在：散开时和主字一起慢慢出现，只用颜色区分（主字金、飘落白）
    if (mode === 'SCATTER') {
        // 散开成字时彻底锁死相机：客户一拖动视角，字就斜成对角线、字母散开看不清；
        // 锁住后字永远正对、水平，聚回形状时再解锁（上版只锁 enableRotate 没生效）
        setCameraControlsEnabled(false);
        // 字一散开就直接正对镜头，不慢慢转回来——划过之后客户要马上能看清字
        STATE.rotation.y = 0;
        STATE.rotation.x = 0;
        const input = document.getElementById('caption-input');
        const v = input ? input.value.trim() : '';
        if (v.toLowerCase() === 'miss you') {
            setTextColor(0xd6e8ff);
        } else {
            setOrnamentTextMode(false);
        }
        // 散开时把整组转回正对镜头 + 相机也拉回正面，文字才正对客户
        // （只转粒子组不够：客户拖动转过镜头后，字还是斜的 / 反的）
        STATE.rotation.y = 0;
        STATE.rotation.x = 0;
        recenterCamera();
        setScatterText(v || CONFIG.textDefault);
        // 散开成字时记一下时间，前 1 秒加速贴字（粒子快速飞回字形，附在字上）
        if (STATE.scatterAsText) STATE.textGatherAt = performance.now();
        // 字已经成形了：开始轮换，隔几秒随机跳一句
        if (STATE.scatterAsText) scheduleScatterRotate();
        // 一粒粒散开只是过渡：1.8 秒后自动快速聚成字（散开→聚字，字才是落点）
        if (!STATE.scatterAsText) {
            scatterGatherTimer = setTimeout(() => {
                scatterGatherTimer = null;
                if (STATE.mode !== 'SCATTER' || STATE.scatterAsText || isDemoMode()) return;
                const b = document.getElementById('scatter-text-btn');
                if (b) b.click();
            }, 1800);
        }
    } else {
        setCameraControlsEnabled(true); // 聚回形状恢复相机操作
        STATE.isMelancholy = false; // 聚回形状，忧郁状态解除，球全部回来
        setOrnamentTextMode(false); // 聚回形状时恢复原来的颜色
    }
}

/* ---------- 分享：生成链接，朋友打开就是你做的样子 ---------- */

function pageId() {
    return location.pathname.replace(/\//g, '') || 'dongzhi';
}

async function onShare(e) {
    // 客户测试完直接分享：一点就上传生成链接，不再弹确认框
    doShare(e);
}

/** 用户点了「同意并分享」后才真正上传照片生成链接。 */
async function doShare(e) {
    const btn = document.getElementById('share-btn');
    const origLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '分享中…';
    try {
        const photos = await getSharePhotos();
        const input = document.getElementById('caption-input');
        const text = input ? input.value.trim() : '';
        const shape = (typeof STATE !== 'undefined' && STATE.shape) ? STATE.shape : null;
        const recInput = document.getElementById('recipient-input');
        const recipient = recInput ? recInput.value.trim() : '';
        const res = await fetch('/api/share/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ page: pageId(), text: text || CONFIG.textDefault, shape, song: getCurrentSong(), recipient, photos }),
        });
        if (!res.ok) throw new Error('create failed: ' + res.status);
        const data = await res.json();
        try {
            await navigator.clipboard.writeText(data.url);
        } catch (err) {
            const ta = document.createElement('textarea');
            ta.value = data.url;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        btn.textContent = '已复制';
        setStatus(`分享链接已复制 · ${data.expires_in_days} 天后失效，发给朋友打开就能看到`);
        setTimeout(() => { btn.textContent = origLabel; btn.disabled = false; }, 2500);
    } catch (err) {
        // 开源版默认没有分享后端（/api/share/create）：降级为复制当前页面链接，
        // 朋友打开能看到同一页（照片需自行上传）。想接后端见 README「分享后端」。
        try { await navigator.clipboard.writeText(location.href); } catch (e2) {}
        btn.textContent = '已复制本页链接';
        setStatus('未配置分享后端 · 已复制本页链接（照片不会跟着走，想带照片分享请按 README 接后端）');
        setTimeout(() => { btn.textContent = origLabel; btn.disabled = false; }, 2500);
    }
}

/** 打开分享链接：还原文字、形状、照片，并告诉对方多久失效。 */
export async function applyShareParams(code) {
    // 朋友打开分享链接的时刻：用来算“朋友用了多久集齐”
    shareOpenedAt = Date.now();
    try {
        const res = await fetch(`/api/share/${encodeURIComponent(code)}`);
        if (!res.ok) throw new Error('share not found');
        const data = await res.json();
        const input = document.getElementById('caption-input');
        if (input) input.value = data.text || '';
        setPhotoCaption(data.text || '');
        setScatterText(data.text || '');
        setEngravedWord(data.text || '');
        if (data.shape && typeof setShape === 'function') setShape(data.shape);
        if (data.song) selectSong(data.song);
        // 对方称呼：后端现在还没存这个字段（发过去会被忽略），有就读，没有就空着
        if (data.recipient) { const ri = document.getElementById('recipient-input'); if (ri) ri.value = data.recipient; }
        if (data.photos && data.photos.length) {
            await loadSharedPhotos(data.photos);
            syncCollectTray();
        }
        setMode('SCATTER');
        showShareExpiry(data.expires_in_days, data.expires_at, data.song);
    } catch (err) {
        setStatus('这个分享已失效或不存在 · 显示默认内容');
        loadInitialPhotos();
    }
}

function showShareExpiry(days, expiresAt, song) {
    const note = document.getElementById('share-note');
    if (!note) return;
    let when = '';
    if (expiresAt) {
        const d = new Date(expiresAt);
        if (!isNaN(d)) when = `（${d.getMonth() + 1}月${d.getDate()}日）`;
    }
    const songPart = song ? ` · 音乐：《${song}》` : '';
    note.textContent = days > 0
        ? `好友分享 · ${days} 天后失效${when}，照片为压缩版${songPart}`
        : `好友分享 · 今天失效${when}，照片为压缩版${songPart}`;
    note.hidden = false;
}

/* ---------- 点照片看大图（图片墙） ---------- */
let lightboxIdx = 0;
function photoCanvases() {
    return particleSystem.filter((p) => p.type === 'PHOTO')
        .map((p) => (p.mesh && p.mesh.userData ? p.mesh.userData.photoCanvas : null))
        .filter(Boolean);
}
function renderLightbox() {
    const list = photoCanvases();
    if (!list.length) return;
    lightboxIdx = ((lightboxIdx % list.length) + list.length) % list.length;
    const img = document.getElementById('lightbox-img');
    if (img) img.src = list[lightboxIdx].toDataURL('image/jpeg', 0.92);
    lbReset();
    // 大图配上它那句专属的话：不管从哪点开（切、点场景里的照片、点收集角的小图），文字都跟着这张照片走
    showSweetLine(lightboxIdx);
}
/* ---------- 大图就地放大 + 拖动平移（不全屏） ---------- */
let lbScale = 1, lbTx = 0, lbTy = 0, lbDragging = false, lbStartX = 0, lbStartY = 0, lbStartTx = 0, lbStartTy = 0;
function lbApply() {
    const img = document.getElementById('lightbox-img');
    if (img) img.style.transform = `translate(${lbTx}px, ${lbTy}px) scale(${lbScale})`;
}
function lbReset() {
    lbScale = 1; lbTx = 0; lbTy = 0;
    lbApply();
}
function lbClamp() {
    const vp = document.getElementById('lightbox-viewport');
    const img = document.getElementById('lightbox-img');
    if (!vp || !img) return;
    // 1x 也能拖：至少能挪动半个面板，放大后按溢出量算
    const maxTx = Math.max(vp.clientWidth / 2, (img.offsetWidth * lbScale - vp.clientWidth) / 2);
    const maxTy = Math.max(vp.clientHeight / 2, (img.offsetHeight * lbScale - vp.clientHeight) / 2);
    lbTx = Math.max(-maxTx, Math.min(maxTx, lbTx));
    lbTy = Math.max(-maxTy, Math.min(maxTy, lbTy));
}
function lbInitZoom() {
    const vp = document.getElementById('lightbox-viewport');
    const img = document.getElementById('lightbox-img');
    if (!vp || !img || vp.dataset.zoomInit) return;
    vp.dataset.zoomInit = '1';
    vp.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = vp.getBoundingClientRect();
        const cx = e.clientX - rect.left - rect.width / 2;
        const cy = e.clientY - rect.top - rect.height / 2;
        const ratio = e.deltaY < 0 ? 1.2 : 1 / 1.2;
        const newScale = Math.max(1, Math.min(4, lbScale * ratio));
        const k = newScale / lbScale;
        lbTx = cx - (cx - lbTx) * k;
        lbTy = cy - (cy - lbTy) * k;
        lbScale = newScale;
        lbClamp(); lbApply();
    }, { passive: false });

    // 单指拖动平移，双指捏合缩放（手机上也能用）；双击还原；单指快划一下就缩小收起
    const pointers = new Map(); // pointerId -> {x, y}
    let pinchStartDist = 0, pinchStartScale = 1, pinchMid = null, pinchStartTx = 0, pinchStartTy = 0;
    let lastUp = 0;
    let swipeTrail = []; // 最近的滑动轨迹 [{x, y, t}]，用来认「快划一下」
    img.style.touchAction = 'none';
    img.addEventListener('pointerdown', (e) => {
        const wasEmpty = pointers.size === 0;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        img.setPointerCapture(e.pointerId);
        if (pointers.size === 1) {
            lbDragging = true; lbStartX = e.clientX; lbStartY = e.clientY;
            lbStartTx = lbTx; lbStartTy = lbTy;
            img.classList.add('dragging');
            swipeTrail = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
            // 双击：放大了就还原回 1x，没放大就最小化（关掉大图，照片缩进收集角）
            const now = performance.now();
            if (wasEmpty && now - lastUp < 300) { lbDoubleTap(); lastUp = 0; }
        } else if (pointers.size === 2) {
            lbDragging = false;
            const pts = [...pointers.values()];
            pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            pinchStartScale = lbScale;
            pinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            pinchStartTx = lbTx; pinchStartTy = lbTy;
        }
    });
    img.addEventListener('pointermove', (e) => {
        if (!pointers.has(e.pointerId)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2) {
            const pts = [...pointers.values()];
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            if (pinchStartDist > 0) {
                const newScale = Math.max(1, Math.min(4, pinchStartScale * dist / pinchStartDist));
                const k = newScale / lbScale;
                const rect = vp.getBoundingClientRect();
                const cx = mid.x - rect.left - rect.width / 2;
                const cy = mid.y - rect.top - rect.height / 2;
                lbTx = cx - (cx - pinchStartTx) * k + (mid.x - pinchMid.x);
                lbTy = cy - (cy - pinchStartTy) * k + (mid.y - pinchMid.y);
                lbScale = newScale;
                lbClamp(); lbApply();
            }
            return;
        }
        if (!lbDragging) return;
        lbTx = lbStartTx + (e.clientX - lbStartX);
        lbTy = lbStartTy + (e.clientY - lbStartY);
        lbClamp(); lbApply();
        // 记一笔滑动轨迹（只留最近 150ms 内的点），松手时算速度认「快划」
        swipeTrail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        while (swipeTrail.length > 2 && performance.now() - swipeTrail[0].t > 150) swipeTrail.shift();
    });
    const endPointer = (e) => {
        pointers.delete(e.pointerId);
        if (pointers.size === 0) {
            lbDragging = false;
            img.classList.remove('dragging');
            lastUp = performance.now();
            // 单指快划：没放大时，划一下就缩小收起（像划走一张卡片）
            if (lbScale <= 1.01 && swipeTrail.length >= 2) {
                const a = swipeTrail[0], b = swipeTrail[swipeTrail.length - 1];
                const dist = Math.hypot(b.x - a.x, b.y - a.y);
                const dt = Math.max(1, b.t - a.t);
                // 快划一下收起：速度放宽到 350（原来 600，手机上随手一划常不够快）；划得够长（>150px）就算慢也收
                if ((dist > 60 && dist / dt * 1000 > 350) || dist > 150) swipeCloseLightbox();
            }
            swipeTrail = [];
        } else if (pointers.size === 1) {
            // 从双指回到单指：以剩下的那根手指接着拖
            const pt = [...pointers.values()][0];
            lbDragging = true; lbStartX = pt.x; lbStartY = pt.y;
            lbStartTx = lbTx; lbStartTy = lbTy;
        }
    };
    img.addEventListener('pointerup', endPointer);
    img.addEventListener('pointercancel', endPointer);
    // 双击：放大了就还原回 1x，没放大就最小化（关掉大图，照片缩进收集角）
    img.addEventListener('dblclick', lbDoubleTap);
}

/** 大图双击：放大了就还原，没放大就最小化（关掉，照片缩进收集角）。 */
function lbDoubleTap() {
    if (lbScale > 1) { lbReset(); return; }
    hideLightbox();
}

/** 大图快划一下：先缩小淡出 0.25 秒，再关掉（照片缩进收集角）。 */
function swipeCloseLightbox() {
    const box = document.getElementById('lightbox');
    if (!box || box.hidden) return;
    box.classList.add('lightbox-swipe-out');
    setTimeout(() => {
        box.classList.remove('lightbox-swipe-out');
        hideLightbox();
    }, 250);
}

/** 整个大图框能拖动：按住顶栏把手，框跟着手指/鼠标走（手机和电脑都能用）。 */
function lbInitPanelDrag() {
    const box = document.getElementById('lightbox');
    const handle = document.getElementById('lightbox-handle');
    if (!box || !handle || handle.dataset.dragInit) return;
    handle.dataset.dragInit = '1';
    let dragging = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
    handle.addEventListener('pointerdown', (e) => {
        dragging = true;
        startX = e.clientX; startY = e.clientY;
        // 把 transform 居中的定位换成明确的 left/top，之后才能跟着拖
        const r = box.getBoundingClientRect();
        box.style.transform = 'none';
        box.style.left = r.left + 'px';
        box.style.top = r.top + 'px';
        startLeft = r.left; startTop = r.top;
        handle.setPointerCapture(e.pointerId);
        e.preventDefault();
    });
    handle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const w = box.offsetWidth, h = box.offsetHeight;
        // 框别拖出屏幕：左右至少留 80px，上下留 60px
        const left = Math.max(-(w - 80), Math.min(window.innerWidth - 80, startLeft + (e.clientX - startX)));
        const top = Math.max(0, Math.min(window.innerHeight - 60, startTop + (e.clientY - startY)));
        box.style.left = left + 'px';
        box.style.top = top + 'px';
    });
    const end = () => { dragging = false; };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
}

export function showLightbox(canvas) {
    const list = photoCanvases();
    const i = list.indexOf(canvas);
    lightboxIdx = i >= 0 ? i : 0;
    renderLightbox();
    const box = document.getElementById('lightbox');
    if (box) {
        // 每次打开回到默认位置（手机正中 / 电脑左侧），上次拖的位置不保留
        box.style.left = ''; box.style.top = ''; box.style.transform = '';
        box.hidden = false;
    }
    STATE.paused = true;  // 看大图时定住场景
}
export function hideLightbox() {
    const box = document.getElementById('lightbox');
    if (box) { box.hidden = true; lbReset(); }
    STATE.paused = false;
    hideSweetLine();
    restoreBackground();  // 大图关掉，背景和音乐回来（切照片时清掉的）；照片不回来，留在收集角
    const prevMode = getModeBeforePhotoCut();
    if (prevMode) { setMode(prevMode); clearModeBeforePhotoCut(); } // 回到切照片前的模式（树/文字），不然同划触发的散开会让树回不来
    if (STATE.purePlay) {
        restorePhotos(); // 纯玩版：切的照片看完就回场景，不收集，永远玩不完
        pendingCollectSet.clear();
    } else {
        flushPendingCollection();  // 看完大图，刚切的照片缩进右下角收集角
    }
}

/* ---------- 切照片收集：看完缩到角落，集齐全部出惊喜 ---------- */
const collectedSet = new Set();      // 已收进角落的照片画布（去重）
const pendingCollectSet = new Set(); // 刚切过、等看完大图再收的照片画布
export function notePhotoCut(canvas) { if (canvas) pendingCollectSet.add(canvas); }
/* ---------- 全部集完才算完成：照片 + 10 个词都集齐了，才出「全部收集完成」 ---------- */
let finalSurpriseShown = false; // 「全部收集完成」只出一次
let pendingFinalSurprise = false; // 词汇总正开着时，先记下，关了再出惊喜
function isPhotosDone() {
    const total = photoCanvases().length;
    return total > 0 && collectedSet.size >= total;
}
function isWordsDone() {
    return discoveredWords.size >= DISCOVERY_WORDS.length;
}
/** 照片和词都集齐了才出最终惊喜；词汇总正开着就等关了再出。 */
function maybeShowFinalSurprise() {
    if (finalSurpriseShown) return;
    if (!isPhotosDone() || !isWordsDone()) return;
    const wcOv = document.getElementById('word-complete-overlay');
    if (wcOv && !wcOv.hidden) { pendingFinalSurprise = true; return; }
    finalSurpriseShown = true;
    showSurprise();
}
function addToCollection(canvas) {
    if (STATE.purePlay) return; // 纯玩版：不收集，不出惊喜
    if (!canvas || collectedSet.has(canvas)) return;
    collectedSet.add(canvas);
    const tray = document.getElementById('collect-tray');
    const list = document.getElementById('collect-list');
    if (!tray || !list) return;
    tray.hidden = false;
    const wrap = document.createElement('div');
    wrap.className = 'collect-thumb-wrap';
    const img = document.createElement('img');
    img.className = 'collect-thumb';
    img.src = canvas.toDataURL('image/jpeg', 0.8);
    img.alt = '已收集的照片';
    img.title = '点一下看大图';
    img.style.cursor = 'pointer';
    // 小图点一下直接看大图（配上它那句专属的话）
    img.addEventListener('click', () => { showLightbox(canvas); resetAutoHide(); });
    // 右上角 ×：删掉这张照片（上传的连库里一起删，预设的下次不再加载），只留自己的图就靠这个
    const del = document.createElement('button');
    del.className = 'collect-thumb-del';
    del.type = 'button';
    del.textContent = '×';
    del.title = '删除这张照片';
    del.addEventListener('click', async (e) => {
        e.stopPropagation();
        await removePhoto(canvas);
        collectedSet.delete(canvas);
        wrap.remove();
        hideLightbox();
        syncCollectTray();
    });
    wrap.appendChild(img);
    wrap.appendChild(del);
    list.appendChild(wrap);
    syncCollectTray();
    // 照片集齐了，但词还没集齐：先不算完成，提示客户还差几个词
    if (isPhotosDone() && !isWordsDone()) {
        showSliceAction(`照片集齐了，还差 ${DISCOVERY_WORDS.length - discoveredWords.size} 个词`);
    }
    maybeShowFinalSurprise();
}
/** 收集角可以拖动：按住顶部「⠿ 已收集」那行拖，拖到哪就停在哪，
 * 挡画面了就拖开。拖的时候用 left/top 定位（把原来的 right/bottom 清掉），
 * 位置夹在屏幕里，不会拖出去。 */
function initCollectTrayDrag() {
    const tray = document.getElementById('collect-tray');
    const handle = document.getElementById('collect-count');
    if (!tray || !handle) return;
    let dragging = false, moved = false, startX = 0, startY = 0, baseLeft = 0, baseTop = 0;
    handle.addEventListener('pointerdown', (e) => {
        if (tray.hidden) return;
        dragging = true; moved = false;
        startX = e.clientX; startY = e.clientY;
        const r = tray.getBoundingClientRect();
        baseLeft = r.left; baseTop = r.top;
        handle.setPointerCapture(e.pointerId);
        e.preventDefault();
    });
    handle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        if (Math.abs(e.clientX - startX) > 5 || Math.abs(e.clientY - startY) > 5) moved = true;
        const w = tray.offsetWidth, h = tray.offsetHeight;
        let left = baseLeft + (e.clientX - startX);
        let top = baseTop + (e.clientY - startY);
        left = Math.max(0, Math.min(left, window.innerWidth - w));
        top = Math.max(0, Math.min(top, window.innerHeight - h));
        tray.style.right = 'auto'; tray.style.bottom = 'auto';
        tray.style.left = left + 'px'; tray.style.top = top + 'px';
    });
    const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        // 没怎么动就是点一下：收起的托盘点一下展开
        if (!moved) {
            if (tray.classList.contains('tray-collapsed')) tray.classList.remove('tray-collapsed');
            return;
        }
        // 拖到边上（8px 内）就收起来，只显示两个数量；贴到那条边上
        const r = tray.getBoundingClientRect();
        const EDGE = 8;
        if (r.left <= EDGE) {
            tray.classList.add('tray-collapsed');
            tray.style.left = '0px'; tray.style.right = 'auto';
        } else if (window.innerWidth - r.right <= EDGE) {
            tray.classList.add('tray-collapsed');
            tray.style.left = 'auto'; tray.style.right = '0px';
        } else if (r.top <= EDGE) {
            tray.classList.add('tray-collapsed');
            tray.style.top = '0px'; tray.style.bottom = 'auto';
        } else if (window.innerHeight - r.bottom <= EDGE) {
            tray.classList.add('tray-collapsed');
            tray.style.top = 'auto'; tray.style.bottom = '0px';
        } else {
            tray.classList.remove('tray-collapsed');
        }
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
}
/** 收集角从一打开就看得见：有照片就能收，数字和一键收集一直都在，
 * 不用等收到第一张才冒出来（不然用户一打开看不到文字，还以为没做）。 */
export function syncCollectTray() {
    const total = photoCanvases().length;
    const tray = document.getElementById('collect-tray');
    if (!tray) return;
    // 有照片就一直显示（纯玩版不收集，藏起来）；没照片就藏起来
    tray.hidden = !(total > 0) || STATE.purePlay;
    updateCollectCount();
    updateCollectAllBtn();
}
/** 收集角的数字：已收几个、还差几个，一眼就能看到。 */
function updateCollectCount() {
    const total = photoCanvases().length;
    const count = document.getElementById('collect-count');
    if (!count) return;
    const left = Math.max(0, total - collectedSet.size);
    count.textContent = left > 0 ? `⠿ 已收集 ${collectedSet.size}/${total} · 还差 ${left} 张` : `⠿ 已收集 ${collectedSet.size}/${total}`;
}
/** 一键收集按钮：还有没收的才显示，收齐了就藏起来（惊喜已经出了）。 */
function updateCollectAllBtn() {
    const btn = document.getElementById('collect-all-btn');
    if (!btn) return;
    const total = photoCanvases().length;
    btn.hidden = !(total > 0 && collectedSet.size < total) || STATE.purePlay;
}
/** 一键收集：不用一张张切，剩下的照片直接全收进来，齐了就出惊喜。 */
export function collectAllPhotos() {
    if (STATE.purePlay) return;
    const total = photoCanvases().length;
    if (!total || collectedSet.size >= total) return;
    for (const p of particleSystem) {
        if (p.type !== 'PHOTO') continue;
        const canvas = p.mesh && p.mesh.userData ? p.mesh.userData.photoCanvas : null;
        if (!canvas || collectedSet.has(canvas)) continue;
        collectPhotoGroup(p.mesh); // 藏起来、记成已切，「再玩一次」能恢复
        addToCollection(canvas);   // 进收集角；最后一张会触发惊喜
    }
    syncCollectTray();
}
function flushPendingCollection() {
    if (!pendingCollectSet.size) return;
    for (const c of pendingCollectSet) addToCollection(c);
    pendingCollectSet.clear();
}
/** 切到功能时在左下角显示一下（比如「✂ 已散开」），2.5 秒后消失。 */
let sliceActionTimer = 0;
/* ---------- 右边：发现词句（切出来的词，一共 10 个，集齐给客户看进度） ---------- */
const DISCOVERY_WORDS = ['I miss you', '想你', '念念不忘', '此情可待', '山水有相逢', '天涯若比邻', '心有灵犀', '一眼万年', '久别重逢', '灯火可亲'];
const discoveredWords = new Set();
/** 下一个还没发现的词（切的时候优先出没发现的，这样切 10 次就能集齐，不用在 19 句里慢慢轮）。 */
export function getNextUndiscoveredWord() {
    const w = DISCOVERY_WORDS.find((d) => !discoveredWords.has(d));
    return w || null;
}
/** 发现一个词：是 10 个词里的、且没发现过的，就记下来，右边面板计数 +1。 */
export function discoverWord(word) {
    const w = (word || '').trim();
    if (!w) return;
    const key = DISCOVERY_WORDS.find((d) => w.includes(d) || d.includes(w));
    if (!key || discoveredWords.has(key)) return;
    discoveredWords.add(key);
    updateWordPanel();
    // 10 个词集齐了：出汇总 + 深情对白
    if (discoveredWords.size >= DISCOVERY_WORDS.length) showWordComplete();
    // 词齐了，看照片齐了没：都齐了才算完成，出最终惊喜
    maybeShowFinalSurprise();
}
/** 10 个词集齐：汇总 + 一段感人的深情对白。 */
// 深情对白模板：集齐 10 个词时随机出一个，每次不一样，看不腻。
// 最后一个只在悲伤主题（逆流成河）用。署名用客户自己的名字。
const WORD_COMPLETE_DIALOGUES = [
    ['想你的时候，我总会抬头看看月亮。', '念念不忘的人，终会再见。', '此情可待，山水有相逢。', '天涯若比邻，心有灵犀。', '一眼万年，久别重逢的那天，灯火可亲。', 'I miss you. Do you know?'],
    ['你那边的月亮，和我这边的一样吗？', '念念不忘，是因为心里一直住着你。', '山水有相逢，此情可待。', '心有灵犀，天涯若比邻。', '久别重逢的那天，灯火可亲，一眼万年。', 'I miss you. Do you know?'],
    ['想你的时候，我就翻翻我们的旧照片。', '念念不忘的，是那些一起傻笑的日子。', '此情可待，山水有相逢。', '天涯若比邻，心有灵犀。', '一眼万年，久别重逢的那天，灯火可亲。', 'I miss you. Do you know?'],
    ['这个冬天，特别想你。', '念念不忘的人，终会再见。', '此情可待，山水有相逢。', '天涯若比邻，心有灵犀。', '一眼万年，久别重逢的那天，灯火可亲。', 'I miss you. Do you know?'],
    ['想你的时候，我就数数天上的星星。', '念念不忘，是因为你一直在我心里。', '此情可待，山水有相逢。', '天涯若比邻，心有灵犀。', '一眼万年，久别重逢的那天，灯火可亲。', 'I miss you. Do you know?'],
    ['想你的时候，我总会抬头看看月亮。', '念念不忘的人，却再也见不到了。', '此情可待，只是山水不再相逢。', '天涯若比邻，心有灵犀。', '一眼万年，愿你一切都好。', 'I miss you. Do you know?'],
];
let lastDialogueIdx = -1;
function pickDialogue() {
    const sad = WORD_COMPLETE_DIALOGUES.length - 1;
    if (STATE.theme === 'despair') return WORD_COMPLETE_DIALOGUES[sad];
    let idx;
    do { idx = Math.floor(Math.random() * sad); } while (idx === lastDialogueIdx && sad > 1);
    lastDialogueIdx = idx;
    return WORD_COMPLETE_DIALOGUES[idx];
}
function showWordComplete() {
    const ov = document.getElementById('word-complete-overlay');
    if (!ov) return;
    // 对白：随机抽一个模板，署名是客户自己的名字
    const dlg = document.getElementById('word-complete-dialogue');
    const signInput = document.getElementById('sign-input');
    const sign = signInput && signInput.value.trim() ? signInput.value.trim() : '我';
    if (dlg) dlg.innerHTML = pickDialogue().map((l) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join('<br>') + '<br><span class="word-complete-sign">—— ' + sign.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>';
    // 称呼：上面写 to: 对方名称，和海报/保存图片一致
    const toEl = document.getElementById('word-complete-to');
    const recInput = document.getElementById('recipient-input');
    const recipient = recInput ? recInput.value.trim() : '';
    if (toEl) {
        if (recipient) { toEl.textContent = 'to: ' + recipient; toEl.hidden = false; }
        else toEl.hidden = true;
    }
    const list = document.getElementById('word-complete-list');
    if (list) {
        list.innerHTML = '';
        DISCOVERY_WORDS.forEach((wd) => {
            const pill = document.createElement('div');
            pill.className = 'word-pill';
            pill.textContent = wd;
            list.appendChild(pill);
        });
    }
    ov.hidden = false;
}
/** 词句一键集齐：不用一个个切，剩下的词直接全点出来，齐了就出汇总 + 深情对白。 */
export function collectAllWords() {
    if (discoveredWords.size >= DISCOVERY_WORDS.length) return;
    DISCOVERY_WORDS.forEach((wd) => {
        if (!discoveredWords.has(wd)) discoveredWords.add(wd);
    });
    updateWordPanel();
    showWordComplete(); // 10 个词齐了：汇总 + 深情对白
    maybeShowFinalSurprise(); // 照片也齐了的话，这才算全部完成
}
/** 一键集齐按钮：词没齐才显示，齐了自己藏起来。 */
function updateCollectAllWordsBtn() {
    const btn = document.getElementById('collect-all-words-btn');
    if (!btn) return;
    btn.hidden = discoveredWords.size >= DISCOVERY_WORDS.length;
}
function updateWordPanel() {
    const panel = document.getElementById('word-panel');
    const count = document.getElementById('word-count');
    const list = document.getElementById('word-list');
    if (!panel || !count || !list) return;
    panel.hidden = false; // 有发现就一直显示在右边
    count.textContent = `已发现 ${discoveredWords.size}/${DISCOVERY_WORDS.length}`;
    list.innerHTML = '';
    DISCOVERY_WORDS.forEach((wd) => {
        if (!discoveredWords.has(wd)) return;
        const pill = document.createElement('div');
        pill.className = 'word-pill';
        pill.textContent = wd;
        list.appendChild(pill);
    });
    updateCollectAllWordsBtn();
}
export function showSliceAction(label) {
    const el = document.getElementById('slice-action');
    if (!el) return;
    el.textContent = label;
    el.hidden = false;
    clearTimeout(sliceActionTimer);
    sliceActionTimer = setTimeout(() => { el.hidden = true; }, 2500);
}

/** 切到照片时大图里浮这张照片专属的一句话（按照片编号取，每张固定一句，给朋友看）。 */
const SWEET_LINES = [
    '你是我藏在心底的温柔',
    '想你的时候，星星都亮了',
    '有你的地方，就是最美的风景',
    '把心意折成星星，送给你',
    '你一笑，整个冬天都暖了',
    '我把思念藏进照片里',
    '遇见你，是最美的意外',
    '心动的那一刻，时间都停了',
    '为何洁具亦残旧\n能暂时怀念某种老朋友\n不过未能共享一叶舟\n彼此都处身洪流 如何挣扎沉浮',
];
export function showSweetLine(photoIndex) {
    const el = document.getElementById('lightbox-sweet');
    if (!el) return;
    const idx = ((photoIndex || 0) % SWEET_LINES.length + SWEET_LINES.length) % SWEET_LINES.length;
    el.textContent = SWEET_LINES[idx];
    el.hidden = false;
}
function hideSweetLine() {
    const el = document.getElementById('lightbox-sweet');
    if (el) el.hidden = true;
}


/** 集齐彩带：五颜六色的纸片从天上飘下来（金、粉、红、绿、蓝、紫），左右摇摆着落，8 秒清掉。 */
const CONFETTI_COLORS = ['#ffd76a', '#ff5e8a', '#ff3b30', '#34c759', '#0a84ff', '#bf5af2', '#ff9f0a', '#64d2ff'];
/** 忧郁蓝限定：逆流成河主题只有蓝/灰/白，彩带也不许有别的颜色。 */
const DESPAIR_CONFETTI_COLORS = ['#d6e8ff', '#9fc5e8', '#7aa5d2', '#4a90d9', '#8a9bb0', '#ffffff', '#2e5f8a'];
function spawnConfetti(count = 120) {
    for (let i = 0; i < count; i++) {
        const el = document.createElement('div');
        el.className = 'confetti-piece';
        const size = 6 + Math.random() * 8;
        el.style.width = size + 'px';
        el.style.height = (size * 0.6) + 'px';
        const palette = currentTheme() === 'despair' ? DESPAIR_CONFETTI_COLORS : CONFETTI_COLORS;
        el.style.background = palette[i % palette.length];
        el.style.left = (Math.random() * 100) + 'vw';
        el.style.top = (-20 - Math.random() * 40) + 'px';
        el.style.setProperty('--sway', ((Math.random() - 0.5) * 120) + 'px');
        el.style.setProperty('--spin', (Math.random() * 720 - 360) + 'deg');
        el.style.animationDuration = (2.5 + Math.random() * 2.5) + 's';
        el.style.animationDelay = (Math.random() * 0.8) + 's';
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 8000);
    }
}

/** 集齐全部照片的惊喜：大字 + 金色烟花雨 + 唱一句；收起后清空并弹出对朋友说的话。 */
let surpriseTimer = 0;
let completeClipIdx = 0; // 集齐次数（轮换用；开源版没带集齐音效，getCompleteClip 返回 null，就是静音）
function showSurprise() {
    const ov = document.getElementById('surprise-overlay');
    if (ov) ov.hidden = false;
    const cc = getCompleteClip(completeClipIdx);
    if (cc) playClip(cc, 0.45); // 集齐音效和切片一样只给 0.45，之前默认 0.9 太大声了
    completeClipIdx++;
    for (let i = 0; i < 8; i++) {
        setTimeout(() => {
            spawnBurst(Math.random() * window.innerWidth, Math.random() * window.innerHeight * 0.6);
        }, i * 250);
    }
    // 彩带三波：开头、中间、结尾各下一场
    spawnConfetti(120);
    setTimeout(() => spawnConfetti(80), 2500);
    setTimeout(() => spawnConfetti(80), 5000);
    // 8 秒后自动收起惊喜，清空收集角，弹出对朋友说的话
    clearTimeout(surpriseTimer);
    if (ov) surpriseTimer = setTimeout(() => { ov.hidden = true; showFriendMessage(); }, 8000);
}

/** 完成后：全部清空（收集角归零），弹出对朋友要说的话。 */
/** 客户的署名：署名输入框里填了就用填的，没填就用默认「我」。 */
export function getSignature() {
    const input = document.getElementById('sign-input');
    const v = input ? input.value.trim() : '';
    return v || '我';
}

/** 本次集齐时收到的照片数（清收集角之前先记下来，海报上要用）。 */
let lastCollectedCount = 0;
let lastCollectedTotal = 0;
/** 朋友打开分享链接的时间（用来算“朋友用了多久集齐”）；客户自己玩时为 0。 */
let shareOpenedAt = 0;
/** 本次集齐用的秒数（打开分享链接 → 集齐）；客户自己玩时为 null。 */
let lastPlaySeconds = null;

/** 一键模板：选一个主题，文案/形状/歌/祝福语一次配好，传照片就能用。 */
/** 点形状换文案：输入框、散开文字、照片字、刻字、祝福语都跟形状走。 */
function applyShapeText(shapeId) {
    const shape = SHAPES.find((x) => x.id === shapeId);
    if (!shape || !shape.text) return;
    const input = document.getElementById('caption-input');
    if (input) input.value = shape.text;
    setPhotoCaption(shape.text);
    setScatterText(shape.text);
    if (typeof setEngravedWord === 'function') setEngravedWord(shape.text);
    if (shape.blessing) STATE.blessing = shape.blessing;
}

export function applyTemplate(key) {
    const t = CONFIG.templates && CONFIG.templates[key];
    if (!t) return;
    STATE.templateText = t.text || ''; // 模板文字记下来：轮换时也放进池子里，别一换就再也回不来了
    // 题字：写进输入框，照片上的字、散开的文字、刻字一起换
    const input = document.getElementById('caption-input');
    if (input) input.value = t.text;
    STATE.isMelancholy = false;
    setOrnamentTextMode(false);
    setPhotoCaption(t.text);
    setScatterText(t.text);
    if (typeof setEngravedWord === 'function') setEngravedWord(t.text);
    // 主题：模板自带的就换（比如逆流成河用忧郁蓝）；没写的回到默认粉色，
    // 不能留在上一个模板的忧郁蓝里，否则切圣诞还是蓝的
    if (typeof setTheme === 'function') setTheme(t.theme || 'pink');
    // 形状：只有 shapes 页能换形（xmas/dongzhi 只有一个形状）
    if (t.shape && typeof setShape === 'function') setShape(t.shape);
    // 歌：这页有这首才换，没有就保持当前
    if (t.song) selectSong(t.song); // selectSong 找不到就直接返回，这页没有的歌保持现状
    // 切照片音效跟模板走：悲伤的歌只有逆流成河能用（切一下唱一句“悲伤就逆流成河”），
    // 其他模板一律回到默认的划过我（random），不能把悲伤留在别的模板里
    const sliceVal = key === 'beishang' ? 'beishang' : 'random';
    setSfxSetting('slice', sliceVal);
    const sel = document.getElementById('sfx-slice-select');
    if (sel) sel.value = sliceVal;
    // 祝福语：朋友卡片 + 海报都用这套
    STATE.blessing = t.blessing;
    // 换模板就重新收集：清空已选，默认文案/文字回到这套模板的
    pickedCaption = null;
    pickedBlessing = [];
    tplDefaultCaption = t.text || '';
    tplDefaultBlessing = (t.blessing || []).slice();
    // 回到聚形模式，让客户一眼看到配好的样子
    const gatherBtn = document.getElementById('gather-btn');
    if (gatherBtn) gatherBtn.click();
    // 模板按钮高亮
    document.querySelectorAll('.template-btn').forEach((b) => b.classList.toggle('active', b.dataset.template === key));
    renderPresets(key); // 预设词条跟着模板换一批
    setStatus('已用' + t.label + '模板 · 传照片就能用');
}

function showFriendMessage() {
    lastCollectedCount = collectedSet.size;
    lastCollectedTotal = photoCount();
    lastPlaySeconds = shareOpenedAt ? Math.round((Date.now() - shareOpenedAt) / 1000) : null;
    clearCollection();
    const ov = document.getElementById('friend-message-overlay');
    const txt = document.getElementById('friend-message-text');
    if (!ov || !txt) return;
    const input = document.getElementById('caption-input');
    const v = input ? input.value.trim() : '';
    const head = v ? `「${v}」\n` : '';
    const blessingLines = STATE.blessing || ['愿你被世界温柔以待', '所有的美好都如期而至', '想你的时候，就看看这些照片'];
    txt.textContent = head + blessingLines.join('\n');
    const sign = document.getElementById('friend-sign');
    if (sign) sign.textContent = '— ' + getSignature();
    const recEl = document.getElementById('friend-recipient');
    if (recEl) {
        const recInput = document.getElementById('recipient-input');
        const rv = recInput ? recInput.value.trim() : '';
        recEl.textContent = rv ? `给 ${rv}` : '';
        recEl.hidden = !rv;
    }
    ov.hidden = false;
}

/** 当前预览着的海报（blob 链接 + 文件名），点“下载海报”时用。 */
let currentPoster = null;

/** 海报先在网页上展示出来，客户想保存再点“下载海报”。 */
function showPosterPreview(result) {
    currentPoster = result;
    const img = document.getElementById('poster-preview-img');
    const ov = document.getElementById('poster-preview-overlay');
    if (!img || !ov) return;
    img.src = result.url;
    ov.hidden = false;
}

function hidePosterPreview() {
    const ov = document.getElementById('poster-preview-overlay');
    if (ov) ov.hidden = true;
    if (currentPoster) { URL.revokeObjectURL(currentPoster.url); currentPoster = null; }
}
/** 全部清空：收集角的缩略图和计数归零，可以重新收集。 */
function clearCollection() {
    collectedSet.clear();
    pendingCollectSet.clear();
    const tray = document.getElementById('collect-tray');
    const list = document.getElementById('collect-list');
    const count = document.getElementById('collect-count');
    if (list) list.innerHTML = '';
    if (count) count.textContent = '已收集 0/0';
    if (tray) tray.hidden = true;
}

/** 录视频从头开始录：先把场子恢复到开头，再开始录，视频里从头到尾都有。
 * 照片回来、收集归零、词归零、弹窗都关掉、形状重新聚、歌从头放。 */
function resetForRecording() {
    hideLightbox();
    const wcOv = document.getElementById('word-complete-overlay');
    if (wcOv) wcOv.hidden = true;
    const surprise = document.getElementById('surprise-overlay');
    if (surprise) surprise.hidden = true;
    const friendOv = document.getElementById('friend-message-overlay');
    if (friendOv) friendOv.hidden = true;
    const posterOv = document.getElementById('poster-preview-overlay');
    if (posterOv) posterOv.hidden = true;
    restorePhotos(); // 被切掉的照片回场景
    clearCollection(); // 收集角归零
    discoveredWords.clear(); // 词归零
    updateWordPanel(); // 词面板计数归零
    const wp = document.getElementById('word-panel');
    if (wp) wp.hidden = true; // 藏起来，等第一个词发现再出来
    finalSurpriseShown = false; // 惊喜可以再出一次
    pendingFinalSurprise = false;
    setMode('SHAPE'); // 形状重新聚，视频从聚形开始
    restartCurrentSong(); // 歌从头放（表单里选的那首）
    syncCollectTray();
}

/** 清空重设：照片/文字卡全清掉，字和歌回到默认，示例照片重新载入，可以从头再设。 */
async function onResetAll() {
    await clearAllPhotos(); // 等 IndexedDB 里那份也删完，再重载，免得刚删的图又被恢复
    clearCollection();
    restorePhotos();
    const input = document.getElementById('caption-input');
    if (input) input.value = '';
    setPhotoCaption('');
    setScatterText(CONFIG.textDefault);
    setEngravedWord(CONFIG.textDefault);
    const song = CONFIG.songs && CONFIG.songs[0];
    if (song) selectSong(song.name);
    setShape('tree');
    setMode('SHAPE');
    await loadInitialPhotos();
    syncCollectTray();
    setStatus('已清空，重新设置吧');
}

/** 一键设置：字、形状、歌一次回到推荐的节日默认，照片不动。 */
function onQuickSetup() {
    const input = document.getElementById('caption-input');
    if (input) input.value = CONFIG.textDefault;
    setPhotoCaption(CONFIG.textDefault);
    setScatterText(CONFIG.textDefault);
    setEngravedWord(CONFIG.textDefault);
    const song = CONFIG.songs && CONFIG.songs[0];
    if (song) selectSong(song.name);
    setShape('tree');
    setMode('SHAPE');
    setStatus('已一键设置：' + CONFIG.textDefault);
}

/* ---------- 保存图片 ---------- */

async function onSave(e) {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '保存中…';

    try {
        const ok = await saveImage();
        btn.textContent = ok ? '已保存' : '保存失败';
    } catch (err) {
        console.error('[tree] 保存图片失败', err);
        btn.textContent = '保存失败';
    }

    setTimeout(() => {
        btn.textContent = label;
        btn.disabled = false;
    }, 1600);
}

/* ---------- 快捷键 ---------- */

function onKeyDown(e) {
    // 在输入框里打字时不触发快捷键
    if (e.target instanceof HTMLInputElement) return;
    // 放过一切组合键：Cmd/Ctrl+S 是「保存网页」，不该把树炸开；
    // Cmd+H 是 macOS 的隐藏窗口，Ctrl+D 是加书签，都不该被我们截胡。
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // 演示模式接管了形态切换，按键掺和进来只会打架
    if (isDemoMode()) return;

    if (e.key === 'Escape') {
        toggleOnboarding(false);
        return;
    }

    switch (e.key.toLowerCase()) {
        case 'h':
            // 隐藏全部 UI，方便截图 / 录屏当壁纸
            document.body.classList.toggle('ui-hidden-all');
            if (!document.body.classList.contains('ui-hidden-all')) resetAutoHide();
            break;
        case 'd':
            // 手势调试数值默认藏起来，需要调阈值时按 D 打开
            document.body.classList.toggle('debug-visible');
            break;
        case 't':
            STATE.mode = 'SHAPE';
            STATE.focusTarget = null;
            setOrnamentTextMode(false);
            break;
        case 'r':
            // 随机换形
            { const id = randomShape(); if (id) applyShapeText(id); }
            break;
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
        case '6':
        case '7':
        case '8':
            // 数字键直接换形（雪人删了只剩 7 个形，超出的键不做事）
            { const sh = SHAPES[Number(e.key) - 1]; if (!sh) break; setShape(sh.id); applyShapeText(sh.id); }
            break;
        case 's':
            setMode('SCATTER');
            break;
    }
}

/* ---------- 状态显示 ---------- */

/** 面向用户的一行提示。 */
export function setStatus(text) {
    if (!statusEl) statusEl = document.getElementById('status-info');
    if (statusEl) statusEl.textContent = text;
}

/** 手势原始数值，只有按过 D 才可见。 */
export function setDebug(text) {
    if (debugEl) debugEl.textContent = text;
}

export function hideLoader() {
    const loader = document.getElementById('loader');
    if (!loader) return;
    loader.style.opacity = '0';
    setTimeout(() => loader.remove(), 800);
}

/* ---------- 打开时提示客户有音乐 ---------- */
function showMusicToast() {
    const toast = document.getElementById('music-toast');
    if (!toast) return;
    toast.hidden = false;
    const hide = () => { toast.hidden = true; };
    toast.addEventListener('click', hide, { once: true });
    setTimeout(hide, 6000);
    document.getElementById('music-btn').addEventListener('click', hide, { once: true });
}

/** 提示可以开摄像头用手势玩；点了开启摄像头就不再弹。 */
function showCameraToast() {
    const toast = document.getElementById('camera-toast');
    if (!toast) return;
    toast.hidden = false;
    const hide = () => { toast.hidden = true; };
    toast.addEventListener('click', hide, { once: true });
    setTimeout(hide, 8000);
    const camBtn = document.getElementById('camera-btn');
    if (camBtn) camBtn.addEventListener('click', hide, { once: true });
}

/**
 * 背景音乐：本地 mp3，用 <audio> 播放。
 * 开源版不带任何音乐文件（版权原因）：想放歌，把你自己的 mp3 放进 music/，
 * 在 js/config.js 的 songs 里加一行，再在下面 SONGS 里加一行，
 * 歌词在下面 LYRICS 里加一行。没放歌的时候，音乐按钮和选歌框都是空的，不会报错。
 * 点形状就换到该组对应的歌（形状是主题，歌跟着形状走）；在选歌下拉框里挑一首只在当前形状下生效，换形状就回到该组默认曲。
 */
import { CONFIG, STATE } from './config.js';

/** 形状组 → 默认曲。开源版不带音乐，TRACKS 为空；加歌后按组填，例如 xmas: { name: '我的歌', file: './music/my-song.mp3' }。 */
const TRACKS = {};
const SONGS = [];

/** 没有配任何歌时的占位：currentTrack() 永远有返回值，调用方不用到处判空。 */
const NO_MUSIC = { name: '（无音乐）', file: '' };
let currentGroup = 'xmas';
let manualSong = null;

let audio = null;
let on = false;
/** 客户自己调的音量（0-1），默认 0.15；开摄像头时自动压到 35%，关了恢复。 */
let userVolume = 0.15;
let ducked = false;

let clipAudio = null;
let clipDuck = false;

function applyVolume() {
    if (audio) audio.volume = userVolume * (ducked ? 0.35 : 1) * (clipDuck ? 0 : 1);
}

/** 客户调音量（0-1）。 */
export function setVolume(v) {
    userVolume = Math.max(0, Math.min(1, v));
    applyVolume();
}

/** 开摄像头时把音乐压小，关摄像头恢复。 */
export function duckMusic(duck) {
    ducked = duck;
    applyVolume();
}

/** 音效开关：关了就不播切一切/比心/集齐那些一次性音效，背景音乐不受影响。 */
let sfxOn = true;
/** 每个音效客户自己选：存在 localStorage，下次打开还记得。
 *  slice: 'random' | 'none'   （切照片；开源版没带切片音效，都是静音）
 *  heart: 'on' | 'none'      （比心；开源版没带比心音效，都是静音）
 *  complete: 'random' | 'none' （集齐；开源版没带集齐音效，都是静音）
 *  想加音效：把 mp3 放进 music/，在下面 getSliceClip/getHeartClip/getCompleteClip 里返回文件路径。 */
const SFX_KEY = 'langone_sfx_settings';
let sfxSettings = { slice: 'random', heart: 'on', complete: 'random' };
try {
    const saved = JSON.parse(localStorage.getItem(SFX_KEY) || '{}');
    sfxSettings = { ...sfxSettings, ...saved };
} catch (e) {}
export function getSfxSetting(k) { return sfxSettings[k]; }
export function setSfxSetting(k, v) {
    sfxSettings[k] = v;
    try { localStorage.setItem(SFX_KEY, JSON.stringify(sfxSettings)); } catch (e) {}
}
/** 切照片的音效文件（按客户设置）；返回 null = 不播。 */
export function getSliceClip(photoIdx) {
    // 开源版没带切片音效文件，一律静音（返回 null = 不播）。
    // 想加：把 mp3 放进 music/，在这里按 sfxSettings.slice 返回文件路径。
    return null;
}
/** 比心音效文件；返回 null = 不播（开源版没带音效文件）。 */
export function getHeartClip() {
    return null;
}

/** 集齐音效文件；返回 null = 不播（开源版没带音效文件）。 */
export function getCompleteClip(idx) {
    return null;
}
export function isSfxOn() { return sfxOn; }
export function toggleSfx() { sfxOn = !sfxOn; globalMuted = false; syncMuteButtons(); return sfxOn; }

/** 试听：下拉框里选了哪个音效，马上放一遍给客户听（不受总开关影响，客户就是要点来听的）。 */
export function previewClip(file) {
    if (!file) return;
    const wasOn = sfxOn;
    sfxOn = true;
    playClip(file, 0.9);
    sfxOn = wasOn;
}

/** 播一段一次性音效/歌词（切一切、比心），播的时候背景音乐彻底静音，播完自动恢复。文件不存在也不报错。 */
export function playClip(file, vol = 0.9) {
    if (!sfxOn) return;
    try {
        if (clipAudio) { clipAudio.pause(); clipAudio = null; }
        clipAudio = new Audio(file);
        clipAudio.volume = vol;
        // 录像要录到切歌音效：录制时 recAudioCtx 存在（录像开始时建的），就把这段音频
        // 也接进去——一路进录制目标（录得上），一路进扬声器（照样听得到）。
        // 接不上（没录制、或已被接过）就按原来直出，不影响播放。
        if (recAudioCtx && recMusicDest) {
            try {
                if (recAudioCtx.state === 'suspended') recAudioCtx.resume().catch(() => {});
                const clipSrc = recAudioCtx.createMediaElementSource(clipAudio);
                clipSrc.connect(recMusicDest);
                clipSrc.connect(recAudioCtx.destination);
            } catch (e) { /* 直出兜底 */ }
        }
        const done = () => { clipDuck = false; applyVolume(); clipAudio = null; };
        clipAudio.addEventListener('ended', done, { once: true });
        clipAudio.addEventListener('error', done, { once: true });
        clipDuck = true;
        applyVolume();
        clipAudio.play().catch(done);
    } catch (e) { clipDuck = false; applyVolume(); }
}

function currentTrack() {
    return manualSong || TRACKS[currentGroup] || TRACKS.xmas || NO_MUSIC;
}

function ensureAudio() {
    if (audio) return audio;
    const t = currentTrack();
    if (!t || !t.file) return null; // 没配歌：返回 null，调用方各自跳过，不报错
    audio = new Audio(t.file);
    // 一首播完重复当前这首（主题内循环），不按顺序跳下一首；想换歌点「下一首」或下拉框
    audio.addEventListener('ended', () => { if (on) { audio.currentTime = 0; audio.play().catch(() => {}); } });
    audio.preload = 'auto';
    applyVolume();
    return audio;
}

function updateButton() {
    const btn = document.getElementById('music-btn');
    if (btn) btn.textContent = on ? `音乐：${currentTrack().name}` : '音乐：关';
}

export function startMusic() {
    if (on) return;
    const a = ensureAudio();
    if (!a) { updateButton(); return; } // 没配歌就不出声
    on = true;
    a.play().catch(() => { on = false; updateButton(); });
    updateButton();
    startLyrics();
}

export function toggleMusic() {
    if (on) {
        on = false;
        if (audio) audio.pause();
        updateButton();
        stopLyrics();
        return;
    }
    const a = ensureAudio();
    if (!a) { updateButton(); return; } // 没配歌就不出声
    on = true;
    a.play().catch(() => { on = false; updateButton(); });
    updateButton();
    startLyrics();
}

/** 浏览器不在前面就不出声：切到别的标签、最小化、切到别的 App 时，背景音乐和短音频都停；回来再接着放（客户不看的时候不吵）。 */
let pageAudible = true;
let bgWasOnBeforeHide = false;
let resumeTimer = null;
function setPageAudible(audible) {
    if (audible === pageAudible) return;
    pageAudible = audible;
    if (!audible) {
        if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
        bgWasOnBeforeHide = on;
        if (audio) audio.pause();
        if (clipAudio) { clipAudio.pause(); clipAudio = null; clipDuck = false; applyVolume(); }
        stopLyrics();
    } else if (bgWasOnBeforeHide) {
        bgWasOnBeforeHide = false;
        // 回来先等 3 秒再放音乐，别一回来就突然出声；期间又切走就取消
        if (resumeTimer) clearTimeout(resumeTimer);
        resumeTimer = setTimeout(() => {
            resumeTimer = null;
            if (pageAudible && on) { const a = ensureAudio(); if (a) { a.play().catch(() => {}); startLyrics(); } }
        }, 3000);
    }
}
// 只在真的切走页面（标签页隐藏）时停音乐：window blur 太灵敏了，手机上点一下
// 选歌下拉框、浏览器栏一收一缩都会触发，音乐停了又续、续了又停，听着就卡卡不停。
document.addEventListener('visibilitychange', () => setPageAudible(!document.hidden));
let musicWasOn = false;
export function stopMusic() {
    musicWasOn = on;
    if (!on) return;
    on = false;
    if (audio) audio.pause();
    updateButton();
    stopLyrics();
}

/** 照片恢复 / 再玩一次时：如果切之前音乐在放，就接着放。 */
export function resumeMusic() {
    if (!musicWasOn) return;
    musicWasOn = false;
    startMusic();
}

/** 形状切换时换歌（回到该形状组的默认曲）。 */

/* ---------- 歌词：放歌时在画面下方轮着显示歌词句 + 出处 ---------- */
/** 歌词：歌名 → 歌手 + 轮播的词行。开源版不带音乐，LYRICS 为空；加歌后按歌名加一行，例如：'我的歌': { artist: '歌手名', lines: ['第一句', '第二句'] }。 */
const LYRICS = {
}
let lyricTimer = null;
let lyricIdx = 0;

function showLyricLine() {
    const box = document.getElementById('lyrics');
    const lineEl = document.getElementById('lyrics-line');
    const attrEl = document.getElementById('lyrics-attr');
    if (!box || !lineEl) return;
    const data = LYRICS[getCurrentSong()];
    if (!data || !data.lines.length) { box.hidden = true; return; }
    lineEl.textContent = data.lines[lyricIdx % data.lines.length];
    if (attrEl) attrEl.textContent = data.artist ? `— ${data.artist}《${getCurrentSong()}》` : `— 《${getCurrentSong()}》`;
    box.hidden = false;
}

export function startLyrics() {
    stopLyrics();
    lyricIdx = 0;
    showLyricLine();
    lyricTimer = setInterval(() => { lyricIdx++; showLyricLine(); }, 8000);
}

export function stopLyrics() {
    if (lyricTimer) { clearInterval(lyricTimer); lyricTimer = null; }
    const box = document.getElementById('lyrics');
    if (box) box.hidden = true;
}

export function toggleMute() {
    const a = ensureAudio();
    if (!a) return false; // 没配歌：没什么可静的
    a.muted = !a.muted;
    globalMuted = false; // 手动调了音乐，一键静音就松开，免得两边打架
    syncMuteButtons();
    return a.muted;
}

/** 一键静音：背景音乐 + 全部音效一起静掉；再点一下全部恢复 */
let globalMuted = false;
export function isGlobalMuted() { return globalMuted; }
export function toggleGlobalMute() {
    const a = ensureAudio();
    globalMuted = !globalMuted;
    if (a) a.muted = globalMuted; // 没配歌也照样静音效
    sfxOn = !globalMuted;
    syncMuteButtons();
    return globalMuted;
}
/** 同步三个静音/音效按钮的显示（右上角一键静音 + 面板音乐静音 + 音效开关） */
function syncMuteButtons() {
    const a = audio;
    const musicMuted = a ? a.muted : false;
    const topBtn = document.getElementById('mute-all-btn');
    if (topBtn) {
        topBtn.textContent = globalMuted ? '🔇 已静音' : '🔊 静音';
        topBtn.classList.toggle('on', globalMuted);
    }
    const panelBtn = document.getElementById('mute-btn');
    if (panelBtn) {
        panelBtn.textContent = musicMuted ? '🔇' : '🔊';
        panelBtn.classList.toggle('on', musicMuted);
    }
    const sfxBtn = document.getElementById('sfx-btn');
    if (sfxBtn) sfxBtn.textContent = sfxOn ? '音效：开' : '音效：关';
}

export function getCurrentSong() { return currentTrack().name; }

/** 向导用：返回歌单（名字列表，含客户自己上传的歌）。 */
export function getSongs() { return SONGS.map((s) => ({ name: s.name, custom: !!s.custom })); }
/** 录视频用：拿到正在放的背景音乐 <audio>，把它的声音也录进视频里。 */
/** whoosh 用：录制时的 AudioContext 和录制目标；没在录制（还没建）就返回 null。 */
export function getRecordingAudioNodes() {
    if (!recAudioCtx || !recMusicDest) return null;
    return { ctx: recAudioCtx, dest: recMusicDest };
}

export function getMusicAudio() { return audio; }

/** 录视频用的音乐音轨：走 AudioContext + MediaStreamDestination。
 * 换歌只是改 audio.src，AudioContext 一直跑着，音轨不断流，录出来的音乐不卡。
 * 直接用 audio.captureStream() 的音轨，换歌时会在录制里抖一下。 */
let recAudioCtx = null;
let recMusicDest = null;
// 点屏幕就把录音用的 AudioContext 唤醒：录过一次像之后，背景音乐就永久走这个
// context 出声；它一被浏览器挂起，音乐就卡。每次交互都 resume，保证它一直跑着。
export function resumeRecCtx() {
    try { if (recAudioCtx && recAudioCtx.state === 'suspended') recAudioCtx.resume().catch(() => {}); } catch (e) {}
}
document.addEventListener('pointerdown', resumeRecCtx);
export function getRecordingAudioTrack() {
    try {
        const a = ensureAudio();
        if (!a) return null;
        if (!recAudioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            recAudioCtx = new AC();
            const src = recAudioCtx.createMediaElementSource(a);
            recMusicDest = recAudioCtx.createMediaStreamDestination();
            src.connect(recMusicDest);
            src.connect(recAudioCtx.destination); // 用户照样听得到
        }
        if (recAudioCtx.state === 'suspended') recAudioCtx.resume().catch(() => {});
        const tracks = recMusicDest.stream.getAudioTracks();
        return tracks.length ? tracks[0] : null;
    } catch (e) { return null; }
}

/** 一首播完自动下一首（循环歌单）。歌单为空时什么都不做。 */
export function nextSong() {
    if (!SONGS.length) return;
    const cur = currentTrack().name;
    const i = SONGS.findIndex((x) => x.name === cur);
    const next = SONGS[(i + 1) % SONGS.length];
    selectSong(next.name);
}

export function setMusicGroup(group) {
    if (!TRACKS[group]) return;
    // 已经在该组默认曲上（且没手动换过歌），不用动，避免同一首歌重头再放
    if (group === currentGroup && !manualSong) return;
    currentGroup = group;
    // 换形状就是换主题：歌跟着形状走，之前手动选的歌不再保留
    manualSong = null;
    const a = ensureAudio();
    a.src = TRACKS[group].file;
    if (on) { a.play().catch(() => {}); startLyrics(); }
    const sel = document.getElementById('song-select');
    if (sel) sel.value = TRACKS[group].name;
    updateButton();
}

/** 从头放当前这首歌：录视频从头开始录的时候用，歌也从头放（表单里选的那首）。 */
export function restartCurrentSong() {
    resumeRecCtx();
    const a = ensureAudio();
    if (!a) return; // 没配歌就不用从头放
    a.currentTime = 0;
    if (on) { a.play().catch(() => {}); startLyrics(); }
}

/** 客户在选歌下拉框里手动挑一首。 */
export function selectSong(name) {
    const t = SONGS.find((x) => x.name === name);
    if (!t) return;
    resumeRecCtx();
    manualSong = t;
    const wasOn = on;
    if (audio) { audio.src = t.file; if (wasOn) { audio.play().catch(() => {}); startLyrics(); } }
    const sel = document.getElementById('song-select');
    if (sel) sel.value = t.name;
    updateButton();
}

let customAudio = null; // {name, file, dataUrl} 客户自己上传的歌
export function getCustomAudio() { return customAudio; }

/** 客户上传自己的音频：加进歌单并立即播放。file 是 File 对象。 */
export async function addCustomSong(file) {
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 20) || '我的音乐';
    const dataUrl = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(file);
    });
    // 替换掉之前上传的歌（只保留一首自定义）
    const oldIdx = SONGS.findIndex((x) => x.custom);
    if (oldIdx >= 0) SONGS.splice(oldIdx, 1);
    const track = { name: '🎵 ' + name, file: dataUrl, custom: true };
    SONGS.push(track);
    customAudio = { name: track.name, dataUrl };
    populateSongSelect();
    selectSong(track.name);
    return track.name;
}

export function populateSongSelect() {
    const sel = document.getElementById('song-select');
    if (!sel) return;
    sel.innerHTML = '';
    if (!SONGS.length) {
        // 没配歌：下拉框里放一句提示，而不是空白（空白看起来像坏了）
        const o = document.createElement('option');
        o.value = ''; o.textContent = '（没有音乐 — 把 mp3 放进 music/ 文件夹）';
        o.disabled = true;
        sel.appendChild(o);
        sel.value = '';
        return;
    }
    for (const t of SONGS) {
        const o = document.createElement('option');
        o.value = t.name; o.textContent = t.name;
        sel.appendChild(o);
    }
    sel.value = currentTrack().name;
    sel.addEventListener('change', () => selectSong(sel.value));
}

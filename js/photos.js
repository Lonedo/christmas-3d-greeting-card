/**
 * 照片：加载、做成金框拍立得、斐波那契球壳环绕形状排布。
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { mainGroup } from './scene.js';
import { Particle, particleSystem } from './particle.js';
import { createPlaceholderTexture } from './utils.js';

/**
 * 黄金角。照片沿球壳排布时叠加黄金角，保证任意数量都均匀散开，
 * 不会在某一圈上扎堆。
 */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const photoMeshGroup = new THREE.Group();
const textureLoader = new THREE.TextureLoader();

// 框体几何/材质共享，每张照片只新建一个平面
const FRAME_GEO = new THREE.BoxGeometry(1.4, 1.4, 0.05);
const FRAME_MAT = new THREE.MeshStandardMaterial({
    color: CONFIG.colors.champagneGold,
    metalness: 1.0,
    roughness: 0.1,
});

let layoutQueued = false;

// 客户自己写的字：画在每张照片底部（拍立得题字）。新照片进来也立刻带上。
let currentCaption = '';
const captionedPhotos = [];

/** 把一张图画进题字画布（长边最多 1200px），返回画布 + 上下文。 */
function makeCaptionCanvas(src) {
    const w = src.naturalWidth || src.width;
    const h = src.naturalHeight || src.height;
    const scale = Math.min(1, 1200 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    return { canvas, ctx };
}

/** 在画布底部画一条渐变底 + 客户的字（最多两行，居中）。 */
function drawCaption(ctx, canvas, text) {
    if (!text) return;
    const size = Math.max(28, Math.round(canvas.width / 16));
    ctx.font = `bold ${size}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 最多两行：先按宽度断行
    const maxW = canvas.width * 0.86;
    const lines = [];
    let line = '';
    for (const ch of text) {
        if (ctx.measureText(line + ch).width > maxW && line) {
            lines.push(line);
            line = ch;
            if (lines.length === 2) break;
        } else {
            line += ch;
        }
    }
    if (line && lines.length < 2) lines.push(line);
    const bandH = size * 1.1 * lines.length + size * 0.9;
    const grad = ctx.createLinearGradient(0, canvas.height - bandH, 0, canvas.height);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, canvas.height - bandH, canvas.width, bandH);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 6;
    lines.forEach((ln, i) => {
        ctx.fillText(ln, canvas.width / 2, canvas.height - bandH + size * 0.55 + i * size * 1.1 + size * 0.45);
    });
    ctx.shadowBlur = 0;
}

/** 重画一张题字画布（原图 + 当前的客户字），并通知贴图更新。 */
function redrawCaption(entry) {
    const { canvas, ctx, src } = entry;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    drawCaption(ctx, canvas, currentCaption);
    entry.texture.needsUpdate = true;
}

/** 客户改字时调用：所有照片重画一遍。空字 = 不题字。 */
export function setPhotoCaption(text) {
    currentCaption = (text || '').trim();
    captionedPhotos.forEach(redrawCaption);
}

/**
 * 文字卡：客户写给朋友的话，画成一张贺卡放进场景，和照片一样环绕、能点开、能切、能收集、能分享。
 * 卡面 900×1200，深底金边，文字居中自动换行。
 */
export function addTextCard(text) {
    const msg = (text || '').trim();
    if (!msg) return false;
    if (photoCount() >= CONFIG.photos.maxCount) return false;
    const canvas = document.createElement('canvas');
    canvas.width = 900; canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    // 深底
    const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bg.addColorStop(0, '#1a1033');
    bg.addColorStop(0.55, '#241a4a');
    bg.addColorStop(1, '#120a24');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // 金边
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.85)';
    ctx.lineWidth = 6;
    ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);
    // 顶部小心心
    ctx.font = '64px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('💌', canvas.width / 2, 130);
    // 正文：自动换行，居中
    ctx.fillStyle = '#ffe9a8';
    const maxW = canvas.width - 160;
    let size = 54;
    ctx.font = `bold ${size}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
    // 字太多就缩小，保证放得下
    while (ctx.measureText(msg).width > maxW * 3 && size > 30) {
        size -= 2;
        ctx.font = `bold ${size}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
    }
    const lines = [];
    let line = '';
    for (const ch of msg) {
        if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; }
        else line += ch;
    }
    if (line) lines.push(line);
    const lineH = size * 1.6;
    const totalH = lines.length * lineH;
    let y = (canvas.height - totalH) / 2 + lineH / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 8;
    for (const ln of lines) { ctx.fillText(ln, canvas.width / 2, y); y += lineH; }
    ctx.shadowBlur = 0;
    // 底部署名
    ctx.font = '32px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(255, 233, 168, 0.75)';
    ctx.fillText('— 我', canvas.width / 2, canvas.height - 110);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return addPhotoToScene(texture, { skipCaption: true, meta: { isTextCard: true, text: msg } });
}

export function initPhotos() {
    mainGroup.add(photoMeshGroup);
}

/** 海报用的照片缩略图：返回所有带题字的照片画布（原图，不压缩）。 */
export function getPhotoCanvases() {
    return captionedPhotos.map((e) => e.canvas).filter(Boolean);
}

/** 把当前所有照片压缩成 JPEG data URL（用于分享上传；原图不上传）。 */
export async function getSharePhotos() {
    const srcs = captionedPhotos.map((e) => e.src).filter(Boolean);
    const out = [];
    for (const src of srcs.slice(0, 12)) {
        const url = await compressToJpeg(src, 800, 0.75);
        if (url) out.push(url);
    }
    return out;
}

function compressToJpeg(src, maxEdge, quality) {
    return new Promise((resolve) => {
        try {
            const w = src.naturalWidth || src.width;
            const h = src.naturalHeight || src.height;
            if (!w || !h) { resolve(null); return; }
            const scale = Math.min(1, maxEdge / Math.max(w, h));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(w * scale);
            canvas.height = Math.round(h * scale);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
            canvas.toBlob((blob) => {
                if (!blob) { resolve(null); return; }
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(blob);
            }, 'image/jpeg', quality);
        } catch (e) {
            resolve(null);
        }
    });
}

/** 加载分享里的照片（替代默认示例图）。 */
export async function loadSharedPhotos(urls) {
    await Promise.all(urls.map((u) => loadPhoto(u)));
}

export function photoCount() {
    return photoMeshGroup.children.length;
}

/** 清空重设：把场景里所有照片/文字卡都拿掉（含已切掉的），回到一张都没有的状态。 */
/* ---------- 上传照片持久化：存 IndexedDB，刷新也不丢 ---------- *
 * 预设图不用存（服务器 manifest 里有）；只存客户自己传的图。
 * 存不进（比如隐私模式、空间满了）也不报错，图照常能玩，只是刷新后不恢复。 */
const UPLOAD_DB = 'greeting-card-photos';
const UPLOAD_STORE = 'uploads';
let uploadDbPromise = null;
function openUploadDb() {
    if (uploadDbPromise) return uploadDbPromise;
    uploadDbPromise = new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) { reject(new Error('no indexedDB')); return; }
        const req = indexedDB.open(UPLOAD_DB, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(UPLOAD_STORE)) db.createObjectStore(UPLOAD_STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return uploadDbPromise;
}
async function saveUploadPhoto(file) {
    try {
        const db = await openUploadDb();
        const id = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
        await new Promise((resolve, reject) => {
            const tx = db.transaction(UPLOAD_STORE, 'readwrite');
            tx.objectStore(UPLOAD_STORE).put({ id, name: file.name || 'photo', type: file.type, blob: file, addedAt: Date.now() });
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
        return id;
    } catch (e) {
        console.warn('[shapes] 上传照片存不进 IndexedDB（刷新后会丢）：', e);
        return null;
    }
}
async function loadUploadPhotos() {
    try {
        const db = await openUploadDb();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(UPLOAD_STORE, 'readonly');
            const req = tx.objectStore(UPLOAD_STORE).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    } catch (e) { return []; }
}
async function clearUploadPhotos() {
    try {
        const db = await openUploadDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(UPLOAD_STORE, 'readwrite');
            tx.objectStore(UPLOAD_STORE).clear();
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
    } catch (e) { /* 清不掉就算了 */ }
}

/* ---------- 单张照片删除：传多了、或只想留自己的图 ---------- *
 * 上传的删 IndexedDB 里那份；预设的记到 localStorage，下次打开不再加载。
 * 点「清空重设」会把这份删除记录也清掉，预设图恢复成默认的 5 张。 */
const DELETED_PRESETS_KEY = 'langone_deleted_presets';
function getDeletedPresets() {
    try { const l = JSON.parse(localStorage.getItem(DELETED_PRESETS_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
function addDeletedPreset(name) {
    try {
        const list = getDeletedPresets();
        if (!list.includes(name)) { list.push(name); localStorage.setItem(DELETED_PRESETS_KEY, JSON.stringify(list)); }
    } catch {}
}
function clearDeletedPresets() {
    try { localStorage.removeItem(DELETED_PRESETS_KEY); } catch {}
}
async function deleteUploadPhoto(id) {
    try {
        const db = await openUploadDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(UPLOAD_STORE, 'readwrite');
            tx.objectStore(UPLOAD_STORE).delete(id);
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
    } catch {}
}
/** 删一张照片：从场景里拿掉，持久化那份也删掉。 */
export async function removePhoto(canvas) {
    for (let i = particleSystem.length - 1; i >= 0; i--) {
        const p = particleSystem[i];
        if (p.type !== 'PHOTO') continue;
        const c = p.mesh && p.mesh.userData ? p.mesh.userData.photoCanvas : null;
        if (c !== canvas) continue;
        const meta = (p.mesh.userData && p.mesh.userData.photoMeta) || {};
        photoMeshGroup.remove(p.mesh);
        particleSystem.splice(i, 1);
        const ci = captionedPhotos.findIndex((e) => e.canvas === canvas);
        if (ci >= 0) captionedPhotos.splice(ci, 1);
        if (meta.source === 'upload' && meta.id) await deleteUploadPhoto(meta.id);
        if (meta.source === 'preset' && meta.name) addDeletedPreset(meta.name);
        queueLayout();
        return true;
    }
    return false;
}

export async function clearAllPhotos() {
    for (let i = particleSystem.length - 1; i >= 0; i--) {
        const p = particleSystem[i];
        if (p.type === 'PHOTO') {
            photoMeshGroup.remove(p.mesh);
            particleSystem.splice(i, 1);
        }
    }
    captionedPhotos.length = 0;
    queueLayout();
    // 明确清空：连浏览器里存的那份也删掉，下次打开不再恢复
    await clearUploadPhotos();
    clearDeletedPresets(); // 删掉的预设图也恢复，回到默认的 5 张
}

/**
 * 启动时加载照片。
 *
 * 旧版本会盲扫 `./images/(1..200).jpg`，失败再试 `.png` —— 每次打开页面最多
 * 400 个 404，控制台和 Network 面板直接被刷满。现在改成读一个可选的
 * manifest.json：文件不存在就静默回退到示例图。
 */
export async function loadInitialPhotos() {
    // 客户删掉的预设图不再加载（只用自己的图，就靠这个）
    const deleted = getDeletedPresets();
    const local = (await readManifest()).filter((n) => !deleted.includes(n));

    if (local.length) {
        await Promise.all(local.map((name) => loadPhoto(`./images/${name}`, { photoMeta: { source: 'preset', name } })));
    } else {
        await Promise.all(CONFIG.preload.fallbackImages.map((url) => loadPhoto(url)));
    }

    // 再把客户自己传的图从 IndexedDB 里恢复回来（刷新也不丢）
    const saved = await loadUploadPhotos();
    for (const rec of saved) {
        if (!rec.blob) continue;
        const url = URL.createObjectURL(rec.blob);
        await loadPhoto(url, { photoMeta: { source: 'upload', id: rec.id } });
        URL.revokeObjectURL(url);
    }

    // 一张都没加载成功（离线、或者外链图床挂了）就用本地生成的占位图兜底
    if (photoCount() === 0) {
        console.info('[shapes] 未加载到任何照片，已挂上占位图。把照片放进 ./images/ 并列进 manifest.json 即可替换。');
        for (let i = 0; i < CONFIG.photos.placeholderCount; i++) {
            addPhotoToScene(createPlaceholderTexture(i));
        }
    }
}

async function readManifest() {
    try {
        const res = await fetch(CONFIG.preload.manifest, { cache: 'no-cache' });
        if (!res.ok) return [];
        const list = await res.json();
        return Array.isArray(list) ? list.filter((n) => typeof n === 'string') : [];
    } catch {
        // 没有 manifest 是完全正常的情况，不值得打扰用户
        return [];
    }
}

/** 加载一张图；无论成功失败都 resolve，这样调用方可以等「全部尝试完毕」。 */
function loadPhoto(url, meta) {
    return new Promise((resolve) => {
        textureLoader.load(
            url,
            (texture) => {
                texture.colorSpace = THREE.SRGBColorSpace;
                addPhotoToScene(texture, meta ? { meta } : {});
                resolve(true);
            },
            undefined,
            () => {
                console.warn(`[tree] 照片加载失败：${url}`);
                resolve(false);
            }
        );
    });
}

export function addPhotoToScene(texture, opts = {}) {
    if (photoCount() >= CONFIG.photos.maxCount) {
        texture.dispose();
        return false;
    }

    // 先画进题字画布：客户的字直接合进照片里（原图已拷进画布，旧贴图可以扔了）。
    // 文字卡（opts.skipCaption）不题字，卡面本身就是字。
    let displayTexture = texture;
    const src = texture.image;
    let entry = null;
    if (src && (src instanceof HTMLImageElement || src instanceof HTMLCanvasElement)) {
        const { canvas, ctx } = makeCaptionCanvas(src);
        displayTexture = new THREE.CanvasTexture(canvas);
        displayTexture.colorSpace = THREE.SRGBColorSpace;
        entry = { canvas, ctx, src, texture: displayTexture };
        captionedPhotos.push(entry);
        if (currentCaption && !opts.skipCaption) drawCaption(ctx, canvas, currentCaption);
        texture.dispose();
    }

    // 按原图比例缩放，长边固定 1.2，避免照片被拉变形
    let width = 1.2;
    let height = 1.2;
    if (displayTexture.image) {
        const aspect = displayTexture.image.width / displayTexture.image.height;
        if (aspect > 1) height = width / aspect;
        else width = height * aspect;
    }

    const frame = new THREE.Mesh(FRAME_GEO, FRAME_MAT);
    frame.scale.set(width / 1.2, height / 1.2, 1);

    const photo = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshBasicMaterial({ map: displayTexture, side: THREE.DoubleSide })
    );
    photo.position.z = 0.04;

    const group = new THREE.Group();
    if (entry) group.userData.photoCanvas = entry.canvas;
    // 每张照片一个固定编号，切到它时大图里浮它专属的那句话（按编号取，不随机）
    group.userData.photoIndex = particleSystem.filter((p) => p.type === 'PHOTO').length;
    if (opts.meta) Object.assign(group.userData, opts.meta);
    group.add(frame, photo);
    group.scale.setScalar(0.8);

    photoMeshGroup.add(group);
    particleSystem.push(new Particle(group, 'PHOTO'));

    queueLayout();
    return true;
}

/**
 * 斐波那契球壳：照片均匀环绕在当前形状外围，换什么形状都适用。
 * 每加一张就重排一次是 O(n²)，所以合并到下一个微任务里只跑一次。
 */
function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    queueMicrotask(() => {
        layoutQueued = false;
        updatePhotoLayout();
    });
}

/** 照片位置模式（向导第 2 步选的）：'on-shape' 形状上（默认，原来的排布）/ 'around' 环绕四周 / 'random' 随机分布。 */
let layoutMode = 'on-shape';
export function setPhotoLayoutMode(mode) {
    if (mode !== 'on-shape' && mode !== 'around' && mode !== 'random') return;
    layoutMode = mode;
    updatePhotoLayout();
}
export function getPhotoLayoutMode() { return layoutMode; }

export function updatePhotoLayout() {
    const photos = particleSystem.filter((p) => p.type === 'PHOTO');
    if (!photos.length) return;

    const R = CONFIG.particles.photoOrbit;
    const n = photos.length;

    photos.forEach((p, i) => {
        if (layoutMode === 'random') {
            // 随机分布：球壳上随机取点
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            const rr = R * (0.9 + Math.random() * 0.5);
            p.posShape.set(Math.sin(phi) * Math.cos(theta) * rr, Math.cos(phi) * rr * 0.65, Math.sin(phi) * Math.sin(theta) * rr);
            return;
        }
        // 环绕四周：半径拉大 1.6 倍、高度压扁，照片围成一圈
        const rr = layoutMode === 'around' ? R * 1.6 : R;
        const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2;
        const rxy = Math.sqrt(Math.max(0, 1 - y * y));
        const angle = i * GOLDEN_ANGLE;
        p.posShape.set(Math.cos(angle) * rxy * rr, y * rr * (layoutMode === 'around' ? 0.35 : 0.65), Math.sin(angle) * rxy * rr);
    });
    // 散开时的排布：一排照片正对镜头（z 朝向相机），排成图案，而不是随机乱飞
    photos.forEach((p, i) => {
        const n = photos.length;
        const x = n === 1 ? 0 : (i / (n - 1) - 0.5) * Math.min(18, n * 3.4);
        p.posScatter.set(x, -6.5 + Math.sin(i * 1.7) * 0.8, 14);
    });
}

/** 上传照片时提示：照片只保存在浏览器里，关闭浏览器就会自动删除。 */
let uploadToastTimer = null;
function showUploadToast() {
    const toast = document.getElementById('upload-toast');
    if (!toast) return;
    toast.hidden = false;
    if (uploadToastTimer) clearTimeout(uploadToastTimer);
    uploadToastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
    toast.onclick = () => { toast.hidden = true; if (uploadToastTimer) clearTimeout(uploadToastTimer); };
}

export function handleImageUpload(event) {
    const files = Array.from(event.target.files || []).filter((f) => f.type.startsWith('image/'));

    // 必须在任何早退之前清空：否则用户选了一个筛完为空的文件夹（比如里面都是
    // 浏览器报不出 MIME 的 .heic），再选同一个文件夹时 change 事件根本不会触发，
    // 按钮看起来就像坏了。
    event.target.value = '';

    if (!files.length) return;

    // 上传时提醒：照片只保存在浏览器里，关掉就自动删
    showUploadToast();

    const room = CONFIG.photos.maxCount - photoCount();
    if (room <= 0) {
        console.warn(`[tree] 已达到 ${CONFIG.photos.maxCount} 张上限，忽略本次选择`);
        return;
    }
    if (files.length > room) {
        console.warn(`[tree] 选中 ${files.length} 张，只加载前 ${room} 张（上限 ${CONFIG.photos.maxCount}）`);
    }

    files.slice(0, room).forEach(async (file) => {
        // 先存进 IndexedDB 拿到 id，再进场景：删图的时候能凭 id 把库里那份也删掉。
        const uploadId = await saveUploadPhoto(file);
        // 用 object URL 而不是 FileReader 的 base64：后者会把整张图以字符串
        // 形式多留一份在内存里，选文件夹时很容易把内存吃满。
        const url = URL.createObjectURL(file);
        textureLoader.load(
            url,
            (texture) => {
                texture.colorSpace = THREE.SRGBColorSpace;
                addPhotoToScene(texture, { meta: { photoMeta: { source: 'upload', id: uploadId } } });
                URL.revokeObjectURL(url);
            },
            undefined,
            () => {
                console.warn(`[tree] 无法读取 ${file.name}`);
                URL.revokeObjectURL(url);
            }
        );
    });
}

# 互动圣诞贺卡 · Interactive Greeting Card

**一页可以玩的圣诞贺卡：照片聚成圣诞树 / 月亮 / 爱心等形状，划一下切开照片、集齐词句，还能录视频、生成海报发给朋友。**

[▶ 在线体验（完整版）](https://ai.lang.one/shapes/) · [开源版](https://lonedo.github.io/christmas-3d-greeting-card/) · [📖 手把手教程](./TUTORIAL.md)

[![Live Demo](https://img.shields.io/badge/demo-live-d4af37?style=flat-square)](https://ai.lang.one/shapes/) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) [![Three.js](https://img.shields.io/badge/three.js-r160-000000?style=flat-square&logo=three.js&logoColor=white)](https://threejs.org) [![MediaPipe](https://img.shields.io/badge/MediaPipe-hand%20tracking-00897B?style=flat-square)](https://developers.google.com/mediapipe)

---

哈喽！这是一个可以玩的圣诞贺卡。✨

照片粒子聚成圣诞树、月亮、爱心、铃铛等 8 种形状，划一下切开照片、集齐 10 个词句，还能录视频、生成海报发给朋友。

纯前端，没有框架，没有构建步骤，**打开网页就能玩**。开源版不带音乐和照片（版权原因），按下面换自己的；想直接看完整效果，去 [ai.lang.one/shapes](https://ai.lang.one/shapes/)。

<video src="https://github.com/Lonedo/christmas-3d-greeting-card/raw/main/demo.mp4" controls width="100%"></video>

## 功能

- **形状聚散**：照片粒子聚成圣诞树、月亮、爱心、铃铛、人物、天河等 8 种形状，散开成你写的字
- **划切照片**：按住鼠标 / 手指快速划过照片，把它切下来看大图，收集到右下角
- **集齐词句**：切照片时掉出 10 个词（I miss you、想你、念念不忘……），集齐有汇总和深情对白（6 个模板随机）
- **手势控制**（可选，需摄像头）：握拳聚形、张开散开、捏合看照片、比心触发彩蛋
- **录视频**：点「录视频」从头开始录（形状重聚、音乐重放），分段暂停、自动演示，下载 mp4 / webm
- **保存图片 / 生成海报**：明信片样式，带 to: 称呼、祝福语和署名（手写体）
- **分享**：需要自备后端（见下）；没后端时自动降级为复制本页链接
- **自定义**：换自己的照片、音乐、文案、模板；粒子可切换圆点 / 雪花；水印可开关
- **需要联网**：Three.js、MediaPipe 从 CDN 加载（和上游原仓库一样），Google Fonts 的手写体也是在线的，加载不到会自动用系统楷体；想离线用，把库下到本地 `vendor/` 再改 `index.html` 的 importmap

## 快速开始

```bash
# 1. 克隆
git clone https://github.com/Lonedo/christmas-3d-greeting-card.git
cd christmas-3d-greeting-card

# 2. 本地跑起来（任选一种，浏览器直接打开 index.html 会因为 ES Module 跨域报错，必须用服务器）
python3 -m http.server 8000
# 或
npx serve .

# 3. 打开 http://localhost:8000
```

> 需要摄像头手势时，请用 `https` 或 `localhost` 打开（浏览器要求安全上下文）。

## 换自己的照片

1. 把照片放进 `images/`（jpg / png 都行）
2. 在 `images/manifest.json` 里列出文件名，例如：
   ```json
   ["photo-01.jpg", "photo-02.jpg", "photo-03.jpg"]
   ```
   参考 `images/manifest.example.json`。`manifest.json` 为空时，页面会自动挂 5 张本地生成的占位图。
3. 也可以直接在页面上点「上传照片」（存在浏览器 IndexedDB 里，刷新不丢；点「清空重设」才删掉）。
4. 收集角每张小图右上角有 ×，点一下删掉那张；删掉的预设图下次打开不再加载（点「清空重设」恢复）。

## 换自己的音乐

开源版不带任何音乐文件（版权原因）。没放歌的时候，音乐按钮和选歌框是空的，页面不会报错，照常能玩。

1. 把 mp3 放进 `music/`
2. 在 `js/config.js` 的 `songs` 里加一行，例如：
   ```js
   { name: '我的歌', file: './music/my-song.mp3' },
   ```
3. 在 `js/music.js` 的 `SONGS` 里加同样的一行（两处都要改，选歌框用的是 `music.js` 里的）
4. 想在画面下方显示歌词，在 `js/music.js` 的 `LYRICS` 里加一行：
   ```js
   '我的歌': { artist: '歌手名', lines: ['第一句', '第二句'] },
   ```
5. 切片 / 集齐 / 比心音效：开源版没带音效文件，都是静音。想加的话，把 mp3 放进 `music/`，在 `js/music.js` 的 `getSliceClip` / `getCompleteClip` / `getHeartClip` 里返回文件路径。
6. 注意版权：不要把没版权的商业歌曲放进公开仓库。

## 改品牌 / 称呼

- 品牌名（水印、保存的图片、海报）：`js/config.js` 里的 `brand`，默认 `'Greeting Card'`
- 默认散开文字：`js/config.js` 里的 `textDefault`，默认 `'想你'`
- 对方称呼 / 本人署名默认值：在 `index.html` 里改 `recipient-input` / `sign-input` 的 `value`
- 彩蛋：输入框里打 `miss you` 会触发忧郁蓝「I miss you, Do you know?」

## 分享后端（可选）

点「分享」默认调 `POST /api/share/create`（传文字、形状、歌曲、照片 base64），成功后返回一个 30 天有效的短链接并自动复制。

开源版默认没有这个后端，点「分享」时会**自动降级**：复制当前页面链接（朋友打开能看到同一页，但照片不会跟着走），并提示未配置后端。页面不会报错。

想接自己的后端，实现两个接口即可（返回 JSON）：

```
POST /api/share/create
  请求：{ page, text, shape, song, recipient, photos: [base64...] }
  返回：{ code, url, expires_in_days }

GET /api/share/:code
  返回：{ text, shape, song, recipient, photos: [url...], expires_in_days, expires_at }
```

朋友打开 `?share=<code>` 时，页面会自动请求 `GET /api/share/:code` 还原内容。

## 赞赏码（可选）

开源版默认没有赞赏功能（按钮和弹窗已移除，不会报错）。想加自己的收款码：

1. 把收款码图片存为 `images/tip-qr.jpg`
2. 在 `index.html` 里恢复 `#tip-modal` 弹窗和 `#tip-btn` 按钮（可参考 git 历史）
3. 或者直接在页面上加一个链接到你的打赏页

## 目录结构

```
index.html          入口
css/style.css       全部样式
js/                 页面逻辑（config.js 是总配置，先看它）
  config.js         品牌、音乐、模板、文案等总配置
  music.js          背景音乐、歌词、音效
  ui.js             表单、收集角、分享、录像按钮等
  capture.js        保存图片 / 生成海报
  record.js         录视频（MediaRecorder + 水印）
  photos.js         照片加载、上传、IndexedDB 持久化
  shapes.js         8 种形状的粒子采样
  slice.js          划切、词句发现
  ...
images/             预设照片（manifest.json 列出；为空时用占位图）
  manifest.example.json
  shape-*.svg       形状图标
music/              放你自己的 mp3（开源版不带音乐文件，见「换自己的音乐」）
assets/             放你自己的社交分享预览图 og-image.png（可选；index.html 里有注释说明）
```

## 协议与致谢

- 本项目采用 [MIT 协议](LICENSE)。
- MIT 协议。由 LangBot Agent 全网搜索 GitHub 项目，本项目基于该仓库修改，人类操作修改者 Lang.One。实际执行编辑代码：Bot Agent。感谢 GitHub 原作者，感谢 AIGC，感谢 Bot！
- Three.js（MIT）、MediaPipe Tasks Vision（Apache 2.0）从 CDN 加载，见 `index.html` 的 importmap。

---

**Merry Christmas! 🎅**

如果你觉得这项目有点意思，欢迎 Star ⭐，或者 Fork 改成你喜欢的颜色！更多作品见 [ai.lang.one](https://ai.lang.one)。

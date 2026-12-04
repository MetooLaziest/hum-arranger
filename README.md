# 哼调 · Hum Arranger

用手机录一段清唱，先听 Basic Pitch 识别出的旋律，再给同一次演唱切换三种伴奏。录音、模型推理、试听和 WAV 导出均在浏览器本机完成。无需账号、API Key 或云端 GPU。

**[打开手机编曲台](https://metoolaziest.github.io/hum-arranger/)** · [反馈设备与手感](https://github.com/MetooLaziest/hum-arranger/issues)

<img src="docs/mobile.png" alt="哼调录音台，已完成一段示例的识别并选中轻乐队" width="340">

## 玩一次

1. 点「开始录音」，唱完点「结束录音」。也可选择一段手机录音或点「试用合成示例」。最长 60 秒，文件上限 40 MB，实际格式取决于浏览器解码能力。麦克风需要 HTTPS 或本机 localhost，以及浏览器授权。
2. 识别完成后点播放，先听单音合成器演奏的旋律，也可切到「原始人声」对照。播放时切换版本或拖动进度条，便于对比同一句。
3. 选「暖钢琴」「木拨弦」或「轻乐队」，即可听到原唱配上对应编曲。选「原唱 + 伴奏」或「仅伴奏」后导出 WAV（32 kHz、单声道、16 位 PCM）。在手机上从浏览器下载列表保存或分享。

靠近麦克风、选一段单人清唱效果更容易判断。气声、颤音、环境音乐和很自由的节奏可能让模型漏音、拆音或产生不贴合的和弦。内置示例为原创合成音频，和自己的录音走同一模型流程。

## 怎么工作

- [模型推理](src/infer.js) 使用 Spotify Basic Pitch 官方预训练权重。输入转换为 22,050 Hz 单声道，在独立 Worker 中用 TensorFlow.js WASM 推理；不支持时尝试 CPU。一次任务完成后释放 Worker。模型与运行时由本站提供。
- [旋律与和弦](src/music.js) 从多音符结果整理单声部旋律，用音符时长与起音间隔估计调和拍速，在乐句内按重叠时长选择三和弦，遇到较长停顿重新起拍。
- [合成与导出](src/sound.js) 以同一份和声计划分别演奏钢琴和弦、分解拨弦和贝斯鼓组。乐器由程序合成，录音保留原演唱的时值与音高。编配采用规则，首版不包含歌词转写、生成式整曲模型或自动修音。

## 本地运行与部署

需要 Node.js 22.12+ 和 npm。

~~~sh
npm ci
npm run dev
~~~

打开终端显示的本机地址。手机可访问已部署的 HTTPS 页面。执行 `npm test` 检查旋律整理、伴奏与 WAV 输出。执行 `npm run build` 后，`dist/` 包含可部署到静态网站的全部文件。GitHub Pages 工作流在推送到 main 时构建并发布。

本站应用代码使用 [MIT](LICENSE)。[Spotify Basic Pitch](https://github.com/spotify/basic-pitch-ts) 和 TensorFlow.js 采用 Apache 2.0；模型和依赖的许可证随构建写入 `vendor/THIRD-PARTY.txt`。首次安装依赖需要联网；访问网页时仅从同一站点加载资源。录音与试听结果仅在当前页面内存中保存，关闭或换一段前请导出需要的版本。

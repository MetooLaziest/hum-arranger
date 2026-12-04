import { RATE, VOCAL_GAIN, BACK_GAIN, demo, wav } from "./sound.js";

const $ = (id) => document.getElementById(id);
const modes = [...document.querySelectorAll("[data-mode]")];
const names = {
  original: "原始人声",
  melody: "识别旋律",
  piano: "暖钢琴",
  pluck: "木拨弦",
  band: "轻乐队",
};
const arrangements = ["piano", "pluck", "band"];
const paint = $("scope").getContext("2d");
let ctx,
  worker,
  recorder,
  stream,
  meter,
  micSource,
  autoStop,
  recordingSince,
  asking = false;
let generation = 0,
  active = "melody",
  buffers = {},
  sources = [],
  position = 0,
  began = 0;
let waveform = [],
  duration = 0,
  sourceName = "",
  previousTick = 0,
  playIntent = 0;
const fmt = (t) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");

function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  return ctx;
}
function unlock() {
  const c = audio();
  return c.state === "running" ? Promise.resolve() : c.resume();
}
function message(s) {
  $("notice").textContent = s;
}
function lamp(s, hot = false) {
  $("lamp").textContent = s;
  $("lamp").classList.toggle("active", hot);
}
function controls() {
  const locked = Boolean(recorder || asking);
  for (const btn of modes) {
    btn.disabled = locked || !buffers[btn.dataset.mode];
    btn.setAttribute("aria-pressed", String(active === btn.dataset.mode));
  }
  $("play").disabled = $("seek").disabled = locked || !buffers[active];
  $("save").disabled = $("format").disabled =
    locked || !arrangements.includes(active) || !buffers[active];
  $("upload").disabled = $("example").disabled = locked;
  $("record").disabled = asking || (recorder && recorder.state !== "recording");
  $("record").classList.toggle("on", Boolean(recorder));
  $("record").querySelector("span").textContent = recorder
    ? "结束录音"
    : asking
      ? "等待麦克风…"
      : "开始录音";
  $("track").textContent = buffers[active] ? names[active] : "等待音轨";
  $("play").textContent = sources.length ? "Ⅱ" : "▶";
  $("play").setAttribute("aria-label", sources.length ? "暂停" : "播放");
}
function clock(t) {
  $("clock").textContent = fmt(t).padStart(5, "0");
}
function draw(peaks, at = 0) {
  const w = $("scope").width,
    h = $("scope").height;
  paint.clearRect(0, 0, w, h);
  paint.strokeStyle = "#6b805b";
  paint.lineWidth = 1;
  paint.beginPath();
  paint.moveTo(0, h / 2);
  paint.lineTo(w, h / 2);
  paint.stroke();
  if (!peaks.length) return;
  const dx = w / peaks.length;
  paint.fillStyle = "#355238";
  peaks.forEach((v, i) => {
    const height = Math.max(2, v * h * 0.88);
    paint.fillRect(i * dx, (h - height) / 2, Math.max(1, dx * 0.64), height);
  });
  if (at > 0) {
    paint.fillStyle = "#a3442e";
    paint.fillRect(w * at, 0, 3, h);
  }
}
function peaks(samples, n) {
  const step = Math.max(1, Math.floor(samples.length / n));
  return Array.from({ length: n }, (_, i) => {
    let peak = 0;
    for (
      let j = i * step;
      j < Math.min(samples.length, (i + 1) * step);
      j += Math.max(1, Math.floor(step / 250))
    )
      peak = Math.max(peak, Math.abs(samples[j]));
    return Math.min(1, peak * 1.45);
  });
}
function current() {
  return sources.length
    ? Math.min(duration, ctx.currentTime - began)
    : position;
}
function stop() {
  playIntent++;
  position = current();
  for (const s of sources) {
    s.onended = null;
    try {
      s.stop();
    } catch {}
    s.disconnect();
  }
  sources = [];
  controls();
}
async function play(from = position) {
  if (!buffers[active]) return;
  stop();
  const id = playIntent;
  try {
    await unlock();
  } catch {
    message("无法开启音频，请再点一次播放。");
    return;
  }
  if (id !== playIntent) return;
  position = from >= duration - 0.01 ? 0 : Math.max(0, from);
  const mix = arrangements.includes(active);
  const layers = mix
    ? [
        [buffers.original, VOCAL_GAIN],
        [buffers[active], BACK_GAIN],
      ]
    : [[buffers[active], 1]];
  const when = ctx.currentTime + 0.015;
  sources = layers.map(([b, volume]) => {
    const s = ctx.createBufferSource(),
      g = ctx.createGain();
    s.buffer = b;
    g.gain.value = volume;
    s.connect(g);
    g.connect(ctx.destination);
    s.start(when, position);
    return s;
  });
  sources[0].onended = () => {
    stop();
    position = 0;
    showPosition();
  };
  began = when - position;
  controls();
  showPosition();
}
function showPosition() {
  const t = Math.max(0, current());
  $("position").textContent = fmt(t);
  $("seek").value = String(t);
  draw(waveform, duration ? t / duration : 0);
}
function select(mode) {
  if (!buffers[mode]) return;
  const playing = Boolean(sources.length),
    t = current();
  stop();
  active = mode;
  position = t;
  controls();
  if (playing) void play(t);
}
function cancelAnalysis() {
  generation++;
  worker?.terminate();
  worker = null;
  $("progress").hidden = true;
}
function begin(label) {
  cancelAnalysis();
  stop();
  buffers = {};
  active = "melody";
  duration = 0;
  position = 0;
  waveform = [];
  sourceName = label;
  $("source").textContent = label;
  lamp("准备音频");
  clock(0);
  showPosition();
  controls();
  message("正在读取音频…");
  return generation;
}
function failed(id, why) {
  if (id !== generation) return;
  cancelAnalysis();
  lamp("可重新选择");
  message(why);
  if (buffers.original) active = "original";
  controls();
}
function bufferOf(samples, rate) {
  const b = audio().createBuffer(1, samples.length, rate);
  b.copyToChannel(samples, 0);
  return b;
}
async function resample(input, rate, seconds) {
  const off = new OfflineAudioContext(
    1,
    Math.max(1, Math.round(seconds * rate)),
    rate,
  );
  const src = off.createBufferSource();
  src.buffer = input;
  src.connect(off.destination);
  src.start();
  return off.startRendering();
}
async function analyze(input, id) {
  if (id !== generation) return;
  if (input.duration < 0.45) return failed(id, "音频太短，请至少唱一小句。");
  // Mic containers can include a few trailing milliseconds after the 60 s timer.
  if (input.duration > 60.55)
    return failed(id, "这段超过 60 秒，请截取一段清唱后再选择。");
  try {
    const secs = Math.min(60, input.duration);
    const original = await resample(input, RATE, secs);
    if (id !== generation) return;
    buffers.original = original;
    duration = original.duration;
    $("seek").max = duration;
    clock(duration);
    waveform = peaks(original.getChannelData(0), 160);
    showPosition();
    controls();
    const down = await resample(original, 22050, duration);
    if (id !== generation) return;
    const samples = down.getChannelData(0).slice();
    if (!samples.some((x) => Math.abs(x) > 0.001))
      return failed(id, "这段录音几乎没有声音，请靠近麦克风再试。");
    $("progress").hidden = false;
    $("progress").value = 0;
    lamp("识别中");
    message("正在本机用 Basic Pitch 识别旋律。首次使用需下载模型…");
    worker = new Worker(new URL("./infer.js", import.meta.url), {
      type: "module",
    });
    worker.onerror = () =>
      failed(id, "无法加载识别引擎，请刷新或换用新版浏览器。");
    worker.onmessage = ({ data }) => {
      if (id !== generation) return;
      if (data.error) {
        console.warn(data.detail);
        failed(id, data.error);
        return;
      }
      if ("progress" in data) {
        $("progress").value = data.progress;
        return;
      }
      worker.terminate();
      message("正在根据旋律编配三种伴奏…");
      lamp("编曲中");
      worker = new Worker(new URL("./render.js", import.meta.url), {
        type: "module",
      });
      worker.onerror = () => failed(id, "编曲没有完成，请尝试更短的录音。");
      worker.onmessage = ({ data: result }) => {
        if (id !== generation) return;
        worker.terminate();
        worker = null;
        $("progress").hidden = true;
        if (!result.count)
          return failed(id, "未辨认出稳定音符。请用单人清唱，靠近麦克风再试。");
        for (const [k, samples] of Object.entries(result.tracks))
          buffers[k] = bufferOf(samples, RATE);
        stop();
        active = "melody";
        position = 0;
        lamp("已完成");
        message(
          "识别到 " +
            result.count +
            " 个音符。先播放旋律，再切换伴奏听原唱合奏。",
        );
        controls();
        showPosition();
      };
      worker.postMessage({ events: data.notes, frames: original.length });
    };
    worker.postMessage(
      { samples, base: new URL("./vendor/", document.baseURI).href },
      [samples.buffer],
    );
  } catch (err) {
    console.warn(err);
    failed(id, "这段音频处理失败，请换一段较短的录音。");
  }
}
async function decode(blob, label) {
  const id = begin(label);
  try {
    if (blob.size > 40 * 1024 * 1024)
      return failed(id, "文件超过 40 MB，请选择更短的音频。");
    const data = await blob.arrayBuffer();
    if (id !== generation) return;
    const b = await audio().decodeAudioData(data);
    await analyze(b, id);
  } catch {
    failed(id, "浏览器无法读取这段音频，请尝试 WAV、MP3 或 M4A。");
  }
}
function releaseMic() {
  clearTimeout(autoStop);
  micSource?.disconnect();
  micSource = null;
  meter = null;
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
}
async function record() {
  if (recorder) {
    if (recorder.state === "recording") {
      recorder.stop();
      controls();
    }
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    message("此浏览器无法录音，可以选择手机里的音频文件。");
    return;
  }
  stop();
  asking = true;
  controls();
  try {
    await unlock();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find(
      (t) => MediaRecorder.isTypeSupported(t),
    );
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks = [];
    r.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    r.onerror = () => {
      r.onstop = null;
      releaseMic();
      recorder = null;
      lamp("录音失败");
      controls();
      message("录音中断，请再录一次或选择文件。");
    };
    r.onstop = () => {
      releaseMic();
      recorder = null;
      controls();
      void decode(new Blob(chunks, { type: r.mimeType }), "我的清唱");
    };
    micSource = audio().createMediaStreamSource(stream);
    meter = audio().createAnalyser();
    meter.fftSize = 512;
    micSource.connect(meter);
    begin("我的清唱");
    recorder = r;
    r.start();
    recordingSince = performance.now();
    autoStop = setTimeout(() => {
      if (r.state === "recording") r.stop();
    }, 60000);
    lamp("录音中", true);
    message("正在录音，唱完后点「结束录音」。");
  } catch (err) {
    recorder = null;
    releaseMic();
    message(
      err.name === "NotAllowedError"
        ? "麦克风权限未开启，可以允许录音，或直接选择音频文件。"
        : "未能打开麦克风，可以直接选择音频文件。",
    );
  } finally {
    asking = false;
    controls();
  }
}
$("record").onclick = () => void record();
$("upload").onclick = () => $("file").click();
$("file").onchange = () => {
  const f = $("file").files[0];
  $("file").value = "";
  if (f) void decode(f, f.name);
};
$("example").onclick = () => {
  const id = begin("示例 · 合成哼唱");
  void analyze(bufferOf(demo(), RATE), id);
};
for (const b of modes) b.onclick = () => select(b.dataset.mode);
$("play").onclick = () => {
  if (sources.length) stop();
  else void play();
};
$("seek").oninput = () => {
  const v = Number($("seek").value);
  if (sources.length) void play(v);
  else {
    position = v;
    showPosition();
  }
};
$("save").onclick = () => {
  if (!arrangements.includes(active) || !buffers[active]) return;
  const mix = $("format").value === "mix";
  const data = wav(
    buffers.original.getChannelData(0),
    buffers[active].getChannelData(0),
    mix,
  );
  const link = document.createElement("a"),
    url = URL.createObjectURL(new Blob([data], { type: "audio/wav" }));
  link.href = url;
  link.download =
    sourceName.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "-") +
    "-" +
    names[active] +
    (mix ? "-合奏" : "-伴奏") +
    ".wav";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  message("WAV 已准备下载。手机浏览器也可在下载预览中存储或分享。");
};
const live = new Float32Array(512);
function tick(now) {
  if (now - previousTick > 80) {
    previousTick = now;
    if (recorder && meter) {
      clock(Math.min(60, (now - recordingSince) / 1000));
      meter.getFloatTimeDomainData(live);
      draw(peaks(live, 100));
    } else if (sources.length) showPosition();
  }
  requestAnimationFrame(tick);
}
window.addEventListener("pagehide", () => {
  cancelAnalysis();
  if (recorder) {
    recorder.onstop = null;
    if (recorder.state === "recording") recorder.stop();
  }
  recorder = null;
  releaseMic();
  stop();
});
controls();
draw([]);
requestAnimationFrame(tick);

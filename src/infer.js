import {
  BasicPitch,
  outputToNotesPoly,
  noteFramesToTime,
} from "@spotify/basic-pitch";
import * as tf from "@tensorflow/tfjs";
import { setWasmPaths } from "@tensorflow/tfjs-backend-wasm";

// Match Basic Pitch 1.0.1's overlapping input windows. tfjs 3.x's stock
// signal.frame pads via fill() without a dtype, which fails on its WASM backend.
// Explicit zero-filled Float32 windows also avoid many temporary tensors.
class BrowserBasicPitch extends BasicPitch {
  async prepareData(samples) {
    const windowSize = 2 * 22050 - 256;
    const overlap = 30 * 256;
    const hop = windowSize - overlap;
    const count = Math.ceil((samples.length + overlap / 2) / hop);
    const framed = new Float32Array(count * windowSize);
    for (let i = 0; i < count; i++) {
      const start = i * hop - overlap / 2;
      const slice = samples.subarray(
        Math.max(0, start),
        Math.max(0, start + windowSize),
      );
      framed.set(slice, i * windowSize + Math.max(0, -start));
    }
    return [
      tf.tensor3d(framed, [count, windowSize, 1], "float32"),
      samples.length,
    ];
  }
}

async function transcribe(samples, base, backend) {
  if (!(await tf.setBackend(backend))) throw new Error("backend unavailable");
  await tf.ready();
  const recognizer = new BrowserBasicPitch(base + "basic-pitch/model.json");
  const frames = [],
    onsets = [];
  await recognizer.evaluateModel(
    samples,
    (f, o) => {
      frames.push(...f);
      onsets.push(...o);
    },
    (p) => self.postMessage({ progress: Math.round(100 * p) }),
  );
  return noteFramesToTime(outputToNotesPoly(frames, onsets, 0.35, 0.25, 6));
}

self.onmessage = async ({ data: { samples, base } }) => {
  try {
    setWasmPaths(base + "wasm/");
    let notes;
    try {
      notes = await transcribe(samples, base, "wasm");
    } catch (e) {
      console.warn("WASM inference unavailable, trying CPU", e.stack);
      notes = await transcribe(samples, base, "cpu");
    }
    self.postMessage({ notes });
  } catch (err) {
    self.postMessage({
      error: "模型运行失败，请检查网络后重试，或换一段较短的音频。",
      detail: err.message,
    });
  }
};

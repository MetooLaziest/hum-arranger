// Original synthesized instruments; no network-loaded samples or third-party recordings.
export const RATE = 32000;
export const VOCAL_GAIN = 0.78;
export const BACK_GAIN = 0.34;
const tau = 2 * Math.PI;

// A short additive voice with harmonics and per-instrument attack and decay.
function note(out, start, length, pitch, amp, tone) {
  const offset = Math.max(0, Math.round(start * RATE));
  const seconds = Math.min(length, (out.length - offset) / RATE);
  const count = Math.floor(seconds * RATE);
  if (count <= 0) return;
  const freq = 440 * 2 ** ((pitch - 69) / 12),
    step = (tau * freq) / RATE;
  const pluck = tone === "pluck",
    bass = tone === "bass",
    lead = tone === "lead";
  const attack = lead ? 0.016 : 0.007,
    release = Math.min(0.1, seconds * 0.23);
  const decay = Math.exp(
    -(pluck ? 4.3 : bass ? 1.9 : lead ? 0.75 : 2.7) / RATE,
  );
  let env = amp;
  for (let i = 0; i < count; i++) {
    const x = i * step;
    const harmonic = bass
      ? Math.sin(x) + 0.16 * Math.sin(2 * x)
      : Math.sin(x) +
        0.27 * Math.sin(2 * x) +
        (pluck ? 0.3 : 0.1) * Math.sin(3 * x) +
        (pluck ? 0.17 * Math.sin(5 * x) : 0);
    const edge = Math.min(
      1,
      i / (attack * RATE),
      (count - i) / (release * RATE),
    );
    out[offset + i] += harmonic * env * edge;
    env *= decay;
  }
}

function drum(out, start, kind, amp) {
  const offset = Math.round(start * RATE),
    kick = kind === "kick";
  const len = Math.min(
    out.length - offset,
    Math.floor(RATE * (kick ? 0.25 : 0.115)),
  );
  let seed = (offset + 317) | 0,
    prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / RATE;
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    const noise = seed / 2147483648;
    const wave = kick
      ? Math.sin(tau * (50 * t + 1.5 * (1 - Math.exp(-35 * t))))
      : (noise - prev) * 0.55;
    out[offset + i] +=
      wave * amp * Math.exp(-t * (kick ? 18 : 44)) * Math.min(1, t * 800);
    prev = noise;
  }
}

function normalize(out, target) {
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < out.length; i++) out[i] *= target / max;
  return out;
}

export function renderTrack(mode, notes, parts, frames) {
  const out = new Float32Array(frames);
  if (mode === "melody") {
    for (const n of notes)
      note(out, n.start, n.end - n.start, n.pitch, 0.45 + 0.4 * n.amp, "lead");
  } else {
    for (const { start, end, beat, chord } of parts) {
      const length = end - start;
      if (mode === "piano") {
        note(out, start, length, chord[0] - 12, 0.31, "bass");
        chord.forEach((p, i) =>
          note(out, start + 0.017 * i, length - 0.017 * i, p, 0.24, "piano"),
        );
      } else if (mode === "pluck") {
        const pattern = [chord[0] - 12, chord[1], chord[2], chord[0] + 12];
        for (let k = 0; start + (k * beat) / 2 < end - 0.04; k++) {
          const at = start + (k * beat) / 2;
          note(
            out,
            at,
            Math.min(end - at, beat * 0.85),
            pattern[k % 4],
            0.48,
            "pluck",
          );
        }
      } else if (mode === "band") {
        for (let k = 0; start + k * beat < end - 0.04; k++) {
          const at = start + k * beat;
          note(
            out,
            at,
            Math.min(end - at, beat * 0.86),
            chord[k % 2 ? 2 : 0] - 12,
            0.41,
            "bass",
          );
          drum(out, at, k % 2 ? "snare" : "kick", 0.42);
          const offbeat = at + beat / 2;
          if (offbeat < end - 0.04) {
            chord.forEach((p) =>
              note(
                out,
                offbeat,
                Math.min(end - offbeat, beat * 0.43),
                p,
                0.14,
                "piano",
              ),
            );
            drum(out, offbeat, "hat", 0.12);
          }
        }
      }
    }
  }
  return normalize(out, mode === "melody" ? 0.69 : 0.61);
}

export function demo() {
  const pitches = [60, 64, 67, 69, 67, 64, 62, 65, 69, 67, 64, 60];
  const out = new Float32Array(RATE * 8);
  pitches.forEach((pitch, i) => {
    const start = 0.22 + i * 0.57 + (i >= 6 ? 0.4 : 0),
      duration = i === 11 ? 0.87 : 0.48;
    const off = Math.round(start * RATE),
      f = 440 * 2 ** ((pitch - 69) / 12);
    let phase = 0;
    for (let j = 0; j < duration * RATE && off + j < out.length; j++) {
      const t = j / RATE;
      phase += (tau * f * (1 + 0.002 * Math.sin(t * tau * 5))) / RATE;
      out[off + j] =
        (Math.sin(phase) +
          0.38 * Math.sin(2 * phase) +
          0.19 * Math.sin(3 * phase)) *
        0.43 *
        Math.min(1, t * 24, (duration - t) * 12);
    }
  });
  return out;
}

export function wav(vocal, backing, mix) {
  const size = backing.length,
    buf = new ArrayBuffer(44 + size * 2),
    v = new DataView(buf);
  function tag(offset, word) {
    for (let i = 0; i < word.length; i++)
      v.setUint8(offset + i, word.charCodeAt(i));
  }
  tag(0, "RIFF");
  v.setUint32(4, 36 + size * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, size * 2, true);
  for (let i = 0; i < size; i++) {
    const sample = mix
      ? VOCAL_GAIN * vocal[i] + BACK_GAIN * backing[i]
      : backing[i];
    const clipped = Math.max(-1, Math.min(1, sample));
    v.setInt16(
      44 + i * 2,
      Math.round(clipped * (clipped < 0 ? 32768 : 32767)),
      true,
    );
  }
  return buf;
}

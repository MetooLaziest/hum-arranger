import test from "node:test";
import assert from "node:assert/strict";
import { solo, plan } from "../src/music.js";
import { renderTrack, RATE, wav, VOCAL_GAIN, BACK_GAIN } from "../src/sound.js";

function event(start, length, pitch, amp = 0.75) {
  return {
    startTimeSeconds: start,
    durationSeconds: length,
    pitchMidi: pitch,
    amplitude: amp,
  };
}
test("a weaker octave and a split vowel produce one sustained melody note", () => {
  const notes = solo(
    [
      event(0.01, 0.2, 72, 0.32),
      event(0, 0.37, 60),
      event(0.38, 0.1, 60, 0.49),
    ],
    1,
  );
  assert.equal(notes.length, 1);
  assert.equal(notes[0].pitch, 60);
  assert.equal(notes[0].end, 0.48);
});
test("accompaniment starts with the singer, stays inside the take and resets after long rests", () => {
  const notes = solo(
    [event(0.4, 0.5, 60), event(0.96, 0.6, 64), event(3.0, 0.5, 67)],
    3.25,
  );
  const parts = plan(notes);
  assert.equal(parts[0].start, 0.4);
  assert.equal(parts.at(-1).start, 3.0);
  assert.equal(parts.at(-1).end, 3.25);
  assert(parts.every((p) => p.end <= 1.56 || p.start >= 3));
  const tracks = ["piano", "pluck", "band"].map((k) =>
    renderTrack(k, notes, parts, 4 * RATE),
  );
  assert.equal(
    new Set(tracks.map((t) => Buffer.from(t.buffer).toString("base64"))).size,
    3,
  );
  for (const t of tracks) {
    assert(t.every(Number.isFinite));
    assert(t.subarray(2 * RATE, 3 * RATE).every((v) => v === 0));
    assert(t.some((v) => Math.abs(v) > 0.3));
  }
});
test("export contains PCM16, correct duration and exactly the selected mix", () => {
  const voice = new Float32Array([0.5, 0]),
    backing = new Float32Array([0, 0.5]);
  const mix = new DataView(wav(voice, backing, true)),
    dry = new DataView(wav(voice, backing, false));
  assert.equal(mix.byteLength, 48);
  assert.equal(mix.getUint32(40, true), 4);
  assert.equal(mix.getUint32(24, true), RATE);
  assert.equal(mix.getInt16(44, true), Math.round(0.5 * VOCAL_GAIN * 32767));
  assert.equal(mix.getInt16(46, true), Math.round(0.5 * BACK_GAIN * 32767));
  assert.equal(dry.getInt16(44, true), 0);
  assert.equal(dry.getInt16(46, true), 16384);
});

import { plan, solo } from "./music.js";
import { RATE, renderTrack } from "./sound.js";
self.onmessage = ({ data: { events, frames } }) => {
  const notes = solo(events, frames / RATE);
  const parts = plan(notes);
  if (!notes.length) {
    self.postMessage({ count: 0 });
    return;
  }
  const tracks = {};
  for (const mode of ["melody", "piano", "pluck", "band"])
    tracks[mode] = renderTrack(mode, notes, parts, frames);
  self.postMessage(
    { count: notes.length, tracks },
    Object.values(tracks).map((x) => x.buffer),
  );
};

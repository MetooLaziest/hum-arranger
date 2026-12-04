// Basic Pitch can report harmonics at the same time as a sung note. For a solo
// melody, keep the strongest candidate and trim small overlaps at the next onset.
export function solo(events, duration) {
  const notes = [];
  for (const e of events
    .slice()
    .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds)) {
    const start = Math.max(0, e.startTimeSeconds);
    const length = Math.min(e.durationSeconds, duration - start);
    if (length < 0.075 || e.pitchMidi < 34 || e.pitchMidi > 94) continue;
    const curr = {
      start,
      end: start + length,
      pitch: e.pitchMidi,
      amp: e.amplitude,
    };
    const prev = notes.at(-1);
    // The detector sometimes splits a sustained vowel into a main note and
    // a short tail at the same pitch. Rejoin it before rendering the melody.
    if (
      prev &&
      curr.pitch === prev.pitch &&
      start <= prev.end + 0.035 &&
      length < 0.15 &&
      curr.amp < prev.amp
    ) {
      prev.end = Math.max(prev.end, curr.end);
      continue;
    }
    if (
      prev &&
      start < prev.end &&
      (start - prev.start < 0.065 || curr.end <= prev.end + 0.03)
    ) {
      if (curr.amp > prev.amp) notes[notes.length - 1] = curr;
      continue;
    }
    if (prev) prev.end = Math.min(prev.end, start);
    notes.push(curr);
  }
  return notes;
}

function bestBeat(notes) {
  const intervals = notes
    .slice(1)
    .map((n, i) => n.start - notes[i].start)
    .filter((x) => x > 0.12 && x < 1.8);
  let best = 0.6,
    score = -Infinity;
  for (let bpm = 68; bpm <= 132; bpm++) {
    const beat = 60 / bpm;
    let fit = -0.002 * Math.abs(bpm - 96);
    for (const dt of intervals) {
      const beats = dt / beat;
      const nearest = Math.max(0.5, Math.round(beats * 2) / 2);
      fit +=
        Math.exp(-Math.pow((beats - nearest) / 0.13, 2)) *
        (Number.isInteger(nearest) ? 1 : 0.8);
    }
    if (fit > score) {
      score = fit;
      best = beat;
    }
  }
  return best;
}

const major = [0, 2, 4, 5, 7, 9, 11];
function chooseKey(notes) {
  let best = 0,
    high = -Infinity;
  for (let key = 0; key < 12; key++) {
    let score = 0;
    for (const n of notes) {
      const pc = (n.pitch - key + 120) % 12;
      const weight = major.includes(pc) ? 1 : -1.1;
      score +=
        (n.end - n.start) * (weight + ([0, 4, 7, 9].includes(pc) ? 0.13 : 0));
    }
    if (score > high) {
      high = score;
      best = key;
    }
  }
  return best;
}

// Score diatonic triads by how much of each sung note overlaps this window.
// Reset the local beat grid after a breathing pause instead of moving the vocal.
export function plan(notes) {
  if (!notes.length) return [];
  const beat = bestBeat(notes),
    key = chooseKey(notes),
    parts = [];
  const chords = [0, 3, 4, 5, 1, 2].map((i) =>
    [0, 2, 4].map(
      (offset) =>
        48 + key + major[(i + offset) % 7] + (i + offset >= 7 ? 12 : 0),
    ),
  );
  let group = [];
  function phrase() {
    if (!group.length) return;
    const last = group.at(-1).end;
    let previous = -1;
    for (let start = group[0].start; start < last - 0.045; start += 2 * beat) {
      const end = Math.min(start + 2 * beat, last);
      let pick = 0,
        max = -Infinity;
      chords.forEach((chord, i) => {
        let value = i === previous ? 0.07 : 0;
        for (const n of group) {
          const overlap = Math.max(
            0,
            Math.min(end, n.end) - Math.max(start, n.start),
          );
          if (chord.some((p) => p % 12 === n.pitch % 12)) value += overlap;
        }
        if (value > max) {
          max = value;
          pick = i;
        }
      });
      parts.push({ start, end, beat, chord: chords[pick] });
      previous = pick;
    }
  }
  for (const n of notes) {
    if (
      group.length &&
      n.start - group.at(-1).end > Math.max(0.65, beat * 1.25)
    ) {
      phrase();
      group = [];
    }
    group.push(n);
  }
  phrase();
  return parts;
}

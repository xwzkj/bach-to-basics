export type Meter = "2/4" | "3/4" | "4/4" | "6/8";
export type Level = "easy" | "normal" | "hard";

/**
 * One event on a rhythmic staff. Durations and starts are in quarter notes,
 * relative to the beginning of the bar. A rest has `midi: null`.
 */
export interface RhythmEvent {
  start: number;
  duration: number;
  midi: number | null;
}
/** Kept for older imports. */
export type RhythmNote = RhythmEvent;

export function barLength(meter: Meter): number {
  return meter === "6/8" ? 3 : Number(meter[0]);
}

export const NATURAL_PITCHES = [60, 62, 64, 65, 67, 69, 71, 72];

interface Cell {
  /** Length in pulses (quarter notes for simple meters, dotted quarters for 6/8). */
  beats: number;
  /** Positive duration = note, negative duration = rest, in quarter notes. */
  events: number[];
  focus?: boolean;
}

function cell(beats: number, events: number[], focus = false): Cell {
  return { beats, events, focus };
}

// Common one- and two-beat figures. Focus cells guarantee that syncopated,
// dotted and sixteenth-note figures are represented in every normal/hard bar.
const SIMPLE_CELLS: Record<Level, Cell[]> = {
  easy: [
    cell(1, [1]),
    cell(1, [-1]),
    cell(1, [0.5, 0.5]),
    cell(1, [0.5, -0.5]),
    cell(1, [-0.5, 0.5]),
    cell(2, [2]),
    cell(2, [-2]),
    cell(2, [1.5, 0.5]),
    cell(2, [0.5, 1.5]),
    cell(3, [3]),
    cell(3, [-3]),
    cell(3, [1.5, 1.5]),
    cell(4, [4]),
    cell(4, [-4]),
  ],
  normal: [
    cell(1, [1]),
    cell(1, [-1]),
    cell(1, [0.5, 0.5]),
    cell(1, [0.5, -0.5]),
    cell(1, [-0.5, 0.5]),
    cell(1, [0.75, 0.25], true),
    cell(1, [0.5, 0.25, 0.25], true),
    cell(1, [0.25, 0.25, 0.5], true),
    cell(2, [2]),
    cell(2, [-2]),
    cell(2, [1.5, 0.5], true),
    cell(2, [0.5, 1.5], true),
    cell(2, [-0.5, 1, 0.5], true),
    cell(2, [0.5, 1, 0.5], true),
    cell(2, [1, 1]),
    cell(2, [0.5, 0.5, 1]),
    cell(2, [1, 0.5, 0.5]),
    cell(3, [3]),
    cell(3, [-3]),
    cell(3, [1.5, 1.5]),
    cell(4, [4]),
    cell(4, [-4]),
  ],
  hard: [
    cell(1, [1]),
    cell(1, [-1]),
    cell(1, [0.5, 0.5]),
    cell(1, [0.5, -0.5]),
    cell(1, [-0.5, 0.5]),
    cell(1, [0.75, 0.25], true),
    cell(1, [0.5, 0.25, 0.25], true),
    cell(1, [0.25, 0.25, 0.5], true),
    cell(1, [0.25, 0.25, 0.25, 0.25], true),
    cell(2, [2]),
    cell(2, [-2]),
    cell(2, [1.5, 0.5], true),
    cell(2, [0.5, 1.5], true),
    cell(2, [-0.5, 1, 0.5], true),
    cell(2, [0.5, 1, 0.5], true),
    cell(2, [0.75, 0.25, 0.5, 0.5], true),
    cell(2, [1, 1]),
    cell(2, [0.5, 0.5, 1]),
    cell(2, [1, 0.5, 0.5]),
    cell(2, [0.5, 0.5, 0.5, 0.5]),
    cell(3, [3]),
    cell(3, [-3]),
    cell(3, [1.5, 1.5]),
    cell(4, [4]),
    cell(4, [-4]),
  ],
};

const COMPOUND_CELLS: Record<Level, Cell[]> = {
  easy: [
    cell(1, [1.5]),
    cell(1, [-1.5]),
    cell(1, [0.5, 0.5, 0.5]),
    cell(2, [3]),
    cell(2, [-3]),
    cell(2, [1.5, 1.5]),
  ],
  normal: [
    cell(1, [1.5], true),
    cell(1, [-1.5]),
    cell(1, [0.5, 0.5, 0.5], true),
    cell(1, [1, 0.5], true),
    cell(1, [0.5, 1], true),
    cell(1, [-0.5, 0.5, 0.5], true),
    cell(2, [3], true),
    cell(2, [-3]),
    cell(2, [1.5, 1.5]),
  ],
  hard: [
    cell(1, [0.5, 0.5, 0.5], true),
    cell(1, [1, 0.5], true),
    cell(1, [0.5, 1], true),
    cell(1, [0.5, 0.25, 0.25, 0.5], true),
    cell(1, [0.25, 0.25, 0.5, 0.5], true),
    cell(1, [0.5, 0.5, 0.25, 0.25], true),
    cell(1, [0.25, 0.25, 0.25, 0.25, 0.25, 0.25], true),
    cell(1, [-0.5, 0.5, 0.5], true),
    cell(2, [3], true),
    cell(2, [-3]),
    cell(2, [1.5, 1.5]),
    cell(2, [0.5, 1, 0.5, 1], true),
    cell(2, [1, 0.5, 1, 0.5], true),
  ],
};

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Generate one bar from a library of common rhythmic figures, filling the
 * whole measure. Normal/hard bars start with a focus cell such as a dotted
 * figure, a syncopation, or an eighth/sixteenth combination.
 */
export function generateBar(meter: Meter, level: Level): RhythmEvent[] {
  const compound = meter === "6/8";
  const pulse = compound ? 1.5 : 1;
  const pulses = compound ? 2 : barLength(meter);
  const cells = (compound ? COMPOUND_CELLS : SIMPLE_CELLS)[level].filter(
    (cell) => cell.beats <= pulses
  );

  for (let attempt = 0; attempt < 30; attempt++) {
    const chosen: Cell[] = [];
    let remaining = pulses;
    const focus = cells.filter(
      (cell) => cell.focus && (level !== "hard" || cell.events.some((event) => event === 0.25))
    );
    if (level !== "easy" && focus.length > 0) {
      const first = pick(focus.filter((cell) => cell.beats <= remaining));
      if (first) {
        chosen.push(first);
        remaining -= first.beats;
      }
    }
    while (remaining > 0) {
      const options = cells.filter((cell) => cell.beats <= remaining);
      if (options.length === 0) break;
      const next = pick(options);
      chosen.push(next);
      remaining -= next.beats;
    }
    if (remaining > 0) continue;

    let cursor = 0;
    const events: RhythmEvent[] = chosen.flatMap((item) =>
      item.events.map((value) => {
        const event: RhythmEvent = {
          start: cursor,
          duration: Math.abs(value),
          midi: value > 0 ? 0 : null,
        };
        cursor += Math.abs(value);
        return event;
      })
    );
    if (Math.abs(cursor - barLength(meter)) > 1e-6) continue;
    if (!events.some((event) => event.midi !== null)) continue;

    let pitchIndex = Math.floor(Math.random() * NATURAL_PITCHES.length);
    for (const event of events) {
      if (event.midi === null) continue;
      pitchIndex = Math.max(
        0,
        Math.min(NATURAL_PITCHES.length - 1, pitchIndex + pick([-2, -1, 1, 1, 2, 0]))
      );
      event.midi = NATURAL_PITCHES[pitchIndex];
    }
    return events;
  }

  // Extremely unlikely fallback (all-rest selections): keep the bar playable.
  return [
    { start: 0, duration: pulse, midi: NATURAL_PITCHES[4] },
    { start: pulse, duration: pulse, midi: null },
    ...(pulses > 2
      ? Array.from({ length: pulses - 2 }, (_, i) => ({
          start: pulse * (i + 2),
          duration: pulse,
          midi: null,
        }))
      : []),
  ];
}

/** The shortest note/rest value present (used by tests and UI hints). */
export function shortestValue(events: RhythmEvent[]): number {
  return Math.min(...events.map((e) => e.duration));
}

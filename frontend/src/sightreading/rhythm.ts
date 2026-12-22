export type Meter = "2/4" | "3/4" | "4/4" | "6/8";
export type Level = "easy" | "normal" | "hard";

/** 八分三连音里每个音的时值（四分音符为一拍）。 */
export const TRIPLET_NOTE = 1 / 3;
/** 四分三连音里每个音的时值（四分音符为一拍）。 */
export const TRIPLET_QUARTER_NOTE = 2 / 3;
/** 连续休止的上限：一分休止符（一个四分音符拍）。更长的休止按“太长”处理。 */
const MAX_REST_RUN = 1;
const EPSILON = 1e-9;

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

export type BeatStrength = "strong" | "medium" | "weak";

/** 强弱拍的示意等级；用于谱面重音和示范力度。 */
export function eventStrength(meter: Meter, start: number): BeatStrength {
  const eps = 1e-9;
  if (meter === "6/8") {
    if (Math.abs(start) <= eps) return "strong";
    if (Math.abs(start - 1.5) <= eps) return "medium";
    return "weak";
  }
  const beat = Math.round(start);
  if (Math.abs(start - beat) > eps) return "weak";
  const beats = meter === "4/4" ? 4 : meter === "3/4" ? 3 : 2;
  const index = ((beat % beats) + beats) % beats;
  if (index === 0) return "strong";
  if (meter === "4/4" && index === 2) return "medium";
  return "weak";
}

export const NATURAL_PITCHES = [60, 62, 64, 65, 67, 69, 71, 72];

interface Cell {
  /** Length in pulses (quarter notes for simple meters, dotted quarters for 6/8). */
  beats: number;
  /** Positive duration = note, negative duration = rest, in quarter notes. */
  events: number[];
  /** 按音乐中出现频率给的相对权重；四分/八分基础型权重大，三连音权重很小。 */
  weight: number;
}

function cell(beats: number, events: number[], weight: number): Cell {
  return { beats, events, weight };
}

function maxRestRunWithin(events: readonly RhythmEvent[], limit: number): boolean {
  let run = 0;
  for (const event of events) {
    if (event.midi === null) {
      run += event.duration;
      if (run > limit + EPSILON) return false;
    } else {
      run = 0;
    }
  }
  return true;
}

// Relative weights by commonness. Quarter/eighth basics dominate, dotted and
// sixteenth figures are moderate, triplets are rare, and quarter-note/rest
// triplets are rarer still. Long (half/whole-bar) rests are deliberately absent.
const SIMPLE_EASY: Cell[] = [
  cell(1, [1], 10),
  cell(1, [-1], 4.5),
  cell(1, [0.5, 0.5], 9),
  cell(1, [0.5, -0.5], 4),
  cell(1, [-0.5, 0.5], 4),
  cell(1, [TRIPLET_NOTE, TRIPLET_NOTE, TRIPLET_NOTE], 1.2),
  cell(1, [-TRIPLET_NOTE, TRIPLET_NOTE, TRIPLET_NOTE], 0.08),
  cell(2, [0.5, 1, 0.5], 2.5),
  cell(2, [2], 6),
  cell(2, [1.5, 0.5], 3),
  cell(2, [0.5, 1.5], 3),
  cell(3, [3], 2.5),
  cell(3, [1.5, 1.5], 3),
  cell(4, [4], 2.5),
];

const SIMPLE_NORMAL: Cell[] = [
  cell(1, [1], 10),
  cell(1, [-1], 4.5),
  cell(1, [0.5, 0.5], 9),
  cell(1, [0.5, -0.5], 4),
  cell(1, [-0.5, 0.5], 4),
  cell(1, [0.75, 0.25], 2.5),
  cell(1, [0.5, 0.25, 0.25], 2.2),
  cell(1, [0.25, 0.25, 0.5], 2.2),
  cell(1, [0.25, 0.5, 0.25], 2.5),
  cell(1, [TRIPLET_NOTE, TRIPLET_NOTE, TRIPLET_NOTE], 1.2),
  cell(1, [-TRIPLET_NOTE, TRIPLET_NOTE, TRIPLET_NOTE], 0.08),
  cell(2, [TRIPLET_QUARTER_NOTE, TRIPLET_QUARTER_NOTE, TRIPLET_QUARTER_NOTE], 0.18),
  cell(2, [2], 6),
  cell(2, [1.5, 0.5], 3),
  cell(2, [0.5, 1.5], 3),
  cell(2, [-0.5, 1, 0.5], 2.5),
  cell(2, [0.5, 1, 0.5], 2.5),
  cell(2, [1, 1], 8),
  cell(2, [0.5, 0.5, 1], 6),
  cell(2, [1, 0.5, 0.5], 6),
  cell(3, [3], 2.5),
  cell(3, [1.5, 1.5], 3),
  cell(4, [4], 2.5),
];

const SIMPLE_HARD: Cell[] = [
  ...SIMPLE_NORMAL,
  cell(1, [0.25, 0.25, 0.25, 0.25], 2.5),
  cell(2, [0.75, 0.25, 0.5, 0.5], 2),
  cell(2, [0.75, 0.5, 0.75], 2),
  cell(2, [0.5, 0.5, 0.5, 0.5], 4),
  cell(1, [TRIPLET_NOTE, -TRIPLET_NOTE, TRIPLET_NOTE], 0.05),
  cell(
    2,
    Array.from({ length: 6 }, () => TRIPLET_NOTE),
    0.15
  ),
];

const SIMPLE_CELLS: Record<Level, Cell[]> = {
  easy: SIMPLE_EASY,
  normal: SIMPLE_NORMAL,
  hard: SIMPLE_HARD,
};

const COMPOUND_EASY: Cell[] = [
  cell(1, [1.5], 9),
  cell(1, [0.5, 0.5, 0.5], 10),
  cell(1, [0.5, -0.5, 0.5], 4),
  cell(2, [3], 3),
  cell(2, [1.5, 1.5], 5),
  cell(2, [0.5, 1, 0.5, 1], 2.5),
];

const COMPOUND_NORMAL: Cell[] = [
  cell(1, [1.5], 9),
  cell(1, [0.5, 0.5, 0.5], 10),
  cell(1, [0.5, -0.5, 0.5], 4),
  cell(1, [1, 0.5], 4),
  cell(1, [0.5, 1], 4),
  cell(1, [-0.5, 0.5, 0.5], 2.5),
  cell(2, [3], 3),
  cell(2, [1.5, 1.5], 5),
  cell(2, [0.5, 1, 0.5, 1], 2.5),
];

const COMPOUND_HARD: Cell[] = [
  ...COMPOUND_NORMAL,
  cell(1, [0.5, 0.25, 0.25, 0.5], 2.5),
  cell(1, [0.25, 0.25, 0.5, 0.5], 2.5),
  cell(1, [0.5, 0.5, 0.25, 0.25], 2.5),
  cell(
    1,
    Array.from({ length: 6 }, () => 0.25),
    2.5
  ),
  cell(1, [0.75, 0.25, 0.5], 2),
  cell(1, [0.25, 1, 0.25], 2),
  cell(2, [1, 0.5, 1, 0.5], 2),
];

const COMPOUND_CELLS: Record<Level, Cell[]> = {
  easy: COMPOUND_EASY,
  normal: COMPOUND_NORMAL,
  hard: COMPOUND_HARD,
};

function pickWeighted(items: readonly Cell[]): Cell {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * total;
  for (const item of items) {
    roll -= item.weight;
    if (roll < 0) return item;
  }
  return items[items.length - 1];
}

/** 兜底小节：在极端随机下也保持可弹奏、没有长休止，并满足进阶的十六分音符要求。 */
function fallbackBar(meter: Meter, level: Level): RhythmEvent[] {
  const compound = meter === "6/8";
  const pulse = compound ? 1.5 : 1;
  const note = (start: number, duration: number): RhythmEvent => ({
    start,
    duration,
    midi: NATURAL_PITCHES[4],
  });
  if (level === "hard" && !compound) {
    const beats = barLength(meter);
    return [
      ...Array.from({ length: 4 }, (_, index) => note(index * 0.25, 0.25)),
      ...Array.from({ length: beats - 1 }, (_, index) => note(1 + index, 1)),
    ];
  }
  if (level === "hard") {
    return [
      ...Array.from({ length: 4 }, (_, index) => note(index * 0.25, 0.25)),
      note(1, 0.5),
      note(1.5, 0.5),
      note(2, 1),
    ];
  }
  return Array.from({ length: compound ? 2 : barLength(meter) }, (_, index) =>
    note(index * pulse, pulse)
  );
}

/**
 * Generate one bar from a library of rhythmic figures. Figure choice is
 * weighted by how common the figure is in music, so quarter/eighth basics
 * dominate while triplets, quarter-note triplets and rests inside triplets
 * stay occasional. Hard bars still include at least one sixteenth note.
 */
export function generateBar(meter: Meter, level: Level): RhythmEvent[] {
  const compound = meter === "6/8";
  const pulses = compound ? 2 : barLength(meter);
  const cells = (compound ? COMPOUND_CELLS : SIMPLE_CELLS)[level].filter(
    (item) => item.beats <= pulses
  );

  for (let attempt = 0; attempt < 40; attempt++) {
    const chosen: Cell[] = [];
    let remaining = pulses;
    while (remaining > 0) {
      const options = cells.filter((item) => item.beats <= remaining);
      if (options.length === 0) break;
      const next = pickWeighted(options);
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
    if (level === "hard" && !events.some((event) => Math.abs(event.duration - 0.25) < 1e-9)) {
      continue;
    }
    if (!maxRestRunWithin(events, MAX_REST_RUN)) continue;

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

  return fallbackBar(meter, level);
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** The shortest note/rest value present (used by tests and UI hints). */
export function shortestValue(events: RhythmEvent[]): number {
  return Math.min(...events.map((e) => e.duration));
}

/** 最短的音符时值（忽略休止符）；没有音符时返回 Infinity。 */
export function shortestNoteValue(events: RhythmEvent[]): number {
  const notes = events.filter((event) => event.midi !== null);
  return notes.length > 0 ? Math.min(...notes.map((event) => event.duration)) : Infinity;
}

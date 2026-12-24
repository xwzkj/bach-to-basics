import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NATURAL_PITCHES,
  TRIPLET_NOTE,
  TRIPLET_QUARTER_NOTE,
  barLength,
  eventStrength,
  generateBar,
  shortestNoteValue,
  shortestValue,
  type Meter,
  type RhythmEvent,
} from "../sightreading/rhythm";
import {
  STAFF_MIN_BAR_WIDTH,
  buildRhythmAlphaTex,
  rhythmStaffBarsPerPage,
  rhythmStaffPage,
} from "../sightreading/rhythmScore";

const lengths: Record<Meter, number> = { "2/4": 2, "3/4": 3, "4/4": 4, "6/8": 3 };
const levels = ["easy", "normal", "hard"] as const;
const knownDurations = [0.25, TRIPLET_NOTE, 0.5, TRIPLET_QUARTER_NOTE, 0.75, 1, 1.5, 2, 3, 4];
const hasDuration = (events: readonly RhythmEvent[], duration: number) =>
  events.some((event) => Math.abs(event.duration - duration) < 1e-6);
const hasTriplet = (events: readonly RhythmEvent[]) =>
  hasDuration(events, TRIPLET_NOTE) || hasDuration(events, TRIPLET_QUARTER_NOTE);

/** 固定种子的随机数，避免概率测试因 Math.random 波动而偶发失败。 */
function seededRandom(seed: number) {
  return () => {
    seed += 0x6d2b79f5;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => {
  vi.spyOn(Math, "random").mockImplementation(seededRandom(20261222));
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(Object.keys(lengths) as Meter[])("%s rhythm", (meter) => {
  it.each(levels)("fills the %s bar with valid, ordered events", (level) => {
    for (let sample = 0; sample < 40; sample++) {
      const events = generateBar(meter, level);
      let end = 0;
      let restRun = 0;
      for (const event of events) {
        expect(event.start).toBe(end);
        expect(event.duration).toBeGreaterThan(0);
        expect(knownDurations.some((duration) => Math.abs(duration - event.duration) < 1e-6)).toBe(
          true
        );
        if (event.midi !== null) expect(NATURAL_PITCHES).toContain(event.midi);
        restRun = event.midi === null ? restRun + event.duration : 0;
        expect(restRun).toBeLessThanOrEqual(1 + 1e-9);
        end += event.duration;
      }
      expect(end).toBeCloseTo(lengths[meter], 10);
      expect(events.some((event) => event.midi !== null)).toBe(true);
      if (level === "easy") {
        // 入门允许三连音，但仍不出现十六分音符。
        for (const event of events) expect(event.duration).toBeGreaterThanOrEqual(TRIPLET_NOTE);
      }
      if (level === "hard") expect(shortestValue(events)).toBe(0.25);
    }
  });
});

const sampleEvents: RhythmEvent[] = [
  { start: 0, duration: 1.5, midi: 60 },
  { start: 1.5, duration: 0.5, midi: null },
  { start: 2, duration: 0.5, midi: 72 },
  { start: 2.5, duration: 0.5, midi: 67 },
];

it("builds pitched AlphaTex for AlphaTab with 6/8, rests, dots and note names", () => {
  const tex = buildRhythmAlphaTex({ meter: "6/8", bars: [sampleEvents], pitched: true });
  expect(tex).toContain("\\staff{score}");
  expect(tex).toContain("\\instrument piano");
  expect(tex).toContain("\\clef G2");
  expect(tex).toContain("\\ts (6 8)");
  expect(tex).toContain(":4 C4 {d}");
  expect(tex).toContain(":8 r");
  expect(tex).toContain(":8 C5");
  expect(tex).toContain(":8 G4");
  expect(tex).toContain("\\defaultBarNumberDisplay hide");
});

it("builds a single-line neutral rhythm staff and uses AlphaTab native rests", () => {
  const tex = buildRhythmAlphaTex({ meter: "4/4", bars: [sampleEvents], pitched: false });
  expect(tex).toContain("\\staff{score 1}");
  expect(tex).toContain("\\clef neutral");
  expect(tex).not.toContain("\\clef G2");
  expect(tex).toContain("\\instrument piano");
  expect(tex).toContain(":8 F5");
  expect(tex).toContain(":8 r");
  expect(buildRhythmAlphaTex({ meter: "4/4", bars: [[]], pitched: false })).toContain(":1 r");
  expect(buildRhythmAlphaTex({ meter: "6/8", bars: [[]], pitched: true })).toContain(":2 r {d}");
});

it("parses pitched and neutral AlphaTex without guitar octave transposition", async () => {
  const alphaTab = await import("@coderline/alphatab");
  const settings = new alphaTab.Settings();
  const pitchedTex = buildRhythmAlphaTex({ meter: "6/8", bars: [sampleEvents], pitched: true });
  const pitchedScore = alphaTab.importer.ScoreLoader.loadAlphaTex(pitchedTex, settings);
  const pitchedStaff = pitchedScore.tracks[0].staves[0];
  expect(pitchedStaff.displayTranspositionPitch).toBe(0);
  const pitchedNotes = pitchedStaff.bars[0].voices[0].beats.flatMap((b) =>
    b.notes.map((n) => n.displayValue)
  );
  expect(pitchedNotes).toEqual([60, 72, 67]);

  const neutralTex = buildRhythmAlphaTex({ meter: "4/4", bars: [sampleEvents], pitched: false });
  const neutralScore = alphaTab.importer.ScoreLoader.loadAlphaTex(neutralTex, settings);
  const neutralStaff = neutralScore.tracks[0].staves[0];
  expect(neutralStaff.displayTranspositionPitch).toBe(0);
  const neutralNotes = neutralStaff.bars[0].voices[0].beats.flatMap((b) =>
    b.notes.map((n) => n.displayValue)
  );
  // 中性谱单线位于 step 0，对应 MIDI 77（F5）
  expect(neutralNotes).toEqual([77, 77, 77]);
});

it("joins page bars and adds strong/medium accents only when dynamics are on", () => {
  const bar: RhythmEvent[] = [0, 1, 2, 3].map((start) => ({
    start,
    duration: 1,
    midi: 60,
  }));
  const on = buildRhythmAlphaTex({ meter: "4/4", bars: [bar, []], pitched: true, dynamics: true });
  expect(on).toContain(" | ");
  expect(on.match(/\{hac\}/g)).toHaveLength(1);
  expect(on.match(/\{ac\}/g)).toHaveLength(1);
  const off = buildRhythmAlphaTex({ meter: "4/4", bars: [bar], pitched: true, dynamics: false });
  expect(off).not.toMatch(/\{hac\}/);
  expect(off).not.toMatch(/\{ac\}/);
});

it("finds the shortest note value and ignores rests", () => {
  expect(shortestNoteValue(sampleEvents)).toBe(0.5);
  expect(shortestNoteValue(sampleEvents.filter((event) => event.midi === null))).toBe(Infinity);
});

it("splits staff pages by available width and keeps the last page full", () => {
  expect(rhythmStaffBarsPerPage(0)).toBe(1);
  expect(rhythmStaffBarsPerPage(STAFF_MIN_BAR_WIDTH * 2 - 1)).toBe(1);
  expect(rhythmStaffBarsPerPage(STAFF_MIN_BAR_WIDTH * 2)).toBe(2);
  expect(rhythmStaffBarsPerPage(STAFF_MIN_BAR_WIDTH * 3)).toBe(3);
  expect(rhythmStaffBarsPerPage(10_000)).toBe(4);
  expect(rhythmStaffPage(4, 3, 2)).toEqual({ start: 0, count: 3 });
  expect(rhythmStaffPage(4, 3, 3)).toEqual({ start: 1, count: 3 });
  expect(rhythmStaffPage(2, 3)).toEqual({ start: 0, count: 2 });
  expect(rhythmStaffPage(0, 3)).toEqual({ start: 0, count: 3 });
});

it("maps metric positions to strong, medium and weak beats", () => {
  expect(eventStrength("4/4", 0)).toBe("strong");
  expect(eventStrength("4/4", 1)).toBe("weak");
  expect(eventStrength("4/4", 2)).toBe("medium");
  expect(eventStrength("4/4", 0.5)).toBe("weak");
  expect(eventStrength("3/4", 0)).toBe("strong");
  expect(eventStrength("6/8", 1.5)).toBe("medium");
});

it("includes common dotted, dotted-sixteenth and syncopated figures", () => {
  const samples = Array.from({ length: 240 }, () => generateBar("4/4", "normal")).flat();
  expect(samples.some((event) => event.duration === 0.75 && event.midi !== null)).toBe(true);
  expect(samples.some((event) => event.duration === 0.25 && event.midi !== null)).toBe(true);
  expect(samples.some((event) => event.duration === 1.5 && event.midi !== null)).toBe(true);
  expect(samples.some((event) => event.duration === 3 && event.midi !== null)).toBe(true);
});

it("weights triplets and their rare variants by commonness", () => {
  const count = 4000;
  const bars = Array.from({ length: count }, () => generateBar("4/4", "normal"));
  const barsWith = (predicate: (events: readonly RhythmEvent[]) => boolean) =>
    bars.filter(predicate).length / count;
  const tripletRate = barsWith(hasTriplet);
  const eighthTripletRate = barsWith((events) => hasDuration(events, TRIPLET_NOTE));
  const quarterTripletRate = barsWith((events) => hasDuration(events, TRIPLET_QUARTER_NOTE));
  const restTripletRate = barsWith((events) =>
    events.some(
      (event) =>
        event.midi === null &&
        (Math.abs(event.duration - TRIPLET_NOTE) < 1e-6 ||
          Math.abs(event.duration - TRIPLET_QUARTER_NOTE) < 1e-6)
    )
  );
  // 三连音只占少数小节；四分音符三连音和带休止的三连音更少见。
  expect(tripletRate).toBeGreaterThan(0.01);
  expect(tripletRate).toBeLessThan(0.1);
  expect(quarterTripletRate).toBeLessThan(0.02);
  expect(restTripletRate).toBeLessThan(0.02);
  expect(eighthTripletRate).toBeGreaterThan(quarterTripletRate * 3);
});

it("writes triplet beat properties in AlphaTex", () => {
  const eighthTriplets: RhythmEvent[] = [
    { start: 0, duration: TRIPLET_NOTE, midi: 60 },
    { start: TRIPLET_NOTE, duration: TRIPLET_NOTE, midi: 60 },
    { start: 2 * TRIPLET_NOTE, duration: TRIPLET_NOTE, midi: null },
    { start: 1, duration: 1, midi: 60 },
  ];
  const tex = buildRhythmAlphaTex({ meter: "2/4", bars: [eighthTriplets], pitched: false });
  expect(tex).toContain(":8 F5 {tu 3}");
  expect(tex).toContain(":8 r {tu 3}");

  const quarterTriplets: RhythmEvent[] = [0, TRIPLET_QUARTER_NOTE, TRIPLET_QUARTER_NOTE * 2].map(
    (start) => ({ start, duration: TRIPLET_QUARTER_NOTE, midi: 60 })
  );
  const quarterTex = buildRhythmAlphaTex({
    meter: "2/4",
    bars: [quarterTriplets],
    pitched: true,
  });
  expect(quarterTex.match(/:4 C4 \{tu 3\}/g)).toHaveLength(3);
});

it("never uses tuplet triplets in 6/8", () => {
  for (const level of levels) {
    for (let sample = 0; sample < 400; sample++) {
      expect(hasTriplet(generateBar("6/8", level))).toBe(false);
    }
  }
});

it("keeps a sixteenth in every hard bar", () => {
  for (const meter of Object.keys(lengths) as Meter[]) {
    for (let sample = 0; sample < 40; sample++) {
      expect(shortestValue(generateBar(meter, "hard"))).toBe(0.25);
    }
  }
});

it("bar lengths are in quarter notes for every meter", () => {
  expect(barLength("2/4")).toBe(2);
  expect(barLength("3/4")).toBe(3);
  expect(barLength("4/4")).toBe(4);
  expect(barLength("6/8")).toBe(3);
});

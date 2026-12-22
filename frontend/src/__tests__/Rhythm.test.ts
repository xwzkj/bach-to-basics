import { describe, expect, it } from "vitest";
import {
  NATURAL_PITCHES,
  barLength,
  generateBar,
  shortestValue,
  type Meter,
  type RhythmEvent,
} from "../sightreading/rhythm";
import { buildRhythmAlphaTex } from "../sightreading/rhythmScore";

const lengths: Record<Meter, number> = { "2/4": 2, "3/4": 3, "4/4": 4, "6/8": 3 };
const levels = ["easy", "normal", "hard"] as const;

describe.each(Object.keys(lengths) as Meter[])("%s rhythm", (meter) => {
  it.each(levels)("fills the %s bar with valid, ordered events", (level) => {
    for (let sample = 0; sample < 40; sample++) {
      const events = generateBar(meter, level);
      let end = 0;
      for (const event of events) {
        expect(event.start).toBe(end);
        expect(event.duration).toBeGreaterThan(0);
        expect([0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]).toContain(event.duration);
        if (event.midi !== null) expect(NATURAL_PITCHES).toContain(event.midi);
        end += event.duration;
      }
      expect(end).toBe(lengths[meter]);
      expect(events.some((event) => event.midi !== null)).toBe(true);
      if (level === "easy") {
        for (const event of events) expect(event.duration).toBeGreaterThanOrEqual(0.5);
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
  const tex = buildRhythmAlphaTex({ meter: "6/8", events: sampleEvents, pitched: true });
  expect(tex).toContain("\\staff{score}");
  expect(tex).toContain("\\clef G2");
  expect(tex).toContain("\\ts (6 8)");
  expect(tex).toContain(":4 C4 {d}");
  expect(tex).toContain(":8 r");
  expect(tex).toContain(":8 C5");
  expect(tex).toContain(":8 G4");
  expect(tex).toContain("\\defaultBarNumberDisplay hide");
});

it("builds a single-line neutral rhythm staff and uses AlphaTab native rests", () => {
  const tex = buildRhythmAlphaTex({ meter: "4/4", events: sampleEvents, pitched: false });
  expect(tex).toContain("\\staff{score 1}");
  expect(tex).toContain("\\clef neutral");
  expect(tex).not.toContain("\\clef G2");
  expect(tex).toContain(":8 F4");
  expect(tex).toContain(":8 r");
  expect(buildRhythmAlphaTex({ meter: "4/4", events: [], pitched: false })).toContain(":1 r");
  expect(buildRhythmAlphaTex({ meter: "6/8", events: [], pitched: true })).toContain(":2 r {d}");
});

it("includes common dotted, dotted-sixteenth and syncopated figures", () => {
  const samples = Array.from({ length: 240 }, () => generateBar("4/4", "normal")).flat();
  expect(samples.some((event) => event.duration === 0.75 && event.midi !== null)).toBe(true);
  expect(samples.some((event) => event.duration === 0.25 && event.midi !== null)).toBe(true);
  expect(samples.some((event) => event.duration === 1.5 && event.midi !== null)).toBe(true);
  expect(samples.some((event) => event.duration === 3 && event.midi !== null)).toBe(true);
});

it("bar lengths are in quarter notes for every meter", () => {
  expect(barLength("2/4")).toBe(2);
  expect(barLength("3/4")).toBe(3);
  expect(barLength("4/4")).toBe(4);
  expect(barLength("6/8")).toBe(3);
});

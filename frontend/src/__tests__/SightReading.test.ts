import { describe, expect, it } from "vitest";
import {
  ACCIDENTAL_MODES,
  AUTO_RANGES,
  CLEF_IDS,
  DEFAULT_SIGHT_READING_SETTINGS,
  RANGE_OPTIONS,
  formatElapsed,
  generateExercise,
  midiToNoteName,
  noteName,
  normalizeSettings,
  resolveRange,
  spellingToMidi,
  staffStepFromTop,
  isStemUp,
  type SightReadingSettings,
} from "../sightreading/exercise";

/** Small deterministic PRNG so failures are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function settings(patch: Partial<SightReadingSettings> = {}): SightReadingSettings {
  return { ...DEFAULT_SIGHT_READING_SETTINGS, ...patch };
}

describe("sight-reading exercise generation", () => {
  it("generates exactly the requested number of notes", () => {
    for (const count of [3, 4, 8, 16, 32, 40]) {
      const ex = generateExercise(settings({ noteCount: count }), mulberry32(count));
      expect(ex.notes).toHaveLength(count);
      expect(ex.notes.map((n) => n.index)).toEqual([...Array(count).keys()]);
    }
  });

  it("keeps every note inside the resolved range", () => {
    for (const clef of CLEF_IDS) {
      for (const range of RANGE_OPTIONS.map((r) => r.id)) {
        const ex = generateExercise(settings({ clef, range, noteCount: 40 }), mulberry32(7));
        const { low, high } = resolveRange(clef, range);
        expect(ex.low).toBe(low);
        expect(ex.high).toBe(high);
        for (const note of ex.notes) {
          expect(note.midi).toBeGreaterThanOrEqual(low);
          expect(note.midi).toBeLessThanOrEqual(high);
        }
      }
    }
  });

  it("uses the requested clef and picks a real clef for random", () => {
    for (const clef of CLEF_IDS) {
      expect(generateExercise(settings({ clef }), mulberry32(1)).clef).toBe(clef);
    }
    const seen = new Set<string>();
    for (let seed = 0; seed < 80; seed++) {
      seen.add(generateExercise(settings({ clef: "random" }), mulberry32(seed)).clef);
    }
    expect([...seen].sort()).toEqual([...CLEF_IDS].sort());
  });

  it("auto ranges follow the clef", () => {
    for (const clef of CLEF_IDS) {
      const ex = generateExercise(settings({ clef, range: "auto" }), mulberry32(3));
      expect({ low: ex.low, high: ex.high }).toEqual(AUTO_RANGES[clef]);
    }
  });

  it("spells every note consistently and only uses valid letters for accidentals", () => {
    for (const clef of CLEF_IDS) {
      const ex = generateExercise(
        settings({ clef, range: "c2c6", noteCount: 40, accidentals: "mixed" }),
        mulberry32(11)
      );
      for (const note of ex.notes) {
        expect(spellingToMidi(note.step, note.octave, note.alter)).toBe(note.midi);
        expect(note.diatonic).toBe(note.octave * 7 + note.step);
        // B♯ / E♯ and C♭ / F♭ would need a double accidental to look right.
        if (note.alter === 1) expect([0, 1, 3, 4, 5]).toContain(note.step);
        if (note.alter === -1) expect([1, 2, 4, 5, 6]).toContain(note.step);
      }
    }
  });

  it("honours the accidental mode", () => {
    const none = generateExercise(settings({ noteCount: 60, accidentals: "none" }), mulberry32(5));
    expect(none.notes.every((n) => n.alter === 0)).toBe(true);

    const sharps = generateExercise(
      settings({ noteCount: 80, accidentals: "sharps" }),
      mulberry32(6)
    );
    expect(sharps.notes.every((n) => n.alter === 0 || n.alter === 1)).toBe(true);
    expect(sharps.notes.some((n) => n.alter === 1)).toBe(true);

    const flats = generateExercise(
      settings({ noteCount: 80, accidentals: "flats" }),
      mulberry32(7)
    );
    expect(flats.notes.every((n) => n.alter === 0 || n.alter === -1)).toBe(true);
    expect(flats.notes.some((n) => n.alter === -1)).toBe(true);

    const mixed = generateExercise(
      settings({ noteCount: 120, accidentals: "mixed" }),
      mulberry32(8)
    );
    expect(mixed.notes.some((n) => n.alter === 1)).toBe(true);
    expect(mixed.notes.some((n) => n.alter === -1)).toBe(true);
    expect(mixed.notes.some((n) => n.alter === 0)).toBe(true);
  });

  it("avoids repeating the same pitch on consecutive notes when possible", () => {
    const ex = generateExercise(settings({ noteCount: 60, accidentals: "none" }), mulberry32(9));
    for (let i = 1; i < ex.notes.length; i++) {
      expect(ex.notes[i].midi).not.toBe(ex.notes[i - 1].midi);
    }
  });

  it("never produces an empty exercise even for a tiny range", () => {
    const ex = generateExercise(
      settings({ range: "c2c4", clef: "treble", noteCount: 4 }),
      mulberry32(2)
    );
    expect(ex.notes).toHaveLength(4);
  });
});

describe("sight-reading note naming", () => {
  it("names sharps, flats and naturals", () => {
    expect(noteName({ step: 0, octave: 4, alter: 1 })).toBe("C♯4");
    expect(noteName({ step: 1, octave: 3, alter: -1 })).toBe("D♭3");
    expect(noteName({ step: 6, octave: 2, alter: 0 })).toBe("B2");
    expect(noteName({ step: 0, octave: 4, alter: 1 }, false)).toBe("C#4");
  });

  it("formats arbitrary MIDI input for feedback", () => {
    expect(midiToNoteName(60)).toBe("C4");
    expect(midiToNoteName(61)).toBe("C♯4");
    expect(midiToNoteName(61, true)).toBe("D♭4");
    expect(midiToNoteName(21)).toBe("A0");
  });
});

describe("staff positions", () => {
  const note = (step: number, octave: number) => ({ diatonic: octave * 7 + step });

  it("maps middle C correctly in every clef", () => {
    // Top line → C4: treble 10 half-spaces (one ledger below the staff),
    // bass -2 (one ledger above).
    expect(staffStepFromTop("treble", note(0, 4))).toBe(10);
    expect(staffStepFromTop("bass", note(0, 4))).toBe(-2);
  });

  it("puts each clef's bottom staff line at 8 half-spaces", () => {
    expect(staffStepFromTop("treble", note(2, 4))).toBe(8); // E4
    expect(staffStepFromTop("bass", note(4, 2))).toBe(8); // G2
  });

  it("flips stem direction around the middle line", () => {
    expect(isStemUp("treble", note(0, 4))).toBe(true); // C4, below staff
    expect(isStemUp("treble", note(1, 4))).toBe(true); // D4, space below
    expect(isStemUp("treble", note(6, 4))).toBe(false); // B4, middle line
    expect(isStemUp("treble", note(0, 5))).toBe(false); // C5, above
  });
});

describe("settings persistence helpers", () => {
  it("validates stored values", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SIGHT_READING_SETTINGS);
    expect(
      normalizeSettings({ noteCount: 999, clef: "bogus", range: "bogus", accidentals: "bogus" })
    ).toEqual({ ...DEFAULT_SIGHT_READING_SETTINGS, noteCount: 40 });
    expect(
      normalizeSettings({ noteCount: 12, clef: "random", range: "c3c5", accidentals: "flats" })
    ).toEqual({ noteCount: 12, clef: "random", range: "c3c5", accidentals: "flats" });
  });

  it("accepts every accidental mode", () => {
    for (const mode of ACCIDENTAL_MODES) {
      expect(normalizeSettings({ accidentals: mode }).accidentals).toBe(mode);
    }
  });
});

describe("elapsed time formatting", () => {
  it("formats m:ss and never shows 0:60", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(59_400)).toBe("0:59");
    expect(formatElapsed(59_900)).toBe("0:59");
    expect(formatElapsed(60_000)).toBe("1:00");
    expect(formatElapsed(125_000)).toBe("2:05");
    expect(formatElapsed(-5)).toBe("0:00");
  });
});

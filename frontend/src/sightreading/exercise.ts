/**
 * Sight-reading drill engine.
 *
 * Generates a short sequence of random notes for a chosen clef. Each note is
 * spelled diatonically (letter + optional accidental) so it can be drawn at a
 * well-defined staff position, and carries its MIDI number for answer checking.
 *
 * Everything in this module is pure (apart from the optional localStorage
 * helpers) so it can be unit-tested without a DOM.
 */

// ── Clefs ─────────────────────────────────────────────────────────────────────

export const CLEF_IDS = ["treble", "bass"] as const;
export type ClefId = (typeof CLEF_IDS)[number];
export type ClefChoice = ClefId | "random";

export interface ClefInfo {
  id: ClefId;
  /** Human-readable name, e.g. "Treble clef". */
  label: string;
  /** Bravura SMuFL codepoint. */
  glyph: string;
  /** Diatonic index of the bottom staff line (C0 = 0, D0 = 1, …). */
  bottomLine: number;
  /** Diatonic index of the top staff line. */
  topLine: number;
  /** Diatonic index of the line the clef symbol is anchored to. */
  anchorLine: number;
  /** How far the clef glyph rises above / falls below its anchor line, in spaces. */
  glyphAbove: number;
  glyphBelow: number;
}

const G_CLEF = "\uE050";
const F_CLEF = "\uE062";

/**
 * Staff line positions use "diatonic index" = octave * 7 + letter index, where
 * C is 0. Treble: lines E4(30) G4(32) B4(34) D5(36) F5(38); the G clef is
 * anchored to the G4 line. Bass: lines G2(18) B2(20) D3(22) F3(24) A3(26);
 * the F clef is anchored to F3.
 */
export const CLEFS: Record<ClefId, ClefInfo> = {
  treble: {
    id: "treble",
    label: "Treble clef",
    glyph: G_CLEF,
    bottomLine: 30,
    topLine: 38,
    anchorLine: 32,
    // Glyph bounding boxes measured from Bravura.otf (1 space = 250 units).
    glyphAbove: 4.392,
    glyphBelow: 2.632,
  },
  bass: {
    id: "bass",
    label: "Bass clef",
    glyph: F_CLEF,
    bottomLine: 18,
    topLine: 26,
    anchorLine: 24,
    glyphAbove: 1.048,
    glyphBelow: 2.54,
  },
};

/** Semitones above C for each letter. */
const LETTER_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const;
export const NOTE_LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;

/** Letters that can carry a sharp without producing B♯ / E♯ spellings. */
const SHARPABLE = new Set([0, 1, 3, 4, 5]); // C D F G A
/** Letters that can carry a flat without producing C♭ / F♭ spellings. */
const FLATTABLE = new Set([1, 2, 4, 5, 6]); // D E G A B

// ── Ranges ────────────────────────────────────────────────────────────────────

export const RANGE_IDS = ["auto", "c2c4", "c3c5", "c4c6", "c5c7", "c2c6"] as const;
export type RangeId = (typeof RANGE_IDS)[number];

export interface PitchRange {
  low: number;
  high: number;
}

export interface RangeOption extends PitchRange {
  id: RangeId;
  label: string;
}

/**
 * Fixed ranges, written in scientific pitch notation. "auto" is a per-clef
 * comfortable range so a beginner sees a couple of ledger lines at most.
 */
export const RANGE_OPTIONS: RangeOption[] = [
  { id: "auto", label: "Auto (fit clef)", low: 0, high: 0 },
  { id: "c2c4", label: "C2 – C4", low: 36, high: 60 },
  { id: "c3c5", label: "C3 – C5", low: 48, high: 72 },
  { id: "c4c6", label: "C4 – C6", low: 60, high: 84 },
  { id: "c5c7", label: "C5 – C7", low: 72, high: 96 },
  { id: "c2c6", label: "C2 – C6 (wide)", low: 36, high: 84 },
];

/** Auto ranges: comfortable reading windows around each clef's staff. */
export const AUTO_RANGES: Record<ClefId, PitchRange> = {
  treble: { low: 60, high: 81 }, // C4 – A5
  bass: { low: 36, high: 60 }, // C2 – C4
};

export function resolveRange(clef: ClefId, range: RangeId): PitchRange {
  if (range === "auto") return { ...AUTO_RANGES[clef] };
  const option = RANGE_OPTIONS.find((r) => r.id === range);
  return option ? { low: option.low, high: option.high } : { ...AUTO_RANGES[clef] };
}

// ── Settings ──────────────────────────────────────────────────────────────────

export const ACCIDENTAL_MODES = ["none", "sharps", "flats", "mixed"] as const;
export type AccidentalMode = (typeof ACCIDENTAL_MODES)[number];

export const NOTE_COUNTS = [4, 6, 8, 10, 12, 16, 20, 24, 32] as const;

export interface SightReadingSettings {
  noteCount: number;
  clef: ClefChoice;
  range: RangeId;
  accidentals: AccidentalMode;
}

export const DEFAULT_SIGHT_READING_SETTINGS: SightReadingSettings = {
  noteCount: 8,
  clef: "treble",
  range: "auto",
  accidentals: "none",
};

const STORAGE_KEY = "b2b-sight-reading";

function isOneOf<T extends readonly string[]>(value: unknown, values: T): value is T[number] {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

/** Clamp + validate anything that may have come from localStorage. */
export function normalizeSettings(raw: unknown): SightReadingSettings {
  const out: SightReadingSettings = { ...DEFAULT_SIGHT_READING_SETTINGS };
  if (!raw || typeof raw !== "object") return out;
  const value = raw as Record<string, unknown>;

  if (typeof value.noteCount === "number" && Number.isFinite(value.noteCount)) {
    const rounded = Math.round(value.noteCount);
    out.noteCount = Math.max(3, Math.min(40, rounded));
  }
  if (isOneOf(value.clef, CLEF_IDS)) out.clef = value.clef;
  else if (value.clef === "random") out.clef = "random";
  if (isOneOf(value.range, RANGE_IDS)) out.range = value.range;
  if (isOneOf(value.accidentals, ACCIDENTAL_MODES)) out.accidentals = value.accidentals;
  return out;
}

export function loadSettings(): SightReadingSettings {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(STORAGE_KEY);
    return normalizeSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_SIGHT_READING_SETTINGS };
  }
}

export function saveSettings(settings: SightReadingSettings): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    }
  } catch {
    /* storage may be blocked; the drill still works in memory */
  }
}

// ── Notes & spellings ─────────────────────────────────────────────────────────

export interface NoteSpelling {
  /** MIDI note number (0–127). */
  midi: number;
  /** Letter index 0–6, C..B. */
  step: number;
  /** Scientific octave: middle C = C4. */
  octave: number;
  /** -1 = flat, 0 = natural, +1 = sharp. */
  alter: -1 | 0 | 1;
}

export interface SightReadingNote extends NoteSpelling {
  /** Position in the exercise. */
  index: number;
  /** Diatonic index (octave * 7 + step). */
  diatonic: number;
}

export interface Exercise {
  clef: ClefId;
  notes: SightReadingNote[];
  low: number;
  high: number;
}

export function diatonicIndex(octave: number, step: number): number {
  return octave * 7 + step;
}

export function spellingToMidi(step: number, octave: number, alter: number): number {
  return (octave + 1) * 12 + LETTER_SEMITONES[step] + alter;
}

/** "C♯4", "E♭3", "B4" — Unicode accidentals by default. */
export function noteName(
  note: Pick<NoteSpelling, "step" | "octave" | "alter">,
  unicode = true
): string {
  const accidental =
    note.alter === 1 ? (unicode ? "♯" : "#") : note.alter === -1 ? (unicode ? "♭" : "b") : "";
  return `${NOTE_LETTERS[note.step]}${accidental}${note.octave}`;
}

const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLAT_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];

/** Name a MIDI pitch for feedback ("That was D♭4"). */
export function midiToNoteName(midi: number, preferFlats = false): string {
  const names = preferFlats ? FLAT_NAMES : SHARP_NAMES;
  const octave = Math.floor(midi / 12) - 1;
  return `${names[((midi % 12) + 12) % 12]}${octave}`;
}

/** Staff position in half-spaces from the top line (positive = lower). */
export function staffStepFromTop(clef: ClefId, note: Pick<SightReadingNote, "diatonic">): number {
  return CLEFS[clef].topLine - note.diatonic;
}

/** Middle staff line: notes below it get stems up, at/above it stems down. */
export function isStemUp(clef: ClefId, note: Pick<SightReadingNote, "diatonic">): boolean {
  return staffStepFromTop(clef, note) > 4;
}

// ── Generation ────────────────────────────────────────────────────────────────

type Rng = () => number;

interface CandidatePools {
  natural: NoteSpelling[];
  sharp: NoteSpelling[];
  flat: NoteSpelling[];
}

function buildPools(low: number, high: number): CandidatePools {
  const natural: NoteSpelling[] = [];
  const sharp: NoteSpelling[] = [];
  const flat: NoteSpelling[] = [];

  // All playable pitches lie between C-1 (0) and G9 (127); iterate a safe span.
  for (let octave = -1; octave <= 9; octave++) {
    for (let step = 0; step < 7; step++) {
      const base = spellingToMidi(step, octave, 0);
      if (base >= low && base <= high) natural.push({ midi: base, step, octave, alter: 0 });

      if (SHARPABLE.has(step)) {
        const midi = base + 1;
        if (midi >= low && midi <= high) sharp.push({ midi, step, octave, alter: 1 });
      }
      if (FLATTABLE.has(step)) {
        const midi = base - 1;
        if (midi >= low && midi <= high) flat.push({ midi, step, octave, alter: -1 });
      }
    }
  }
  return { natural, sharp, flat };
}

function pickAlter(mode: AccidentalMode, rng: Rng): -1 | 0 | 1 {
  if (mode === "none") return 0;
  if (mode === "sharps") return rng() < 0.45 ? 1 : 0;
  if (mode === "flats") return rng() < 0.45 ? -1 : 0;
  // Mixed: a roughly equal blend of naturals, sharps and flats.
  const roll = rng();
  if (roll < 0.33) return 1;
  if (roll < 0.66) return -1;
  return 0;
}

function poolFor(pools: CandidatePools, alter: -1 | 0 | 1): NoteSpelling[] {
  if (alter === 1) return pools.sharp;
  if (alter === -1) return pools.flat;
  return pools.natural;
}

function chooseNote(
  pools: CandidatePools,
  mode: AccidentalMode,
  previousMidi: number | null,
  rng: Rng
): NoteSpelling {
  let pool = poolFor(pools, pickAlter(mode, rng));
  if (pool.length === 0) pool = pools.natural;
  if (pool.length === 0) {
    pool = pools.sharp.length > 0 ? pools.sharp : pools.flat;
  }
  if (pool.length === 0) {
    // Should be impossible for the ranges offered in the UI, but never throw.
    return { midi: 60, step: 0, octave: 4, alter: 0 };
  }

  // Prefer not to repeat the previous pitch back-to-back. If every candidate
  // has the same pitch (tiny range), repeating is unavoidable.
  const avoidable = pool.some((n) => n.midi !== previousMidi);
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = pool[Math.floor(rng() * pool.length)];
    if (!avoidable || candidate.midi !== previousMidi) return candidate;
  }
  return pool[Math.floor(rng() * pool.length)];
}

/**
 * Build one drill: `noteCount` random notes in the configured clef and range.
 * The caller supplies `rng` for deterministic tests.
 */
export function generateExercise(settings: SightReadingSettings, rng: Rng = Math.random): Exercise {
  const clef: ClefId =
    settings.clef === "random"
      ? CLEF_IDS[Math.min(CLEF_IDS.length - 1, Math.floor(rng() * CLEF_IDS.length))]
      : settings.clef;
  const { low, high } = resolveRange(clef, settings.range);
  const pools = buildPools(low, high);
  const count = Math.max(1, Math.min(64, Math.round(settings.noteCount)));

  const notes: SightReadingNote[] = [];
  let previousMidi: number | null = null;
  for (let i = 0; i < count; i++) {
    const spelling = chooseNote(pools, settings.accidentals, previousMidi, rng);
    notes.push({
      ...spelling,
      index: i,
      diatonic: diatonicIndex(spelling.octave, spelling.step),
    });
    previousMidi = spelling.midi;
  }

  return { clef, notes, low, high };
}

/** "C4 – A5" label for the resolved range. */
export function rangeLabel(low: number, high: number): string {
  return `${midiToNoteName(low)} – ${midiToNoteName(high)}`;
}

/** Format milliseconds as m:ss. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

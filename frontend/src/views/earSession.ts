import { RANGE_OPTIONS } from "../sightreading/exercise";

export const earRanges = [
  { id: "c4g4", label: "C4 – G4", low: 60, high: 67 },
  { id: "c4c5", label: "C4 – C5", low: 60, high: 72 },
  ...RANGE_OPTIONS.filter(({ id }) => id !== "auto"),
];
export const references = Array.from({ length: 88 }, (_, i) => i + 21);

export interface EarSettings {
  reference: number;
  range: string;
  blackKeys: boolean;
}
const storageKey = "b2b-ear-training";

/** 基准音和目标音各播一遍；输入在整题播完后才开放。 */
export const EAR_REFERENCE_MS = 500;
export const EAR_TARGET_AT_MS = 600;
export const EAR_TARGET_MS = 600;
export const EAR_PLAYBACK_MS = EAR_TARGET_AT_MS + EAR_TARGET_MS;
export const EAR_NEXT_MS = 800;
/** 同一基准音在这么短时间内收到两次输入，按重听处理。 */
export const EAR_REFERENCE_REPEAT_MS = 380;

export function normalizeEarSettings(raw: unknown): EarSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<EarSettings>;
  return {
    reference: value.reference && references.includes(value.reference) ? value.reference : 60,
    range: earRanges.find(({ id }) => id === value.range)?.id ?? "c4c5",
    blackKeys: value.blackKeys === true,
  };
}

export function loadEarSettings() {
  try {
    return normalizeEarSettings(JSON.parse(localStorage.getItem(storageKey) ?? "null"));
  } catch {
    return normalizeEarSettings(null);
  }
}

export function saveEarSettings(settings: EarSettings) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Storage may be blocked; retain the in-memory settings.
  }
}

export function earRange(settings: EarSettings) {
  return earRanges.find(({ id }) => id === settings.range) ?? earRanges[1];
}

export function pickTarget(settings: EarSettings, previous?: number) {
  const { low, high } = earRange(settings);
  const pitches = references.filter(
    (midi) =>
      midi >= low &&
      midi <= high &&
      midi !== previous &&
      midi !== settings.reference &&
      (settings.blackKeys || ![1, 3, 6, 8, 10].includes(midi % 12))
  );
  return pitches[Math.floor(Math.random() * pitches.length)];
}

export interface EarState {
  phase: "idle" | "loading" | "listening" | "answer" | "wrong" | "correct" | "error";
  solved: number;
  misses: number;
  played?: number;
}
export const initialEarState: EarState = { phase: "idle", solved: 0, misses: 0 };

export interface EarAudio {
  prepare(): Promise<boolean>;
  play(midi: number, durationMs: number, delayMs?: number, velocity?: number): unknown;
  cancelAll(): void;
}

// Keep the input gate synchronous: multiple note-ons can arrive before React
// renders feedback. The gate opens only after the whole reference/target pair.
export class EarSession {
  private state = initialEarState;
  private timer?: ReturnType<typeof setTimeout>;
  private target?: number;
  private settings = normalizeEarSettings(null);
  private token = 0;
  private lastReferenceInput = 0;

  constructor(
    private audio: EarAudio,
    private notify: (state: EarState) => void
  ) {}

  private update(patch: Partial<EarState>) {
    this.state = { ...this.state, ...patch };
    this.notify(this.state);
  }

  stop(notify = true) {
    this.token++;
    clearTimeout(this.timer);
    this.audio.cancelAll();
    this.target = undefined;
    this.lastReferenceInput = 0;
    this.state = initialEarState;
    if (notify) this.notify(this.state);
  }

  async start(settings: EarSettings) {
    this.stop();
    this.settings = settings;
    const token = this.token;
    this.update({ ...initialEarState, phase: "loading" });
    try {
      await this.audio.prepare();
    } catch {
      if (token === this.token) this.update({ phase: "error" });
      return;
    }
    if (token !== this.token) return;
    this.next();
  }

  private next() {
    this.target = pickTarget(this.settings, this.target);
    this.playPair(false);
  }

  replay() {
    if (this.target === undefined) return;
    this.playPair(true);
  }

  private playPair(cancelPrevious: boolean) {
    const token = ++this.token;
    clearTimeout(this.timer);
    if (cancelPrevious) this.audio.cancelAll();
    this.update({ phase: "listening", played: undefined });
    this.audio.play(this.settings.reference, EAR_REFERENCE_MS, 0);
    this.audio.play(this.target!, EAR_TARGET_MS, EAR_TARGET_AT_MS);
    this.timer = setTimeout(() => {
      if (token !== this.token) return;
      this.update({ phase: "answer" });
    }, EAR_PLAYBACK_MS);
  }

  answer({ midi, velocity }: { midi: number; velocity: number }) {
    if (velocity <= 0) return;

    // 基准音是参照物，不是答案：允许用户先按基准音再按目标音，不记作答。
    // 但同一基准音键被快速按两次时，视为「重听」：不用把手移去点重听按钮。
    if (midi === this.settings.reference) {
      if (
        this.state.phase === "listening" ||
        this.state.phase === "answer" ||
        this.state.phase === "wrong"
      ) {
        const now = Date.now();
        if (now - this.lastReferenceInput <= EAR_REFERENCE_REPEAT_MS) {
          this.lastReferenceInput = 0;
          this.replay();
        } else {
          this.lastReferenceInput = now;
        }
      }
      return;
    }

    if (
      (this.state.phase !== "answer" && this.state.phase !== "wrong") ||
      this.target === undefined
    )
      return;
    const token = ++this.token;
    clearTimeout(this.timer);
    if (midi === this.target) {
      this.update({
        phase: "correct",
        played: midi,
        solved: this.state.solved + 1,
      });
      this.timer = setTimeout(() => {
        if (token === this.token) this.next();
      }, EAR_NEXT_MS);
    } else {
      this.update({
        phase: "wrong",
        played: midi,
        misses: this.state.misses + 1,
      });
    }
  }

  /** 供界面读取当前目标音；不要提前显示给用户。 */
  get currentTarget() {
    return this.target;
  }
}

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
  /** 根据每个目标音的答对/答错次数调整下一题出现概率。 */
  adaptive: boolean;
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
    adaptive: value.adaptive !== false,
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

/** 听音选择目标音时用到的对错统计和出题历史。 */
export interface EarPickContext {
  adaptive?: boolean;
  correctByPitch?: ReadonlyMap<number, number>;
  wrongByPitch?: ReadonlyMap<number, number>;
  /** 已经出过的目标音，用于避免短时间内重复同一段音序。 */
  history?: readonly number[];
}

/** 相邻音程降权但不清除，避免来回级进太机械。 */
const ADJACENT_PENALTY = 0.3;
/** 即将重复最近出现过的四音序列时大幅降权，打破循环感。 */
const CYCLE_PENALTY = 0.04;
const CYCLE_LENGTH = 4;
const CYCLE_WINDOW = 24;
/** 答错越多权重越高、答对越多权重越低；上下限避免极端垄断或消失。 */
const ADAPTIVE_WEIGHT_FLOOR = 0.15;
const ADAPTIVE_WEIGHT_CAP = 5;

function adaptiveWeight(midi: number, context?: EarPickContext) {
  const wrong = context?.wrongByPitch?.get(midi) ?? 0;
  const correct = context?.correctByPitch?.get(midi) ?? 0;
  return Math.min(
    ADAPTIVE_WEIGHT_CAP,
    Math.max(ADAPTIVE_WEIGHT_FLOOR, (1 + 2 * wrong) / (1 + correct))
  );
}

function wouldRepeatCycle(candidate: number, history: readonly number[]) {
  if (history.length < CYCLE_LENGTH - 1) return false;
  const tail = history.slice(-(CYCLE_LENGTH - 1));
  const pattern = [...tail, candidate];
  const earliest = Math.max(0, history.length - CYCLE_WINDOW);
  for (let start = earliest; start <= history.length - CYCLE_LENGTH; start++) {
    if (pattern.every((midi, offset) => history[start + offset] === midi)) return true;
  }
  return false;
}

export function pickTarget(
  settings: EarSettings,
  previous?: number,
  context?: EarPickContext
): number {
  const { low, high } = earRange(settings);
  const pitches = references.filter(
    (midi) =>
      midi >= low &&
      midi <= high &&
      midi !== previous &&
      midi !== settings.reference &&
      (settings.blackKeys || ![1, 3, 6, 8, 10].includes(midi % 12))
  );
  const adaptive = context?.adaptive ?? settings.adaptive;
  const history = context?.history ?? [];
  const weighted = pitches.map((midi) => {
    let weight = adaptive ? adaptiveWeight(midi, context) : 1;
    // 相邻音程（半音或全音）更常出现会让题目显得机械，压低但不清除。
    if (previous !== undefined && Math.abs(midi - previous) <= 2) {
      weight *= ADJACENT_PENALTY;
    }
    if (wouldRepeatCycle(midi, history)) weight *= CYCLE_PENALTY;
    return { midi, weight };
  });
  const total = weighted.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * total;
  for (const item of weighted) {
    roll -= item.weight;
    if (roll < 0) return item.midi;
  }
  return weighted[weighted.length - 1].midi;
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
  private correctByPitch = new Map<number, number>();
  private wrongByPitch = new Map<number, number>();
  private targetHistory: number[] = [];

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
    this.correctByPitch.clear();
    this.wrongByPitch.clear();
    this.targetHistory = [];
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
    this.target = pickTarget(this.settings, this.target, {
      adaptive: this.settings.adaptive,
      correctByPitch: this.correctByPitch,
      wrongByPitch: this.wrongByPitch,
      history: this.targetHistory,
    });
    this.targetHistory.push(this.target);
    if (this.targetHistory.length > 32) this.targetHistory = this.targetHistory.slice(-32);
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
      this.correctByPitch.set(this.target, (this.correctByPitch.get(this.target) ?? 0) + 1);
      this.update({
        phase: "correct",
        played: midi,
        solved: this.state.solved + 1,
      });
      this.timer = setTimeout(() => {
        if (token === this.token) this.next();
      }, EAR_NEXT_MS);
    } else {
      this.wrongByPitch.set(this.target, (this.wrongByPitch.get(this.target) ?? 0) + 1);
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

import {
  barLength,
  eventStrength,
  generateBar,
  shortestNoteValue,
  type BeatStrength,
  type Level,
  type Meter,
  type RhythmEvent,
} from "./rhythm";

export interface RhythmOptions {
  meter: Meter;
  level: Level;
  bpm: number;
  /** 下落视觉流速倍率（相对默认速度，只影响轨道视觉，不影响音频节奏）。 */
  speed: number;
  bars: number;
  gap: "none" | "rest" | "demo";
  melody: boolean;
  click: boolean;
  dynamics: boolean;
}

export type Grade = "perfect" | "good" | "miss";

export interface Hold {
  id: number;
  bar: number;
  start: number;
  end: number;
  midi: number;
  state: "pending" | "holding" | "done";
  grade?: Grade;
  kind: "tap" | "hold";
  strength: BeatStrength;
  /** 正在按住它的输入通道（琴键 / 屏幕键 / 轨道触点）。 */
  claim?: string;
  /** 中途松手后的宽限截止时间；期间重新按住不算 miss。 */
  graceUntil?: number;
  /** 进入尾段后按原判定完成（Phira 的 pre_judge）；松手也不再算 miss。 */
  preJudge?: boolean;
}

export interface Section {
  kind: "gap" | "attempt";
  /** 当前段落对应的小节。 */
  bar: number;
  start: number;
  end: number;
  demo: boolean;
}

export interface Round {
  options: RhythmOptions;
  bars: RhythmEvent[][];
  barStarts: number[];
  holds: Hold[];
  sections: Section[];
  quarter: number;
  length: number;
  pulse: number;
  end: number;
}

// 与 Phira 判定一致：Perfect ±80ms、Good ±160ms、错过/无法判定在 220ms 后结算。
export const PERFECT_WINDOW = 0.08;
export const GOOD_WINDOW = 0.16;
export const BAD_WINDOW = 0.22;
/** Phira 的 Hold 松手宽限（UP_TOLERANCE）与尾段保护（LIMIT_BAD）。 */
export const HOLD_RELEASE_GRACE = 0.05;
export const HOLD_TAIL_GRACE = BAD_WINDOW;
/** Hold 按住时持续发射打击特效的间隔（Phira HOLD_PARTICLE_INTERVAL）。 */
export const HOLD_FX_INTERVAL = 0.15;
const EPSILON = 1e-9;

/** 只有本轮最短的音符时值使用 tap；其余时值都是需要按住尾部的 hold。 */
function noteKind(duration: number, shortest: number): "tap" | "hold" {
  return Number.isFinite(shortest) && duration <= shortest + EPSILON ? "tap" : "hold";
}

export interface RoundStats {
  perfect: number;
  good: number;
  miss: number;
  combo: number;
  maxCombo: number;
  judged: number;
  total: number;
  /** 仅按已判定的音符计算；还没有音符被判定时为 null。 */
  accuracy: number | null;
}

export type PressResult =
  | { kind: "hit"; grade: Exclude<Grade, "miss">; hold: Hold; offsetMs: number }
  | { kind: "wrongPitch"; hold: Hold }
  | { kind: "empty" }
  | { kind: "ignored" };

export type ReleaseResult =
  | { kind: "grace"; hold: Hold }
  | { kind: "safe"; hold: Hold }
  | { kind: "ignored" };

export function makeRound(options: RhythmOptions): Round {
  const quarter = 60 / options.bpm;
  const length = barLength(options.meter) * quarter;
  const pulse = options.meter === "6/8" ? 1.5 * quarter : quarter;
  const bars: RhythmEvent[][] = [];
  const barStarts: number[] = [];
  // No mandatory count-in: the first bar is demonstrated, then the learner starts.
  const sections: Section[] = [{ kind: "gap", bar: 0, start: 0, end: length, demo: true }];
  let cursor = length;

  for (let bar = 0; bar < options.bars; bar++) {
    if (bar > 0 && options.gap !== "none") {
      sections.push({
        kind: "gap",
        bar,
        start: cursor,
        end: cursor + length,
        demo: options.gap === "demo",
      });
      cursor += length;
    }
    sections.push({ kind: "attempt", bar, start: cursor, end: cursor + length, demo: false });
    bars.push(generateBar(options.meter, options.level));
    barStarts.push(cursor);
    cursor += length;
  }

  const shortestNote = shortestNoteValue(bars.flat());

  const holds: Hold[] = [];
  let id = 0;
  bars.forEach((events, bar) => {
    for (const event of events) {
      if (event.midi === null) continue;
      holds.push({
        id: id++,
        bar,
        start: barStarts[bar] + event.start * quarter,
        end: barStarts[bar] + (event.start + event.duration) * quarter,
        midi: event.midi,
        state: "pending",
        kind: noteKind(event.duration, shortestNote),
        strength: eventStrength(options.meter, event.start),
      });
    }
  });
  holds.sort((a, b) => a.start - b.start || a.id - b.id);

  return {
    options,
    bars,
    barStarts,
    holds,
    sections,
    quarter,
    length,
    pulse,
    end: cursor,
  };
}

export function sectionAt(round: Round, time: number): Section {
  let current = round.sections[0];
  for (const section of round.sections) {
    if (time >= section.start) current = section;
    else break;
  }
  return current;
}

/** Which bar (and event) the staff/lane should show at this moment. */
export function staffAt(round: Round, time: number): { bar: number; index: number } {
  const section = sectionAt(round, time);
  const events = round.bars[section.bar];
  if (section.kind === "gap" && !section.demo) return { bar: section.bar, index: -1 };
  const local = (time - section.start) / round.quarter;
  const index = events.findIndex((e) => local >= e.start && local < e.start + e.duration);
  return { bar: section.bar, index };
}

export function barAt(round: Round, time: number): number {
  const section = sectionAt(round, time);
  return section.bar;
}

/** Mark freshly missed notes and completed holds. Returns true if state changed. */
export function resolve(round: Round, time: number): boolean {
  let changed = false;
  for (const hold of round.holds) {
    if (hold.state === "pending") {
      if (time > hold.start + BAD_WINDOW) {
        hold.state = "done";
        hold.grade = "miss";
        changed = true;
      }
      continue;
    }
    if (hold.state !== "holding") continue;
    if (time >= hold.end) {
      // Phira 的 Hold 在到达尾端时才算最终判定；此前松手只记录预判。
      hold.state = "done";
      hold.claim = undefined;
      hold.graceUntil = undefined;
      changed = true;
      continue;
    }
    if (hold.end - time <= HOLD_TAIL_GRACE) {
      // 尾段保护优先于松手宽限：进入该窗口后即使已松手也会在尾端完成。
      if (!hold.preJudge) {
        hold.preJudge = true;
        hold.graceUntil = undefined;
        changed = true;
      }
      continue;
    }
    if (hold.claim === undefined && hold.graceUntil !== undefined && time > hold.graceUntil) {
      hold.state = "done";
      hold.grade = "miss";
      hold.graceUntil = undefined;
      changed = true;
    }
  }
  return changed;
}

export function press(
  round: Round,
  time: number,
  channel: string,
  midi: number | null,
  checkPitch: boolean
): PressResult {
  resolve(round, time);
  if (round.holds.some((h) => h.state === "holding" && h.claim === channel)) {
    return { kind: "ignored" };
  }
  // 松手宽限内重新按住：恢复同一个 hold，不重新计数、不重播音效/特效。
  const resumable = round.holds
    .filter(
      (h) =>
        h.state === "holding" &&
        h.claim === undefined &&
        !h.preJudge &&
        h.graceUntil !== undefined &&
        time <= h.graceUntil + EPSILON &&
        (!checkPitch || midi === null || h.midi === midi)
    )
    .sort((a, b) => a.start - b.start)[0];
  if (resumable) {
    resumable.claim = channel;
    resumable.graceUntil = undefined;
    return { kind: "ignored" };
  }

  const candidates = round.holds
    .filter((h) => h.state === "pending" && Math.abs(time - h.start) <= GOOD_WINDOW + EPSILON)
    .sort((a, b) => Math.abs(time - a.start) - Math.abs(time - b.start));
  if (candidates.length === 0) return { kind: "empty" };

  const pitched = checkPitch && midi !== null ? candidates.find((h) => h.midi === midi) : undefined;
  const hold = pitched ?? candidates[0];
  if (checkPitch && midi !== null && hold.midi !== midi) {
    return { kind: "wrongPitch", hold };
  }

  const offset = time - hold.start;
  const grade = Math.abs(offset) <= PERFECT_WINDOW + EPSILON ? "perfect" : "good";
  hold.grade = grade;
  if (hold.kind === "tap") {
    // Tap notes finish on the press; there is no tail to hold.
    hold.state = "done";
    hold.claim = undefined;
  } else {
    hold.state = "holding";
    hold.claim = channel;
    hold.graceUntil = undefined;
    hold.preJudge = false;
  }
  return { kind: "hit", grade, hold, offsetMs: Math.round(offset * 1000) };
}

/**
 * 松开一个 claim。尾段内直接锁定为完成（等尾端结算）；否则进入 50ms 宽限，
 * 期间可由同一或另一输入通道重新按住，超过宽限才判 miss。
 */
export function release(round: Round, time: number, channel: string): ReleaseResult {
  resolve(round, time);
  const hold = round.holds.find((h) => h.state === "holding" && h.claim === channel);
  if (!hold) return { kind: "ignored" };
  if (hold.preJudge || hold.end - time <= HOLD_TAIL_GRACE + EPSILON) {
    hold.preJudge = true;
    hold.claim = undefined;
    hold.graceUntil = undefined;
    return { kind: "safe", hold };
  }
  hold.claim = undefined;
  hold.graceUntil = time + HOLD_RELEASE_GRACE;
  return { kind: "grace", hold };
}

/**
 * Hold 按住期间的持续打击特效：Phira 在 Hold 判定状态下每个 HOLD_FX_INTERVAL
 * 发一次（按最初的 Perfect/Good 颜色），直到尾端或 miss。调用方先 resolve。
 */
export function takeHoldEffectGrades(
  round: Round,
  time: number,
  timers: Map<number, number>
): Array<Exclude<Grade, "miss">> {
  const grades: Array<Exclude<Grade, "miss">> = [];
  for (const hold of round.holds) {
    if (hold.state !== "holding") continue;
    const next = timers.get(hold.id);
    if (next === undefined || time < next) continue;
    if (hold.grade === "perfect" || hold.grade === "good") grades.push(hold.grade);
    const following = next + HOLD_FX_INTERVAL;
    timers.set(hold.id, following > time ? following : time + HOLD_FX_INTERVAL);
  }
  return grades;
}

export function stats(round: Round): RoundStats {
  let perfect = 0;
  let good = 0;
  let miss = 0;
  let combo = 0;
  let maxCombo = 0;
  for (const hold of round.holds) {
    // Hold 在按下时只记录初始判定；要到尾端/miss 结算（state=done）才影响连击与准确率。
    if (hold.state !== "done" || hold.grade === undefined) continue;
    if (hold.grade === "miss") {
      miss++;
      combo = 0;
    } else {
      if (hold.grade === "perfect") perfect++;
      else good++;
      combo++;
      maxCombo = Math.max(maxCombo, combo);
    }
  }
  const judged = perfect + good + miss;
  return {
    perfect,
    good,
    miss,
    combo,
    maxCombo,
    judged,
    total: round.holds.length,
    accuracy: judged > 0 ? ((perfect + good * 0.65) / judged) * 100 : null,
  };
}

/** True once every hold has been judged and the final bar is over. */
export function isComplete(round: Round, time: number): boolean {
  resolve(round, time);
  return time >= round.end + 0.12 && round.holds.every((h) => h.state === "done");
}

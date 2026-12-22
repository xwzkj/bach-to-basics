import { barLength, generateBar, type Level, type Meter, type RhythmEvent } from "./rhythm";

export interface RhythmOptions {
  meter: Meter;
  level: Level;
  bpm: number;
  bars: number;
  gap: "none" | "rest" | "demo";
  melody: boolean;
  click: boolean;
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
  /** 正在按住它的输入通道（琴键 / 屏幕键 / 轨道触点）。 */
  claim?: string;
}

export interface Section {
  kind: "countin" | "gap" | "attempt";
  /** gap 与 attempt 为对应小节；countin 为 -1。 */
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

export const PERFECT_WINDOW = 0.07;
export const GOOD_WINDOW = 0.14;
const EPSILON = 1e-9;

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
  | { kind: "early"; hold: Hold }
  | { kind: "finished"; hold: Hold }
  | { kind: "ignored" };

export function makeRound(options: RhythmOptions): Round {
  const quarter = 60 / options.bpm;
  const length = barLength(options.meter) * quarter;
  const pulse = options.meter === "6/8" ? 1.5 * quarter : quarter;
  const bars: RhythmEvent[][] = [];
  const barStarts: number[] = [];
  const sections: Section[] = [{ kind: "countin", bar: -1, start: 0, end: length, demo: false }];
  let cursor = length;

  for (let bar = 0; bar < options.bars; bar++) {
    if (options.gap !== "none") {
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
  if (section.kind === "countin") return { bar: 0, index: -1 };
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
    if (hold.state === "pending" && time > hold.start + GOOD_WINDOW) {
      hold.state = "done";
      hold.grade = "miss";
      changed = true;
    } else if (hold.state === "holding" && time >= hold.end) {
      hold.state = "done";
      hold.claim = undefined;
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
  hold.state = "holding";
  hold.grade = grade;
  hold.claim = channel;
  return { kind: "hit", grade, hold, offsetMs: Math.round(offset * 1000) };
}

/** 长条尾部的宽容窗口：长音给更宽的时间，但仍要求保持到接近尾端。 */
export function tailWindow(hold: Hold): number {
  const duration = hold.end - hold.start;
  return Math.max(GOOD_WINDOW, Math.min(0.32, duration * 0.6));
}

export function release(round: Round, time: number, channel: string): ReleaseResult {
  resolve(round, time);
  const hold = round.holds.find((h) => h.state === "holding" && h.claim === channel);
  if (!hold) return { kind: "ignored" };
  hold.claim = undefined;
  hold.state = "done";
  if (time < hold.end - tailWindow(hold)) {
    hold.grade = "miss";
    return { kind: "early", hold };
  }
  return { kind: "finished", hold };
}

export function stats(round: Round): RoundStats {
  let perfect = 0;
  let good = 0;
  let miss = 0;
  let combo = 0;
  let maxCombo = 0;
  for (const hold of round.holds) {
    if (hold.grade === undefined) continue;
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
  return time >= round.end + 0.12 && round.holds.every((h) => h.grade !== undefined);
}

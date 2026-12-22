import { describe, expect, it } from "vitest";
import {
  BAD_WINDOW,
  GOOD_WINDOW,
  HOLD_FX_INTERVAL,
  HOLD_RELEASE_GRACE,
  HOLD_TAIL_GRACE,
  PERFECT_WINDOW,
  makeRound,
  press,
  release,
  resolve,
  sectionAt,
  staffAt,
  stats,
  takeHoldEffectGrades,
  type Round,
  type RhythmOptions,
} from "../sightreading/round";
import { eventStrength, shortestNoteValue } from "../sightreading/rhythm";

const baseOptions: RhythmOptions = {
  meter: "4/4",
  level: "easy",
  bpm: 60,
  speed: 1,
  bars: 4,
  gap: "none",
  melody: false,
  click: false,
  dynamics: true,
};

/** Solo one generated note and make sure it is a real hold (not a tap). */
function oneHold(round: Round, index = 0): Round {
  const hold = round.holds[index];
  return {
    ...round,
    holds: [
      {
        ...hold,
        kind: "hold",
        end: Math.max(hold.end, hold.start + 2 * round.quarter),
      },
    ],
  };
}

describe("rhythm timeline", () => {
  it("starts with a demo bar and puts gaps only between attempts", () => {
    const none = makeRound(baseOptions);
    expect(none.sections.map((s) => s.kind)).toEqual([
      "gap",
      "attempt",
      "attempt",
      "attempt",
      "attempt",
    ]);
    expect(none.sections[0]).toMatchObject({ bar: 0, demo: true, start: 0, end: 4 });
    expect(none.sections.map((s) => s.start)).toEqual([0, 4, 8, 12, 16]);
    expect(none.sections.map((s) => s.end)).toEqual([4, 8, 12, 16, 20]);

    const demo = makeRound({ ...baseOptions, gap: "demo" });
    expect(demo.sections.map((s) => s.kind)).toEqual([
      "gap",
      "attempt",
      "gap",
      "attempt",
      "gap",
      "attempt",
      "gap",
      "attempt",
    ]);
    expect(demo.sections.filter((s) => s.kind === "gap").map((s) => s.bar)).toEqual([0, 1, 2, 3]);
    expect(demo.sections.filter((s) => s.kind === "gap").every((s) => s.demo)).toBe(true);
    expect(demo.end).toBe(32);

    const rest = makeRound({ ...baseOptions, gap: "rest" });
    expect(rest.sections.filter((s) => s.kind === "gap").map((s) => s.demo)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("matches generated notes, tap/hold kinds and strength in time order", () => {
    const round = makeRound({ ...baseOptions, gap: "demo" });
    const shortest = shortestNoteValue(round.bars.flat());
    for (const hold of round.holds) {
      const start = (hold.start - round.barStarts[hold.bar]) / round.quarter;
      const event = round.bars[hold.bar].find(
        (e) => e.midi === hold.midi && Math.abs(e.start - start) < 1e-9
      );
      expect(event).toBeTruthy();
      expect(hold.end).toBeGreaterThan(hold.start);
      // 本轮最短的音符才用 tap，其余不同时值的音符用 hold 才能区分开。
      expect(hold.kind).toBe(event!.duration <= shortest + 1e-9 ? "tap" : "hold");
      expect(hold.strength).toBe(eventStrength(round.options.meter, event!.start));
    }
    const sorted = [...round.holds].sort((a, b) => a.start - b.start);
    expect(round.holds).toEqual(sorted);
    expect(round.holds.every((h) => round.options.bars > h.bar && h.bar >= 0)).toBe(true);
  });

  it("uses tap only for the shortest note value, never longer values", () => {
    for (let sample = 0; sample < 20; sample++) {
      const round = makeRound({ ...baseOptions, level: "hard", gap: "none" });
      const shortest = shortestNoteValue(round.bars.flat());
      for (const hold of round.holds) {
        const event = round.bars[hold.bar].find(
          (e) =>
            e.midi === hold.midi &&
            Math.abs(e.start - (hold.start - round.barStarts[hold.bar]) / round.quarter) < 1e-9
        );
        const isShortest = Math.abs(event!.duration - shortest) < 1e-9;
        expect(hold.kind === "tap").toBe(isShortest);
      }
    }
  });

  it("finds the current section and staff event", () => {
    const round = makeRound(baseOptions);
    expect(sectionAt(round, 0)).toMatchObject({ kind: "gap", demo: true });
    expect(staffAt(round, 0)).toEqual({ bar: 0, index: 0 });
    expect(sectionAt(round, 4.5).kind).toBe("attempt");
    const staff = staffAt(round, 4.5);
    expect(staff.bar).toBe(0);
    expect(staff.index).toBeGreaterThanOrEqual(0);
    expect(staffAt(makeRound({ ...baseOptions, gap: "rest" }), 9)).toEqual({
      bar: 1,
      index: -1,
    });
  });
});

describe("rhythm variety", () => {
  it("keeps generated rounds free of long rests", () => {
    for (const meter of ["2/4", "3/4", "4/4", "6/8"] as const) {
      for (const level of ["easy", "normal", "hard"] as const) {
        for (let sample = 0; sample < 20; sample++) {
          const round = makeRound({ ...baseOptions, meter, level, bars: 4 });
          for (const events of round.bars) {
            let run = 0;
            for (const event of events) {
              run = event.midi === null ? run + event.duration : 0;
              expect(run).toBeLessThanOrEqual(1 + 1e-9);
            }
          }
        }
      }
    }
  });
});

describe("rhythm judgement", () => {
  it("grades a press at the head as perfect and counts the hold after resolve", () => {
    const round = oneHold(makeRound(baseOptions));
    const hold = round.holds[0];
    expect(press(round, hold.start + 0.02, "key:60", hold.midi, true).kind).toBe("hit");
    expect(hold.state).toBe("holding");
    expect(hold.grade).toBe("perfect");
    const before = stats(round);
    // Hold 的最终判定要到尾端才结算；按下时还不计连击/准确率。
    expect(before).toMatchObject({ perfect: 0, combo: 0, judged: 0, accuracy: null });

    resolve(round, hold.end);
    expect(hold.state).toBe("done");
    expect(hold.grade).toBe("perfect");
    expect(stats(round)).toMatchObject({ perfect: 1, combo: 1, maxCombo: 1 });
  });

  it("opens at the head and rejects presses outside the window", () => {
    const early = oneHold(makeRound(baseOptions), 0);
    const target = early.holds[0];
    expect(press(early, target.start - PERFECT_WINDOW, "a", target.midi, false).kind).toBe("hit");
    expect(target.grade).toBe("perfect");

    const good = oneHold(makeRound(baseOptions), 0);
    const goodTarget = good.holds[0];
    const goodResult = press(
      good,
      goodTarget.start + PERFECT_WINDOW + 0.02,
      "a",
      goodTarget.midi,
      false
    );
    expect(goodResult.kind).toBe("hit");
    expect(goodResult.kind === "hit" && goodResult.grade).toBe("good");

    const tooEarly = oneHold(makeRound(baseOptions), 0);
    const tooEarlyTarget = tooEarly.holds[0];
    expect(press(tooEarly, tooEarlyTarget.start - GOOD_WINDOW - 0.001, "a", 0, false).kind).toBe(
      "empty"
    );
  });

  it("lets a lane touch pass the pitch check in melody mode", () => {
    const round = oneHold(makeRound({ ...baseOptions, melody: true }), 0);
    const target = round.holds[0];
    expect(press(round, target.start, "lane:1", null, true).kind).toBe("hit");
  });

  it("a wrong pitch is reported without consuming the note", () => {
    const round = oneHold(makeRound(baseOptions), 0);
    const target = round.holds[0];
    const wrong = target.midi === 60 ? 61 : 60;
    expect(press(round, target.start, "key:wrong", wrong, true).kind).toBe("wrongPitch");
    expect(target.state).toBe("pending");
    expect(press(round, target.start + 0.01, "key:right", target.midi, true).kind).toBe("hit");
  });

  it("allows a short release grace and resumes the same hold without re-judging", () => {
    const round = oneHold(makeRound(baseOptions), 0);
    const target = round.holds[0];
    press(round, target.start, "finger", target.midi, false);
    const released = release(round, target.start + 0.1, "finger");
    expect(released.kind).toBe("grace");
    expect(target.state).toBe("holding");
    expect(target.claim).toBeUndefined();

    const resumeAt = target.start + 0.1 + HOLD_RELEASE_GRACE - 0.01;
    resolve(round, resumeAt);
    expect(target.state).toBe("holding");
    expect(target.grade).toBe("perfect");
    expect(stats(round).miss).toBe(0);

    const resumed = press(round, resumeAt, "other", target.midi, false);
    expect(resumed.kind).toBe("ignored");
    expect(target.state).toBe("holding");
    expect(target.claim).toBe("other");
    expect(stats(round).perfect).toBe(0);
  });

  it("marks a hold missed after release grace expires", () => {
    const round = oneHold(makeRound(baseOptions), 0);
    const target = round.holds[0];
    press(round, target.start, "finger", target.midi, false);
    release(round, target.start + 0.1, "finger");
    resolve(round, target.start + 0.1 + HOLD_RELEASE_GRACE + 0.001);
    expect(target.state).toBe("done");
    expect(target.grade).toBe("miss");
    expect(stats(round).miss).toBe(1);
  });

  it("locks a tail release inside the tail grace and completes at the end", () => {
    const round = oneHold(makeRound(baseOptions), 0);
    const target = round.holds[0];
    press(round, target.start, "finger", target.midi, false);
    const released = release(round, target.end - HOLD_TAIL_GRACE + 0.001, "finger");
    expect(released.kind).toBe("safe");
    expect(target.state).toBe("holding");
    expect(target.preJudge).toBe(true);
    expect(target.claim).toBeUndefined();
    expect(stats(round).miss).toBe(0);

    resolve(round, target.end - 0.01);
    expect(target.state).toBe("holding");
    resolve(round, target.end);
    expect(target.state).toBe("done");
    expect(target.grade).toBe("perfect");
    expect(stats(round)).toMatchObject({ perfect: 1, combo: 1, judged: 1 });
  });

  it("leaves an unpressed hold pending until the BAD window, then misses it", () => {
    const round = oneHold(makeRound(baseOptions), 0);
    const hold = round.holds[0];
    resolve(round, hold.start + GOOD_WINDOW + 0.01);
    expect(hold.state).toBe("pending");
    resolve(round, hold.start + BAD_WINDOW + 0.001);
    expect(hold.state).toBe("done");
    expect(hold.grade).toBe("miss");
    expect(stats(round).miss).toBe(1);
    // miss 后仍保留到它的尾端，渲染层会半透明画完这段；这里确认对象没有被提前删除。
    expect(hold.end).toBeGreaterThan(hold.start + BAD_WINDOW);
  });

  it("leaves an unpressed tap pending until the BAD window too", () => {
    const round = oneHold(makeRound(baseOptions), 0);
    const tap = { ...round.holds[0], kind: "tap" as const };
    const single = { ...round, holds: [tap] };
    resolve(single, tap.start + GOOD_WINDOW + 0.01);
    expect(tap.state).toBe("pending");
    resolve(single, tap.start + BAD_WINDOW + 0.001);
    expect(tap.state).toBe("done");
    expect(tap.grade).toBe("miss");
  });

  it("emits a hold hit effect every interval while it is held and stops after the tail", () => {
    const round = oneHold(makeRound(baseOptions), 0);
    const target = round.holds[0];
    press(round, target.start, "finger", target.midi, false);
    const timers = new Map([[target.id, target.start + HOLD_FX_INTERVAL]]);

    expect(takeHoldEffectGrades(round, target.start + HOLD_FX_INTERVAL - 0.01, timers)).toEqual([]);
    expect(takeHoldEffectGrades(round, target.start + HOLD_FX_INTERVAL, timers)).toEqual([
      "perfect",
    ]);
    expect(timers.get(target.id)).toBeCloseTo(target.start + HOLD_FX_INTERVAL * 2);

    resolve(round, target.end);
    expect(takeHoldEffectGrades(round, target.end + HOLD_FX_INTERVAL, timers)).toEqual([]);
  });

  it("ignores a second press from the same channel while it is holding", () => {
    const single = oneHold(makeRound(baseOptions));
    const hold = single.holds[0];
    press(single, hold.start, "same", hold.midi, false);
    expect(press(single, hold.start, "same", hold.midi, false).kind).toBe("ignored");
  });

  it("finishes tap notes on the press, with no tail requirement", () => {
    const solo = oneHold(makeRound(baseOptions), 0);
    const tap = { ...solo.holds[0], kind: "tap" as const };
    const round = { ...solo, holds: [tap] };
    const hit = press(round, tap.start, "finger", tap.midi, false);
    expect(hit.kind).toBe("hit");
    expect(tap.state).toBe("done");
    expect(release(round, tap.start + 0.05, "finger").kind).toBe("ignored");
    expect(stats(round)).toMatchObject({ perfect: 1, judged: 1 });
  });
});

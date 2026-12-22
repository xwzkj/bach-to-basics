import { describe, expect, it } from "vitest";
import {
  GOOD_WINDOW,
  PERFECT_WINDOW,
  makeRound,
  press,
  release,
  resolve,
  sectionAt,
  staffAt,
  stats,
  type Round,
  type RhythmOptions,
} from "../sightreading/round";

const baseOptions: RhythmOptions = {
  meter: "4/4",
  level: "easy",
  bpm: 60,
  bars: 4,
  gap: "none",
  melody: false,
  click: false,
};

function oneHold(round: Round, index = 0): Round {
  return { ...round, holds: [round.holds[index]] };
}

describe("rhythm timeline", () => {
  it("keeps exactly one lead-in bar and places gaps only between attempts", () => {
    const none = makeRound(baseOptions);
    expect(none.sections.map((s) => s.kind)).toEqual([
      "countin",
      "attempt",
      "attempt",
      "attempt",
      "attempt",
    ]);
    expect(none.sections.map((s) => s.start)).toEqual([0, 4, 8, 12, 16]);
    expect(none.sections.map((s) => s.end)).toEqual([4, 8, 12, 16, 20]);

    const demo = makeRound({ ...baseOptions, gap: "demo" });
    expect(demo.sections.map((s) => s.kind)).toEqual([
      "countin",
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
    expect(demo.end).toBe(36);
  });

  it("matches holds to the generated events, in time order", () => {
    const round = makeRound({ ...baseOptions, gap: "demo" });
    for (const hold of round.holds) {
      const start = (hold.start - round.barStarts[hold.bar]) / round.quarter;
      const event = round.bars[hold.bar].find(
        (e) => e.midi === hold.midi && Math.abs(e.start - start) < 1e-9
      );
      expect(event).toBeTruthy();
      expect(hold.end).toBeGreaterThan(hold.start);
    }
    const sorted = [...round.holds].sort((a, b) => a.start - b.start);
    expect(round.holds).toEqual(sorted);
    expect(round.holds.every((h) => round.options.bars > h.bar && h.bar >= 0)).toBe(true);
  });

  it("finds the current section and staff event", () => {
    const round = makeRound(baseOptions);
    expect(sectionAt(round, 0).kind).toBe("countin");
    expect(staffAt(round, 1)).toEqual({ bar: 0, index: -1 });
    expect(sectionAt(round, 4.5).kind).toBe("attempt");
    const staff = staffAt(round, 4.5);
    expect(staff.bar).toBe(0);
    expect(staff.index).toBeGreaterThanOrEqual(0);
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
    expect(before).toMatchObject({ perfect: 1, combo: 1, maxCombo: 1, judged: 1 });
    expect(before.accuracy).toBe(100);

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
    const round = makeRound(baseOptions);
    const target = round.holds.find((h) => h.start >= 4);
    if (!target) throw new Error("missing hold");
    const single = oneHold(round, round.holds.indexOf(target));
    const wrong = target.midi === 60 ? 61 : 60;
    expect(press(single, target.start, "key:wrong", wrong, true).kind).toBe("wrongPitch");
    expect(target.state).toBe("pending");
    expect(press(single, target.start + 0.01, "key:right", target.midi, true).kind).toBe("hit");
  });

  it("releases before the tail as a miss, but a generous early tail release still completes it", () => {
    const early = makeRound(baseOptions);
    const target = early.holds.find((h) => h.start >= 4 && h.end - h.start > 0.6);
    if (!target) throw new Error("missing hold");
    press(early, target.start, "finger", target.midi, false);
    const releasedEarly = release(early, target.start + 0.1, "finger");
    expect(releasedEarly.kind).toBe("early");
    expect(target.grade).toBe("miss");

    const near = makeRound(baseOptions);
    const nearTarget = near.holds.find((h) => h.start >= 4 && h.end - h.start > 0.6);
    if (!nearTarget) throw new Error("missing hold");
    press(near, nearTarget.start, "finger", nearTarget.midi, false);
    const releasedNear = release(near, nearTarget.end - 0.25, "finger");
    expect(releasedNear.kind).toBe("finished");
    expect(nearTarget.grade).toBe("perfect");
  });

  it("marks a hold missed after its window and auto-completes after the tail", () => {
    const round = makeRound(baseOptions);
    const first = round.holds[0];
    const single = oneHold(round, 0);
    resolve(single, first.start + 0.01);
    expect(first.state).toBe("pending");
    resolve(single, first.start + GOOD_WINDOW + 0.01);
    expect(first.state).toBe("done");
    expect(first.grade).toBe("miss");
    expect(stats(single).miss).toBe(1);
  });

  it("ignores a second press from the same channel while it is holding", () => {
    const round = makeRound(baseOptions);
    const single = oneHold(round);
    const hold = single.holds[0];
    press(single, hold.start, "same", hold.midi, false);
    expect(press(single, hold.start, "same", hold.midi, false).kind).toBe("ignored");
  });
});

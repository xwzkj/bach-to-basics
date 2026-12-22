import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bus from "../engine/EventBus";
import {
  EAR_NEXT_MS,
  EAR_PLAYBACK_MS,
  EAR_REFERENCE_MS,
  EAR_TARGET_AT_MS,
  EAR_TARGET_MS,
  EarSession,
  normalizeEarSettings,
  pickTarget,
} from "../views/earSession";

const settings = normalizeEarSettings({ reference: 57, range: "c4g4" });

function setup(prepare = vi.fn(async () => true)) {
  const audio = { prepare, play: vi.fn(), cancelAll: vi.fn() };
  const notify = vi.fn();
  const session = new EarSession(audio, notify);
  return { session, audio, notify };
}

const lastPhase = (notify: ReturnType<typeof vi.fn>) =>
  (notify.mock.calls.at(-1)?.[0] as { phase: string } | undefined)?.phase;

describe("ear training", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("validates saved preferences and selects only eligible pitches", () => {
    expect(normalizeEarSettings({ reference: 900, range: "auto", blackKeys: "no" })).toEqual({
      reference: 60,
      range: "c4c5",
      blackKeys: false,
      adaptive: true,
    });
    expect(normalizeEarSettings({ adaptive: false })).toMatchObject({ adaptive: false });
    expect(pickTarget(settings, 60)).toBe(62);
    expect(pickTarget({ ...settings, blackKeys: true }, 60)).toBe(61);
    vi.mocked(Math.random).mockReturnValue(0.999);
    expect(pickTarget(settings)).toBe(67);
  });

  it("weights wrong targets higher and mastered targets lower when adaptive is on", () => {
    vi.mocked(Math.random).mockReturnValue(0.6);
    const wrongOnce = new Map([[62, 4]]);
    expect(
      pickTarget(settings, undefined, {
        adaptive: true,
        correctByPitch: new Map(),
        wrongByPitch: wrongOnce,
        history: [],
      })
    ).toBe(62);
    expect(
      pickTarget(settings, undefined, {
        adaptive: false,
        correctByPitch: new Map(),
        wrongByPitch: wrongOnce,
        history: [],
      })
    ).toBe(65);

    vi.mocked(Math.random).mockReturnValue(0.1);
    const mastered = new Map([[60, 4]]);
    expect(
      pickTarget(settings, undefined, {
        adaptive: true,
        correctByPitch: mastered,
        wrongByPitch: new Map(),
        history: [],
      })
    ).toBe(62);
    expect(
      pickTarget(settings, undefined, {
        adaptive: false,
        correctByPitch: mastered,
        wrongByPitch: new Map(),
        history: [],
      })
    ).toBe(60);
  });

  it("reduces consecutive adjacent targets without making them impossible", () => {
    vi.mocked(Math.random).mockReturnValue(0.35);
    expect(pickTarget(settings, 64)).toBe(60);
    expect(pickTarget(settings, 64)).not.toBe(62);
  });

  it("avoids repeating a recent four-note target sequence", () => {
    vi.mocked(Math.random).mockReturnValue(0.8);
    expect(pickTarget(settings, 65)).toBe(64);
    expect(
      pickTarget(settings, 65, {
        adaptive: false,
        history: [62, 60, 65, 64, 62, 60, 65],
      })
    ).toBe(62);
  });

  it("never picks the reference as the target, even when it is inside the range", () => {
    const inRange = normalizeEarSettings({ reference: 60, range: "c4g4" });
    for (let i = 0; i < 40; i++) {
      vi.mocked(Math.random).mockReturnValueOnce(i / 40);
      expect(pickTarget(inRange)).not.toBe(inRange.reference);
      vi.mocked(Math.random).mockReturnValueOnce(i / 40);
      expect(pickTarget(inRange, 62)).not.toBe(inRange.reference);
    }
  });

  it("plays the pair and opens the gate only after the whole playback", async () => {
    const { session, audio, notify } = setup();
    const emit = vi.spyOn(bus, "emit");
    await session.start(settings);
    expect(audio.play.mock.calls).toEqual([
      [57, EAR_REFERENCE_MS, 0],
      [60, EAR_TARGET_MS, EAR_TARGET_AT_MS],
    ]);
    expect(lastPhase(notify)).toBe("listening");
    session.answer({ midi: 60, velocity: 90 });
    expect(lastPhase(notify)).toBe("listening");
    vi.advanceTimersByTime(EAR_TARGET_AT_MS);
    expect(lastPhase(notify)).toBe("listening");
    vi.advanceTimersByTime(EAR_PLAYBACK_MS - EAR_TARGET_AT_MS);
    expect(lastPhase(notify)).toBe("answer");
    session.answer({ midi: 60, velocity: 90 });
    expect(lastPhase(notify)).toBe("correct");
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: "correct", solved: 1, misses: 0, played: 60 })
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not auto-replay a wrong answer, keeps answering open, then advances after a correct answer", async () => {
    const { session, audio, notify } = setup();
    await session.start(settings);
    vi.advanceTimersByTime(EAR_PLAYBACK_MS);
    session.answer({ midi: 72, velocity: 90 });
    expect(lastPhase(notify)).toBe("wrong");
    const wrongCount = audio.play.mock.calls.length;
    vi.advanceTimersByTime(2000);
    expect(lastPhase(notify)).toBe("wrong");
    expect(audio.play).toHaveBeenCalledTimes(wrongCount);

    session.answer({ midi: 60, velocity: 90 });
    expect(lastPhase(notify)).toBe("correct");
    vi.advanceTimersByTime(EAR_NEXT_MS);
    expect(audio.play.mock.calls.slice(-2)).toEqual([
      [57, EAR_REFERENCE_MS, 0],
      [62, EAR_TARGET_MS, EAR_TARGET_AT_MS],
    ]);
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ solved: 1, misses: 1 }));
  });

  it("ignores reference-key input so the learner can play reference then target", async () => {
    const { session, notify } = setup();
    await session.start(settings);
    vi.advanceTimersByTime(EAR_PLAYBACK_MS);
    session.answer({ midi: 57, velocity: 90 });
    expect(lastPhase(notify)).toBe("answer");
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ misses: 0, phase: "answer" })
    );
    session.answer({ midi: 60, velocity: 90 });
    expect(lastPhase(notify)).toBe("correct");
  });

  it("records per-pitch right/wrong counts for the adaptive chooser and clears them on stop", async () => {
    const { session } = setup();
    await session.start(settings);
    vi.advanceTimersByTime(EAR_PLAYBACK_MS);
    session.answer({ midi: 72, velocity: 90 });
    session.answer({ midi: 60, velocity: 90 });
    const memory = session as unknown as {
      correctByPitch: Map<number, number>;
      wrongByPitch: Map<number, number>;
      targetHistory: number[];
    };
    expect(memory.wrongByPitch.get(60)).toBe(1);
    expect(memory.wrongByPitch.get(72)).toBeUndefined();
    expect(memory.correctByPitch.get(60)).toBe(1);
    expect(memory.targetHistory).toEqual([60]);

    session.stop();
    expect(memory.wrongByPitch.size).toBe(0);
    expect(memory.correctByPitch.size).toBe(0);
    expect(memory.targetHistory).toEqual([]);
  });

  it("replays when the reference key is pressed twice quickly, from screen or MIDI input", async () => {
    const { session, audio, notify } = setup();
    await session.start(settings);
    vi.advanceTimersByTime(EAR_PLAYBACK_MS);
    expect(lastPhase(notify)).toBe("answer");
    const before = audio.play.mock.calls.length;
    session.answer({ midi: 57, velocity: 90 });
    vi.advanceTimersByTime(120);
    session.answer({ midi: 57, velocity: 90 });
    expect(lastPhase(notify)).toBe("listening");
    expect(audio.play.mock.calls.length).toBe(before + 2);
  });

  it("can replay a wrong answer manually", async () => {
    const { session, audio, notify } = setup();
    await session.start(settings);
    vi.advanceTimersByTime(EAR_PLAYBACK_MS);
    session.answer({ midi: 72, velocity: 90 });
    session.replay();
    expect(audio.play.mock.calls.slice(-2)).toEqual([
      [57, EAR_REFERENCE_MS, 0],
      [60, EAR_TARGET_MS, EAR_TARGET_AT_MS],
    ]);
    expect(lastPhase(notify)).toBe("listening");
  });

  it("ignores answers while the pair is playing and lets the user replay manually", async () => {
    const { session, audio, notify } = setup();
    await session.start(settings);
    session.answer({ midi: 61, velocity: 90 });
    expect(lastPhase(notify)).toBe("listening");
    expect(notify.mock.calls.at(-1)?.[0]).toMatchObject({ solved: 0, misses: 0 });
    session.replay();
    expect(lastPhase(notify)).toBe("listening");
    expect(audio.play).toHaveBeenCalledTimes(4);
  });

  it("cancels delayed playback and ignores late initialization after stop", async () => {
    let resolvePrepare: ((value: boolean) => void) | undefined;
    const prepare = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolvePrepare = resolve;
        })
    );
    const { session, audio } = setup(prepare);
    const pending = session.start(settings);
    session.stop();
    resolvePrepare?.(true);
    await pending;
    expect(audio.play).not.toHaveBeenCalled();

    const second = setup();
    await second.session.start(settings);
    vi.advanceTimersByTime(EAR_PLAYBACK_MS);
    second.session.answer({ midi: 60, velocity: 90 });
    second.session.stop();
    vi.runAllTimers();
    expect(second.audio.play).toHaveBeenCalledTimes(2);
  });
});

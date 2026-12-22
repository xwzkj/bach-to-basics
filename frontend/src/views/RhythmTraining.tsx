import { useCallback, useEffect, useRef, useState } from "react";
import { SightKeyboard } from "../components/SightReading/SightKeyboard";
import { RhythmStaff } from "../components/SightReading/RhythmStaff";
import bus from "../engine/EventBus";
import { PreviewAudio } from "../engine/PreviewAudio";
import { syncEngine } from "../engine/SyncEngine";
import { RhythmClock } from "../sightreading/RhythmClock";
import {
  drawIdleLane,
  drawRhythmLane,
  type LaneEffect,
  type LaneTone,
} from "../sightreading/rhythmRender";
import {
  makeRound,
  press,
  release,
  resolve,
  sectionAt,
  staffAt,
  stats,
  type RhythmOptions,
  type Round,
  type RoundStats,
} from "../sightreading/round";
import type { Level, Meter, RhythmEvent } from "../sightreading/rhythm";
import "./drills.css";

type Phase = "ready" | "loading" | "running" | "complete";

const NO_EVENTS: RhythmEvent[] = [];

const METERS: Meter[] = ["2/4", "3/4", "4/4", "6/8"];
const LEVELS: { value: Level; label: string }[] = [
  { value: "easy", label: "入门" },
  { value: "normal", label: "标准" },
  { value: "hard", label: "进阶" },
];
const BPMS = [40, 50, 60, 70, 80, 90, 100, 110, 120, 140];
const BARS = [1, 4, 8, 16];
const GAPS: { value: RhythmOptions["gap"]; label: string }[] = [
  { value: "none", label: "连续" },
  { value: "rest", label: "空小节" },
  { value: "demo", label: "空小节 + 示范" },
];
const DEFAULT_OPTIONS: RhythmOptions = {
  meter: "4/4",
  level: "normal",
  bpm: 80,
  bars: 4,
  gap: "demo",
  melody: false,
  click: true,
};
const OPTIONS_KEY = "b2b-rhythm-options-v2";

function loadOptions(): RhythmOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "null") as Partial<RhythmOptions>;
    if (
      saved &&
      METERS.includes(saved.meter as Meter) &&
      LEVELS.some(({ value }) => value === saved.level) &&
      BPMS.includes(saved.bpm as number) &&
      BARS.includes(saved.bars as number) &&
      GAPS.some(({ value }) => value === saved.gap) &&
      typeof saved.melody === "boolean" &&
      typeof saved.click === "boolean"
    ) {
      return { ...DEFAULT_OPTIONS, ...saved } as RhythmOptions;
    }
  } catch {
    /* localStorage 不可用时使用默认设置。 */
  }
  return DEFAULT_OPTIONS;
}

function levelLabel(level: Level) {
  return LEVELS.find((item) => item.value === level)?.label ?? level;
}

interface Hud {
  stats: RoundStats;
  sectionKind: "countin" | "gap" | "attempt";
  label: string;
  bar: number;
  beat: number;
  staff: { bar: number; index: number };
}

interface Judgement {
  id: number;
  tone: LaneTone;
  label: string;
  detail?: string;
}

interface LiveRound {
  round: Round;
  clock: RhythmClock;
  audio: PreviewAudio;
  effects: LaneEffect[];
  demoStarted: Set<number>;
  missSeen: number;
  hudKey: string;
  frame: number;
  cancelled: boolean;
}

function readHud(round: Round, time: number, current = stats(round)): Hud {
  const section = sectionAt(round, time);
  const beatsPerBar = Math.round(round.length / round.pulse);
  const beat =
    time < section.start
      ? 1
      : Math.min(beatsPerBar, Math.max(1, Math.floor((time - section.start) / round.pulse) + 1));
  const label =
    section.kind === "countin"
      ? "预备拍"
      : section.kind === "gap"
        ? section.demo
          ? "示范"
          : "空小节"
        : "演奏";
  return {
    stats: current,
    sectionKind: section.kind,
    label,
    bar: section.bar,
    beat,
    staff: staffAt(round, time),
  };
}

function hudKey(hud: Hud) {
  return [
    hud.sectionKind,
    hud.label,
    hud.bar,
    hud.beat,
    hud.staff.bar,
    hud.staff.index,
    hud.stats.perfect,
    hud.stats.good,
    hud.stats.miss,
    hud.stats.combo,
    hud.stats.maxCombo,
    hud.stats.accuracy,
    hud.stats.judged,
    hud.stats.total,
  ].join("|");
}

export function RhythmTraining() {
  const [options, setOptions] = useState(loadOptions);
  const [phase, setPhase] = useState<Phase>("ready");
  const [hud, setHud] = useState<Hud | null>(null);
  const [judgement, setJudgement] = useState<Judgement | null>(null);
  const [results, setResults] = useState<RoundStats | null>(null);
  const [error, setError] = useState("");
  const [activeRound, setActiveRound] = useState<Round | null>(null);
  const [audio] = useState(() => new PreviewAudio());

  const liveRef = useRef<LiveRound | null>(null);
  const pendingContextRef = useRef<AudioContext | null>(null);
  const startTokenRef = useRef(0);
  const heldKeysRef = useRef(new Set<number>());
  const laneCanvasRef = useRef<HTMLCanvasElement>(null);
  const judgementSeqRef = useRef(0);

  const releaseHeld = useCallback(() => {
    for (const midi of heldKeysRef.current) syncEngine.onMidiInputOff(midi);
    heldKeysRef.current.clear();
  }, []);

  const resetRuntime = useCallback(() => {
    startTokenRef.current++;
    if (pendingContextRef.current) {
      const pending = pendingContextRef.current;
      pendingContextRef.current = null;
      void pending.close().catch(() => {});
    }
    const live = liveRef.current;
    if (live) {
      live.cancelled = true;
      if (live.frame) cancelAnimationFrame(live.frame);
      live.audio.cancelAll();
      live.clock.stop();
      liveRef.current = null;
    }
    releaseHeld();
    return startTokenRef.current;
  }, [releaseHeld]);

  const stopSession = useCallback(() => {
    resetRuntime();
    setPhase("ready");
    setResults(null);
    setHud(null);
    setActiveRound(null);
    setJudgement(null);
    setError("");
  }, [resetRuntime]);

  useEffect(() => {
    return () => {
      resetRuntime();
    };
  }, [resetRuntime]);

  const publishLive = useCallback((live: LiveRound, time: number, current?: RoundStats) => {
    const next = readHud(live.round, time, current);
    const key = hudKey(next);
    if (key !== live.hudKey) {
      live.hudKey = key;
      setHud(next);
    }
  }, []);

  const announce = useCallback((tone: LaneTone, label: string, detail?: string) => {
    setJudgement({ id: ++judgementSeqRef.current, tone, label, detail });
  }, []);

  const handleDown = useCallback(
    (channel: string, midi: number | null) => {
      const live = liveRef.current;
      if (!live || live.cancelled) return;
      const time = live.clock.now;
      if (time < 0) return;
      const round = live.round;
      const result = press(round, time, channel, midi, round.options.melody);
      const current = stats(round);
      publishLive(live, time, current);
      if (current.miss > live.missSeen) live.missSeen = current.miss;

      if (result.kind === "hit") {
        live.effects.push({ time, tone: result.grade });
        if (channel.startsWith("lane:")) {
          const sustainMs = Math.max(320, (result.hold.end - result.hold.start) * 920);
          live.audio.play(round.options.melody ? result.hold.midi : 60, sustainMs, 0, 78);
        }
        announce(
          result.grade,
          result.grade === "perfect" ? "完美" : "良好",
          result.grade === "good" ? (result.offsetMs < 0 ? "偏早" : "偏晚") : undefined
        );
      } else if (result.kind === "wrongPitch") {
        announce("warn", "音高不对", "按对琴键");
      } else if (result.kind === "empty") {
        announce("empty", "空拍");
      }
    },
    [announce, publishLive]
  );

  const handleUp = useCallback(
    (channel: string) => {
      const live = liveRef.current;
      if (!live || live.cancelled) return;
      const time = live.clock.now;
      const result = release(live.round, time, channel);
      if (result.kind === "ignored") return;
      const current = stats(live.round);
      publishLive(live, time, current);
      if (current.miss > live.missSeen) live.missSeen = current.miss;
      if (result.kind === "early") {
        live.effects.push({ time, tone: "miss" });
        announce("miss", "失误", "松手过早");
      }
    },
    [announce, publishLive]
  );

  // 硬件 MIDI、屏幕琴键和键盘空格统一走同一套通道输入。
  useEffect(() => {
    const onNote = (note: { midi: number; velocity: number }) => {
      if (note.velocity > 0) handleDown(`key:${note.midi}`, note.midi);
      else handleUp(`key:${note.midi}`);
    };
    const onOff = ({ midi }: { midi: number }) => handleUp(`key:${midi}`);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat || !liveRef.current) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea, button, a, [contenteditable='true']")) return;
      event.preventDefault();
      handleDown("lane:space", null);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      handleUp("lane:space");
    };
    const onVisibility = () => {
      if (document.hidden && liveRef.current) stopSession();
    };
    bus.on("input:note:on", onNote);
    bus.on("input:note:off", onOff);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      bus.off("input:note:on", onNote);
      bus.off("input:note:off", onOff);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [handleDown, handleUp, stopSession]);

  // 空闲时也画一条轨道，避免页面看起来空着。
  useEffect(() => {
    const draw = () => {
      if (liveRef.current) return;
      const canvas = laneCanvasRef.current;
      if (canvas) drawIdleLane(canvas);
    };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [phase]);

  async function start() {
    const token = resetRuntime();
    setPhase("loading");
    setResults(null);
    setHud(null);
    setActiveRound(null);
    setJudgement(null);
    setError("");
    let context: AudioContext;
    try {
      context = new AudioContext({ latencyHint: "interactive" });
      pendingContextRef.current = context;
      void context.resume();
    } catch {
      setError("无法启动音频时钟，请检查浏览器的声音权限后重试。");
      setPhase("ready");
      return;
    }
    try {
      await audio.prepare();
    } catch {
      if (token === startTokenRef.current) {
        setError("钢琴音色加载失败，请检查网络或音量设置后重试。");
        setPhase("ready");
      }
      if (pendingContextRef.current === context) pendingContextRef.current = null;
      void context.close().catch(() => {});
      return;
    }
    if (token !== startTokenRef.current) {
      if (pendingContextRef.current === context) pendingContextRef.current = null;
      void context.close().catch(() => {});
      return;
    }

    const round = makeRound(options);
    const clock = new RhythmClock(round, options, context);
    pendingContextRef.current = null;
    const live: LiveRound = {
      round,
      clock,
      audio,
      effects: [],
      demoStarted: new Set<number>(),
      missSeen: 0,
      hudKey: "",
      frame: 0,
      cancelled: false,
    };
    liveRef.current = live;
    setActiveRound(round);
    setPhase("running");
    const initial = readHud(round, clock.now);
    live.hudKey = hudKey(initial);
    setHud(initial);

    const finish = () => {
      if (live.cancelled || liveRef.current !== live) return;
      live.cancelled = true;
      if (live.frame) cancelAnimationFrame(live.frame);
      live.audio.cancelAll();
      live.clock.stop();
      liveRef.current = null;
      const finalStats = stats(round);
      setActiveRound(null);
      setResults(finalStats);
      setPhase("complete");
      setJudgement(null);
    };

    const loop = () => {
      if (live.cancelled) return;
      const now = clock.now;
      resolve(round, now);

      for (const section of round.sections) {
        if (section.kind !== "gap" || !section.demo) continue;
        if (live.demoStarted.has(section.bar)) continue;
        if (now < section.start - 0.02) continue;
        live.demoStarted.add(section.bar);
        if (now > section.end + 0.25) continue;
        for (const event of round.bars[section.bar]) {
          if (event.midi === null) continue;
          const delay = (section.start + event.start * round.quarter - now) * 1000;
          if (delay < -100) continue;
          live.audio.play(
            round.options.melody ? event.midi : 60,
            event.duration * round.quarter * 920,
            Math.max(0, delay),
            72
          );
        }
      }

      const current = stats(round);
      publishLive(live, now, current);
      if (current.miss > live.missSeen) {
        live.missSeen = current.miss;
        live.effects.push({ time: now, tone: "miss" });
        announce("miss", "失误");
      }
      live.effects = live.effects.filter((effect) => now - effect.time < 0.45);

      const canvas = laneCanvasRef.current;
      if (canvas) drawRhythmLane(canvas, round, now, round.options.melody, live.effects);

      if (now >= round.end + 0.12 && round.holds.every((hold) => hold.grade !== undefined)) {
        finish();
        return;
      }
      live.frame = requestAnimationFrame(loop);
    };
    live.frame = requestAnimationFrame(loop);

    (document.activeElement as HTMLElement | null)?.blur();
  }

  function updateOption<K extends keyof RhythmOptions>(key: K, value: RhythmOptions[K]) {
    if (phase === "running" || phase === "loading") return;
    const next: RhythmOptions = { ...options, [key]: value };
    setOptions(next);
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
    } catch {
      /* 存储不可用时只保留当前设置。 */
    }
    setResults(null);
    setHud(null);
    setError("");
    setPhase("ready");
  }

  const running = phase === "running";
  const accuracySource = results?.accuracy ?? hud?.stats.accuracy ?? null;
  const accuracy = accuracySource === null ? "—" : `${accuracySource.toFixed(2)}%`;

  const playKeySound = (midi: number) => {
    const engine = syncEngine.audio;
    if (engine.loaded) engine.previewNote(midi, 0.65, 82);
    else
      void engine
        .load()
        .then(() => engine.previewNote(midi, 0.65, 82))
        .catch(() => {});
  };

  const pressKey = (midi: number) => {
    if (heldKeysRef.current.has(midi)) return;
    heldKeysRef.current.add(midi);
    syncEngine.onMidiInput(midi, 82);
    playKeySound(midi);
  };

  const releaseKey = (midi: number) => {
    if (!heldKeysRef.current.delete(midi)) return;
    syncEngine.onMidiInputOff(midi);
  };

  const laneDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!liveRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    handleDown(`lane:${event.pointerId}`, null);
  };
  const laneUp = (event: React.PointerEvent<HTMLDivElement>) => {
    handleUp(`lane:${event.pointerId}`);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const boardEvents = activeRound && hud ? activeRound.bars[hud.staff.bar] : NO_EVENTS;
  const boardMeter = activeRound?.options.meter ?? options.meter;
  const boardPitched = activeRound?.options.melody ?? options.melody;
  const phaseText = !hud
    ? ""
    : hud.sectionKind === "countin"
      ? `预备拍 · 第 ${hud.beat} 拍`
      : hud.sectionKind === "gap"
        ? `${hud.label} · 第 ${hud.bar + 1} 小节`
        : `第 ${hud.bar + 1} / ${options.bars} 小节 · ${hud.label}`;

  return (
    <div className={`sight-root rhythm-root${running ? " is-running" : ""}`}>
      <div className="sight-scroll">
        <div className="sight-inner rhythm-inner">
          {!running && (
            <div className="sight-title-row">
              <div className="sight-heading">
                <h2 className="sight-title">节奏练习</h2>
              </div>
              <button
                className="sight-new-btn rhythm-primary-btn"
                onClick={() => {
                  if (phase === "loading") stopSession();
                  else void start();
                }}
              >
                {phase === "loading" ? "取消加载" : phase === "complete" ? "再来一轮" : "开始练习"}
              </button>
            </div>
          )}

          {(phase === "ready" || phase === "complete") && (
            <fieldset className="sight-toolbar rhythm-settings">
              <label className="sight-field">
                <span>拍号</span>
                <select
                  className="sight-select"
                  value={options.meter}
                  onChange={(e) => updateOption("meter", e.target.value as Meter)}
                >
                  {METERS.map((meter) => (
                    <option key={meter} value={meter}>
                      {meter}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sight-field">
                <span>♩ 速度</span>
                <select
                  className="sight-select"
                  value={options.bpm}
                  onChange={(e) => updateOption("bpm", Number(e.target.value))}
                >
                  {BPMS.map((bpm) => (
                    <option key={bpm} value={bpm}>
                      {bpm}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sight-field">
                <span>难度</span>
                <select
                  className="sight-select"
                  value={options.level}
                  onChange={(e) => updateOption("level", e.target.value as Level)}
                >
                  {LEVELS.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sight-field">
                <span>小节数</span>
                <select
                  className="sight-select"
                  value={options.bars}
                  onChange={(e) => updateOption("bars", Number(e.target.value))}
                >
                  {BARS.map((bars) => (
                    <option key={bars} value={bars}>
                      {bars}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sight-field">
                <span>小节之间</span>
                <select
                  className="sight-select"
                  value={options.gap}
                  onChange={(e) => updateOption("gap", e.target.value as RhythmOptions["gap"])}
                >
                  {GAPS.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sight-field">
                <span>音高</span>
                <select
                  className="sight-select"
                  value={options.melody ? "melody" : "rhythm"}
                  onChange={(e) => updateOption("melody", e.target.value === "melody")}
                >
                  <option value="rhythm">不区分音高（单线节奏谱）</option>
                  <option value="melody">带旋律（五线谱）</option>
                </select>
              </label>
              <label className="rhythm-check">
                <input
                  type="checkbox"
                  checked={options.click}
                  onChange={(e) => updateOption("click", e.target.checked)}
                />
                节拍器
              </label>
            </fieldset>
          )}

          {error && (
            <div className="rhythm-error" role="alert">
              {error}
            </div>
          )}

          <div className="rhythm-stage">
            {running && (
              <div className="rhythm-hud">
                <div className="rhythm-hud-main">
                  <span className="rhythm-hud-phase">{phaseText}</span>
                  <span className="rhythm-hud-param">
                    {options.meter} · ♩ = {options.bpm} · {levelLabel(options.level)}
                  </span>
                </div>
                <div className="rhythm-hud-stats">
                  <span className="rhythm-hud-stat">
                    连击 <b>{hud?.stats.combo ?? 0}</b>
                  </span>
                  <span className="rhythm-hud-stat">
                    准确率 <b>{accuracy}</b>
                  </span>
                </div>
                <button type="button" className="rhythm-btn rhythm-hud-stop" onClick={stopSession}>
                  停止
                </button>
              </div>
            )}

            <div className="rhythm-board">
              <div className="rhythm-staff-card">
                <RhythmStaff meter={boardMeter} events={boardEvents} pitched={boardPitched} />
              </div>

              <div className="rhythm-board-lane">
                <div
                  className={`rhythm-lane ${running ? "is-running" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-label="节奏轨道：点按或按住击拍，也可用空格键"
                  onPointerDown={laneDown}
                  onPointerUp={laneUp}
                  onPointerCancel={laneUp}
                  onLostPointerCapture={(event) => handleUp(`lane:${event.pointerId}`)}
                  onContextMenu={(event) => event.preventDefault()}
                >
                  <canvas ref={laneCanvasRef} className="rhythm-lane-canvas" />
                  {phase === "loading" && <div className="rhythm-lane-status">加载中…</div>}
                  {judgement && (
                    <div
                      key={judgement.id}
                      className={`rhythm-judgement is-${judgement.tone}`}
                      aria-live="polite"
                    >
                      <strong>{judgement.label}</strong>
                      {judgement.detail && <span>{judgement.detail}</span>}
                    </div>
                  )}
                  {phase === "complete" && results && (
                    <div
                      className="rhythm-result"
                      onPointerDown={(event) => event.stopPropagation()}
                    >
                      <div className="rhythm-result-kicker">练习完成</div>
                      <div className="rhythm-result-acc">
                        <strong>{accuracy}</strong>
                        <span>准确率</span>
                      </div>
                      <div className="rhythm-result-counts">
                        <span className="is-perfect">
                          完美<b>{results.perfect}</b>
                        </span>
                        <span className="is-good">
                          良好<b>{results.good}</b>
                        </span>
                        <span className="is-miss">
                          失误<b>{results.miss}</b>
                        </span>
                      </div>
                      <span className="rhythm-result-combo">
                        最大连击 <b>{results.maxCombo}</b>
                      </span>
                      <div className="rhythm-result-actions">
                        <button
                          type="button"
                          className="rhythm-btn is-primary"
                          onClick={(event) => {
                            event.stopPropagation();
                            void start();
                          }}
                        >
                          再来一轮
                        </button>
                        <button
                          type="button"
                          className="rhythm-btn"
                          onClick={(event) => {
                            event.stopPropagation();
                            stopSession();
                          }}
                        >
                          调整设置
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div
                className="sight-keyboard-card rhythm-board-keys"
                onContextMenu={(event) => event.preventDefault()}
              >
                <SightKeyboard
                  low={60}
                  high={72}
                  flash={null}
                  onPress={pressKey}
                  onRelease={releaseKey}
                  maxWhiteWidth={58}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

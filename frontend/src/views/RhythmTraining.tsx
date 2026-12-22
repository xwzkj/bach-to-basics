import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SightKeyboard } from "../components/SightReading/SightKeyboard";
import { RhythmStaff } from "../components/SightReading/RhythmStaff";
import bus from "../engine/EventBus";
import { PreviewAudio } from "../engine/PreviewAudio";
import { syncEngine } from "../engine/SyncEngine";
import { RhythmClock } from "../sightreading/RhythmClock";
import { RhythmHitSound } from "../sightreading/RhythmHitSound";
import {
  HIT_FX_DURATION,
  drawIdleLane,
  drawRhythmLane,
  type LaneEffect,
} from "../sightreading/rhythmRender";
import {
  HOLD_FX_INTERVAL,
  makeRound,
  press,
  release,
  resolve,
  sectionAt,
  staffAt,
  stats,
  takeHoldEffectGrades,
  type RhythmOptions,
  type Round,
  type RoundStats,
} from "../sightreading/round";
import { eventStrength, type BeatStrength, type Level, type Meter } from "../sightreading/rhythm";
import { preventMouseContextMenu } from "../utils/contextMenu";
import { suppressNativeLongPress } from "../utils/touch";
import "./drills.css";

type Phase = "ready" | "loading" | "running" | "complete";

const METERS: Meter[] = ["2/4", "3/4", "4/4", "6/8"];
const LEVELS: { value: Level; label: string }[] = [
  { value: "easy", label: "入门" },
  { value: "normal", label: "标准" },
  { value: "hard", label: "进阶" },
];
const BPMS = [40, 50, 60, 70, 80, 90, 100, 110, 120, 140];
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const BARS = [1, 4, 8, 16, 32, 64];
const GAPS: { value: RhythmOptions["gap"]; label: string }[] = [
  { value: "none", label: "连续" },
  { value: "rest", label: "空小节" },
  { value: "demo", label: "示范" },
];
const DEFAULT_OPTIONS: RhythmOptions = {
  meter: "4/4",
  level: "normal",
  bpm: 80,
  speed: 1,
  bars: 4,
  gap: "demo",
  melody: false,
  click: true,
  dynamics: true,
};
const OPTIONS_KEY = "b2b-rhythm-options-v3";
/** 自动钢琴提前多少秒排程，避免主循环偶尔晚一帧导致整小节伴奏滞后。 */
const AUTO_AUDIO_LEAD = 0.25;
/** v2 的流速以旧版 1.5× 为默认；改用新参考值后按 /1.5 折算，默认正好回到 1×。 */
const LEGACY_OPTIONS_KEY = "b2b-rhythm-options-v2";
const SPEED_REBASE = 1.5;

function nearestSpeed(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_OPTIONS.speed;
  return SPEEDS.reduce(
    (best, speed) => (Math.abs(speed - value) < Math.abs(best - value) ? speed : best),
    SPEEDS[0]
  );
}

function loadOptions(): RhythmOptions {
  try {
    const current = localStorage.getItem(OPTIONS_KEY);
    const legacy = current === null ? localStorage.getItem(LEGACY_OPTIONS_KEY) : null;
    const saved = JSON.parse(current ?? legacy ?? "null") as Partial<RhythmOptions>;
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
      const savedSpeed =
        typeof saved.speed === "number"
          ? legacy !== null
            ? saved.speed / SPEED_REBASE
            : saved.speed
          : DEFAULT_OPTIONS.speed;
      return {
        ...DEFAULT_OPTIONS,
        ...saved,
        speed: nearestSpeed(savedSpeed),
        dynamics: typeof saved.dynamics === "boolean" ? saved.dynamics : DEFAULT_OPTIONS.dynamics,
      } as RhythmOptions;
    }
  } catch {
    /* localStorage 不可用时使用默认设置。 */
  }
  return DEFAULT_OPTIONS;
}

function levelLabel(level: Level) {
  return LEVELS.find((item) => item.value === level)?.label ?? level;
}

function saveOptions(options: RhythmOptions) {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
  } catch {
    /* 存储不可用时只保留当前设置。 */
  }
}

interface Hud {
  stats: RoundStats;
  sectionKind: "gap" | "attempt";
  label: string;
  bar: number;
  beat: number;
  staff: { bar: number; index: number };
}

interface LiveRound {
  round: Round;
  clock: RhythmClock;
  audio: PreviewAudio;
  hitSound: RhythmHitSound;
  effects: LaneEffect[];
  /** 已经排入自动钢琴的段落下标，避免重复播放。 */
  audioStarted: Set<number>;
  /** hold id -> 下一次持续打击特效的发射时间（Phira 每 0.15s 发射一次）。 */
  holdFx: Map<number, number>;
  /** HUD/谱面标记的下一次刷新时间；不需要每帧都分配对象和走 React。 */
  hudAt: number;
  hudKey: string;
  frame: number;
  cancelled: boolean;
}

function velocityFor(strength: BeatStrength, dynamics: boolean): number {
  if (!dynamics) return 80;
  return strength === "strong" ? 100 : strength === "medium" ? 86 : 70;
}

function readHud(round: Round, time: number, current = stats(round)): Hud {
  const section = sectionAt(round, time);
  const beatsPerBar = Math.round(round.length / round.pulse);
  const beat =
    time < section.start
      ? 1
      : Math.min(beatsPerBar, Math.max(1, Math.floor((time - section.start) / round.pulse) + 1));
  const label = section.kind === "gap" ? (section.demo ? "示范" : "空小节") : "演奏";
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
  const [results, setResults] = useState<RoundStats | null>(null);
  const [error, setError] = useState("");
  const [activeRound, setActiveRound] = useState<Round | null>(null);
  const [audio] = useState(() => new PreviewAudio());

  const liveRef = useRef<LiveRound | null>(null);
  const pendingContextRef = useRef<AudioContext | null>(null);
  const startTokenRef = useRef(0);
  const heldKeysRef = useRef(new Set<number>());
  const laneCanvasRef = useRef<HTMLCanvasElement>(null);
  const laneRef = useRef<HTMLDivElement>(null);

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
      live.hitSound.cancelAll();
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

      if (result.kind === "hit") {
        live.effects.push({ time, tone: result.grade });
        // 钢琴由自动伴奏播放；用户命中时只放资源包的打击音效（tap / hold 相同）。
        live.hitSound.play();
        if (result.hold.kind === "hold") {
          // hold：按下时先放一次，之后在训练循环里每 0.15s 继续放，直到尾端。
          live.holdFx.set(result.hold.id, time + HOLD_FX_INTERVAL);
        }
      }
    },
    [publishLive]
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
      // 松手进入宽限/尾段保护时先不改判定；真正的 miss 由下一帧 resolve 统一结算。
    },
    [publishLive]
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

  // 演奏期间阻止浏览器把长按识别成原生长按菜单/触觉反馈（保持手指按住音符）。
  useEffect(() => {
    if (phase !== "running") return;
    return suppressNativeLongPress(laneRef.current);
  }, [phase]);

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
    const hitSound = new RhythmHitSound();
    try {
      await audio.prepare();
      await hitSound.prepare(context);
    } catch {
      if (token === startTokenRef.current) {
        setError("音频资源加载失败，请检查网络或音量设置后重试。");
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
      hitSound,
      effects: [],
      audioStarted: new Set<number>(),
      holdFx: new Map<number, number>(),
      hudAt: 0,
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
      live.hitSound.cancelAll();
      live.clock.stop();
      liveRef.current = null;
      const finalStats = stats(round);
      setActiveRound(null);
      setResults(finalStats);
      setPhase("complete");
    };

    const loop = () => {
      if (live.cancelled) return;
      const now = clock.now;
      const resolved = resolve(round, now);

      // Phira 的 Hold 判定状态会持续发射打击特效（每 0.15s 一次，直到尾端/miss）。
      for (const tone of takeHoldEffectGrades(round, now, live.holdFx)) {
        live.effects.push({ time: now, tone });
      }

      // 钢琴改成自动伴奏：示范小节和演奏小节都自动播放，空小节保持安静。
      for (const [index, section] of round.sections.entries()) {
        if (section.kind === "gap" && !section.demo) continue;
        if (live.audioStarted.has(index)) continue;
        if (now < section.start - AUTO_AUDIO_LEAD) continue;
        live.audioStarted.add(index);
        if (now > section.end + AUTO_AUDIO_LEAD) continue;
        for (const event of round.bars[section.bar]) {
          if (event.midi === null) continue;
          const at = section.start + event.start * round.quarter;
          const delay = (at - now) * 1000;
          if (delay < -100) continue;
          const strength = round.options.dynamics
            ? eventStrength(round.options.meter, event.start)
            : "weak";
          live.audio.play(
            round.options.melody ? event.midi : 60,
            event.duration * round.quarter * 920,
            Math.max(0, delay),
            velocityFor(strength, round.options.dynamics)
          );
        }
      }

      // 状态真的变化时立即刷新；否则最多 20Hz 刷新 HUD / 当前音符标记，省掉逐帧分配。
      if (resolved || now >= live.hudAt) {
        live.hudAt = now + 0.05;
        publishLive(live, now, stats(round));
      }
      live.effects = live.effects.filter((effect) => now - effect.time < HIT_FX_DURATION);

      const canvas = laneCanvasRef.current;
      if (canvas) drawRhythmLane(canvas, round, now, round.options.melody, live.effects);

      if (now >= round.end + 0.12 && round.holds.every((hold) => hold.state === "done")) {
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
    saveOptions(next);
    setResults(null);
    setHud(null);
    setError("");
    setPhase("ready");
  }

  /** 流速只影响轨道视觉，可在训练中即时调整并持久化。 */
  function changeSpeed(value: number) {
    if (!SPEEDS.includes(value) || options.speed === value) return;
    const next: RhythmOptions = { ...options, speed: value };
    setOptions(next);
    saveOptions(next);
    const live = liveRef.current;
    if (live && !live.cancelled) live.round.options.speed = value;
  }

  const running = phase === "running";
  const accuracySource = results?.accuracy ?? hud?.stats.accuracy ?? null;
  const accuracy = accuracySource === null ? "—" : `${accuracySource.toFixed(2)}%`;

  const pressKey = useCallback((midi: number) => {
    if (heldKeysRef.current.has(midi)) return;
    heldKeysRef.current.add(midi);
    syncEngine.onMidiInput(midi, 82);
    // 训练中钢琴由自动伴奏播放，屏幕琴键只负责命中与打击音效；
    // 未开始时仍保留试听音，方便选调或确认音高。
    if (liveRef.current) return;
    const engine = syncEngine.audio;
    if (engine.loaded) engine.previewNote(midi, 0.65, 82);
    else
      void engine
        .load()
        .then(() => engine.previewNote(midi, 0.65, 82))
        .catch(() => {});
  }, []);

  const releaseKey = useCallback((midi: number) => {
    if (!heldKeysRef.current.delete(midi)) return;
    syncEngine.onMidiInputOff(midi);
  }, []);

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

  const boardBars = activeRound?.bars ?? null;
  const boardCurrentBar = hud?.staff.bar;
  const boardCurrentIndex = hud?.staff.index;
  const boardCurrent = useMemo(
    () =>
      activeRound && boardCurrentBar !== undefined && boardCurrentIndex !== undefined
        ? { bar: boardCurrentBar, index: boardCurrentIndex }
        : null,
    [activeRound, boardCurrentBar, boardCurrentIndex]
  );
  const boardMeter = activeRound?.options.meter ?? options.meter;
  const boardPitched = activeRound?.options.melody ?? options.melody;
  const boardDynamics = activeRound?.options.dynamics ?? options.dynamics;
  const phaseText = !hud
    ? ""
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
                <span>流速</span>
                <select
                  className="sight-select"
                  value={options.speed}
                  onChange={(e) => updateOption("speed", Number(e.target.value))}
                >
                  {SPEEDS.map((speed) => (
                    <option key={speed} value={speed}>
                      {speed}×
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
                  checked={options.dynamics}
                  onChange={(e) => updateOption("dynamics", e.target.checked)}
                />
                强弱变化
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
                  <label className="rhythm-speed-control">
                    流速
                    <select
                      className="rhythm-speed-select"
                      value={options.speed}
                      aria-label="流速"
                      onChange={(event) => changeSpeed(Number(event.target.value))}
                    >
                      {SPEEDS.map((speed) => (
                        <option key={speed} value={speed}>
                          {speed}×
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="rhythm-hud-stats">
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
                <RhythmStaff
                  meter={boardMeter}
                  bars={boardBars}
                  current={boardCurrent}
                  pitched={boardPitched}
                  dynamics={boardDynamics}
                />
              </div>

              <div className="rhythm-board-lane">
                <div
                  ref={laneRef}
                  className={`rhythm-lane ${running ? "is-running" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-label="节奏轨道：点按或按住击拍，也可用空格键"
                  onPointerDown={laneDown}
                  onPointerUp={laneUp}
                  onPointerCancel={laneUp}
                  onLostPointerCapture={(event) => handleUp(`lane:${event.pointerId}`)}
                  onContextMenu={preventMouseContextMenu}
                >
                  <canvas ref={laneCanvasRef} className="rhythm-lane-canvas" />
                  {running && (
                    <div className="rhythm-combo" aria-hidden="true">
                      <b>{hud?.stats.combo ?? 0}</b>
                      <span>COMBO</span>
                    </div>
                  )}
                  {phase === "loading" && <div className="rhythm-lane-status">加载中…</div>}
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
                onContextMenu={preventMouseContextMenu}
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

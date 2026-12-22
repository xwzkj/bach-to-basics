import { useCallback, useEffect, useRef, useState } from "react";
import { SightKeyboard } from "../components/SightReading/SightKeyboard";
import bus from "../engine/EventBus";
import { PreviewAudio } from "../engine/PreviewAudio";
import { syncEngine } from "../engine/SyncEngine";
import { midiToNoteName } from "../sightreading/exercise";
import { preventMouseContextMenu } from "../utils/contextMenu";
import "./earTraining.css";
import {
  EarSession,
  earRange,
  earRanges,
  initialEarState,
  loadEarSettings,
  references,
  saveEarSettings,
  type EarSettings,
} from "./earSession";

export function EarTraining() {
  const [settings, setSettings] = useState(loadEarSettings);
  const [state, setState] = useState(initialEarState);
  const [audio] = useState(() => new PreviewAudio());
  const [session] = useState(() => new EarSession(audio, setState));
  const held = useRef(new Set<number>());

  const releaseHeld = useCallback(() => {
    for (const midi of held.current) syncEngine.onMidiInputOff(midi);
    held.current.clear();
  }, []);

  useEffect(() => {
    const onNote = (note: { midi: number; velocity: number }) => session.answer(note);
    bus.on("input:note:on", onNote);
    return () => {
      bus.off("input:note:on", onNote);
      session.stop(false);
      audio.cancelAll();
      releaseHeld();
    };
  }, [audio, releaseHeld, session]);

  function stop() {
    session.stop(false);
    setState(initialEarState);
    releaseHeld();
  }

  function change(patch: Partial<EarSettings>) {
    stop();
    const next = { ...settings, ...patch };
    setSettings(next);
    saveEarSettings(next);
  }

  function playKeySound(midi: number) {
    const engine = syncEngine.audio;
    if (engine.loaded) engine.previewNote(midi, 0.65, 82);
    else
      void engine
        .load()
        .then(() => engine.previewNote(midi, 0.65, 82))
        .catch(() => {});
  }

  function press(midi: number) {
    if (held.current.has(midi)) return;
    held.current.add(midi);
    syncEngine.onMidiInput(midi, 82);
    playKeySound(midi);
  }

  function release(midi: number) {
    if (!held.current.delete(midi)) return;
    syncEngine.onMidiInputOff(midi);
  }

  const { phase, solved, misses, played } = state;
  const { low, high } = earRange(settings);
  const reference = midiToNoteName(settings.reference);
  const playedName = played === undefined ? "" : midiToNoteName(played);
  const canReplay = phase === "listening" || phase === "answer" || phase === "wrong";
  const feedback = (() => {
    switch (phase) {
      case "idle":
        return "";
      case "loading":
        return "加载音色…";
      case "listening":
        return "播放中";
      case "answer":
        return "请作答";
      case "wrong":
        return `✗ ${playedName}，再试一次`;
      case "correct":
        return `✓ ${playedName}`;
      case "error":
        return "音色加载失败，请重试。";
    }
  })();

  return (
    <div className="sight-root">
      <div className="sight-scroll">
        <div className="sight-inner ear-inner">
          <div className="sight-title-row">
            <div className="sight-heading">
              <h2 className="sight-title">听音练习</h2>
            </div>
          </div>

          <div className="sight-toolbar">
            <label className="sight-field">
              <span>基准音</span>
              <select
                className="sight-select"
                value={settings.reference}
                onChange={(event) => change({ reference: Number(event.target.value) })}
              >
                {references.map((midi) => (
                  <option key={midi} value={midi}>
                    {midiToNoteName(midi)}
                  </option>
                ))}
              </select>
            </label>
            <label className="sight-field">
              <span>目标音域</span>
              <select
                className="sight-select"
                value={settings.range}
                onChange={(event) => change({ range: event.target.value })}
              >
                {earRanges.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="sight-field">
              <span>目标琴键</span>
              <select
                className="sight-select"
                value={settings.blackKeys ? "all" : "white"}
                onChange={(event) => change({ blackKeys: event.target.value === "all" })}
              >
                <option value="white">仅白键</option>
                <option value="all">包含黑键</option>
              </select>
            </label>
            <label className="ear-check" title="答错的目标音更常出现，答对越多出现越少">
              <input
                type="checkbox"
                checked={settings.adaptive}
                onChange={(event) => change({ adaptive: event.target.checked })}
              />
              按对错调整出现概率
            </label>
          </div>

          <div className="ear-panel">
            <div className="ear-notes">
              <div className={`ear-note-card ${phase === "listening" ? "is-current" : ""}`}>
                <span>基准音</span>
                <strong>{reference}</strong>
              </div>
              <span className="ear-arrow" aria-hidden="true">
                →
              </span>
              <div
                className={`ear-note-card ${
                  phase === "answer" ? "is-current" : ""
                } ${phase === "correct" ? "is-ok" : ""} ${phase === "wrong" ? "is-bad" : ""}`}
              >
                <span>目标音</span>
                <strong>{phase === "correct" ? playedName : "?"}</strong>
              </div>
            </div>
            <div className={`ear-feedback ${phase}`} aria-live="polite">
              {feedback}
            </div>
            <div className="ear-actions">
              {phase === "idle" || phase === "error" ? (
                <button
                  className="sight-new-btn ear-start"
                  onClick={() => void session.start(settings)}
                >
                  {phase === "error" ? "重试" : "开始练习"}
                </button>
              ) : (
                <>
                  <button
                    className="sight-new-btn"
                    onClick={() => session.replay()}
                    disabled={!canReplay}
                  >
                    重听
                  </button>
                  <button className="sight-new-btn ear-start" onClick={stop}>
                    结束练习
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="sight-status">
            <div className="sight-stats">
              <span>
                答对 <b>{solved}</b>
              </span>
              <span>
                答错 <b>{misses}</b>
              </span>
              <span>
                正确率{" "}
                <b>
                  {solved + misses ? `${Math.round((100 * solved) / (solved + misses))}%` : "—"}
                </b>
              </span>
            </div>
          </div>

          <div className="sight-keyboard-card" onContextMenu={preventMouseContextMenu}>
            <div className="sight-keyboard-head">
              <span>屏幕琴键</span>
              {canReplay && (
                <small className="ear-replay-hint">双击基准音键重听（屏幕键 / MIDI）</small>
              )}
            </div>
            <SightKeyboard
              low={low}
              high={high}
              flash={
                played === undefined
                  ? null
                  : { midi: played, kind: phase === "wrong" ? "wrong" : "correct" }
              }
              onPress={press}
              onRelease={release}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

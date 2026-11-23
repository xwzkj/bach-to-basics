import { useCallback, useEffect, useRef, useState } from "react";
import bus from "../engine/EventBus";
import { syncEngine } from "../engine/SyncEngine";
import { useAppStore } from "../store/useAppStore";
import { SightReadingStaff } from "../components/SightReading/SightReadingStaff";
import { SightKeyboard, type KeyFlash } from "../components/SightReading/SightKeyboard";
import {
  ACCIDENTAL_MODES,
  CLEF_IDS,
  CLEFS,
  NOTE_COUNTS,
  RANGE_OPTIONS,
  formatElapsed,
  generateExercise,
  loadSettings,
  midiToNoteName,
  noteName,
  rangeLabel,
  saveSettings,
  type AccidentalMode,
  type ClefChoice,
  type Exercise,
  type RangeId,
  type SightReadingSettings,
} from "../sightreading/exercise";

const ACCIDENTAL_LABELS: Record<AccidentalMode, string> = {
  none: "None",
  sharps: "Sharps ♯",
  flats: "Flats ♭",
  mixed: "Mixed ♯♭",
};

const CLEF_CHOICES: { value: ClefChoice; label: string }[] = [
  ...CLEF_IDS.map((id) => ({
    value: id as ClefChoice,
    label: CLEFS[id].label.replace(" clef", ""),
  })),
  { value: "random", label: "Random" },
];

type Feedback =
  | { kind: "idle" }
  | { kind: "correct"; note: string }
  | { kind: "wrong"; played: string }
  | { kind: "done" };

/**
 * "Sight Reading" drill page.
 *
 * Shows a sequence of random notes on one staff system. Notes must be played
 * in order, either on a connected MIDI keyboard or by tapping the on-screen
 * keys. The clef may be fixed or random, and the range / accidentals are
 * configurable. Settings persist in localStorage.
 */
export function SightReadingView() {
  const [settings, setSettings] = useState<SightReadingSettings>(() => loadSettings());
  const [exercise, setExercise] = useState<Exercise>(() => generateExercise(settings));
  const [index, setIndex] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>({ kind: "idle" });
  const [finished, setFinished] = useState(false);
  const [errorFlash, setErrorFlash] = useState(false);
  const [keyFlash, setKeyFlash] = useState<KeyFlash | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const startedAtRef = useRef<number | null>(null);
  const lastInputRef = useRef<{ midi: number; at: number } | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const keyTimerRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const midiEnabled = useAppStore((state) => state.midiEnabled);

  const flashKey = useCallback((next: KeyFlash, ms: number) => {
    setKeyFlash(next);
    if (keyTimerRef.current !== null) window.clearTimeout(keyTimerRef.current);
    keyTimerRef.current = window.setTimeout(() => {
      keyTimerRef.current = null;
      setKeyFlash(null);
    }, ms);
  }, []);

  const flashError = useCallback(() => {
    setErrorFlash(true);
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => {
      errorTimerRef.current = null;
      setErrorFlash(false);
    }, 550);
  }, []);

  const clearFlashTimers = useCallback(() => {
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    if (keyTimerRef.current !== null) {
      window.clearTimeout(keyTimerRef.current);
      keyTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearFlashTimers, [clearFlashTimers]);

  const newExercise = useCallback(
    (next: SightReadingSettings) => {
      setExercise(generateExercise(next));
      setIndex(0);
      setWrongCount(0);
      setFeedback({ kind: "idle" });
      setErrorFlash(false);
      setKeyFlash(null);
      setFinished(false);
      setElapsedMs(0);
      setStartedAt(null);
      startedAtRef.current = null;
      lastInputRef.current = null;
      clearFlashTimers();
      scrollRef.current?.scrollTo({ top: 0 });
    },
    [clearFlashTimers]
  );

  function changeSetting<K extends keyof SightReadingSettings>(
    key: K,
    value: SightReadingSettings[K]
  ) {
    const next = { ...settings, [key]: value };
    setSettings(next);
    saveSettings(next);
    newExercise(next);
  }

  const handleAnswer = useCallback(
    (midi: number) => {
      if (finished) return;
      const target = exercise.notes[index];
      if (!target) return;

      const now = performance.now();
      const last = lastInputRef.current;
      if (last && last.midi === midi && now - last.at < 120) return;
      lastInputRef.current = { midi, at: now };

      if (startedAtRef.current === null) {
        startedAtRef.current = now;
        setStartedAt(now);
      }

      if (midi === target.midi) {
        const nextIndex = index + 1;
        setErrorFlash(false);
        flashKey({ midi, kind: "correct" }, 320);

        if (nextIndex >= exercise.notes.length) {
          setElapsedMs(now - (startedAtRef.current ?? now));
          setIndex(nextIndex);
          setFinished(true);
          setFeedback({ kind: "done" });
        } else {
          setIndex(nextIndex);
          setFeedback({ kind: "correct", note: noteName(target) });
        }
      } else {
        setWrongCount((count) => count + 1);
        flashError();
        flashKey({ midi, kind: "wrong" }, 380);
        setFeedback({
          kind: "wrong",
          played: midiToNoteName(midi, settings.accidentals === "flats"),
        });
      }
    },
    [exercise.notes, finished, flashError, flashKey, index, settings.accidentals]
  );

  // MIDI *and* on-screen keys both surface through the engine's event bus.
  useEffect(() => {
    const onNote = (event: { midi: number; velocity: number }) => {
      if (event.velocity <= 0) return;
      handleAnswer(event.midi);
    };
    bus.on("input:note:on", onNote as never);
    return () => bus.off("input:note:on", onNote as never);
  }, [handleAnswer]);

  useEffect(() => {
    if (startedAt === null || finished) return;
    const id = window.setInterval(() => {
      setElapsedMs(performance.now() - startedAt);
    }, 250);
    return () => window.clearInterval(id);
  }, [startedAt, finished]);

  const pressKey = (midi: number) => {
    void syncEngine.playMidi(midi, 82);
  };
  const releaseKey = (midi: number) => {
    syncEngine.stopMidi(midi);
  };

  const solved = finished ? exercise.notes.length : index;
  const attempts = solved + wrongCount;
  const accuracy = attempts === 0 ? null : Math.round((solved / attempts) * 100);
  const progressPct = exercise.notes.length === 0 ? 0 : (solved / exercise.notes.length) * 100;
  const noteCountChoices: readonly number[] = (NOTE_COUNTS as readonly number[]).includes(
    settings.noteCount
  )
    ? NOTE_COUNTS
    : [...NOTE_COUNTS, settings.noteCount].sort((a, b) => a - b);

  const feedbackText = (() => {
    if (feedback.kind === "correct") return `✓ ${feedback.note}`;
    if (feedback.kind === "wrong")
      return `✗ You played ${feedback.played} — try the highlighted note again.`;
    if (feedback.kind === "done") {
      return `✓ Complete — ${exercise.notes.length} notes in ${formatElapsed(elapsedMs)}`;
    }
    return "Play the highlighted note to begin.";
  })();

  return (
    <div className="sight-root">
      <div className="sight-scroll" ref={scrollRef}>
        <div className="sight-inner">
          <div className="sight-title-row">
            <div className="sight-heading">
              <div className="sight-title">Sight Reading</div>
              <div className="sight-subtitle">
                Read the staff and play the notes in order. Connect a MIDI keyboard, or tap the
                on-screen keys.
              </div>
            </div>
            <button className="sight-new-btn" onClick={() => newExercise(settings)}>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
              New exercise
            </button>
          </div>

          <div className="sight-toolbar">
            <label className="sight-field">
              <span>Notes</span>
              <select
                className="sight-select"
                value={settings.noteCount}
                onChange={(event) => changeSetting("noteCount", Number(event.target.value))}
              >
                {noteCountChoices.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>

            <label className="sight-field">
              <span>Clef</span>
              <select
                className="sight-select"
                value={settings.clef}
                onChange={(event) => changeSetting("clef", event.target.value as ClefChoice)}
              >
                {CLEF_CHOICES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="sight-field">
              <span>Range</span>
              <select
                className="sight-select"
                value={settings.range}
                onChange={(event) => changeSetting("range", event.target.value as RangeId)}
              >
                {RANGE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="sight-field">
              <span>Accidentals</span>
              <select
                className="sight-select"
                value={settings.accidentals}
                onChange={(event) =>
                  changeSetting("accidentals", event.target.value as AccidentalMode)
                }
              >
                {ACCIDENTAL_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {ACCIDENTAL_LABELS[mode]}
                  </option>
                ))}
              </select>
            </label>

            <div className="sight-toolbar-spacer" />
            <div className="sight-toolbar-hint">
              {settings.clef === "random" ? "Clef re-rolled each exercise" : "Clef is fixed"}
            </div>
          </div>

          <div className="sight-paper">
            <div className="sight-paper-head">
              <span>{CLEFS[exercise.clef].label}</span>
              <span className="sight-paper-dot">·</span>
              <span>{rangeLabel(exercise.low, exercise.high)}</span>
              {settings.clef === "random" && <span className="sight-paper-badge">random</span>}
              <span className="sight-paper-count">
                {solved} / {exercise.notes.length}
              </span>
            </div>
            <SightReadingStaff
              clef={exercise.clef}
              notes={exercise.notes}
              currentIndex={index}
              finished={finished}
              errorFlash={errorFlash}
            />
          </div>

          <div className="sight-progress" aria-hidden="true">
            <span style={{ width: `${progressPct}%` }} />
          </div>

          <div className="sight-status">
            <div className={`sight-feedback ${feedback.kind}`} aria-live="polite">
              {feedbackText}
            </div>
            <div className="sight-stats">
              <span>
                Progress{" "}
                <b>
                  {solved}/{exercise.notes.length}
                </b>
              </span>
              <span>
                Accuracy <b>{accuracy === null ? "—" : `${accuracy}%`}</b>
              </span>
              <span>
                Time <b>{formatElapsed(elapsedMs)}</b>
              </span>
            </div>
          </div>

          <div className="sight-keyboard-card">
            <div className="sight-keyboard-head">
              <span>On-screen keyboard</span>
              <span>
                {midiEnabled
                  ? "MIDI connected — play your piano"
                  : "No MIDI device — tap the keys, or connect one in the header"}
              </span>
            </div>
            <SightKeyboard
              low={exercise.low}
              high={exercise.high}
              flash={keyFlash}
              onPress={pressKey}
              onRelease={releaseKey}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

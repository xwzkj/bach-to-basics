import { memo, useEffect, useRef } from "react";
import { midiToNoteName } from "../../sightreading/exercise";
import { preventMouseContextMenu } from "../../utils/contextMenu";
import { suppressNativeLongPress } from "../../utils/touch";

export interface KeyFlash {
  midi: number;
  kind: "correct" | "wrong";
}

interface SightKeyboardProps {
  low: number;
  high: number;
  /** Briefly highlights the key that was just played. */
  flash: KeyFlash | null;
  onPress: (midi: number) => void;
  onRelease: (midi: number) => void;
  /** 白键的最大宽度；节奏页给它更多横向空间。 */
  maxWhiteWidth?: number;
}

const BLACK_KEY_CLASSES = new Set([1, 3, 6, 8, 10]);

function isBlack(midi: number): boolean {
  return BLACK_KEY_CLASSES.has(midi % 12);
}

/**
 * Compact piano for answering without a MIDI keyboard. Shows whole octaves
 * around the selected range; keys outside the drill's range are dimmed and
 * inert (they can never be a correct answer).
 */
function SightKeyboardImpl({
  low,
  high,
  flash,
  onPress,
  onRelease,
  maxWhiteWidth = 44,
}: SightKeyboardProps) {
  const keysRef = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      suppressNativeLongPress(
        keysRef.current,
        (target) => target instanceof Element && target.closest("button") !== null
      ),
    []
  );

  // The keyboard mirrors the drill range instead of whole octaves: a range
  // starting/ending on B or A# would otherwise surround the playable keys with
  // a row of dead keys. Black edge notes get one white neighbour so they have
  // a key to sit against.
  let start = Math.min(108, Math.max(21, low));
  if (isBlack(start)) {
    while (start > 21 && isBlack(start)) start--;
  }
  let end = Math.min(108, high);
  if (isBlack(end)) {
    while (end < 108 && isBlack(end)) end++;
  }
  const notes: number[] = [];
  for (let midi = start; midi <= end; midi++) notes.push(midi);

  const whites = notes.filter((midi) => !isBlack(midi));
  const whiteCount = Math.max(1, whites.length);
  const inRange = (midi: number) => midi >= low && midi <= high;

  const commonStyle: React.CSSProperties = {
    fontFamily: "inherit",
    touchAction: "none",
    userSelect: "none",
    WebkitTapHighlightColor: "transparent",
    padding: 0,
  };

  const whiteStyle = (midi: number): React.CSSProperties => {
    const enabled = inRange(midi);
    const isFlash = flash?.midi === midi;
    const flashColor = flash?.kind === "correct" ? "rgba(34,197,94,0.55)" : "rgba(239,68,68,0.5)";
    return {
      ...commonStyle,
      position: "relative",
      flex: "1 1 0",
      minWidth: 24,
      height: "100%",
      border: "1px solid #b9b5a8",
      borderTop: "none",
      borderRadius: "0 0 5px 5px",
      background: isFlash
        ? `linear-gradient(180deg, ${flashColor}, rgba(255,255,255,0.9))`
        : "linear-gradient(180deg, #fffdf7 0%, #f3f0e7 82%, #e8e4d9 100%)",
      boxShadow: "inset 0 -5px 6px rgba(0,0,0,0.08), 0 2px 3px rgba(0,0,0,0.18)",
      color: enabled ? "#6b7280" : "#a8a49a",
      cursor: enabled ? "pointer" : "default",
      opacity: enabled ? 1 : 0.45,
      display: "flex",
      alignItems: "flex-end",
      justifyContent: "center",
      fontSize: 9,
      fontWeight: 600,
      lineHeight: "14px",
      paddingBottom: 4,
    };
  };

  const blackStyle = (midi: number, index: number): React.CSSProperties => {
    const enabled = inRange(midi);
    const isFlash = flash?.midi === midi;
    const widthPct = (0.62 / whiteCount) * 100;
    const leftPct = ((index - 0.31) / whiteCount) * 100;
    return {
      ...commonStyle,
      position: "absolute",
      zIndex: 2,
      top: 0,
      left: `${leftPct}%`,
      width: `${widthPct}%`,
      height: "62%",
      border: "1px solid #000",
      borderRadius: "0 0 4px 4px",
      background: isFlash
        ? flash?.kind === "correct"
          ? "linear-gradient(180deg, #22c55e, #15803d)"
          : "linear-gradient(180deg, #ef4444, #991b1b)"
        : "linear-gradient(180deg, #33334a 0%, #17171f 70%, #0b0b10 100%)",
      boxShadow: "inset 0 -4px 6px rgba(255,255,255,0.08), 0 2px 4px rgba(0,0,0,0.5)",
      cursor: enabled ? "pointer" : "default",
      opacity: enabled ? 1 : 0.35,
    };
  };

  const keyHandlers = (midi: number) => {
    const enabled = inRange(midi);
    return {
      type: "button" as const,
      tabIndex: enabled ? 0 : -1,
      "aria-label": midiToNoteName(midi),
      "data-midi": midi,
      disabled: !enabled,
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (!enabled) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        onPress(midi);
      },
      onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (!enabled) return;
        e.currentTarget.releasePointerCapture?.(e.pointerId);
        onRelease(midi);
      },
      onPointerCancel: () => {
        if (enabled) onRelease(midi);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
        if (!enabled) return;
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          onPress(midi);
        }
      },
      onKeyUp: (e: React.KeyboardEvent<HTMLButtonElement>) => {
        if (!enabled) return;
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onRelease(midi);
        }
      },
    };
  };

  // For each black key, count the white keys before it so it can be positioned
  // over the boundary between two whites.
  let whiteIndex = 0;
  const blackPositions = new Map<number, number>();
  for (const midi of notes) {
    if (isBlack(midi)) blackPositions.set(midi, whiteIndex);
    else whiteIndex++;
  }

  return (
    <div className="sr-keys-scroll">
      <div
        ref={keysRef}
        className="sr-keys"
        style={{
          minWidth: `${Math.max(whiteCount * 24, 260)}px`,
          maxWidth: `${whiteCount * maxWhiteWidth}px`,
          margin: "0 auto",
        }}
        role="group"
        aria-label="屏幕钢琴键盘"
        onContextMenu={preventMouseContextMenu}
      >
        {whites.map((midi) => {
          const handlers = keyHandlers(midi);
          return (
            <button key={midi} {...handlers} style={whiteStyle(midi)}>
              {midi % 12 === 0 ? `C${Math.floor(midi / 12) - 1}` : ""}
            </button>
          );
        })}
        {notes
          .filter((midi) => isBlack(midi))
          .map((midi) => {
            const handlers = keyHandlers(midi);
            return (
              <button
                key={midi}
                {...handlers}
                style={blackStyle(midi, blackPositions.get(midi) ?? 0)}
              />
            );
          })}
      </div>
    </div>
  );
}

export const SightKeyboard = memo(SightKeyboardImpl);

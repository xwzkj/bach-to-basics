import { useEffect, useMemo, useRef, useState } from "react";
import bravuraUrl from "@coderline/alphatab/font/Bravura.woff2?url";
import {
  CLEFS,
  isStemUp,
  staffStepFromTop,
  type ClefId,
  type SightReadingNote,
} from "../../sightreading/exercise";

/**
 * SMuFL glyphs from Bravura. The font is bundled by Vite (`?url`) so the staff
 * renders identically in dev, in the Docker build, and on the LAN — no CDN.
 */
const MUSIC_FONT = "BravuraSightReading";
const NOTEHEAD_BLACK = "\uE0A4";
const ACCIDENTAL_SHARP = "\uE262";
const ACCIDENTAL_FLAT = "\uE260";

const LEFT_PAD = 12;
const RIGHT_PAD = 18;
const MAX_SPACING = 150;
const CLEF_WIDTH_RATIO = 2.9;
const ACCIDENTAL_ROOM_RATIO = 1.6;
const NOTE_WIDTH_RATIO = 1.18; // Bravura noteheadBlack advance width
const MIN_SPACING_RATIO = 2.5; // accidental + gap + notehead, with breathing room

let fontStyleInjected = false;

function ensureMusicFont(): void {
  if (fontStyleInjected || typeof document === "undefined") return;
  fontStyleInjected = true;
  const style = document.createElement("style");
  style.setAttribute("data-sight-reading-font", "1");
  style.textContent =
    `@font-face{font-family:"${MUSIC_FONT}";` +
    `src:url(${JSON.stringify(bravuraUrl)}) format("woff2");font-display:block;}`;
  document.head.appendChild(style);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

interface StaffViewProps {
  clef: ClefId;
  notes: SightReadingNote[];
  /** 0-based index of the note being asked; equals notes.length when finished. */
  currentIndex: number;
  finished: boolean;
  /** Briefly true after a wrong key, to shake/redden the current note. */
  errorFlash: boolean;
}

/**
 * A single-system staff with the whole exercise laid out left to right.
 * Correct notes turn green, the current note is purple and haloed, and long
 * exercises scroll horizontally so the current note stays in view.
 */
export function SightReadingStaff({
  clef,
  notes,
  currentIndex,
  finished,
  errorFlash,
}: StaffViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    ensureMusicFont();
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const info = CLEFS[clef];

  const layout = useMemo(() => {
    const width = Math.max(320, containerWidth || 640);
    // Phones get slightly smaller notation so eight notes with accidentals fit
    // without touching; tablets/desktops keep the larger, easier-to-read staff.
    const space = containerWidth > 0 && containerWidth < 430 ? 12 : 14;
    const clefWidth = CLEF_WIDTH_RATIO * space;
    const accidentalRoom = ACCIDENTAL_ROOM_RATIO * space;
    const noteWidth = NOTE_WIDTH_RATIO * space;
    const minSpacing = MIN_SPACING_RATIO * space;
    const staffHeight = 4 * space;
    const stemLength = 3.5 * space;

    const available = width - LEFT_PAD - clefWidth - accidentalRoom - RIGHT_PAD - noteWidth;
    const spacing =
      notes.length > 1 ? clamp(available / (notes.length - 1), minSpacing, MAX_SPACING) : 0;
    const extraRow = (notes.length - 1) * spacing + noteWidth;
    const free = Math.max(0, available - extraRow);
    const centered = free / 2;
    const noteStart = LEFT_PAD + clefWidth + accidentalRoom + centered;
    const svgWidth = Math.max(
      width,
      noteStart + (notes.length > 1 ? (notes.length - 1) * spacing : 0) + noteWidth + RIGHT_PAD
    );

    // Vertical extents: staff, clef glyph and every note/stem. Then center the
    // whole group in a canvas that is at least 150 px tall.
    const clefAnchorY = ((info.topLine - info.anchorLine) * space) / 2;
    const clefTop = clefAnchorY - info.glyphAbove * space;
    const clefBottom = clefAnchorY + info.glyphBelow * space;

    let minY = Math.min(0, clefTop);
    let maxY = Math.max(staffHeight, clefBottom);
    const noteYs: number[] = [];
    for (const note of notes) {
      const step = staffStepFromTop(clef, note);
      const y = (step * space) / 2;
      const up = isStemUp(clef, note);
      minY = Math.min(minY, up ? y - stemLength : y - 0.5 * space);
      maxY = Math.max(maxY, up ? y + 0.5 * space : y + stemLength);
      noteYs.push(y);
    }

    const topExtent = Math.max(2 * space, -minY);
    const bottomExtent = Math.max(2 * space, maxY - staffHeight);
    const contentHeight = topExtent + staffHeight + bottomExtent;
    const height = Math.max(150, contentHeight + 32);
    const staffTop = (height - contentHeight) / 2 + topExtent;

    return {
      space,
      width: svgWidth,
      height,
      staffTop,
      staffHeight,
      stemLength,
      noteWidth,
      clefX: LEFT_PAD,
      clefY: staffTop + clefAnchorY,
      noteStart,
      spacing,
      noteYs,
    };
  }, [clef, info, notes, containerWidth]);

  // Keep the current note visible in long drills.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || finished) return;
    const x = layout.noteStart + currentIndex * layout.spacing;
    if (layout.width <= el.clientWidth + 1) return;
    const margin = Math.min(140, el.clientWidth * 0.35);
    if (x < el.scrollLeft + margin) {
      el.scrollTo({ left: Math.max(0, x - margin), behavior: "smooth" });
    } else if (x > el.scrollLeft + el.clientWidth - margin) {
      el.scrollTo({ left: x - el.clientWidth + margin, behavior: "smooth" });
    }
  }, [currentIndex, finished, layout]);

  const space = layout.space;
  const lineY = (step: number) => layout.staffTop + (step * space) / 2;
  const noteColor = (index: number) => {
    if (finished || index < currentIndex) return "var(--sr-good)";
    if (index === currentIndex) return errorFlash ? "var(--sr-bad)" : "var(--sr-accent)";
    return "var(--sr-ink)";
  };

  return (
    <div ref={scrollRef} className="sr-staff-scroll">
      <svg
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        role="img"
        aria-label={`${info.label}, ${notes.length} notes. ${finished ? "Exercise complete." : `Note ${currentIndex + 1} is highlighted.`}`}
        style={{ display: "block", flexShrink: 0 }}
      >
        {/* Staff lines */}
        {[0, 1, 2, 3, 4].map((i) => (
          <line
            key={`staff-${i}`}
            x1={LEFT_PAD - 4}
            y1={lineY(i * 2)}
            x2={layout.width - 8}
            y2={lineY(i * 2)}
            stroke="var(--sr-line)"
            strokeWidth={1.2}
          />
        ))}

        {/* Current-note column highlight */}
        {!finished && currentIndex < notes.length && (
          <rect
            x={layout.noteStart + currentIndex * layout.spacing - 0.8 * space}
            y={layout.staffTop - 0.8 * space}
            width={layout.noteWidth + 1.6 * space}
            height={layout.staffHeight + 1.6 * space}
            rx={8}
            fill="var(--sr-accent)"
            opacity={0.085}
          />
        )}

        {/* Clef */}
        <text
          x={layout.clefX}
          y={layout.clefY}
          fontFamily={MUSIC_FONT}
          fontSize={4 * space}
          fill="var(--sr-ink)"
          style={{ userSelect: "none" }}
        >
          {info.glyph}
        </text>

        {notes.map((note, i) => {
          const x = layout.noteStart + i * layout.spacing;
          const y = layout.staffTop + layout.noteYs[i];
          const step = staffStepFromTop(clef, note);
          const up = isStemUp(clef, note);
          const color = noteColor(i);
          const isCurrent = !finished && i === currentIndex;
          const accidentalWidth = (note.alter === 1 ? 0.996 : 0.904) * space;
          const accidentalX = x - accidentalWidth - 0.3 * space;

          // Ledger lines only for notes outside the five staff lines.
          const ledgers: number[] = [];
          if (step < 0) {
            for (let s = -2; s >= step; s -= 2) ledgers.push(s);
          } else if (step > 8) {
            for (let s = 10; s <= step; s += 2) ledgers.push(s);
          }

          return (
            <g key={note.index} data-note-index={note.index} data-note-midi={note.midi}>
              {isCurrent && (
                <circle
                  cx={x + layout.noteWidth / 2}
                  cy={y}
                  r={2.1 * space}
                  fill={errorFlash ? "var(--sr-bad)" : "var(--sr-accent)"}
                  opacity={errorFlash ? 0.16 : 0.12}
                />
              )}

              {ledgers.map((s) => (
                <line
                  key={`ledger-${s}`}
                  x1={x - 0.4 * space}
                  y1={lineY(s)}
                  x2={x + layout.noteWidth + 0.4 * space}
                  y2={lineY(s)}
                  stroke="var(--sr-line)"
                  strokeWidth={1.1}
                />
              ))}

              <g className={isCurrent && errorFlash ? "sr-error-shake" : undefined}>
                {/* Stem — starts at the notehead's vertical centre so it meets
                    the (narrower) right/left edge of the notehead cleanly. */}
                <line
                  x1={up ? x + layout.noteWidth - 0.05 * space : x + 0.05 * space}
                  y1={y}
                  x2={up ? x + layout.noteWidth - 0.05 * space : x + 0.05 * space}
                  y2={y + (up ? -layout.stemLength : layout.stemLength)}
                  stroke={color}
                  strokeWidth={0.12 * space}
                />
                {/* Notehead */}
                <text
                  x={x}
                  y={y}
                  fontFamily={MUSIC_FONT}
                  fontSize={4 * space}
                  fill={color}
                  style={{ userSelect: "none" }}
                >
                  {NOTEHEAD_BLACK}
                </text>
                {/* Accidental */}
                {note.alter !== 0 && (
                  <text
                    x={accidentalX}
                    y={y}
                    fontFamily={MUSIC_FONT}
                    fontSize={4 * space}
                    fill={color}
                    style={{ userSelect: "none" }}
                  >
                    {note.alter === 1 ? ACCIDENTAL_SHARP : ACCIDENTAL_FLAT}
                  </text>
                )}
                {isCurrent && (
                  <circle
                    cx={x + layout.noteWidth / 2}
                    cy={y}
                    r={2.1 * space}
                    fill="none"
                    stroke={errorFlash ? "var(--sr-bad)" : "var(--sr-accent)"}
                    strokeWidth={1.5}
                    opacity={0.45}
                  />
                )}
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

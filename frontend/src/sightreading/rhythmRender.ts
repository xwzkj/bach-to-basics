import { midiToNoteName } from "./exercise";
import type { Round } from "./round";

export type LaneTone = "perfect" | "good" | "miss" | "warn" | "empty";
export interface LaneEffect {
  time: number;
  tone: LaneTone;
}

const TONE_COLOR: Record<LaneTone, string> = {
  perfect: "#67e8f9",
  good: "#fbbf24",
  miss: "#fb7185",
  warn: "#fb7185",
  empty: "#94a3b8",
};

/** Draw a frame of the one-lane falling-note highway. `round=null` is idle. */
export function drawRhythmLane(
  canvas: HTMLCanvasElement,
  round: Round | null,
  now: number,
  melody: boolean,
  effects: readonly LaneEffect[]
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pixelW = Math.round(w * ratio);
  const pixelH = Math.round(h * ratio);
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const laneW = Math.max(96, Math.min(230, w * 0.68));
  const x0 = (w - laneW) / 2;
  const cx = w / 2;
  const lineY = h * 0.83;

  // Highway. Kept translucent so the CSS stage (which adapts to the theme)
  // remains visible around and behind the narrow track.
  const highway = ctx.createLinearGradient(0, 0, 0, h);
  highway.addColorStop(0, "rgba(20, 22, 50, 0.35)");
  highway.addColorStop(0.65, "rgba(15, 18, 42, 0.62)");
  highway.addColorStop(1, "rgba(8, 11, 28, 0.7)");
  ctx.fillStyle = highway;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x0, 0, laneW, h, 16);
    ctx.fill();
  } else {
    ctx.fillRect(x0, 0, laneW, h);
  }
  ctx.strokeStyle = "rgba(160, 174, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x0, 0, laneW, h, 16);
    ctx.stroke();
  } else {
    ctx.strokeRect(x0, 0, laneW, h);
  }

  // A soft hit-zone glow around the judgement line.
  const glow = ctx.createLinearGradient(0, lineY - 42, 0, lineY + 22);
  glow.addColorStop(0, "rgba(103, 232, 249, 0)");
  glow.addColorStop(0.62, "rgba(103, 232, 249, 0.13)");
  glow.addColorStop(1, "rgba(103, 232, 249, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(x0, lineY - 42, laneW, 64);

  if (round) {
    const lookahead = Math.max(1.25, Math.min(2.8, round.quarter * 2.4));
    const scale = lineY / lookahead;
    const noteW = Math.max(58, laneW * 0.72);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, lineY);
    ctx.clip();

    for (const hold of round.holds) {
      if (hold.end < now - 0.06) continue;
      if (hold.start - now > lookahead + 0.1) continue;
      const headY = lineY - (hold.start - now) * scale;
      const tailY = lineY - (hold.end - now) * scale;
      const top = Math.min(tailY, headY - 13);
      if (headY < -4 || top > lineY) continue;

      let fill = "#93c5fd";
      let edge = "#dbeafe";
      ctx.shadowBlur = 0;
      if (hold.grade === "miss") {
        fill = "#fb7185";
        edge = "#ffe4e6";
      } else if (hold.state === "holding") {
        fill = "#22d3ee";
        edge = "#ecfeff";
        ctx.shadowColor = "#22d3ee";
        ctx.shadowBlur = 14;
      } else if (hold.grade === "perfect") {
        fill = "#67e8f9";
        edge = "#ecfeff";
      } else if (hold.grade === "good") {
        fill = "#fbbf24";
        edge = "#fef3c7";
      }

      // Body (tail above, head closest to the judgement line).
      ctx.fillStyle = fill;
      ctx.globalAlpha = hold.state === "holding" ? 0.96 : 0.88;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(cx - noteW / 2, top, noteW, Math.max(5, headY - top), 6);
      } else {
        ctx.rect(cx - noteW / 2, top, noteW, Math.max(5, headY - top));
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;

      // Head cap.
      const capH = Math.max(5, Math.min(10, headY - top));
      ctx.fillStyle = edge;
      ctx.globalAlpha = hold.state === "holding" ? 0.95 : 0.55;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(cx - noteW / 2 + 2, headY - capH, noteW - 4, capH, 4);
      } else {
        ctx.rect(cx - noteW / 2 + 2, headY - capH, noteW - 4, capH);
      }
      ctx.fill();
      ctx.globalAlpha = 1;

      if (melody && headY - top >= 17) {
        ctx.fillStyle = "rgba(13, 18, 40, 0.82)";
        ctx.font = "700 10px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(midiToNoteName(hold.midi), cx, Math.min(headY - 10, (top + headY) / 2));
      }
    }
    ctx.restore();
  }

  // The judgement line sits below the notes (but above the hit-zone glow).
  ctx.save();
  ctx.shadowColor = "rgba(103, 232, 249, 0.9)";
  ctx.shadowBlur = 14;
  const line = ctx.createLinearGradient(0, 0, w, 0);
  line.addColorStop(0, "rgba(103, 232, 249, 0)");
  line.addColorStop(0.22, "rgba(103, 232, 249, 0.65)");
  line.addColorStop(0.5, "rgba(236, 254, 255, 0.96)");
  line.addColorStop(0.78, "rgba(103, 232, 249, 0.65)");
  line.addColorStop(1, "rgba(103, 232, 249, 0)");
  ctx.fillStyle = line;
  ctx.fillRect(0, lineY - 1, w, 2.5);
  ctx.restore();

  // Centre marker on the line.
  ctx.fillStyle = "rgba(236, 254, 255, 0.95)";
  ctx.beginPath();
  ctx.moveTo(cx, lineY - 6);
  ctx.lineTo(cx + 5, lineY + 1);
  ctx.lineTo(cx - 5, lineY + 1);
  ctx.closePath();
  ctx.fill();

  for (const effect of effects) {
    const age = now - effect.time;
    if (age < 0 || age > 0.42) continue;
    const t = age / 0.42;
    const radius = 12 + t * (noteWSize(w) * 0.9);
    const color = TONE_COLOR[effect.tone];
    ctx.save();
    ctx.globalAlpha = (1 - t) * 0.72;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, 4 * (1 - t));
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.ellipse(cx, lineY, radius, Math.max(4, radius * 0.32), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function noteWSize(w: number) {
  const laneW = Math.max(96, Math.min(230, w * 0.68));
  return Math.max(58, laneW * 0.72);
}

export function drawIdleLane(canvas: HTMLCanvasElement) {
  drawRhythmLane(canvas, null, 0, false, []);
}

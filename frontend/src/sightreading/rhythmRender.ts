import tapNoteUrl from "../assets/rhythm/click.png?url";
import holdNoteUrl from "../assets/rhythm/hold.png?url";
import hitFxUrl from "../assets/rhythm/hit_fx.png?url";
import { midiToNoteName } from "./exercise";
import type { Round } from "./round";

/** 只有命中（完美/良好）才产生打击特效；miss 没有效果，只打断连击。 */
export interface LaneEffect {
  time: number;
  tone: "perfect" | "good";
}

// PhiPack 的 info.yml：holdAtlas [50, 50]，贴图 989x2000。
// 贴图本身比可见音符宽，旧版按蓝色部分占满 80% 轨道，导致白色底边显得过大；
// 现在直接按整张图缩放（与 Phira 一样用整张贴图宽度），只占轨道的 64%。
const TAP_IMAGE = { width: 989, height: 100, blueBottom: 74 };
const HOLD_IMAGE = { width: 989, height: 2000, atlas: 50 };
const NOTE_WIDTH_RATIO = 0.64;
/** 相邻音符之间的视觉空隙（像素），避免 hold/hold、hold/tap 首尾贴成一条。 */
const NOTE_VISUAL_GAP = 8;
/** 内部流速参考值：界面 1× 对应旧版的 1.5×，只改基础预判时间，不改界面倍率语义。 */
const RHYTHM_FLOW_REFERENCE = 1.5;

// PhiPack info.yml：hitFx [5, 6]、hitFxScale 1.02；hitFxDuration/hitFxTinted 未写，
// 采用 Phira 默认值 0.5 秒、依照判定颜色着色。
const HIT_FX = { columns: 5, rows: 6, duration: 0.5 };
const HIT_FX_FRAMES = HIT_FX.columns * HIT_FX.rows;
/** 与 Phira 一致：特效帧的播放时长。 */
export const HIT_FX_DURATION = HIT_FX.duration;
// Phira 的默认判定特效色：colorPerfect 0xe1ffec9f，colorGood 0xebb4e1ff。
const HIT_FX_TINTS: Record<LaneEffect["tone"], { rgb: string; alpha: number }> = {
  perfect: { rgb: "255, 236, 159", alpha: 0xe1 / 255 },
  good: { rgb: "180, 225, 255", alpha: 0xeb / 255 },
};
// Phira 的世界宽度为 2，默认音符贴图整图宽 2 * 0.13175016。
const PHIRA_NOTE_WIDTH = 2 * 0.13175016;
// 特效四边形边长 / 音符整图宽度：粒子 size = hitFxScale / 5，四边形边长是 2 * size。
const HIT_FX_SIZE_RATIO = (2 * 1.02) / 5 / PHIRA_NOTE_WIDTH;
// Phira 每击还会发射 4 个方块粒子（hideParticles 未设置时为 false）。
const HIT_FX_SQUARE_RATIO = (2 * 1.02) / 44 / PHIRA_NOTE_WIDTH;
const HIT_FX_SQUARES = {
  count: 4,
  velocity: 2.5,
  velocityRandomness: 0.1,
  sizeRandomness: 0.3,
  drag: 6,
};

/** 让同一个特效的粒子在整个生命周期里保持同一方向/大小。 */
function effectRandom(seed: number, index: number): number {
  const value = Math.sin(seed * 12.9898 + index * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function loadNoteImage(url: string): HTMLImageElement | null {
  if (typeof Image === "undefined") return null;
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  return image;
}

const NOTE_IMAGES = {
  tap: loadNoteImage(tapNoteUrl),
  hold: loadNoteImage(holdNoteUrl),
  hitFx: loadNoteImage(hitFxUrl),
};

function imageReady(image: HTMLImageElement | null): image is HTMLImageElement {
  return image !== null && image.complete && image.naturalWidth > 0;
}

function drawHitFxSquares(
  ctx: CanvasRenderingContext2D,
  seed: number,
  rgb: string,
  baseAlpha: number,
  age: number,
  fade: number,
  cx: number,
  cy: number,
  noteImageWidth: number
) {
  const worldScale = noteImageWidth / PHIRA_NOTE_WIDTH;
  const baseSize = noteImageWidth * HIT_FX_SQUARE_RATIO;
  ctx.save();
  ctx.fillStyle = `rgb(${rgb})`;
  for (let i = 0; i < HIT_FX_SQUARES.count; i++) {
    const angle = effectRandom(seed, i * 3) * Math.PI * 2;
    const speed =
      HIT_FX_SQUARES.velocity *
      (1 - HIT_FX_SQUARES.velocityRandomness * effectRandom(seed, i * 3 + 1)) *
      worldScale;
    // Phira 的速度衰减是 velocity *= exp(-6t)；到 0.5s 时约走 0.396 * v0。
    const travel = (speed * (1 - Math.exp(-HIT_FX_SQUARES.drag * age))) / HIT_FX_SQUARES.drag;
    const size = baseSize * (1 - HIT_FX_SQUARES.sizeRandomness * effectRandom(seed, i * 3 + 2));
    ctx.globalAlpha = baseAlpha * fade;
    ctx.fillRect(
      cx + Math.cos(angle) * travel - size / 2,
      cy + Math.sin(angle) * travel - size / 2,
      size,
      size
    );
  }
  ctx.restore();
}

const hitFxTintCache = new Map<string, HTMLCanvasElement>();

/**
 * 把整张 hit_fx 图集按判定色着色一次；之后每帧只做一次 drawImage 裁帧。
 * Phira 用粒子图集播放这 30 帧；这里保留同样的帧序、时长和缩放关系。
 */
function getTintedHitFxAtlas(atlas: HTMLImageElement, rgb: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = hitFxTintCache.get(rgb);
  if (cached) return cached;
  const tinted = document.createElement("canvas");
  tinted.width = atlas.naturalWidth;
  tinted.height = atlas.naturalHeight;
  const ctx = tinted.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(atlas, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.fillRect(0, 0, tinted.width, tinted.height);
  hitFxTintCache.set(rgb, tinted);
  return tinted;
}

function drawHitFxFrame(
  ctx: CanvasRenderingContext2D,
  tinted: HTMLCanvasElement,
  atlas: HTMLImageElement,
  frame: number,
  alpha: number,
  cx: number,
  cy: number,
  size: number
) {
  const frameW = atlas.naturalWidth / HIT_FX.columns;
  const frameH = atlas.naturalHeight / HIT_FX.rows;
  const column = frame % HIT_FX.columns;
  const row = Math.floor(frame / HIT_FX.columns);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(
    tinted,
    column * frameW,
    row * frameH,
    frameW,
    frameH,
    cx - size / 2,
    cy - size / 2,
    size,
    size
  );
  ctx.restore();
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, width, height, radius);
  else ctx.rect(x, y, width, height);
}

function drawPitchLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  fontSize: number,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const width = Math.ceil(ctx.measureText(label).width) + 8;
  const height = fontSize + 5;
  ctx.fillStyle = "rgba(7, 13, 30, 0.82)";
  roundedRect(ctx, x - width / 2, y - height / 2, width, height, 5);
  ctx.fill();
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(label, x, y + 0.5);
  ctx.restore();
}

function drawFallbackNote(
  ctx: CanvasRenderingContext2D,
  cx: number,
  headY: number,
  tailY: number,
  holdWidth: number,
  kind: "tap" | "hold",
  holding: boolean,
  missed = false
) {
  const fill = holding ? "#22d3ee" : "#93c5fd";
  const edge = holding ? "#ecfeff" : "#dbeafe";
  const dim = missed ? 0.5 : 1;
  ctx.save();
  if (holding && !missed) {
    ctx.shadowColor = "#22d3ee";
    ctx.shadowBlur = 14;
  } else {
    ctx.shadowBlur = 0;
  }
  ctx.fillStyle = fill;
  ctx.globalAlpha = (holding ? 0.96 : 0.88) * dim;
  if (kind === "tap") {
    roundedRect(ctx, cx - holdWidth / 2, headY - 13, holdWidth, 13, 6);
    ctx.fill();
  } else {
    const top = tailY;
    roundedRect(ctx, cx - holdWidth / 2, top, holdWidth, Math.max(5, headY - top), 6);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = edge;
    ctx.globalAlpha = (holding ? 0.95 : 0.55) * dim;
    roundedRect(ctx, cx - holdWidth / 2 + 2, headY - 8, holdWidth - 4, 8, 4);
    ctx.fill();
  }
  ctx.restore();
}

interface LaneLayers {
  width: number;
  height: number;
  ratio: number;
  background: HTMLCanvasElement;
  foreground: HTMLCanvasElement;
}

const laneContextCache = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
const laneLayerCache = new WeakMap<HTMLCanvasElement, LaneLayers>();

let laneMaxDpr: number | null = null;

/** 触屏设备把 canvas 像素密度封顶到 1.5×，在平板上可少画约 44% 的像素。 */
function lanePixelRatio(): number {
  if (typeof window === "undefined") return 1;
  if (laneMaxDpr === null) {
    const coarse =
      typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    laneMaxDpr = coarse ? 1.5 : 2;
  }
  return Math.min(laneMaxDpr, window.devicePixelRatio || 1);
}

function getLaneContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  let ctx = laneContextCache.get(canvas);
  if (!ctx) {
    const created = canvas.getContext("2d");
    if (!created) return null;
    ctx = created;
    laneContextCache.set(canvas, ctx);
  }
  return ctx;
}

function createLayer(width: number, height: number, ratio: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { canvas, ctx };
}

/**
 * 静态图层缓存：渐变公路/判定线/中心标记每秒重画 60 次没有意义，
 * 只在尺寸或 DPR 变化时重建，Android 平板上能省下大量逐帧像素工作。
 */
function getLaneLayers(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  ratio: number
): LaneLayers | null {
  const cached = laneLayerCache.get(canvas);
  if (cached && cached.width === width && cached.height === height && cached.ratio === ratio) {
    return cached;
  }
  const laneW = Math.max(96, Math.min(230, width * 0.68));
  const x0 = (width - laneW) / 2;
  const cx = width / 2;
  const lineY = height * 0.83;

  const background = createLayer(width, height, ratio);
  const foreground = createLayer(width, height, ratio);
  if (!background || !foreground) return null;

  // Highway. Kept translucent so the CSS stage remains visible behind the narrow track.
  const bg = background.ctx;
  const highway = bg.createLinearGradient(0, 0, 0, height);
  highway.addColorStop(0, "rgba(20, 22, 50, 0.35)");
  highway.addColorStop(0.65, "rgba(15, 18, 42, 0.62)");
  highway.addColorStop(1, "rgba(8, 11, 28, 0.7)");
  bg.fillStyle = highway;
  roundedRect(bg, x0, 0, laneW, height, 16);
  bg.fill();
  bg.strokeStyle = "rgba(160, 174, 255, 0.16)";
  bg.lineWidth = 1;
  roundedRect(bg, x0, 0, laneW, height, 16);
  bg.stroke();

  // A soft hit-zone glow around the judgement line.
  const glow = bg.createLinearGradient(0, lineY - 42, 0, lineY + 22);
  glow.addColorStop(0, "rgba(103, 232, 249, 0)");
  glow.addColorStop(0.62, "rgba(103, 232, 249, 0.13)");
  glow.addColorStop(1, "rgba(103, 232, 249, 0)");
  bg.fillStyle = glow;
  bg.fillRect(x0, lineY - 42, laneW, 64);

  // The judgement line sits below the notes. Its glow is baked into the cache.
  const fg = foreground.ctx;
  fg.save();
  fg.shadowColor = "rgba(103, 232, 249, 0.9)";
  fg.shadowBlur = 14;
  const line = fg.createLinearGradient(0, 0, width, 0);
  line.addColorStop(0, "rgba(103, 232, 249, 0)");
  line.addColorStop(0.22, "rgba(103, 232, 249, 0.65)");
  line.addColorStop(0.5, "rgba(236, 254, 255, 0.96)");
  line.addColorStop(0.78, "rgba(103, 232, 249, 0.65)");
  line.addColorStop(1, "rgba(103, 232, 249, 0)");
  fg.fillStyle = line;
  fg.fillRect(0, lineY - 1, width, 2.5);
  fg.restore();

  // Centre marker on the line.
  fg.fillStyle = "rgba(236, 254, 255, 0.95)";
  fg.beginPath();
  fg.moveTo(cx, lineY - 6);
  fg.lineTo(cx + 5, lineY + 1);
  fg.lineTo(cx - 5, lineY + 1);
  fg.closePath();
  fg.fill();

  const layers: LaneLayers = {
    width,
    height,
    ratio,
    background: background.canvas,
    foreground: foreground.canvas,
  };
  laneLayerCache.set(canvas, layers);
  return layers;
}

/** Draw a frame of the one-lane falling-note highway. `round=null` is idle. */
export function drawRhythmLane(
  canvas: HTMLCanvasElement,
  round: Round | null,
  now: number,
  melody: boolean,
  effects: readonly LaneEffect[]
) {
  const ctx = getLaneContext(canvas);
  if (!ctx) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = lanePixelRatio();
  const pixelW = Math.round(w * ratio);
  const pixelH = Math.round(h * ratio);
  const resized = canvas.width !== pixelW || canvas.height !== pixelH;
  if (resized) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  const layers = getLaneLayers(canvas, w, h, ratio);
  if (!layers) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pixelW, pixelH);
  ctx.drawImage(layers.background, 0, 0);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  const laneW = Math.max(96, Math.min(230, w * 0.68));
  const cx = w / 2;
  const lineY = h * 0.83;
  const noteImageWidth = Math.max(56, laneW * NOTE_WIDTH_RATIO);

  if (round) {
    // 流速是相对默认视觉速度的倍率；内部参考值 1.5 表示界面的 1× 等于旧版 1.5×。
    const speed = Math.max(0.25, round.options.speed || 1);
    const lookahead = Math.max(
      0.5,
      Math.min(2.8, (round.quarter * 2.4) / (speed * RHYTHM_FLOW_REFERENCE))
    );
    const scale = lineY / lookahead;
    const labelSize = Math.max(9, Math.min(11, laneW / 23));
    // tap 画面会从蓝条向下多出约 26% 的高度；hold 紧挨 tap 结尾时要多缩一点。
    const tapStarts: number[] = [];
    for (const hold of round.holds) if (hold.kind === "tap") tapStarts.push(hold.start);
    const tapDrawHeight = imageReady(NOTE_IMAGES.tap)
      ? (noteImageWidth * TAP_IMAGE.height) / TAP_IMAGE.width
      : 13;
    const tapLowerExtent = tapDrawHeight * ((100 - TAP_IMAGE.blueBottom) / 100);
    if (imageReady(NOTE_IMAGES.hitFx)) {
      // 预热着色图集；避免第一次命中时临时创建大画布。
      getTintedHitFxAtlas(NOTE_IMAGES.hitFx, HIT_FX_TINTS.perfect.rgb);
      getTintedHitFxAtlas(NOTE_IMAGES.hitFx, HIT_FX_TINTS.good.rgb);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, lineY);
    ctx.clip();

    for (const hold of round.holds) {
      const missedHold = hold.kind === "hold" && hold.grade === "miss";
      // miss 的 hold 仍以半透明画到它的尾端，和 Phira 的渲染一致。
      if (hold.state === "done" && !(missedHold && now < hold.end)) continue;
      if (hold.start - now > lookahead + 0.1) continue;

      const headY = lineY - (hold.start - now) * scale;
      if (headY < -4) continue;

      if (hold.kind === "tap") {
        const image = NOTE_IMAGES.tap;
        const drawWidth = noteImageWidth;
        const drawHeight = imageReady(image)
          ? (drawWidth * TAP_IMAGE.height) / TAP_IMAGE.width
          : 13;
        const top = headY - drawHeight * ((imageReady(image) ? TAP_IMAGE.blueBottom : 100) / 100);
        ctx.save();
        if (imageReady(image)) {
          ctx.drawImage(image, cx - drawWidth / 2, top, drawWidth, drawHeight);
        } else {
          drawFallbackNote(ctx, cx, headY, top, drawWidth, "tap", false);
        }
        ctx.restore();
        if (melody) {
          drawPitchLabel(ctx, midiToNoteName(hold.midi), cx, top - 9, labelSize);
        }
        continue;
      }

      const tailY = lineY - (hold.end - now) * scale;
      if (tailY > lineY) continue;
      const rawHeight = headY - tailY;
      if (rawHeight <= 0) continue;
      const nextIsTap = tapStarts.some((start) => Math.abs(start - hold.end) <= 1e-6);
      const headInset = Math.min(NOTE_VISUAL_GAP / 2, rawHeight / 4);
      const tailInset = Math.min(
        nextIsTap ? tapLowerExtent + NOTE_VISUAL_GAP : NOTE_VISUAL_GAP / 2,
        rawHeight / 4
      );
      const drawHeadY = headY - headInset;
      const drawTailY = tailY + tailInset;
      const holdHeight = drawHeadY - drawTailY;

      const holding = hold.state === "holding" && hold.claim !== undefined;
      const image = NOTE_IMAGES.hold;
      ctx.save();
      if (missedHold) ctx.globalAlpha = 0.5;

      if (imageReady(image)) {
        const drawWidth = noteImageWidth;
        const pixelScale = drawWidth / HOLD_IMAGE.width;
        const capTop = Math.min(HOLD_IMAGE.atlas * pixelScale, holdHeight / 2);
        const capHead = Math.min(HOLD_IMAGE.atlas * pixelScale, holdHeight - capTop);
        const middleHeight = Math.max(0, holdHeight - capTop - capHead);
        const x = cx - drawWidth / 2;
        ctx.drawImage(
          image,
          0,
          0,
          HOLD_IMAGE.width,
          HOLD_IMAGE.atlas,
          x,
          drawTailY,
          drawWidth,
          capTop
        );
        if (middleHeight > 0) {
          // 中间段是整段中间贴图一次纵向拉伸（Phira 的 holdRepeat=false），不重复拼接。
          ctx.drawImage(
            image,
            0,
            HOLD_IMAGE.atlas,
            HOLD_IMAGE.width,
            HOLD_IMAGE.height - HOLD_IMAGE.atlas * 2,
            x,
            drawTailY + capTop,
            drawWidth,
            middleHeight
          );
        }
        ctx.drawImage(
          image,
          0,
          HOLD_IMAGE.height - HOLD_IMAGE.atlas,
          HOLD_IMAGE.width,
          HOLD_IMAGE.atlas,
          x,
          drawHeadY - capHead,
          drawWidth,
          capHead
        );
      } else {
        drawFallbackNote(
          ctx,
          cx,
          drawHeadY,
          drawTailY,
          noteImageWidth,
          "hold",
          holding,
          missedHold
        );
      }
      ctx.restore();

      if (melody) {
        const labelY = headY - Math.min(28, holdHeight * 0.5);
        drawPitchLabel(ctx, midiToNoteName(hold.midi), cx, labelY, labelSize, missedHold ? 0.5 : 1);
      }
    }
    ctx.restore();
  }

  // Judgement line and centre marker are a cached transparent layer.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layers.foreground, 0, 0);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  for (const effect of effects) {
    const age = now - effect.time;
    if (age < 0 || age >= HIT_FX_DURATION) continue;
    const tint = HIT_FX_TINTS[effect.tone];
    if (!tint) continue;
    const t = Math.max(0, Math.min(1, age / HIT_FX_DURATION));
    // Phira 的颜色曲线：起始 alpha 1 → 中点 0.7 → 结束 0。
    const fade = t < 0.5 ? 1 - 0.6 * t : 0.7 * (1 - (t - 0.5) / 0.5);
    const atlas = NOTE_IMAGES.hitFx;
    if (imageReady(atlas)) {
      const tinted = getTintedHitFxAtlas(atlas, tint.rgb);
      if (tinted) {
        const frame = Math.min(HIT_FX_FRAMES - 1, Math.floor(t * HIT_FX_FRAMES));
        const size = noteImageWidth * HIT_FX_SIZE_RATIO;
        drawHitFxFrame(ctx, tinted, atlas, frame, tint.alpha * fade, cx, lineY, size);
      }
    }
    drawHitFxSquares(ctx, effect.time, tint.rgb, tint.alpha, age, fade, cx, lineY, noteImageWidth);
  }
}

export function drawIdleLane(canvas: HTMLCanvasElement) {
  drawRhythmLane(canvas, null, 0, false, []);
}

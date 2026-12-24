import {
  TRIPLET_NOTE,
  TRIPLET_QUARTER_NOTE,
  barLength,
  eventStrength,
  type Meter,
  type RhythmEvent,
} from "./rhythm";

const NOTE_NAME = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

interface DurationSpec {
  /** 时值，单位：四分音符。 */
  duration: number;
  /** AlphaTex 的分数时值（4 = 四分音符，16 = 十六分音符）。 */
  value: number;
  dot?: boolean;
  /** 连音数：3 表示三连音。 */
  tuplet?: number;
}

/**
 * AlphaTex 用分数表示时值（4 = 四分音符，16 = 十六分音符）。
 * 与练习生成器允许使用的时值一一对应；三连音用 `{tu 3}` 标在拍属性里。
 */
const DURATION: DurationSpec[] = [
  { duration: 0.25, value: 16 },
  { duration: TRIPLET_NOTE, value: 8, tuplet: 3 },
  { duration: 0.5, value: 8 },
  { duration: TRIPLET_QUARTER_NOTE, value: 4, tuplet: 3 },
  { duration: 0.75, value: 8, dot: true },
  { duration: 1, value: 4 },
  { duration: 1.5, value: 4, dot: true },
  { duration: 2, value: 2 },
  { duration: 3, value: 2, dot: true },
  { duration: 4, value: 1 },
];

/** 每行至少留出约这么多宽度，再决定放几个小节。 */
export const STAFF_MIN_BAR_WIDTH = 300;
export const STAFF_MAX_BARS_PER_PAGE = 4;

export function rhythmStaffBarsPerPage(width: number): number {
  return Math.max(
    1,
    Math.min(STAFF_MAX_BARS_PER_PAGE, Math.floor(Math.max(0, width) / STAFF_MIN_BAR_WIDTH))
  );
}

/**
 * 按当前小节算出要显示的一页小节。总小节数超过一页时，末页回退到刚好满页，
 * 避免最后一页只剩一个小节又被拉得很宽。
 */
export function rhythmStaffPage(
  totalBars: number,
  columns: number,
  currentBar?: number
): { start: number; count: number } {
  const cols = Math.max(1, Math.min(STAFF_MAX_BARS_PER_PAGE, Math.floor(columns) || 1));
  if (totalBars <= 0) return { start: 0, count: cols };
  const count = Math.min(cols, totalBars);
  const maxStart = Math.max(0, totalBars - count);
  const requested =
    currentBar === undefined ? 0 : Math.floor(Math.max(0, currentBar) / cols) * cols;
  return { start: Math.min(requested, maxStart), count };
}

function durationSpec(duration: number): { token: string; dot: boolean; tuplet?: number } {
  const spec = DURATION.find((item) => Math.abs(item.duration - duration) < 1e-6);
  if (!spec) throw new Error(`Unsupported rhythm duration: ${duration}`);
  return { token: `:${spec.value}`, dot: Boolean(spec.dot), tuplet: spec.tuplet };
}

function noteName(midi: number): string {
  const pitchClass = ((midi % 12) + 12) % 12;
  return `${NOTE_NAME[pitchClass]}${Math.floor(midi / 12) - 1}`;
}

export function rhythmAlphaTexEvent(
  event: RhythmEvent,
  pitched: boolean,
  meter: Meter,
  dynamics = false
): string {
  // 不区分音高的练习用一条线的中性谱；AlphaTab 的中性谱号单线锚在 step 0，
  // 关闭默认移调（displayTranspositionPitch = 0）后对应 F5，所有击拍音都画在线上。
  const body = event.midi === null ? "r" : pitched ? noteName(event.midi) : "F5";
  const duration = durationSpec(event.duration);
  const properties: string[] = [];
  if (duration.dot) properties.push("d");
  if (duration.tuplet) properties.push(`tu ${duration.tuplet}`);
  if (event.midi !== null && dynamics) {
    const strength = eventStrength(meter, event.start);
    if (strength === "strong") properties.push("hac");
    else if (strength === "medium") properties.push("ac");
  }
  const suffixes = properties.length ? ` {${properties.join(" ")}}` : "";
  return `${duration.token} ${body}${suffixes}`;
}

function emptyBarTex(meter: Meter): string {
  const duration = durationSpec(barLength(meter));
  return `${duration.token} r${duration.dot ? " {d}" : ""}`;
}

/**
 * 把若干小节转成 AlphaTex。使用与主页相同的 AlphaTab 渲染，单线节奏谱也是
 * AlphaTab 的原生能力（\staff{score 1}）；小节之间用 AlphaTex 的 `|` 分隔。
 */
export function buildRhythmAlphaTex({
  meter,
  bars,
  pitched,
  dynamics = false,
}: {
  meter: Meter;
  bars: readonly (readonly RhythmEvent[])[];
  pitched: boolean;
  dynamics?: boolean;
}): string {
  const [beats, beatLength] = meter.split("/");
  const displayBars = bars.length ? bars : [[]];
  const content = displayBars
    .map((events) =>
      events.length
        ? events.map((event) => rhythmAlphaTexEvent(event, pitched, meter, dynamics)).join(" ")
        : emptyBarTex(meter)
    )
    .join(" | ");

  // AlphaTab 的 AlphaTex 默认曲目是钢弦吉他（program 25），会在 \tuning piano 之后
  // 仍把 displayTranspositionPitch 设成 -12，导致五线谱高一个八度；显式设为钢琴。
  return [
    "\\hideDynamics",
    "\\defaultBarNumberDisplay hide",
    "\\singleTrackTrackNamePolicy hidden",
    "\\track",
    "\\instrument piano",
    `\\staff{score${pitched ? "" : " 1"}}`,
    "\\tuning piano",
    pitched ? "\\clef G2" : "\\clef neutral",
    `\\ts (${beats} ${beatLength})`,
    content,
  ]
    .join("\n")
    .trim();
}

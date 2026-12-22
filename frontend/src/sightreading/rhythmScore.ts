import { barLength, type Meter, type RhythmEvent } from "./rhythm";

const NOTE_NAME = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/**
 * AlphaTex 用分数表示时值（4 = 四分音符，16 = 十六分音符）。{d} 是附点，
 * 与练习生成器允许使用的时值一一对应。
 */
const DURATION: Record<number, { value: number; dot?: boolean }> = {
  0.25: { value: 16 },
  0.5: { value: 8 },
  0.75: { value: 8, dot: true },
  1: { value: 4 },
  1.5: { value: 4, dot: true },
  2: { value: 2 },
  3: { value: 2, dot: true },
  4: { value: 1 },
};

function durationSpec(duration: number): { token: string; dot: boolean } {
  const spec = DURATION[duration];
  if (!spec) throw new Error(`Unsupported rhythm duration: ${duration}`);
  return { token: `:${spec.value}`, dot: Boolean(spec.dot) };
}

function noteName(midi: number): string {
  const pitchClass = ((midi % 12) + 12) % 12;
  return `${NOTE_NAME[pitchClass]}${Math.floor(midi / 12) - 1}`;
}

export function rhythmAlphaTexEvent(event: RhythmEvent, pitched: boolean): string {
  // 不区分音高的练习用一条线的中性谱；中性谱号下单线对应 F4，
  // 所有击拍音都画在线上。符杠、附点、休止和自动排版交给 AlphaTab。
  const body = event.midi === null ? "r" : pitched ? noteName(event.midi) : "F4";
  const duration = durationSpec(event.duration);
  return `${duration.token} ${body}${duration.dot ? " {d}" : ""}`;
}

/**
 * 把一小节的节奏事件转成 AlphaTex。使用与主页谱面相同的 AlphaTab 渲染，
 * 单线节奏谱也是 AlphaTab 的原生能力（\staff{score 1}）。
 */
export function buildRhythmAlphaTex({
  meter,
  events,
  pitched,
}: {
  meter: Meter;
  events: readonly RhythmEvent[];
  pitched: boolean;
}): string {
  const [beats, beatLength] = meter.split("/");
  const emptyBar = durationSpec(barLength(meter));
  const content = events.length
    ? events.map((event) => rhythmAlphaTexEvent(event, pitched)).join(" ")
    : `${emptyBar.token} r${emptyBar.dot ? " {d}" : ""}`;

  return [
    "\\hideDynamics",
    "\\defaultBarNumberDisplay hide",
    "\\singleTrackTrackNamePolicy hidden",
    "\\track",
    `\\staff{score${pitched ? "" : " 1"}}`,
    "\\tuning piano",
    pitched ? "\\clef G2" : "\\clef neutral",
    `\\ts (${beats} ${beatLength})`,
    content,
  ]
    .join("\n")
    .trim();
}

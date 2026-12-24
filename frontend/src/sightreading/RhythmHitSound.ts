import hitSoundUrl from "../assets/rhythm/click.ogg?url";

/** click.ogg 峰值接近 -0.7 dB，压到 0.3（约 -10.5 dB）避免刺耳或盖住自动钢琴。 */
const HIT_SOUND_GAIN = 0.3;

/**
 * PhiPack 的打击音效。每轮开始前解码一次，之后用户命中 tap / hold 时直接
 * 从 AudioBuffer 播放，延迟比每次 fetch 或新建 HTMLAudioElement 稳定。
 */
export class RhythmHitSound {
  private context: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private sources = new Set<AudioBufferSourceNode>();

  async prepare(context: AudioContext) {
    this.context = context;
    const response = await fetch(hitSoundUrl);
    if (!response.ok) throw new Error(`Failed to load hit sound (${response.status})`);
    const data = await response.arrayBuffer();
    this.buffer = await context.decodeAudioData(data);
  }

  play() {
    const context = this.context;
    const buffer = this.buffer;
    if (!context || !buffer) return;
    if (context.state === "suspended") void context.resume();

    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = HIT_SOUND_GAIN;
    source.connect(gain).connect(context.destination);
    source.onended = () => {
      this.sources.delete(source);
      gain.disconnect();
    };
    this.sources.add(source);
    source.start();
  }

  cancelAll() {
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
  }
}

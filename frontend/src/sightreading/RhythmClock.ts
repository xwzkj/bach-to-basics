import type { RhythmOptions, Round } from "./round";

// A private audio clock keeps clicks and the lane in sync. Closing it cancels
// even future clicks without touching the main song's transport.
export class RhythmClock {
  private context: AudioContext;
  private origin: number;

  constructor(round: Round, options: RhythmOptions, context?: AudioContext) {
    this.context = context ?? new AudioContext({ latencyHint: "interactive" });
    this.origin = this.context.currentTime + 0.18;
    void this.context.resume();
    if (!options.click) return;
    const { end, pulse, length } = round;
    const beatsPerBar = Math.round(length / pulse);
    const clicks = Math.round(end / pulse);
    for (let i = 0; i < clicks; i++) {
      this.click(i % beatsPerBar === 0, i * pulse);
    }
  }

  get now() {
    return this.context.currentTime - this.origin;
  }

  private click(accent: boolean, when: number) {
    const at = this.origin + when;
    const osc = this.context.createOscillator();
    const env = this.context.createGain();
    osc.frequency.value = accent ? 1450 : 980;
    osc.type = "square";
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(accent ? 0.09 : 0.05, at + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, at + (accent ? 0.06 : 0.045));
    osc.connect(env).connect(this.context.destination);
    osc.start(at);
    osc.stop(at + 0.07);
  }

  stop() {
    void this.context.close().catch(() => {});
  }
}

import { syncEngine } from "./SyncEngine";

export interface PreviewVoice {
  midi: number;
  handle: (() => void) | null;
}

/**
 * 听音/节奏练习的示范音源：直接使用主页同一套钢琴采样，不触发 MIDI 输入事件。
 * 采样未加载时会先等 AudioEngine.load()。
 */
export class PreviewAudio {
  private voices = new Set<PreviewVoice>();
  private generation = 0;

  async prepare() {
    const generation = this.generation;
    await syncEngine.wakeAudio();
    await syncEngine.audio.load();
    return generation === this.generation;
  }

  play(midi: number, durationMs: number, delayMs = 0, velocity = 88) {
    const handle = syncEngine.audio.previewNote(midi, durationMs / 1000, velocity, delayMs / 1000);
    const voice = { midi, handle };
    this.voices.add(voice);
    if (handle) {
      // Remove the record once the voice's duration has elapsed (the Voice
      // itself already releases; this only keeps the set from growing).
      window.setTimeout(() => this.voices.delete(voice), Math.max(0, delayMs + durationMs) + 50);
    }
    return voice;
  }

  stop(voice: PreviewVoice | null) {
    if (!voice) return;
    try {
      voice.handle?.();
    } catch {
      /* already released */
    }
    this.voices.delete(voice);
  }

  cancelAll() {
    this.generation++;
    for (const voice of this.voices) {
      try {
        voice.handle?.();
      } catch {
        /* already released */
      }
    }
    this.voices.clear();
  }
}

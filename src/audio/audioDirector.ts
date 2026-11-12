// src/audio/audioDirector.ts
// Turns what happens in the game into sound: the cues of every logged event, the music of the room and the
// low-health heartbeat. Reads only; the simulation does not know it exists.
import type { LoggedEvent } from '../telemetry/schema';
import { cuesFor } from '../visual/fx/fxTable';
import type { AudioEngine, MusicMode } from './audioEngine';

const LOW_HP_BELOW = 0.25;
const BEAT_EVERY_MS = 900;

export class AudioDirector {
  private music: MusicMode | null = null;
  private lastBeatMs = -Infinity;
  private stopped = false;

  constructor(
    private readonly engine: AudioEngine,
    private readonly nowMs: () => number = () => performance.now(),
  ) {}

  /** For every logged event, live. */
  handleEvent(e: LoggedEvent): void {
    if (this.stopped) return;
    for (const cue of cuesFor(e)) this.engine.play(cue.id, cue.level);
  }

  /** Once per frame: `hpFraction` is hp / max hp. */
  update(hpFraction: number, inBossRoom: boolean): void {
    if (this.stopped) return;
    const mode: MusicMode = inBossRoom ? 'boss' : 'arena';
    if (mode !== this.music) {
      this.music = mode;
      this.engine.setMusic(mode);
    }
    if (hpFraction > 0 && hpFraction < LOW_HP_BELOW) {
      const now = this.nowMs();
      if (now - this.lastBeatMs >= BEAT_EVERY_MS) {
        this.lastBeatMs = now;
        this.engine.play('low_hp_beat');
      }
    }
  }

  /** Scene shutdown: nothing more from this director. The music is left for the next scene to decide. */
  stop(): void {
    this.stopped = true;
  }
}

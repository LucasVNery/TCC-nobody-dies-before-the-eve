// src/audio/music.ts
// Music player. Stage of Task 6: the engine already owns one, and it is silent; Task 7 gives it the score.
import type { MusicMode } from './audioEngine';

export interface MusicPlayer {
  setMode(mode: MusicMode): void;
  destroy(): void;
}

export function createMusicPlayer(_ctx: AudioContext, _out: AudioNode): MusicPlayer {
  return { setMode() {}, destroy() {} };
}

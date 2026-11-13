// src/scenes/pause/pauseModel.ts
// The pause menu as data: open or closed, which item is selected, what a choice means. Pure.
//
// While it is open the Arena does not advance the simulation at all (no step, no input), so the time spent
// paused never reaches the game or its data.

export type PauseChoice = 'resume' | 'menu';

export interface PauseItem {
  id: PauseChoice;
  label: string;
}

export const PAUSE_ITEMS: readonly PauseItem[] = [
  { id: 'resume', label: 'Continuar' },
  { id: 'menu', label: 'Voltar ao menu' },
];

export class PauseModel {
  private isOpen = false;
  private index = 0;

  get open(): boolean {
    return this.isOpen;
  }

  get selected(): number {
    return this.index;
  }

  /** Esc. Every opening starts on Continuar, so a stray Enter never ends the run. */
  toggle(): void {
    this.isOpen = !this.isOpen;
    this.index = 0;
  }

  move(delta: 1 | -1): void {
    if (!this.isOpen) return;
    const n = PAUSE_ITEMS.length;
    this.index = (this.index + delta + n) % n;
  }

  /** The pointer is over item `i`. */
  select(i: number): void {
    if (this.isOpen && i >= 0 && i < PAUSE_ITEMS.length) this.index = i;
  }

  /**
   * Enter or a click: what the selected item asks for. Continuar closes the pause; Voltar ao menu leaves it open
   * (the frozen arena stays under the loading curtain). Null while closed.
   */
  choose(): PauseChoice | null {
    if (!this.isOpen) return null;
    const choice = PAUSE_ITEMS[this.index].id;
    if (choice === 'resume') this.toggle();
    return choice;
  }
}

import { describe, expect, it } from 'vitest';
import { OPTIONS_STORAGE_KEY, defaultOptions } from '../../visual/fx/options';
import { createOptionsStore } from './optionsStore';

function memoryStorage() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}

describe('options store', () => {
  it('starts from the stored value, or the defaults', () => {
    expect(createOptionsStore(null, false).get()).toEqual(defaultOptions(false));
    const s = memoryStorage();
    s.setItem(OPTIONS_STORAGE_KEY, JSON.stringify({ ...defaultOptions(false), shake: 'off' }));
    expect(createOptionsStore(s, false).get().shake).toBe('off');
  });

  it('set persists and notifies; the returned canceller stops the notifications', () => {
    const s = memoryStorage();
    const store = createOptionsStore(s, false);
    const seen: string[] = [];
    const off = store.onChange((o) => seen.push(o.shake));
    store.set({ ...store.get(), shake: 'reduced' });
    expect(seen).toEqual(['reduced']);
    expect(JSON.parse(s.map.get(OPTIONS_STORAGE_KEY) ?? '{}').shake).toBe('reduced');
    off();
    store.set({ ...store.get(), shake: 'off' });
    expect(seen).toEqual(['reduced']);
    expect(store.get().shake).toBe('off');
  });

  it('hands out copies: mutating a result does not change the state', () => {
    const store = createOptionsStore(null, false);
    const o = store.get();
    o.volume.master = 0;
    o.shake = 'off';
    expect(store.get()).toEqual(defaultOptions(false));
  });

  it('a failing listener does not stop the others', () => {
    const store = createOptionsStore(null, false);
    let reached = false;
    store.onChange(() => { throw new Error('boom'); });
    store.onChange(() => { reached = true; });
    expect(() => store.set(store.get())).not.toThrow();
    expect(reached).toBe(true);
  });
});

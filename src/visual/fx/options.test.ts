import { describe, expect, it } from 'vitest';
import {
  OPTIONS_STORAGE_KEY,
  defaultOptions,
  loadOptions,
  optionsLog,
  parseOptions,
  saveOptions,
  shakeScale,
} from './options';

const DEFAULT = { shake: 'full', flashes: true, volume: { master: 0.8, sfx: 1, music: 0.6 } };

describe('visual options', () => {
  it('defaults to full shake, flashes on and the base volumes', () => {
    expect(defaultOptions(false)).toEqual(DEFAULT);
  });

  it('starts calmer when the browser asks for reduced motion', () => {
    expect(defaultOptions(true)).toEqual({ ...DEFAULT, shake: 'reduced', flashes: false });
  });

  it('falls back to the defaults on a missing or corrupt value', () => {
    expect(parseOptions(null, false)).toEqual(DEFAULT);
    expect(parseOptions('{not json', false)).toEqual(DEFAULT);
    expect(parseOptions('[1,2]', false)).toEqual(DEFAULT);
  });

  it('repairs field by field: invalid falls back, numbers are clamped to 0..1', () => {
    const raw = '{"shake":"banana","flashes":false,"volume":{"master":7,"sfx":-1}}';
    expect(parseOptions(raw, false)).toEqual({ shake: 'full', flashes: false, volume: { master: 1, sfx: 0, music: 0.6 } });
  });

  it('loads the defaults without storage or when the storage throws', () => {
    expect(loadOptions(null, false)).toEqual(DEFAULT);
    const broken = { getItem: () => { throw new Error('denied'); } };
    expect(loadOptions(broken, false)).toEqual(DEFAULT);
  });

  it('round-trips through the storage and never propagates a write failure', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const o = { shake: 'off' as const, flashes: false, volume: { master: 0.3, sfx: 0.5, music: 0 } };
    saveOptions(storage, o);
    expect(map.has(OPTIONS_STORAGE_KEY)).toBe(true);
    expect(loadOptions(storage, false)).toEqual(o);
    expect(() => saveOptions({ setItem: () => { throw new Error('full'); } }, o)).not.toThrow();
    expect(() => saveOptions(null, o)).not.toThrow();
  });

  it('scales the shake by mode', () => {
    expect([shakeScale('off'), shakeScale('reduced'), shakeScale('full')]).toEqual([0, 0.4, 1]);
  });

  it('logs the display condition, with sound off when nothing can be heard', () => {
    expect(optionsLog(defaultOptions(false))).toEqual({ shake: 'full', flashes: true, sound: true });
    expect(optionsLog({ ...defaultOptions(false), volume: { master: 0, sfx: 1, music: 1 } }).sound).toBe(false);
    expect(optionsLog({ ...defaultOptions(false), volume: { master: 1, sfx: 0, music: 0 } }).sound).toBe(false);
    expect(optionsLog({ ...defaultOptions(false), volume: { master: 1, sfx: 0, music: 0.2 } }).sound).toBe(true);
  });
});

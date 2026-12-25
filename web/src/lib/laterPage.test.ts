import { expect, it } from 'vitest';
import { mayReload } from './laterPage';

it('starts over once for a page that did not arrive, not round and round', () => {
  const kept = new Map<string, string>();
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  };
  expect(mayReload(storage, 1_000_000)).toBe(true);
  expect(mayReload(storage, 1_010_000)).toBe(false);
  // The next deploy, some other day, is a new reason.
  expect(mayReload(storage, 9_000_000)).toBe(true);
});

it('does not start over where it could not remember having done so', () => {
  const storage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('private mode');
    },
  };
  expect(mayReload(storage, 1_000_000)).toBe(false);
});

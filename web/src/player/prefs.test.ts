import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_PLAYBACK_PREFS } from '@readport/shared';

vi.mock('../api/client', () => ({ api: vi.fn() }));
import { api } from '../api/client';
import { loadPlayback, setBookSpeed, speedFor, syncPlayback } from './prefs';

const account = {
  ...DEFAULT_PLAYBACK_PREFS,
  skipBack: 30,
  perBook: { b1: { rate: 1.5, at: '2026-01-01T00:00:00.000Z' } },
  updatedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  vi.useFakeTimers();
  vi.mocked(api).mockReset();
});

it('takes the account’s settings on a device that has none of its own', async () => {
  vi.mocked(api).mockResolvedValue({ playback: account });
  const prefs = await syncPlayback();
  expect(prefs.skipBack).toBe(30);
  expect(speedFor(prefs, 'b1')).toBe(1.5);
  expect(loadPlayback()).toEqual(prefs);
  // And has nothing to say back.
  await vi.runAllTimersAsync();
  expect(api).toHaveBeenCalledTimes(1);
});

it('keeps a speed picked while the account’s settings were on their way', async () => {
  let answer: (v: unknown) => void = () => {};
  vi.mocked(api).mockImplementationOnce(() => new Promise((r) => (answer = r)) as never);
  vi.mocked(api).mockResolvedValue({});
  const synced = syncPlayback();
  setBookSpeed('b1', 2);
  answer({ playback: account });
  expect(speedFor(await synced, 'b1')).toBe(2);
  expect(speedFor(loadPlayback(), 'b1')).toBe(2);
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard';

afterEach(() => vi.unstubAllGlobals());

describe('copyText', () => {
  it('hands a link still being made to the clipboard inside the tap', async () => {
    const write = vi.fn(async (items: { data: Record<string, Promise<Blob>> }[]) => {
      expect(await (await items[0]!.data['text/plain']!).text()).toBe('https://x/s/1');
    });
    vi.stubGlobal('navigator', { clipboard: { write, writeText: vi.fn() } });
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(readonly data: Record<string, Promise<Blob>>) {}
      },
    );
    let made!: (url: string) => void;
    const copied = copyText(new Promise<string>((r) => (made = r)));
    // Before the link exists: a write that waits for it would be too late.
    expect(write).toHaveBeenCalledOnce();
    made('https://x/s/1');
    expect(await copied).toBe(true);
  });

  it('says no where there is no clipboard, or no link came', async () => {
    vi.stubGlobal('navigator', {});
    expect(await copyText('a')).toBe(false);
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn() } });
    expect(await copyText(Promise.reject(new Error('no link')))).toBe(false);
  });
});

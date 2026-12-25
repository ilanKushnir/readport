import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * Pages fetched after the app is on screen, instead of making the library
 * wait for the reader, the player and the settings to arrive with it.
 */
const pages: (() => Promise<unknown>)[] = [];

const RELOADED_KEY = 'rp-page-reloaded';

/** Whether to start the app over for a page that did not arrive: once, not round and round. */
export function mayReload(storage: Pick<Storage, 'getItem' | 'setItem'>, now: number): boolean {
  try {
    if (now - Number(storage.getItem(RELOADED_KEY) ?? 0) < 60_000) return false;
    storage.setItem(RELOADED_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as React's own `lazy` has it
export function laterPage<C extends ComponentType<any>>(
  load: () => Promise<C>,
): LazyExoticComponent<C> {
  pages.push(load);
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch (err) {
      // Most likely a newer version was deployed under this one and its files
      // are gone. The app starts over as the version the server has now.
      if (!mayReload(sessionStorage, Date.now())) throw err;
      location.reload();
      return new Promise<never>(() => {});
    }
  });
}

/**
 * Fetch every page there is, quietly. An app on a home screen stays open for
 * weeks, and a page it had not fetched yet would be gone with the next
 * deploy.
 */
export function fetchPages(): void {
  for (const load of pages) load().catch(() => {});
}

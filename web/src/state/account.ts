/**
 * What this page remembers of the account that is signed in: the library's
 * last answers, the week's figures, the browse groups. Each keeper says here
 * how to forget it, and the session forgets them all when the account goes,
 * so the next person to sign in never opens on the last one's books.
 */
const keepers = new Set<() => void>();

export function onAccountGone(forget: () => void): void {
  keepers.add(forget);
}

export function forgetAccount(): void {
  for (const forget of keepers) forget();
}

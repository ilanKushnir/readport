/**
 * Copy text, and say whether it was copied. `navigator.clipboard` is absent
 * on a plain http address, which is how many people open the app at home.
 *
 * Text still on its way is handed over as a promise: Safari only copies
 * inside the tap itself, and by the time the text is here that is over.
 */
export async function copyText(text: string | Promise<string>): Promise<boolean> {
  try {
    if (typeof text === 'string' || typeof ClipboardItem === 'undefined') {
      await navigator.clipboard.writeText(await text);
    } else {
      const blob = text.then((s) => new Blob([s], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    }
    return true;
  } catch {
    return false;
  }
}

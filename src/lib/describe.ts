/** Search-snippet descriptions: 120–160 characters (Bing flags shorter ones; longer ones are cut in results).
    `parts` are sentences already true on the page, most important first: they are added in order until the text
    reaches 120, and a text over 160 is cut on a sentence end, else on a word, with an ellipsis. */
export const DESC_MIN = 120;
export const DESC_MAX = 160;

export function describe(parts: (string | false | null | undefined)[], lang: string): string {
  const sep = lang === 'en' ? ' ' : '';
  let s = '';
  for (const p of parts) {
    if (!p) continue;
    if (s.length >= DESC_MIN) break;
    s = s ? s + sep + p.trim() : p.trim();
  }
  if (s.length <= DESC_MAX) return s;
  const head = s.slice(0, DESC_MAX);
  const end = head.match(lang === 'en' ? /^[\s\S]*[.!?](?=\s|$)/ : /^[\s\S]*[。！？]/)?.[0];
  if (end && end.length >= DESC_MIN) return end;
  const room = s.slice(0, DESC_MAX - 1);
  let at = -1;
  for (const m of room.matchAll(lang === 'en' ? /[\s,;:]+/g : /[，、；：（(\s]/g)) if (m.index! >= DESC_MIN) at = m.index!;
  return (at > 0 ? room.slice(0, at) : room).replace(/[\s,;:，、；：]+$/, '') + '…';
}

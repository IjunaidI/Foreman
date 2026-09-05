/**
 * A ticket title from a message (Plan 12): a message at Review or Shipped
 * becomes a new request, and a request needs a title without asking for
 * one. The first sentence, cut at a word inside sixty characters.
 */
export const TITLE_MAX = 60;

export function titleFrom(text: string): string {
  const first = text.trim().split(/(?<=[.!?])\s|\n/)[0]?.trim() ?? '';
  const flat = first.replace(/\s+/g, ' ');
  if (flat.length <= TITLE_MAX) return flat.replace(/[.!?]$/, '');
  const cut = flat.slice(0, TITLE_MAX);
  const atWord = cut.lastIndexOf(' ');
  return (atWord > TITLE_MAX / 2 ? cut.slice(0, atWord) : cut).replace(/[,;:]$/, '') + '…';
}

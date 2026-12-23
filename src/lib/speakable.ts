/**
 * Turns a Markdown reply into text that sounds right when read aloud. No React Native imports, so this can
 * be tested in Node.
 */

/** Platforms cap one utterance (Android ~4000 characters); longer replies are spoken in pieces. */
export const SPEECH_CHUNK = 3000;

export function speakableText(markdown: string): string {
  let codeBlocks = 0;
  let s = markdown
    // Fenced code: say once that there is code instead of reading it out.
    .replace(/```[\s\S]*?(```|$)/g, () => (codeBlocks++ === 0 ? '\n(The code is in the chat.)\n' : '\n'))
    // Tables: keep the cell text, drop the rules and pipes.
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}[-:| \t]*$/gm, '')
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row: string) => row.split('|').map((c) => c.trim()).filter(Boolean).join(', '))
    // Images go, links keep their words, bare addresses become "a link".
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    // Inline code, emphasis, headings, quotes, list markers.
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '');
  s = s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/[.!?:;,)]$/.test(l) ? l : `${l}.`))
    .join(' ');
  return s.replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ',').trim();
}

/** Splits text at sentence ends into pieces no longer than `max`. */
export function speechChunks(text: string, max = SPEECH_CHUNK): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = Math.max(window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '));
    const at = cut > max / 3 ? cut + 1 : window.lastIndexOf(' ') > 0 ? window.lastIndexOf(' ') : max;
    chunks.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

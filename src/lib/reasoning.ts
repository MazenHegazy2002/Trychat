/**
 * Splits a model's thinking from its answer. Reasoning models either send thinking in a separate field
 * (`reasoning_content` / `reasoning`, handled in api.ts) or wrap it in <think>…</think> at the start of the
 * text. No React Native imports, so this can be tested in Node.
 */

const OPEN = '<think>';
const CLOSE = '</think>';

export function splitThinking(raw: string): { thinking: string; text: string } {
  const start = raw.trimStart();
  // Still streaming the opening tag: show nothing yet rather than "<thi".
  if (start && start.length < OPEN.length && OPEN.startsWith(start)) return { thinking: '', text: '' };
  if (start.startsWith(OPEN)) {
    const body = start.slice(OPEN.length);
    const end = body.indexOf(CLOSE);
    if (end < 0) return { thinking: body.trim(), text: '' };
    return { thinking: body.slice(0, end).trim(), text: body.slice(end + CLOSE.length).trimStart() };
  }
  return { thinking: '', text: raw };
}

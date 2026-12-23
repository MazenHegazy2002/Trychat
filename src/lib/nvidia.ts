/**
 * NVIDIA's hosted models (build.nvidia.com), used as a second provider next to the main server.
 * No React Native imports here, so the request rules can be tested in Node.
 *
 * A chat's model id picks the provider: ids that start with `nvidia:` go to NVIDIA with the NVIDIA key,
 * everything else goes to the main server. `nvidia:` on its own means "the NVIDIA model chosen in
 * Settings", so changing that one setting moves every chat that uses it.
 */

export const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';

/** The model used when Settings has none. Change it here (or in Settings → NVIDIA) to switch models. */
export const NVIDIA_DEFAULT_MODEL = 'nvidia/llama-3.1-nemotron-ultra-253b-v1';

export const NVIDIA_PREFIX = 'nvidia:';

/** The model-picker entry that follows Settings → NVIDIA → Model. */
export const NVIDIA_CHOICE = NVIDIA_PREFIX;

/** Reasoning models write long answers; NVIDIA's default output limit cuts them off. */
export const NVIDIA_MAX_TOKENS = 8192;

export interface NvidiaPrefs {
  nvidiaModel?: string;
  nvidiaThinking?: boolean;
}

export function isNvidiaModel(model: string | undefined): boolean {
  return !!model && model.startsWith(NVIDIA_PREFIX);
}

/** The id NVIDIA's API expects, e.g. `nvidia/llama-3.1-nemotron-ultra-253b-v1`. */
export function nvidiaModelId(model: string, prefs: NvidiaPrefs): string {
  const rest = model.slice(NVIDIA_PREFIX.length).trim();
  return rest || prefs.nvidiaModel?.trim() || NVIDIA_DEFAULT_MODEL;
}

/** What to show for a model id in the chat header and the model picker. */
export function modelLabel(model: string, prefs: NvidiaPrefs): string {
  if (!isNvidiaModel(model)) return model;
  return `NVIDIA · ${nvidiaModelId(model, prefs).replace(/^nvidia\//, '')}`;
}

/** Llama-based Nemotron models switch reasoning with a system line ("detailed thinking on/off"). */
function usesThinkingLine(modelId: string): boolean {
  return /llama-3[._]\d+-nemotron/i.test(modelId);
}

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
interface Message {
  role: string;
  content: string | Part[];
}

/**
 * Adjusts an OpenAI-style request for NVIDIA: turns reasoning on or off the way the model expects, and
 * swaps photos for a short note (Nemotron reads text only, and NVIDIA rejects image parts for it).
 */
export function nvidiaRequest<M extends Message>(
  modelId: string,
  messages: M[],
  thinking: boolean,
): { messages: M[]; extra: Record<string, unknown> } {
  let out = messages.map((m) => {
    if (typeof m.content === 'string') return m;
    const text = m.content
      .map((p) => (p.type === 'text' ? p.text : '[A photo was attached here, but this model can only read text.]'))
      .join('\n\n');
    return { ...m, content: text };
  });

  const extra: Record<string, unknown> = { max_tokens: NVIDIA_MAX_TOKENS };
  if (usesThinkingLine(modelId)) {
    const line = `detailed thinking ${thinking ? 'on' : 'off'}`;
    const i = out.findIndex((m) => m.role === 'system');
    if (i >= 0) out = out.map((m, j) => (j === i ? { ...m, content: `${line}\n\n${m.content as string}` } : m));
    else out = [{ role: 'system', content: line } as M, ...out];
  } else if (/nemotron/i.test(modelId)) {
    extra.chat_template_kwargs = { enable_thinking: thinking };
  }
  return { messages: out, extra };
}

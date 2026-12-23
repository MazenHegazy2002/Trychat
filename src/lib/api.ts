import { fetch } from 'expo/fetch';

import { NVIDIA_BASE_URL, isNvidiaModel, nvidiaModelId, nvidiaRequest } from './nvidia';
import { splitThinking } from './reasoning';
import type { Role, Settings } from './types';

/**
 * Client for an OpenAI-compatible server (`/models`, `/chat/completions`). Model ids that start with
 * `nvidia:` go to NVIDIA's API with the NVIDIA key instead of the main server (see nvidia.ts).
 */

export type ApiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ApiMessage {
  role: Role;
  /** Plain text, or text + images in the OpenAI vision format. */
  content: string | ApiContentPart[];
}

interface Target {
  baseUrl: string;
  apiKey: string;
}

function endpoint(target: Target, path: string): string {
  return target.baseUrl.replace(/\/+$/, '') + path;
}

function headers(target: Target): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (target.apiKey) h.Authorization = `Bearer ${target.apiKey}`;
  return h;
}

/** NVIDIA's API, with the key from Settings → NVIDIA. */
export function nvidiaTarget(settings: Pick<Settings, 'nvidiaApiKey'>): Target {
  return { baseUrl: NVIDIA_BASE_URL, apiKey: settings.nvidiaApiKey };
}

async function errorFrom(res: { status: number; text(): Promise<string> }): Promise<Error> {
  const body = await res.text().catch(() => '');
  let message = body;
  try {
    const json = JSON.parse(body);
    message = json?.error?.message ?? json?.message ?? body;
  } catch {
    // not JSON; keep raw body
  }
  return new Error(`HTTP ${res.status}${message ? `: ${message.slice(0, 500)}` : ''}`);
}

/** Model ids the server offers. Pass `nvidiaTarget(settings)` to list NVIDIA's. */
export async function listModels(target: Target): Promise<string[]> {
  const res = await fetch(endpoint(target, '/models'), { headers: headers(target) });
  if (!res.ok) throw await errorFrom(res);
  const json = await res.json();
  const items: { id: string }[] = Array.isArray(json) ? json : (json.data ?? json.models ?? []);
  return items.map((m) => (typeof m === 'string' ? m : m.id)).filter(Boolean).sort();
}

export interface ChatOptions {
  settings: Settings;
  model: string;
  messages: ApiMessage[];
  signal?: AbortSignal;
  /** Called with the full answer text accumulated so far (thinking left out). */
  onText: (text: string) => void;
  /** Called with the model's thinking so far, for models that show it. */
  onThinking?: (thinking: string) => void;
}

/**
 * Sends a chat completion, streaming tokens when enabled. Resolves with the final answer text; the model's
 * thinking (a `reasoning_content` field or a leading <think>…</think>) goes to onThinking, never into the text.
 */
export async function chat({ settings, model, messages, signal, onText, onThinking }: ChatOptions): Promise<string> {
  let target: Target = settings;
  let body: Record<string, unknown> = { model, messages, temperature: settings.temperature, stream: settings.stream };
  if (isNvidiaModel(model)) {
    if (!settings.nvidiaApiKey) throw new Error('Add your NVIDIA API key in Settings → NVIDIA to use this model.');
    const id = nvidiaModelId(model, settings);
    const req = nvidiaRequest(id, messages, settings.nvidiaThinking);
    target = nvidiaTarget(settings);
    body = { ...body, ...req.extra, model: id, messages: req.messages };
  }

  const res = await fetch(endpoint(target, '/chat/completions'), {
    method: 'POST',
    headers: headers(target),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await errorFrom(res);

  const contentType = res.headers.get('content-type') ?? '';
  const isStream = settings.stream && res.body && !contentType.includes('application/json');

  let raw = '';
  let fieldThinking = '';
  let shownThinking = '';
  let text = '';
  const publish = () => {
    const split = splitThinking(raw);
    const thinking = [fieldThinking.trim(), split.thinking].filter(Boolean).join('\n\n');
    if (thinking !== shownThinking) {
      shownThinking = thinking;
      onThinking?.(thinking);
    }
    if (split.text !== text) {
      text = split.text;
      onText(text);
    }
  };

  if (!isStream) {
    const json = await res.json();
    const message = json?.choices?.[0]?.message;
    raw = message?.content ?? '';
    fieldThinking = message?.reasoning_content ?? message?.reasoning ?? '';
    publish();
    if (!raw) onText('');
    return text;
  }

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    try {
      const json = JSON.parse(data);
      if (json.error) throw new Error(json.error.message ?? String(json.error));
      const choice = json.choices?.[0];
      const delta: string | undefined = choice?.delta?.content ?? choice?.message?.content;
      const thought: string | undefined = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
      if (delta || thought) {
        if (delta) raw += delta;
        if (thought) fieldThinking += thought;
        publish();
      }
    } catch (e) {
      if (e instanceof SyntaxError) return; // partial or non-JSON keep-alive line
      throw e;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(handleLine);
  }
  if (buffer) handleLine(buffer);
  return text;
}

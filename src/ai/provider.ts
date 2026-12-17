// ─── Language models: the provider interface ─────────────────────────────────
// Anything that can turn a prompt into JSON text can stand behind this. The one
// implementation here speaks the chat format that llama.cpp's server, Ollama, LM
// Studio and most hosted services share, so the game is tied to none of them.
// Nothing needs an account or a payment: the default address is this computer.

export interface ChatRequest {
  system: string;
  user: string;
  schema: object; // JSON Schema for the answer
  maxTokens: number;
  temperature: number;
}
export interface ChatReply { text: string; inTokens: number; outTokens: number }
export interface Provider {
  readonly name: string;
  complete(req: ChatRequest, signal: AbortSignal): Promise<ChatReply>;
  /** Is it there, and which model answers? Throws if it cannot be reached. */
  probe(signal: AbortSignal): Promise<string>;
}

export const DEFAULT_URL = 'http://127.0.0.1:8127/v1';

/** A usable base address, or undefined. Only plain http(s) addresses without credentials in them. */
export function cleanUrl(s: string): string | undefined {
  try {
    const u = new URL(s.trim());
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return undefined;
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch { return undefined; }
}
/** Does this address stay on this computer? */
export const isLocal = (url: string) => { try { return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(new URL(url).hostname); } catch { return false; } };

export class OpenAICompatible implements Provider {
  readonly name: string;
  constructor(private url: string, private model = '', private fetcher: typeof fetch = (...a) => fetch(...a)) { this.name = model || url; }

  async probe(signal: AbortSignal): Promise<string> {
    const r = await this.fetcher(`${this.url}/models`, { signal, credentials: 'omit' });
    if (!r.ok) throw new Error(`The server answered ${r.status}`);
    const d = (await r.json()) as { data?: { id?: unknown }[] };
    const ids = (d.data ?? []).map((x) => x.id).filter((x): x is string => typeof x === 'string');
    if (this.model && ids.length && !ids.includes(this.model)) throw new Error(`The server has no model called ${this.model}`);
    this.model ||= ids[0] ?? '';
    return this.model || 'unnamed model';
  }

  async complete(q: ChatRequest, signal: AbortSignal): Promise<ChatReply> {
    const r = await this.fetcher(`${this.url}/chat/completions`, {
      method: 'POST', signal, credentials: 'omit', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...(this.model ? { model: this.model } : {}),
        messages: [{ role: 'system', content: q.system }, { role: 'user', content: q.user }],
        max_tokens: q.maxTokens, temperature: q.temperature, stream: false, cache_prompt: true,
        // the answer must fit this shape; servers that know how constrain the model to it
        response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: q.schema } },
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
    if (!r.ok) throw new Error(`The server answered ${r.status}`);
    const d = (await r.json()) as { choices?: { message?: { content?: unknown } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const text = d.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new Error('The server sent no answer');
    return { text, inTokens: d.usage?.prompt_tokens ?? 0, outTokens: d.usage?.completion_tokens ?? 0 };
  }
}

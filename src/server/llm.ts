import type { LlmSettings } from '../shared/types';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmTestResult {
  ok: boolean;
  /** Short, plain-English outcome for the Settings page. */
  message: string;
  models?: string[];
  sample?: string;
  seconds?: number;
}

function cleanBase(url: string): string {
  return String(url || '').trim().replace(/\/+$/, '');
}

/** Thinking models (for example qwen3) are told not to write out their reasoning: faster and tidier output. */
function wantsNoThinking(model: string): boolean {
  return /qwen3|deepseek-r1|gpt-oss/i.test(model);
}

async function fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

/** One non-streaming chat call to a local Ollama server. Throws on any failure. */
export async function ollamaChat(
  cfg: Pick<LlmSettings, 'baseUrl' | 'model' | 'timeoutSeconds'>,
  messages: ChatMessage[],
  opts: { json?: boolean; temperature?: number; maxTokens?: number } = {}
): Promise<string> {
  const payload: Record<string, unknown> = {
    model: cfg.model,
    messages,
    stream: false,
    options: {
      temperature: opts.temperature ?? 0.2,
      num_predict: opts.maxTokens ?? 700,
      num_ctx: 4096,
    },
  };
  if (opts.json) payload.format = 'json';
  if (wantsNoThinking(cfg.model)) payload.think = false;

  const { status, body } = await fetchJson(
    `${cleanBase(cfg.baseUrl)}/api/chat`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
    Math.max(10, cfg.timeoutSeconds) * 1000
  );
  const obj = (body && typeof body === 'object' ? body : {}) as { message?: { content?: string }; error?: string };
  if (status < 200 || status >= 300) {
    throw new Error(obj.error || `Ollama returned HTTP ${status}`);
  }
  const text = String(obj.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!text) throw new Error('Ollama returned an empty answer');
  return text;
}

/** Checks the server answers, the model is downloaded, and a tiny question gets a sensible reply. */
export async function testOllama(cfg: Pick<LlmSettings, 'baseUrl' | 'model' | 'timeoutSeconds'>): Promise<LlmTestResult> {
  const base = cleanBase(cfg.baseUrl);
  if (!/^https?:\/\//i.test(base)) {
    return { ok: false, message: 'The address must start with http:// or https://' };
  }

  let models: string[] = [];
  try {
    const { status, body } = await fetchJson(`${base}/api/tags`, { method: 'GET' }, 8000);
    if (status !== 200) return { ok: false, message: `Ollama answered with HTTP ${status}. Check the address.` };
    const list = (body as { models?: Array<{ name?: string }> } | null)?.models;
    models = Array.isArray(list) ? list.map((m) => String(m.name || '')).filter(Boolean) : [];
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message:
        `Could not reach Ollama at ${base} (${detail}). Make sure Ollama is running and the external drive is plugged in. ` +
        'From inside Docker the address is usually http://host.docker.internal:11434.',
    };
  }

  const wanted = cfg.model.trim();
  const has = models.some((m) => m === wanted || m === `${wanted}:latest` || m.split(':')[0] === wanted);
  if (!has) {
    return {
      ok: false,
      models,
      message: models.length
        ? `Ollama is running but "${wanted}" is not downloaded. Installed: ${models.join(', ')}.`
        : `Ollama is running but has no models yet. Run: ollama pull ${wanted}`,
    };
  }

  const started = Date.now();
  try {
    const sample = await ollamaChat(
      { ...cfg, timeoutSeconds: Math.max(cfg.timeoutSeconds, 90) },
      [{ role: 'user', content: 'Reply with the single word: ready' }],
      { maxTokens: 20, temperature: 0 }
    );
    const seconds = Math.round((Date.now() - started) / 100) / 10;
    return { ok: true, models, sample: sample.slice(0, 80), seconds, message: `Connected. ${wanted} answered in ${seconds} seconds.` };
  } catch (err) {
    return {
      ok: false,
      models,
      message: `Ollama is reachable but the model did not answer: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

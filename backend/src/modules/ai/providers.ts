import { AppError } from '../../core/errors.js';
import type { Runtime } from '../integrations/integrations.service.js';

/**
 * AI providers other than Anthropic that accept the OpenAI chat format. (Claude is
 * called through Anthropic's own SDK in ai.service.ts.) "limit" is the name each
 * one uses for the longest answer.
 */
export const OPENAI_STYLE = {
  openai: { base: 'https://api.openai.com/v1', limit: 'max_completion_tokens' },
  groq: { base: 'https://api.groq.com/openai/v1', limit: 'max_completion_tokens' },
  gemini: { base: 'https://generativelanguage.googleapis.com/v1beta/openai', limit: 'max_tokens' },
  mistral: { base: 'https://api.mistral.ai/v1', limit: 'max_tokens' },
  openrouter: { base: 'https://openrouter.ai/api/v1', limit: 'max_tokens' },
  deepseek: { base: 'https://api.deepseek.com', limit: 'max_tokens' },
  custom: { base: '', limit: 'max_tokens' },
} as const;

export type OpenAiStyle = keyof typeof OPENAI_STYLE;

export async function chat(rc: Runtime, system: string, user: string, maxTokens = 4000): Promise<string> {
  const provider = OPENAI_STYLE[rc.AI_PROVIDER as OpenAiStyle];
  const base = (rc.AI_PROVIDER === 'custom' ? rc.keys['ai.custom_url'] : provider?.base)?.replace(/\/$/, '');
  if (!provider || !base || !rc.AI_MODEL) throw new AppError(503, 'AI_NOT_CONFIGURED', 'The AI provider is not fully set up.');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${rc.AI_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: rc.AI_MODEL, [provider.limit]: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null);
  if (!res) throw new AppError(502, 'AI_ERROR', 'The AI service could not be reached. Please try again.');
  if (res.status === 401 || res.status === 403) throw new AppError(502, 'AI_KEY_REJECTED', 'The AI service rejected the API key. Ask the platform administrator to check it.');
  if (res.status === 404) throw new AppError(502, 'AI_MODEL_UNAVAILABLE', 'The selected AI model is not available for this key.');
  if (res.status === 429) throw new AppError(429, 'AI_BUSY', 'The AI service is busy. Please try again in a minute.');
  if (!res.ok) throw new AppError(502, 'AI_ERROR', `The AI service answered with HTTP ${res.status}.`);
  const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string }; finish_reason?: string }[] } | null;
  const choice = body?.choices?.[0];
  if (choice?.finish_reason === 'content_filter') throw new AppError(422, 'AI_DECLINED', 'The AI declined to write this. Please word it differently.');
  const text = choice?.message?.content?.trim();
  if (!text) throw new AppError(502, 'AI_ERROR', 'No answer came back. Please try again.');
  return text;
}

/** The JSON object in an answer, also when it is wrapped in a code block or a sentence. */
export function jsonFrom<T>(text: string): T {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    throw new AppError(502, 'AI_ERROR', 'The AI answer could not be read. Please try again.');
  }
}

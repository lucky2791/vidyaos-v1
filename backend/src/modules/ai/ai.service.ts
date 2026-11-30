import Anthropic from '@anthropic-ai/sdk';
import { AppError } from '../../core/errors.js';
import type { Runtime } from '../integrations/integrations.service.js';
import { chat, jsonFrom } from './providers.js';

// authToken: null keeps a token in the server environment from being sent along with the saved key.
const clientFor = (rc: Runtime) => new Anthropic({ apiKey: rc.AI_API_KEY, authToken: null, timeout: 60_000, maxRetries: 1 });

function readable(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return new AppError(502, 'AI_KEY_REJECTED', 'The AI service rejected the API key. Ask the platform administrator to check it.');
  if (err instanceof Anthropic.NotFoundError) return new AppError(502, 'AI_MODEL_UNAVAILABLE', 'The selected AI model is not available for this key.');
  if (err instanceof Anthropic.RateLimitError) return new AppError(429, 'AI_BUSY', 'The AI service is busy. Please try again in a minute.');
  return new AppError(502, 'AI_ERROR', 'The AI service could not be reached. Please try again.');
}

/** Looks the model up: proves the key works without spending tokens. */
export async function checkAiKey(rc: Runtime) {
  // Other providers: one tiny request proves the key and the model name.
  if (rc.AI_PROVIDER !== 'anthropic') { await chat(rc, 'Reply with the single word OK.', 'OK?', 200); return; }
  try {
    await clientFor(rc).models.retrieve(rc.AI_MODEL);
  } catch (err) {
    throw readable(err);
  }
}

const LANGUAGE = { english: 'English', hindi: 'Hindi (Devanagari script)', both: 'English first, then the same message in Hindi (Devanagari script)' };

const CIRCULAR_RULES =
  'You write circulars that an Indian school sends to parents and staff. A staff member reads and edits your draft before publishing it. ' +
  'Write plain text without Markdown, polite and short. The title is at most 100 characters. ' +
  'Use only the facts given. Where a needed fact such as a date, time, place or amount is missing, write it as [date], [time] and so on, so the writer can fill it in.';

const ASK_RULES =
  'You are Vidya, an assistant for the staff who run an Indian school. Answer from the school summary given in the message. ' +
  'It holds class-wise totals only, with amounts in rupees. If it cannot answer the question, say what is missing and which VidyaOS screen to check. ' +
  'Never invent figures or names. Reply in the language of the question (English, Hindi or Hinglish), in plain text without Markdown, in at most 150 words.';

/** A circular draft for a person to check and edit. Only the school name and the typed instruction are sent. */
export async function draftCircular(rc: Runtime, input: { schoolName: string; instruction: string; language: keyof typeof LANGUAGE }) {
  const system = CIRCULAR_RULES;
  const user = `School: ${input.schoolName}\nLanguage: ${LANGUAGE[input.language]}\n\nWhat the circular should say:\n${input.instruction}`;
  if (rc.AI_PROVIDER !== 'anthropic') {
    const draft = jsonFrom<{ title?: string; body?: string }>(await chat(rc, `${system} Reply with only a JSON object with the keys "title" and "body".`, user));
    if (!draft.title || !draft.body) throw new AppError(502, 'AI_ERROR', 'The AI answer could not be read. Please try again.');
    return { title: String(draft.title).slice(0, 140), body: String(draft.body).slice(0, 10_000) };
  }
  const haiku = rc.AI_MODEL.startsWith('claude-haiku');
  try {
    const response = await clientFor(rc).beta.messages.create({
      model: rc.AI_MODEL,
      max_tokens: 16000,
      // A safety decline is retried on a fallback model by the API itself (not offered for Haiku).
      ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'], additionalProperties: false },
        },
      },
      system,
      messages: [{ role: 'user', content: user }],
    });
    if (response.stop_reason === 'refusal') throw new AppError(422, 'AI_DECLINED', 'The AI declined to write this. Please word it differently or write it yourself.');
    if (response.stop_reason === 'max_tokens') throw new AppError(502, 'AI_ERROR', 'The draft was cut off. Please ask for something shorter.');
    const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const draft = JSON.parse(text) as { title: string; body: string };
    return { title: draft.title.slice(0, 140), body: draft.body.slice(0, 10_000) };
  } catch (err) {
    throw readable(err);
  }
}

/** "Ask Vidya": answers a staff member's question from class-wise totals only (see summary.ts). */
export async function answerQuestion(rc: Runtime, input: { question: string; summary: unknown }) {
  const user = `School summary (JSON):\n${JSON.stringify(input.summary)}\n\nQuestion: ${input.question}`;
  if (rc.AI_PROVIDER !== 'anthropic') return (await chat(rc, ASK_RULES, user, 2000)).slice(0, 6000);
  const haiku = rc.AI_MODEL.startsWith('claude-haiku');
  try {
    const response = await clientFor(rc).beta.messages.create({
      model: rc.AI_MODEL,
      max_tokens: 16000,
      ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      output_config: { effort: 'low' },
      system: ASK_RULES,
      messages: [{ role: 'user', content: user }],
    });
    if (response.stop_reason === 'refusal') throw new AppError(422, 'AI_DECLINED', 'The AI declined to answer this. Please word it differently.');
    const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    if (!text) throw new AppError(502, 'AI_ERROR', 'No answer came back. Please try again.');
    return text.slice(0, 6000);
  } catch (err) {
    throw readable(err);
  }
}

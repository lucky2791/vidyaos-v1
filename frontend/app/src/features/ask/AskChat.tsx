import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Send, Sparkles } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Alert, Button, Empty, SkeletonList, Textarea, errorMessage } from '@/ui';

const IDEAS = ['What needs my attention this week?', 'Which class has the lowest attendance?', 'Which class has the most pending fees?'];

interface Chat { owner: string; messages: { q: string; a: string | null }[]; error: string | null }

/** The conversation is shared by the side panel and the full page, and kept while the person moves between screens. */
let chat: Chat = { owner: '', messages: [], error: null };
const listeners = new Set<() => void>();
const put = (next: Chat) => { chat = next; listeners.forEach((fn) => fn()); };
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function AskChat() {
  const { me } = useAuth();
  const owner = `${me?.school?.id ?? ''}:${me?.user.id ?? ''}`;
  const qc = useQueryClient();
  const status = useApi<{ enabled: boolean; remaining: number }>(['ai', 'status'], '/ai/status', undefined, { staleTime: 0 });
  const state = useSyncExternalStore(subscribe, () => chat);
  const messages = state.owner === owner ? state.messages : [];
  const error = state.owner === owner ? state.error : null;
  const busy = messages.some((m) => m.a === null);
  const [question, setQuestion] = useState('');
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length, busy]);

  const ask = async (text: string) => {
    if (busy || text.length < 5) return;
    const before = messages;
    put({ owner, messages: [...before, { q: text, a: null }], error: null });
    setQuestion('');
    try {
      const r = await api<{ answer: string }>('/ai/ask', { body: { question: text } });
      if (chat.owner === owner) put({ owner, messages: [...before, { q: text, a: r.answer }], error: null });
    } catch (e) {
      if (chat.owner === owner) put({ owner, messages: before, error: errorMessage(e) });
      setQuestion(text);
    }
    void qc.invalidateQueries({ queryKey: ['ai'] });
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void ask(question.trim()); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(question.trim()); }
  };

  if (!status.data) return <div className="ask-chat">{status.error ? <Alert tone="bad">{errorMessage(status.error)}</Alert> : <SkeletonList rows={2} />}</div>;
  if (!status.data.enabled) return <div className="ask-chat"><Empty icon={<Sparkles />} title="AI is not set up">The platform administrator can add the AI key under Integrations.</Empty></div>;
  const none = status.data.remaining === 0;

  return (
    <div className="ask-chat">
      <div className="ask-log" aria-live="polite">
        {messages.length === 0 && (
          <div className="ask-start">
            <Sparkles />
            <p className="small muted">Ask about attendance, fees and results. English, Hindi or Hinglish.</p>
            {IDEAS.map((i) => <button key={i} type="button" className="ask-idea" disabled={busy || none} onClick={() => ask(i)}>{i}</button>)}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className="col gap-8">
            <div className="ask-msg me">{m.q}</div>
            <div className="ask-msg">{m.a ?? 'Thinking…'}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {error && <Alert tone="bad">{error}</Alert>}
      <form className="ask-form" onSubmit={submit}>
        <Textarea rows={2} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={onKey} placeholder="Type your question" aria-label="Your question" />
        <Button type="submit" variant="primary" iconOnly icon={<Send />} aria-label="Send" loading={busy} disabled={question.trim().length < 5 || none} />
      </form>
      <div className="tiny muted">
        {status.data.remaining} left this month · Each question is answered on its own. Only class-wise totals and your question go to the AI service; do not type names or phone numbers. AI can be wrong.
      </div>
    </div>
  );
}

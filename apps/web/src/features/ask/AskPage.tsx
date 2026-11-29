import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Button, Card, Empty, Field, SkeletonList, Textarea, errorMessage } from '@/ui';
import { Page } from '@/layout/Shell';

const IDEAS = ['What needs my attention this week?', 'Which class has the lowest attendance?', 'Which class has the most pending fees?'];

export default function AskPage() {
  const qc = useQueryClient();
  const status = useApi<{ enabled: boolean; remaining: number }>(['ai', 'status'], '/ai/status', undefined, { staleTime: 0 });
  const [question, setQuestion] = useState('');
  const [chat, setChat] = useState<{ q: string; a: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ask = async (text: string) => {
    setBusy(true); setErr(null);
    try {
      const r = await api<{ answer: string }>('/ai/ask', { body: { question: text } });
      setChat((c) => [{ q: text, a: r.answer }, ...c]);
      setQuestion('');
    } catch (e) { setErr(errorMessage(e)); }
    void qc.invalidateQueries({ queryKey: ['ai'] });
    setBusy(false);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void ask(question.trim()); };

  return (
    <Page title="Ask Vidya" sub="Questions about attendance, fees and results">
      <div className="col gap-12" style={{ maxWidth: 720 }}>
        {!status.data ? (status.error ? <Alert tone="bad">{errorMessage(status.error)}</Alert> : <SkeletonList rows={2} />)
          : !status.data.enabled ? <Card pad={false}><Empty icon={<Sparkles />} title="AI is not set up">The platform administrator can add the AI key under Integrations.</Empty></Card>
          : (
            <Card>
              <form className="col gap-12" onSubmit={submit}>
                {err && <Alert tone="bad">{err}</Alert>}
                <Field label="Your question" htmlFor="ask-q" hint="Only class-wise totals and your question are sent to the AI service. Do not type names or phone numbers.">
                  <Textarea id="ask-q" rows={2} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="English, Hindi or Hinglish" />
                </Field>
                <div className="row-wrap">
                  {IDEAS.map((i) => <Button key={i} size="sm" variant="ghost" disabled={busy || status.data.remaining === 0} onClick={() => ask(i)}>{i}</Button>)}
                </div>
                <div className="row-wrap">
                  <Button type="submit" variant="primary" icon={<Sparkles />} loading={busy} disabled={question.trim().length < 5 || status.data.remaining === 0}>Ask</Button>
                  <span className="tiny muted">{status.data.remaining} left this month · AI can be wrong, so check figures before acting</span>
                </div>
              </form>
            </Card>
          )}
        {chat.map((m, i) => (
          <Card key={chat.length - i} title={m.q}>
            <div style={{ whiteSpace: 'pre-wrap' }}>{m.a}</div>
          </Card>
        ))}
      </div>
    </Page>
  );
}

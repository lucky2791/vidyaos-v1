import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Button, Field, Select, Textarea, errorMessage } from '@/ui';

/** "Write with AI" box of the circular form. Hidden until the platform has an AI key. */
export function AiDraft({ onDraft }: { onDraft: (d: { title: string; body: string }) => void }) {
  const qc = useQueryClient();
  const status = useApi<{ enabled: boolean; remaining: number }>(['ai', 'status'], '/ai/status', undefined, { staleTime: 0 });
  const [instruction, setInstruction] = useState('');
  const [language, setLanguage] = useState('english');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!status.data?.enabled) return null;

  const write = async () => {
    setBusy(true); setErr(null);
    try {
      const d = await api<{ title: string; body: string }>('/ai/circular-draft', { body: { instruction, language } });
      onDraft({ title: d.title, body: d.body });
    } catch (e) { setErr(errorMessage(e)); }
    void qc.invalidateQueries({ queryKey: ['ai'] });
    setBusy(false);
  };

  return (
    <div className="card card-pad col gap-12">
      {err && <Alert tone="bad">{err}</Alert>}
      <Field label="Write with AI (optional)" htmlFor="ai-ins" hint="Say what to announce. Do not type student names or other personal details.">
        <Textarea id="ai-ins" rows={2} maxLength={800} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. School closed on Friday for heavy rain" />
      </Field>
      <div className="row-wrap">
        <div style={{ minWidth: 150 }}>
          <Select aria-label="Draft language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="english">English</option><option value="hindi">Hindi</option><option value="both">English and Hindi</option>
          </Select>
        </div>
        <Button icon={<Sparkles />} loading={busy} disabled={instruction.trim().length < 5 || status.data.remaining === 0} onClick={write}>Draft</Button>
        <span className="tiny muted">{status.data.remaining} left this month · check the draft before publishing</span>
      </div>
    </div>
  );
}

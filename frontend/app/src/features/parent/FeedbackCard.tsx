import { useState } from 'react';
import { Star } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Select, Textarea, useToast } from '@/ui';

const AREAS = [
  { value: 'teaching', label: 'Teaching' }, { value: 'communication', label: 'Communication' }, { value: 'transport', label: 'Transport' },
  { value: 'canteen', label: 'Canteen' }, { value: 'safety', label: 'Safety' }, { value: 'fees', label: 'Fees' }, { value: 'other', label: 'Something else' },
];

/** A short way for parents to tell the school how things are going. */
export function FeedbackCard() {
  const toast = useToast();
  const [category, setCategory] = useState('teaching');
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!rating) return;
    setBusy(true);
    try {
      await api('/parent/feedback', { body: { category, rating, body } });
      toast.ok('Thank you. The school leadership reads this.');
      setRating(0); setBody('');
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <Card title="How are we doing?">
      <div className="col gap-8">
        <Select aria-label="Area" value={category} onChange={(e) => setCategory(e.target.value)}>{AREAS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select>
        <div className="row" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} of 5`} className="btn btn-ghost btn-sm" onClick={() => setRating(n)}>
              <Star fill={n <= rating ? 'currentColor' : 'none'} />
            </button>
          ))}
        </div>
        <Textarea rows={2} placeholder="Anything to add? (optional)" aria-label="Comment" value={body} onChange={(e) => setBody(e.target.value)} />
        <Button variant="primary" disabled={!rating} loading={busy} onClick={send}>Send</Button>
      </div>
    </Card>
  );
}

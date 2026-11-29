'use client';
import { Plus, Search } from 'lucide-react';
import { useState } from 'react';

export interface QA { q: string; a: string }

/** Searchable questions. Every answer is in the page, so it can be read and indexed. */
export function FaqList({ items }: { items: QA[] }) {
  const [term, setTerm] = useState('');
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (f: QA) => words.every((w) => `${f.q} ${f.a}`.toLowerCase().includes(w));
  const found = items.filter(match).length;
  return (
    <div>
      {items.length > 5 && (
        <label className="mb-4 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 shadow-sm focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/15">
          <Search className="h-5 w-5 flex-none text-slate-400" aria-hidden />
          <input aria-label="Search the questions" placeholder="Search, e.g. offline" value={term} onChange={(e) => setTerm(e.target.value)} className="w-full min-w-0 bg-transparent py-3.5 text-base text-navy outline-none" />
        </label>
      )}
      <p className="sr-only" role="status">{words.length ? `${found} questions found` : ''}</p>
      <div className="grid gap-3">
        {items.map((f, i) => (
          <details key={f.q} name="faq" hidden={!match(f)} open={i === 0 && !words.length ? true : undefined} className="faq group">
            <summary>
              <span className="num">{String(i + 1).padStart(2, '0')}</span>
              <span className="flex-1">{f.q}</span>
              <span className="plus" aria-hidden><Plus className="h-4 w-4" /></span>
            </summary>
            <p>{f.a}</p>
          </details>
        ))}
        {found === 0 && <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">No question matches “{term}”. Call or WhatsApp us and we will answer.</p>}
      </div>
    </div>
  );
}

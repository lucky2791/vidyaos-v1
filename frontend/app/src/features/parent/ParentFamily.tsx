import { useState, type ReactNode } from 'react';
import { BookOpen, ExternalLink, Trophy } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, inr } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Input, SkeletonList, Stat, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';
import { ChildSwitcher, useChild } from './common';

/** One page shell for the child-based pages. */
function ChildPage({ title, children }: { title: string; children: (child: { id: string; firstName: string }) => ReactNode }) {
  const { kids, child, select } = useChild();
  return (
    <Page title={title}>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        {child ? children(child) : <Empty title="No child linked to this account" />}
      </div>
    </Page>
  );
}

const Loading = ({ q }: { q: { error: unknown; refetch: () => unknown } }) => <>{q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <SkeletonList />}</>;

/* ───────── Activities (ST18, SP04) ───────── */

export function ParentActivities() {
  return <ChildPage title="House & clubs">{(c) => <Activities id={c.id} />}</ChildPage>;
}

function Activities({ id }: { id: string }) {
  const q = useApi<{ house: { name: string; color: string; housePoints: number; mine: number } | null; clubs: { id: string; name: string; venue: string; schedule: string }[]; awards: { points: number; reason: string; event: string; createdAt: string }[]; achievements: { title: string; level: string; position: string; onDate: string }[] }>(
    ['family', 'activities', id], `/parent/children/${id}/activities`, undefined, { staleTime: 0 });
  if (!q.data) return <Loading q={q} />;
  const d = q.data;
  return (
    <>
      {d.house ? <div className="grid-3"><Stat label="House" value={d.house.name} /><Stat label="House points" value={d.house.housePoints} /><Stat label="Earned by my child" value={d.house.mine} /></div> : <Alert tone="info" title="No house yet">The sports teacher will place your child in a house.</Alert>}
      <Card title="Clubs" pad={false}>
        {d.clubs.length === 0 ? <Empty title="Not in a club yet" /> : d.clubs.map((c) => <div key={c.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{c.name}</div><div className="s">{c.schedule || 'Schedule to be announced'}{c.venue ? ` · ${c.venue}` : ''}</div></div></div>)}
      </Card>
      {d.achievements.length > 0 && (
        <Card title="Prizes and positions" pad={false}>
          {d.achievements.map((a, i) => (
            <div key={i} className="m-item" style={{ cursor: 'default' }}><span className="m-icon"><Trophy /></span><div className="grow"><div className="t">{a.title}</div><div className="s">{fmtDate(a.onDate, 'short')} · {a.level.replace('_', '-')}</div></div>{a.position && <Badge tone="ok">{a.position}</Badge>}</div>
          ))}
        </Card>
      )}
      <Card title="House points earned" pad={false}>
        {d.awards.length === 0 ? <Empty icon={<Trophy />} title="No awards yet" /> : d.awards.map((a, i) => (
          <div key={i} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{a.reason}{a.event ? ` · ${a.event}` : ''}</div><div className="s">{fmtDate(a.createdAt, 'short')}</div></div><Badge tone="ok">+{a.points}</Badge></div>
        ))}
      </Card>
    </>
  );
}

/* ───────── Career quiz (ST19) ───────── */

export function ParentCareer() {
  return <ChildPage title="Career interest quiz">{(c) => <Career id={c.id} />}</ChildPage>;
}

interface CareerResult { scores: { area: string; label: string; score: number; outOf: number }[]; top: { area: string; label: string; streams: string[] }[]; note: string }

function Career({ id }: { id: string }) {
  const toast = useToast();
  const refresh = useRefresh('family');
  const [answers, setAnswers] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<CareerResult | null>(null);
  const q = useApi<{ questions: string[]; scale: string[]; last: (CareerResult & { takenAt: string }) | null }>(['family', 'career', id], `/parent/children/${id}/career`, undefined, { staleTime: 0 });
  if (!q.data) return <Loading q={q} />;
  const result = fresh ?? q.data.last;
  const submit = async () => {
    setBusy(true);
    try { setFresh(await api<CareerResult>(`/parent/children/${id}/career`, { body: { answers } })); setAnswers([]); refresh(); } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const taking = !result || answers.length > 0;
  return (
    <>
      {result && (
        <Card title="Interests that came up">
          {result.top.map((t) => <div key={t.area} className="mb-4"><div className="t">{t.label}</div><div className="s">Streams to look at: {t.streams.join(' · ')}</div></div>)}
          <div className="s">{result.note}</div>
          {!taking && <div className="mt-4"><Button onClick={() => setAnswers(new Array(q.data!.questions.length).fill(0))}>Take it again</Button></div>}
        </Card>
      )}
      {(taking || !result) && (
        <Card title="Answer each one honestly">
          <div className="col gap-12">
            {q.data.questions.map((text, i) => (
              <div key={i}>
                <div className="t">{i + 1}. {text}</div>
                <div className="row-wrap mt-4" role="radiogroup" aria-label={`Question ${i + 1}`}>
                  {q.data!.scale.map((label, n) => (
                    <button key={n} type="button" role="radio" aria-checked={answers[i] === n + 1} className={`btn btn-sm ${answers[i] === n + 1 ? 'btn-primary' : ''}`}
                      onClick={() => setAnswers((a) => { const next = a.length ? [...a] : new Array(q.data!.questions.length).fill(0); next[i] = n + 1; return next; })}>{label}</button>
                  ))}
                </div>
              </div>
            ))}
            <Button variant="primary" loading={busy} disabled={answers.length !== q.data.questions.length || answers.some((a) => !a)} onClick={submit}>See my result</Button>
          </div>
        </Card>
      )}
    </>
  );
}

/* ───────── Surveys (PA21) ───────── */

type Q = { id: string; text: string; type: 'rating' | 'choice' | 'text'; options?: string[] };

export function ParentSurveys() {
  const toast = useToast();
  const refresh = useRefresh('family');
  const [open, setOpen] = useState<{ id: string; title: string; questions: Q[] } | null>(null);
  const q = useApi<{ id: string; title: string; description: string; closesOn: string; questions: Q[]; answered: boolean }[]>(['family', 'surveys'], '/parent/surveys', undefined, { staleTime: 0 });
  return (
    <Page title="School surveys">
      <div className="col gap-12">
        {!q.data ? <Loading q={q} /> : q.data.length === 0 ? <Empty title="No open surveys" /> : (
          <Card pad={false}>
            {q.data.map((s) => (
              <div key={s.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow"><div className="t">{s.title}</div><div className="s">{s.description || `${s.questions.length} questions`} · closes {fmtDate(s.closesOn, 'short')}</div></div>
                {s.answered ? <Badge tone="ok">Answered</Badge> : <Button size="sm" variant="primary" onClick={() => setOpen(s)}>Answer</Button>}
              </div>
            ))}
          </Card>
        )}
        {open && (
          <FormModal title={open.title} onClose={() => setOpen(null)} submitLabel="Send answers"
            fields={open.questions.map((qn) => qn.type === 'rating'
              ? { key: qn.id, label: `${qn.text} (1 to 5)`, type: 'select' as const, options: [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: String(n) })) }
              : qn.type === 'choice' ? { key: qn.id, label: qn.text, type: 'select' as const, options: (qn.options ?? []).map((o) => ({ value: o, label: o })) }
                : { key: qn.id, label: qn.text, type: 'textarea' as const })}
            onSubmit={async (v) => {
              const answers = Object.fromEntries(open.questions.map((qn) => [qn.id, qn.type === 'rating' ? Number(v[qn.id]) : v[qn.id]!]));
              await api(`/parent/surveys/${open.id}/respond`, { body: { answers } });
              toast.ok('Thank you'); refresh();
            }} />
        )}
      </div>
    </Page>
  );
}

/* ───────── Scholarship (PA31) ───────── */

export function ParentScholarship() {
  return <ChildPage title="Scholarship">{(c) => <Scholarship id={c.id} name={c.firstName} />}</ChildPage>;
}

function Scholarship({ id, name }: { id: string; name: string }) {
  const refresh = useRefresh('family');
  const [applying, setApplying] = useState(false);
  const q = useApi<{ id: string; scheme: string; status: 'applied' | 'approved' | 'rejected'; discountPercent: number | null; decisionNote: string | null; createdAt: string }[]>(
    ['family', 'scholarship', id], `/parent/children/${id}/scholarship`, undefined, { staleTime: 0 });
  if (!q.data) return <Loading q={q} />;
  return (
    <>
      <div className="row"><Button variant="primary" onClick={() => setApplying(true)} disabled={q.data.some((a) => a.status === 'applied')}>Apply for {name}</Button></div>
      <Card pad={false}>
        {q.data.length === 0 ? <Empty title="No applications yet" /> : q.data.map((a) => (
          <div key={a.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{a.scheme}</div><div className="s">Applied {fmtDate(a.createdAt, 'short')}{a.decisionNote ? ` · ${a.decisionNote}` : ''}</div></div>
            <Badge tone={a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'bad' : 'warn'}>{a.status === 'approved' ? `Approved ${a.discountPercent}%` : a.status === 'rejected' ? 'Not approved' : 'Waiting'}</Badge>
          </div>
        ))}
      </Card>
      {applying && <FormModal title="Scholarship application" onClose={() => setApplying(false)} submitLabel="Send"
        fields={[{ key: 'scheme', label: 'Scheme or concession', required: true, placeholder: 'Merit scholarship' }, { key: 'reason', label: 'Why are you applying?', type: 'textarea', required: true, hint: 'At least a sentence.' }]}
        onSubmit={async (v) => { await api(`/parent/children/${id}/scholarship`, { body: { scheme: v.scheme, reason: v.reason } }); refresh(); }} />}
    </>
  );
}

/* ───────── School store (PA30) ───────── */

export function ParentStore() {
  return <ChildPage title="School store">{(c) => <Shop id={c.id} />}</ChildPage>;
}

function Shop({ id }: { id: string }) {
  const toast = useToast();
  const refresh = useRefresh('family');
  const [qty, setQty] = useState<Record<string, string>>({});
  const items = useApi<{ id: string; name: string; unit: string; pricePaise: number; stock: number }[]>(['family', 'shop'], '/parent/store', undefined, { staleTime: 0 });
  const orders = useApi<{ id: string; status: string; totalPaise: number; createdAt: string; lines: { name: string; qty: number }[] }[]>(['family', 'orders', id], `/parent/children/${id}/store-orders`, undefined, { staleTime: 0 });
  const lines = Object.entries(qty).map(([itemId, n]) => ({ itemId, qty: Number(n) })).filter((l) => l.qty > 0);
  const total = lines.reduce((s, l) => s + l.qty * (items.data?.find((i) => i.id === l.itemId)?.pricePaise ?? 0), 0);
  const place = async () => {
    try { await api(`/parent/children/${id}/store-orders`, { body: { lines } }); toast.ok('Order placed. You will be told when it is ready.'); setQty({}); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  const cancel = async (orderId: string) => { try { await api(`/parent/store-orders/${orderId}/cancel`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (!items.data) return <Loading q={items} />;
  return (
    <>
      <Alert tone="info" title="Pay at the store counter when you collect.">The store packs the order, and you get a notification when it is ready.</Alert>
      <Card title="Items" pad={false}>
        {items.data.length === 0 ? <Empty title="Nothing to order right now" /> : items.data.map((i) => (
          <div key={i.id} className="m-item" style={{ cursor: 'default' }}>
            <div className="grow"><div className="t">{i.name}</div><div className="s">{inr(i.pricePaise)} per {i.unit} · {i.stock} left</div></div>
            <Input style={{ width: 72 }} type="number" min={0} max={Math.min(20, i.stock)} aria-label={`Quantity of ${i.name}`} value={qty[i.id] ?? ''} placeholder="0" onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
          </div>
        ))}
      </Card>
      {lines.length > 0 && <div className="row"><Button variant="primary" onClick={place}>Place order · {inr(total)}</Button></div>}
      <Card title="My orders" pad={false}>
        {!orders.data || orders.data.length === 0 ? <Empty title="No orders yet" /> : orders.data.map((o) => (
          <div key={o.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{o.lines?.map((l) => `${l.name} × ${l.qty}`).join(', ')}</div><div className="s">{inr(o.totalPaise)} · {fmtDate(o.createdAt, 'short')}</div></div>
            <Badge tone={o.status === 'ready' ? 'ok' : o.status === 'cancelled' ? 'bad' : o.status === 'collected' ? '' : 'warn'}>{o.status === 'ready' ? 'Ready to collect' : o.status}</Badge>
            {o.status === 'placed' && <Button size="sm" onClick={() => cancel(o.id)}>Cancel</Button>}
          </div>
        ))}
      </Card>
    </>
  );
}

/* ───────── Flashcards (ST12) ───────── */

export function ParentFlashcards() {
  return <ChildPage title="Practice cards">{(c) => <Cards id={c.id} />}</ChildPage>;
}

function Cards({ id }: { id: string }) {
  const toast = useToast();
  const refresh = useRefresh('family');
  const [subject, setSubject] = useState('');
  const [shown, setShown] = useState(false);
  const subjects = useApi<{ subject: string; cards: number; due: number; averagePercent: number | null }[]>(['family', 'cards', id], `/parent/children/${id}/flashcards`, undefined, { staleTime: 0 });
  const today = useApi<{ cards: { id: string; subject: string; front: string; back: string }[] }>(['family', 'cards-today', id, subject], subject ? `/parent/children/${id}/flashcards/today` : null, { subject }, { staleTime: 0 });
  const review = async (cardId: string, known: boolean) => {
    try { await api(`/parent/children/${id}/flashcards/${cardId}/review`, { body: { known } }); } catch (e) { toast.error(e); } finally { setShown(false); refresh(); }
  };
  if (!subjects.data) return <Loading q={subjects} />;
  const card = today.data?.cards[0];
  return (
    <>
      {subjects.data.length === 0 ? <Empty icon={<BookOpen />} title="The teachers have not added cards yet" /> : (
        <Card title="Pick a subject (lowest marks first)" pad={false}>
          {subjects.data.map((s) => (
            <button key={s.subject} type="button" className="m-item" onClick={() => { setSubject(s.subject); setShown(false); }}>
              <span className="grow"><span className="t">{s.subject}</span><span className="s"> {s.cards} cards · {s.due} to practise{s.averagePercent !== null ? ` · average ${s.averagePercent}%` : ''}</span></span>
              {subject === s.subject && <Badge tone="ok">Open</Badge>}
            </button>
          ))}
        </Card>
      )}
      {subject && today.data && (card ? (
        <Card title={`${subject} · ${today.data.cards.length} left today`}>
          <div className="t" style={{ fontSize: '1.2rem' }}>{card.front}</div>
          {shown ? (
            <>
              <div className="mt-4" style={{ fontSize: '1.1rem' }}>{card.back}</div>
              <div className="row mt-4"><Button onClick={() => review(card.id, false)}>Not yet</Button><Button variant="primary" onClick={() => review(card.id, true)}>I knew it</Button></div>
            </>
          ) : <div className="mt-4"><Button variant="primary" onClick={() => setShown(true)}>Show answer</Button></div>}
        </Card>
      ) : <Alert tone="ok" title="All done for today">Come back tomorrow. Cards you found hard will return sooner.</Alert>)}
    </>
  );
}

/* ───────── E-books (ST17) ───────── */

export function ParentEbooks() {
  return <ChildPage title="E-books">{(c) => <Ebooks id={c.id} />}</ChildPage>;
}

function Ebooks({ id }: { id: string }) {
  const q = useApi<{ id: string; subject: string; title: string; url: string }[]>(['family', 'ebooks', id], `/parent/children/${id}/ebooks`, undefined, { staleTime: 0 });
  if (!q.data) return <Loading q={q} />;
  return (
    <Card pad={false}>
      {q.data.length === 0 ? <Empty icon={<BookOpen />} title="No e-books yet" /> : q.data.map((b) => (
        <a key={b.id} className="m-item" href={b.url} target="_blank" rel="noopener noreferrer">
          <span className="grow"><span className="t">{b.title}</span>{b.subject && <span className="s"> {b.subject}</span>}</span><ExternalLink size={16} />
        </a>
      ))}
    </Card>
  );
}

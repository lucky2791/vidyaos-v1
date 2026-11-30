import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Megaphone, PenSquare, Search } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced, useIsMobile, useSearchState } from '@/lib/hooks';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Pager, Segmented, Select, SkeletonList, Textarea, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { useClasses } from '../shared';
import { AiDraft } from './AiDraft';

export const AUDIENCE_LABEL: Record<string, string> = { all: 'Everyone', parents: 'All parents', staff: 'Staff only', classes: 'Selected classes' };
export const PRIORITY_TONE: Record<string, string> = { normal: '', important: 'warn', urgent: 'bad' };

export default function CircularsPage() {
  const { can } = useAuth();
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const [f, setF] = useSearchState({ q: '', unread: '', page: '1', new: '' });
  const [q, setQ] = useState(f.q);
  const dq = useDebounced(q);
  useEffect(() => { if (dq !== f.q) setF({ q: dq, page: '1' }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const [composing, setComposing] = useState(f.new === '1');
  const page = Number(f.page) || 1;
  const params = { q: f.q, unread: f.unread, page, pageSize: 20 };
  const res = useApi<any>(['circulars', params], '/circulars', params, { keep: true });
  const items: any[] = res.data?.items ?? [];
  const writer = can('circulars.write');

  const list = items.length === 0 ? <Empty icon={<Megaphone />} title={f.unread ? 'All caught up' : 'No circulars'}>{f.unread ? 'You have read every circular.' : 'Circulars from school appear here.'}</Empty> : (
    <div>{items.map((c) => (
      <button key={c.id} className="m-item" onClick={() => navigate(`/circulars/${c.id}`)} style={{ alignItems: 'flex-start' }}>
        <span className="m-icon" style={c.priority === 'urgent' ? { background: 'var(--bad-bg)', color: 'var(--bad)' } : undefined}><Megaphone /></span>
        <span className="grow" style={{ minWidth: 0 }}>
          <span className="row" style={{ gap: 6 }}>
            <span className="t ellipsis" style={{ fontWeight: c.readAt ? 550 : 700 }}>{c.title}</span>
            {!c.readAt && <span className="dot" style={{ color: 'var(--brand)' }} aria-label="Unread" />}
          </span>
          <span className="s" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.preview}</span>
          <span className="row-wrap mt-4" style={{ gap: 6 }}>
            <span className="tiny muted">{mobile ? timeAgo(c.publishedAt) : fmtDateTime(c.publishedAt)}{c.author ? ` · ${c.author}` : ''}</span>
            {c.priority !== 'normal' && <Badge tone={PRIORITY_TONE[c.priority]}>{c.priority}</Badge>}
            {writer && <Badge>{c.audience === 'classes' || c.audience === 'sections' ? c.classNames.join(', ') : AUDIENCE_LABEL[c.audience]}</Badge>}
            {writer && c.readCount !== null && <Badge tone="info">{c.readCount} read</Badge>}
          </span>
        </span>
        <ChevronRight className="chev" />
      </button>
    ))}</div>
  );

  return (
    <Page title="Circulars" sub={res.data ? `${res.data.unread} unread` : ' '}
      actions={writer && <Button variant="primary" icon={<PenSquare />} onClick={() => setComposing(true)}>New circular</Button>}>
      <div className="col gap-12">
        <div className="row-wrap">
          <div className="input-icon grow" style={{ maxWidth: mobile ? undefined : 380 }}><Search /><Input placeholder="Search circulars" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search circulars" /></div>
          <Segmented value={f.unread ? 'unread' : 'all'} onChange={(v) => setF({ unread: v === 'unread' ? 'true' : '', page: '1' })} items={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} ariaLabel="Filter" />
        </div>
        <Card pad={false}>
          {res.error && !res.data ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data ? <SkeletonList /> : list}
          <Pager page={page} pageSize={20} total={res.data?.total ?? 0} onPage={(p) => setF({ page: String(p) })} />
        </Card>
      </div>
      {writer && mobile && <button className="m-fab" aria-label="New circular" onClick={() => setComposing(true)}><PenSquare /></button>}
      {composing && <CircularForm onClose={() => { setComposing(false); setF({ new: '' }); }} />}
    </Page>
  );
}

function CircularForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const { data: classes = [] } = useClasses();
  const [f, setF] = useState({ title: '', body: '', audience: 'all', priority: 'normal' });
  const [classIds, setClassIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const c = await api('/circulars', { body: { ...f, classIds } });
      toast.ok('Circular published — recipients are being notified');
      void qc.invalidateQueries({ queryKey: ['circulars'] });
      onClose();
      navigate(`/circulars/${c.id}`);
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} wide title="New circular" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="circ-form" loading={busy}>Publish & notify</Button></>}>
      <form id="circ-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <AiDraft onDraft={(d) => setF((x) => ({ ...x, ...d }))} />
        <Field label="Title" htmlFor="c-title"><Input id="c-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required maxLength={140} placeholder="e.g. School closed on Monday" /></Field>
        <Field label="Message" htmlFor="c-body"><Textarea id="c-body" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required rows={7} /></Field>
        <div className="form-grid">
          <Field label="Send to" htmlFor="c-aud"><Select id="c-aud" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>{Object.entries(AUDIENCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Priority" htmlFor="c-pri"><Select id="c-pri" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></Select></Field>
        </div>
        {f.audience === 'classes' && (
          <Field label="Classes" hint="Parents of these classes and their class teachers receive it.">
            <div className="chips" style={{ flexWrap: 'wrap' }}>{classes.map((c) => <button key={c.id} type="button" className="chip" aria-pressed={classIds.includes(c.id)} onClick={() => setClassIds((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}>{c.name}</button>)}</div>
          </Field>
        )}
      </form>
    </Modal>
  );
}

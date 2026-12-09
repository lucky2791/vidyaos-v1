import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NotebookPen, PenSquare, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Pager, Select, SkeletonList, Textarea, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';
import { useClasses } from '../shared';
import { SubjectField } from '../master/SubjectField';

interface Homework { id: string; subject: string; title: string; details: string; dueDate: string; createdBy: string | null; author: string | null; sectionLabel: string }
type SectionOption = { id: string; label: string };

function List({ items, onRemove, canRemove, showSection }: { items: Homework[]; showSection?: boolean; canRemove?: (h: Homework) => boolean; onRemove?: (h: Homework) => void }) {
  const today = todayLocal();
  return (
    <div>
      {items.map((h) => (
        <div key={h.id} className="m-item" style={{ alignItems: 'flex-start', cursor: 'default' }}>
          <span className="m-icon"><NotebookPen /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="t">{h.title}</div>
            {h.details && <div className="s" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{h.details}</div>}
            <div className="row-wrap mt-4" style={{ gap: 6 }}>
              <Badge>{h.subject}</Badge>
              {showSection && <Badge>{h.sectionLabel}</Badge>}
              <Badge tone={h.dueDate < today ? '' : h.dueDate === today ? 'warn' : 'info'}>{h.dueDate === today ? 'Due today' : `Due ${fmtDate(h.dueDate, 'short')}`}</Badge>
              {h.author && <span className="tiny muted">{h.author}</span>}
            </div>
          </div>
          {onRemove && canRemove?.(h) && <Button variant="ghost" size="sm" iconOnly aria-label={`Remove ${h.title}`} icon={<Trash2 />} onClick={() => onRemove(h)} />}
        </div>
      ))}
    </div>
  );
}

const nothing = <Empty icon={<NotebookPen />} title="No homework yet">Homework given by teachers appears here.</Empty>;

export default function HomeworkPage() {
  const { isParent } = useAuth();
  return isParent ? <ParentHomework /> : <StaffHomework />;
}

function ParentHomework() {
  const { kids, child, select } = useChild();
  const q = useApi<Homework[]>(['homework', 'child', child?.id], child ? `/parent/children/${child.id}/homework` : null);
  return (
    <Page title="Homework" sub={child ? `${child.firstName} · ${child.className}-${child.sectionName}` : ' '} back>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : q.data.length === 0 ? nothing : <List items={q.data} />}
        </Card>
      </div>
    </Page>
  );
}

function StaffHomework() {
  const { can, me } = useAuth();
  const mobile = useIsMobile();
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const writer = can('homework.write');
  const [sectionId, setSectionId] = useState('');
  const [page, setPage] = useState(1);
  const [composing, setComposing] = useState(false);
  const sections = useApi<SectionOption[]>(['homework', 'sections'], writer ? '/homework/sections' : null);
  const params = { sectionId, page, pageSize: 20 };
  const q = useApi<{ items: Homework[]; total: number }>(['homework', params], '/homework', params, { keep: true });

  const remove = async (h: Homework) => {
    if (!(await ask({ title: 'Remove homework?', body: `“${h.title}” will disappear for ${h.sectionLabel}.`, confirm: 'Remove', danger: true }))) return;
    try {
      await api(`/homework/${h.id}`, { method: 'DELETE' });
      toast.ok('Homework removed');
      void qc.invalidateQueries({ queryKey: ['homework'] });
    } catch (e) { toast.error(e); }
  };

  return (
    <Page title="Homework" sub={q.data ? `${q.data.total} given` : ' '}
      actions={writer && !mobile && <Button variant="primary" icon={<PenSquare />} onClick={() => setComposing(true)}>Give homework</Button>}>
      <div className="col gap-12">
        {(sections.data?.length ?? 0) > 1 && (
          <div style={{ maxWidth: mobile ? undefined : 260 }}>
            <Select aria-label="Section" value={sectionId} onChange={(e) => { setSectionId(e.target.value); setPage(1); }}>
              <option value="">All my sections</option>
              {sections.data!.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          </div>
        )}
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : !q.data ? <SkeletonList />
            : q.data.items.length === 0 ? nothing
            : <List items={q.data.items} showSection onRemove={writer ? remove : undefined} canRemove={(h) => can('timetable.manage') || h.createdBy === me?.user.id} />}
          <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
        </Card>
      </div>
      {writer && mobile && <button className="m-fab" aria-label="Give homework" onClick={() => setComposing(true)}><PenSquare /></button>}
      {composing && <HomeworkForm sections={sections.data ?? []} initialSection={sectionId} onClose={() => setComposing(false)} />}
      {dialog}
    </Page>
  );
}

function HomeworkForm({ sections, initialSection, onClose }: { sections: SectionOption[]; initialSection: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ sectionId: initialSection, subject: '', title: '', details: '', dueDate: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sectionId = f.sectionId || sections[0]?.id || '';
  const classId = useClasses().data?.find((c) => c.sections.some((s) => s.id === sectionId))?.id;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/homework', { body: { ...f, sectionId } });
      toast.ok('Homework sent — parents are being notified');
      void qc.invalidateQueries({ queryKey: ['homework'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} wide title="Give homework"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="hw-form" loading={busy} disabled={!sectionId}>Send</Button></>}>
      <form id="hw-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        {sections.length === 0 && <Alert tone="info">No section is assigned to you. Ask the school admin to add you to the timetable.</Alert>}
        <div className="form-grid">
          <Field label="Class" htmlFor="h-sec"><Select id="h-sec" value={sectionId} onChange={(e) => setF({ ...f, sectionId: e.target.value })}>{sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
          <Field label="Subject" htmlFor="h-sub"><SubjectField id="h-sub" classId={classId} value={f.subject} onChange={(subject) => setF((now) => ({ ...now, subject }))} placeholder="e.g. Mathematics" /></Field>
        </div>
        <Field label="Title" htmlFor="h-title"><Input id="h-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required minLength={3} maxLength={140} placeholder="e.g. Exercise 7.2, questions 1 to 10" /></Field>
        <Field label="Details (optional)" htmlFor="h-det"><Textarea id="h-det" value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} rows={4} maxLength={4000} /></Field>
        <Field label="Due date" htmlFor="h-due"><Input id="h-due" type="date" value={f.dueDate} min={todayLocal()} onChange={(e) => setF({ ...f, dueDate: e.target.value })} required /></Field>
      </form>
    </Modal>
  );
}

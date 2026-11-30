import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { fmtDateTime, fullName } from '@/lib/format';
import { Alert, Button, Field, Modal, errorMessage, useConfirm, useToast } from '@/ui';
import { SectionSelect } from '../shared';

interface Done { batchId: string; fromLabel: string; students: number; heldBack: number; at: string }

/** Year-end work for one section: move it up (or out), and print its identity cards. */
export default function Promotion({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [held, setHeld] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const list = useApi<any>(['promote-list', from], from ? '/students' : null, { sectionId: from, status: 'active', pageSize: 200, sort: 'class' }, { staleTime: 0 });
  const past = useApi<Done[]>(['promotions'], '/students/promotions', undefined, { staleTime: 0 });
  const students: any[] = from ? list.data?.items ?? [] : [];
  const refresh = () => ['students', 'promote-list', 'promotions', 'classes'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));

  const promote = async () => {
    const moving = students.length - held.size;
    if (!(await ask({ title: leaving ? `Mark ${moving} students as passed out?` : `Move ${moving} students?`, body: `${held.size} stay back. This can be undone below.`, confirm: 'Yes, do it' }))) return;
    setBusy(true); setErr(null);
    try {
      const r = await api<{ moved: number; passedOut: number; heldBack: number }>('/students/promote', { body: { fromSectionId: from, toSectionId: leaving ? null : to, keepBackIds: [...held] } });
      toast.ok(leaving ? `${r.passedOut} passed out, ${r.heldBack} held back` : `${r.moved} moved, ${r.heldBack} held back`);
      setHeld(new Set()); setFrom(''); setTo(''); refresh();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const undo = async (p: Done) => {
    if (!(await ask({ title: `Undo the promotion of ${p.fromLabel}?`, body: `${p.students} students go back to their old class.`, confirm: 'Undo', danger: true }))) return;
    try { await api(`/students/promotions/${p.batchId}/undo`, { method: 'POST' }); toast.ok('Promotion undone'); refresh(); } catch (e) { toast.error(e); }
  };

  return (
    <Modal open wide onClose={onClose} title="Promote & ID cards" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" loading={busy} disabled={!students.length || (!leaving && (!to || to === from))} onClick={promote}>{leaving ? 'Mark passed out' : 'Promote'}</Button></>}>
      <div className="col gap-12">
        {err && <Alert tone="bad">{err}</Alert>}
        <Alert tone="info">Start with the highest class and work downwards, so a class is empty before the next one arrives. Do this before making the new academic year current.</Alert>
        <div className="form-grid">
          <Field label="From section" htmlFor="pr-from"><SectionSelect id="pr-from" value={from} onChange={(v) => { setFrom(v); setHeld(new Set()); setErr(null); }} all="Select…" /></Field>
          {!leaving && <Field label="To section" htmlFor="pr-to"><SectionSelect id="pr-to" value={to} onChange={setTo} all="Select…" /></Field>}
        </div>
        <label className="row gap-8 small"><input type="checkbox" checked={leaving} onChange={(e) => setLeaving(e.target.checked)} /> This is the last class: they are passing out of the school</label>
        {from && <div><Button size="sm" onClick={() => openPdf(`/students/id-cards.pdf?sectionId=${from}`)}>Print ID cards of this section</Button></div>}
        {students.length > 0 && (
          <div>
            <div className="small muted">{students.length} students. Tick those who stay back.</div>
            <div className="col gap-8 mt-8" style={{ maxHeight: 240, overflowY: 'auto' }}>
              {students.map((s) => (
                <label key={s.id} className="row gap-8 small">
                  <input type="checkbox" checked={held.has(s.id)} onChange={() => { const next = new Set(held); if (!next.delete(s.id)) next.add(s.id); setHeld(next); }} />
                  {s.rollNo ?? '—'} · {fullName(s)}
                </label>
              ))}
            </div>
          </div>
        )}
        {(past.data?.length ?? 0) > 0 && (
          <div className="col gap-8">
            <h3>Done this year</h3>
            {past.data!.map((p) => (
              <div key={p.batchId} className="row between small"><span>{p.fromLabel} · {p.students} students{p.heldBack ? `, ${p.heldBack} held back` : ''} · {fmtDateTime(p.at)}</span><Button size="sm" variant="ghost" onClick={() => undo(p)}>Undo</Button></div>
            ))}
          </div>
        )}
        {dialog}
      </div>
    </Modal>
  );
}

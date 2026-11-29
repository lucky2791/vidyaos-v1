import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { CheckCircle2, Plus, QrCode, Search } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, fmtTime, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, SkeletonList, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';

interface Pass { id: string; personName: string; relation: string; phone: string | null; code: string; validOn: string; usedAt: string | null }
interface StaffPass extends Omit<Pass, 'code'> { studentName: string; sectionLabel: string; usedByName: string | null; requestedByName: string | null }

/** The QR holds a link to the verify screen, so a staff phone's own camera can open it. */
function Qr({ code }: { code: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(`${window.location.origin}/pickup?code=${code}`);
  qr.make();
  return <img src={qr.createDataURL(5, 8)} alt={`QR code for pickup code ${code}`} width={180} height={180} style={{ background: '#fff', borderRadius: 12, imageRendering: 'pixelated' }} />;
}

export default function PickupPage() {
  const { isParent } = useAuth();
  return isParent ? <ParentPickup /> : <VerifyPickup />;
}

function ParentPickup() {
  const { kids, child, select } = useChild();
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const [creating, setCreating] = useState(false);
  const q = useApi<Pass[]>(['pickup', 'child', child?.id], child ? `/parent/children/${child.id}/pickup-passes` : null, undefined, { staleTime: 0 });

  const cancel = async (p: Pass) => {
    if (!(await ask({ title: 'Cancel this pass?', body: `${p.personName} will not be able to use it.`, confirm: 'Cancel pass', danger: true }))) return;
    try {
      await api(`/parent/pickup-passes/${p.id}/cancel`, { method: 'POST' });
      toast.ok('Pass cancelled');
      void qc.invalidateQueries({ queryKey: ['pickup'] });
    } catch (e) { toast.error(e); }
  };

  return (
    <Page title="Pickup pass" sub={child ? `For ${child.firstName}` : ' '} back>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        {child && <div><Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>New pass</Button></div>}
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList />
          : q.data.length === 0 ? <Card pad={false}><Empty icon={<QrCode />} title="No pickup passes">Make one when someone else will collect your child.</Empty></Card>
          : q.data.map((p) => (
            <Card key={p.id}>
              <div className="col center" style={{ alignItems: 'center', gap: 8 }}>
                <div className="bold">{p.personName} · {p.relation}</div>
                <div className="small muted">Valid {p.validOn === todayLocal() ? 'today' : fmtDate(p.validOn)}</div>
                {p.usedAt
                  ? <Badge tone="ok">Used at {fmtTime(p.usedAt)}</Badge>
                  : <>
                    <Qr code={p.code} />
                    <div className="num bold" style={{ fontSize: 28, letterSpacing: 6 }}>{p.code}</div>
                    <div className="tiny muted">Share this only with {p.personName}. The school will check their identity.</div>
                    <Button size="sm" onClick={() => cancel(p)}>Cancel pass</Button>
                  </>}
              </div>
            </Card>
          ))}
      </div>
      {creating && child && <PassForm studentId={child.id} onClose={() => setCreating(false)} />}
      {dialog}
    </Page>
  );
}

function PassForm({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ personName: '', relation: '', phone: '', validOn: todayLocal() });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api(`/parent/children/${studentId}/pickup-passes`, { body: f });
      await qc.invalidateQueries({ queryKey: ['pickup'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New pickup pass"
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="pass-form" loading={busy}>Create pass</Button></>}>
      <form id="pass-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Who will collect" htmlFor="p-name"><Input id="p-name" value={f.personName} onChange={(e) => setF({ ...f, personName: e.target.value })} required minLength={2} maxLength={80} /></Field>
        <Field label="Relation" htmlFor="p-rel"><Input id="p-rel" value={f.relation} onChange={(e) => setF({ ...f, relation: e.target.value })} required minLength={2} maxLength={40} placeholder="e.g. Uncle" /></Field>
        <div className="form-grid">
          <Field label="Phone (optional)" htmlFor="p-phone"><Input id="p-phone" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} /></Field>
          <Field label="Date" htmlFor="p-date"><Input id="p-date" type="date" value={f.validOn} min={todayLocal()} onChange={(e) => setF({ ...f, validOn: e.target.value })} required /></Field>
        </div>
      </form>
    </Modal>
  );
}

function VerifyPickup() {
  const [sp] = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const initial = /^\d{6}$/.test(sp.get('code') ?? '') ? sp.get('code')! : '';
  const [text, setText] = useState(initial);
  const [code, setCode] = useState(initial);
  const [busy, setBusy] = useState(false);
  const found = useApi<StaffPass>(['pickup', 'lookup', code], code ? '/pickup/lookup' : null, { code }, { staleTime: 0, retry: false });
  const today = useApi<StaffPass[]>(['pickup', 'today'], '/pickup/today', undefined, { staleTime: 0, refetchInterval: 60_000 });
  const pass = code && !found.error ? found.data : undefined;

  const confirm = async (p: StaffPass) => {
    setBusy(true);
    try {
      await api(`/pickup/${p.id}/confirm`, { method: 'POST' });
      toast.ok(`${p.studentName} handed over — parents are being notified`);
    } catch (e) { toast.error(e); }
    await qc.invalidateQueries({ queryKey: ['pickup'] });
    setBusy(false);
  };

  return (
    <Page title="Pickup check" sub="Check the pass and the person before handing over">
      <div className="col gap-12" style={{ maxWidth: 640 }}>
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); setCode(text.length === 6 ? text : ''); }}>
          <Input aria-label="Pickup code" inputMode="numeric" placeholder="6-digit code" value={text} maxLength={6} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" variant="primary" icon={<Search />} disabled={text.length !== 6}>Check</Button>
        </form>
        {code && found.error && <Alert tone="bad">{errorMessage(found.error)}</Alert>}
        {pass && (
          <Card>
            <div className="col gap-12">
              <div><div className="bold" style={{ fontSize: 19 }}>{pass.studentName} · {pass.sectionLabel}</div></div>
              <div>Collected by <b>{pass.personName}</b> ({pass.relation}){pass.phone ? ` · ${pass.phone}` : ''}</div>
              <div className="small muted">Pass made by {pass.requestedByName ?? 'a parent'}</div>
              {pass.usedAt
                ? <Alert tone="warn">Already used at {fmtTime(pass.usedAt)}{pass.usedByName ? ` · ${pass.usedByName}` : ''}.</Alert>
                : <Button variant="primary" size="lg" block icon={<CheckCircle2 />} loading={busy} onClick={() => confirm(pass)}>Hand over</Button>}
            </div>
          </Card>
        )}
        <Card title="Today's passes" pad={false}>
          {!today.data ? <SkeletonList rows={3} /> : today.data.length === 0 ? <Empty icon={<QrCode />} title="No passes for today" /> : today.data.map((p) => (
            <div key={p.id} className="m-item" style={{ cursor: 'default' }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="t ellipsis">{p.studentName} · {p.sectionLabel}</div>
                <div className="s ellipsis">{p.personName} ({p.relation})</div>
              </div>
              <Badge tone={p.usedAt ? 'ok' : 'warn'}>{p.usedAt ? `Left ${fmtTime(p.usedAt)}` : 'Waiting'}</Badge>
            </div>
          ))}
        </Card>
      </div>
    </Page>
  );
}

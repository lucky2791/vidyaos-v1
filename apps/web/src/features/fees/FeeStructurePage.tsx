import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Save } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { inr, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, ErrorState, Field, Input, Modal, Select, Spinner, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

const FREQ: Record<string, string> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual', one_time: 'One-time' };

export default function FeeStructurePage() {
  const { can } = useAuth();
  const mobile = useIsMobile();
  const qc = useQueryClient();
  const toast = useToast();
  const s = useApi<any>(['fee-structure'], '/fees/structure');
  const heads = useApi<any[]>(['fee-heads'], '/fees/heads');
  const [grid, setGrid] = useState<Record<string, string>>({});
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [editHead, setEditHead] = useState<any | null>(null);
  const editable = can('fees.write');

  useEffect(() => {
    if (!s.data) return;
    const g: Record<string, string> = {};
    for (const a of s.data.amounts) g[`${a.classId}|${a.feeHeadId}`] = String(a.amountPaise / 100);
    setGrid(g); setChanged(new Set());
  }, [s.data]);

  if (s.error && !s.data) return <Page title="Fee structure" back="/fees"><ErrorState error={s.error} onRetry={() => s.refetch()} /></Page>;
  if (!s.data) return <Page title="Fee structure" back="/fees"><Spinner /></Page>;

  const save = async () => {
    setBusy(true);
    try {
      const items = [...changed].map((k) => { const [classId, feeHeadId] = k.split('|'); return { classId, feeHeadId, amountPaise: rupeesToPaise(grid[k] || '0') || 0 }; });
      await api('/fees/structure', { method: 'PUT', body: { items } });
      toast.ok('Fee structure saved — new invoices will use these amounts');
      void qc.invalidateQueries({ queryKey: ['fee-structure'] });
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const monthlyTotal = (classId: string) => s.data.heads.filter((h: any) => h.frequency === 'monthly').reduce((t: number, h: any) => t + (rupeesToPaise(grid[`${classId}|${h.id}`] || '0') || 0), 0);

  return (
    <Page title="Fee structure" back="/fees" sub={`Academic year ${s.data.year.name} · amounts per installment`} crumbs={<><Link to="/fees">Fees</Link> / Structure</>}
      actions={editable && <><Button icon={<Plus />} onClick={() => setEditHead({})}>Add fee head</Button><Button variant="primary" icon={<Save />} loading={busy} disabled={!changed.size} onClick={save}>Save {changed.size ? `(${changed.size})` : ''}</Button></>}>
      <div className="stack">
        <Card title="Fee heads" pad={false}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Code</th><th>Billed</th><th>Status</th>{editable && <th />}</tr></thead>
              <tbody>{heads.data?.map((h) => (
                <tr key={h.id}><td className="bold">{h.name}</td><td className="mono">{h.code}</td><td>{FREQ[h.frequency]}</td><td><Badge tone={h.isActive ? 'ok' : ''}>{h.isActive ? 'Active' : 'Inactive'}</Badge></td>
                  {editable && <td className="t-right"><Button size="sm" variant="ghost" icon={<Pencil />} onClick={() => setEditHead(h)}>Edit</Button></td>}</tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
        {mobile && editable && <Alert tone="info">Edit amounts on a laptop for the full class × fee grid. You can still review them here.</Alert>}
        <Card title="Amounts by class (₹)" pad={false}>
          <div className="table-wrap">
            <table className="table matrix">
              <thead><tr><th>Class</th>{s.data.heads.map((h: any) => <th key={h.id} className="t-right">{h.name}<div className="tiny" style={{ textTransform: 'none' }}>{FREQ[h.frequency]}</div></th>)}<th className="t-right">Monthly total</th></tr></thead>
              <tbody>{s.data.classes.map((c: any) => (
                <tr key={c.id}>
                  <td className="bold nowrap">{c.name}</td>
                  {s.data.heads.map((h: any) => {
                    const k = `${c.id}|${h.id}`;
                    return (
                      <td key={h.id} className="t-right">
                        {editable && !mobile ? (
                          <Input className="num" inputMode="decimal" value={grid[k] ?? ''} placeholder="0" aria-label={`${h.name} for ${c.name}`}
                            onChange={(e) => { setGrid((g) => ({ ...g, [k]: e.target.value })); setChanged((x) => new Set(x).add(k)); }}
                            style={changed.has(k) ? { borderColor: 'var(--brand)', background: 'var(--brand-50)' } : undefined} />
                        ) : <span className="num">{grid[k] ? inr(rupeesToPaise(grid[k])) : '—'}</span>}
                      </td>
                    );
                  })}
                  <td className="t-right bold num">{inr(monthlyTotal(c.id))}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      </div>
      {editHead && <HeadForm head={editHead} onClose={() => setEditHead(null)} />}
    </Page>
  );
}

function HeadForm({ head, onClose }: { head: any; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing = !!head.id;
  const [f, setF] = useState({ name: head.name ?? '', code: head.code ?? '', frequency: head.frequency ?? 'monthly', isActive: head.isActive ?? true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api(editing ? `/fees/heads/${head.id}` : '/fees/heads', { method: editing ? 'PUT' : 'POST', body: f });
      toast.ok(editing ? 'Fee head updated' : 'Fee head added');
      void qc.invalidateQueries({ queryKey: ['fee-heads'] });
      void qc.invalidateQueries({ queryKey: ['fee-structure'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={editing ? 'Edit fee head' : 'Add fee head'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="head-form" loading={busy}>Save</Button></>}>
      <form id="head-form" className="form-grid" onSubmit={submit}>
        {err && <div className="full"><Alert tone="bad">{err}</Alert></div>}
        <Field label="Name" htmlFor="h-name"><Input id="h-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
        <Field label="Code" hint="Capital letters, e.g. TRANSPORT" htmlFor="h-code"><Input id="h-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} required /></Field>
        <Field label="Billed" htmlFor="h-freq"><Select id="h-freq" value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Status" htmlFor="h-active"><Select id="h-active" value={f.isActive ? '1' : '0'} onChange={(e) => setF({ ...f, isActive: e.target.value === '1' })}><option value="1">Active</option><option value="0">Inactive</option></Select></Field>
      </form>
    </Modal>
  );
}

import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, UtensilsCrossed } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fullName, inr, rupeesToPaise, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Segmented, Select, SkeletonList, Stat, Switch, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { StudentFind, useRefresh, type Kid } from '../kit';

interface Item { id: string; name: string; category: string; pricePaise: number; allergen: string; stock: number; available: boolean; healthy: boolean }

export default function CanteenPage() {
  const [tab, setTab] = useState<'menu' | 'orders' | 'sales'>('menu');
  return (
    <Page title="Canteen">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Canteen" items={[{ value: 'menu', label: 'Menu & stock' }, { value: 'orders', label: 'Pre-orders' }, { value: 'sales', label: 'Sales' }]} /></div>
        {tab === 'menu' ? <Menu /> : tab === 'orders' ? <Preorders /> : <Sales />}
      </div>
    </Page>
  );
}

function Menu() {
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState('');
  const q = useApi<{ items: Item[]; reorder: { id: string; name: string; stock: number }[] }>(['canteen', 'items'], '/canteen/items', undefined, { staleTime: 0 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['canteen'] }); };

  const patch = async (i: Item, body: object, done?: string) => {
    setBusyId(i.id);
    try { await api(`/canteen/items/${i.id}`, { method: 'PATCH', body }); if (done) toast.ok(done); } catch (e) { toast.error(e); } finally { setBusyId(''); refresh(); }
  };
  const sell = async (i: Item, method: 'cash' | 'wallet') => {
    setBusyId(i.id);
    try { const r = await api<{ amountPaise: number; left: number }>('/canteen/sales', { body: { itemId: i.id, qty: 1, method } }); toast.ok(`${i.name} · ${inr(r.amountPaise)} · ${r.left} left`); } catch (e) { toast.error(e); } finally { setBusyId(''); refresh(); }
  };

  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <div className="col gap-12">
      {q.data.reorder.length > 0 && <Alert tone="warn" title="Stock to re-order">{q.data.reorder.map((r) => `${r.name} (${r.stock} left)`).join(' · ')}</Alert>}
      <Card title="Menu" actions={<Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>Add item</Button>} pad={false}>
        {q.data.items.length === 0 ? <Empty icon={<UtensilsCrossed />} title="No items yet">Add the menu to start selling.</Empty> : q.data.items.map((i) => (
          <div key={i.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <span className="m-icon"><UtensilsCrossed /></span>
            <div className="grow" style={{ minWidth: 160 }}>
              <div className="t">{i.name} · {inr(i.pricePaise)}</div>
              <div className="s">{i.available ? `${i.stock} left` : 'Switched off'}{i.allergen ? ` · Allergen: ${i.allergen}` : ''}</div>
              <div className="row-wrap mt-4" style={{ gap: 6 }}>{i.healthy && <Badge tone="ok">Healthy</Badge>}{i.stock <= 10 && <Badge tone="warn">Low</Badge>}</div>
            </div>
            <div className="row">
              <Button size="sm" disabled={busyId === i.id || !i.available || i.stock < 1} onClick={() => sell(i, 'cash')}>Sell cash</Button>
              <Button size="sm" variant="primary" disabled={busyId === i.id || !i.available || i.stock < 1} onClick={() => sell(i, 'wallet')}>Sell wallet</Button>
              <Button size="sm" disabled={busyId === i.id} onClick={() => patch(i, { stock: i.stock + 12 }, '+12 added to stock')}>+12 stock</Button>
              <Switch checked={i.available} label={`${i.name} on sale`} disabled={busyId === i.id} onChange={(v) => patch(i, { available: v })} />
            </div>
          </div>
        ))}
      </Card>
      {adding && <ItemForm onClose={() => setAdding(false)} onDone={refresh} />}
    </div>
  );
}

function ItemForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: '', category: 'Snacks', price: '', stock: '20', allergen: '', healthy: false });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/canteen/items', { body: { name: f.name, category: f.category, pricePaise: rupeesToPaise(f.price), stock: Number(f.stock) || 0, allergen: f.allergen, healthy: f.healthy } });
      onDone(); onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Add item" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="item-form" loading={busy}>Add</Button></>}>
      <form id="item-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Name" htmlFor="i-name"><Input id="i-name" value={f.name} required minLength={2} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Category" htmlFor="i-cat"><Input id="i-cat" value={f.category} maxLength={30} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
          <Field label="Price ₹" htmlFor="i-price"><Input id="i-price" inputMode="decimal" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
          <Field label="Stock" htmlFor="i-stock"><Input id="i-stock" type="number" min={0} value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></Field>
          <Field label="Allergen (if any)" htmlFor="i-all"><Input id="i-all" value={f.allergen} maxLength={60} onChange={(e) => setF({ ...f, allergen: e.target.value })} /></Field>
        </div>
        <Switch checked={f.healthy} label="Counts as a healthy item" onChange={(v) => setF({ ...f, healthy: v })} />
      </form>
    </Modal>
  );
}

function Sales() {
  const [date, setDate] = useState(todayLocal());
  const q = useApi<{ totalPaise: number; orders: number; walletPercent: number; healthyPercent: number; top: { name: string; sold: number; amountPaise: number }[] }>(['canteen', 'summary', date], '/canteen/summary', { date }, { staleTime: 0 });
  return (
    <div className="col gap-12">
      <Field label="Day" htmlFor="s-date"><Input id="s-date" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} /></Field>
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={3} /> : (
        <>
          <div className="grid-3">
            <Stat label="Total" value={inr(q.data.totalPaise)} sub={`${q.data.orders} orders`} />
            <Stat label="Wallet share" value={`${q.data.walletPercent}%`} />
            <Stat label="Healthy items" value={`${q.data.healthyPercent}%`} sub="of sales" />
          </div>
          <Card title="Top items" pad={false}>
            {q.data.top.length === 0 ? <Empty icon={<UtensilsCrossed />} title="No sales on this day" /> : q.data.top.map((t, i) => (
              <div key={t.name} className="m-item" style={{ cursor: 'default' }}><span className="muted">{i + 1}</span><span className="grow t">{t.name}</span><span className="muted">{t.sold} sold</span><b>{inr(t.amountPaise)}</b></div>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}

interface Order { id: string; qty: number; status: string; note: string; item: string; amountPaise: number; firstName: string; lastName: string; sectionLabel: string }
const TONE: Record<string, 'info' | 'warn' | 'ok' | 'neutral'> = { placed: 'info', ready: 'warn', collected: 'ok', cancelled: 'neutral' };

function Preorders() {
  const toast = useToast();
  const refresh = useRefresh('canteen');
  const [date, setDate] = useState(todayLocal());
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState('');
  const q = useApi<{ items: Order[]; prep: { item: string; qty: number }[] }>(['canteen', 'preorders', date], '/canteen/preorders', { date }, { staleTime: 0 });
  const move = async (o: Order, status: 'ready' | 'collected' | 'cancelled') => {
    setBusyId(o.id);
    try { await api(`/canteen/preorders/${o.id}/status`, { body: { status } }); toast.ok(status === 'ready' ? 'Marked ready; parent notified' : status === 'collected' ? 'Handed over' : 'Cancelled'); } catch (e) { toast.error(e); } finally { setBusyId(''); refresh(); }
  };
  return (
    <div className="col gap-12">
      <div className="row"><Field label="Day" htmlFor="p-date"><Input id="p-date" type="date" value={date} min={todayLocal()} onChange={(e) => setDate(e.target.value)} /></Field><span className="grow" /><Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>New pre-order</Button></div>
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={3} /> : (
        <>
          {q.data.prep.length > 0 && <Alert tone="info" title="To prepare">{q.data.prep.map((p) => `${p.qty} × ${p.item}`).join(' · ')}</Alert>}
          <Card title="Queue" pad={false}>
            {q.data.items.length === 0 ? <Empty icon={<UtensilsCrossed />} title="No pre-orders for this day" /> : q.data.items.map((o) => (
              <div key={o.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow" style={{ minWidth: 180 }}>
                  <div className="t">{o.qty} × {o.item} · {inr(o.amountPaise)}</div>
                  <div className="s">{fullName(o)} · {o.sectionLabel}{o.note ? ` · ${o.note}` : ''}</div>
                  <div className="mt-4"><Badge tone={TONE[o.status] ?? 'neutral'}>{o.status}</Badge></div>
                </div>
                {(o.status === 'placed' || o.status === 'ready') && (
                  <div className="row">
                    <Button size="sm" disabled={busyId === o.id} onClick={() => move(o, 'cancelled')}>Cancel</Button>
                    {o.status === 'placed' && <Button size="sm" disabled={busyId === o.id} onClick={() => move(o, 'ready')}>Ready</Button>}
                    <Button size="sm" variant="primary" disabled={busyId === o.id} onClick={() => move(o, 'collected')}>Collected</Button>
                  </div>
                )}
              </div>
            ))}
          </Card>
        </>
      )}
      {adding && <PreorderForm date={date} onClose={() => setAdding(false)} onDone={refresh} />}
    </div>
  );
}

function PreorderForm({ date, onClose, onDone }: { date: string; onClose: () => void; onDone: () => void }) {
  const [kid, setKid] = useState<Kid | null>(null);
  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const menu = useApi<{ items: Item[] }>(['canteen', 'items'], '/canteen/items');
  const items = (menu.data?.items ?? []).filter((i) => i.available);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!kid || !(itemId || items[0])) { setErr('Pick a student and an item.'); return; }
    setBusy(true); setErr(null);
    try { await api('/canteen/preorders', { body: { studentId: kid.id, itemId: itemId || items[0]!.id, qty: Number(qty) || 1, forDate: date, note } }); onDone(); onClose(); }
    catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New pre-order" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="pre-form" loading={busy}>Place order</Button></>}>
      <form id="pre-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        {kid ? <div className="row"><b className="grow">{fullName(kid)}</b><Button size="sm" onClick={() => setKid(null)}>Change</Button></div> : <StudentFind onPick={setKid} />}
        <Field label="Item" htmlFor="p-item"><Select id="p-item" value={itemId || items[0]?.id || ''} onChange={(e) => setItemId(e.target.value)}>{items.map((i) => <option key={i.id} value={i.id}>{i.name} · {inr(i.pricePaise)}</option>)}</Select></Field>
        <div className="form-grid">
          <Field label="Quantity" htmlFor="p-qty"><Input id="p-qty" type="number" min={1} max={20} value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Note (optional)" htmlFor="p-note"><Input id="p-note" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <p className="tiny muted">For {date}. Paid at the counter when collected.</p>
      </form>
    </Modal>
  );
}

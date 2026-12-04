import { useState } from 'react';
import { Boxes, Plus, QrCode, Wrench } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, inr, rupeesToPaise } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Segmented, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, opt, useRefresh } from '../kit';

type Tab = 'stock' | 'requests' | 'orders' | 'assets' | 'tickets' | 'shop';

export default function StorePage() {
  const [tab, setTab] = useState<Tab>('stock');
  return (
    <Page title="Store & maintenance">
      <div className="col gap-12">
        <div className="row-wrap">
          <Segmented value={tab} onChange={setTab} ariaLabel="Section" items={[
            { value: 'stock', label: 'Stock' }, { value: 'requests', label: 'Requests' }, { value: 'orders', label: 'Goods receipt' },
            { value: 'assets', label: 'Assets' }, { value: 'tickets', label: 'Tickets' }, { value: 'shop', label: 'Parent orders' },
          ]} />
        </div>
        {tab === 'stock' ? <Stock /> : tab === 'requests' ? <Requests /> : tab === 'orders' ? <Orders /> : tab === 'assets' ? <Assets /> : tab === 'tickets' ? <Tickets /> : <ParentOrders />}
      </div>
    </Page>
  );
}

interface Item { id: string; name: string; unit: string; stock: number; reorderLevel: number; hazard: boolean; low: boolean; pricePaise: number | null; sellable: boolean }

function Stock() {
  const toast = useToast();
  const refresh = useRefresh('store');
  const [modal, setModal] = useState<'item' | 'issue' | null>(null);
  const [pricing, setPricing] = useState<Item | null>(null);
  const q = useApi<{ items: Item[]; low: Item[] }>(['store', 'items'], '/store/items', undefined, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      {q.data.low.length > 0 && <Alert tone="warn" title="Below re-order level">{q.data.low.map((i) => `${i.name} (${i.stock} ${i.unit})`).join(' · ')}</Alert>}
      <div className="row">
        <Button variant="primary" onClick={() => setModal('issue')} disabled={!q.data.items.length}>Issue stock</Button>
        <Button icon={<Plus />} onClick={() => setModal('item')}>Add item</Button>
      </div>
      <Card pad={false}>
        {q.data.items.length === 0 ? <Empty icon={<Boxes />} title="No items yet" /> : q.data.items.map((i) => (
          <div key={i.id} className="m-item" style={{ cursor: 'default' }}>
            <div className="grow"><div className="t">{i.name}</div><div className="s">{i.stock} {i.unit} in stock · re-order at {i.reorderLevel}</div></div>
            {i.sellable && i.pricePaise !== null && <Badge tone="ok">Parents: {inr(i.pricePaise)}</Badge>}
            <Button size="sm" onClick={() => setPricing(i)}>Price</Button>
            {i.hazard && <Badge tone="bad">Hazard · lab only</Badge>}
            {i.low && <Badge tone="warn">Low</Badge>}
          </div>
        ))}
      </Card>
      {pricing && (
        <FormModal title={`Price of ${pricing.name}`} onClose={() => setPricing(null)}
          initial={{ price: pricing.pricePaise !== null ? String(pricing.pricePaise / 100) : '', sellable: pricing.sellable ? 'yes' : 'no' }}
          fields={[{ key: 'price', label: 'Price per unit ₹', type: 'money', required: true }, { key: 'sellable', label: 'Parents can order it', type: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }] }]}
          onSubmit={async (v) => { await api(`/store/items/${pricing.id}/price`, { method: 'PUT', body: { pricePaise: rupeesToPaise(v.price), sellable: v.sellable === 'yes' } }); refresh(); }} />
      )}
      {modal === 'item' && (
        <FormModal title="Add item" onClose={() => setModal(null)}
          fields={[
            { key: 'name', label: 'Name', required: true }, { key: 'unit', label: 'Unit', placeholder: 'pcs, packs, boxes' },
            { key: 'stock', label: 'Opening stock', type: 'number' }, { key: 'reorderLevel', label: 'Re-order level', type: 'number' },
            { key: 'hazard', label: 'Hazard item?', type: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes (labs only)' }] },
          ]}
          onSubmit={async (v) => {
            await api('/store/items', { body: { name: v.name, unit: v.unit || 'pcs', stock: Number(v.stock) || 0, reorderLevel: Number(v.reorderLevel) || 0, hazard: v.hazard === 'yes' } });
            refresh();
          }} />
      )}
      {modal === 'issue' && (
        <FormModal title="Issue stock" onClose={() => setModal(null)}
          fields={[
            { key: 'department', label: 'To department', required: true, placeholder: 'Science labs' }, { key: 'receivedBy', label: 'Received by', required: true },
            { key: 'itemId', label: 'Item', type: 'select', options: q.data.items.map((i) => ({ value: i.id, label: `${i.name} (${i.stock})` })) },
            { key: 'qty', label: 'Quantity', type: 'number', required: true },
          ]}
          onSubmit={async (v) => {
            const r = await api<{ belowReorder: string[] }>('/store/issues', { body: { department: v.department, receivedBy: v.receivedBy, lines: [{ itemId: v.itemId, qty: Number(v.qty) }] } });
            toast.ok(r.belowReorder.length ? `Issued. ${r.belowReorder.join(', ')} is below re-order level.` : 'Issued');
            refresh();
          }} />
      )}
    </>
  );
}

function Requests() {
  const toast = useToast();
  const refresh = useRefresh('store');
  const [adding, setAdding] = useState(false);
  const q = useApi<{ id: string; itemName: string; qty: number; estPaise: number; reason: string; status: string; approver: string }[]>(['store', 'requests'], '/store/requests', undefined, { staleTime: 0 });
  const decide = async (id: string, decision: 'approved' | 'rejected') => {
    try { await api(`/store/requests/${id}/decide`, { body: { decision } }); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="row"><Button variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>New request</Button></div>
      <Card pad={false}>
        {q.data.length === 0 ? <Empty title="No requests" /> : q.data.map((r) => (
          <div key={r.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{r.itemName} × {r.qty} · {inr(r.estPaise)}</div><div className="s">{r.reason || '—'} · approver: {r.approver}</div></div>
            {r.status === 'pending'
              ? <div className="row"><Button size="sm" onClick={() => decide(r.id, 'rejected')}>Reject</Button><Button size="sm" variant="primary" onClick={() => decide(r.id, 'approved')}>Approve</Button></div>
              : <Badge tone={r.status === 'approved' ? 'ok' : 'bad'}>{r.status}</Badge>}
          </div>
        ))}
      </Card>
      {adding && (
        <FormModal title="Purchase request" onClose={() => setAdding(false)}
          fields={[
            { key: 'itemName', label: 'Item', required: true }, { key: 'qty', label: 'Quantity', type: 'number', required: true },
            { key: 'est', label: 'Estimated cost ₹', type: 'money', required: true }, { key: 'neededBy', label: 'Needed by', type: 'date' },
            { key: 'reason', label: 'Reason', type: 'textarea' },
          ]}
          onSubmit={async (v) => {
            await api('/store/requests', { body: { itemName: v.itemName, qty: Number(v.qty), estPaise: rupeesToPaise(v.est), neededBy: opt(v.neededBy), reason: v.reason } });
            refresh();
          }} />
      )}
    </>
  );
}

interface Po { id: string; number: string; vendor: string; status: string; orderedOn: string; lines: { id: string; itemName: string; orderedQty: number; receivedQty: number }[] }

function Orders() {
  const toast = useToast();
  const refresh = useRefresh('store');
  const [adding, setAdding] = useState(false);
  const [recv, setRecv] = useState<Record<string, string>>({});
  const q = useApi<Po[]>(['store', 'pos'], '/store/pos', undefined, { staleTime: 0 });
  const post = async (po: Po) => {
    const lines = po.lines.map((l) => ({ lineId: l.id, received: Number(recv[l.id] ?? 0) })).filter((l) => l.received > 0);
    if (!lines.length) return;
    try {
      const r = await api<{ status: string; payablePaise: number }>(`/store/pos/${po.id}/grn`, { body: { lines } });
      toast.ok(`${r.status === 'closed' ? 'Fully received' : 'Partly received'}. The bill is payable for ${inr(r.payablePaise)}.`);
      setRecv({});
    } catch (e) { toast.error(e); } finally { refresh(); }
  };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>Record purchase order</Button></div>
      {q.data.length === 0 ? <Empty title="No purchase orders" /> : q.data.map((po) => (
        <Card key={po.id} title={`${po.number} · ${po.vendor}`} actions={<Badge tone={po.status === 'closed' ? 'ok' : 'warn'}>{po.status}</Badge>}>
          {po.lines.map((l) => (
            <div key={l.id} className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
              <span>{l.itemName} <span className="muted">· {l.receivedQty} of {l.orderedQty}</span></span>
              {l.receivedQty < l.orderedQty && po.status !== 'closed' && (
                <Input style={{ width: 90 }} type="number" min={0} max={l.orderedQty - l.receivedQty} placeholder="Arrived" aria-label={`Received ${l.itemName}`}
                  value={recv[l.id] ?? ''} onChange={(e) => setRecv({ ...recv, [l.id]: e.target.value })} />
              )}
            </div>
          ))}
          {po.status !== 'closed' && <div className="mt-4"><Button variant="primary" onClick={() => post(po)}>Post goods receipt</Button></div>}
        </Card>
      ))}
      {adding && (
        <FormModal title="Purchase order" onClose={() => setAdding(false)}
          fields={[
            { key: 'number', label: 'PO number', required: true }, { key: 'vendor', label: 'Vendor', required: true }, { key: 'itemName', label: 'Item', required: true },
            { key: 'qty', label: 'Quantity', type: 'number', required: true }, { key: 'unit', label: 'Price per unit ₹', type: 'money' },
          ]}
          onSubmit={async (v) => {
            await api('/store/pos', { body: { number: v.number, vendor: v.vendor, lines: [{ itemName: v.itemName, qty: Number(v.qty), unitPaise: v.unit ? rupeesToPaise(v.unit) : 0 }] } });
            refresh();
          }} />
      )}
    </>
  );
}

interface Asset {
  id: string; tag: string; name: string; location: string; status: string; costPaise: number; bookValuePaise: number;
  warrantyEnded: boolean | null; warrantyUntil: string | null; history: { id: string; note: string; onDate: string; costPaise: number }[];
}

function Assets() {
  const toast = useToast();
  const refresh = useRefresh('store');
  const [tag, setTag] = useState('');
  const [modal, setModal] = useState<'add' | 'move' | 'ticket' | 'service' | null>(null);
  const q = useApi<Asset>(['store', 'asset', tag], tag.trim().length >= 3 ? `/store/assets/by-tag/${encodeURIComponent(tag.trim())}` : null, undefined, { staleTime: 0, retry: false });
  const a = q.data;
  return (
    <>
      <div className="row">
        <Field label="Asset tag (scan or type)" htmlFor="as-tag"><Input id="as-tag" placeholder="AST-0841" value={tag} onChange={(e) => setTag(e.target.value)} /></Field>
        <Button icon={<Plus />} onClick={() => setModal('add')}>Register asset</Button>
      </div>
      {!a ? <Empty icon={<QrCode />} title={tag.trim().length >= 3 && q.isError ? 'No asset with this tag' : 'Type or scan a tag'} /> : (
        <>
          <Card title={`${a.name} · ${a.tag}`} actions={<Badge tone={a.status === 'in_use' ? 'ok' : a.status === 'repair' ? 'warn' : ''}>{a.status.replace('_', ' ')}</Badge>}>
            <div className="s">{a.location || 'No location'}</div>
            <div className="grid-3 mt-4">
              <div><div className="tiny muted">Cost</div><b>{inr(a.costPaise)}</b></div>
              <div><div className="tiny muted">Book value</div><b>{inr(a.bookValuePaise)}</b></div>
              <div><div className="tiny muted">Warranty</div><b>{a.warrantyUntil ? (a.warrantyEnded ? `Ended ${fmtDate(a.warrantyUntil, 'short')}` : fmtDate(a.warrantyUntil, 'short')) : '—'}</b></div>
            </div>
            <div className="row mt-4">
              <Button onClick={() => setModal('move')}>Move location</Button>
              <Button onClick={() => setModal('service')}>Log service</Button>
              <Button variant="primary" icon={<Wrench />} onClick={() => setModal('ticket')}>Raise ticket</Button>
            </div>
          </Card>
          <Card title="History" pad={false}>
            {a.history.length === 0 ? <Empty title="No history yet" /> : a.history.map((h) => (
              <div key={h.id} className="m-item" style={{ cursor: 'default' }}>
                <div className="grow"><div className="t">{h.note}</div><div className="s">{fmtDate(h.onDate, 'short')}{h.costPaise ? ` · ${inr(h.costPaise)}` : ''}</div></div>
              </div>
            ))}
          </Card>
        </>
      )}
      {modal === 'add' && (
        <FormModal title="Register asset" onClose={() => setModal(null)}
          fields={[
            { key: 'tag', label: 'Tag', required: true }, { key: 'name', label: 'Name', required: true }, { key: 'location', label: 'Location' },
            { key: 'cost', label: 'Cost ₹', type: 'money', required: true }, { key: 'purchasedOn', label: 'Purchased on', type: 'date', required: true },
            { key: 'warrantyUntil', label: 'Warranty until', type: 'date' },
          ]}
          onSubmit={async (v) => {
            await api('/store/assets', { body: { tag: v.tag, name: v.name, location: v.location, costPaise: rupeesToPaise(v.cost), purchasedOn: v.purchasedOn, warrantyUntil: opt(v.warrantyUntil) } });
            setTag(v.tag); toast.ok('Asset registered'); refresh();
          }} />
      )}
      {a && modal === 'move' && (
        <FormModal title="Move asset" onClose={() => setModal(null)} fields={[{ key: 'location', label: 'New location', required: true }]}
          onSubmit={async (v) => { await api(`/store/assets/${a.id}/move`, { body: { location: v.location } }); refresh(); }} />
      )}
      {a && modal === 'service' && (
        <FormModal title="Log service" onClose={() => setModal(null)} fields={[{ key: 'note', label: 'What was done', required: true }, { key: 'cost', label: 'Cost ₹', type: 'money' }]}
          onSubmit={async (v) => { await api(`/store/assets/${a.id}/service`, { body: { note: v.note, costPaise: v.cost ? rupeesToPaise(v.cost) : 0 } }); refresh(); }} />
      )}
      {a && modal === 'ticket' && (
        <FormModal title="Raise ticket" onClose={() => setModal(null)} fields={[{ key: 'title', label: 'Problem', required: true }, { key: 'detail', label: 'Details', type: 'textarea' }]}
          onSubmit={async (v) => { await api('/store/tickets', { body: { title: v.title, detail: v.detail, assetId: a.id } }); toast.ok('Ticket raised'); refresh(); }} />
      )}
    </>
  );
}

function Tickets() {
  const refresh = useRefresh('store');
  const toast = useToast();
  const q = useApi<{ id: string; title: string; detail: string; source: string; status: string }[]>(['store', 'tickets'], '/store/tickets', undefined, { staleTime: 0 });
  const done = async (id: string) => {
    try { await api(`/store/tickets/${id}/done`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <Card pad={false}>
      {q.data.length === 0 ? <Empty icon={<Wrench />} title="No tickets" /> : q.data.map((t) => (
        <div key={t.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
          <div className="grow"><div className="t">{t.title}</div><div className="s">{t.detail || '—'} · from {t.source}</div></div>
          {t.status === 'open' ? <Button size="sm" onClick={() => done(t.id)}>Mark done</Button> : <Badge tone="ok">Done</Badge>}
        </div>
      ))}
    </Card>
  );
}

function ParentOrders() {
  const toast = useToast();
  const refresh = useRefresh('store');
  const q = useApi<{ id: string; status: string; totalPaise: number; createdAt: string; firstName: string; lastName: string; lines: { name: string; qty: number }[] }[]>(
    ['store', 'orders'], '/store/orders', { status: 'all' }, { staleTime: 0 });
  const step = async (id: string, what: 'ready' | 'collected') => { try { await api(`/store/orders/${id}/${what}`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); } };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <Card pad={false}>
      {q.data.length === 0 ? <Empty title="No orders from parents" /> : q.data.map((o) => (
        <div key={o.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
          <div className="grow"><div className="t">{o.firstName} {o.lastName} · {inr(o.totalPaise)}</div><div className="s">{o.lines?.map((l) => `${l.name} × ${l.qty}`).join(', ')} · {fmtDate(o.createdAt, 'short')}</div></div>
          {o.status === 'placed' ? <Button size="sm" variant="primary" onClick={() => step(o.id, 'ready')}>Pack (takes stock)</Button>
            : o.status === 'ready' ? <Button size="sm" variant="primary" onClick={() => step(o.id, 'collected')}>Handed over, paid</Button>
              : <Badge tone={o.status === 'cancelled' ? 'bad' : 'ok'}>{o.status}</Badge>}
        </div>
      ))}
    </Card>
  );
}

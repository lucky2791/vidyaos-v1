import { lazy, Suspense, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bus, Plus, Trash2 } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtTime, fullName, timeAgo } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, Spinner, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

const BusMap = lazy(() => import('./BusMap'));

interface Route {
  id: string; name: string; vehicleNo: string; driverId: string | null; driverName: string | null; riders: number;
  direction: 'pickup' | 'drop' | null; startedAt: string | null; lat: number | null; lng: number | null; locatedAt: string | null;
}
interface Detail {
  stops: { id: string; name: string }[];
  riders: { studentId: string; name: string; sectionLabel: string; stopId: string | null }[];
}

export default function TransportPage() {
  const [editing, setEditing] = useState<Route | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const q = useApi<Route[]>(['transport', 'routes'], '/transport/routes', undefined, { staleTime: 0, refetchInterval: 15_000 });
  const selected = q.data?.find((r) => r.id === open);

  return (
    <Page title="School buses" sub="Routes, riders and running trips">
      <div className="col gap-12" style={{ maxWidth: 820 }}>
        <div><Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Add route</Button></div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList />
          : q.data.length === 0 ? <Card pad={false}><Empty icon={<Bus />} title="No bus routes yet">Add a route, then give it a driver, stops and students. Create the driver under Staff &amp; roles with the Driver role.</Empty></Card>
          : q.data.map((r) => (
            <Card key={r.id}>
              <div className="col gap-12">
                <div className="row between">
                  <div style={{ minWidth: 0 }}>
                    <div className="bold">{r.name} · {r.vehicleNo}</div>
                    <div className="small muted">{r.driverName ?? 'No driver yet'} · {r.riders} {r.riders === 1 ? 'student' : 'students'}</div>
                  </div>
                  {r.direction ? <Badge tone="ok">{r.direction === 'pickup' ? 'Pickup' : 'Drop'} since {fmtTime(r.startedAt!)}</Badge> : <Badge>Not running</Badge>}
                </div>
                <div className="row-wrap">
                  <Button size="sm" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>Stops and students</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit route</Button>
                </div>
                {r.lat !== null && r.lng !== null && (
                  <>
                    <Suspense fallback={<Spinner />}><BusMap lat={r.lat} lng={r.lng} height={220} /></Suspense>
                    <div className="tiny muted">Last seen {timeAgo(r.locatedAt!)}</div>
                  </>
                )}
                {selected?.id === r.id && <RouteDetail routeId={r.id} />}
              </div>
            </Card>
          ))}
      </div>
      {editing && <RouteForm route={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function RouteForm({ route, onClose }: { route: Route | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { ask, dialog } = useConfirm();
  const drivers = useApi<{ id: string; name: string }[]>(['transport', 'drivers'], '/transport/drivers', undefined, { staleTime: 0 });
  const [f, setF] = useState({ name: route?.name ?? '', vehicleNo: route?.vehicleNo ?? '', driverId: route?.driverId ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const send = async (work: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try {
      await work();
      await qc.invalidateQueries({ queryKey: ['transport'] });
      onClose();
    } catch (e) { setErr(errorMessage(e)); setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(() => api(route ? `/transport/routes/${route.id}` : '/transport/routes', { method: route ? 'PUT' : 'POST', body: { ...f, driverId: f.driverId || null } }));
  };
  const remove = async () => {
    if (!(await ask({ title: 'Delete this route?', body: 'Its stops, riders and past trips are removed.', confirm: 'Delete', danger: true }))) return;
    await send(() => api(`/transport/routes/${route!.id}`, { method: 'DELETE' }));
  };

  return (
    <Modal open onClose={onClose} title={route ? 'Edit route' : 'Add route'}
      footer={<>{route && <Button variant="ghost" icon={<Trash2 />} onClick={remove}>Delete</Button>}<Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="route-form" loading={busy}>Save</Button></>}>
      <form id="route-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Route name" htmlFor="r-name"><Input id="r-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={60} placeholder="e.g. Route 2 · Lanka" /></Field>
        <Field label="Vehicle number" htmlFor="r-veh"><Input id="r-veh" value={f.vehicleNo} onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} required minLength={2} maxLength={20} /></Field>
        <Field label="Driver" htmlFor="r-driver">
          <Select id="r-driver" value={f.driverId} onChange={(e) => setF({ ...f, driverId: e.target.value })}>
            <option value="">No driver yet</option>
            {drivers.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
      </form>
      {dialog}
    </Modal>
  );
}

function RouteDetail({ routeId }: { routeId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useApi<Detail>(['transport', 'route', routeId], `/transport/routes/${routeId}`, undefined, { staleTime: 0 });
  const [stop, setStop] = useState('');
  const [search, setSearch] = useState('');
  const found = useApi<{ items: { id: string; firstName: string; lastName: string; className: string; sectionName: string }[] }>(
    ['transport', 'search', search], search.trim().length >= 2 ? '/students' : null, { search: search.trim(), pageSize: 6, status: 'active' }, { staleTime: 0 });

  const run = async (work: () => Promise<unknown>) => {
    try { await work(); } catch (e) { toast.error(e); }
    await qc.invalidateQueries({ queryKey: ['transport'] });
  };
  if (!q.data) return q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <SkeletonList rows={2} />;
  const { stops, riders } = q.data;
  const saveStops = (next: { id?: string; name: string }[]) => run(() => api(`/transport/routes/${routeId}/stops`, { method: 'PUT', body: { stops: next } }));
  const setRider = (studentId: string, stopId: string | null) => run(() => api(`/transport/riders/${studentId}`, { method: 'PUT', body: { routeId, stopId } }));
  const onRoute = new Set(riders.map((r) => r.studentId));

  return (
    <div className="col gap-12">
      <div className="bold">Stops, in order</div>
      <div className="row-wrap">
        {stops.map((s) => (
          <Badge key={s.id}>{s.name}
            <button type="button" aria-label={`Remove stop ${s.name}`} onClick={() => saveStops(stops.filter((x) => x.id !== s.id))} style={{ border: 0, background: 'none', cursor: 'pointer', color: 'inherit', marginLeft: 6 }}>×</button>
          </Badge>
        ))}
        {stops.length === 0 && <span className="small muted">No stops yet</span>}
      </div>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void saveStops([...stops, { name: stop.trim() }]).then(() => setStop('')); }}>
        <Input aria-label="New stop name" placeholder="Add a stop" value={stop} onChange={(e) => setStop(e.target.value)} maxLength={60} />
        <Button type="submit" disabled={stop.trim().length < 2}>Add stop</Button>
      </form>

      <div className="bold">Students ({riders.length})</div>
      <Input aria-label="Find a student to add" placeholder="Find a student to add (name or admission no.)" value={search} onChange={(e) => setSearch(e.target.value)} />
      {found.data && search.trim().length >= 2 && (
        <div className="col" style={{ gap: 4 }}>
          {found.data.items.filter((s) => !onRoute.has(s.id)).map((s) => (
            <div key={s.id} className="row between">
              <span>{fullName(s)} · {s.className}-{s.sectionName}</span>
              <Button size="sm" onClick={() => { setSearch(''); void setRider(s.id, null); }}>Add</Button>
            </div>
          ))}
          {found.data.items.length === 0 && <span className="small muted">No student found</span>}
        </div>
      )}
      {riders.map((r) => (
        <div key={r.studentId} className="row-wrap" style={{ gap: 8 }}>
          <span className="grow" style={{ minWidth: 180 }}>{r.name} · {r.sectionLabel}</span>
          <Select aria-label={`Stop of ${r.name}`} value={r.stopId ?? ''} onChange={(e) => setRider(r.studentId, e.target.value || null)} style={{ maxWidth: 160 }}>
            <option value="">No stop</option>
            {stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Button size="sm" variant="ghost" aria-label={`Remove ${r.name} from bus`} icon={<Trash2 />} onClick={() => run(() => api(`/transport/riders/${r.studentId}`, { method: 'DELETE' }))} />
        </div>
      ))}
    </div>
  );
}

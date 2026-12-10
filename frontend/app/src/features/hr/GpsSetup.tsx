import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Button, Card, Empty, ErrorState, Field, Input, Select, SkeletonList, Switch, useConfirm, useToast } from '@/ui';

interface Setup {
  enabled: boolean; lat: number | null; lng: number | null; radiusM: number; lateAfter: string; checkOut: boolean; oneDevice: boolean;
  today: { userId: string; name: string; inTime: string; distanceM: number; outTime: string | null }[];
  phones: { userId: string; name: string; deviceName: string }[];
}

/** Where the school is, for staff who check in from the app. Checking in itself is done in the app. */
export default function GpsSetup() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = useApi<Setup>(['hr', 'gps'], '/hr/gps/settings', undefined, { staleTime: 0 });
  const [finding, setFinding] = useState(false);
  const d = q.data;
  if (q.error && !d) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonList />;

  const run = async (action: () => Promise<unknown>, done: string) => {
    try { await action(); toast.ok(done); } catch (e) { toast.error(e); }
    await qc.invalidateQueries({ queryKey: ['hr', 'gps'] });
  };
  const save = (change: Partial<Setup>, done = 'Saved') => {
    const { enabled, lat, lng, radiusM, lateAfter, checkOut, oneDevice } = { ...d, ...change };
    return run(() => api('/hr/gps/settings', { method: 'PUT', body: { enabled, lat, lng, radiusM, lateAfter, checkOut, oneDevice } }), done);
  };
  const here = () => {
    setFinding(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setFinding(false); void save({ lat: p.coords.latitude, lng: p.coords.longitude }, `Location saved (within ${Math.round(p.coords.accuracy)} m)`); },
      () => { setFinding(false); toast.error(new Error('Your location could not be read. Allow location for this site.')); },
      { enableHighAccuracy: true, timeout: 30_000 },
    );
  };

  return (
    <div className="col gap-12">
      <Alert tone="info">Staff check in from the VidyaOS app on their phone, and only within the distance you set here. GPS can be a few metres off, and is not as sure as a card or fingerprint machine.</Alert>
      <Card title="School location">
        <div className="col gap-12">
          <div className="small muted">{d.lat === null ? 'Not set yet. Open this page inside the school and press the button.' : <>Set: {d.lat.toFixed(5)}, {d.lng!.toFixed(5)} · <a href={`https://www.google.com/maps?q=${d.lat},${d.lng}`} target="_blank" rel="noreferrer">See on map</a></>}</div>
          <div><Button icon={<MapPin />} loading={finding} onClick={here}>The school is here</Button></div>
          <Field label="Allowed distance" htmlFor="gps-radius">
            <Select id="gps-radius" value={d.radiusM} style={{ width: 200 }} onChange={(e) => save({ radiusM: Number(e.target.value) })}>
              {[...new Set([50, 100, 150, 200, 300, 500, 1000, d.radiusM])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} metres</option>)}
            </Select>
          </Field>
          <Field label="Late after" hint="Empty uses the time set for the attendance machine." htmlFor="gps-late">
            <Input id="gps-late" type="time" defaultValue={d.lateAfter} style={{ width: 200 }} onBlur={(e) => e.target.value !== d.lateAfter && save({ lateAfter: e.target.value })} />
          </Field>
          <div className="row" style={{ justifyContent: 'space-between' }}><span>Phone attendance is on</span><Switch label="Phone attendance is on" checked={d.enabled} disabled={d.lat === null} onChange={(v) => save({ enabled: v })} /></div>
          <div className="row" style={{ justifyContent: 'space-between' }}><span>Staff also check out</span><Switch label="Staff also check out" checked={d.checkOut} onChange={(v) => save({ checkOut: v })} /></div>
          <div className="row" style={{ justifyContent: 'space-between' }}><span>One staff member, one phone</span><Switch label="One staff member, one phone" checked={d.oneDevice} onChange={(v) => save({ oneDevice: v })} /></div>
        </div>
      </Card>
      <Card title="Checked in today" pad={false}>
        {d.today.length === 0 ? <Empty title="Nobody yet" /> : d.today.map((p) => (
          <div key={p.userId} className="m-item">
            <div className="grow"><div className="t">{p.name}</div><div className="s">{p.distanceM} m from school</div></div>
            <span className="bold num">{p.inTime}{p.outTime ? ` – ${p.outTime}` : ''}</span>
          </div>
        ))}
      </Card>
      {d.phones.length > 0 && (
        <Card title="Registered phones" pad={false}>
          {d.phones.map((p) => (
            <div key={p.userId} className="m-item">
              <div className="grow"><div className="t">{p.name}</div><div className="s">{p.deviceName}</div></div>
              <Button size="sm" onClick={async () => {
                if (await confirm.ask({ title: `Reset ${p.name}'s phone?`, body: 'The next check-in registers the phone it comes from.', confirm: 'Reset' })) {
                  void run(() => api(`/hr/gps/devices/${p.userId}`, { method: 'DELETE' }), 'Phone reset');
                }
              }}>Reset</Button>
            </div>
          ))}
        </Card>
      )}
      {confirm.dialog}
    </div>
  );
}

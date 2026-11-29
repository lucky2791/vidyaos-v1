import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bus, Play, Square } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtTime } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, SkeletonList, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

type Status = 'boarded' | 'dropped' | 'absent' | null;
interface Rider { studentId: string; name: string; sectionLabel: string; stopName: string | null; status: Status }
interface Today {
  routes: { id: string; name: string; vehicleNo: string; riders: number }[];
  trip: { id: string; routeName: string; vehicleNo: string; direction: 'pickup' | 'drop'; startedAt: string; riders: Rider[] } | null;
}

const SEND_EVERY_MS = 10_000;

/**
 * Sends the phone's position while a trip is running and this screen is open.
 * A web app cannot read location with the screen locked, so the screen is kept awake.
 */
function useShareLocation(tripId: string | undefined) {
  const [state, setState] = useState<{ sentAt: string | null; problem: string | null }>({ sentAt: null, problem: null });

  useEffect(() => {
    if (!tripId) return;
    let stopped = false;
    const fail = (problem: string) => { if (!stopped) setState((s) => ({ ...s, problem })); };
    const send = () => {
      if (!navigator.geolocation) return fail('This phone or browser cannot share its location.');
      navigator.geolocation.getCurrentPosition(
        async ({ coords }) => {
          if (stopped) return;
          try {
            await api(`/driver/trips/${tripId}/location`, { body: { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy } });
            if (!stopped) setState({ sentAt: new Date().toISOString(), problem: null });
          } catch {
            fail('Could not send the location. Check the internet connection.');
          }
        },
        (e) => fail(e.code === e.PERMISSION_DENIED ? 'Location is blocked. Allow location for this app in the phone settings.' : 'Waiting for a GPS signal…'),
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: SEND_EVERY_MS },
      );
    };

    let lock: { release: () => Promise<void> } | null = null;
    const stayAwake = async () => {
      try { lock = await (navigator as any).wakeLock?.request('screen') ?? null; } catch { /* not allowed: the warning on screen covers it */ }
    };
    // The wake lock is dropped whenever the app is hidden, so ask again on return.
    const onVisible = () => { if (document.visibilityState === 'visible') { void stayAwake(); send(); } };

    void stayAwake();
    send();
    const timer = setInterval(send, SEND_EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, [tripId]);

  return state;
}

export default function DriverPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const q = useApi<Today>(['driver'], '/driver/today', undefined, { staleTime: 0 });
  const trip = q.data?.trip;
  const location = useShareLocation(trip?.id);

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    try { await work(); } catch (e) { toast.error(e); }
    await qc.invalidateQueries({ queryKey: ['driver'] });
    setBusy(null);
  };
  const start = (routeId: string, direction: 'pickup' | 'drop') => run(`${routeId}:${direction}`, () => api('/driver/trips', { body: { routeId, direction } }));
  const mark = (studentId: string, status: Status) => run(studentId, () => api(`/driver/trips/${trip!.id}/riders/${studentId}`, { method: 'PUT', body: { status } }));
  const end = async () => {
    const left = trip!.riders.filter((r) => r.status === 'boarded').length;
    if (!(await ask({ title: 'End this trip?', body: left ? `${left} student(s) are still marked as on board. Check the bus before leaving it.` : 'Parents will stop seeing the bus.', confirm: 'End trip', danger: left > 0 }))) return;
    await run('end', () => api(`/driver/trips/${trip!.id}/end`, { method: 'POST' }));
  };

  return (
    <Page title="My bus trips" sub={trip ? `${trip.routeName} · ${trip.vehicleNo}` : 'Start a trip when you set off'}>
      <div className="col gap-12" style={{ maxWidth: 640 }}>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList />
          : trip ? (
            <>
              <Alert tone={location.problem ? 'bad' : 'warn'} title={trip.direction === 'pickup' ? 'Morning pickup is running' : 'Drop home is running'}>
                {location.problem ?? (location.sentAt ? `Location sent at ${fmtTime(location.sentAt)}.` : 'Finding your location…')} Keep this screen open and the phone unlocked.
              </Alert>
              <Card title={`Students · ${trip.riders.filter((r) => r.status === 'boarded').length} on board`} pad={false}>
                {trip.riders.length === 0 ? <Empty title="No students on this route" /> : trip.riders.map((r) => (
                  <div key={r.studentId} className="m-item" style={{ cursor: 'default' }} role="group" aria-label={r.name}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="t">{r.name}</div>
                      <div className="s">{r.sectionLabel} · {r.stopName ?? 'No stop set'}</div>
                    </div>
                    {r.status === null ? (
                      <div className="row" style={{ gap: 6 }}>
                        <Button size="sm" variant="primary" loading={busy === r.studentId} onClick={() => mark(r.studentId, 'boarded')}>Got on</Button>
                        <Button size="sm" disabled={busy === r.studentId} onClick={() => mark(r.studentId, 'absent')}>Not coming</Button>
                      </div>
                    ) : (
                      <div className="row" style={{ gap: 6 }}>
                        {r.status === 'boarded'
                          ? <Button size="sm" variant="primary" loading={busy === r.studentId} onClick={() => mark(r.studentId, 'dropped')}>Got off</Button>
                          : <Badge tone={r.status === 'dropped' ? 'ok' : 'warn'}>{r.status === 'dropped' ? 'Got off' : 'Not coming'}</Badge>}
                        <Button size="sm" variant="ghost" disabled={busy === r.studentId} onClick={() => mark(r.studentId, null)}>Undo</Button>
                      </div>
                    )}
                  </div>
                ))}
              </Card>
              <Button size="lg" block icon={<Square />} loading={busy === 'end'} onClick={end}>End trip</Button>
            </>
          ) : q.data.routes.length === 0 ? (
            <Card pad={false}><Empty icon={<Bus />} title="No route yet">Ask the school office to give you a bus route.</Empty></Card>
          ) : q.data.routes.map((r) => (
            <Card key={r.id}>
              <div className="col gap-12">
                <div><div className="bold">{r.name}</div><div className="small muted">{r.vehicleNo} · {r.riders} {r.riders === 1 ? 'student' : 'students'}</div></div>
                <div className="row-wrap">
                  <Button variant="primary" icon={<Play />} loading={busy === `${r.id}:pickup`} onClick={() => start(r.id, 'pickup')}>Start pickup</Button>
                  <Button icon={<Play />} loading={busy === `${r.id}:drop`} onClick={() => start(r.id, 'drop')}>Start drop</Button>
                </div>
              </div>
            </Card>
          ))}
      </div>
      {dialog}
    </Page>
  );
}

import { lazy, Suspense, useEffect, useState } from 'react';
import { Bus } from 'lucide-react';
import { useApi } from '@/lib/query';
import { fmtTime, timeAgo } from '@/lib/format';
import { Alert, Badge, Card, Empty, ErrorState, SkeletonList, Spinner } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';

const BusMap = lazy(() => import('./BusMap'));

interface Info {
  route: { routeName: string; vehicleNo: string; driverName: string | null; stopName: string | null } | null;
  trip: { direction: 'pickup' | 'drop'; startedAt: string; lat: number | null; lng: number | null; locatedAt: string | null; childStatus: 'boarded' | 'dropped' | 'absent' | null; markedAt: string | null } | null;
}

const STATUS = { boarded: 'On the bus', dropped: 'Got off the bus', absent: 'Marked as not coming' } as const;

export default function ParentBus() {
  const { kids, child, select } = useChild();
  const q = useApi<Info>(['bus', child?.id], child ? `/parent/children/${child.id}/bus` : null, undefined, { staleTime: 0, refetchInterval: 10_000 });
  // Re-render while a trip is shown, so "last seen" stays honest even when nothing new arrives.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);

  const route = q.data?.route;
  const trip = q.data?.trip;
  const old = trip?.locatedAt ? now - Date.parse(trip.locatedAt) > 120_000 : false;

  return (
    <Page title="School bus" sub={child ? `For ${child.firstName}` : ' '} back>
      <div className="col gap-12" style={{ maxWidth: 720 }}>
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList rows={3} />
          : !route ? <Card pad={false}><Empty icon={<Bus />} title="No school bus">The school has not put {child?.firstName} on a bus route.</Empty></Card>
          : (
            <>
              <Card>
                <div className="col" style={{ gap: 4 }}>
                  <div className="bold">{route.routeName} · {route.vehicleNo}</div>
                  <div className="small muted">Stop: {route.stopName ?? 'not set'}{route.driverName ? ` · Driver: ${route.driverName}` : ''}</div>
                </div>
              </Card>
              {!trip ? <Card pad={false}><Empty icon={<Bus />} title="The bus is not on a trip">You will get a notification when it starts.</Empty></Card> : (
                <Card>
                  <div className="col gap-12">
                    <div className="row between">
                      <span className="bold">{trip.direction === 'pickup' ? 'Coming to school' : 'Going home'}</span>
                      {trip.childStatus ? <Badge tone={trip.childStatus === 'absent' ? 'warn' : 'ok'}>{STATUS[trip.childStatus]}{trip.markedAt ? ` · ${fmtTime(trip.markedAt)}` : ''}</Badge> : <Badge>Started {fmtTime(trip.startedAt)}</Badge>}
                    </div>
                    {trip.lat !== null && trip.lng !== null ? (
                      <>
                        {old && <Alert tone="warn">This position is old. The driver's phone may be off or without signal.</Alert>}
                        <Suspense fallback={<Spinner />}><BusMap lat={trip.lat} lng={trip.lng} /></Suspense>
                        <div className="tiny muted">Bus last seen {timeAgo(trip.locatedAt!)}</div>
                      </>
                    ) : <div className="small muted">Waiting for the bus to send its location…</div>}
                  </div>
                </Card>
              )}
            </>
          )}
      </div>
    </Page>
  );
}

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, CheckCircle2, ChevronRight, Clock, PartyPopper } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { fmtDate, todayLocal } from '@/lib/format';
import { Alert, Badge, Card, Empty, ErrorState, Input, Meter, SkeletonList } from '@/ui';
import { Page } from '@/layout/Shell';

/** Warms the offline cache with today's rosters of the teacher's own sections. */
export function usePrefetchRosters() {
  const { me } = useAuth();
  const qc = useQueryClient();
  useEffect(() => {
    const today = todayLocal();
    for (const s of me?.sections ?? []) {
      const params = { sectionId: s.id, date: today };
      void qc.prefetchQuery({ queryKey: ['roster', params], queryFn: () => api('/attendance/roster', { query: params }), staleTime: 60_000 });
    }
  }, [me, qc]);
}

export default function AttendancePage() {
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const [date, setDate] = useState(todayLocal());
  usePrefetchRosters();
  const q = useApi<any>(['attendance-sections', date], '/attendance/sections', { date }, { keep: true });
  const sections: any[] = q.data?.sections ?? [];
  const done = sections.filter((s) => s.total > 0 && s.marked >= s.total).length;

  const open = (id: string) => navigate(`/attendance/mark/${id}?date=${date}`);
  const picker = (
    <div className="input-icon" style={{ width: mobile ? '100%' : 200 }}>
      <CalendarDays />
      <Input type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
    </div>
  );

  return (
    <Page title="Attendance" sub={q.data ? `${fmtDate(date, 'long')} · ${done} of ${sections.length} sections complete` : fmtDate(date, 'long')} actions={picker}>
      {mobile && <div style={{ marginBottom: 12 }}>{picker}</div>}
      {q.data?.holiday && <div style={{ marginBottom: 16 }}><Alert tone="info" title="Holiday"><span className="row gap-4"><PartyPopper size={14} />{q.data.holiday} — attendance is not taken today.</span></Alert></div>}
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : sections.length === 0 ? (
        <Empty title="No sections assigned">You are not the class teacher of any section. Ask the admin to assign you.</Empty>
      ) : mobile ? (
        <div className="m-list">
          {sections.map((s) => {
            const complete = s.total > 0 && s.marked >= s.total;
            return (
              <button key={s.id} className="m-item" onClick={() => open(s.id)}>
                <span className="m-icon" style={complete ? { background: 'var(--ok-bg)', color: 'var(--ok)' } : undefined}>{complete ? <CheckCircle2 /> : <Clock />}</span>
                <span className="grow"><span className="t" style={{ display: 'block' }}>{s.className}-{s.name}</span><span className="s">{complete ? `${s.present} present · ${s.absent} absent` : s.marked ? `${s.marked}/${s.total} marked` : `${s.total} students · not marked`}</span></span>
                {!complete && !q.data.holiday && <Badge tone="warn">Mark</Badge>}
                <ChevronRight className="chev" />
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-4">
          {sections.map((s) => {
            const complete = s.total > 0 && s.marked >= s.total;
            return (
              <button key={s.id} className="card card-pad" style={{ textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 10 }} onClick={() => open(s.id)}>
                <div className="row between"><h3>{s.className}-{s.name}</h3>{complete ? <Badge tone="ok" dot>Done</Badge> : s.marked ? <Badge tone="warn" dot>Partly</Badge> : <Badge tone="bad" dot>Pending</Badge>}</div>
                <div className="small muted ellipsis">{s.classTeacherName ?? 'No class teacher'}</div>
                <Meter value={s.total ? (100 * s.marked) / s.total : 0} tone={complete ? 'ok' : 'warn'} />
                <div className="row between small"><span className="muted">{s.marked}/{s.total} marked</span><span><b style={{ color: 'var(--ok)' }}>{s.present}</b> P · <b style={{ color: 'var(--bad)' }}>{s.absent}</b> A</span></div>
              </button>
            );
          })}
        </div>
      )}
      {!mobile && <Card className="mt-16"><div className="small muted">Tip: on a phone, attendance can be marked without internet. It is saved on the device and syncs automatically when the connection returns.</div></Card>}
    </Page>
  );
}

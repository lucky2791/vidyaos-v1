import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, pct, STATUS_LABEL, todayLocal } from '@/lib/format';
import { Alert, Badge, Card, Empty, ErrorState, Meter, Spinner } from '@/ui';
import { Page } from '@/layout/Shell';
import { MonthCalendar } from '../attendance/MonthCalendar';
import { ChildSwitcher, useChild } from './common';

export default function ParentAttendance() {
  const { me } = useAuth();
  const mobile = useIsMobile();
  const { child, select } = useChild();
  const [month, setMonth] = useState(todayLocal().slice(0, 7));
  const q = useApi<any>(['parent-att', child?.id, month], child ? `/parent/children/${child.id}/attendance` : null, { month }, { keep: true });
  if (!child) return <Page title="Attendance"><Empty title="No children linked" /></Page>;
  const d = q.data;
  const ys = d?.yearSummary;
  const ms = d?.monthSummary;
  const low = ys?.percent !== null && ys?.percent < (d?.lowThreshold ?? 75);
  const absences = (d?.days ?? []).filter((x: any) => x.status !== 'P').slice().reverse();

  const summary = d && (
    <Card title={`${child.firstName}'s attendance`}>
      <div className="col gap-12">
        <div className="row between"><span className="muted">Academic year</span><span className="bold num" style={{ fontSize: 22, color: low ? 'var(--bad)' : 'var(--ok)' }}>{pct(ys.percent)}</span></div>
        <Meter value={ys.percent ?? 0} tone={low ? 'bad' : 'ok'} />
        {low && <Alert tone="warn">Attendance is below the school's required {d.lowThreshold}%. Please speak to the class teacher.</Alert>}
        <div className="grid grid-4" style={{ gap: 8, gridTemplateColumns: 'repeat(4, 1fr)' }}>
          {[['Present', ms.present, 'ok'], ['Absent', ms.absent, 'bad'], ['Late', ms.late, 'warn'], ['Half', ms.halfDay, 'info']].map(([k, v, t]) => (
            <div key={k as string} className="center card" style={{ padding: 8 }}><div className="bold num" style={{ fontSize: 18, color: `var(--${t})` }}>{v as number}</div><div className="tiny muted">{k}</div></div>
          ))}
        </div>
        <div className="small muted">This month: {pct(ms.percent)} over {ms.days} school days</div>
      </div>
    </Card>
  );

  return (
    <Page title="Attendance">
      <div className="col gap-12">
        <ChildSwitcher kids={me!.children} value={child.id} onChange={select} />
        {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !d ? <Spinner /> : (
          <div className={mobile ? 'col gap-12' : 'grid grid-2'}>
            <Card><MonthCalendar month={month} days={d.days} holidays={d.holidays} onMonth={setMonth} /></Card>
            <div className="col gap-12">
              {summary}
              <Card title="Absent, late or half day this month" pad={false}>
                {absences.length === 0 ? <Empty title="Full attendance this month" /> : absences.map((x: any) => (
                  <div key={x.date} className="m-item" style={{ cursor: 'default', minHeight: 50 }}>
                    <div className="grow"><div className="bold small">{fmtDate(x.date, 'long')}</div>{x.remark && <div className="tiny muted">{x.remark}</div>}</div>
                    <Badge tone={x.status === 'A' ? 'bad' : x.status === 'L' ? 'warn' : 'info'}>{STATUS_LABEL[x.status]}</Badge>
                  </div>
                ))}
              </Card>
            </div>
          </div>
        )}
      </div>
    </Page>
  );
}

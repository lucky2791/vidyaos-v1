import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCheck, CloudOff, Lock, Save } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { sendOrQueue } from '@/lib/outbox';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, fullName, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Input, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

type Status = 'P' | 'A' | 'L' | 'H';
const OPTIONS: { s: Status; label: string }[] = [{ s: 'P', label: 'Present' }, { s: 'A', label: 'Absent' }, { s: 'L', label: 'Late' }, { s: 'H', label: 'Half day' }];

export default function MarkAttendance() {
  const { sectionId = '' } = useParams();
  const [sp] = useSearchParams();
  const date = sp.get('date') ?? todayLocal();
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const params = { sectionId, date };
  const q = useApi<any>(['roster', params], '/attendance/roster', params);
  const [marks, setMarks] = useState<Record<string, { status: Status; remark: string }>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Start from saved marks; unmarked students default to Present.
  useEffect(() => {
    if (!q.data || dirty) return;
    const init: Record<string, { status: Status; remark: string }> = {};
    for (const s of q.data.students) init[s.id] = { status: (s.status as Status) ?? 'P', remark: s.remark ?? '' };
    setMarks(init);
  }, [q.data, dirty]);

  const counts = useMemo(() => {
    const c = { P: 0, A: 0, L: 0, H: 0 } as Record<Status, number>;
    Object.values(marks).forEach((m) => c[m.status]++);
    return c;
  }, [marks]);

  if (q.error && !q.data) return <Page title="Mark attendance" back="/attendance"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!q.data) return <Page title="Mark attendance" back="/attendance"><SkeletonList rows={10} /></Page>;

  const r = q.data;
  const alreadyMarked = r.students.some((s: any) => s.status);
  // Marks made by the card or fingerprint machine, and the students it has not seen.
  const punched = r.students.filter((s: any) => s.byMachine).length;
  const noPunch: any[] = punched ? r.students.filter((s: any) => !s.status) : [];
  const onlyMachine = punched > 0 && r.students.every((s: any) => !s.status || s.byMachine);
  const editable = r.canEdit && !r.holiday;
  const setStatus = (id: string, status: Status) => { setDirty(true); setMarks((m) => ({ ...m, [id]: { ...m[id], status } })); };

  const save = async () => {
    setSaving(true);
    const entries = r.students.map((s: any) => ({ studentId: s.id, status: marks[s.id].status, remark: marks[s.id].remark || null }));
    const opId = `att-${sectionId}-${date}-${Date.now()}`;
    try {
      const res = await sendOrQueue<{ saved: number; newlyAbsent: number }>({ id: opId, method: 'PUT', path: '/attendance', body: { sectionId, date, opId, entries }, label: `Attendance ${r.section.className}-${r.section.name} · ${date}` });
      // Show the new marks immediately (also when queued offline).
      qc.setQueryData(['roster', params], { ...r, students: r.students.map((s: any) => ({ ...s, status: marks[s.id].status, remark: marks[s.id].remark || null, markedAt: new Date().toISOString() })) });
      setDirty(false);
      if (res.status === 'queued') toast.info('Saved on this device. It will sync when you are back online.');
      else {
        toast.ok(`Attendance saved · ${counts.P + counts.L + counts.H} present, ${counts.A} absent${res.data.newlyAbsent ? ' · parents notified' : ''}`);
        void qc.invalidateQueries({ queryKey: ['attendance-sections'] });
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
      }
      navigate('/attendance');
    } catch (e) { toast.error(e); } finally { setSaving(false); }
  };

  const title = `${r.section.className}-${r.section.name}`;
  return (
    <Page title={title} back="/attendance" sub={`${fmtDate(date, 'long')} · ${r.students.length} students`} crumbs={<><Link to="/attendance">Attendance</Link> / {title}</>}
      actions={editable && <Button icon={<CheckCheck />} onClick={() => { setDirty(true); setMarks((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, status: 'P' as Status }]))); }}>Mark all present</Button>}>
      <div className="stack">
        {r.holiday && <Alert tone="info">{r.holiday} — no attendance today.</Alert>}
        {!r.canEdit && !r.holiday && <Alert tone="warn" title="View only"><span className="row gap-4"><Lock size={14} />{r.editBlockedReason}</span></Alert>}
        {punched > 0 && editable && noPunch.length > 0 && (
          <Alert tone="warn" title={`${noPunch.length} of ${r.students.length} have not punched in`}>
            They show as Present until you change them. Check who is in class before saving.
            <div className="mt-4"><Button size="sm" onClick={() => { setDirty(true); setMarks((m) => ({ ...m, ...Object.fromEntries(noPunch.map((s) => [s.id, { ...m[s.id], status: 'A' as Status }])) })); }}>Mark them absent</Button></div>
          </Alert>
        )}
        {alreadyMarked && !onlyMachine && editable && <Alert tone="info">Already marked{r.students[0]?.markedAt ? ` at ${new Date(r.students.find((s: any) => s.markedAt)?.markedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ''}. Changes will update it.</Alert>}
        {!navigator.onLine && <Alert tone="warn"><span className="row gap-4"><CloudOff size={14} />You are offline. Marks are saved on this phone and sync automatically.</span></Alert>}
        <div className="row-wrap">
          <Badge tone="ok">{counts.P} present</Badge><Badge tone="bad">{counts.A} absent</Badge><Badge tone="warn">{counts.L} late</Badge><Badge tone="info">{counts.H} half day</Badge>
          {mobile && editable && <Button size="sm" variant="soft" icon={<CheckCheck />} onClick={() => { setDirty(true); setMarks((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, status: 'P' as Status }]))); }}>All present</Button>}
        </div>
        <Card pad={false}>
          {r.students.length === 0 ? <Empty title="No students in this section" /> : (
            <div className="roster">
              {r.students.map((s: any) => {
                const m = marks[s.id];
                if (!m) return null;
                return (
                  <div key={s.id} className="roster-row" style={{ flexWrap: mobile ? 'wrap' : 'nowrap' }}>
                    <span className="roll">{s.rollNo ?? '–'}</span>
                    <div className="grow" style={{ minWidth: 120 }}><div className="bold ellipsis">{fullName(s)}</div><div className="tiny muted">{s.admissionNo}</div>{s.leaveReason && <Badge tone="info">On approved leave</Badge>}{punched > 0 && !s.status && <Badge tone="warn">No punch</Badge>}</div>
                    {!mobile && m.status === 'A' && editable && <Input placeholder="Reason (optional)" value={m.remark} style={{ maxWidth: 220, height: 34 }} onChange={(e) => { setDirty(true); setMarks((x) => ({ ...x, [s.id]: { ...x[s.id], remark: e.target.value } })); }} aria-label={`Reason for ${s.firstName}`} />}
                    <div className="att-toggle" role="group" aria-label={`Attendance for ${fullName(s)}`}>
                      {OPTIONS.map((o) => (
                        <button key={o.s} type="button" data-s={o.s} aria-pressed={m.status === o.s} title={o.label} aria-label={o.label} disabled={!editable} onClick={() => setStatus(s.id, o.s)}>{o.s}</button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {editable && !mobile && (
            <div className="sticky-bar">
              <span className="grow small muted">{dirty ? 'Unsaved changes' : alreadyMarked && !onlyMachine ? 'Saved' : 'Not saved yet'}</span>
              <Button onClick={() => navigate('/attendance')}>Cancel</Button>
              <Button variant="primary" icon={<Save />} loading={saving} onClick={save}>Save attendance</Button>
            </div>
          )}
        </Card>
        {editable && mobile && <div style={{ height: 70 }} />}
        {editable && mobile && (
          <div className="sticky-bar">
            <span className="grow small"><b>{counts.P + counts.L + counts.H}</b> present · <b style={{ color: 'var(--bad)' }}>{counts.A}</b> absent</span>
            <Button variant="primary" icon={<Save />} loading={saving} onClick={save}>Save</Button>
          </div>
        )}
      </div>
    </Page>
  );
}

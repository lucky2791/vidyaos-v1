import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { todayLocal } from '@/lib/format';
import { Button, Empty, Field, Input, Modal, Select, useToast } from '@/ui';

/** For a teacher who is away: their periods that day and who is free to take each. */
export default function Substitutes({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [date, setDate] = useState(todayLocal());
  const [teacher, setTeacher] = useState('');
  const staff = useApi<any>(['staff-for-cover'], '/users', { pageSize: 200 });
  const people: any[] = Array.isArray(staff.data) ? staff.data : staff.data?.items ?? [];
  const away = useApi<any[]>(['absent-periods', teacher, date], teacher ? '/teacher/absent-periods' : null, { teacherId: teacher, date }, { staleTime: 0 });
  const set = useApi<any>(['substitutions', date], '/teacher/substitutions', { date }, { staleTime: 0 });
  const refresh = () => ['substitutions', 'absent-periods'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const assign = async (p: any, teacherId: string) => {
    try { await api('/teacher/substitutions', { body: { date, periodId: p.periodId, sectionId: p.sectionId, teacherId } }); toast.ok('Substitute told'); refresh(); } catch (e) { toast.error(e); }
  };
  const remove = async (id: string) => {
    try { await api(`/teacher/substitutions/${id}`, { method: 'DELETE' }); refresh(); } catch (e) { toast.error(e); }
  };
  return (
    <Modal open wide onClose={onClose} title="Substitute teachers" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="col gap-12">
        <div className="form-grid">
          <Field label="Date" htmlFor="sb-date"><Input id="sb-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Teacher who is away" htmlFor="sb-teacher"><Select id="sb-teacher" value={teacher} onChange={(e) => setTeacher(e.target.value)}><option value="">Select…</option>{people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
        </div>
        {teacher && away.data && (away.data.length === 0 ? <Empty title="No classes that day" /> : away.data.map((p) => (
          <Field key={`${p.periodId}-${p.sectionId}`} label={`${p.period} · ${p.sectionLabel} · ${p.subject}`} htmlFor={`sb-${p.periodId}`}>
            <Select id={`sb-${p.periodId}`} value={set.data?.items.find((x: any) => x.periodId === p.periodId && x.sectionId === p.sectionId)?.teacherId ?? ''} onChange={(e) => e.target.value && assign(p, e.target.value)}>
              <option value="">Choose a free teacher…</option>
              {set.data?.items.filter((x: any) => x.periodId === p.periodId && x.sectionId === p.sectionId).map((x: any) => <option key={x.teacherId} value={x.teacherId}>{x.teacherName}</option>)}
              {p.free.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
          </Field>
        )))}
        {(set.data?.items.length ?? 0) > 0 && (
          <div className="col gap-8">
            <h3>Cover arranged</h3>
            {set.data.items.map((x: any) => <div key={x.id} className="row between small"><span>{x.period} · {x.sectionLabel} · {x.teacherName}</span><Button size="sm" variant="ghost" onClick={() => remove(x.id)}>Remove</Button></div>)}
          </div>
        )}
      </div>
    </Modal>
  );
}

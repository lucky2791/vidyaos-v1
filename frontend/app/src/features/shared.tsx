import { useApi } from '@/lib/query';
import { Select } from '@/ui';

export interface SectionLite { id: string; name: string; classTeacherId: string | null; classTeacherName: string | null; students: number; room: string | null; capacity: number }
export interface ClassLite { id: string; name: string; grade: number; sections: SectionLite[] }

/** Classes with sections — used by filters and forms across the app (cached). */
export function useClasses() {
  return useApi<ClassLite[]>(['classes'], '/classes', undefined, { staleTime: 5 * 60_000 });
}

export function ClassSelect({ value, onChange, all = 'All classes', ...rest }: { value: string; onChange: (v: string) => void; all?: string | false; id?: string; 'aria-label'?: string }) {
  const { data = [] } = useClasses();
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={rest.id ? undefined : rest['aria-label'] ?? 'Class'} id={rest.id}>
      {all !== false && <option value="">{all}</option>}
      {data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </Select>
  );
}

export function SectionSelect({ value, onChange, classId, all = 'All sections', invalid, id }: { value: string; onChange: (v: string) => void; classId?: string; all?: string | false; invalid?: boolean; id?: string }) {
  const { data = [] } = useClasses();
  const classes = classId ? data.filter((c) => c.id === classId) : data;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={id ? undefined : 'Section'} invalid={invalid} id={id}>
      {all !== false && <option value="">{all}</option>}
      {classes.map((c) => (
        <optgroup key={c.id} label={c.name}>
          {c.sections.map((s) => <option key={s.id} value={s.id}>{c.name}-{s.name}</option>)}
        </optgroup>
      ))}
    </Select>
  );
}

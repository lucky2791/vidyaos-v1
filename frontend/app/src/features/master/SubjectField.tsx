import { useState } from 'react';
import { useApi } from '@/lib/query';
import { Input, Select } from '@/ui';

export interface Subject { id: string; name: string; classIds: string[] }

/** The school's subjects; an empty list when the master has not been filled. */
export const useSubjects = () => useApi<Subject[]>(['subjects'], '/subjects').data ?? [];

/** The subjects a class studies; a subject given to no class is offered to all. */
export const subjectsFor = (all: Subject[], classIds: string[]) =>
  all.filter((s) => !s.classIds.length || !classIds.length || s.classIds.some((c) => classIds.includes(c))).map((s) => s.name);

const OTHER = ' other';

/** Choose from the master, or type one that is not in it. Without a master it is a plain box. */
export function SubjectField({ id, value, onChange, classId, placeholder }: { id: string; value: string; onChange: (v: string) => void; classId?: string; placeholder?: string }) {
  const names = subjectsFor(useSubjects(), classId ? [classId] : []);
  const [typing, setTyping] = useState(false);
  const own = typing || (!!value && !names.includes(value));
  if (!names.length) return <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} required maxLength={40} placeholder={placeholder} />;
  return (
    <div className="col gap-8">
      <Select id={id} value={own ? OTHER : value} required={!own}
        onChange={(e) => { const other = e.target.value === OTHER; setTyping(other); onChange(other ? '' : e.target.value); }}>
        <option value="">Choose a subject…</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
        <option value={OTHER}>Other (type it)</option>
      </Select>
      {own && <Input aria-label="Subject name" value={value} onChange={(e) => onChange(e.target.value)} required maxLength={40} placeholder={placeholder} />}
    </div>
  );
}

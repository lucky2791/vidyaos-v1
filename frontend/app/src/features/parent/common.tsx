import { useEffect, useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { Avatar } from '@/ui';

/** Selected child for the parent app — shared across tabs, remembered on the device. */
export function useChild() {
  const { me } = useAuth();
  const [sp] = useSearchParams();
  const kids = useMemo(() => me?.children ?? [], [me]);
  const [id, setId] = useState<string>(() => sp.get('child') ?? localStorage.getItem('vos.child') ?? kids[0]?.id ?? '');
  useEffect(() => {
    if (!kids.find((k) => k.id === id) && kids[0]) setId(kids[0].id);
  }, [kids, id]);
  const select = (v: string) => { setId(v); localStorage.setItem('vos.child', v); };
  return { kids, child: kids.find((k) => k.id === id) ?? kids[0], select };
}

export function ChildSwitcher({ kids, value, onChange }: { kids: { id: string; firstName: string; lastName: string; className: string; sectionName: string }[]; value?: string; onChange: (id: string) => void }) {
  if (kids.length < 2) return null;
  return (
    <div className="child-switch" role="group" aria-label="Choose child">
      {kids.map((k) => (
        <button key={k.id} className="child-pill" aria-pressed={k.id === value} onClick={() => onChange(k.id)}>
          <Avatar size="sm" name={`${k.firstName} ${k.lastName}`} />{k.firstName}<span className="tiny muted">{k.className.replace('Class ', '')}-{k.sectionName}</span>
        </button>
      ))}
    </div>
  );
}

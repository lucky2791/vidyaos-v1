import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { navFor } from './nav';

/** Ctrl+K / Cmd+K: jump to any screen the person may open. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const items = navFor(auth).filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()));
  useEffect(() => { if (open) { setQ(''); setAt(0); } }, [open]);
  useEffect(() => { document.getElementById(`cmd-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at]);
  if (!open) return null;
  const go = (to: string) => { onClose(); navigate(to); };
  return createPortal(
    <div className="overlay palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Go to a screen">
        <input autoFocus role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-activedescendant={`cmd-${at}`} aria-label="Search screens" placeholder="Where do you want to go?" value={q}
          onChange={(e) => { setQ(e.target.value); setAt(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(items.length - 1, i + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
            if (e.key === 'Enter' && items[at]) go(items[at]!.to);
            if (e.key === 'Tab') e.preventDefault();
          }} />
        <div className="palette-list" id="cmd-list" role="listbox">
          {items.map((i, n) => (
            <button key={i.to} id={`cmd-${n}`} type="button" role="option" aria-selected={n === at} tabIndex={-1} onMouseMove={() => setAt(n)} onClick={() => go(i.to)}>
              <i.icon /><span className="grow">{i.label}</span>{i.group && <span className="tiny subtle">{i.group}</span>}
            </button>
          ))}
          {items.length === 0 && <div className="small muted center" style={{ padding: 20 }}>No screen matches “{q}”.</div>}
        </div>
        <div className="palette-foot"><span><span className="kbd">↑↓</span> move</span><span><span className="kbd">Enter</span> open</span><span><span className="kbd">Esc</span> close</span></div>
      </div>
    </div>,
    document.body,
  );
}

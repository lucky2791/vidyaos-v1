import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Sparkles, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/ui';
import { AskChat } from './AskChat';

/** "Ask Vidya" as a chat box at the side of every screen, for the people who may see school reports. */
export function AskDock() {
  const auth = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const allowed = !auth.isParent && !auth.isPlatform && auth.can('reports.read') && !auth.me?.excludedModules?.includes('ai');
  // The full page already shows the same chat.
  if (!allowed || pathname === '/ask') return null;
  if (!open) {
    return <button type="button" className="ask-fab" onClick={() => setOpen(true)} aria-label="Ask Vidya" title="Ask Vidya"><Sparkles /></button>;
  }
  return (
    <aside className="ask-panel" role="dialog" aria-label="Ask Vidya">
      <header>
        <Sparkles />
        <strong className="grow">Ask Vidya</strong>
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close" onClick={() => setOpen(false)} />
      </header>
      <AskChat />
    </aside>
  );
}

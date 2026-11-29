'use client';
import { useEffect } from 'react';
import { source } from '@/lib/source';

/**
 * Remembers how the visitor arrived, and reports clicks that matter (call,
 * WhatsApp, register, demo) to analytics when an ID is configured.
 */
export function Track() {
  useEffect(() => {
    source();
    const onClick = (e: MouseEvent) => {
      const href = (e.target as Element).closest?.('a')?.getAttribute('href');
      if (!href) return;
      const event = href.startsWith('tel:') ? 'call_click' : href.includes('wa.me/') ? 'whatsapp_click' : href.startsWith('/register') ? 'register_click' : href === '/demo' ? 'demo_click' : null;
      if (event) window.gtag?.('event', event, { page_path: window.location.pathname });
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
  return null;
}

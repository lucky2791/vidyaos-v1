'use client';
import { Play, X } from 'lucide-react';
import { useRef, useState } from 'react';

/**
 * "Watch demo": the 45-second introduction video in a popup. The video is fetched
 * only when asked for. Close with the button, the Escape key or a click outside.
 * Made by scripts/intro-video.mjs (captions and background music).
 */
export function WatchDemo({ className = 'btn-light' }: { className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const show = () => {
    setOpen(true);
    dialog.current?.showModal();
    document.body.style.overflow = 'hidden';
  };
  // Runs however the popup was closed: the player is removed, so it stops.
  const closed = () => {
    setOpen(false);
    document.body.style.overflow = '';
  };
  return (
    <>
      <button type="button" className={className} onClick={show} aria-haspopup="dialog">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-white" aria-hidden><Play className="ml-0.5 h-3 w-3" fill="currentColor" /></span>
        Watch demo
      </button>
      <dialog ref={dialog} aria-label="VidyaOS introduction video" onClose={closed}
        onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}
        className="w-[min(60rem,calc(100vw-1.5rem))] overflow-visible rounded-2xl bg-transparent p-0 backdrop:bg-slate-900/75 backdrop:backdrop-blur-sm">
        <div className="overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center justify-between gap-3 py-2 pl-4 pr-2">
            <p className="text-sm font-bold text-navy">VidyaOS in 45 seconds</p>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Close video" className="grid h-11 w-11 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-navy"><X className="h-5 w-5" aria-hidden /></button>
          </div>
          <div className="aspect-video bg-slate-100">
            {open && (
              <video className="h-full w-full" src="/screens/intro.webm" poster="/screens/intro-poster.jpg" controls autoPlay playsInline
                // A browser that will not start with sound starts it silently; the sound button turns it on.
                onCanPlay={(e) => { const v = e.currentTarget; if (v.paused && v.currentTime === 0) v.play().catch(() => { v.muted = true; void v.play().catch(() => {}); }); }}
                aria-label="Introduction to VidyaOS: dashboard, attendance, fees, the parent app, circulars and exams, with captions and background music">
                This browser cannot play the video.
              </video>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}

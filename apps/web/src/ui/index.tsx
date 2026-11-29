import {
  createContext, forwardRef, useCallback, useContext, useEffect, useId, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Inbox, Loader2, RefreshCw, TrendingDown, TrendingUp, WifiOff, X, XCircle } from 'lucide-react';
import { ApiError, OfflineError } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { initials } from '@/lib/format';

// ── Button ──────────────────────────────────────────────────────────────────
type BtnVariant = 'primary' | 'ghost' | 'danger' | 'soft' | 'default';
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant; size?: 'sm' | 'lg'; loading?: boolean; icon?: ReactNode; block?: boolean; iconOnly?: boolean;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size, loading, icon, block, iconOnly, className = '', children, disabled, type = 'button', ...rest }, ref,
) {
  const cls = ['btn', variant !== 'default' && `btn-${variant}`, size && `btn-${size}`, block && 'btn-block', iconOnly && 'btn-icon', className].filter(Boolean).join(' ');
  return (
    <button ref={ref} type={type} className={cls} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 className="spin" /> : icon}
      {children}
    </button>
  );
});

// ── Form controls ───────────────────────────────────────────────────────────
export function Field({ label, hint, error, children, className = '', htmlFor }: { label?: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={`field ${className}`}>
      {label && <label className="label" htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <span className="error-text" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function Input({ invalid, className = '', ...p }, ref) { return <input ref={ref} className={`input ${invalid ? 'invalid' : ''} ${className}`} aria-invalid={invalid || undefined} {...p} />; },
);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(
  function Select({ invalid, className = '', ...p }, ref) { return <select ref={ref} className={`select ${invalid ? 'invalid' : ''} ${className}`} {...p} />; },
);
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function Textarea({ invalid, className = '', ...p }, ref) { return <textarea ref={ref} className={`textarea ${invalid ? 'invalid' : ''} ${className}`} {...p} />; },
);

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <span className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </span>
  );
}

// ── Display ─────────────────────────────────────────────────────────────────
export function Badge({ tone = '', children, dot }: { tone?: string; children: ReactNode; dot?: boolean }) {
  return <span className={`badge ${tone}`}>{dot && <i className="dot" />}{children}</span>;
}

export function Avatar({ name, size }: { name: string; size?: 'sm' | 'lg' }) {
  return <span className={`avatar ${size ?? ''}`} aria-hidden>{initials(name)}</span>;
}

export function Card({ title, actions, children, footer, className = '', pad }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && <div className="card-h">{typeof title === 'string' ? <h2>{title}</h2> : title}{actions && <div className="row">{actions}</div>}</div>}
      <div className={pad === false ? '' : title ? 'card-b' : 'card-pad'}>{children}</div>
      {footer && <div className="card-f">{footer}</div>}
    </section>
  );
}

export function Stat({ label, value, sub, icon, children, change, spark }: {
  label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; children?: ReactNode;
  /** A difference from an earlier period; `note` says which, so the number is never a guess. */
  change?: { value: number; unit: string; note: string };
  /** Recent values, oldest first. */
  spark?: number[];
}) {
  return (
    <div className="card stat">
      <div className="k">{icon}{label}</div>
      <div className="row between">
        <div className="v">{value}</div>
        {change && Number.isFinite(change.value) && (
          <span className={`trend ${change.value >= 0 ? 'up' : 'down'}`} title={change.note}>
            {change.value >= 0 ? <TrendingUp /> : <TrendingDown />}
            {change.value > 0 ? '+' : ''}{change.value.toFixed(1)}{change.unit}
            <span className="sr-only"> {change.note}</span>
          </span>
        )}
      </div>
      {sub && <div className="s">{sub}</div>}
      {spark && spark.length > 1 && <Sparkline values={spark} />}
      {children}
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  const points = values.map((v, i) => `${(i * 100) / (values.length - 1)},${32 - ((v - lo) / span) * 28}`).join(' ');
  return (
    <svg className="spark" viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,36 ${points} 100,36`} fill="var(--brand)" opacity="0.1" />
      <polyline points={points} fill="none" stroke="var(--brand)" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Meter({ value, tone }: { value: number; tone?: string }) {
  const color = tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : tone === 'ok' ? 'var(--ok)' : undefined;
  return <div className="meter" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} /></div>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <div className="empty" aria-busy="true"><Loader2 className="spin" /><span className="small">{label}…</span></div>;
}

export function Skeleton({ h = 16, w = '100%', r }: { h?: number; w?: number | string; r?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} />;
}

export function SkeletonList({ rows = 6 }: { rows?: number }) {
  return <div className="col gap-12" style={{ padding: 16 }}>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} h={40} />)}</div>;
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty">{icon ?? <Inbox />}<h3>{title}</h3>{children && <p className="small">{children}</p>}{action}</div>;
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const offline = error instanceof OfflineError;
  return (
    <div className="empty">
      {offline ? <WifiOff /> : <AlertTriangle />}
      <h3>{offline ? 'You are offline' : 'Could not load this'}</h3>
      <p className="small">{offline ? 'This screen has not been opened on this device yet. Connect to the internet once and it will work offline.' : errorMessage(error)}</p>
      {onRetry && <Button size="sm" icon={<RefreshCw />} onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function errorMessage(err: unknown) {
  if (err instanceof ApiError || err instanceof OfflineError) return err.message;
  return 'Something went wrong. Please try again.';
}

export function Alert({ tone = 'info', children, title }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode; title?: string }) {
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'bad' ? XCircle : tone === 'warn' ? AlertTriangle : Info;
  return <div className={`alert ${tone}`} role={tone === 'bad' ? 'alert' : 'status'}><Icon /><div className="alert-body">{title && <div className="bold">{title}</div>}{children}</div></div>;
}

// ── Tabs & segmented ───────────────────────────────────────────────────────
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[] }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((i) => <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)}>{i.label}</button>)}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, items, ariaLabel }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[]; ariaLabel?: string }) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {items.map((i) => <button key={i.value} type="button" aria-pressed={value === i.value} onClick={() => onChange(i.value)}>{i.label}</button>)}
    </div>
  );
}

// ── Pagination ──────────────────────────────────────────────────────────────
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="pager">
      <span className="num">{from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</span>
      <div className="row">
        <Button size="sm" iconOnly aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} icon={<ChevronLeft />} />
        <span className="num small">Page {page} / {pages}</span>
        <Button size="sm" iconOnly aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} icon={<ChevronRight />} />
      </div>
    </div>
  );
}

// ── Modal (desktop) / bottom sheet (mobile) ────────────────────────────────
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const mobile = useIsMobile();
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className={`overlay ${mobile ? 'sheet-mode' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={mobile ? 'sheet' : `modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-h">
          <h2 id={titleId}>{title}</h2>
          <Button variant="ghost" size="sm" iconOnly aria-label="Close" onClick={onClose} icon={<X />} />
        </div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function useConfirm() {
  const [state, setState] = useState<{ title: string; body: ReactNode; confirm: string; danger?: boolean; resolve: (v: boolean) => void } | null>(null);
  const ask = useCallback((o: { title: string; body: ReactNode; confirm?: string; danger?: boolean }) =>
    new Promise<boolean>((resolve) => setState({ ...o, confirm: o.confirm ?? 'Confirm', resolve })), []);
  const close = (v: boolean) => { state?.resolve(v); setState(null); };
  const dialog = (
    <Modal open={!!state} onClose={() => close(false)} title={state?.title}
      footer={<><Button onClick={() => close(false)}>Cancel</Button><Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{state?.confirm}</Button></>}>
      <div className="muted">{state?.body}</div>
    </Modal>
  );
  return { ask, dialog };
}

// ── Toasts ──────────────────────────────────────────────────────────────────
type Toast = { id: number; tone: 'ok' | 'bad' | 'info'; text: string };
const ToastCtx = createContext<(tone: Toast['tone'], text: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast['tone'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-2), { id, tone, text }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`} role="status">
            {t.tone === 'ok' ? <CheckCircle2 /> : t.tone === 'bad' ? <XCircle /> : <Info />}<span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export function useToast() {
  const push = useContext(ToastCtx);
  return {
    ok: (t: string) => push('ok', t),
    info: (t: string) => push('info', t),
    error: (e: unknown) => push('bad', typeof e === 'string' ? e : errorMessage(e)),
  };
}

// ── Page header ─────────────────────────────────────────────────────────────
export function PageHeader({ title, sub, actions, crumbs }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumbs?: ReactNode }) {
  return (
    <div className="page-h">
      <div>{crumbs && <div className="crumbs">{crumbs}</div>}<h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>
      {actions && <div className="row-wrap">{actions}</div>}
    </div>
  );
}

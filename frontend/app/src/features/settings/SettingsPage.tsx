import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, RotateCcw, Save } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, ApiError, download } from '@/lib/api';
import { useSearchState } from '@/lib/hooks';
import { Alert, Badge, Button, Card, ErrorState, Field, Input, Select, SkeletonList, Switch, Tabs, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { PaymentAccount } from './PaymentAccount';
import { Branding } from './Branding';
import { WebAddress } from './WebAddress';

interface Setting { key: string; group: string; label: string; help: string; input: 'text' | 'number' | 'boolean' | 'select' | 'color' | 'money'; options?: { value: string; label: string }[]; default: unknown; value: unknown; isDefault: boolean }

/**
 * Settings screen generated from the server's settings registry — every rule the
 * school can change (late fee, edit window, gateway, branding…) appears here
 * without any UI code per setting.
 */
export default function SettingsPage() {
  const [f, setF] = useSearchState({ tab: 'preferences' });
  const { can } = useAuth();
  return (
    <Page title="Settings" sub="School profile and the rules VidyaOS follows for this school">
      <div className="stack">
        <Tabs value={f.tab as any} onChange={(v) => setF({ tab: v })} items={[{ value: 'preferences', label: 'Preferences' }, { value: 'profile', label: 'School profile' }, ...(can('settings.write') ? [{ value: 'features', label: 'Features' }, { value: 'payments', label: 'Online payments' }] : [])]} />
        {f.tab === 'profile' ? <div className="stack">{can('settings.write') && <><Branding /><WebAddress /></>}<SchoolProfile /></div> : f.tab === 'features' && can('settings.write') ? <Features /> : f.tab === 'payments' && can('settings.write') ? <PaymentAccount /> : <Preferences />}
      </div>
    </Page>
  );
}

interface Part { key: string; name: string; inPlan: boolean; enabled: boolean }

/** The school admin switches parts of VidyaOS on or off. A part the plan does not include stays off. */
function Features() {
  const { reload } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const q = useApi<{ items: Part[] }>(['school-modules'], '/school/modules', undefined, { staleTime: 0 });
  const qc = useQueryClient();
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const flip = async (p: Part, on: boolean) => {
    setBusy(p.key);
    const off = q.data!.items.filter((x) => x.inPlan && (x.key === p.key ? !on : !x.enabled)).map((x) => x.key);
    try {
      const data = await api('/school/modules', { method: 'PUT', body: { off } });
      qc.setQueryData(['school-modules'], data);
      await reload();
      toast.ok(`${p.name} is now ${on ? 'on' : 'off'}`);
    } catch (e) { toast.error(e); } finally { setBusy(''); }
  };
  return (
    <Card title="Features" pad={false}>
      <Alert tone="info">Switch off the parts your school does not use. They disappear from the menu for everyone, and their data is kept. Parts outside your plan cannot be switched on here.</Alert>
      {q.data.items.map((p) => (
        <div key={p.key} className="m-item" style={{ cursor: 'default' }}>
          <div className="grow"><div className="t">{p.name}</div>{!p.inPlan && <div className="s">Not in your plan</div>}</div>
          <Switch checked={p.enabled} label={`${p.name} on`} disabled={!p.inPlan || busy === p.key} onChange={(v) => flip(p, v)} />
        </div>
      ))}
    </Card>
  );
}

function Preferences() {
  const { can, reload } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useApi<Setting[]>(['settings'], '/settings');
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const editable = can('settings.write');
  useEffect(() => { setDraft({}); }, [q.data]);
  const groups = useMemo(() => {
    const m = new Map<string, Setting[]>();
    (q.data ?? []).forEach((s) => m.set(s.group, [...(m.get(s.group) ?? []), s]));
    return [...m.entries()];
  }, [q.data]);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;

  const value = (s: Setting) => (s.key in draft ? draft[s.key] : s.value);
  const set = (key: string, v: unknown) => setDraft((d) => ({ ...d, [key]: v }));
  const dirty = Object.keys(draft).length;

  const save = async () => {
    setBusy(true); setErrors({});
    try {
      const data = await api('/settings', { method: 'PUT', body: { values: draft } });
      qc.setQueryData(['settings'], data.settings);
      toast.ok(`${data.saved.length} setting${data.saved.length > 1 ? 's' : ''} saved`);
      await reload();
    } catch (e) { if (e instanceof ApiError) setErrors(e.fields); toast.error(e); } finally { setBusy(false); }
  };
  const reset = async (s: Setting) => {
    try { await api(`/settings/${encodeURIComponent(s.key)}`, { method: 'DELETE' }); toast.ok(`${s.label} reset to default`); await q.refetch(); await reload(); } catch (e) { toast.error(e); }
  };

  const control = (s: Setting) => {
    const v = value(s);
    const err = errors[s.key];
    const disabled = !editable;
    switch (s.input) {
      case 'boolean': return <Switch label={s.label} checked={!!v} disabled={disabled} onChange={(x) => set(s.key, x)} />;
      case 'select': return <Select value={String(v)} disabled={disabled} invalid={!!err} onChange={(e) => set(s.key, e.target.value)} aria-label={s.label}>{s.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
      case 'number': return <Input type="number" value={String(v)} disabled={disabled} invalid={!!err} onChange={(e) => set(s.key, e.target.value === '' ? '' : Number(e.target.value))} aria-label={s.label} />;
      case 'color': return <div className="row"><input type="color" value={String(v)} disabled={disabled} onChange={(e) => set(s.key, e.target.value.toUpperCase())} aria-label={s.label} style={{ width: 44, height: 38, border: 0, background: 'none', padding: 0 }} /><Input value={String(v)} disabled={disabled} invalid={!!err} onChange={(e) => set(s.key, e.target.value)} aria-label={`${s.label} hex`} /></div>;
      default: return <Input value={String(v)} disabled={disabled} invalid={!!err} onChange={(e) => set(s.key, e.target.value)} aria-label={s.label} />;
    }
  };

  return (
    <>
      {!editable && <Alert tone="info">You can view settings. Only the school admin can change them.</Alert>}
      {groups.map(([group, items]) => (
        <Card key={group} title={group} pad={false}>
          {items.map((s) => (
            <div key={s.key} className="setting-row">
              <div>
                <div className="row"><span className="bold">{s.label}</span>{!s.isDefault && <Badge tone="brand">Custom</Badge>}{s.key in draft && <Badge tone="warn">Unsaved</Badge>}</div>
                <div className="small muted mt-4">{s.help}</div>
                {errors[s.key] && <div className="error-text mt-4">{errors[s.key]}</div>}
              </div>
              <div className="row">{<div className="grow">{control(s)}</div>}{editable && !s.isDefault && <Button size="sm" variant="ghost" iconOnly aria-label={`Reset ${s.label}`} title="Reset to default" icon={<RotateCcw />} onClick={() => reset(s)} />}</div>
            </div>
          ))}
        </Card>
      ))}
      {editable && (
        <div className="card" style={{ position: 'sticky', bottom: 12, padding: 12, display: 'flex', gap: 10, alignItems: 'center', zIndex: 5 }}>
          <span className="grow small muted">{dirty ? `${dirty} unsaved change${dirty > 1 ? 's' : ''}` : 'All changes saved'}</span>
          <Button disabled={!dirty} onClick={() => setDraft({})}>Discard</Button>
          <Button variant="primary" icon={<Save />} disabled={!dirty} loading={busy} onClick={save}>Save settings</Button>
        </div>
      )}
    </>
  );
}

function SchoolProfile() {
  const { can, reload } = useAuth();
  const toast = useToast();
  const q = useApi<any>(['school'], '/school');
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (q.data) setF({ name: q.data.name, board: q.data.board, city: q.data.city ?? '', state: q.data.state ?? '', address: q.data.address ?? '', phone: q.data.phone ?? '', email: q.data.email ?? '' }); }, [q.data]);
  if (!f) return <SkeletonList />;
  const editable = can('settings.write');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/school', { method: 'PUT', body: f }); toast.ok('School profile saved'); await reload(); } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Card title={<div className="row"><h2>School profile</h2><Badge>{q.data.code}</Badge><Badge tone="brand">{q.data.plan} plan</Badge></div>}>
      <form className="form-grid" onSubmit={submit}>
        {err && <div className="full"><Alert tone="bad">{err}</Alert></div>}
        <Field label="School name" className="full" htmlFor="sp-name"><Input id="sp-name" disabled={!editable} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
        <Field label="Board" htmlFor="sp-board"><Select id="sp-board" disabled={!editable} value={f.board} onChange={(e) => setF({ ...f, board: e.target.value })}>{['CBSE', 'ICSE', 'UP Board', 'IB', 'Cambridge', 'State Board'].map((b) => <option key={b}>{b}</option>)}</Select></Field>
        <Field label="City" htmlFor="sp-city"><Input id="sp-city" disabled={!editable} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <Field label="State" htmlFor="sp-state"><Input id="sp-state" disabled={!editable} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} /></Field>
        <Field label="Phone" htmlFor="sp-phone"><Input id="sp-phone" disabled={!editable} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Email" htmlFor="sp-email"><Input id="sp-email" type="email" disabled={!editable} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Address (printed on receipts)" className="full" htmlFor="sp-addr"><Input id="sp-addr" disabled={!editable} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        {editable && <div className="full row" style={{ justifyContent: 'flex-end' }}><Button type="submit" variant="primary" icon={<Save />} loading={busy}>Save profile</Button></div>}
      </form>
      {editable && can('students.export') && (
        <div className="row-wrap gap-12 mt-16">
          <div className="grow small muted" style={{ minWidth: 220 }}>All the school’s records as one file, for your own keeping or if you leave VidyaOS. It holds pupils’ details: keep it safe.</div>
          <Button icon={<Download />} onClick={() => download('/school/data-export', undefined, 'school-data.json').then(() => toast.ok('Data downloaded'), toast.error)}>Download all data</Button>
        </div>
      )}
    </Card>
  );
}

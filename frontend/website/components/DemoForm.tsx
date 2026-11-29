'use client';
import { CheckCircle2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { company, whatsappLink } from '@/content/site';
import { FORM_URL } from '@/lib/config';

export function DemoForm() {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setState('busy'); setError(null);
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const params = new URLSearchParams(window.location.search);
    try {
      const res = await fetch(FORM_URL, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...data, utmSource: params.get('utm_source') ?? '', utmMedium: params.get('utm_medium') ?? '', utmCampaign: params.get('utm_campaign') ?? '', landingPage: window.location.pathname }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not send your request.');
      setState('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send your request.');
      setState('idle');
    }
  };

  if (state === 'done') {
    return (
      <div role="status" className="card text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-ok" aria-hidden />
        <h2 className="mt-3 text-xl">Thank you</h2>
        <p className="mt-2 text-slate-600">We will call you within 1 working day.</p>
      </div>
    );
  }

  const input = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm font-semibold text-navy">{label}<input name={name} className="field" {...props} /></label>
  );
  const select = (name: string, label: string, options: string[]) => (
    <label className="block text-sm font-semibold text-navy">{label}<select name={name} className="field">{options.map((o) => <option key={o}>{o}</option>)}</select></label>
  );

  return (
    <form onSubmit={submit} className="card grid gap-4 text-slate-800 sm:grid-cols-2">
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700 sm:col-span-2">
          {error} You can also <a className="font-semibold underline" href={whatsappLink()} target="_blank" rel="noopener noreferrer">message us on WhatsApp</a> or call {company.phone}.
        </p>
      )}
      {input('name', 'Your name', { required: true, minLength: 2, autoComplete: 'name' })}
      {select('role', 'Your role', ['Owner', 'Principal', 'Admin', 'Other'])}
      {input('school', 'School name', { required: true, minLength: 3, autoComplete: 'organization' })}
      {input('city', 'City', { required: true, minLength: 2, autoComplete: 'address-level2' })}
      {select('students', 'Number of students', ['Under 200', '200–500', '500–1000', '1000–2000', 'Over 2000'])}
      {input('phone', 'Mobile number', { required: true, inputMode: 'tel', autoComplete: 'tel', pattern: '(\\+?91[ -]?)?[6-9][0-9]{9}', title: '10-digit Indian mobile number' })}
      {input('email', 'Email (optional)', { type: 'email', autoComplete: 'email' })}
      {select('time', 'Preferred time to call', ['Any time', 'Morning', 'Afternoon', 'Evening'])}
      <label className="block text-sm font-semibold text-navy sm:col-span-2">Message (optional)<textarea name="message" rows={3} maxLength={1000} className="field" /></label>
      {/* Left empty by people; bots fill it. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-px w-px" />
      <button type="submit" className="btn-primary sm:col-span-2" disabled={state === 'busy'}>{state === 'busy' ? 'Sending…' : 'Book my free demo'}</button>
      <p className="text-xs text-slate-500 sm:col-span-2">We use these details only to contact you about VidyaOS.</p>
    </form>
  );
}

import { ShieldCheck } from 'lucide-react';
import { ContactButtons, PageHead } from '@/components/ui';
import { securityPoints } from '@/content/site';
import { meta } from '@/lib/seo';

export const metadata = meta('/security', 'Security and privacy', 'How VidyaOS protects school data: separation per school, protected sign-in, audit log and parent access limited to their own children.');

export default function Security() {
  return (
    <>
      <PageHead title="Is our school’s data safe?" summary="VidyaOS keeps each school’s data separate at the database level, protects sign-in, records every change, and shows parents only their own children." />
      <div className="wrap section">
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {securityPoints.map((p) => (
            <li key={p.title} className="card"><ShieldCheck className="h-6 w-6 text-ok" aria-hidden /><h2 className="mt-3 text-lg">{p.title}</h2><p className="mt-2 text-sm text-slate-600">{p.text}</p></li>
          ))}
        </ul>
        <p className="mt-8 max-w-2xl text-slate-600">We do not claim any security certification. Ask us about hosting and backups for your school before you buy.</p>
        <div className="mt-6"><ContactButtons /></div>
      </div>
    </>
  );
}

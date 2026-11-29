import { Check } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { meta } from '@/lib/seo';

export const metadata = meta('/apps', 'School app for parents and teachers', 'The VidyaOS parent app and teacher app: attendance, fees, homework, circulars and bus tracking on Android and iPhone.');

const SIDES = [
  { title: 'For parents', image: '/screens/parent-app.png', alt: 'Parent app home screen with attendance and fees', points: ['Today’s attendance and the month calendar', 'Pay fees online and keep the receipts', 'Circulars, homework, timetable and results', 'Apply for leave and message the class teacher', 'Follow the school bus and make a pickup pass', 'Sign in with an OTP; no password to remember'] },
  { title: 'For teachers', image: '/screens/teacher-app.png', alt: 'Teacher app home screen with classes to mark', points: ['Mark attendance in seconds, even offline', 'Give homework to your classes', 'Enter exam marks', 'Answer parents’ messages and leave requests', 'See your week’s timetable'] },
];

export default function Apps() {
  return (
    <>
      <PageHead title="One app for parents and teachers" summary="Parents and teachers use VidyaOS on their own phones. It installs from the browser on Android and iPhone and keeps working when the network is poor." />
      <section className="wrap section pb-0" aria-labelledby="install">
        <h2 id="install" className="h2">How do you install the app?</h2>
        <p className="mt-4 max-w-3xl text-slate-600">There is nothing to search for in an app store. On Android, open your school’s address in Chrome and choose “Install app”. On iPhone and iPad, open it in Safari, tap Share and choose “Add to Home Screen”. The app then opens from its own icon and keeps working when the network is poor.</p>
      </section>
      {SIDES.map((s, i) => (
        <section key={s.title} className={`section ${i % 2 ? 'bg-slate-50' : ''}`}>
          <div className="wrap grid items-center gap-10 md:grid-cols-[1fr_290px]">
            <div>
              <h2 className="h2">{s.title}</h2>
              <ul className="mt-6 grid gap-3">{s.points.map((p) => <li key={p} className="flex gap-3"><Check className="mt-0.5 h-5 w-5 flex-none text-ok" aria-hidden />{p}</li>)}</ul>
              <Link href="/demo" className="btn-primary mt-8">Book free demo</Link>
            </div>
            <Image src={s.image} alt={s.alt} width={390} height={844} sizes="290px" className="mx-auto h-auto w-full max-w-[290px] rounded-xl2 border border-slate-200 shadow-card" />
          </div>
        </section>
      ))}
    </>
  );
}

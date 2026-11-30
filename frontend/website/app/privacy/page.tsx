import { PageHead } from '@/components/ui';
import { company } from '@/content/site';
import { meta } from '@/lib/seo';

// Not offered to search engines until the placeholders in the text are filled in.
export const metadata = { ...meta('/privacy', 'Privacy policy', 'How Ethersoftex handles personal data on the VidyaOS website and service.'), robots: { index: false, follow: true } };

const SECTIONS = [
  ['Who we are', `${company.name} (CIN ${company.cin}) provides VidyaOS. Registered address and grievance officer: [COMPANY DETAILS].`],
  ['What we collect', 'From this website: the details you type in the demo or registration forms. In the service: data a school enters about its students, parents and staff.'],
  ['Why we use it', 'To contact you about VidyaOS, to run the service for your school, to process payments and to keep it secure.'],
  ['School data', 'The school decides what student and parent data is entered and is responsible for the consent it needs, including parental consent for children. We process it on the school’s instructions.'],
  ['Sharing', 'With providers needed to run the service (for example payment, SMS, email or AI providers the school or platform has switched on), and where the law requires. We do not sell personal data.'],
  ['Keeping and deleting', 'Data is kept while the school uses the service and for [RETENTION PERIOD] afterwards, then deleted unless the law requires otherwise.'],
  ['Your rights', 'You may ask to see, correct or delete your data. Students and parents should first contact their school. Write to [PRIVACY EMAIL].'],
  ['Cookies', 'The service uses a sign-in cookie. This website sets no analytics cookies unless analytics is switched on. The demo and contact pages show Google Maps, which is provided by Google and may set its own cookies.'],
];

export default function Privacy() {
  return (
    <>
      <PageHead title="Privacy policy" summary={`Last updated ${company.lastUpdated}. A template to be reviewed by a lawyer before launch.`} />
      <div className="wrap section max-w-3xl">
        {SECTIONS.map(([h, t]) => <section key={h} className="mb-8"><h2 className="text-xl">{h}</h2><p className="mt-2 text-slate-700">{t}</p></section>)}
      </div>
    </>
  );
}

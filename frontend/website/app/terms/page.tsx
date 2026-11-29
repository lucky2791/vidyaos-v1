import { PageHead } from '@/components/ui';
import { company } from '@/content/site';
import { meta } from '@/lib/seo';

// Not offered to search engines until the placeholders in the text are filled in.
export const metadata = { ...meta('/terms', 'Terms of service', 'The terms for using VidyaOS school management software from Ethersoftex Pvt Ltd, for schools in India.'), robots: { index: false, follow: true } };

const SECTIONS = [
  ['Agreement', `These terms are between the school that registers and ${company.name}. Registered address: [COMPANY DETAILS].`],
  ['The service', 'VidyaOS is provided online. Features marked “Coming soon” are not part of what you buy until released.'],
  ['Accounts', 'The school is responsible for its users, their access and the accuracy of what they enter.'],
  ['Fees and payment', 'Plans are paid in advance for a period, plus applicable GST. Payments do not renew automatically. Refunds: [REFUND POLICY].'],
  ['Your data', 'The school owns its data and can export it. See the privacy policy.'],
  ['Acceptable use', 'No unlawful use, no attempts to access other schools’ data, and no overloading or reverse engineering of the service.'],
  ['Availability and liability', 'We work to keep the service available but do not promise it will never be interrupted. Liability is limited to [LIABILITY LIMIT].'],
  ['Ending', 'Either side may end the agreement with [NOTICE PERIOD] notice.'],
  ['Law', 'Indian law applies; courts at [JURISDICTION] have jurisdiction.'],
];

export default function Terms() {
  return (
    <>
      <PageHead title="Terms of service" summary={`Last updated ${company.lastUpdated}. A template to be reviewed by a lawyer before launch.`} />
      <div className="wrap section max-w-3xl">
        {SECTIONS.map(([h, t]) => <section key={h} className="mb-8"><h2 className="text-xl">{h}</h2><p className="mt-2 text-slate-700">{t}</p></section>)}
      </div>
    </>
  );
}

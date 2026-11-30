import { Check, Minus } from 'lucide-react';
import { PlanCards } from '@/components/PlanCards';
import { Faq, JsonLd, PageHead } from '@/components/ui';
import { loadPlans } from '@/lib/plans';
import { faqLd, meta } from '@/lib/seo';

export const metadata = meta('/pricing', 'Pricing and plans', 'VidyaOS plans for schools in India, priced per student with GST extra. Pay yearly and get two months free.');

const pricingFaq = [
  { q: 'How is the price worked out?', a: 'Number of students multiplied by the plan’s price per student per year, with any minimum shown on the plan, plus GST.' },
  { q: 'What does paying monthly cost?', a: 'A month is one tenth of the yearly amount, so paying for a year at once gives two months free.' },
  { q: 'Does the payment renew by itself?', a: 'No. Each payment is for one period. Automatic UPI mandates are not available yet.' },
  { q: 'Are there other charges?', a: 'Online fee payments by parents carry the payment gateway’s own transaction charges (Razorpay or Cashfree, whichever you connect).' },
];

// Only what the plan descriptions promise; edit together with the plans.
const COMPARE: [string, boolean, boolean, boolean][] = [
  ['Students, attendance, fees and online payment', true, true, true], ['Circulars and push notifications', true, true, true],
  ['Parent and teacher app', true, true, true], ['Reports, roles and settings', true, true, true], ['CSV import and export', true, true, true],
  ['Onboarding help', false, true, true], ['School colours on apps and receipts', true, true, true], ['Priority support', false, false, true],
  ['Data migration from old software', false, false, true], ['Staff training sessions', false, false, true],
];

export default async function Pricing() {
  const data = await loadPlans();
  return (
    <>
      <PageHead title="How much does VidyaOS cost?" summary="Plans are priced per student per year, GST extra. Pay yearly and get two months free." />
      <div className="wrap section">
        <h2 className="sr-only">Plans</h2>
        <PlanCards data={data} />
        <p className="mt-6 text-sm text-slate-600">Transaction charges on parents’ online payments are as per your payment gateway.</p>

        <h2 className="h2 mt-16">Compare plans</h2>
        <div className="mt-6 overflow-x-auto rounded-xl2 border border-slate-200">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-slate-50 text-left text-navy"><tr><th className="p-3">Feature</th>{['Trial', 'Standard', 'Premium'].map((h) => <th key={h} className="p-3 text-center">{h}</th>)}</tr></thead>
            <tbody>
              {COMPARE.map(([label, ...cells]) => (
                <tr key={label} className="border-t border-slate-200">
                  <th scope="row" className="p-3 text-left font-medium">{label}</th>
                  {cells.map((yes, i) => <td key={i} className="p-3 text-center">{yes ? <Check className="mx-auto h-4 w-4 text-ok" aria-label="Included" /> : <Minus className="mx-auto h-4 w-4 text-slate-400" aria-label="Not included" />}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Faq items={pricingFaq} title="Pricing questions" />
      <JsonLd data={faqLd(pricingFaq)} />
    </>
  );
}

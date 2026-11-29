import { ContactButtons, KeyFacts, PageHead } from '@/components/ui';
import { company, keyFacts } from '@/content/site';
import { meta } from '@/lib/seo';

export const metadata = meta('/about', 'About Ethersoftex', 'Ethersoftex Pvt Ltd, established 2015 with offices in Varanasi and Lucknow, makes VidyaOS school management software.');

export default function About() {
  return (
    <>
      <PageHead title="Who makes VidyaOS?" summary={`VidyaOS is made by ${company.name}, established ${company.since}, with offices in Varanasi and on Deva Road, Lucknow.`} />
      <div className="wrap section grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid content-start gap-4 text-slate-700">
          <h2 className="h2">About Ethersoftex</h2>
          <p>{company.name} is an Indian software company (CIN {company.cin}).</p>
          <p>{company.summary}</p>
          <p>Our offices are in Varanasi and Lucknow. Schools elsewhere in India are onboarded and supported online, by phone and WhatsApp.</p>
          <p><a className="font-semibold text-brand underline" href={company.website}>Visit ethersoftex.org</a></p>
          <ContactButtons />
        </div>
        <KeyFacts facts={keyFacts} />
      </div>
    </>
  );
}

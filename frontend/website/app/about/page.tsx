import { ContactButtons, JsonLd, KeyFacts, PageHead } from '@/components/ui';
import { company, featureGroups, keyFacts } from '@/content/site';
import { meta, officesLd } from '@/lib/seo';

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
          <h2 className="h2 mt-8">What VidyaOS covers</h2>
          <ul className="grid gap-2">
            {featureGroups.filter((g) => g.group !== 'Coming soon').map((g) => <li key={g.group}><b className="text-navy">{g.group}:</b> {g.items.map((i) => i.title).join(', ')}.</li>)}
          </ul>
          <h2 className="h2 mt-8">Where we are</h2>
          <ul className="grid gap-2">{company.offices.map((o) => <li key={o.city}><b className="text-navy">{o.city}:</b> {o.area}, {o.region}.</li>)}</ul>
        </div>
        <KeyFacts facts={keyFacts} />
      </div>
      <JsonLd data={officesLd()} />
    </>
  );
}

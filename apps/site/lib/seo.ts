import type { Metadata } from 'next';
import { company, faq } from '@/content/site';
import { SITE_URL } from './config';

/** Title, description, canonical and sharing cards for one page. */
export function meta(path: string, title: string, description: string): Metadata {
  const url = `${SITE_URL}${path === '/' ? '' : path}`;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: company.product, locale: 'en_IN', type: 'website', images: ['/screens/admin-dashboard.png'] },
    twitter: { card: 'summary_large_image', title, description, images: ['/screens/admin-dashboard.png'] },
  };
}

export const organisationLd = () => ({
  '@context': 'https://schema.org', '@type': 'Organization', name: company.name, url: company.website, foundingDate: String(company.since),
  telephone: company.phone, brand: { '@type': 'Brand', name: company.product },
});

export const officesLd = () => company.offices.map((o) => ({
  '@context': 'https://schema.org', '@type': 'LocalBusiness', name: `${company.name} — ${o.city}`, telephone: company.phone, url: SITE_URL,
  address: { '@type': 'PostalAddress', streetAddress: o.area, addressLocality: o.city, addressRegion: o.region, addressCountry: 'IN' },
}));

export const softwareLd = (offers: { name: string; priceInr: number }[]) => ({
  '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: company.productLong, applicationCategory: 'EducationalApplication',
  operatingSystem: 'Android, iOS, Web', description: company.summary, publisher: { '@type': 'Organization', name: company.name },
  // Only real, set prices are published.
  ...(offers.length ? { offers: offers.map((o) => ({ '@type': 'Offer', name: o.name, price: o.priceInr, priceCurrency: 'INR', description: 'Per student per year, GST extra' })) } : {}),
});

export const faqLd = (items = faq) => ({
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
});

import type { Metadata } from 'next';
import { company, faq } from '@/content/site';
import { SITE_URL } from './config';

/** Title, description, canonical and sharing cards for one page. */
const SHARE_IMAGE = { url: '/og.png', width: 1200, height: 630, alt: 'VidyaOS school management software' };

export function meta(path: string, title: string, description: string): Metadata {
  const url = `${SITE_URL}${path === '/' ? '' : path}`;
  return {
    // "| VidyaOS" is added by the layout, unless that would make the title too long.
    title: title.length > 55 ? { absolute: title } : title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: company.product, locale: 'en_IN', type: 'website', images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [SHARE_IMAGE.url] },
  };
}

// One identity per thing, referred to by "@id", so engines connect company, product and site.
const ORG = `${SITE_URL}/#company`;
const PRODUCT = `${SITE_URL}/#product`;

export const organisationLd = () => ({
  '@context': 'https://schema.org', '@type': 'Organization', '@id': ORG, name: company.name, url: company.website, foundingDate: String(company.since),
  logo: `${SITE_URL}/logo-vidyaos.png`, telephone: company.phone, brand: { '@type': 'Brand', name: company.product },
  identifier: { '@type': 'PropertyValue', propertyID: 'CIN', value: company.cin },
  contactPoint: { '@type': 'ContactPoint', telephone: company.phone, contactType: 'sales', areaServed: 'IN', availableLanguage: ['en', 'hi'] },
});

export const websiteLd = () => ({ '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: SITE_URL, name: company.product, inLanguage: 'en-IN', publisher: { '@id': ORG }, about: { '@id': PRODUCT } });

/** The offices, for the pages that show them. */
export const officesLd = () => company.offices.map((o) => ({
  '@context': 'https://schema.org', '@type': 'LocalBusiness', name: `${company.name} — ${o.city}`, telephone: company.phone, url: SITE_URL, image: `${SITE_URL}/og.png`,
  parentOrganization: { '@id': ORG },
  address: { '@type': 'PostalAddress', streetAddress: o.area, addressLocality: o.city, addressRegion: o.region, addressCountry: 'IN' },
}));

export const softwareLd = (offers: { name: string; priceInr: number }[]) => ({
  '@context': 'https://schema.org', '@type': 'SoftwareApplication', '@id': PRODUCT, name: company.productLong, applicationCategory: 'EducationalApplication',
  operatingSystem: 'Android, iOS, Web', description: company.summary, publisher: { '@id': ORG },
  // Only real, set prices are published.
  ...(offers.length ? { offers: offers.map((o) => ({ '@type': 'Offer', name: o.name, price: o.priceInr, priceCurrency: 'INR', description: 'Per student per year, GST extra' })) } : {}),
});

export const faqLd = (items = faq) => ({
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
});

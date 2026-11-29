import '@fontsource-variable/inter';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import type { ReactNode } from 'react';
import { Footer } from '@/components/Footer';
import { Header, MobileBar } from '@/components/Header';
import { JsonLd } from '@/components/ui';
import { company } from '@/content/site';
import { SITE_URL } from '@/lib/config';
import { officesLd, organisationLd } from '@/lib/seo';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: company.productLong, template: `%s | ${company.product}` },
  description: company.summary,
  alternates: { types: { 'application/rss+xml': `${SITE_URL}/resources/rss.xml` } },
  verification: {
    google: process.env.NEXT_PUBLIC_GSC_VERIFICATION || undefined,
    other: process.env.NEXT_PUBLIC_BING_VERIFICATION ? { 'msvalidate.01': process.env.NEXT_PUBLIC_BING_VERIFICATION } : undefined,
  },
};
export const viewport: Viewport = { themeColor: '#172554' };

export default function RootLayout({ children }: { children: ReactNode }) {
  const ga = process.env.NEXT_PUBLIC_GA_ID;
  return (
    <html lang="en-IN">
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">Skip to content</a>
        <Header />
        <main id="main">{children}</main>
        <Footer />
        <MobileBar />
        <JsonLd data={[organisationLd(), ...officesLd()]} />
        {/* Analytics, and its cookies, only when an ID is configured. */}
        {ga && /^G-[A-Z0-9]+$/.test(ga) && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga}`} strategy="afterInteractive" />
            <Script id="ga" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga}')`}</Script>
          </>
        )}
      </body>
    </html>
  );
}

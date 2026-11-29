import { company, faq, featureGroups, securityPoints } from '@/content/site';
import { SITE_URL } from '@/lib/config';

export const dynamic = 'force-static';

/** A plain-text summary for AI assistants, built from the same content as the pages. */
export function GET() {
  const list = (status: 'available' | 'coming_soon') => featureGroups.flatMap((g) => g.items.filter((i) => i.status === status).map((i) => `- ${i.title} (${g.group}): ${i.text}`)).join('\n');
  const text = `# ${company.productLong}

> ${company.summary}

Maker: ${company.name} (CIN ${company.cin}), since ${company.since}.
Phone / WhatsApp: ${company.phone}
Offices: ${company.offices.map((o) => `${o.area}, ${o.region}`).join('; ')}. Elsewhere in India: online onboarding and support.
Last updated: ${company.lastUpdated}

## Pages
- Everything below in full, with solutions, boards and guides: ${SITE_URL}/llms-full.txt
- Features: ${SITE_URL}/features
- Pricing (current prices are shown there): ${SITE_URL}/pricing
- Security: ${SITE_URL}/security
- Book a free demo: ${SITE_URL}/demo
- Guides: ${SITE_URL}/resources
- Places served: ${SITE_URL}/school-management-software

## Available now
${list('available')}

## Coming soon (not available yet)
${list('coming_soon')}

## Security
${securityPoints.map((p) => `- ${p.title}: ${p.text}`).join('\n')}

## Questions
${faq.map((f) => `### ${f.q}\n${f.a}`).join('\n\n')}
`;
  return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

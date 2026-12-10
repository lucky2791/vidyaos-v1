/**
 * Roles of the Ethersoftex team on the platform console. Each role holds a few
 * areas; every /platform route belongs to one area. The server checks it, and
 * the web app only hides what the server would refuse anyway.
 */
export const PLATFORM_AREAS = [
  'schools.view', 'schools.add', 'schools.manage', 'billing.view', 'billing.manage',
  'website.view', 'website.manage', 'announce', 'audit', 'health.view', 'health.manage', 'integrations', 'admins',
] as const;
export type PlatformArea = (typeof PLATFORM_AREAS)[number];

export const PLATFORM_ROLE_KEYS = ['owner', 'support', 'sales', 'accounts', 'technical', 'viewer'] as const;
export type PlatformRole = (typeof PLATFORM_ROLE_KEYS)[number];

export const PLATFORM_ROLES: Record<PlatformRole, { name: string; areas: readonly PlatformArea[] }> = {
  owner: { name: 'Super Admin', areas: PLATFORM_AREAS },
  support: { name: 'Support', areas: ['schools.view', 'schools.add', 'schools.manage', 'announce', 'audit', 'health.view'] },
  sales: { name: 'Sales', areas: ['schools.view', 'schools.add', 'website.view', 'website.manage'] },
  accounts: { name: 'Accounts', areas: ['schools.view', 'billing.view', 'billing.manage', 'audit'] },
  technical: { name: 'Technical', areas: ['schools.view', 'audit', 'health.view', 'health.manage', 'integrations'] },
  viewer: { name: 'Viewer', areas: ['schools.view', 'billing.view', 'website.view', 'audit', 'health.view'] },
};

export const platformRole = (key: string | null | undefined) => PLATFORM_ROLES[key as PlatformRole] ?? PLATFORM_ROLES.viewer;

/** The area a platform route belongs to. A route that is not listed is for Super Admins only. */
export function areaOf(method: string, route: string): PlatformArea {
  const path = route.replace(/^\/api/, '').replace(/^\/platform\//, '');
  const read = method === 'GET' || method === 'HEAD';
  const [first] = path.split('/');
  switch (first) {
    case 'overview': return 'schools.view';
    case 'schools':
      if (read) return 'schools.view';
      if (path === 'schools') return 'schools.add';
      // Plan, paid-until date, suspension and money received.
      if (path.endsWith('/payments') || (method === 'PATCH' && path === 'schools/:id')) return 'billing.manage';
      return 'schools.manage';
    case 'plans': return read ? 'schools.view' : 'billing.manage';
    case 'billing': return 'billing.view';
    case 'accounts': return read ? 'billing.view' : 'billing.manage';
    case 'gst':
    case 'billing-profile': return 'billing.manage';
    case 'signups':
    case 'website':
    case 'leads': return read ? 'website.view' : 'website.manage';
    case 'announcements': return 'announce';
    case 'audit': return 'audit';
    case 'health': return read ? 'health.view' : 'health.manage';
    case 'integrations': return 'integrations';
    default: return 'admins';
  }
}

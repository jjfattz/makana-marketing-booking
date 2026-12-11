/**
 * Roles and what each can do. Mirrors the matrix in the mockup's Team & roles page,
 * plus the Designer role from the website-design notes.
 */
export const ROLES = ['owner', 'admin', 'sales', 'captain', 'guide', 'accountant', 'designer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  sales: 'Sales rep',
  captain: 'Captain / check-in',
  guide: 'Guide',
  accountant: 'Accountant',
  designer: 'Designer'
};

export const AREAS = [
  'orders',
  'refunds',
  'bookings',
  'checkin',
  'pos',
  'customers',
  'catalog',
  'availability',
  'websites',
  'reports',
  'payments',
  'team',
  'account'
] as const;
export type Area = (typeof AREAS)[number];

export type Level = 'none' | 'view' | 'full';

//                       owner   admin   sales   captain guide   account designer
const M: Record<Area, Level[]> = {
  orders:       ['full', 'full', 'full', 'view', 'none', 'view', 'none'],
  refunds:      ['full', 'full', 'none', 'none', 'none', 'view', 'none'],
  bookings:     ['full', 'full', 'full', 'full', 'view', 'view', 'none'],
  checkin:      ['full', 'full', 'full', 'full', 'full', 'none', 'none'],
  pos:          ['full', 'full', 'full', 'none', 'none', 'none', 'none'],
  customers:    ['full', 'full', 'full', 'view', 'none', 'view', 'none'],
  catalog:      ['full', 'full', 'view', 'view', 'view', 'view', 'view'],
  availability: ['full', 'full', 'view', 'full', 'view', 'none', 'none'],
  websites:     ['full', 'full', 'none', 'none', 'none', 'none', 'full'],
  reports:      ['full', 'full', 'view', 'none', 'none', 'full', 'none'],
  payments:     ['full', 'view', 'none', 'none', 'none', 'view', 'none'],
  team:         ['full', 'full', 'none', 'none', 'none', 'none', 'none'],
  account:      ['full', 'full', 'view', 'view', 'view', 'view', 'view']
};

export function level(role: Role, area: Area): Level {
  return M[area][ROLES.indexOf(role)] ?? 'none';
}

/** can('designer', 'websites', 'full') */
export function can(role: Role, area: Area, need: 'view' | 'full' = 'view'): boolean {
  const l = level(role, area);
  return need === 'view' ? l !== 'none' : l === 'full';
}

export function permissionsFor(role: Role): Record<Area, Level> {
  return Object.fromEntries(AREAS.map((a) => [a, level(role, a)])) as Record<Area, Level>;
}

/**
 * Provided code: the dataset's rules in TypeScript (the same rules seed.sql uses).
 * Read it to understand the data. The tests use it to compute expected answers.
 */
export const ORG_COUNT = 40;
export const USER_COUNT = 600;
export const INVOICE_COUNT = 1_200;

export type Plan = 'free' | 'pro' | 'enterprise';
export type Role = 'owner' | 'admin' | 'member';
export type InvoiceStatus = 'paid' | 'open' | 'void';

const DOMAINS = ['acme.test', 'globex.test', 'initech.test', 'umbrella.test'] as const;

export function orgPlan(id: number): Plan {
  if (id % 10 === 0) return 'enterprise';
  return [1, 2, 3].includes(id % 10) ? 'pro' : 'free';
}

export const userOrg = (id: number): number => ((id - 1) % ORG_COUNT) + 1;

export function userRole(id: number): Role {
  if (id <= 40) return 'owner';
  if (id <= 80 && userOrg(id) % 3 !== 0) return 'admin';
  return 'member';
}

export const userEmail = (id: number): string => `user${id}@${DOMAINS[userOrg(id) % 4] ?? ''}`;

export interface Invoice {
  readonly id: number;
  readonly orgId: number;
  readonly amountCents: number;
  readonly status: InvoiceStatus;
  readonly issuedAt: Date;
}

export function invoice(id: number): Invoice {
  const month = Math.floor((id - 1) / ORG_COUNT);
  return {
    id,
    orgId: ((id - 1) % ORG_COUNT) + 1,
    amountCents: 1000 + ((id * 37) % 9000),
    status: month === 6 ? 'void' : id % 10 === 5 ? 'open' : 'paid',
    issuedAt: new Date(Date.UTC(2025, month, 1 + ((id - 1) % 28))),
  };
}

export const allInvoices = (): Invoice[] => Array.from({ length: INVOICE_COUNT }, (_, i) => invoice(i + 1));

export const TEAMS: readonly { id: number; orgId: number; parentId: number | null; name: string }[] = [
  { id: 1, orgId: 1, parentId: null, name: 'Engineering' },
  { id: 2, orgId: 1, parentId: 1, name: 'Platform' },
  { id: 3, orgId: 1, parentId: 2, name: 'Backend' },
  { id: 4, orgId: 1, parentId: 2, name: 'Frontend' },
  { id: 5, orgId: 1, parentId: 1, name: 'Data' },
  { id: 6, orgId: 1, parentId: 5, name: 'Machine Learning' },
  { id: 7, orgId: 1, parentId: 6, name: 'Research' },
  { id: 8, orgId: 1, parentId: null, name: 'Sales' },
  { id: 9, orgId: 1, parentId: 8, name: 'EMEA' },
  { id: 10, orgId: 1, parentId: 8, name: 'APAC' },
  { id: 11, orgId: 1, parentId: 10, name: 'India' },
  { id: 12, orgId: 2, parentId: null, name: 'Everyone' },
];

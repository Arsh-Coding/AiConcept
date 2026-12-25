/** Reference solution for lab 3.4, exercise 2. */
import { z } from 'zod';

export type Severity = 'UNKNOWN' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface IgnoreRule {
  readonly id: string;
  readonly statement?: string;
  readonly expired_at?: string;
}

export interface GatePolicy {
  readonly failOn: readonly Severity[];
  readonly ignoreUnfixed: boolean;
  readonly ignores: readonly IgnoreRule[];
}

export interface Finding {
  readonly target: string;
  readonly id: string;
  readonly pkgName: string;
  readonly installedVersion: string;
  readonly fixedVersion: string | null;
  readonly severity: Severity;
}

export type IgnoreProblem = 'missing-statement' | 'invalid-expiry' | 'expired' | 'unused';

export interface GateResult {
  readonly passed: boolean;
  readonly blocking: readonly Finding[];
  readonly ignored: readonly { readonly finding: Finding; readonly rule: IgnoreRule }[];
  readonly belowThreshold: readonly Finding[];
  readonly unfixed: readonly Finding[];
  readonly ignoreProblems: readonly { readonly rule: IgnoreRule; readonly problem: IgnoreProblem }[];
}

export class InvalidReportError extends Error {
  override readonly name = 'InvalidReportError';
}

const SEVERITIES = ['UNKNOWN', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

// Only the fields the gate reads. z.object strips everything else, so new Trivy fields don't
// break the gate, while a renamed or retyped field we depend on does (fail closed).
const vulnerabilitySchema = z.object({
  VulnerabilityID: z.string(),
  PkgName: z.string(),
  InstalledVersion: z.string(),
  FixedVersion: z.string().optional(),
  Severity: z.enum(SEVERITIES),
});

const reportSchema = z.object({
  SchemaVersion: z.literal(2),
  Results: z
    .array(
      z.object({
        Target: z.string(),
        Vulnerabilities: z.array(vulnerabilitySchema).nullish(),
      }),
    )
    .nullish(),
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Midnight UTC at the start of the date, or null if it isn't a real calendar date. */
function expiryInstant(value: string | undefined): number | null {
  if (value === undefined || !DATE.test(value)) return null;
  const instant = Date.parse(`${value}T00:00:00.000Z`);
  // Date.parse rolls 2030-02-30 over to March 2; a round trip catches it.
  if (Number.isNaN(instant) || new Date(instant).toISOString().slice(0, 10) !== value) return null;
  return instant;
}

function problemOf(rule: IgnoreRule, now: Date): Exclude<IgnoreProblem, 'unused'> | null {
  if (rule.statement === undefined || rule.statement.trim() === '') return 'missing-statement';
  const expiry = expiryInstant(rule.expired_at);
  if (expiry === null) return 'invalid-expiry';
  // Same comparison as Trivy (ExpiredAt.Before(now)): still valid at exactly midnight.
  return expiry < now.getTime() ? 'expired' : null;
}

const RANK: Readonly<Record<Severity, number>> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, UNKNOWN: 4 };

// Code-point order, so the sort doesn't depend on the machine's locale.
const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function compareFindings(a: Finding, b: Finding): number {
  return (
    RANK[a.severity] - RANK[b.severity] ||
    byCodePoint(a.id, b.id) ||
    byCodePoint(a.pkgName, b.pkgName) ||
    byCodePoint(a.target, b.target)
  );
}

export function gateTrivyReport(report: unknown, policy: GatePolicy, now: Date): GateResult {
  const parsed = reportSchema.safeParse(report);
  if (!parsed.success) {
    throw new InvalidReportError(`not a Trivy SchemaVersion 2 report: ${z.prettifyError(parsed.error)}`);
  }

  const findings: Finding[] = (parsed.data.Results ?? []).flatMap((result) =>
    (result.Vulnerabilities ?? []).map((vulnerability) => ({
      target: result.Target,
      id: vulnerability.VulnerabilityID,
      pkgName: vulnerability.PkgName,
      installedVersion: vulnerability.InstalledVersion,
      fixedVersion:
        vulnerability.FixedVersion !== undefined && vulnerability.FixedVersion.trim() !== ''
          ? vulnerability.FixedVersion
          : null,
      severity: vulnerability.Severity,
    })),
  );

  const unusable: { rule: IgnoreRule; problem: IgnoreProblem }[] = [];
  const usable: IgnoreRule[] = [];
  for (const rule of policy.ignores) {
    const problem = problemOf(rule, now);
    if (problem === null) usable.push(rule);
    else unusable.push({ rule, problem });
  }

  const failOn = new Set(policy.failOn);
  const matched = new Set<IgnoreRule>();
  const blocking: Finding[] = [];
  const ignored: { finding: Finding; rule: IgnoreRule }[] = [];
  const belowThreshold: Finding[] = [];
  const unfixed: Finding[] = [];

  for (const finding of findings) {
    const rule = usable.find((candidate) => candidate.id === finding.id);
    if (rule !== undefined) {
      matched.add(rule);
      ignored.push({ finding, rule });
    } else if (!failOn.has(finding.severity)) {
      belowThreshold.push(finding);
    } else if (policy.ignoreUnfixed && finding.fixedVersion === null) {
      unfixed.push(finding);
    } else {
      blocking.push(finding);
    }
  }

  // A stale exception is a smell (the CVE was fixed or the package removed), so report it.
  const unused = usable
    .filter((rule) => !matched.has(rule))
    .map((rule) => ({ rule, problem: 'unused' as const }));

  return {
    passed: blocking.length === 0,
    blocking: blocking.sort(compareFindings),
    ignored,
    belowThreshold,
    unfixed,
    ignoreProblems: [...unusable, ...unused],
  };
}

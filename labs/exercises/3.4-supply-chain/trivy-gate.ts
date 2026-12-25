/**
 * Exercise 2 (checkpoint 3.4): a vulnerability gate over a Trivy JSON report.
 *
 * The pipeline scans the image with `trivy image --format json` and decides whether it may be
 * pushed. Trivy can fail the build by itself (`--exit-code 1 --severity HIGH,CRITICAL`), but a
 * gate you own also enforces your exception rules: every ignored finding needs a reason and an
 * expiry date, expired exceptions stop working and get reported, and stale ones get noticed.
 *
 * TODO: implement `gateTrivyReport(report, policy, now)`.
 * - `report` is parsed JSON from a file (untrusted input). Validate it with Zod and throw
 *   `InvalidReportError` unless `SchemaVersion` is 2 and every vulnerability has string
 *   `VulnerabilityID`, `PkgName` and `InstalledVersion`, and a `Severity` of UNKNOWN, LOW,
 *   MEDIUM, HIGH or CRITICAL. Ignore fields you don't need. `Results` and `Vulnerabilities` may
 *   be missing or null, which means nothing was found.
 * - Each entry of `Results[].Vulnerabilities[]` is one finding, tagged with its result's `Target`.
 *   `fixedVersion` is `FixedVersion` when that's a non-empty string, otherwise null (no fix
 *   published yet). Trivy's own `--ignore-unfixed` decides by the `Status` field; this gate
 *   decides by `FixedVersion`, which Trivy fills in only when a fix exists.
 * - Every finding goes into exactly one bucket, checked in this order:
 *   1. `ignored`: a usable ignore rule has the same id (as `{ finding, rule }`).
 *   2. `belowThreshold`: its severity isn't in `policy.failOn`.
 *   3. `unfixed`: `policy.ignoreUnfixed` is true and `fixedVersion` is null.
 *   4. `blocking`: everything else. The gate passes only when nothing is blocking.
 * - Ignore rules mirror `.trivyignore.yaml` entries (`id`, `statement`, `expired_at`). A rule is
 *   usable only if it has a non-empty `statement`, an `expired_at` that is a real calendar date
 *   written as YYYY-MM-DD, and hasn't expired. Like Trivy, an expiry date means midnight UTC at
 *   the start of that day, and the rule still applies at exactly that instant.
 * - `ignoreProblems` lists every rule that isn't usable with its first problem, checked in the
 *   order 'missing-statement', 'invalid-expiry', 'expired'; then every usable rule that matched no
 *   finding, as 'unused'. Keep the order of `policy.ignores` within each group.
 * - Sort `blocking` by severity (CRITICAL first), then id, then package name, then target,
 *   comparing strings by code point (`a < b`), not by locale. The other buckets keep report order.
 *
 * Docs: https://trivy.dev/latest/docs/configuration/reporting/#json,
 * https://trivy.dev/latest/docs/configuration/filtering/#trivyignoreyaml
 */
import { todo } from '../../todo.ts';

export type Severity = 'UNKNOWN' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

/** One entry of `.trivyignore.yaml`'s `vulnerabilities:` list (field names as in the file). */
export interface IgnoreRule {
  readonly id: string;
  readonly statement?: string;
  /** YYYY-MM-DD */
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

/** Provided: thrown when the report isn't a Trivy SchemaVersion 2 report. */
export class InvalidReportError extends Error {
  override readonly name = 'InvalidReportError';
}

export function gateTrivyReport(report: unknown, policy: GatePolicy, now: Date): GateResult {
  return todo('3.4', 'gateTrivyReport', report, policy, now);
}

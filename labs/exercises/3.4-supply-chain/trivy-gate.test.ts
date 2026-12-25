import { describe, expect, it } from 'vitest';
import {
  type Finding,
  gateTrivyReport,
  type GatePolicy,
  type IgnoreRule,
  InvalidReportError,
} from '#impl/3.4-supply-chain/trivy-gate.ts';
import { cleanReport, NODE_TARGET, nodeImageReport, OS_TARGET } from './trivy-fixtures.ts';

const NOW = new Date('2030-01-15T09:00:00.000Z');
const strict: GatePolicy = { failOn: ['HIGH', 'CRITICAL'], ignoreUnfixed: false, ignores: [] };
const ids = (findings: readonly Finding[]) => findings.map((finding) => `${finding.id} ${finding.pkgName}`);

/** True when the gate rejects the report as invalid. Other errors (like "Not implemented yet") propagate. */
function rejects(report: unknown): boolean {
  try {
    gateTrivyReport(report, strict, NOW);
  } catch (error) {
    if (error instanceof InvalidReportError) return true;
    throw error;
  }
  return false;
}

describe('2. Trivy gate', () => {
  describe('findings and severities', () => {
    it('blocks HIGH and CRITICAL findings, sorted by severity, id, package and target', () => {
      const result = gateTrivyReport(nodeImageReport, strict, NOW);
      expect(result.passed).toBe(false);
      expect(ids(result.blocking)).toEqual([
        'CVE-2023-45853 zlib1g',
        'CVE-2024-21538 cross-spawn',
        'CVE-2024-6119 libssl3',
        'CVE-2024-6119 openssl',
      ]);
      expect(ids(result.belowThreshold)).toEqual([
        'CVE-2022-0563 libblkid1',
        'CVE-2005-2541 tar',
        'CVE-2025-5889 brace-expansion',
      ]);
      expect(result.unfixed).toEqual([]);
      expect(result.ignored).toEqual([]);
    });

    it('keeps the target and versions of each finding', () => {
      const [first, second] = gateTrivyReport(nodeImageReport, strict, NOW).blocking;
      expect(first).toEqual({
        target: OS_TARGET,
        id: 'CVE-2023-45853',
        pkgName: 'zlib1g',
        installedVersion: '1:1.2.13.dfsg-1',
        fixedVersion: null,
        severity: 'CRITICAL',
      });
      expect(second).toEqual({
        target: NODE_TARGET,
        id: 'CVE-2024-21538',
        pkgName: 'cross-spawn',
        installedVersion: '7.0.3',
        fixedVersion: '7.0.5, 6.0.6',
        severity: 'HIGH',
      });
    });

    it('moves findings without a fix to `unfixed` when ignoreUnfixed is on', () => {
      const result = gateTrivyReport(nodeImageReport, { ...strict, ignoreUnfixed: true }, NOW);
      expect(ids(result.unfixed)).toEqual(['CVE-2023-45853 zlib1g']);
      expect(ids(result.blocking)).toEqual([
        'CVE-2024-21538 cross-spawn',
        'CVE-2024-6119 libssl3',
        'CVE-2024-6119 openssl',
      ]);
    });

    it('treats an empty FixedVersion as no fix', () => {
      const result = gateTrivyReport(
        nodeImageReport,
        { failOn: ['LOW'], ignoreUnfixed: true, ignores: [] },
        NOW,
      );
      expect(ids(result.unfixed)).toEqual(['CVE-2022-0563 libblkid1', 'CVE-2005-2541 tar']);
      expect(ids(result.blocking)).toEqual(['CVE-2025-5889 brace-expansion']);
    });

    it('passes when only CRITICAL counts and the critical finding has no fix', () => {
      const result = gateTrivyReport(
        nodeImageReport,
        { failOn: ['CRITICAL'], ignoreUnfixed: true, ignores: [] },
        NOW,
      );
      expect(result.passed).toBe(true);
      expect(result.blocking).toEqual([]);
      expect(ids(result.unfixed)).toEqual(['CVE-2023-45853 zlib1g']);
      expect(result.belowThreshold).toHaveLength(6);
    });

    it('can fail on UNKNOWN severities too', () => {
      const report = {
        SchemaVersion: 2,
        Results: [
          {
            Target: NODE_TARGET,
            Vulnerabilities: [
              {
                VulnerabilityID: 'GHSA-xxxx-yyyy-zzzz',
                PkgName: 'left-pad',
                InstalledVersion: '1.0.0',
                FixedVersion: '1.0.1',
                Severity: 'UNKNOWN',
              },
            ],
          },
        ],
      };
      expect(
        gateTrivyReport(report, { failOn: ['UNKNOWN'], ignoreUnfixed: false, ignores: [] }, NOW).passed,
      ).toBe(false);
      expect(gateTrivyReport(report, strict, NOW).passed).toBe(true);
    });

    it('passes a clean report', () => {
      const result = gateTrivyReport(cleanReport, strict, NOW);
      expect(result).toEqual({
        passed: true,
        blocking: [],
        ignored: [],
        belowThreshold: [],
        unfixed: [],
        ignoreProblems: [],
      });
    });
  });

  describe('ignore rules', () => {
    const npmRule: IgnoreRule = {
      id: 'CVE-2024-21538',
      statement: 'npm is not run in production; remove it from the runtime stage (issue #42)',
      expired_at: '2030-02-01',
    };
    const opensslRule: IgnoreRule = {
      id: 'CVE-2024-6119',
      statement: 'Waiting for the next base image rebuild',
      expired_at: '2030-01-20',
    };

    it('applies a rule with a statement and a future expiry, to every package with that id', () => {
      const result = gateTrivyReport(nodeImageReport, { ...strict, ignores: [npmRule, opensslRule] }, NOW);
      expect(ids(result.blocking)).toEqual(['CVE-2023-45853 zlib1g']);
      expect(result.ignored.map(({ finding, rule }) => [finding.pkgName, rule])).toEqual([
        ['libssl3', opensslRule],
        ['openssl', opensslRule],
        ['cross-spawn', npmRule],
      ]);
      expect(result.ignoreProblems).toEqual([]);
    });

    it('ignores a matching finding even when it is below the threshold', () => {
      const rule: IgnoreRule = {
        id: 'CVE-2005-2541',
        statement: 'tar is never run on untrusted archives',
        expired_at: '2030-06-01',
      };
      const result = gateTrivyReport(nodeImageReport, { ...strict, ignores: [rule] }, NOW);
      expect(result.ignored.map(({ finding }) => finding.pkgName)).toEqual(['tar']);
      expect(result.ignoreProblems).toEqual([]);
    });

    it('stops applying a rule after its expiry date and reports it', () => {
      const expired: IgnoreRule = { ...opensslRule, expired_at: '2030-01-10' };
      const result = gateTrivyReport(nodeImageReport, { ...strict, ignores: [expired] }, NOW);
      expect(ids(result.blocking)).toContain('CVE-2024-6119 libssl3');
      expect(result.ignored).toEqual([]);
      expect(result.ignoreProblems).toEqual([{ rule: expired, problem: 'expired' }]);
    });

    it('treats the expiry date as midnight UTC, still valid at exactly that instant', () => {
      const rule: IgnoreRule = { ...npmRule, expired_at: '2030-01-15' };
      const at = (iso: string) =>
        gateTrivyReport(nodeImageReport, { ...strict, ignores: [rule] }, new Date(iso));
      expect(at('2030-01-14T23:59:59.999Z').ignored).toHaveLength(1);
      expect(at('2030-01-15T00:00:00.000Z').ignored).toHaveLength(1);
      expect(at('2030-01-15T00:00:00.001Z').ignored).toHaveLength(0);
      expect(at('2030-01-15T00:00:00.001Z').ignoreProblems).toEqual([{ rule, problem: 'expired' }]);
    });

    it('uses the injected time, not the machine clock', () => {
      const rule: IgnoreRule = { ...npmRule, expired_at: '2000-01-01' };
      const result = gateTrivyReport(
        nodeImageReport,
        { ...strict, ignores: [rule] },
        new Date('1999-12-31T12:00:00Z'),
      );
      expect(result.ignored).toHaveLength(1);
    });

    it('requires a statement', () => {
      const noStatement: IgnoreRule = { id: 'CVE-2024-21538', expired_at: '2030-02-01' };
      const blankStatement: IgnoreRule = { ...npmRule, statement: '   ' };
      const result = gateTrivyReport(
        nodeImageReport,
        { ...strict, ignores: [noStatement, blankStatement] },
        NOW,
      );
      expect(ids(result.blocking)).toContain('CVE-2024-21538 cross-spawn');
      expect(result.ignoreProblems).toEqual([
        { rule: noStatement, problem: 'missing-statement' },
        { rule: blankStatement, problem: 'missing-statement' },
      ]);
    });

    it.each(['2030-02-30', '2030-1-5', '30-01-2030', 'next week', '2030-01-15T00:00:00Z'])(
      'rejects the expiry %j',
      (expiredAt) => {
        const rule: IgnoreRule = { ...npmRule, expired_at: expiredAt };
        const result = gateTrivyReport(nodeImageReport, { ...strict, ignores: [rule] }, NOW);
        expect(result.ignored).toEqual([]);
        expect(result.ignoreProblems).toEqual([{ rule, problem: 'invalid-expiry' }]);
      },
    );

    it('requires an expiry date (no permanent exceptions)', () => {
      const rule: IgnoreRule = { id: 'CVE-2024-21538', statement: 'forever' };
      expect(gateTrivyReport(nodeImageReport, { ...strict, ignores: [rule] }, NOW).ignoreProblems).toEqual([
        { rule, problem: 'invalid-expiry' },
      ]);
    });

    it('reports the statement problem before the expiry problem', () => {
      const rule: IgnoreRule = { id: 'CVE-2024-21538', expired_at: 'never' };
      expect(gateTrivyReport(nodeImageReport, { ...strict, ignores: [rule] }, NOW).ignoreProblems).toEqual([
        { rule, problem: 'missing-statement' },
      ]);
    });

    it('reports usable rules that match nothing, after the unusable ones', () => {
      const stale: IgnoreRule = {
        id: 'CVE-2021-44228',
        statement: 'log4j, long gone',
        expired_at: '2031-01-01',
      };
      const expired: IgnoreRule = { ...npmRule, expired_at: '2029-12-31' };
      const result = gateTrivyReport(
        nodeImageReport,
        { ...strict, ignores: [stale, expired, opensslRule] },
        NOW,
      );
      expect(result.ignoreProblems).toEqual([
        { rule: expired, problem: 'expired' },
        { rule: stale, problem: 'unused' },
      ]);
    });
  });

  describe('report validation', () => {
    it.each([
      ['null', null],
      ['a string', 'not json'],
      ['an array', []],
      ['schema version 1', { SchemaVersion: 1, Results: [] }],
      ['a missing schema version', { Results: [] }],
      [
        'an unknown severity',
        {
          SchemaVersion: 2,
          Results: [
            {
              Target: 't',
              Vulnerabilities: [
                { VulnerabilityID: 'CVE-1', PkgName: 'p', InstalledVersion: '1', Severity: 'SEVERE' },
              ],
            },
          ],
        },
      ],
      [
        'a vulnerability without a package name',
        {
          SchemaVersion: 2,
          Results: [
            {
              Target: 't',
              Vulnerabilities: [{ VulnerabilityID: 'CVE-1', InstalledVersion: '1', Severity: 'HIGH' }],
            },
          ],
        },
      ],
      ['a result without a target', { SchemaVersion: 2, Results: [{ Vulnerabilities: [] }] }],
    ])('rejects %s', (_label, report) => {
      expect(rejects(report)).toBe(true);
    });

    it('accepts missing or null Results and Vulnerabilities', () => {
      expect(rejects({ SchemaVersion: 2 })).toBe(false);
      expect(rejects({ SchemaVersion: 2, Results: null })).toBe(false);
      expect(rejects({ SchemaVersion: 2, Results: [{ Target: 't', Vulnerabilities: null }] })).toBe(false);
      expect(gateTrivyReport({ SchemaVersion: 2, Results: null }, strict, NOW).passed).toBe(true);
    });

    it('throws InvalidReportError, never a plain TypeError, for wrong types', () => {
      // rejects() lets any other error through, so a TypeError fails this test.
      expect(rejects({ SchemaVersion: 2, Results: 'oops' })).toBe(true);
      expect(rejects({ SchemaVersion: 2, Results: [{ Target: 't', Vulnerabilities: {} }] })).toBe(true);
    });
  });
});

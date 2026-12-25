/**
 * Provided test data (not an exercise); don't change it.
 *
 * A trimmed report in the shape of `trivy image --format json` (SchemaVersion 2) for a Node 24
 * image on Debian 12, as the build job would scan it before pushing to ECR. Real reports carry
 * more fields per vulnerability (CVSS, references, dates), so the gate must ignore fields it
 * doesn't use. The CVE IDs are real; versions and titles are illustrative.
 *
 * Note the second result: npm ships inside the official Node image, so its dependencies show up
 * in the scan even though the app never runs npm in production.
 */
const IMAGE = '123456789012.dkr.ecr.eu-west-1.amazonaws.com/saas';
const DIGEST = 'sha256:4c1f7a3f9a8ad06e3b5f0e1a6f3a2a7e9d4c0b8a1f2e3d4c5b6a7980e1f2a3b4';

export const OS_TARGET = `${IMAGE}@${DIGEST} (debian 12.11)`;
export const NODE_TARGET = 'Node.js';

export const nodeImageReport: unknown = {
  SchemaVersion: 2,
  CreatedAt: '2030-01-15T09:00:00.123456789Z',
  ArtifactName: `${IMAGE}@${DIGEST}`,
  ArtifactType: 'container_image',
  Metadata: {
    OS: { Family: 'debian', Name: '12.11' },
    ImageID: 'sha256:9b2f4c6d8e0a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e2f4a6b8c',
    RepoDigests: [`${IMAGE}@${DIGEST}`],
    ImageConfig: { architecture: 'arm64', os: 'linux' },
  },
  Results: [
    {
      Target: OS_TARGET,
      Class: 'os-pkgs',
      Type: 'debian',
      Vulnerabilities: [
        {
          VulnerabilityID: 'CVE-2023-45853',
          PkgID: 'zlib1g@1:1.2.13.dfsg-1',
          PkgName: 'zlib1g',
          PkgIdentifier: {
            PURL: 'pkg:deb/debian/zlib1g@1.2.13.dfsg-1?arch=arm64&distro=debian-12.11&epoch=1',
          },
          InstalledVersion: '1:1.2.13.dfsg-1',
          Status: 'will_not_fix',
          SeveritySource: 'nvd',
          Title: 'zlib: integer overflow in MiniZip',
          Severity: 'CRITICAL',
          CweIDs: ['CWE-190'],
        },
        {
          VulnerabilityID: 'CVE-2024-6119',
          PkgID: 'libssl3@3.0.14-1~deb12u1',
          PkgName: 'libssl3',
          InstalledVersion: '3.0.14-1~deb12u1',
          FixedVersion: '3.0.14-1~deb12u2',
          Status: 'fixed',
          SeveritySource: 'debian',
          Title: 'openssl: possible denial of service in X.509 name checks',
          Severity: 'HIGH',
        },
        {
          VulnerabilityID: 'CVE-2024-6119',
          PkgID: 'openssl@3.0.14-1~deb12u1',
          PkgName: 'openssl',
          InstalledVersion: '3.0.14-1~deb12u1',
          FixedVersion: '3.0.14-1~deb12u2',
          Status: 'fixed',
          SeveritySource: 'debian',
          Title: 'openssl: possible denial of service in X.509 name checks',
          Severity: 'HIGH',
        },
        {
          VulnerabilityID: 'CVE-2022-0563',
          PkgID: 'libblkid1@2.38.1-5+deb12u3',
          PkgName: 'libblkid1',
          InstalledVersion: '2.38.1-5+deb12u3',
          Status: 'will_not_fix',
          Severity: 'LOW',
        },
        {
          VulnerabilityID: 'CVE-2005-2541',
          PkgID: 'tar@1.34+dfsg-1.2+deb12u1',
          PkgName: 'tar',
          InstalledVersion: '1.34+dfsg-1.2+deb12u1',
          FixedVersion: '',
          Status: 'will_not_fix',
          Severity: 'LOW',
        },
      ],
    },
    {
      Target: NODE_TARGET,
      Class: 'lang-pkgs',
      Type: 'node-pkg',
      Vulnerabilities: [
        {
          VulnerabilityID: 'CVE-2024-21538',
          PkgID: 'cross-spawn@7.0.3',
          PkgName: 'cross-spawn',
          PkgPath: 'usr/local/lib/node_modules/npm/node_modules/cross-spawn/package.json',
          PkgIdentifier: { PURL: 'pkg:npm/cross-spawn@7.0.3' },
          InstalledVersion: '7.0.3',
          FixedVersion: '7.0.5, 6.0.6',
          Status: 'fixed',
          SeveritySource: 'ghsa',
          Title: 'cross-spawn: regular expression denial of service',
          Severity: 'HIGH',
        },
        {
          VulnerabilityID: 'CVE-2025-5889',
          PkgID: 'brace-expansion@2.0.1',
          PkgName: 'brace-expansion',
          PkgPath: 'usr/local/lib/node_modules/npm/node_modules/brace-expansion/package.json',
          InstalledVersion: '2.0.1',
          FixedVersion: '2.0.2, 1.1.12',
          Status: 'fixed',
          SeveritySource: 'ghsa',
          Title: 'brace-expansion: regular expression denial of service',
          Severity: 'LOW',
        },
      ],
    },
    // Trivy lists every scanned target, including ones with nothing to report.
    { Target: 'app/package-lock.json', Class: 'lang-pkgs', Type: 'npm', Vulnerabilities: null },
  ],
};

/** A clean scan: targets but no vulnerabilities. */
export const cleanReport: unknown = {
  SchemaVersion: 2,
  ArtifactName: `${IMAGE}@${DIGEST}`,
  ArtifactType: 'container_image',
  Results: [{ Target: OS_TARGET, Class: 'os-pkgs', Type: 'debian' }],
};

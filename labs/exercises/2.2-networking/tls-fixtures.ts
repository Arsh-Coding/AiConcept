/**
 * Provided test fixtures (not an exercise): the certificates in fixtures/tls/; don't change it.
 *
 * fixtures/tls/make-fixtures.sh made them with OpenSSL (P-256 keys, keys not kept):
 *
 * | Name                    | Subject CN          | Issued by           | Valid (UTC)               | Notes                                    |
 * | ----------------------- | ------------------- | ------------------- | ------------------------- | ---------------------------------------- |
 * | `root`                  | Lab Root CA         | itself              | 2030-01-01 to 2045-01-01  | The root the client trusts               |
 * | `intermediate`          | Lab Intermediate CA | Lab Root CA         | 2030-01-01 to 2040-01-01  | CA:TRUE, pathlen 0                       |
 * | `intermediate-expiring` | Lab Intermediate CA | Lab Root CA         | 2030-01-01 to 2031-06-30T23:59:59 | Same name and key, shorter validity |
 * | `leaf`                  | api.example.test    | Lab Intermediate CA | 2031-01-01 to 2032-01-01  | SAN DNS:api.example.test, IP:127.0.0.1   |
 * | `wildcard`              | *.example.test      | Lab Intermediate CA | 2031-01-01 to 2032-01-01  | SAN DNS:*.example.test                   |
 * | `cn-only`               | api.example.test    | Lab Intermediate CA | 2031-01-01 to 2032-01-01  | No subjectAltName at all                 |
 * | `plain`                 | plain.example.test  | Lab Intermediate CA | 2031-01-01 to 2032-01-01  | A leaf: CA:FALSE, no keyUsage            |
 * | `evil`                  | bank.example.test   | plain.example.test  | 2031-01-01 to 2032-01-01  | Signed with the `plain` leaf's key       |
 * | `self-signed`           | api.example.test    | itself              | 2031-01-01 to 2032-01-01  | A dev certificate, CA:FALSE              |
 * | `other-root`            | Other Root CA       | itself              | 2030-01-01 to 2045-01-01  | A CA the client doesn't trust            |
 * | `other-leaf`            | api.example.test    | Other Root CA       | 2031-01-01 to 2032-01-01  |                                          |
 * | `fake-root`             | Lab Root CA         | itself              | 2030-01-01 to 2045-01-01  | Copies the trusted root's name, new key  |
 * | `fake-intermediate`     | Lab Intermediate CA | fake Lab Root CA    | 2030-01-01 to 2040-01-01  | Copies the intermediate's name           |
 * | `fake-leaf`             | api.example.test    | fake intermediate   | 2031-01-01 to 2032-01-01  | Copies the leaf's names                  |
 */
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type FixtureName =
  | 'root'
  | 'intermediate'
  | 'intermediate-expiring'
  | 'leaf'
  | 'wildcard'
  | 'cn-only'
  | 'plain'
  | 'evil'
  | 'self-signed'
  | 'other-root'
  | 'other-leaf'
  | 'fake-root'
  | 'fake-intermediate'
  | 'fake-leaf';

/** The PEM text of a fixture certificate. */
export function pem(name: FixtureName): string {
  return readFileSync(new URL(`./fixtures/tls/${name}.pem`, import.meta.url), 'utf8');
}

/**
 * Returns a copy of the certificate with one letter of its subject changed (`api.example.test`
 * becomes `bpi.example.test`), as if someone edited it after signing. It still parses, but the
 * issuer's signature no longer matches the content.
 */
export function tamperSubject(pemText: string): string {
  const der = Buffer.from(new X509Certificate(pemText).raw);
  const at = der.indexOf(Buffer.from('api.example.test'));
  if (at === -1) throw new Error('tamperSubject expects a certificate for api.example.test');
  der[at] = 'b'.charCodeAt(0);
  const lines = der.toString('base64').match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}

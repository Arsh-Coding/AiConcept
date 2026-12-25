/**
 * Exercise 3 (checkpoint 2.2): validate a server's certificate chain like a TLS client does.
 *
 * During the handshake the server sends its certificate and the intermediates. The client builds
 * a path from that leaf to a root it already trusts, checks every signature, CA flag and validity
 * window on the way, and checks the leaf against the host name it dialed. Most "TLS is broken"
 * incidents are one of these checks failing: a server sends `cert.pem` instead of `fullchain.pem`
 * (missing intermediate), a certificate expires, or it's for the wrong name.
 *
 * TODO: implement `checkChain` with `X509Certificate` from `node:crypto`. Run the checks in this
 * order and return the first problem, with the subject (`x509.subject`) of the certificate at
 * fault:
 * 1. Links. `chain[i]` must be issued by `chain[i + 1]` for every pair: names and key
 *    identifiers match (`child.checkIssued(issuer)`) and the signature verifies
 *    (`child.verify(issuer.publicKey)`). Otherwise `broken-chain` (subject: the child). This
 *    catches wrong order and tampered certificates.
 * 2. Anchor. Look at the last certificate in `chain`:
 *    - If it's self-signed (it issued itself, by the same two checks): it must be one of
 *      `trustedRoots`, compared by fingerprint (`fingerprint256`), never by name. Otherwise
 *      `untrusted-root` (subject: that certificate).
 *    - If not, one of `trustedRoots` must have issued it (same two checks); that root completes
 *      the path. If none did, `broken-chain` (subject: the last certificate). A missing
 *      intermediate ends up here: Node and curl don't fetch missing intermediates for you.
 * 3. CA flags. Every certificate in the path except the leaf signs another one, so each must be
 *    a CA (`x509.ca`). Otherwise `issuer-not-ca` (subject: that certificate).
 * 4. Validity, from the leaf up to the root: `now` must be within `validFromDate` and
 *    `validToDate`, both inclusive. Otherwise `not-yet-valid` or `expired`.
 * 5. Host name, on the leaf only. For an IP address (`net.isIP`) use `checkIP`; for a DNS name
 *    use `checkHost(hostname, { subject: 'never' })`, because clients ignore the subject CN and
 *    only trust subjectAltName entries. Otherwise `hostname-mismatch` (subject: the leaf).
 *
 * On success, return the path's subjects from the leaf to the root.
 *
 * Docs: https://nodejs.org/api/crypto.html#class-x509certificate,
 *       https://www.rfc-editor.org/rfc/rfc5280#section-6 (path validation),
 *       https://www.rfc-editor.org/rfc/rfc9525 (service identity)
 */
import { todo } from '../../todo.ts';

export type ChainProblem =
  | 'broken-chain'
  | 'untrusted-root'
  | 'issuer-not-ca'
  | 'not-yet-valid'
  | 'expired'
  | 'hostname-mismatch';

export interface ChainCheckInput {
  /** PEM certificates in the order the server sent them: the leaf first, then intermediates (the root is optional). */
  readonly chain: readonly string[];
  /** PEM certificates of the roots this client trusts. */
  readonly trustedRoots: readonly string[];
  /** The DNS name or IP address the client connected to. */
  readonly hostname: string;
  readonly now: Date;
}

export type ChainCheckResult =
  | { readonly ok: true; readonly path: readonly string[] }
  | { readonly ok: false; readonly problem: ChainProblem; readonly subject: string };

export function checkChain(input: ChainCheckInput): ChainCheckResult {
  return todo('2.2', 'checkChain', input);
}

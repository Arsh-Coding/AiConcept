/** Reference solution for lab 2.2, exercise 3. */
import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';

export type ChainProblem =
  | 'broken-chain'
  | 'untrusted-root'
  | 'issuer-not-ca'
  | 'not-yet-valid'
  | 'expired'
  | 'hostname-mismatch';

export interface ChainCheckInput {
  readonly chain: readonly string[];
  readonly trustedRoots: readonly string[];
  readonly hostname: string;
  readonly now: Date;
}

export type ChainCheckResult =
  | { readonly ok: true; readonly path: readonly string[] }
  | { readonly ok: false; readonly problem: ChainProblem; readonly subject: string };

/** True if `issuer` signed `child`: matching names and key identifiers, and a valid signature. */
function issuedBy(child: X509Certificate, issuer: X509Certificate): boolean {
  return child.checkIssued(issuer) && child.verify(issuer.publicKey);
}

const fail = (problem: ChainProblem, cert: X509Certificate): ChainCheckResult => ({
  ok: false,
  problem,
  subject: cert.subject,
});

export function checkChain(input: ChainCheckInput): ChainCheckResult {
  const chain = input.chain.map((text) => new X509Certificate(text));
  const roots = input.trustedRoots.map((text) => new X509Certificate(text));
  const leaf = chain[0];
  if (leaf === undefined) throw new Error('The chain is empty');

  // 1. Every presented certificate must be signed by the next one.
  for (let i = 0; i + 1 < chain.length; i += 1) {
    const child = chain[i];
    const issuer = chain[i + 1];
    if (child !== undefined && issuer !== undefined && !issuedBy(child, issuer)) return fail('broken-chain', child);
  }

  // 2. The top of the presented chain must be, or be issued by, a trusted root. Trust is about
  //    the exact certificate (its fingerprint): anyone can create a CA with the same name.
  const top = chain[chain.length - 1] ?? leaf;
  const path = [...chain];
  if (issuedBy(top, top)) {
    if (!roots.some((root) => root.fingerprint256 === top.fingerprint256)) return fail('untrusted-root', top);
  } else {
    const anchor = roots.find((root) => issuedBy(top, root));
    if (anchor === undefined) return fail('broken-chain', top);
    path.push(anchor);
  }

  // 3. Everything above the leaf signs certificates, so it must be a CA. Without this check a
  //    certificate for your own domain could sign one for any other domain.
  const notCa = path.slice(1).find((cert) => !cert.ca);
  if (notCa !== undefined) return fail('issuer-not-ca', notCa);

  // 4. Validity windows, leaf first. notBefore and notAfter are both inclusive (RFC 5280).
  const now = input.now.getTime();
  for (const cert of path) {
    if (now < cert.validFromDate.getTime()) return fail('not-yet-valid', cert);
    if (now > cert.validToDate.getTime()) return fail('expired', cert);
  }

  // 5. The name the client dialed must be in the leaf's subjectAltName entries.
  const matches =
    isIP(input.hostname) !== 0
      ? leaf.checkIP(input.hostname) !== undefined
      : leaf.checkHost(input.hostname, { subject: 'never' }) !== undefined;
  if (!matches) return fail('hostname-mismatch', leaf);

  return { ok: true, path: path.map((cert) => cert.subject) };
}

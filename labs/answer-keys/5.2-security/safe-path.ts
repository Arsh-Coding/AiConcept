/** Reference solution for lab 5.2-security, exercise 2. */
import { posix } from 'node:path';

export type SafePath =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly reason: 'invalid' | 'absolute' | 'traversal' };

// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/u;

export function resolveInside(root: string, requested: string): SafePath {
  if (!posix.isAbsolute(root)) throw new TypeError(`root must be an absolute POSIX path, got ${root}`);
  const base = posix.resolve(root);

  if (requested === '' || requested.length > 1024) return { ok: false, reason: 'invalid' };
  // `%` and `\` are refused outright: some other layer may decode or convert them later.
  if (CONTROL.test(requested) || requested.includes('%') || requested.includes('\\')) {
    return { ok: false, reason: 'invalid' };
  }
  if (requested.startsWith('/') || /^[a-z]:/i.test(requested)) return { ok: false, reason: 'absolute' };

  // Resolve first, then compare where the path ended up. A prefix check on strings would accept
  // `/srv/shop/images-old/...` for the root `/srv/shop/images`.
  const resolved = posix.resolve(base, requested);
  const relative = posix.relative(base, resolved);
  if (relative === '') return { ok: false, reason: 'invalid' };
  if (relative === '..' || relative.startsWith('../') || posix.isAbsolute(relative)) {
    return { ok: false, reason: 'traversal' };
  }
  return { ok: true, path: resolved };
}

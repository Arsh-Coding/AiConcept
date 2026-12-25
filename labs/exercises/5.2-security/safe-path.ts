/**
 * Exercise 2 (checkpoint 5.2): resolve a file name from a request inside one directory.
 *
 * `GET /images/:name` serves files from the images directory. A naive
 * `path.join(root, req.params.name)` serves `../../etc/passwd` or the `.env` next to the app.
 * Checking the string for `..` isn't enough either: an attacker encodes it, uses backslashes, or
 * relies on a prefix check (`/srv/shop/images-old` starts with `/srv/shop/images`). Resolve the
 * path, then check where it ended up.
 *
 * `resolveInside(root, requested)`:
 * - `root` is an absolute POSIX path (the server runs on Linux), with or without a trailing slash;
 *   anything else throws TypeError. Use `node:path`'s `posix` functions, so the result is the same
 *   on Windows.
 * - `requested` is the value after the framework decoded it once (Express decodes `req.params`).
 *   Never decode it again. Rejections, in this order:
 *   1. `invalid`: empty, longer than 1,024 characters, a NUL byte or any other control character
 *      (U+0000 to U+001F, U+007F), a `%` (a second decoding layer somewhere would turn `%2e%2e%2f`
 *      into `../`), or a backslash (a path separator on Windows and in some libraries).
 *   2. `absolute`: starts with `/` or a drive letter (`C:`).
 *   3. `traversal`: the resolved path is outside `root`. `invalid` too when it resolves to `root`
 *      itself (a directory, not a file).
 * - Otherwise `{ ok: true, path }` with the absolute resolved path.
 * This check is lexical: a symbolic link inside `root` can still point outside. Don't create links
 * there, or compare `fs.realpath` of the file with `root` before opening it.
 *
 * Docs: https://owasp.org/www-community/attacks/Path_Traversal,
 * https://nodejs.org/api/path.html#pathposix, https://nodejs.org/api/path.html#pathrelativefrom-to
 */
import { todo } from '../../todo.ts';

export type SafePath =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly reason: 'invalid' | 'absolute' | 'traversal' };

export function resolveInside(root: string, requested: string): SafePath {
  return todo('5.2', 'resolveInside', root, requested);
}

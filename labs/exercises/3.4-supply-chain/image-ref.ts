/**
 * Exercise 1 (checkpoint 3.4): parse and normalize container image references.
 *
 * Every deploy tool turns a string like `node:24-bookworm-slim` or
 * `123456789012.dkr.ecr.eu-west-1.amazonaws.com/saas@sha256:...` into a registry, a repository, a
 * tag and a digest. Getting it wrong means pulling from the wrong place (`myregistry/app` is a
 * Docker Hub repository, `myregistry:5000/app` is not) or believing an image is pinned when it
 * isn't. These rules follow Docker's own parser (github.com/distribution/reference).
 *
 * TODO: `parseImageRef(input)` returns the normalized parts, or throws `InvalidImageReferenceError`
 * with the reason in brackets:
 * - Empty input, or only whitespace: [empty]. Nothing is trimmed; stray whitespace is invalid.
 * - A bare 64-character lowercase hex string is an image ID, not a name: [invalid-name].
 * - Split off the digest at the first `@`, then the tag at the last `:` that comes after the last
 *   `/`. What remains is the name.
 * - Registry: the part of the name before the first `/` is a registry only if it contains `.` or
 *   `:`, is exactly `localhost`, or contains an uppercase letter. Otherwise the image is on Docker
 *   Hub (registry `docker.io`) and the whole name is the repository. `index.docker.io` is Docker
 *   Hub too. A Docker Hub repository with a single component gets the `library/` prefix
 *   (`node` becomes `docker.io/library/node`); other registries never get it.
 * - Registry syntax: dot-separated components of letters and digits with hyphens only inside
 *   (`a`, `my-host`, `127`), or an IPv6 address in brackets (`[::1]`), optionally followed by
 *   `:` and a port of digits. Anything else: [invalid-name].
 * - Repository: one or more components separated by `/`. Each component is lowercase letters and
 *   digits, where runs may be joined by one `.`, one or two `_`, or any number of `-`:
 *   `[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*`. Uppercase letters: [uppercase]. Anything else
 *   (empty components, leading or trailing separators): [invalid-name]. Longer than 255
 *   characters after adding `library/`: [name-too-long].
 * - Tag: `[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}`, otherwise [invalid-tag]. No tag gives `tag: null`
 *   (parsing never adds `latest`).
 * - Digest: `sha256:` followed by 64, or `sha512:` followed by 128, lowercase hex characters.
 *   The OCI image spec also registers `blake3`, but this lab accepts only these two. Anything
 *   else: [invalid-digest].
 *
 * `formatImageRef(ref, style)`:
 * - 'canonical' (the default): `registry/repository[:tag][@digest]`, adding `:latest` when there
 *   is neither a tag nor a digest, because that's what a pull would fetch.
 * - 'familiar': like Docker's CLI output. Drop `docker.io/`, and drop `library/` when exactly one
 *   component follows it. Never add `latest`.
 *
 * `isPinned(ref)`: true only when the reference has a digest. A tag is a pointer that can move.
 *
 * Docs: https://github.com/distribution/reference/blob/main/regexp.go,
 * https://github.com/opencontainers/image-spec/blob/main/descriptor.md#digests
 */
import { todo } from '../../todo.ts';

export interface ImageRef {
  /** `docker.io`, `ghcr.io`, `localhost:5000`, `123456789012.dkr.ecr.eu-west-1.amazonaws.com`, ... */
  readonly registry: string;
  /** `library/node`, `aquasecurity/trivy`, `saas`, ... */
  readonly repository: string;
  readonly tag: string | null;
  readonly digest: string | null;
}

export type InvalidReason =
  'empty' | 'invalid-name' | 'uppercase' | 'name-too-long' | 'invalid-tag' | 'invalid-digest';

/** Provided: thrown by parseImageRef. Construct it with the reason and a message. */
export class InvalidImageReferenceError extends Error {
  override readonly name = 'InvalidImageReferenceError';
  readonly reason: InvalidReason;

  constructor(reason: InvalidReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

export function parseImageRef(input: string): ImageRef {
  return todo('3.4', 'parseImageRef', input);
}

export function formatImageRef(ref: ImageRef, style: 'canonical' | 'familiar' = 'canonical'): string {
  return todo('3.4', 'formatImageRef', ref, style);
}

export function isPinned(ref: ImageRef): boolean {
  return todo('3.4', 'isPinned', ref);
}

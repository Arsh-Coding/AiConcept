/** Reference solution for lab 3.4, exercise 1. */

export interface ImageRef {
  readonly registry: string;
  readonly repository: string;
  readonly tag: string | null;
  readonly digest: string | null;
}

export type InvalidReason =
  'empty' | 'invalid-name' | 'uppercase' | 'name-too-long' | 'invalid-tag' | 'invalid-digest';

export class InvalidImageReferenceError extends Error {
  override readonly name = 'InvalidImageReferenceError';
  readonly reason: InvalidReason;

  constructor(reason: InvalidReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

const DOCKER_HUB = 'docker.io';
const LEGACY_DOCKER_HUB = 'index.docker.io';
const OFFICIAL_PREFIX = 'library/';
const MAX_REPOSITORY_LENGTH = 255;

// The same building blocks as distribution/reference's regexp.go.
const HOST_COMPONENT = '(?:[a-zA-Z0-9]|[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9])';
const REGISTRY = new RegExp(
  `^(?:${HOST_COMPONENT}(?:\\.${HOST_COMPONENT})*|\\[[a-fA-F0-9:]+\\])(?::[0-9]+)?$`,
);
const PATH_COMPONENT = /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/;
const TAG = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
// The two algorithms this lab accepts, with their exact lengths. The OCI spec forbids uppercase hex.
const DIGEST = /^(?:sha256:[a-f0-9]{64}|sha512:[a-f0-9]{128})$/;
const IMAGE_ID = /^[a-f0-9]{64}$/;

function fail(reason: InvalidReason, message: string): never {
  throw new InvalidImageReferenceError(reason, message);
}

/** Decides whether the first path component names a registry (Docker's splitDockerDomain). */
function splitRegistry(name: string): { registry: string; repository: string } {
  const slash = name.indexOf('/');
  // A single component ("node") is always a Docker Hub image, even "localhost".
  if (slash === -1) return { registry: DOCKER_HUB, repository: OFFICIAL_PREFIX + name };

  const first = name.slice(0, slash);
  const rest = name.slice(slash + 1);
  const isRegistry = first === 'localhost' || /[.:]/.test(first) || /[A-Z]/.test(first);
  if (!isRegistry) {
    // "team/app" is a Docker Hub repository with a namespace, not a registry called "team".
    return { registry: DOCKER_HUB, repository: name };
  }
  if (first === LEGACY_DOCKER_HUB || first === DOCKER_HUB) {
    return { registry: DOCKER_HUB, repository: rest.includes('/') ? rest : OFFICIAL_PREFIX + rest };
  }
  return { registry: first, repository: rest };
}

export function parseImageRef(input: string): ImageRef {
  if (input.trim() === '') fail('empty', 'image reference is empty');
  if (IMAGE_ID.test(input)) fail('invalid-name', `"${input}" is an image ID, not a name`);

  // The digest goes first: it contains a ":" that must not be mistaken for a tag separator.
  const at = input.indexOf('@');
  const beforeDigest = at === -1 ? input : input.slice(0, at);
  const digest = at === -1 ? null : input.slice(at + 1);

  // A ":" before the last "/" belongs to the registry ("localhost:5000/app"), not to a tag.
  const colon = beforeDigest.lastIndexOf(':');
  const hasTag = colon > beforeDigest.lastIndexOf('/');
  const name = hasTag ? beforeDigest.slice(0, colon) : beforeDigest;
  const tag = hasTag ? beforeDigest.slice(colon + 1) : null;

  const { registry, repository } = splitRegistry(name);
  if (!REGISTRY.test(registry)) fail('invalid-name', `"${registry}" is not a valid registry host`);
  if (/[A-Z]/.test(repository)) fail('uppercase', `repository "${repository}" must be lowercase`);
  if (!repository.split('/').every((component) => PATH_COMPONENT.test(component))) {
    fail('invalid-name', `"${repository}" is not a valid repository name`);
  }
  if (repository.length > MAX_REPOSITORY_LENGTH) {
    fail('name-too-long', `repository name is longer than ${MAX_REPOSITORY_LENGTH} characters`);
  }
  if (tag !== null && !TAG.test(tag)) fail('invalid-tag', `"${tag}" is not a valid tag`);
  if (digest !== null && !DIGEST.test(digest)) fail('invalid-digest', `"${digest}" is not a valid digest`);

  return { registry, repository, tag, digest };
}

export function formatImageRef(ref: ImageRef, style: 'canonical' | 'familiar' = 'canonical'): string {
  let name = `${ref.registry}/${ref.repository}`;
  if (style === 'familiar' && ref.registry === DOCKER_HUB) {
    const official = ref.repository.startsWith(OFFICIAL_PREFIX)
      ? ref.repository.slice(OFFICIAL_PREFIX.length)
      : null;
    // "library/team/app" keeps its prefix: only single official names are shortened.
    name = official !== null && !official.includes('/') ? official : ref.repository;
  }
  // A pull of a bare name fetches ":latest", so the canonical form says so explicitly.
  const tag = ref.tag ?? (style === 'canonical' && ref.digest === null ? 'latest' : null);
  return `${name}${tag === null ? '' : `:${tag}`}${ref.digest === null ? '' : `@${ref.digest}`}`;
}

export function isPinned(ref: ImageRef): boolean {
  return ref.digest !== null;
}

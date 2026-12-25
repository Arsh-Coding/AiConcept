import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  formatImageRef,
  type ImageRef,
  InvalidImageReferenceError,
  isPinned,
  parseImageRef,
} from '#impl/3.4-supply-chain/image-ref.ts';

const hex = (algorithm: 'sha256' | 'sha512', text: string) =>
  createHash(algorithm).update(text).digest('hex');
const DIGEST = `sha256:${hex('sha256', 'saas-api build 41')}`;
const SHA512_DIGEST = `sha512:${hex('sha512', 'saas-api build 41')}`;
const ECR = '123456789012.dkr.ecr.eu-west-1.amazonaws.com';

/** The error parseImageRef threw, or null. Any other error (like "Not implemented yet") propagates. */
function rejected(input: string): InvalidImageReferenceError | null {
  try {
    parseImageRef(input);
  } catch (error) {
    if (error instanceof InvalidImageReferenceError) return error;
    throw error;
  }
  return null;
}

const rejection = (input: string): string => rejected(input)?.reason ?? 'accepted';

const ref = (registry: string, repository: string, tag: string | null, digest: string | null): ImageRef => ({
  registry,
  repository,
  tag,
  digest,
});

describe('1. image references', () => {
  describe('parseImageRef', () => {
    it.each<[string, ImageRef]>([
      ['node', ref('docker.io', 'library/node', null, null)],
      ['node:24-bookworm-slim', ref('docker.io', 'library/node', '24-bookworm-slim', null)],
      ['bitnami/postgresql:18', ref('docker.io', 'bitnami/postgresql', '18', null)],
      ['docker.io/node:24', ref('docker.io', 'library/node', '24', null)],
      ['index.docker.io/library/node', ref('docker.io', 'library/node', null, null)],
      ['ghcr.io/aquasecurity/trivy:0.69.3', ref('ghcr.io', 'aquasecurity/trivy', '0.69.3', null)],
      [`${ECR}/saas@${DIGEST}`, ref(ECR, 'saas', null, DIGEST)],
      [`${ECR}/saas:3f9c2e1@${DIGEST}`, ref(ECR, 'saas', '3f9c2e1', DIGEST)],
      [`node:24@${DIGEST}`, ref('docker.io', 'library/node', '24', DIGEST)],
      [`ghcr.io/org/app@${SHA512_DIGEST}`, ref('ghcr.io', 'org/app', null, SHA512_DIGEST)],
      ['localhost/app', ref('localhost', 'app', null, null)],
      ['localhost:5000/team/app:dev', ref('localhost:5000', 'team/app', 'dev', null)],
      ['myregistry:5000/app', ref('myregistry:5000', 'app', null, null)],
      ['127.0.0.1:5000/app', ref('127.0.0.1:5000', 'app', null, null)],
      ['[::1]:5000/app:v1.2.3', ref('[::1]:5000', 'app', 'v1.2.3', null)],
      [
        'registry.example.com/a.b/c__d/e---f:Tag_1.0-rc',
        ref('registry.example.com', 'a.b/c__d/e---f', 'Tag_1.0-rc', null),
      ],
    ])('%s', (input, expected) => {
      expect(parseImageRef(input)).toEqual(expected);
    });

    it('treats a first component without ".", ":" or uppercase as a Docker Hub namespace', () => {
      // A classic surprise: this is the Docker Hub user "myregistry", not a registry host.
      expect(parseImageRef('myregistry/app')).toEqual(ref('docker.io', 'myregistry/app', null, null));
      // An uppercase first component can't be a Docker Hub namespace, so it's a registry host.
      expect(parseImageRef('MyRegistry/app')).toEqual(ref('MyRegistry', 'app', null, null));
    });

    it('reads a bare "localhost:5000" as the Docker Hub image "localhost" with tag "5000"', () => {
      // Without a "/" the colon can only start a tag. Docker's parser behaves the same way.
      expect(parseImageRef('localhost:5000')).toEqual(ref('docker.io', 'library/localhost', '5000', null));
    });

    it.each([
      ['', 'empty'],
      ['   ', 'empty'],
      ['Node', 'uppercase'],
      ['docker.io/Library/node', 'uppercase'],
      ['ghcr.io/Org/app:1', 'uppercase'],
      ['Node:-bad', 'uppercase'],
      [' node', 'invalid-name'],
      ['node ', 'invalid-name'],
      ['/node', 'invalid-name'],
      ['team//app', 'invalid-name'],
      ['app-', 'invalid-name'],
      ['_app', 'invalid-name'],
      ['a..b', 'invalid-name'],
      ['a___b', 'invalid-name'],
      [':24', 'invalid-name'],
      [`@${DIGEST}`, 'invalid-name'],
      ['node:24:extra', 'invalid-name'],
      ['https://ghcr.io/org/app', 'invalid-name'],
      ['my_registry.example.com/app', 'invalid-name'],
      ['-bad.example.com/app', 'invalid-name'],
      ['registry.example.com:http/app', 'invalid-name'],
      [hex('sha256', 'an image ID'), 'invalid-name'],
      ['node:', 'invalid-tag'],
      ['node:-rc1', 'invalid-tag'],
      ['node:.hidden', 'invalid-tag'],
      [`node:${'t'.repeat(129)}`, 'invalid-tag'],
      ['node@', 'invalid-digest'],
      ['node@sha256:abc123', 'invalid-digest'],
      [`node@sha256:${hex('sha256', 'x').toUpperCase()}`, 'invalid-digest'],
      [`node@md5:${'a'.repeat(32)}`, 'invalid-digest'],
      [`node@sha512:${hex('sha256', 'x')}`, 'invalid-digest'],
      [`node@${DIGEST}@${DIGEST}`, 'invalid-digest'],
    ])('rejects %j (%s)', (input, reason) => {
      expect(rejection(input)).toBe(reason);
    });

    it('accepts the longest tag (128 characters)', () => {
      expect(parseImageRef(`node:${'t'.repeat(128)}`).tag).toHaveLength(128);
    });

    it('limits the repository to 255 characters, counting the added library/ prefix', () => {
      expect(parseImageRef('a'.repeat(247)).repository).toHaveLength(255);
      expect(rejection('a'.repeat(248))).toBe('name-too-long');
    });

    it('throws InvalidImageReferenceError with a message', () => {
      expect(rejected('Node')?.message).toMatch(/\S/);
      expect(rejected('node@sha256:abc')?.message).toMatch(/\S/);
    });
  });

  describe('formatImageRef', () => {
    const canonical = (input: string) => formatImageRef(parseImageRef(input));
    const familiar = (input: string) => formatImageRef(parseImageRef(input), 'familiar');

    it('writes the full canonical name and adds :latest only when there is no tag and no digest', () => {
      expect(canonical('node')).toBe('docker.io/library/node:latest');
      expect(canonical('node:24')).toBe('docker.io/library/node:24');
      expect(canonical(`node@${DIGEST}`)).toBe(`docker.io/library/node@${DIGEST}`);
      expect(canonical(`node:24@${DIGEST}`)).toBe(`docker.io/library/node:24@${DIGEST}`);
      expect(canonical('bitnami/postgresql')).toBe('docker.io/bitnami/postgresql:latest');
      expect(canonical(`${ECR}/saas@${DIGEST}`)).toBe(`${ECR}/saas@${DIGEST}`);
    });

    it('writes the familiar name the Docker CLI shows', () => {
      expect(familiar('docker.io/library/node:24')).toBe('node:24');
      expect(familiar('node')).toBe('node');
      expect(familiar('index.docker.io/bitnami/postgresql:18')).toBe('bitnami/postgresql:18');
      expect(familiar('library/team/app')).toBe('library/team/app');
      expect(familiar('ghcr.io/aquasecurity/trivy:0.69.3')).toBe('ghcr.io/aquasecurity/trivy:0.69.3');
      expect(familiar(`localhost:5000/app@${DIGEST}`)).toBe(`localhost:5000/app@${DIGEST}`);
    });

    it('produces canonical strings that parse back to the same reference', () => {
      for (const input of [
        'node',
        'team/app:2',
        `${ECR}/saas:abc@${DIGEST}`,
        '[::1]:5000/app',
        'localhost/x',
      ]) {
        const parsed = parseImageRef(input);
        const expected =
          parsed.tag === null && parsed.digest === null ? { ...parsed, tag: 'latest' } : parsed;
        expect(parseImageRef(formatImageRef(parsed)), input).toEqual(expected);
      }
    });
  });

  describe('isPinned', () => {
    it('is true only with a digest', () => {
      expect(isPinned(parseImageRef('node'))).toBe(false);
      expect(isPinned(parseImageRef('node:24-bookworm-slim'))).toBe(false);
      expect(isPinned(parseImageRef(`node@${DIGEST}`))).toBe(true);
      expect(isPinned(parseImageRef(`node:24@${DIGEST}`))).toBe(true);
    });
  });
});

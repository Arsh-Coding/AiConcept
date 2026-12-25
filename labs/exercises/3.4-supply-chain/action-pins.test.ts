import { describe, expect, it } from 'vitest';
import { findUnpinnedActions, type PinFinding } from '#impl/3.4-supply-chain/action-pins.ts';

// The SHAs below are made up; the checker only looks at their shape.
const SHA_A = '0123456789abcdef0123456789abcdef01234567';
const SHA_B = '89abcdef0123456789abcdef0123456789abcdef';
const ALPINE_DIGEST = 'sha256:2f3c1d8e9a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d';

const WORKFLOW = `name: build-image
on:
  workflow_call:
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@${SHA_A} # v5.0.0
      - name: Set up Node
        uses: actions/setup-node@v4
        with:
          node-version-file: .node-version
      - uses: "docker/setup-buildx-action@v4"   # a tag in quotes is still a tag
      - uses: 'docker/build-push-action@${SHA_B}'
      - name: Scan
        run: |
          # uses: lines inside a script are not YAML keys
          echo "uses: aquasecurity/trivy-action@0.34.2"
          uses: evil/action@main

          trivy image --exit-code 1 "$IMAGE"
      - uses: ./.github/actions/sbom
      - uses: docker://alpine:3.22
      - uses: docker://alpine@${ALPINE_DIGEST}
      # - uses: actions/old-thing@v1
      - uses: aws-actions/configure-aws-credentials@a1b2c3d
      - uses: actions/cache
  deploy:
    needs: build
    uses: octo-org/deploy-platform/.github/workflows/deploy-ecs.yml@main
  local:
    uses: ./.github/workflows/ci.yml
`;

const error = (line: number, uses: string, problem: PinFinding['problem']): PinFinding => ({
  line,
  uses,
  problem,
  severity: 'error',
});

describe('3. action pins', () => {
  it('finds every unpinned reference in a workflow, in line order', () => {
    expect(findUnpinnedActions(WORKFLOW)).toEqual([
      error(12, 'actions/setup-node@v4', 'not-pinned'),
      error(15, 'docker/setup-buildx-action@v4', 'not-pinned'),
      {
        line: 16,
        uses: `docker/build-push-action@${SHA_B}`,
        problem: 'no-version-comment',
        severity: 'warning',
      },
      error(25, 'docker://alpine:3.22', 'docker-not-pinned'),
      error(28, 'aws-actions/configure-aws-credentials@a1b2c3d', 'short-sha'),
      error(29, 'actions/cache', 'missing-ref'),
      error(32, 'octo-org/deploy-platform/.github/workflows/deploy-ecs.yml@main', 'not-pinned'),
    ]);
  });

  it('gives the same result with Windows line endings', () => {
    expect(findUnpinnedActions(WORKFLOW.replaceAll('\n', '\r\n'))).toEqual(findUnpinnedActions(WORKFLOW));
  });

  it('returns nothing for a fully pinned workflow', () => {
    const pinned = `jobs:
  ci:
    steps:
      - uses: actions/checkout@${SHA_A} # v5.0.0
      - uses: "actions/setup-node@${SHA_B}" # v5.1.0
      - uses: ./local-action
`;
    expect(findUnpinnedActions(pinned)).toEqual([]);
  });

  it('reads values with extra spaces, quotes and comments', () => {
    const yaml = [
      '    -   uses:    actions/upload-artifact@v4    # trailing comment',
      "    - uses: 'org/action@release/v2' # quoted branch",
      '    - uses: "org/hash-in-quotes@v1#x"',
      '    - uses: org/hash-without-space@v1#x',
    ].join('\n');
    expect(findUnpinnedActions(yaml).map(({ line, uses }) => [line, uses])).toEqual([
      [1, 'actions/upload-artifact@v4'],
      [2, 'org/action@release/v2'],
      [3, 'org/hash-in-quotes@v1#x'],
      [4, 'org/hash-without-space@v1#x'],
    ]);
  });

  it('wants a version comment next to a full SHA', () => {
    const yaml = [
      `- uses: actions/checkout@${SHA_A}`,
      `- uses: actions/checkout@${SHA_A} #`,
      `- uses: actions/checkout@${SHA_A} # v5`,
    ].join('\n');
    expect(findUnpinnedActions(yaml).map(({ line, problem, severity }) => [line, problem, severity])).toEqual(
      [
        [1, 'no-version-comment', 'warning'],
        [2, 'no-version-comment', 'warning'],
      ],
    );
  });

  it('skips block scalars of every style and resumes after them', () => {
    const yaml = `steps:
  - name: folded
    run: >-
      uses: inside/folded@v1
  - name: literal with indentation indicator
    with:
      script: |2
          uses: inside/literal@v1
    uses: outside/after-block@v1
  - run: |+
      uses: inside/keep@v1
  - uses: outside/next-step@v1
`;
    expect(findUnpinnedActions(yaml).map(({ line, uses }) => [line, uses])).toEqual([
      [9, 'outside/after-block@v1'],
      [12, 'outside/next-step@v1'],
    ]);
  });

  it('ends a block scalar at a line indented like its key', () => {
    const yaml = `- run: |
    echo one
  uses: sibling/key@v1
`;
    expect(findUnpinnedActions(yaml)).toEqual([error(3, 'sibling/key@v1', 'not-pinned')]);
  });

  it('checks docker images by digest, not by tag', () => {
    const yaml = [
      `- uses: docker://ghcr.io/org/tool:1.2@${ALPINE_DIGEST}`,
      '- uses: docker://ghcr.io/org/tool:1.2',
      `- uses: docker://alpine@${ALPINE_DIGEST.toUpperCase()}`,
      '- uses: docker://alpine@sha256:abc',
    ].join('\n');
    expect(findUnpinnedActions(yaml).map(({ line, problem }) => [line, problem])).toEqual([
      [2, 'docker-not-pinned'],
      [3, 'docker-not-pinned'],
      [4, 'docker-not-pinned'],
    ]);
  });

  it('tells short SHAs apart from tags', () => {
    const yaml = [
      '- uses: a/b@1234567',
      `- uses: a/b@${SHA_A.slice(0, 39)}`,
      '- uses: a/b@123456',
      '- uses: a/b@v1.2.3',
    ].join('\n');
    expect(findUnpinnedActions(yaml).map(({ problem }) => problem)).toEqual([
      'short-sha',
      'short-sha',
      'not-pinned',
      'not-pinned',
    ]);
  });

  it('ignores keys that only contain "uses"', () => {
    const yaml = ['- reuses: a/b@v1', '- uses_count: 3', '- name: uses: in a value', '- uses:a/b@v1'].join(
      '\n',
    );
    expect(findUnpinnedActions(yaml)).toEqual([]);
  });
});

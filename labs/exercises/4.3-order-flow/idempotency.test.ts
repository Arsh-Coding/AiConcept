import { describe, expect, it, vi } from 'vitest';
import {
  canonicalJson,
  createIdempotency,
  fingerprint,
  type IdempotentCall,
  type StoredResponse,
} from '#impl/4.3-order-flow/idempotency.ts';
import { createMemoryStore, type IdempotencyStore } from './store.ts';

const HOUR = 3_600_000;
const TTL_MS = 24 * HOUR;
const LEASE_MS = 60_000;

function setup(wrap: (store: IdempotencyStore) => IdempotencyStore = (store) => store) {
  let now = Date.UTC(2030, 0, 15, 9);
  const store = createMemoryStore(() => now);
  const idempotency = createIdempotency({ store: wrap(store), ttlMs: TTL_MS, leaseMs: LEASE_MS });
  const advance = (ms: number) => {
    now += ms;
  };
  return { store, idempotency, advance };
}

const call = (overrides: Partial<IdempotentCall> = {}): IdempotentCall => ({
  scope: 'user-1',
  key: '0b6c3f8e-61b4-4a5e-9d0c-6f1f7d2f8a11',
  fingerprint: 'fingerprint-a',
  ...overrides,
});

const created: StoredResponse = { status: 201, body: { order: { id: 'order-1', status: 'confirmed' } } };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('1. idempotency keys', () => {
  it('runs the first request and returns its response', async () => {
    const { idempotency } = setup();
    const execute = vi.fn(() => Promise.resolve(created));
    await expect(idempotency.run(call(), execute)).resolves.toEqual({
      outcome: 'executed',
      response: created,
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('replays the stored response to a retry with the same key and body', async () => {
    const { idempotency } = setup();
    const execute = vi.fn(() => Promise.resolve(created));
    await idempotency.run(call(), execute);
    await expect(idempotency.run(call(), execute)).resolves.toEqual({
      outcome: 'replayed',
      response: created,
    });
    await expect(idempotency.run(call(), execute)).resolves.toEqual({
      outcome: 'replayed',
      response: created,
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('replays expected failures too, such as a declined payment', async () => {
    const { idempotency } = setup();
    const declined = { status: 402, body: { type: '/problems/payment-declined', status: 402 } };
    await idempotency.run(call(), () => Promise.resolve(declined));
    const retry = vi.fn(() => Promise.resolve(created));
    await expect(idempotency.run(call(), retry)).resolves.toEqual({
      outcome: 'replayed',
      response: declined,
    });
    expect(retry).not.toHaveBeenCalled();
  });

  it('refuses the same key with a different body, and keeps the original response', async () => {
    const { idempotency } = setup();
    await idempotency.run(call(), () => Promise.resolve(created));
    const other = vi.fn(() => Promise.resolve(created));
    await expect(idempotency.run(call({ fingerprint: 'fingerprint-b' }), other)).resolves.toEqual({
      outcome: 'mismatch',
    });
    expect(other).not.toHaveBeenCalled();
    await expect(idempotency.run(call(), other)).resolves.toEqual({ outcome: 'replayed', response: created });
  });

  it('answers in-progress to a duplicate that arrives while the first request runs', async () => {
    const { idempotency } = setup();
    const gate = deferred<StoredResponse>();
    const first = idempotency.run(call(), () => gate.promise);
    const duplicate = vi.fn(() => Promise.resolve(created));
    await expect(idempotency.run(call(), duplicate)).resolves.toEqual({ outcome: 'in-progress' });

    gate.resolve(created);
    await expect(first).resolves.toEqual({ outcome: 'executed', response: created });
    await expect(idempotency.run(call(), duplicate)).resolves.toEqual({
      outcome: 'replayed',
      response: created,
    });
    expect(duplicate).not.toHaveBeenCalled();
  });

  it('runs exactly one of 10 simultaneous requests with the same key', async () => {
    const { idempotency } = setup();
    const gate = deferred<StoredResponse>();
    const execute = vi.fn(() => gate.promise);
    const runs = Array.from({ length: 10 }, () => idempotency.run(call(), execute));
    await vi.waitFor(() => {
      expect(execute).toHaveBeenCalledTimes(1);
    });
    gate.resolve(created);
    const outcomes = (await Promise.all(runs)).map((result) => result.outcome);
    expect(outcomes.filter((outcome) => outcome === 'executed')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome === 'in-progress')).toHaveLength(9);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('reports a mismatch even while the first request is still running', async () => {
    const { idempotency } = setup();
    const gate = deferred<StoredResponse>();
    const first = idempotency.run(call(), () => gate.promise);
    await expect(
      idempotency.run(call({ fingerprint: 'fingerprint-b' }), () => Promise.resolve(created)),
    ).resolves.toEqual({ outcome: 'mismatch' });
    gate.resolve(created);
    await first;
  });

  it('keeps keys of different users apart', async () => {
    const { idempotency } = setup();
    const execute = vi.fn(() => Promise.resolve(created));
    await idempotency.run(call({ scope: 'user-1' }), execute);
    await expect(idempotency.run(call({ scope: 'user-2' }), execute)).resolves.toMatchObject({
      outcome: 'executed',
    });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('releases the key when the request fails unexpectedly, so a retry runs again', async () => {
    const { idempotency, store } = setup();
    const failure = new Error('database unavailable');
    await expect(idempotency.run(call(), () => Promise.reject(failure))).rejects.toBe(failure);
    expect(store.keys()).toEqual([]);
    await expect(idempotency.run(call(), () => Promise.resolve(created))).resolves.toEqual({
      outcome: 'executed',
      response: created,
    });
  });

  it('forgets a completed key after ttlMs', async () => {
    const { idempotency, advance } = setup();
    const execute = vi.fn(() => Promise.resolve(created));
    await idempotency.run(call(), execute);
    advance(TTL_MS - 1);
    await expect(idempotency.run(call(), execute)).resolves.toMatchObject({ outcome: 'replayed' });
    advance(1);
    await expect(idempotency.run(call(), execute)).resolves.toMatchObject({ outcome: 'executed' });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('lets a new request take over a key whose request died, once leaseMs has passed', async () => {
    const { idempotency, advance } = setup();
    // A process that crashed mid-request never finishes and never releases its key.
    const started = deferred<undefined>();
    void idempotency.run(call(), () => {
      started.resolve(undefined);
      return new Promise<StoredResponse>(() => undefined);
    });
    await started.promise;
    advance(LEASE_MS - 1);
    await expect(idempotency.run(call(), () => Promise.resolve(created))).resolves.toEqual({
      outcome: 'in-progress',
    });
    advance(1);
    await expect(idempotency.run(call(), () => Promise.resolve(created))).resolves.toEqual({
      outcome: 'executed',
      response: created,
    });
  });

  it('claims the key again when it disappears between the failed claim and the read', async () => {
    let beforeRead: (() => Promise<void>) | undefined;
    const { idempotency } = setup((store) => ({
      ...store,
      async get(key) {
        const hook = beforeRead;
        beforeRead = undefined;
        if (hook !== undefined) await hook();
        return store.get(key);
      },
    }));

    const gate = deferred<StoredResponse>();
    const started = deferred<undefined>();
    const first = idempotency.run(call(), () => {
      started.resolve(undefined);
      return gate.promise;
    });
    const firstFailed = expect(first).rejects.toThrow('worker crashed');
    await started.promise;
    // The first request fails and frees the key just before the second one reads it.
    beforeRead = async () => {
      gate.reject(new Error('worker crashed'));
      await firstFailed;
    };
    await expect(idempotency.run(call(), () => Promise.resolve(created))).resolves.toEqual({
      outcome: 'executed',
      response: created,
    });
  });
});

describe('1. fingerprints', () => {
  it('writes canonical JSON: keys sorted at every level, arrays in order, no spaces', () => {
    expect(canonicalJson({ b: 1, a: [3, { d: true, c: null }] })).toBe('{"a":[3,{"c":null,"d":true}],"b":1}');
    expect(canonicalJson([{ z: 'last', y: 'first' }, 2])).toBe('[{"y":"first","z":"last"},2]');
  });

  it('encodes values exactly like JSON.stringify and drops undefined properties', () => {
    expect(canonicalJson({ note: 'say "hi"\n', price: 19.5, gone: undefined })).toBe(
      '{"note":"say \\"hi\\"\\n","price":19.5}',
    );
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson('é')).toBe('"é"');
  });

  it('gives the same SHA-256 fingerprint to bodies that differ only in key order', () => {
    const a = fingerprint('POST', '/orders', { items: [{ sku: 'TEE-M', quantity: 2 }], note: 'gift' });
    const b = fingerprint('POST', '/orders', { note: 'gift', items: [{ quantity: 2, sku: 'TEE-M' }] });
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
  });

  it('changes when the method, the path or any value changes', () => {
    const body = { items: [{ sku: 'TEE-M', quantity: 2 }] };
    const base = fingerprint('POST', '/orders', body);
    expect(fingerprint('post', '/orders', body)).toBe(base);
    expect(fingerprint('PUT', '/orders', body)).not.toBe(base);
    expect(fingerprint('POST', '/orders/1', body)).not.toBe(base);
    expect(fingerprint('POST', '/orders', { items: [{ sku: 'TEE-M', quantity: 3 }] })).not.toBe(base);
    expect(fingerprint('POST', '/orders', { items: [{ sku: 'TEE-L', quantity: 2 }] })).not.toBe(base);
  });
});

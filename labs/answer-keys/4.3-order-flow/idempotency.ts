/** Reference solution for lab 4.3, exercise 1. */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { IdempotencyStore } from '../../exercises/4.3-order-flow/store.ts';

export interface StoredResponse {
  readonly status: number;
  readonly body: unknown;
}

export type IdempotencyResult =
  | { readonly outcome: 'executed'; readonly response: StoredResponse }
  | { readonly outcome: 'replayed'; readonly response: StoredResponse }
  | { readonly outcome: 'in-progress' }
  | { readonly outcome: 'mismatch' };

export interface IdempotencyOptions {
  readonly store: IdempotencyStore;
  readonly ttlMs: number;
  readonly leaseMs: number;
}

export interface IdempotentCall {
  readonly scope: string;
  readonly key: string;
  readonly fingerprint: string;
}

export interface Idempotency {
  run(call: IdempotentCall, execute: () => Promise<StoredResponse>): Promise<IdempotencyResult>;
}

// The store is a database: validate what comes back instead of trusting a cast.
const storedRecord = z.discriminatedUnion('state', [
  z.object({ state: z.literal('in-progress'), fingerprint: z.string() }),
  z.object({
    state: z.literal('completed'),
    fingerprint: z.string(),
    response: z.object({ status: z.number().int(), body: z.unknown() }),
  }),
]);

const MAX_CLAIM_ATTEMPTS = 3;

export function createIdempotency(options: IdempotencyOptions): Idempotency {
  const { store } = options;

  async function executeAndStore(
    key: string,
    call: IdempotentCall,
    execute: () => Promise<StoredResponse>,
  ): Promise<IdempotencyResult> {
    let response: StoredResponse;
    try {
      response = await execute();
    } catch (error) {
      // Unexpected failure (a bug, the database is down): free the key so the client's retry runs
      // again. That's only safe because every side effect inside is idempotent on its own (the
      // payment call has its own idempotency key). Stripe instead stores the 500 and replays it.
      await store.delete(key).catch(() => undefined); // best effort: the lease expires anyway
      throw error;
    }
    const completed = { state: 'completed', fingerprint: call.fingerprint, response };
    await store.set(key, JSON.stringify(completed), options.ttlMs);
    return { outcome: 'executed', response };
  }

  return {
    async run(call, execute) {
      // Keys belong to a user: another user's identical key must not replay this user's order.
      const key = `idempotency:${call.scope}:${call.key}`;
      const inProgress = JSON.stringify({ state: 'in-progress', fingerprint: call.fingerprint });

      for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt += 1) {
        // One atomic claim decides which concurrent request runs; a get-then-set would let two in.
        if (await store.setIfAbsent(key, inProgress, options.leaseMs)) {
          return executeAndStore(key, call, execute);
        }
        const raw = await store.get(key);
        if (raw === undefined) continue; // released or expired since our claim failed: try again
        const record = storedRecord.parse(JSON.parse(raw));
        if (record.fingerprint !== call.fingerprint) return { outcome: 'mismatch' };
        if (record.state === 'in-progress') return { outcome: 'in-progress' };
        return { outcome: 'replayed', response: record.response };
      }
      // The key keeps changing hands, so another request is working on it right now.
      return { outcome: 'in-progress' };
    },
  };
}

/** JSON with object keys sorted at every level, so equal bodies produce equal text. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map((item: unknown) => canonicalJson(item)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function fingerprint(method: string, path: string, body: unknown): string {
  return createHash('sha256')
    .update(`${method.toUpperCase()} ${path}\n${canonicalJson(body)}`)
    .digest('hex');
}

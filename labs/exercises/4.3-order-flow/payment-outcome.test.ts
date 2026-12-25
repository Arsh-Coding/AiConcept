import { describe, expect, it } from 'vitest';
import { authorizePayment, resolveUnknown } from '#impl/4.3-order-flow/payment-outcome.ts';
import { createFakePay } from './fake-pay.ts';
import { createFakeTime } from './fake-time.ts';
import type { AuthorizeRequest } from './provider.ts';

const KEY = 'order:7f9c2e1a-3b4d-4c5e-8f60-718293a4b5c6:authorize';
const AUTHORIZE = { timeoutMs: 3_000 };
const RESOLVE = { attempts: 4, delayMs: 1_000, timeoutMs: 2_000 };

function setup(slowMs = 5_000) {
  const time = createFakeTime();
  const pay = createFakePay(time, { slowMs });
  return { time, pay, deps: { provider: pay, timers: time } };
}

const request = (cardToken: string): AuthorizeRequest => ({
  idempotencyKey: KEY,
  amountMinor: 4999,
  currency: 'USD',
  cardToken,
});

describe('2. payment outcome', () => {
  it('succeeds when the provider authorizes', async () => {
    const { time, pay, deps } = setup();
    await expect(time.run(authorizePayment(deps, request('tok_approve'), AUTHORIZE))).resolves.toEqual({
      kind: 'succeeded',
      providerRef: 'fp_1',
    });
    expect(pay.charges).toHaveLength(1);
  });

  it('reports a decline', async () => {
    const { time, deps } = setup();
    await expect(time.run(authorizePayment(deps, request('tok_decline'), AUTHORIZE))).resolves.toEqual({
      kind: 'declined',
      reason: 'card_declined',
    });
  });

  it('treats a provider error as unknown, never as a failure', async () => {
    const { time, deps } = setup();
    await expect(time.run(authorizePayment(deps, request('tok_error'), AUTHORIZE))).resolves.toEqual({
      kind: 'unknown',
      reason: 'provider-error',
    });
  });

  it('waits for a slow provider that answers before the timeout', async () => {
    const { time, deps } = setup(2_000);
    await expect(time.run(authorizePayment(deps, request('tok_slow'), AUTHORIZE))).resolves.toEqual({
      kind: 'succeeded',
      providerRef: 'fp_1',
    });
    expect(time.now()).toBe(2_000);
  });

  it('gives up at exactly timeoutMs, aborts the call and reports unknown', async () => {
    const { time, pay, deps } = setup(5_000);
    let settled = false;
    const outcome = authorizePayment(deps, request('tok_slow'), AUTHORIZE);
    const markSettled = () => {
      settled = true;
    };
    void outcome.then(markSettled, markSettled);
    await time.advance(2_999);
    expect(settled, 'still waiting 1 ms before the timeout').toBe(false);
    await time.advance(1);
    await expect(outcome).resolves.toEqual({ kind: 'unknown', reason: 'timeout' });
    expect(pay.aborted, 'the provider call was aborted, not left running').toBe(1);
  });

  it('reports unknown when the response is lost, even though the card was charged', async () => {
    const { time, pay, deps } = setup();
    await expect(time.run(authorizePayment(deps, request('tok_lose_response'), AUTHORIZE))).resolves.toEqual({
      kind: 'unknown',
      reason: 'timeout',
    });
    expect(pay.charges).toHaveLength(1);
  });
});

describe('2. resolving an unknown outcome', () => {
  it('finds the charge behind a lost response without charging again', async () => {
    const { time, pay, deps } = setup();
    await time.run(authorizePayment(deps, request('tok_lose_response'), AUTHORIZE));
    await expect(time.run(resolveUnknown(deps, KEY, RESOLVE))).resolves.toEqual({
      kind: 'succeeded',
      providerRef: 'fp_1',
    });
    expect(pay.calls).toEqual({ authorize: 1, lookup: 1 });
    expect(pay.charges).toHaveLength(1);
  });

  it('asks again, after delayMs, while the provider is still processing', async () => {
    const { time, pay, deps } = setup(4_500);
    await time.run(authorizePayment(deps, request('tok_slow'), AUTHORIZE)); // unknown at 3,000 ms
    // Lookups at 3,000 (processing), 4,000 (processing) and 5,000 ms (authorized at 4,500).
    await expect(time.run(resolveUnknown(deps, KEY, RESOLVE))).resolves.toEqual({
      kind: 'succeeded',
      providerRef: 'fp_1',
    });
    expect(pay.calls.lookup).toBe(3);
    expect(time.now()).toBe(5_000);
  });

  it('reports not-charged when the provider never saw the key', async () => {
    const { time, pay, deps } = setup();
    await time.run(authorizePayment(deps, request('tok_error'), AUTHORIZE));
    await expect(time.run(resolveUnknown(deps, KEY, RESOLVE))).resolves.toEqual({ kind: 'not-charged' });
    expect(pay.calls.lookup).toBe(1);
  });

  it('reports a decline the lookup finds', async () => {
    const { time, deps } = setup();
    await time.run(authorizePayment(deps, request('tok_decline'), AUTHORIZE));
    await expect(time.run(resolveUnknown(deps, KEY, RESOLVE))).resolves.toEqual({
      kind: 'declined',
      reason: 'card_declined',
    });
  });

  it('retries failed lookups until one answers', async () => {
    const { time, pay, deps } = setup();
    await time.run(authorizePayment(deps, request('tok_lose_response'), AUTHORIZE));
    pay.failNextLookups(2, 'error');
    const start = time.now();
    await expect(time.run(resolveUnknown(deps, KEY, RESOLVE))).resolves.toEqual({
      kind: 'succeeded',
      providerRef: 'fp_1',
    });
    expect(pay.calls.lookup).toBe(3);
    expect(time.now() - start, 'two pauses of delayMs').toBe(2_000);
  });

  it('stops after `attempts` lookups and stays unknown', async () => {
    const { time, pay, deps } = setup();
    await time.run(authorizePayment(deps, request('tok_lose_response'), AUTHORIZE));
    pay.failNextLookups(100, 'error');
    const start = time.now();
    await expect(time.run(resolveUnknown(deps, KEY, RESOLVE))).resolves.toEqual({ kind: 'unknown' });
    expect(pay.calls).toEqual({ authorize: 1, lookup: 4 });
    expect(time.now() - start, 'three pauses, none after the last lookup').toBe(3_000);
  });

  it('times out lookups that hang', async () => {
    const { time, pay, deps } = setup();
    await time.run(authorizePayment(deps, request('tok_lose_response'), AUTHORIZE));
    pay.failNextLookups(100, 'hang');
    const start = time.now();
    await expect(time.run(resolveUnknown(deps, KEY, { ...RESOLVE, attempts: 3 }))).resolves.toEqual({
      kind: 'unknown',
    });
    expect(pay.calls.lookup).toBe(3);
    expect(time.now() - start, '3 lookups of timeoutMs and 2 pauses of delayMs').toBe(3 * 2_000 + 2 * 1_000);
  });
});

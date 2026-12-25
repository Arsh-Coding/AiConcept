import { describe, expect, it } from 'vitest';
import { createLimitReq, type LimitReqDecision } from '#impl/2.4-proxy/limit-req.ts';

const IP = '203.0.113.7';

/** Sends `count` requests for one key at the same moment. */
const burstAt = (limiter: ReturnType<typeof createLimitReq>, count: number, nowMs: number, key = IP) =>
  Array.from({ length: count }, () => limiter.check(key, nowMs));

const passed = (excess: number): LimitReqDecision => ({ status: 'PASSED', excess });
const delayed = (excess: number, delayMs: number): LimitReqDecision => ({
  status: 'DELAYED',
  excess,
  delayMs,
});
const rejected = (excess: number): LimitReqDecision => ({ status: 'REJECTED', excess });

// The first three tests replay bursts sent to nginx 1.30.9; its log showed the same statuses and
// delays (`$limit_req_status`, `$request_time`).
describe('2. createLimitReq: what nginx does with a burst', () => {
  it('burst=5 nodelay: 6 requests pass at once, the rest are rejected', () => {
    const limiter = createLimitReq({ rate: 10, burst: 5, delay: 'nodelay' });
    expect(burstAt(limiter, 8, 0)).toEqual([
      passed(0),
      passed(1),
      passed(2),
      passed(3),
      passed(4),
      passed(5),
      rejected(6),
      rejected(6),
    ]);
  });

  it('burst=5 without nodelay: excess requests wait (excess - delay) / rate', () => {
    const limiter = createLimitReq({ rate: 10, burst: 5 });
    expect(burstAt(limiter, 7, 0)).toEqual([
      passed(0),
      delayed(1, 100),
      delayed(2, 200),
      delayed(3, 300),
      delayed(4, 400),
      delayed(5, 500),
      rejected(6),
    ]);
  });

  it('burst=12 delay=8: the first excess requests pass, the next ones wait', () => {
    const limiter = createLimitReq({ rate: 5, burst: 12, delay: 8 });
    expect(burstAt(limiter, 14, 0)).toEqual([
      ...Array.from({ length: 9 }, (_, excess) => passed(excess)),
      delayed(9, 200),
      delayed(10, 400),
      delayed(11, 600),
      delayed(12, 800),
      rejected(13),
    ]);
  });

  it('burst=0: a second request within 1/rate seconds is rejected', () => {
    const limiter = createLimitReq({ rate: 1 });
    expect(limiter.check(IP, 0)).toEqual(passed(0));
    expect(limiter.check(IP, 500)).toEqual(rejected(0.5));
    expect(limiter.check(IP, 1_100)).toEqual(passed(0));
  });
});

describe('2. createLimitReq: the state over time', () => {
  it('drains the excess at the configured rate', () => {
    const limiter = createLimitReq({ rate: 2, burst: 3, delay: 'nodelay' });
    expect(burstAt(limiter, 5, 0).map((decision) => decision.status)).toEqual([
      'PASSED',
      'PASSED',
      'PASSED',
      'PASSED',
      'REJECTED',
    ]);
    expect(limiter.check(IP, 500), '3 - 2 * 0.5 + 1').toEqual(passed(3));
    expect(limiter.check(IP, 500)).toEqual(rejected(4));
    expect(limiter.check(IP, 2_500), 'never below zero').toEqual(passed(0));
  });

  it('does not let rejected requests change the state', () => {
    const limiter = createLimitReq({ rate: 1 });
    limiter.check(IP, 0);
    for (let t = 10; t < 1_000; t += 10) expect(limiter.check(IP, t).status).toBe('REJECTED');
    expect(limiter.check(IP, 1_000), 'as if the rejected requests never came').toEqual(passed(0));
  });

  it('supports rates below one request per second (30r/m)', () => {
    const limiter = createLimitReq({ rate: 0.5 });
    expect(limiter.check(IP, 0)).toEqual(passed(0));
    expect(limiter.check(IP, 1_000)).toEqual(rejected(0.5));
    expect(limiter.check(IP, 2_000)).toEqual(passed(0));
  });

  it('rounds the delay down to whole milliseconds', () => {
    const limiter = createLimitReq({ rate: 3, burst: 2 });
    expect(burstAt(limiter, 3, 0)).toEqual([passed(0), delayed(1, 333), delayed(2, 666)]);
  });

  it('keeps keys independent', () => {
    const limiter = createLimitReq({ rate: 1 });
    expect(limiter.check('198.51.100.1', 0)).toEqual(passed(0));
    expect(limiter.check('198.51.100.2', 0)).toEqual(passed(0));
    expect(limiter.check('198.51.100.1', 0)).toEqual(rejected(1));
  });

  it('never limits an empty key', () => {
    const limiter = createLimitReq({ rate: 1 });
    expect(burstAt(limiter, 5, 0, '')).toEqual(Array.from({ length: 5 }, () => passed(0)));
  });

  it('rejects invalid options', () => {
    expect(createLimitReq({ rate: 10, burst: 0, delay: 0 }).check(IP, 0), 'valid options work').toEqual(
      passed(0),
    );
    expect(() => createLimitReq({ rate: 0 })).toThrow(RangeError);
    expect(() => createLimitReq({ rate: -1 })).toThrow(RangeError);
    expect(() => createLimitReq({ rate: 1, burst: 1.5 })).toThrow(RangeError);
    expect(() => createLimitReq({ rate: 1, delay: -1 })).toThrow(RangeError);
  });
});

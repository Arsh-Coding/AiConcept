import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createWebhookVerifier, type WebhookVerifierOptions } from '#impl/5.2-security/webhook-verify.ts';
import { createMemorySeenStore, type SeenStore } from './seen-store.ts';

const SECRET = 'whsec_current_4f1c2e9a7b';
const PREVIOUS = 'whsec_previous_0d3b6a81c5';
const TOLERANCE = 300;
const START = Date.UTC(2030, 0, 15, 9) / 1000; // seconds

const BODY = Buffer.from(
  '{ "id": "evt_01JH8Q2K", "type": "authorization.succeeded", "data": { "authorizationId": "auth_42" } }',
);

/** What FakePay sends: HMAC-SHA256 over `${t}.${body}`, as lowercase hex. */
function sign(body: Buffer, t: number, secret = SECRET): string {
  return createHmac('sha256', secret).update(`${t}.`).update(body).digest('hex');
}

function header(body: Buffer, t: number, secret = SECRET): string {
  return `t=${t},v1=${sign(body, t, secret)}`;
}

function setup(overrides: Partial<WebhookVerifierOptions> = {}) {
  let nowMs = START * 1000;
  const seen = createMemorySeenStore(() => nowMs);
  const verifier = createWebhookVerifier({
    secrets: [SECRET, PREVIOUS],
    toleranceSeconds: TOLERANCE,
    now: () => nowMs,
    seen,
    ...overrides,
  });
  const advanceSeconds = (seconds: number) => {
    nowMs += seconds * 1000;
  };
  return { verifier, seen, advanceSeconds };
}

describe('4. webhook signatures', () => {
  it('accepts a correctly signed, fresh webhook', async () => {
    const { verifier } = setup();
    await expect(verifier.verify(BODY, header(BODY, START))).resolves.toEqual({
      ok: true,
      eventId: 'evt_01JH8Q2K',
      timestamp: START,
    });
  });

  it('accepts the previous secret during a rotation, and any one matching v1', async () => {
    const { verifier } = setup();
    await expect(verifier.verify(BODY, header(BODY, START, PREVIOUS))).resolves.toMatchObject({ ok: true });
    const several = `t=${START + 1},v1=${'0'.repeat(64)},v1=${sign(BODY, START + 1)}`;
    await expect(verifier.verify(BODY, several)).resolves.toMatchObject({ ok: true });
  });

  it('ignores keys it does not know', async () => {
    const { verifier } = setup();
    const withExtra = `t=${START},v0=deadbeef,v1=${sign(BODY, START)},v2=cafe`;
    await expect(verifier.verify(BODY, withExtra)).resolves.toMatchObject({ ok: true });
  });

  it('verifies the raw bytes, not re-serialized JSON', async () => {
    const { verifier } = setup();
    const reserialized = Buffer.from(JSON.stringify(JSON.parse(BODY.toString('utf8'))));
    expect(reserialized.equals(BODY)).toBe(false);
    await expect(verifier.verify(BODY, header(BODY, START))).resolves.toMatchObject({ ok: true });
    await expect(verifier.verify(reserialized, header(BODY, START + 1))).resolves.toEqual({
      ok: false,
      reason: 'bad-signature',
    });
  });

  it.each([
    ['a changed body', Buffer.from(BODY.toString('utf8').replace('auth_42', 'auth_43')), header(BODY, START)],
    ['another secret', BODY, header(BODY, START, 'whsec_attacker')],
    ['a signature for another timestamp', BODY, `t=${START},v1=${sign(BODY, START - 1)}`],
    ['a short signature', BODY, `t=${START},v1=${sign(BODY, START).slice(0, 32)}`],
    ['a long signature', BODY, `t=${START},v1=${sign(BODY, START)}00`],
    ['an odd-length signature', BODY, `t=${START},v1=${sign(BODY, START).slice(1)}`],
    ['a signature that is not hex', BODY, `t=${START},v1=${'z'.repeat(64)}`],
    ['an empty signature', BODY, `t=${START},v1=`],
  ])('rejects %s as a bad signature, without throwing', async (_label, body, signature) => {
    const { verifier } = setup();
    await expect(verifier.verify(body, signature)).resolves.toEqual({ ok: false, reason: 'bad-signature' });
  });

  it.each([undefined, ''])('reports a missing header (%j)', async (value) => {
    const { verifier } = setup();
    await expect(verifier.verify(BODY, value)).resolves.toEqual({ ok: false, reason: 'missing-signature' });
  });

  it.each([
    ['no timestamp', `v1=${'a'.repeat(64)}`],
    ['no signature', `t=${START}`],
    ['a timestamp that is not a number', `t=yesterday,v1=${'a'.repeat(64)}`],
    ['a negative timestamp', `t=-${START},v1=${'a'.repeat(64)}`],
    ['two timestamps', `t=${START},t=${START + 1},v1=${'a'.repeat(64)}`],
    ['an item without =', `t=${START},v1`],
    ['garbage', 'sha256=abcdef'],
  ])('reports %s as malformed', async (_label, value) => {
    const { verifier } = setup();
    await expect(verifier.verify(BODY, value)).resolves.toEqual({ ok: false, reason: 'malformed-signature' });
  });

  it('accepts timestamps up to the tolerance away, in either direction, and nothing beyond', async () => {
    const { verifier } = setup();
    await expect(verifier.verify(BODY, header(BODY, START - TOLERANCE))).resolves.toMatchObject({ ok: true });
    await expect(verifier.verify(BODY, header(BODY, START + TOLERANCE))).resolves.toMatchObject({ ok: true });
    await expect(verifier.verify(BODY, header(BODY, START - TOLERANCE - 1))).resolves.toEqual({
      ok: false,
      reason: 'stale-timestamp',
    });
    await expect(verifier.verify(BODY, header(BODY, START + TOLERANCE + 1))).resolves.toEqual({
      ok: false,
      reason: 'stale-timestamp',
    });
  });

  it('checks the signature before the timestamp', async () => {
    const { verifier } = setup();
    const forgedAndOld = `t=${START - 3600},v1=${'a'.repeat(64)}`;
    await expect(verifier.verify(BODY, forgedAndOld)).resolves.toEqual({
      ok: false,
      reason: 'bad-signature',
    });
  });

  it.each([
    ['not JSON', Buffer.from('event=authorization.succeeded')],
    ['JSON without an id', Buffer.from('{"type":"authorization.succeeded"}')],
    ['an empty id', Buffer.from('{"id":""}')],
    ['an id that is not a string', Buffer.from('{"id":42}')],
    ['a JSON array', Buffer.from('[{"id":"evt_1"}]')],
    ['JSON null', Buffer.from('null')],
  ])('rejects a signed body that is %s', async (_label, body) => {
    const { verifier } = setup();
    await expect(verifier.verify(body, header(body, START))).resolves.toEqual({
      ok: false,
      reason: 'invalid-body',
    });
  });
});

describe('4. webhook replays', () => {
  it('rejects the same request sent twice', async () => {
    const { verifier } = setup();
    const signature = header(BODY, START);
    await expect(verifier.verify(BODY, signature)).resolves.toMatchObject({ ok: true });
    await expect(verifier.verify(BODY, signature)).resolves.toEqual({ ok: false, reason: 'replayed' });
  });

  it("lets FakePay's own retry through: same event, new timestamp and signature", async () => {
    const { verifier, advanceSeconds } = setup();
    await verifier.verify(BODY, header(BODY, START));
    advanceSeconds(60);
    await expect(verifier.verify(BODY, header(BODY, START + 60))).resolves.toMatchObject({
      ok: true,
      timestamp: START + 60,
    });
  });

  it('accepts exactly one of 10 identical requests arriving at once', async () => {
    const { verifier } = setup();
    const signature = header(BODY, START);
    const verdicts = await Promise.all(Array.from({ length: 10 }, () => verifier.verify(BODY, signature)));
    expect(verdicts.filter((verdict) => verdict.ok)).toHaveLength(1);
    expect(verdicts.filter((verdict) => !verdict.ok && verdict.reason === 'replayed')).toHaveLength(9);
  });

  it('records the event ID with the timestamp, until the timestamp leaves the tolerance', async () => {
    const markSeen = vi.fn<SeenStore['markSeen']>(() => Promise.resolve(true));
    const { verifier } = setup({ seen: { markSeen } });
    await verifier.verify(BODY, header(BODY, START - 10));
    expect(markSeen).toHaveBeenCalledWith(`evt_01JH8Q2K:${START - 10}`, (START - 10 + TOLERANCE) * 1000);
  });

  it('lets the record expire: an old replay is then refused for its timestamp', async () => {
    const { verifier, seen, advanceSeconds } = setup();
    const signature = header(BODY, START);
    await verifier.verify(BODY, signature);
    expect(seen.size()).toBe(1);
    advanceSeconds(TOLERANCE + 1);
    expect(seen.size()).toBe(0);
    await expect(verifier.verify(BODY, signature)).resolves.toEqual({ ok: false, reason: 'stale-timestamp' });
  });

  it('never touches the seen store for requests that fail an earlier check', async () => {
    const markSeen = vi.fn<SeenStore['markSeen']>(() => Promise.resolve(true));
    const { verifier } = setup({ seen: { markSeen } });
    const notJson = Buffer.from('nope');
    await verifier.verify(BODY, undefined);
    await verifier.verify(BODY, 't=1');
    await verifier.verify(BODY, `t=${START},v1=${'a'.repeat(64)}`);
    await verifier.verify(BODY, header(BODY, START - TOLERANCE - 5));
    await verifier.verify(notJson, header(notJson, START));
    expect(markSeen).not.toHaveBeenCalled();
  });
});

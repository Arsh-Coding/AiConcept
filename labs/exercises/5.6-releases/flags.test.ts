import { describe, expect, it } from 'vitest';
import { bucketOf, evaluateFlag, type FlagDefinition, type FlagSnapshot } from '#impl/5.6-releases/flags.ts';

const FLAG = 'new-checkout';

/** A boolean flag, enabled, that serves `off` unless a test changes something. */
function booleanFlag(changes: Partial<FlagDefinition> = {}): FlagDefinition {
  return {
    enabled: true,
    variants: { on: true, off: false },
    offVariant: 'off',
    defaultVariant: 'off',
    ...changes,
  };
}

function snapshotOf(flag: FlagDefinition): FlagSnapshot {
  return { flags: { [FLAG]: flag } };
}

const customers = Array.from({ length: 10_000 }, (_, i) => `customer-${i}`);

/** Everyone who gets the new checkout at this percentage. */
function reachedAt(percentage: number, flagKey = FLAG): string[] {
  const snapshot: FlagSnapshot = {
    flags: { [flagKey]: booleanFlag({ rollout: { variant: 'on', percentage } }) },
  };
  return customers.filter(
    (targetingKey) => evaluateFlag<boolean>(snapshot, flagKey, false, { targetingKey }).value,
  );
}

describe('1. bucketOf', () => {
  it.each([
    // printf '%s' 'new-checkout:customer-1' | sha256sum, first 8 hex digits, mod 10,000
    ['new-checkout', 'customer-1', 8521],
    ['new-checkout', 'customer-2', 7474],
    ['new-checkout', 'Zoë', 2845],
    ['other-flag', 'customer-1', 2718],
  ])('puts %s:%s in bucket %i, the same in every process and language', (flagKey, targetingKey, bucket) => {
    expect(bucketOf(flagKey, targetingKey)).toBe(bucket);
  });

  it('spreads customers evenly over 0-9999', () => {
    const buckets = customers.map((customer) => bucketOf(FLAG, customer));
    expect(buckets.every((bucket) => Number.isInteger(bucket) && bucket >= 0 && bucket < 10_000)).toBe(true);
    for (let tenth = 0; tenth < 10; tenth++) {
      const inTenth = buckets.filter((bucket) => Math.floor(bucket / 1000) === tenth).length;
      expect(inTenth).toBeGreaterThan(850);
      expect(inTenth).toBeLessThan(1150);
    }
  });
});

describe('1. evaluateFlag: which variant', () => {
  it('serves the off variant while the flag is disabled, whatever the rules and rollout say', () => {
    const snapshot = snapshotOf(
      booleanFlag({
        enabled: false,
        defaultVariant: 'on',
        rules: [{ conditions: [], variant: 'on' }],
        rollout: { variant: 'on', percentage: 100 },
      }),
    );
    expect(evaluateFlag(snapshot, FLAG, true, { targetingKey: 'customer-1' })).toEqual({
      flagKey: FLAG,
      value: false,
      variant: 'off',
      reason: 'DISABLED',
    });
  });

  it('serves the default variant when there are no rules and no rollout, even without a context', () => {
    const snapshot = snapshotOf(booleanFlag({ defaultVariant: 'on' }));
    expect(evaluateFlag(snapshot, FLAG, false)).toEqual({
      flagKey: FLAG,
      value: true,
      variant: 'on',
      reason: 'DEFAULT',
    });
  });

  it('serves string and number variants too', () => {
    const banner = booleanFlag({ variants: { off: '', sale: 'Winter sale' }, defaultVariant: 'sale' });
    expect(evaluateFlag(snapshotOf(banner), FLAG, '').value).toBe('Winter sale');
    const limit = booleanFlag({ variants: { off: 10, high: 50 }, defaultVariant: 'off' });
    expect(evaluateFlag(snapshotOf(limit), FLAG, 25)).toMatchObject({ value: 10, variant: 'off' });
  });
});

describe('1. evaluateFlag: targeting rules', () => {
  const staff = booleanFlag({
    rules: [
      { conditions: [{ attribute: 'email', endsWith: '@shop.example' }], variant: 'on' },
      {
        conditions: [
          { attribute: 'country', in: ['DE', 'FR'] },
          { attribute: 'plan', in: ['beta'] },
        ],
        variant: 'on',
      },
    ],
    rollout: { variant: 'on', percentage: 0 },
  });
  const evaluate = (attributes: Record<string, string | number | boolean>) =>
    evaluateFlag(snapshotOf(staff), FLAG, false, { targetingKey: 'customer-1', attributes });

  it('serves the variant of the first rule that matches, before the rollout', () => {
    expect(evaluate({ email: 'dana@shop.example' })).toEqual({
      flagKey: FLAG,
      value: true,
      variant: 'on',
      reason: 'TARGETING_MATCH',
    });
  });

  it('takes the first matching rule, not the last', () => {
    const flag = booleanFlag({
      variants: { off: 'none', a: 'A', b: 'B' },
      rules: [
        { conditions: [{ attribute: 'country', in: ['US'] }], variant: 'off' },
        { conditions: [{ attribute: 'country', in: ['DE'] }], variant: 'a' },
        { conditions: [], variant: 'b' },
      ],
    });
    const variantFor = (country: string) =>
      evaluateFlag(snapshotOf(flag), FLAG, '', { attributes: { country } }).variant;
    expect([variantFor('US'), variantFor('DE'), variantFor('IN')]).toEqual(['off', 'a', 'b']);
  });

  it('needs every condition of a rule to hold', () => {
    expect(evaluate({ country: 'DE', plan: 'beta' }).reason).toBe('TARGETING_MATCH');
    expect(evaluate({ country: 'DE' }).reason).toBe('DEFAULT');
    expect(evaluate({ country: 'US', plan: 'beta' }).reason).toBe('DEFAULT');
  });

  it('ignores case for endsWith and needs a string', () => {
    expect(evaluate({ email: 'Dana@SHOP.example' }).value).toBe(true);
    expect(evaluate({ email: 'dana@shop.example.evil.test' }).value).toBe(false);
    expect(evaluate({ email: 42 }).value).toBe(false);
  });

  it('compares with strict equality for in', () => {
    const flag = booleanFlag({
      rules: [{ conditions: [{ attribute: 'tier', in: [1, true] }], variant: 'on' }],
    });
    const valueFor = (tier: string | number | boolean) =>
      evaluateFlag(snapshotOf(flag), FLAG, false, { attributes: { tier } }).value;
    expect([valueFor(1), valueFor(true), valueFor('1'), valueFor(0)]).toEqual([true, true, false, false]);
  });

  it('holds no condition for a missing attribute', () => {
    const inherited = booleanFlag({
      rules: [{ conditions: [{ attribute: 'email', endsWith: '' }], variant: 'on' }],
    });
    expect(evaluateFlag(snapshotOf(inherited), FLAG, false, { targetingKey: 'c' }).reason).toBe('DEFAULT');
    expect(evaluateFlag(snapshotOf(inherited), FLAG, false, { attributes: {} }).reason).toBe('DEFAULT');
  });
});

describe('1. evaluateFlag: percentage rollout', () => {
  it('compares the bucket with the percentage in hundredths', () => {
    // customer-1 is in bucket 8521: out at 85.21% (buckets 0 to 8520), in at 85.22%.
    const at = (percentage: number) =>
      evaluateFlag(snapshotOf(booleanFlag({ rollout: { variant: 'on', percentage } })), FLAG, false, {
        targetingKey: 'customer-1',
      });
    expect(at(85.21)).toEqual({ flagKey: FLAG, value: false, variant: 'off', reason: 'DEFAULT' });
    expect(at(85.22)).toEqual({ flagKey: FLAG, value: true, variant: 'on', reason: 'SPLIT' });
  });

  it('reaches nobody at 0% and everybody at 100%', () => {
    expect(reachedAt(0)).toHaveLength(0);
    expect(reachedAt(100)).toHaveLength(customers.length);
  });

  it('reaches about the requested share', () => {
    const reached = reachedAt(10).length / customers.length;
    expect(reached).toBeGreaterThan(0.085);
    expect(reached).toBeLessThan(0.115);
  });

  it('keeps everyone who had the feature when the percentage grows', () => {
    const at10 = reachedAt(10);
    const at25 = new Set(reachedAt(25));
    expect(at10.every((customer) => at25.has(customer))).toBe(true);
    expect(at25.size).toBeGreaterThan(at10.length);
  });

  it('gives two flags at 10% different customers', () => {
    const first = new Set(reachedAt(10, 'new-checkout'));
    const both = reachedAt(10, 'fast-search').filter((customer) => first.has(customer));
    // Independent flags overlap on about 1% of customers; the same buckets would overlap on 10%.
    expect(both.length).toBeGreaterThan(50);
    expect(both.length).toBeLessThan(150);
  });
});

describe('1. evaluateFlag: errors fall back to the default value', () => {
  const failed = (value: unknown, errorCode: string) => ({
    flagKey: FLAG,
    value,
    reason: 'ERROR',
    errorCode,
  });
  const rollout = { variant: 'on', percentage: 50 };

  it('PROVIDER_NOT_READY without a snapshot', () => {
    expect(evaluateFlag(undefined, FLAG, true)).toEqual(failed(true, 'PROVIDER_NOT_READY'));
    expect(evaluateFlag(undefined, FLAG, false)).toEqual(failed(false, 'PROVIDER_NOT_READY'));
  });

  it.each(['missing', 'toString', 'constructor', '__proto__'])('FLAG_NOT_FOUND for %s', (flagKey) => {
    expect(evaluateFlag(snapshotOf(booleanFlag()), flagKey, true)).toEqual({
      ...failed(true, 'FLAG_NOT_FOUND'),
      flagKey,
    });
  });

  it('TARGETING_KEY_MISSING only when a rollout needs the key', () => {
    const snapshot = snapshotOf(
      booleanFlag({
        rules: [{ conditions: [{ attribute: 'staff', in: [true] }], variant: 'on' }],
        rollout,
      }),
    );
    expect(evaluateFlag(snapshot, FLAG, true)).toEqual(failed(true, 'TARGETING_KEY_MISSING'));
    expect(evaluateFlag(snapshot, FLAG, true, { targetingKey: '' })).toEqual(
      failed(true, 'TARGETING_KEY_MISSING'),
    );
    expect(evaluateFlag(snapshot, FLAG, false, { attributes: { staff: true } }).reason).toBe(
      'TARGETING_MATCH',
    );
  });

  it('PARSE_ERROR when the chosen variant does not exist', () => {
    for (const variant of ['beta', 'toString']) {
      const snapshot = snapshotOf(booleanFlag({ defaultVariant: variant }));
      expect(evaluateFlag(snapshot, FLAG, true)).toEqual(failed(true, 'PARSE_ERROR'));
    }
  });

  it.each([-1, 100.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'PARSE_ERROR for a rollout of %d%%',
    (percentage) => {
      const snapshot = snapshotOf(booleanFlag({ rollout: { variant: 'on', percentage } }));
      expect(evaluateFlag(snapshot, FLAG, true, { targetingKey: 'c' })).toEqual(failed(true, 'PARSE_ERROR'));
    },
  );

  it('TYPE_MISMATCH when the code expects another type', () => {
    const snapshot = snapshotOf(booleanFlag({ variants: { on: 'yes', off: 'no' } }));
    expect(evaluateFlag(snapshot, FLAG, false)).toEqual(failed(false, 'TYPE_MISMATCH'));
  });

  it('GENERAL for a broken snapshot, and never throws', () => {
    // A flag file that skipped validation: valid JSON in the wrong shape.
    const broken = JSON.parse(`{ "flags": { "${FLAG}": { "enabled": true, "rules": 7 } } }`) as FlagSnapshot;
    expect(evaluateFlag(broken, FLAG, true)).toEqual(failed(true, 'GENERAL'));
    const empty = JSON.parse('{}') as FlagSnapshot;
    expect(evaluateFlag(empty, FLAG, true)).toEqual(failed(true, 'GENERAL'));
  });
});

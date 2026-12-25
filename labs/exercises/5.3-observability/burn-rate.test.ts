import { describe, expect, it } from 'vitest';
import { burnRate, evaluateSlo, type MinuteCounts } from '#impl/5.3-observability/burn-rate.ts';
import { WORKBOOK_RULES } from './workbook.ts';

const MINUTE = 60_000;
const NOW = Date.UTC(2030, 0, 15, 9);
const OBJECTIVE = 0.999;
const DAY = 24 * 60;

/** One entry per minute for the minutes `from` to `to` minutes ago (inclusive), newest last. */
function traffic(from: number, to: number, total: number, bad: number): MinuteCounts[] {
  const entries: MinuteCounts[] = [];
  for (let ago = from; ago >= to; ago -= 1) entries.push({ minute: NOW - ago * MINUTE, total, bad });
  return entries;
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  return undefined;
}

const firing = (minutes: readonly MinuteCounts[], extra: { minRequests?: number } = {}) =>
  evaluateSlo({ objective: OBJECTIVE, now: NOW, minutes, ...extra }).rules.map((rule) => rule.firing);

describe('4. burnRate', () => {
  it.each([
    [0.999, 1000, 1, 1],
    [0.999, 1000, 0, 0],
    [0.999, 0, 0, 0],
    [0.999, 10, 1, 100],
    [0.99, 100, 50, 50],
    [0.9, 1000, 1000, 10],
  ])('objective %d, %d requests, %d bad: burn rate %d', (objective, total, bad, expected) => {
    expect(burnRate(objective, total, bad)).toBeCloseTo(expected, 6);
  });

  it.each([
    [1, 10, 1],
    [0, 10, 1],
    [1.5, 10, 1],
    [Number.NaN, 10, 1],
    [0.999, 10, 11],
    [0.999, -1, 0],
    [0.999, 10, -1],
  ])('rejects objective %d with %d requests and %d bad', (objective, total, bad) => {
    expect(thrownBy(() => burnRate(objective, total, bad))).toBeInstanceOf(RangeError);
  });
});

describe('4. evaluateSlo', () => {
  it('stays quiet within budget and reports what is left', () => {
    // 0.05% errors for four days: half the allowed rate.
    const result = evaluateSlo({ objective: OBJECTIVE, now: NOW, minutes: traffic(4 * DAY, 1, 2000, 1) });
    expect(result.page).toBe(false);
    expect(result.ticket).toBe(false);
    expect(result.budgetRemaining).toBeCloseTo(0.5, 6);
    expect(result.rules.map((rule) => rule.rule)).toEqual(WORKBOOK_RULES);
    for (const rule of result.rules) {
      expect(rule.longBurnRate).toBeCloseTo(0.5, 6);
      expect(rule.shortBurnRate).toBeCloseTo(0.5, 6);
    }
  });

  it('pages within minutes of a full outage', () => {
    const minutes = [...traffic(4 * DAY, 4, 1000, 0), ...traffic(3, 1, 1000, 1000)];
    const result = evaluateSlo({ objective: OBJECTIVE, now: NOW, minutes });
    expect(result.page).toBe(true);
    expect(result.ticket).toBe(false);
    const [fast] = result.rules;
    expect(fast?.firing).toBe(true);
    expect(fast?.longBurnRate).toBeCloseTo(50, 6); // 3,000 bad of 60,000 in the last hour
    expect(fast?.shortBurnRate).toBeCloseTo(600, 6); // 3,000 bad of 5,000 in the last 5 minutes
  });

  it('stops paging once the short windows are clean, though the long windows still remember', () => {
    // A 10-minute outage that ended 40 minutes ago.
    const minutes = [
      ...traffic(4 * DAY, 51, 1000, 0),
      ...traffic(50, 41, 1000, 1000),
      ...traffic(40, 1, 1000, 0),
    ];
    const result = evaluateSlo({ objective: OBJECTIVE, now: NOW, minutes });
    expect(result.page).toBe(false);
    expect(result.rules[0]?.longBurnRate).toBeGreaterThan(14.4);
    expect(result.rules[0]?.shortBurnRate).toBe(0);
    expect(result.rules[1]?.longBurnRate).toBeGreaterThan(6);
    expect(result.rules[1]?.shortBurnRate).toBe(0);
  });

  it('pages on a sustained 1% error rate through the 6-hour rule only', () => {
    // Burn rate 10: below 14.4, above 6.
    const minutes = [...traffic(4 * DAY, 421, 1000, 0), ...traffic(420, 1, 1000, 10)];
    expect(firing(minutes)).toEqual([false, true, false]);
  });

  it('opens a ticket for a slow leak that would spend the budget in two weeks', () => {
    // 0.2% errors for four days: burn rate 2.
    const result = evaluateSlo({ objective: OBJECTIVE, now: NOW, minutes: traffic(4 * DAY, 1, 1000, 2) });
    expect(result.page).toBe(false);
    expect(result.ticket).toBe(true);
    expect(result.rules.map((rule) => rule.firing)).toEqual([false, false, true]);
  });

  it('reports nothing burning and the whole budget left when there is no traffic', () => {
    const result = evaluateSlo({ objective: OBJECTIVE, now: NOW, minutes: [] });
    expect(result).toMatchObject({ page: false, ticket: false, budgetRemaining: 1 });
    for (const rule of result.rules)
      expect([rule.longBurnRate, rule.shortBurnRate, rule.firing]).toEqual([0, 0, false]);
  });

  it('can ignore windows with too few requests to mean anything', () => {
    // Ten requests an hour; the latest one, two minutes ago, failed: a 1,000× burn rate.
    const minutes = Array.from({ length: 10 }, (_, index) => ({
      minute: NOW - (2 + index * 6) * MINUTE,
      total: 1,
      bad: index === 0 ? 1 : 0,
    }));
    expect(firing(minutes)[0]).toBe(true);
    expect(firing(minutes, { minRequests: 100 })[0]).toBe(false);
  });

  it('counts the minute that starts exactly one window ago, but not the current minute', () => {
    const minutes = [
      { minute: NOW - 61 * MINUTE, total: 1000, bad: 0 },
      { minute: NOW - 60 * MINUTE, total: 1000, bad: 1000 },
      { minute: NOW - 1 * MINUTE, total: 1000, bad: 1000 },
      { minute: NOW, total: 1000, bad: 0 },
    ];
    const [fast] = evaluateSlo({ objective: OBJECTIVE, now: NOW, minutes }).rules;
    expect(fast?.longBurnRate).toBeCloseTo(1000, 6);
    expect(fast?.shortBurnRate).toBeCloseTo(1000, 6);
  });

  it('adds up entries for the same minute from several instances, in any order', () => {
    const merged = traffic(120, 1, 2000, 10);
    const split = traffic(120, 1, 1000, 10)
      .flatMap((entry) => [entry, { ...entry, bad: 0 }])
      .reverse();
    const options = { objective: OBJECTIVE, now: NOW, periodMinutes: DAY };
    expect(evaluateSlo({ ...options, minutes: split })).toEqual(evaluateSlo({ ...options, minutes: merged }));
  });

  it('goes negative once the SLO is broken over the period', () => {
    // 0.5% errors for the whole (one-day) period: five times the budget.
    const result = evaluateSlo({
      objective: OBJECTIVE,
      now: NOW,
      minutes: traffic(DAY, 1, 1000, 5),
      periodMinutes: DAY,
    });
    expect(result.budgetRemaining).toBeCloseTo(-4, 6);
  });

  it('uses the rules it is given', () => {
    const rules = [
      { severity: 'ticket' as const, longWindowMinutes: 10, shortWindowMinutes: 1, burnRate: 2 },
    ];
    const result = evaluateSlo({ objective: 0.99, now: NOW, minutes: traffic(10, 1, 100, 5), rules });
    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]).toMatchObject({ rule: rules[0], firing: true });
    expect(result.rules[0]?.longBurnRate).toBeCloseTo(5, 6);
    expect(result.rules[0]?.shortBurnRate).toBeCloseTo(5, 6);
    expect(result.ticket).toBe(true);
    expect(result.page).toBe(false);
  });

  it('rejects counts with more bad requests than requests', () => {
    expect(
      thrownBy(() =>
        evaluateSlo({
          objective: OBJECTIVE,
          now: NOW,
          minutes: [{ minute: NOW - MINUTE, total: 1, bad: 2 }],
        }),
      ),
    ).toBeInstanceOf(RangeError);
  });
});

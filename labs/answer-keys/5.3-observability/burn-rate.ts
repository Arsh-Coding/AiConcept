/** Reference solution for lab 5.3-observability, exercise 4. */
import {
  SLO_PERIOD_MINUTES,
  WORKBOOK_RULES,
  type BurnRateRule,
} from '../../exercises/5.3-observability/workbook.ts';

export interface MinuteCounts {
  readonly minute: number;
  readonly total: number;
  readonly bad: number;
}

export interface SloOptions {
  readonly objective: number;
  readonly now: number;
  readonly minutes: readonly MinuteCounts[];
  readonly rules?: readonly BurnRateRule[];
  readonly minRequests?: number;
  readonly periodMinutes?: number;
}

export interface RuleEvaluation {
  readonly rule: BurnRateRule;
  readonly longBurnRate: number;
  readonly shortBurnRate: number;
  readonly firing: boolean;
}

export interface SloEvaluation {
  readonly page: boolean;
  readonly ticket: boolean;
  readonly rules: readonly RuleEvaluation[];
  readonly budgetRemaining: number;
}

const MINUTE_MS = 60_000;

export function burnRate(objective: number, total: number, bad: number): number {
  if (!(objective > 0 && objective < 1))
    throw new RangeError(`The objective must be between 0 and 1, got ${objective}`);
  if (!(total >= 0 && bad >= 0 && bad <= total))
    throw new RangeError(`Invalid counts: ${bad} bad of ${total}`);
  if (total === 0) return 0;
  // How many times faster than "exactly on budget" the errors arrive.
  return bad / total / (1 - objective);
}

export function evaluateSlo(options: SloOptions): SloEvaluation {
  const rules = options.rules ?? WORKBOOK_RULES;
  const minRequests = options.minRequests ?? 0;
  const periodMinutes = options.periodMinutes ?? SLO_PERIOD_MINUTES;
  for (const entry of options.minutes) burnRate(options.objective, entry.total, entry.bad); // validates

  const window = (minutes: number) => {
    const from = options.now - minutes * MINUTE_MS;
    let total = 0;
    let bad = 0;
    for (const entry of options.minutes) {
      // [now − W, now): the current minute is still incomplete, so it isn't counted yet.
      if (entry.minute >= from && entry.minute < options.now) {
        total += entry.total;
        bad += entry.bad;
      }
    }
    return { total, bad, burnRate: burnRate(options.objective, total, bad) };
  };

  const evaluations = rules.map((rule): RuleEvaluation => {
    const long = window(rule.longWindowMinutes);
    const short = window(rule.shortWindowMinutes);
    // Long window: enough budget is gone to matter. Short window: it's still going on.
    const firing =
      long.total >= minRequests && long.burnRate > rule.burnRate && short.burnRate > rule.burnRate;
    return { rule, longBurnRate: long.burnRate, shortBurnRate: short.burnRate, firing };
  });

  return {
    page: evaluations.some((evaluation) => evaluation.firing && evaluation.rule.severity === 'page'),
    ticket: evaluations.some((evaluation) => evaluation.firing && evaluation.rule.severity === 'ticket'),
    rules: evaluations,
    budgetRemaining: 1 - window(periodMinutes).burnRate,
  };
}

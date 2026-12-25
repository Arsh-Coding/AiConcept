/**
 * Exercise 4 (checkpoint 5.3): SLO alerts with multiple windows and burn rates.
 *
 * "Alert when the error rate is above 1%" pages for a blip and stays quiet during a slow leak
 * that eats the month's budget. The SRE workbook alerts on how fast the error budget burns
 * instead: page when 2% of a 30-day budget went in the last hour, ticket when 10% went in three
 * days. Each rule also checks a short window (1/12 of the long one), so the alert stops minutes
 * after the errors stop instead of an hour later. The rules are in ./workbook.ts.
 *
 * - `burnRate(objective, total, bad)`: (bad / total) / (1 − objective), and 0 when total is 0.
 *   `objective` is the SLO as a fraction (0.999); it must be between 0 and 1, exclusive, and the
 *   counts non-negative with bad ≤ total. Otherwise RangeError.
 * - `evaluateSlo(options)` reads per-minute counts (`minutes`, in any order; entries for the same
 *   minute, one per instance, are added) and evaluates every rule at `options.now`:
 *   - A window of W minutes holds the entries with `now − W × 60,000 ≤ minute < now`.
 *   - A rule fires when the burn rates of both its long and short window are greater than the
 *     rule's `burnRate` (as in the workbook's `>` comparisons) and the long window holds at least
 *     `minRequests` requests (default 0; a low-traffic guard: one failure in ten requests is a
 *     1,000× burn rate).
 *   - `rules` lists every rule in order with both burn rates and whether it fires; `page` and
 *     `ticket` say whether any rule of that severity fires.
 *   - `budgetRemaining` = 1 − the burn rate over the whole SLO period (`periodMinutes`, default
 *     30 days): 1 with no traffic, 0 when the budget is spent, negative once the SLO is broken.
 * - `options.rules` defaults to `WORKBOOK_RULES`.
 *
 * Docs: https://sre.google/workbook/alerting-on-slos/, https://sre.google/workbook/implementing-slos/
 */
import { todo } from '../../todo.ts';
import type { BurnRateRule } from './workbook.ts';

export interface MinuteCounts {
  /** The minute's start, in milliseconds since the epoch. */
  readonly minute: number;
  readonly total: number;
  readonly bad: number;
}

export interface SloOptions {
  /** 0.999 for "99.9% of requests are good". */
  readonly objective: number;
  /** Milliseconds since the epoch. */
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

export function burnRate(objective: number, total: number, bad: number): number {
  return todo('5.3', 'burnRate', objective, total, bad);
}

export function evaluateSlo(options: SloOptions): SloEvaluation {
  return todo('5.3', 'evaluateSlo', options);
}

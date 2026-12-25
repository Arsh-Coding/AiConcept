/**
 * Provided code (not an exercise): the alerting parameters of the Google SRE workbook,
 * "Alerting on SLOs", Table 5-8 (recommended for a 99.9% SLO over 30 days). Don't change it.
 *
 * A burn rate of 1 spends the error budget exactly over the SLO period. A rule spends
 * burnRate × longWindow / period of the budget before it fires: 14.4 × 1 h / 720 h = 2%.
 * https://sre.google/workbook/alerting-on-slos/
 */

export interface BurnRateRule {
  readonly severity: 'page' | 'ticket';
  readonly longWindowMinutes: number;
  /** 1/12 of the long window: the alert stops soon after the errors stop. */
  readonly shortWindowMinutes: number;
  readonly burnRate: number;
}

/** The SLO period: 30 days. */
export const SLO_PERIOD_MINUTES = 30 * 24 * 60;

export const WORKBOOK_RULES: readonly BurnRateRule[] = [
  // 2% of the budget in 1 hour
  { severity: 'page', longWindowMinutes: 60, shortWindowMinutes: 5, burnRate: 14.4 },
  // 5% of the budget in 6 hours
  { severity: 'page', longWindowMinutes: 360, shortWindowMinutes: 30, burnRate: 6 },
  // 10% of the budget in 3 days
  { severity: 'ticket', longWindowMinutes: 3 * 24 * 60, shortWindowMinutes: 360, burnRate: 1 },
];

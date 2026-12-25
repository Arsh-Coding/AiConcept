/**
 * Exercise 2 (checkpoint 6.4): answer checks that need no LLM judge.
 *
 * Retrieval can be perfect and the answer still bad: it cites a source that doesn't exist, cites
 * the wrong chunk, refuses a question the documents answer, or answers one they can't. These
 * checks are deterministic and cost nothing, so they run on every pull request; the LLM judge
 * for faithfulness runs nightly.
 *
 * TODO: implement the four functions. The tests check:
 * - `parseCitations(answer)`: the numbers in citation markers, unique, in order of first
 *   appearance. A marker is `[n]` or a list `[n, m]` of decimal integers with optional spaces
 *   after the commas: "[1]", "[2, 3]", "[4,5]". "[a]", "[1-3]", "[]" and "(1)" are not markers.
 * - `checkCitations(answer, sources, supporting)`: `sources` is the numbered context the model
 *   saw (sources[0] is marker 1), `supporting` the chunk IDs the dataset says support the answer.
 *   - `markers`: parseCitations(answer). `invalid`: markers below 1 or above sources.length.
 *   - `cited`: the chunk IDs of the valid markers, unique, in marker order.
 *   - `precision`: cited IDs that are supporting / cited IDs; undefined when nothing valid is
 *     cited. `recall`: supporting IDs that are cited / supporting IDs; undefined when
 *     `supporting` is empty.
 * - `abstentionStats(outcomes)`: counts of correct abstentions (should and did), missed
 *   abstentions (should, but answered: the dangerous error), false abstentions (shouldn't, but
 *   did: over-refusal) and answered (shouldn't and didn't). `accuracy` is (correct + answered) /
 *   cases, `missedAbstentionRate` is missed / should-abstain cases, `falseAbstentionRate` is
 *   false / should-answer cases. A rate whose denominator is 0 is undefined, never 0 or NaN.
 * - `summarizeAnswers(cases)`: one summary for a run.
 *   - `citationValidity`: answered cases (abstained false) with no invalid marker / answered.
 *   - `citationPrecision`: the mean precision over cases that should be answered, were answered
 *     and cite something valid. `citationRecall`: the mean recall over cases that should be
 *     answered and were answered.
 *   - `uncited`: answered cases that cite nothing valid. They're left out of the precision mean
 *     (there's nothing to measure), so a model that stops citing would look more precise; this
 *     count is what the gate watches instead.
 *   - `abstention`: abstentionStats over all cases.
 *   - Means and shares are undefined when no case qualifies.
 *   - Throws a RangeError for duplicate case IDs, a case that should be answered with no
 *     supporting chunk, or a case that should be refused with supporting chunks: those are
 *     dataset bugs, and scoring them would hide the bug.
 *
 * Docs: https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/,
 * https://arxiv.org/abs/2306.05685
 */
import { todo } from '../../todo.ts';

export interface CitationCheck {
  readonly markers: readonly number[];
  readonly invalid: readonly number[];
  readonly cited: readonly string[];
  readonly precision: number | undefined;
  readonly recall: number | undefined;
}

export interface AbstentionOutcome {
  readonly shouldAbstain: boolean;
  readonly abstained: boolean;
}

export interface AbstentionStats {
  readonly cases: number;
  readonly correctAbstentions: number;
  readonly missedAbstentions: number;
  readonly falseAbstentions: number;
  readonly answered: number;
  readonly accuracy: number | undefined;
  readonly missedAbstentionRate: number | undefined;
  readonly falseAbstentionRate: number | undefined;
}

export interface AnswerCase extends AbstentionOutcome {
  readonly id: string;
  /** Chunk IDs that support a correct answer; empty when the assistant should refuse. */
  readonly supporting: readonly string[];
  /** The numbered context the model saw for this case, as chunk IDs. */
  readonly sources: readonly string[];
  readonly answer: string;
}

export interface AnswerSummary {
  readonly cases: number;
  readonly citationValidity: number | undefined;
  readonly citationPrecision: number | undefined;
  readonly citationRecall: number | undefined;
  readonly uncited: number;
  readonly abstention: AbstentionStats;
}

export function parseCitations(answer: string): readonly number[] {
  return todo('6.4', 'parseCitations', answer);
}

export function checkCitations(
  answer: string,
  sources: readonly string[],
  supporting: readonly string[],
): CitationCheck {
  return todo('6.4', 'checkCitations', answer, sources, supporting);
}

export function abstentionStats(outcomes: readonly AbstentionOutcome[]): AbstentionStats {
  return todo('6.4', 'abstentionStats', outcomes);
}

export function summarizeAnswers(cases: readonly AnswerCase[]): AnswerSummary {
  return todo('6.4', 'summarizeAnswers', cases);
}

/** Reference solution for lab 6.4, exercise 2. */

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
  readonly supporting: readonly string[];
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

// "[1]", "[2, 3]", "[4,5]": digits separated by commas, nothing else inside the brackets.
const MARKER = /\[(\d+(?:,\s*\d+)*)\]/g;

export function parseCitations(answer: string): readonly number[] {
  const numbers = new Set<number>();
  for (const match of answer.matchAll(MARKER)) {
    for (const part of (match[1] ?? '').split(',')) numbers.add(Number.parseInt(part.trim(), 10));
  }
  return [...numbers];
}

/** undefined instead of NaN for an empty denominator: "no data" and "0%" are different findings. */
const ratio = (part: number, whole: number) => (whole === 0 ? undefined : part / whole);

export function checkCitations(
  answer: string,
  sources: readonly string[],
  supporting: readonly string[],
): CitationCheck {
  const markers = parseCitations(answer);
  const invalid = markers.filter((marker) => marker < 1 || marker > sources.length);
  const cited = [
    ...new Set(markers.flatMap((marker) => sources[marker - 1] ?? [])), // invalid markers map to nothing
  ];
  const wanted = new Set(supporting);
  const citedSupporting = cited.filter((id) => wanted.has(id)).length;
  return {
    markers,
    invalid,
    cited,
    precision: ratio(citedSupporting, cited.length),
    recall: ratio(citedSupporting, wanted.size),
  };
}

export function abstentionStats(outcomes: readonly AbstentionOutcome[]): AbstentionStats {
  const count = (should: boolean, did: boolean) =>
    outcomes.filter((outcome) => outcome.shouldAbstain === should && outcome.abstained === did).length;
  const correctAbstentions = count(true, true);
  const missedAbstentions = count(true, false);
  const falseAbstentions = count(false, true);
  const answered = count(false, false);
  return {
    cases: outcomes.length,
    correctAbstentions,
    missedAbstentions,
    falseAbstentions,
    answered,
    accuracy: ratio(correctAbstentions + answered, outcomes.length),
    missedAbstentionRate: ratio(missedAbstentions, correctAbstentions + missedAbstentions),
    falseAbstentionRate: ratio(falseAbstentions, falseAbstentions + answered),
  };
}

const meanOf = (values: readonly number[]) =>
  values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0) / values.length;

function validate(cases: readonly AnswerCase[]): void {
  const ids = new Set<string>();
  for (const item of cases) {
    if (ids.has(item.id)) throw new RangeError(`duplicate case ID ${item.id}`);
    ids.add(item.id);
    if (!item.shouldAbstain && item.supporting.length === 0) {
      throw new RangeError(`case ${item.id} should be answered but lists no supporting chunk`);
    }
    if (item.shouldAbstain && item.supporting.length > 0) {
      throw new RangeError(`case ${item.id} should be refused but lists supporting chunks`);
    }
  }
}

export function summarizeAnswers(cases: readonly AnswerCase[]): AnswerSummary {
  validate(cases);
  const answered = cases
    .filter((item) => !item.abstained)
    .map((item) => ({ item, check: checkCitations(item.answer, item.sources, item.supporting) }));
  const shouldAnswer = answered.filter(({ item }) => !item.shouldAbstain);

  const precisions = shouldAnswer.flatMap(({ check }) =>
    check.precision === undefined ? [] : [check.precision],
  );
  const recalls = shouldAnswer.flatMap(({ check }) => (check.recall === undefined ? [] : [check.recall]));

  return {
    cases: cases.length,
    citationValidity: ratio(
      answered.filter(({ check }) => check.invalid.length === 0).length,
      answered.length,
    ),
    citationPrecision: meanOf(precisions),
    citationRecall: meanOf(recalls),
    // Counted separately because the precision mean can't see them.
    uncited: answered.filter(({ check }) => check.cited.length === 0).length,
    abstention: abstentionStats(cases),
  };
}

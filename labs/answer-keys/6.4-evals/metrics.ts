/** Reference solution for lab 6.4, exercise 1. */

export type Judgments = Readonly<Record<string, number>>;

export interface RetrievalCase {
  readonly id: string;
  readonly retrieved: readonly string[];
  readonly judgments: Judgments;
}

export interface RetrievalSummary {
  readonly k: number;
  readonly cases: number;
  readonly scored: number;
  readonly skipped: number;
  readonly recall: number;
  readonly precision: number;
  readonly mrr: number;
  readonly ndcg: number;
}

function checkK(k: number): void {
  if (!Number.isInteger(k) || k < 1) throw new RangeError(`k must be a positive integer, got ${k}`);
}

/** Validated grades. Object.hasOwn keeps IDs like "constructor" from reading Object.prototype. */
function gradesOf(judgments: Judgments): Map<string, number> {
  const grades = new Map<string, number>();
  for (const id of Object.keys(judgments)) {
    const grade = Object.hasOwn(judgments, id) ? judgments[id] : undefined;
    if (grade === undefined || !Number.isFinite(grade) || grade < 0) {
      throw new RangeError(`grade of ${id} must be a finite number >= 0, got ${String(grade)}`);
    }
    grades.set(id, grade);
  }
  return grades;
}

interface Scored {
  /** Grade at each of the top-k ranks; a repeated ID scores 0 but keeps its slot. */
  readonly topK: readonly number[];
  readonly relevantCount: number;
  readonly grades: Map<string, number>;
}

/** Shared validation and top-k scan. Undefined when nothing is relevant: there is nothing to find. */
function score(retrieved: readonly string[], judgments: Judgments, k: number): Scored | undefined {
  checkK(k);
  const grades = gradesOf(judgments);
  const relevantCount = [...grades.values()].filter((grade) => grade > 0).length;
  if (relevantCount === 0) return undefined;
  const seen = new Set<string>();
  const topK = retrieved.slice(0, k).map((id) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    return grades.get(id) ?? 0;
  });
  return { topK, relevantCount, grades };
}

const hits = (topK: readonly number[]) => topK.filter((grade) => grade > 0).length;

export function recallAtK(retrieved: readonly string[], judgments: Judgments, k: number): number | undefined {
  const scored = score(retrieved, judgments, k);
  return scored && hits(scored.topK) / scored.relevantCount;
}

export function precisionAtK(
  retrieved: readonly string[],
  judgments: Judgments,
  k: number,
): number | undefined {
  const scored = score(retrieved, judgments, k);
  // Divide by k, not by the number returned: an empty result list must not look precise.
  return scored && hits(scored.topK) / k;
}

export function reciprocalRank(
  retrieved: readonly string[],
  judgments: Judgments,
  k: number,
): number | undefined {
  const scored = score(retrieved, judgments, k);
  if (scored === undefined) return undefined;
  const index = scored.topK.findIndex((grade) => grade > 0);
  return index === -1 ? 0 : 1 / (index + 1);
}

const dcg = (grades: readonly number[]) =>
  grades.reduce((sum, grade, index) => sum + (2 ** grade - 1) / Math.log2(index + 2), 0);

export function ndcgAtK(retrieved: readonly string[], judgments: Judgments, k: number): number | undefined {
  const scored = score(retrieved, judgments, k);
  if (scored === undefined) return undefined;
  // The ideal list comes from every judged chunk, not only the retrieved ones: missing the best
  // chunk entirely must cost something.
  const ideal = [...scored.grades.values()].sort((a, b) => b - a).slice(0, k);
  return dcg(scored.topK) / dcg(ideal);
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function summarizeRetrieval(cases: readonly RetrievalCase[], k: number): RetrievalSummary {
  checkK(k);
  const ids = new Set<string>();
  const rows: { recall: number; precision: number; rr: number; ndcg: number }[] = [];
  for (const item of cases) {
    if (ids.has(item.id)) throw new RangeError(`duplicate case ID ${item.id}`);
    ids.add(item.id);
    const recall = recallAtK(item.retrieved, item.judgments, k);
    const precision = precisionAtK(item.retrieved, item.judgments, k);
    const rr = reciprocalRank(item.retrieved, item.judgments, k);
    const ndcg = ndcgAtK(item.retrieved, item.judgments, k);
    // All four are undefined together: the case has no relevant chunk.
    if (recall === undefined || precision === undefined || rr === undefined || ndcg === undefined) continue;
    rows.push({ recall, precision, rr, ndcg });
  }
  if (rows.length === 0) throw new RangeError('no case has a relevant chunk, so nothing can be scored');
  return {
    k,
    cases: cases.length,
    scored: rows.length,
    skipped: cases.length - rows.length,
    recall: mean(rows.map((row) => row.recall)),
    precision: mean(rows.map((row) => row.precision)),
    mrr: mean(rows.map((row) => row.rr)),
    ndcg: mean(rows.map((row) => row.ndcg)),
  };
}

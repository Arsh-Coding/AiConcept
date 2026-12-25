import { describe, expect, it } from 'vitest';
import { checkMoneyProperties, checkSagaProperties, type RunOptions } from '#impl/5.1-testing/properties.ts';
import { moneyHelpers } from './money.ts';
import { moneyMutants, sagaMutants } from './mutants.ts';
import { orderSaga } from './order-saga.ts';

/** A fixed seed: the same inputs every run, so a result never depends on luck. */
const OPTIONS: RunOptions = { seed: 20300115, numRuns: 300 };

/** Walks the error and its causes: a stub's "Not implemented yet" must never count as a kill. */
function notImplemented(error: unknown): boolean {
  for (let current = error, depth = 0; current instanceof Error && depth < 10; depth += 1) {
    if (current.message.startsWith('Not implemented yet')) return true;
    current = current.cause;
  }
  return false;
}

/** Runs the properties against a mutant and returns the error that killed it. */
async function kill(run: () => Promise<void>): Promise<Error> {
  try {
    await run();
  } catch (error) {
    if (notImplemented(error)) throw error;
    return error instanceof Error ? error : new Error(String(error));
  }
  return expect.fail('The mutant survived: every property passed against it.');
}

describe('1. money properties', () => {
  it('pass on the correct implementation', async () => {
    await checkMoneyProperties(moneyHelpers, OPTIONS);
  });

  it.each(moneyMutants.map((mutant) => [mutant.name, mutant] as const))(
    'kill the mutant %s',
    async (_name, mutant) => {
      await kill(() => checkMoneyProperties(mutant.impl, OPTIONS));
    },
  );

  it('report the seed of the failing run, so the failure can be replayed', async () => {
    const [mutant] = moneyMutants;
    if (mutant === undefined) throw new Error('no money mutants');
    const error = await kill(() => checkMoneyProperties(mutant.impl, OPTIONS));
    expect(error.message).toContain(`seed: ${OPTIONS.seed}`);
  });
});

describe('2. order saga properties', () => {
  it('pass on the correct saga', async () => {
    await checkSagaProperties(orderSaga, OPTIONS);
  });

  it.each(sagaMutants.map((mutant) => [mutant.name, mutant] as const))(
    'kill the mutant %s',
    async (_name, mutant) => {
      await kill(() => checkSagaProperties(mutant.impl, OPTIONS));
    },
  );

  it('report the seed of the failing run, so the failure can be replayed', async () => {
    const [mutant] = sagaMutants;
    if (mutant === undefined) throw new Error('no saga mutants');
    const error = await kill(() => checkSagaProperties(mutant.impl, OPTIONS));
    expect(error.message).toContain(`seed: ${OPTIONS.seed}`);
  });
});

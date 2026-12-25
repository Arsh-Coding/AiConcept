import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { predictions, type ScenarioName } from '#impl/1.2-event-loop/predictions.ts';

// Each scenario runs in a fresh Node process, so the test runner can't affect the order.
function runScenario(name: ScenarioName): string[] {
  const file = fileURLToPath(new URL(`./scenarios/${name}.ts`, import.meta.url));
  const output = execFileSync(process.execPath, [file], { encoding: 'utf8' });
  return output.split(/\r?\n/).filter((line) => line !== '');
}

describe('event loop predictions', () => {
  it.each(Object.keys(predictions) as ScenarioName[])('%s matches your prediction', (name) => {
    expect(predictions[name], `write your prediction for ${name} in predictions.ts`).not.toHaveLength(0);
    expect(runScenario(name)).toEqual(predictions[name]);
  });
});

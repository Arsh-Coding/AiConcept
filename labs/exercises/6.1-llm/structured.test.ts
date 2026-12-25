import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  extractJson,
  generateStructured,
  parseStructured,
  type StructuredRequest,
} from '#impl/6.1-llm/structured.ts';
import { LlmProviderError, StructuredOutputError, type ChatMessage } from './llm.ts';

const Triage = z.object({
  category: z.enum(['billing', 'outage', 'bug', 'question']),
  priority: z.number().int().min(1).max(4),
  summary: z.string().min(1).max(200),
  affectedServices: z.array(z.string()),
});

const MESSAGES: ChatMessage[] = [
  { role: 'system', content: 'Classify the support ticket. Answer with JSON only.' },
  { role: 'user', content: 'Checkout returns 502 for every customer since 09:00.' },
];

const VALID =
  '{"category":"outage","priority":1,"summary":"Checkout returns 502","affectedServices":["checkout"]}';
const INVALID = '{"category":"outage","priority":7,"summary":"","affectedServices":["checkout"]}';

const isTodo = (error: unknown) => error instanceof Error && error.message.startsWith('Not implemented yet');

/** What `promise` rejects with. A stub's "Not implemented yet" is rethrown so the test fails on it. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    if (isTodo(error)) throw error;
    return error;
  }
  throw new Error('Expected a rejection');
}

/** A fake model that returns the scripted answers in order and records each request. */
function scripted(...answers: (string | Error)[]) {
  const requests: StructuredRequest[] = [];
  const generate = (request: StructuredRequest): Promise<string> => {
    requests.push(request);
    const answer = answers[requests.length - 1];
    if (answer === undefined)
      return Promise.reject(new Error(`No scripted answer for call ${requests.length}`));
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { requests, generate };
}

describe('3. extracting the JSON', () => {
  it('returns bare JSON, trimmed', () => {
    expect(extractJson(`  ${VALID}\n`)).toBe(VALID);
  });

  it('takes the contents of a code fence, with or without a language tag', () => {
    expect(extractJson(`\`\`\`json\n${VALID}\n\`\`\``)).toBe(VALID);
    expect(extractJson('```\n[1, 2]\n```\n')).toBe('[1, 2]');
  });

  it('cuts the JSON out of surrounding prose', () => {
    expect(extractJson(`Here is the classification:\n${VALID}\nLet me know if you need more.`)).toBe(VALID);
  });

  it('leaves text without JSON as it is', () => {
    expect(extractJson(" I can't classify this ticket. ")).toBe("I can't classify this ticket.");
  });
});

describe('3. validating the answer', () => {
  it('accepts a valid answer and returns the typed value', () => {
    expect(parseStructured(VALID, Triage)).toEqual({
      ok: true,
      value: {
        category: 'outage',
        priority: 1,
        summary: 'Checkout returns 502',
        affectedServices: ['checkout'],
      },
    });
  });

  it('reports invalid JSON', () => {
    const result = parseStructured('{"category":"outage","priority":2,"summ', Triage);
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.errors).toEqual([expect.stringMatching(/^invalid JSON: /)]);
  });

  it('reports each schema violation with its path', () => {
    const result = parseStructured(
      '{"category":"outage","priority":7,"summary":"","affectedServices":["checkout",3]}',
      Triage,
    );
    expect(result.ok ? [] : result.errors).toEqual([
      expect.stringMatching(/^priority: /),
      expect.stringMatching(/^summary: /),
      expect.stringMatching(/^affectedServices\.1: /),
    ]);
  });

  it("uses '(root)' for an error on the whole value", () => {
    const result = parseStructured('{}', z.array(z.string()));
    expect(result.ok ? [] : result.errors).toEqual([expect.stringMatching(/^\(root\): /)]);
  });
});

describe('3. generating with one repair', () => {
  it('returns the first valid answer without a repair', async () => {
    const model = scripted(VALID);
    const result = await generateStructured(MESSAGES, {
      schema: Triage,
      name: 'ticket_triage',
      generate: model.generate,
    });
    expect(result).toEqual({
      value: {
        category: 'outage',
        priority: 1,
        summary: 'Checkout returns 502',
        affectedServices: ['checkout'],
      },
      attempts: 1,
    });
    expect(model.requests).toHaveLength(1);
  });

  it('sends the messages and the JSON Schema derived from the Zod schema', async () => {
    const model = scripted(VALID);
    await generateStructured(MESSAGES, { schema: Triage, name: 'ticket_triage', generate: model.generate });
    expect(model.requests[0]).toEqual({
      messages: MESSAGES,
      jsonSchema: { name: 'ticket_triage', schema: z.toJSONSchema(Triage) },
    });
  });

  it('accepts a fenced answer without a repair', async () => {
    const model = scripted(`\`\`\`json\n${VALID}\n\`\`\``);
    const result = await generateStructured(MESSAGES, {
      schema: Triage,
      name: 'ticket_triage',
      generate: model.generate,
    });
    expect(result.attempts).toBe(1);
  });

  it('repairs an invalid answer by sending it back with every error', async () => {
    const model = scripted(INVALID, VALID);
    const result = await generateStructured(MESSAGES, {
      schema: Triage,
      name: 'ticket_triage',
      generate: model.generate,
    });
    expect(result).toMatchObject({ attempts: 2, value: { priority: 1 } });

    const repair = model.requests[1];
    expect(repair?.jsonSchema).toEqual(model.requests[0]?.jsonSchema);
    expect(repair?.messages.slice(0, MESSAGES.length)).toEqual(MESSAGES);
    expect(repair?.messages[MESSAGES.length]).toEqual({ role: 'assistant', content: INVALID });
    const instruction = repair?.messages[MESSAGES.length + 1];
    expect(instruction?.role).toBe('user');
    expect(repair?.messages).toHaveLength(MESSAGES.length + 2);
    const errors = parseStructured(INVALID, Triage);
    for (const error of errors.ok ? [] : errors.errors) expect(instruction?.content).toContain(error);
  });

  it('repairs an answer cut off mid-JSON', async () => {
    const model = scripted('{"category":"outage","priority":1,"summ', VALID);
    const result = await generateStructured(MESSAGES, {
      schema: Triage,
      name: 'ticket_triage',
      generate: model.generate,
    });
    expect(result.attempts).toBe(2);
  });

  it('catches a rule that JSON Schema cannot express', async () => {
    const Window = z
      .object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() })
      .refine((window) => window.endsAt > window.startsAt, {
        error: 'endsAt must be after startsAt',
        path: ['endsAt'],
      });
    // Schema-valid JSON (constrained decoding would allow it) that breaks the business rule.
    const backwards = '{"startsAt":"2030-01-15T10:00:00Z","endsAt":"2030-01-15T09:00:00Z"}';
    const model = scripted(backwards, '{"startsAt":"2030-01-15T09:00:00Z","endsAt":"2030-01-15T10:00:00Z"}');
    const result = await generateStructured(MESSAGES, {
      schema: Window,
      name: 'maintenance_window',
      generate: model.generate,
    });
    expect(result.attempts).toBe(2);
    expect(model.requests[1]?.messages.at(-1)?.content).toContain('endsAt: endsAt must be after startsAt');
  });

  it('gives up after one repair, keeping the raw text and the errors', async () => {
    const stillWrong = '{"category":"incident","priority":1,"summary":"x","affectedServices":[]}';
    const model = scripted(INVALID, stillWrong);
    const error = await rejection(
      generateStructured(MESSAGES, { schema: Triage, name: 'ticket_triage', generate: model.generate }),
    );
    expect(error).toBeInstanceOf(StructuredOutputError);
    expect(error).toMatchObject({
      rawText: stillWrong,
      attempts: 2,
      errors: [expect.stringMatching(/^category: /)],
    });
    expect(model.requests).toHaveLength(2);
  });

  it('does not attempt a repair when the provider call itself fails', async () => {
    const outage = new LlmProviderError('HTTP 503', { provider: 'openai', status: 503 });
    const model = scripted(outage, VALID);
    const error = await rejection(
      generateStructured(MESSAGES, { schema: Triage, name: 'ticket_triage', generate: model.generate }),
    );
    expect(error).toBe(outage);
    expect(model.requests).toHaveLength(1);
  });
});

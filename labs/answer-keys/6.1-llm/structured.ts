/** Reference solution for lab 6.1, exercise 3. */
import { z } from 'zod';
import {
  StructuredOutputError,
  type ChatMessage,
  type JsonSchemaFormat,
} from '../../exercises/6.1-llm/llm.ts';

export interface StructuredRequest {
  readonly messages: readonly ChatMessage[];
  readonly jsonSchema: JsonSchemaFormat;
}

export interface StructuredOptions<T> {
  readonly schema: z.ZodType<T>;
  readonly name: string;
  readonly generate: (request: StructuredRequest) => Promise<string>;
}

export interface StructuredResult<T> {
  readonly value: T;
  readonly attempts: 1 | 2;
}

export type ParseResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly string[] };

const FENCED_BLOCK = /```[^\n]*\n([\s\S]*?)```/;

export function extractJson(text: string): string {
  const fenced = FENCED_BLOCK.exec(text)?.[1];
  if (fenced !== undefined) return fenced.trim();
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return trimmed;
  // "Here is the JSON: {...} Let me know if...": keep only the outermost braces or brackets.
  const first = trimmed.search(/[[{]/);
  const last = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
  return first !== -1 && last > first ? trimmed.slice(first, last + 1) : trimmed;
}

export function parseStructured<T>(text: string, schema: z.ZodType<T>): ParseResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(extractJson(text));
  } catch (error) {
    return { ok: false, errors: [`invalid JSON: ${error instanceof Error ? error.message : String(error)}`] };
  }
  const result = schema.safeParse(json);
  if (result.success) return { ok: true, value: result.data };
  // Paths tell the model exactly which field to fix: "items.2.quantity: Too small ...".
  const errors = result.error.issues.map((issue) => {
    const path = issue.path.length === 0 ? '(root)' : issue.path.map(String).join('.');
    return `${path}: ${issue.message}`;
  });
  return { ok: false, errors };
}

function repairPrompt(errors: readonly string[]): string {
  return [
    'Your previous answer is not valid for the required JSON Schema. Fix these problems:',
    ...errors.map((error) => `- ${error}`),
    'Answer again with only the corrected JSON: no explanation, no code fence.',
  ].join('\n');
}

export async function generateStructured<T>(
  messages: readonly ChatMessage[],
  options: StructuredOptions<T>,
): Promise<StructuredResult<T>> {
  // The same Zod schema drives the provider's constrained decoding and our own validation, so the
  // two can't drift apart.
  const jsonSchema: JsonSchemaFormat = { name: options.name, schema: z.toJSONSchema(options.schema) };

  const first = await options.generate({ messages, jsonSchema });
  const firstResult = parseStructured(first, options.schema);
  if (firstResult.ok) return { value: firstResult.value, attempts: 1 };

  // One repair: show the model its answer and the exact errors. More rounds rarely help and each
  // one costs another full call.
  const repair: ChatMessage[] = [
    ...messages,
    { role: 'assistant', content: first },
    { role: 'user', content: repairPrompt(firstResult.errors) },
  ];
  const second = await options.generate({ messages: repair, jsonSchema });
  const secondResult = parseStructured(second, options.schema);
  if (secondResult.ok) return { value: secondResult.value, attempts: 2 };
  throw new StructuredOutputError(second, secondResult.errors, 2);
}

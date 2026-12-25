/**
 * Exercise 3 (checkpoint 6.1): structured output you can trust.
 *
 * Your code consumes the model's answer as data: a triage label, a list of extracted fields.
 * Structured-output modes constrain the JSON to a schema, but answers still arrive wrapped in a
 * Markdown code fence, cut off at the output limit, from a provider or local model without
 * schema support, or valid JSON that breaks a rule JSON Schema can't express. So validate every
 * answer, give the model one chance to fix what you report, and then fail with something you can
 * log and investigate.
 *
 * TODO: implement the three functions.
 *
 * - `extractJson(text)`: the JSON part of a model's answer. If the text contains a fenced code
 *   block (```, with or without a language tag), return the contents of the first one, trimmed.
 *   Otherwise trim the text; if it then starts with neither '{' nor '[', return the slice from the
 *   first '{' or '[' to the last '}' or ']' (when there are both), else the trimmed text.
 *
 * - `parseStructured(text, schema)`: `extractJson`, then `JSON.parse`, then `schema.safeParse`.
 *   Returns `{ ok: true, value }` or `{ ok: false, errors }`. Errors are one string per Zod issue,
 *   `<path joined with '.'>: <message>` (path '(root)' when empty), or a single
 *   `invalid JSON: <message>`.
 *
 * - `generateStructured(messages, options)`:
 *   1. Calls `options.generate({ messages, jsonSchema })` where jsonSchema is
 *      `{ name: options.name, schema: z.toJSONSchema(options.schema) }`.
 *   2. Returns `{ value, attempts: 1 }` if `parseStructured` accepts the text.
 *   3. Otherwise calls `generate` once more with the same jsonSchema and the messages: the
 *      original ones, then `{ role: 'assistant', content: <the rejected text> }`, then one user
 *      message that lists every error and asks for corrected JSON only. Returns
 *      `{ value, attempts: 2 }` if that answer is accepted.
 *   4. Otherwise throws StructuredOutputError(rawText of the second answer, its errors, 2).
 *   Errors thrown by `generate` propagate unchanged, without a repair attempt.
 *
 * Docs: https://developers.openai.com/api/docs/guides/structured-outputs,
 * https://zod.dev/json-schema, https://zod.dev/error-formatting
 */
import type { z } from 'zod';
import { todo } from '../../todo.ts';
import type { ChatMessage, JsonSchemaFormat } from './llm.ts';

export interface StructuredRequest {
  readonly messages: readonly ChatMessage[];
  readonly jsonSchema: JsonSchemaFormat;
}

export interface StructuredOptions<T> {
  readonly schema: z.ZodType<T>;
  /** Name of the JSON Schema, e.g. 'ticket_triage'. */
  readonly name: string;
  /** Calls the model and returns its raw text (your LLM client, in the project). */
  readonly generate: (request: StructuredRequest) => Promise<string>;
}

export interface StructuredResult<T> {
  readonly value: T;
  /** 1 when the first answer was valid, 2 after a repair. */
  readonly attempts: 1 | 2;
}

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly string[] };

export function extractJson(text: string): string {
  return todo('6.1', 'extractJson', text);
}

export function parseStructured<T>(text: string, schema: z.ZodType<T>): ParseResult<T> {
  return todo('6.1', 'parseStructured', text, schema);
}

export function generateStructured<T>(
  messages: readonly ChatMessage[],
  options: StructuredOptions<T>,
): Promise<StructuredResult<T>> {
  return todo('6.1', 'generateStructured', messages, options);
}

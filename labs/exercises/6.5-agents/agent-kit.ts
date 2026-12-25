/**
 * Provided code (not an exercise): the model and tool interfaces the agent loop uses, and a
 * scripted fake model for the tests. Don't change it.
 *
 * The shapes follow what provider APIs return for tool calling: a turn is either text or a list
 * of tool calls, each with an ID and its arguments as a JSON string that the model wrote (and
 * that may not parse). Your 6.1 provider adapters map OpenAI's `function_call` items or Gemini's
 * `functionCall` parts to these types.
 */
import type { z } from 'zod';

export interface Usage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  /** JSON text written by the model. */
  readonly arguments: string;
}

export type AgentMessage =
  | { readonly role: 'system'; readonly content: string }
  | { readonly role: 'user'; readonly content: string }
  | { readonly role: 'assistant'; readonly content: string; readonly toolCalls: readonly ToolCall[] }
  | {
      readonly role: 'tool';
      readonly toolCallId: string;
      readonly name: string;
      readonly content: string;
      readonly isError: boolean;
    };

export interface ModelTurn {
  readonly content: string;
  readonly toolCalls: readonly ToolCall[];
  readonly usage: Usage;
}

/** What the model is told about a tool: `parameters` is a JSON Schema. */
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export interface ModelRequest {
  readonly messages: readonly AgentMessage[];
  readonly tools: readonly ToolSpec[];
  readonly signal: AbortSignal;
}

export interface AgentModel {
  complete(request: ModelRequest): Promise<ModelTurn>;
}

export interface ToolContext {
  /** Aborted when the tool times out or the run ends. Pass it to fetch, pg and Qdrant calls. */
  readonly signal: AbortSignal;
}

export interface AgentTool<Input = unknown> {
  readonly name: string;
  readonly description: string;
  /** Validates the model's arguments; also the source of the JSON Schema the model sees. */
  readonly input: z.ZodType<Input>;
  run(input: Input, context: ToolContext): Promise<unknown>;
}

/** Infers `run`'s input type from the schema. */
export function defineTool<Input>(tool: AgentTool<Input>): AgentTool<Input> {
  return tool;
}

/**
 * Throw this from a tool for a failure the model should see and can act on, such as
 * "ticket T-9 not found". Any other error reaches the model only as "internal error".
 */
export class ToolError extends Error {
  override name = 'ToolError';
}

export type ScriptStep = ModelTurn | ((request: ModelRequest) => ModelTurn | Promise<ModelTurn>);

export interface ScriptedModel extends AgentModel {
  /** Every request the loop sent, with messages and tools copied at the time of the call. */
  readonly requests: readonly ModelRequest[];
}

/** A fake model that plays `steps` in order, one per call, and fails if called once too often. */
export function scriptedModel(steps: readonly ScriptStep[]): ScriptedModel {
  const requests: ModelRequest[] = [];
  return {
    requests,
    async complete(request) {
      requests.push({
        messages: structuredClone(request.messages),
        tools: structuredClone(request.tools),
        signal: request.signal,
      });
      const step = steps[requests.length - 1];
      if (step === undefined) {
        throw new Error(`scripted model: no step ${requests.length}; the loop called the model too often`);
      }
      return typeof step === 'function' ? step(request) : step;
    },
  };
}

export const DEFAULT_USAGE: Usage = { inputTokens: 100, outputTokens: 20 };

/** A final answer. */
export function reply(content: string, usage: Usage = DEFAULT_USAGE): ModelTurn {
  return { content, toolCalls: [], usage };
}

/** A turn that asks for tools. */
export function callTools(calls: readonly ToolCall[], usage: Usage = DEFAULT_USAGE): ModelTurn {
  return { content: '', toolCalls: calls, usage };
}

/** A tool call; a string `args` is used as the raw JSON text, anything else is serialized. */
export function toolCall(id: string, name: string, args: unknown): ToolCall {
  return { id, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) };
}

/** A step that answers only when the request's signal aborts, by rejecting with its reason. */
export function hang(): ScriptStep {
  return (request) =>
    new Promise<ModelTurn>((_, reject) => {
      request.signal.addEventListener(
        'abort',
        () => {
          reject(request.signal.reason as Error);
        },
        { once: true },
      );
    });
}

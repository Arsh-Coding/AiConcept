/**
 * Exercise 1 (checkpoint 6.5): an agent loop with limits, contained failures and a trace.
 *
 * An agent is a loop: send the conversation and the tool list to the model; if it answers, stop;
 * if it asks for tools, run them, append their results and ask again. The work is in the edges:
 * the model invents a tool or writes arguments that don't validate, a tool throws or hangs, the
 * loop doesn't converge, the bill grows with every step. Each must end in a defined state, and
 * the trace must show what happened when someone asks why the agent said what it said.
 *
 * TODO: implement `runAgent(task, options)` with the provided ./agent-kit.ts and ./fake-time.ts.
 * The tests check:
 * - Every limit must be a positive integer, otherwise reject with a RangeError before any model call.
 * - Messages start with { role: 'system', content: instructions } and { role: 'user', content:
 *   task }. Each model call gets all messages so far, the tool specs { name, description,
 *   parameters: z.toJSONSchema(tool.input, { io: 'input' }) } (the model writes input, so
 *   defaulted fields are optional), and a signal for the run.
 * - A turn without tool calls ends the run: status 'completed', `answer` its content. A turn with
 *   tool calls appends { role: 'assistant', content, toolCalls }; after its calls run, one
 *   { role: 'tool', toolCallId, name, content, isError } per call follows, in call order, whatever
 *   order they finish in. The calls of a turn run concurrently.
 * - What the model sees for each call (isError is false only for the first):
 *   - success: a string result as it is, anything else JSON.stringify(result).
 *   - unknown tool: `Unknown tool <name>. Available tools: <names joined by ', '>.`
 *   - arguments that aren't JSON: `Invalid arguments for <name>: not valid JSON.`
 *   - arguments the schema rejects: `Invalid arguments for <name>: ` and then each Zod issue as
 *     `<path joined by '.', or (root) when empty>: <message>`, joined by '; '. The tool doesn't run.
 *   - the tool throws a ToolError: `<name> failed: <message>`.
 *   - the tool throws anything else: `<name> failed: internal error`. The real message goes to
 *     the trace only: connection strings and stack traces don't belong in the model's context.
 *   - the tool runs longer than toolTimeoutMs: `<name> timed out after <ms> ms`. Abort the
 *     signal you gave it, and stop waiting even if it ignores the signal.
 *   - calls beyond maxToolCallsPerStep don't run: `Not run: at most <n> tool calls per step.`
 * - Limits end the run with a status and `answer` undefined:
 *   - 'max-steps': the maxSteps-th model call asks for tools. Those tools don't run: their results
 *     could never reach the model.
 *   - 'token-budget': after a model call, the run's input + output tokens reach maxTokens and the
 *     turn asks for tools; they don't run. A final answer that arrives over budget still completes.
 *   - 'deadline': deadlineMs (timers.timeoutSignal, started with the run) passes during a model
 *     or tool call. Abort the work in flight and stop waiting, as for tool timeouts.
 *   - 'aborted': the caller's `signal` aborts.
 *   - 'model-error': the model call throws for another reason; `error` is its message.
 *   Tool calls that never ran because the run stopped get no trace event; the model's event lists
 *   them. `messages` ends with the last turn the model produced.
 * - The result: { status, answer, steps (model calls made), usage (summed over the calls that
 *   returned), messages, trace, error? }.
 * - `trace`: one event per model call and per tool call, in the order they started, timed with
 *   timers.now():
 *   - { type: 'model', step, startedAt, durationMs, usage, toolCalls (requested names) }; a failed
 *     call has usage undefined, toolCalls [] and `error` set.
 *   - { type: 'tool', step, callId, name, arguments (the raw JSON text), startedAt, durationMs,
 *     outcome } with outcome 'ok', 'unknown-tool', 'invalid-arguments', 'error', 'timeout',
 *     'skipped' (beyond the per-step limit, duration 0) or 'aborted' (the run's signal ended it),
 *     plus `error` with the thrown message for 'error'.
 *
 * Docs: https://developers.openai.com/api/docs/guides/function-calling,
 * https://zod.dev/json-schema, https://nodejs.org/api/globals.html#static-method-abortsignalanysignals,
 * https://www.anthropic.com/engineering/building-effective-agents
 */
import { todo } from '../../todo.ts';
import type { AgentMessage, AgentModel, AgentTool, Usage } from './agent-kit.ts';
import type { Timers } from './fake-time.ts';

export interface AgentLimits {
  /** Model calls per run. */
  readonly maxSteps: number;
  readonly maxToolCallsPerStep: number;
  /** Input + output tokens per run. */
  readonly maxTokens: number;
  readonly toolTimeoutMs: number;
  /** Wall-clock time for the whole run. */
  readonly deadlineMs: number;
}

export interface AgentOptions {
  readonly model: AgentModel;
  readonly tools: readonly AgentTool[];
  readonly instructions: string;
  readonly limits: AgentLimits;
  readonly timers: Timers;
  /** The caller's cancellation, e.g. the HTTP request closing. */
  readonly signal?: AbortSignal;
}

export type AgentStatus = 'completed' | 'max-steps' | 'token-budget' | 'deadline' | 'aborted' | 'model-error';

export type ToolOutcome =
  'ok' | 'unknown-tool' | 'invalid-arguments' | 'error' | 'timeout' | 'skipped' | 'aborted';

export type TraceEvent =
  | {
      readonly type: 'model';
      readonly step: number;
      readonly startedAt: number;
      readonly durationMs: number;
      readonly usage: Usage | undefined;
      readonly toolCalls: readonly string[];
      readonly error?: string;
    }
  | {
      readonly type: 'tool';
      readonly step: number;
      readonly callId: string;
      readonly name: string;
      readonly arguments: string;
      readonly startedAt: number;
      readonly durationMs: number;
      readonly outcome: ToolOutcome;
      readonly error?: string;
    };

export interface AgentResult {
  readonly status: AgentStatus;
  readonly answer: string | undefined;
  readonly steps: number;
  readonly usage: Usage;
  readonly messages: readonly AgentMessage[];
  readonly trace: readonly TraceEvent[];
  readonly error?: string;
}

export function runAgent(task: string, options: AgentOptions): Promise<AgentResult> {
  return todo('6.5', 'runAgent', task, options);
}

/** Reference solution for lab 6.5, exercise 1. */
import { z } from 'zod';
import {
  ToolError,
  type AgentMessage,
  type AgentModel,
  type AgentTool,
  type ModelTurn,
  type ToolCall,
  type ToolSpec,
  type Usage,
} from '../../exercises/6.5-agents/agent-kit.ts';
import type { Timers } from '../../exercises/6.5-agents/fake-time.ts';

export interface AgentLimits {
  readonly maxSteps: number;
  readonly maxToolCallsPerStep: number;
  readonly maxTokens: number;
  readonly toolTimeoutMs: number;
  readonly deadlineMs: number;
}

export interface AgentOptions {
  readonly model: AgentModel;
  readonly tools: readonly AgentTool[];
  readonly instructions: string;
  readonly limits: AgentLimits;
  readonly timers: Timers;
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

type Settled<T> =
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'failed'; readonly error: unknown }
  | { readonly kind: 'aborted' };

/**
 * Waits for `work` or for `signal`, whichever comes first. Promise.race alone doesn't cancel
 * anything, and a tool that ignores its signal would hold the loop forever; this stops waiting.
 */
function settle<T>(work: () => Promise<T>, signal: AbortSignal): Promise<Settled<T>> {
  return new Promise((resolve) => {
    const onAbort = () => {
      resolve({ kind: 'aborted' });
    };
    signal.addEventListener('abort', onAbort, { once: true });
    let promise: Promise<T>;
    try {
      promise = work();
    } catch (error) {
      promise = Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve({ kind: 'done', value });
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        resolve({ kind: 'failed', error });
      },
    );
    if (signal.aborted) onAbort(); // aborted before or while the work started
  });
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const LIMIT_NAMES = ['maxSteps', 'maxToolCallsPerStep', 'maxTokens', 'toolTimeoutMs', 'deadlineMs'] as const;

interface ToolRun {
  readonly message: AgentMessage;
  readonly event: TraceEvent;
}

export async function runAgent(task: string, options: AgentOptions): Promise<AgentResult> {
  const { limits, timers, model, tools } = options;
  for (const name of LIMIT_NAMES) {
    if (!Number.isSafeInteger(limits[name]) || limits[name] <= 0) {
      throw new RangeError(`${name} must be a positive integer, got ${limits[name]}`);
    }
  }

  // One signal for the run: the deadline or the caller, whichever fires first.
  const deadline = timers.timeoutSignal(limits.deadlineMs);
  const runSignal = AbortSignal.any(options.signal === undefined ? [deadline] : [deadline, options.signal]);
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  // The model writes input, so it must see the input side of the schema: defaults are optional.
  const specs: ToolSpec[] = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: z.toJSONSchema(tool.input, { io: 'input' }),
  }));

  const messages: AgentMessage[] = [
    { role: 'system', content: options.instructions },
    { role: 'user', content: task },
  ];
  const trace: TraceEvent[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let steps = 0;

  // A function, so TypeScript doesn't narrow `aborted` across awaits: it changes while we wait.
  const stopped = () => runSignal.aborted;
  const stoppedBySignal = (): AgentStatus => (deadline.aborted ? 'deadline' : 'aborted');
  const finish = (status: AgentStatus, answer?: string, error?: string): AgentResult => ({
    status,
    answer,
    steps,
    usage: { ...usage },
    messages,
    trace,
    ...(error === undefined ? {} : { error }),
  });

  async function runTool(call: ToolCall, step: number): Promise<ToolRun> {
    const startedAt = timers.now();
    const reply = (content: string, outcome: ToolOutcome, error?: string): ToolRun => ({
      message: { role: 'tool', toolCallId: call.id, name: call.name, content, isError: outcome !== 'ok' },
      event: {
        type: 'tool',
        step,
        callId: call.id,
        name: call.name,
        arguments: call.arguments,
        startedAt,
        durationMs: timers.now() - startedAt,
        outcome,
        ...(error === undefined ? {} : { error }),
      },
    });

    const tool = byName.get(call.name);
    if (tool === undefined) {
      const names = tools.map((candidate) => candidate.name).join(', ');
      return reply(`Unknown tool ${call.name}. Available tools: ${names}.`, 'unknown-tool');
    }
    let raw: unknown;
    try {
      raw = JSON.parse(call.arguments);
    } catch {
      return reply(`Invalid arguments for ${call.name}: not valid JSON.`, 'invalid-arguments');
    }
    const parsed = tool.input.safeParse(raw);
    if (!parsed.success) {
      // Paths and messages, so the model can fix its own call on the next step.
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.length === 0 ? '(root)' : issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      return reply(`Invalid arguments for ${call.name}: ${issues}`, 'invalid-arguments');
    }

    const timeout = timers.timeoutSignal(limits.toolTimeoutMs);
    const signal = AbortSignal.any([runSignal, timeout]);
    const result = await settle(() => tool.run(parsed.data, { signal }), signal);
    switch (result.kind) {
      case 'done':
        return reply(typeof result.value === 'string' ? result.value : JSON.stringify(result.value), 'ok');
      case 'failed': {
        const message = messageOf(result.error);
        // ToolErrors are written for the model; anything else may hold internals it must not see.
        const shown = result.error instanceof ToolError ? message : 'internal error';
        return reply(`${call.name} failed: ${shown}`, 'error', message);
      }
      case 'aborted':
        return stopped()
          ? reply('Aborted.', 'aborted')
          : reply(`${call.name} timed out after ${limits.toolTimeoutMs} ms`, 'timeout');
      default: {
        const unexpected: never = result;
        throw new Error(`unexpected result ${JSON.stringify(unexpected)}`);
      }
    }
  }

  for (;;) {
    if (stopped()) return finish(stoppedBySignal());
    steps += 1;
    const step = steps;
    const startedAt = timers.now();
    const turn = await settle<ModelTurn>(
      () => model.complete({ messages: [...messages], tools: specs, signal: runSignal }),
      runSignal,
    );
    const durationMs = timers.now() - startedAt;

    if (turn.kind !== 'done') {
      const error = turn.kind === 'failed' ? messageOf(turn.error) : messageOf(runSignal.reason);
      trace.push({ type: 'model', step, startedAt, durationMs, usage: undefined, toolCalls: [], error });
      // A model call that fails because the run was aborted is an abort, not a model error.
      if (stopped()) return finish(stoppedBySignal());
      return finish('model-error', undefined, error);
    }

    const { content, toolCalls, usage: turnUsage } = turn.value;
    usage.inputTokens += turnUsage.inputTokens;
    usage.outputTokens += turnUsage.outputTokens;
    trace.push({
      type: 'model',
      step,
      startedAt,
      durationMs,
      usage: turnUsage,
      toolCalls: toolCalls.map((call) => call.name),
    });
    messages.push({ role: 'assistant', content, toolCalls });

    if (toolCalls.length === 0) return finish('completed', content);
    // Tools whose results can never reach the model are not worth running.
    if (step >= limits.maxSteps) return finish('max-steps');
    if (usage.inputTokens + usage.outputTokens >= limits.maxTokens) return finish('token-budget');

    const allowed = toolCalls.slice(0, limits.maxToolCallsPerStep);
    const skipped = toolCalls.slice(limits.maxToolCallsPerStep).map((call): ToolRun => {
      const now = timers.now();
      return {
        message: {
          role: 'tool',
          toolCallId: call.id,
          name: call.name,
          content: `Not run: at most ${limits.maxToolCallsPerStep} tool calls per step.`,
          isError: true,
        },
        event: {
          type: 'tool',
          step,
          callId: call.id,
          name: call.name,
          arguments: call.arguments,
          startedAt: now,
          durationMs: 0,
          outcome: 'skipped',
        },
      };
    });
    // Concurrently, and in call order: Promise.all keeps the order of its input.
    const results = [...(await Promise.all(allowed.map((call) => runTool(call, step)))), ...skipped];
    trace.push(...results.map((result) => result.event));
    if (stopped()) return finish(stoppedBySignal());
    messages.push(...results.map((result) => result.message));
  }
}

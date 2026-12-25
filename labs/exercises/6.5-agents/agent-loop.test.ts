import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runAgent, type AgentLimits, type AgentOptions } from '#impl/6.5-agents/agent-loop.ts';
import {
  callTools,
  DEFAULT_USAGE,
  defineTool,
  hang,
  reply,
  scriptedModel,
  toolCall,
  ToolError,
  type AgentModel,
  type AgentTool,
  type ModelTurn,
} from './agent-kit.ts';
import { createFakeTime, type FakeTime } from './fake-time.ts';

const LIMITS: AgentLimits = {
  maxSteps: 5,
  maxToolCallsPerStep: 3,
  maxTokens: 10_000,
  toolTimeoutMs: 2_000,
  deadlineMs: 30_000,
};
const INSTRUCTIONS = 'You troubleshoot incidents with the tools. Cite ticket IDs.';
const TASK = 'Why does search fail since this morning?';
const SEARCH_RESULT = { results: [{ chunkId: 'c-17', text: 'Qdrant listens on 6333.' }] };

/** Two tools that take fake time, and a record of what ran with which input and signal. */
function setupTools(time: FakeTime) {
  const runs: { tool: string; input: unknown }[] = [];
  const signals: AbortSignal[] = [];
  const search = defineTool({
    name: 'search_documents',
    description: 'Search the runbooks.',
    input: z.strictObject({ query: z.string().min(1), limit: z.number().int().min(1).max(10).default(5) }),
    async run(input, context) {
      runs.push({ tool: 'search_documents', input });
      signals.push(context.signal);
      await time.sleep(300);
      return SEARCH_RESULT;
    },
  });
  const ticket = defineTool({
    name: 'get_ticket',
    description: 'Fetch a ticket and its history.',
    input: z.strictObject({ ticketId: z.string().regex(/^T-\d+$/) }),
    async run({ ticketId }) {
      runs.push({ tool: 'get_ticket', input: { ticketId } });
      await time.sleep(100);
      if (ticketId === 'T-404') throw new ToolError(`ticket ${ticketId} not found`);
      if (ticketId === 'T-500') throw new Error('relation "ticket_events" does not exist');
      return `Ticket ${ticketId}: open, Qdrant restarts every hour.`;
    },
  });
  const tools: AgentTool[] = [search, ticket];
  return { runs, signals, tools };
}

/** A tool that never answers and ignores its signal, like a hung HTTP call without a timeout. */
function stuckTool(seen: AbortSignal[]): AgentTool {
  return defineTool({
    name: 'slow_tool',
    description: 'Never answers.',
    input: z.strictObject({}),
    run: (_input, context) => {
      seen.push(context.signal);
      return new Promise<unknown>(() => undefined);
    },
  });
}

function optionsFor(
  time: FakeTime,
  model: AgentModel,
  tools: readonly AgentTool[],
  overrides: Partial<AgentOptions> = {},
) {
  return {
    model,
    tools,
    instructions: INSTRUCTIONS,
    limits: LIMITS,
    timers: time,
    ...overrides,
  } satisfies AgentOptions;
}

/** The error a call throws or rejects with. Rethrows the stub's "Not implemented yet". */
async function rejection(fn: () => Promise<unknown>): Promise<Error> {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof Error)) throw new Error(`threw a non-Error: ${String(error)}`, { cause: error });
    if (error.message.startsWith('Not implemented yet')) throw error;
    return error;
  }
  throw new Error('expected the call to fail');
}

const toolMessages = (messages: readonly unknown[]) =>
  messages.filter((message) => (message as { role: string }).role === 'tool');

describe('1. the agent loop', () => {
  it('completes when the model answers without tools, and sends it the tool specs', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([reply('Restart Qdrant.', { inputTokens: 250, outputTokens: 40 })]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(result).toMatchObject({
      status: 'completed',
      answer: 'Restart Qdrant.',
      steps: 1,
      usage: { inputTokens: 250, outputTokens: 40 },
    });
    expect(result.messages).toEqual([
      { role: 'system', content: INSTRUCTIONS },
      { role: 'user', content: TASK },
      { role: 'assistant', content: 'Restart Qdrant.', toolCalls: [] },
    ]);
    expect(model.requests[0]?.messages).toEqual(result.messages.slice(0, 2));
    expect(model.requests[0]?.tools).toEqual(
      tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: z.toJSONSchema(tool.input, { io: 'input' }),
      })),
    );
    // `limit` has a default, so the model may leave it out.
    expect(model.requests[0]?.tools[0]?.parameters).toMatchObject({ required: ['query'] });
  });

  it('runs the requested tools, returns their results in call order, and asks the model again', async () => {
    const time = createFakeTime();
    const { tools, runs } = setupTools(time);
    const calls = [
      toolCall('c1', 'search_documents', { query: 'qdrant port' }),
      toolCall('c2', 'get_ticket', { ticketId: 'T-1' }),
    ];
    const model = scriptedModel([callTools(calls), reply('Qdrant restarts hourly, see T-1.')]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(result).toMatchObject({
      status: 'completed',
      answer: 'Qdrant restarts hourly, see T-1.',
      steps: 2,
    });
    expect(result.usage).toEqual({ inputTokens: 200, outputTokens: 40 });
    expect(runs).toEqual([
      { tool: 'search_documents', input: { query: 'qdrant port', limit: 5 } },
      { tool: 'get_ticket', input: { ticketId: 'T-1' } },
    ]);
    // get_ticket finished first (100 ms against 300 ms), but results follow the call order.
    expect(model.requests[1]?.messages.slice(2)).toEqual([
      { role: 'assistant', content: '', toolCalls: calls },
      {
        role: 'tool',
        toolCallId: 'c1',
        name: 'search_documents',
        content: JSON.stringify(SEARCH_RESULT),
        isError: false,
      },
      {
        role: 'tool',
        toolCallId: 'c2',
        name: 'get_ticket',
        content: 'Ticket T-1: open, Qdrant restarts every hour.',
        isError: false,
      },
    ]);
  });

  it('runs the calls of one turn concurrently', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const calls = [
      toolCall('c1', 'search_documents', { query: 'qdrant port' }),
      toolCall('c2', 'get_ticket', { ticketId: 'T-1' }),
    ];
    const result = await time.run(
      runAgent(TASK, optionsFor(time, scriptedModel([callTools(calls), reply('ok')]), tools)),
    );
    expect(time.now()).toBe(300);
    expect(result.trace.filter((event) => event.type === 'tool')).toMatchObject([
      { callId: 'c1', startedAt: 0, durationMs: 300, outcome: 'ok' },
      { callId: 'c2', startedAt: 0, durationMs: 100, outcome: 'ok' },
    ]);
  });

  it('returns trace events with timings for every model and tool call', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([
      async () => {
        await time.sleep(200);
        return callTools([toolCall('c1', 'search_documents', { query: 'qdrant port' })]);
      },
      async () => {
        await time.sleep(100);
        return reply('done');
      },
    ]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(result.trace).toEqual([
      {
        type: 'model',
        step: 1,
        startedAt: 0,
        durationMs: 200,
        usage: DEFAULT_USAGE,
        toolCalls: ['search_documents'],
      },
      {
        type: 'tool',
        step: 1,
        callId: 'c1',
        name: 'search_documents',
        arguments: '{"query":"qdrant port"}',
        startedAt: 200,
        durationMs: 300,
        outcome: 'ok',
      },
      { type: 'model', step: 2, startedAt: 500, durationMs: 100, usage: DEFAULT_USAGE, toolCalls: [] },
    ]);
  });
});

describe('1. tool failures go back to the model', () => {
  it('answers an unknown tool with the list of real ones', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([
      callTools([toolCall('c1', 'delete_index', { name: 'kb' })]),
      reply('sorry'),
    ]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(result.status).toBe('completed');
    expect(toolMessages(result.messages)).toEqual([
      {
        role: 'tool',
        toolCallId: 'c1',
        name: 'delete_index',
        content: 'Unknown tool delete_index. Available tools: search_documents, get_ticket.',
        isError: true,
      },
    ]);
    expect(result.trace[1]).toMatchObject({ type: 'tool', callId: 'c1', outcome: 'unknown-tool' });
  });

  it('answers arguments that are not JSON without running the tool', async () => {
    const time = createFakeTime();
    const { tools, runs } = setupTools(time);
    const model = scriptedModel([callTools([toolCall('c1', 'search_documents', '{"query": ')]), reply('ok')]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(runs).toEqual([]);
    expect(toolMessages(result.messages)).toMatchObject([
      { content: 'Invalid arguments for search_documents: not valid JSON.', isError: true },
    ]);
    expect(result.trace[1]).toMatchObject({ outcome: 'invalid-arguments', arguments: '{"query": ' });
  });

  it('lists every schema problem, with its path, without running the tool', async () => {
    const time = createFakeTime();
    const { tools, runs } = setupTools(time);
    const args = { query: '', limit: 50, tenantId: 'tenant-b' };
    const model = scriptedModel([callTools([toolCall('c1', 'search_documents', args)]), reply('ok')]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    const parsed = tools[0]?.input.safeParse(args);
    const issues = (parsed?.error?.issues ?? []).map(
      (issue) => `${issue.path.length === 0 ? '(root)' : issue.path.join('.')}: ${issue.message}`,
    );
    expect(issues).toHaveLength(3);
    expect(runs).toEqual([]);
    expect(toolMessages(result.messages)).toMatchObject([
      { content: `Invalid arguments for search_documents: ${issues.join('; ')}`, isError: true },
    ]);
  });

  it('shows the model the message of a ToolError', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([
      callTools([toolCall('c1', 'get_ticket', { ticketId: 'T-404' })]),
      reply('ok'),
    ]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(toolMessages(result.messages)).toMatchObject([
      { content: 'get_ticket failed: ticket T-404 not found', isError: true },
    ]);
    expect(result.trace[1]).toMatchObject({ outcome: 'error', error: 'ticket T-404 not found' });
  });

  it('hides other errors from the model and keeps them in the trace', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([
      callTools([toolCall('c1', 'get_ticket', { ticketId: 'T-500' })]),
      reply('ok'),
    ]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(toolMessages(result.messages)).toMatchObject([
      { content: 'get_ticket failed: internal error', isError: true },
    ]);
    expect(JSON.stringify(result.messages)).not.toContain('ticket_events');
    expect(result.trace[1]).toMatchObject({
      outcome: 'error',
      error: 'relation "ticket_events" does not exist',
    });
  });

  it('times out a tool that ignores its signal, aborts that signal, and carries on', async () => {
    const time = createFakeTime();
    const seen: AbortSignal[] = [];
    const model = scriptedModel([
      callTools([toolCall('c1', 'slow_tool', {})]),
      reply('The status API is down.'),
    ]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, [stuckTool(seen)])));
    expect(result).toMatchObject({ status: 'completed', answer: 'The status API is down.' });
    expect(toolMessages(result.messages)).toMatchObject([
      { content: 'slow_tool timed out after 2000 ms', isError: true },
    ]);
    expect(seen[0]?.aborted).toBe(true);
    expect(result.trace[1]).toMatchObject({ outcome: 'timeout', startedAt: 0, durationMs: 2_000 });
  });

  it('runs at most maxToolCallsPerStep calls and answers the rest', async () => {
    const time = createFakeTime();
    const { tools, runs } = setupTools(time);
    const calls = ['T-1', 'T-2', 'T-3', 'T-4', 'T-5'].map((id, index) =>
      toolCall(`c${String(index + 1)}`, 'get_ticket', { ticketId: id }),
    );
    const result = await time.run(
      runAgent(TASK, optionsFor(time, scriptedModel([callTools(calls), reply('ok')]), tools)),
    );
    expect(result.status).toBe('completed');
    expect(runs.map((run) => run.input)).toEqual([
      { ticketId: 'T-1' },
      { ticketId: 'T-2' },
      { ticketId: 'T-3' },
    ]);
    expect(toolMessages(result.messages).slice(3)).toMatchObject([
      { toolCallId: 'c4', content: 'Not run: at most 3 tool calls per step.', isError: true },
      { toolCallId: 'c5', content: 'Not run: at most 3 tool calls per step.', isError: true },
    ]);
    const outcomes = result.trace.flatMap((event) => (event.type === 'tool' ? [event.outcome] : []));
    expect(outcomes).toEqual(['ok', 'ok', 'ok', 'skipped', 'skipped']);
    expect(result.trace.at(-2)).toMatchObject({ callId: 'c5', durationMs: 0 });
  });
});

describe('1. limits stop the loop with a status', () => {
  it("stops after maxSteps model calls without running the last call's tools", async () => {
    const time = createFakeTime();
    const { tools, runs } = setupTools(time);
    const model = scriptedModel([
      callTools([toolCall('c1', 'search_documents', { query: 'qdrant' })]),
      callTools([toolCall('c2', 'search_documents', { query: 'qdrant again' })]),
      reply('never reached'),
    ]);
    const limits = { ...LIMITS, maxSteps: 2 };
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools, { limits })));
    expect(result).toMatchObject({ status: 'max-steps', answer: undefined, steps: 2 });
    expect(model.requests).toHaveLength(2);
    expect(runs).toHaveLength(1);
    expect(result.messages.at(-1)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'c2' }] });
    expect(result.trace.map((event) => event.type)).toEqual(['model', 'tool', 'model']);
  });

  it('stops when the tokens used reach maxTokens, but keeps a final answer that arrives over budget', async () => {
    const time = createFakeTime();
    const { tools, runs } = setupTools(time);
    const search = (id: string) => callTools([toolCall(id, 'search_documents', { query: id })]);
    const model = scriptedModel([search('c1'), search('c2'), search('c3'), reply('never reached')]);
    const limits = { ...LIMITS, maxTokens: 250 }; // each turn uses 100 + 20 tokens
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools, { limits })));
    expect(result).toMatchObject({ status: 'token-budget', answer: undefined, steps: 3 });
    expect(result.usage).toEqual({ inputTokens: 300, outputTokens: 60 });
    expect(runs).toHaveLength(2);

    const late = scriptedModel([reply('Restart Qdrant.', { inputTokens: 120, outputTokens: 30 })]);
    const overBudget = await time.run(
      runAgent(TASK, optionsFor(time, late, tools, { limits: { ...LIMITS, maxTokens: 100 } })),
    );
    expect(overBudget).toMatchObject({ status: 'completed', answer: 'Restart Qdrant.' });
  });

  it('stops at the deadline during a model call, even when the model ignores its signal', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([() => new Promise<ModelTurn>(() => undefined)]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(result).toMatchObject({ status: 'deadline', answer: undefined, steps: 1 });
    expect(time.now()).toBe(30_000);
    expect(model.requests[0]?.signal.aborted).toBe(true);
    expect(result.trace).toEqual([
      {
        type: 'model',
        step: 1,
        startedAt: 0,
        durationMs: 30_000,
        usage: undefined,
        toolCalls: [],
        error: expect.any(String) as unknown,
      },
    ]);
  });

  it('aborts tools in flight at the deadline and does not call the model again', async () => {
    const time = createFakeTime();
    const seen: AbortSignal[] = [];
    const model = scriptedModel([callTools([toolCall('c1', 'slow_tool', {})]), reply('never reached')]);
    const limits = { ...LIMITS, toolTimeoutMs: 50_000, deadlineMs: 10_000 };
    const result = await time.run(runAgent(TASK, optionsFor(time, model, [stuckTool(seen)], { limits })));
    expect(result).toMatchObject({ status: 'deadline', steps: 1 });
    expect(model.requests).toHaveLength(1);
    expect(seen[0]?.aborted).toBe(true);
    expect(result.trace[1]).toMatchObject({ outcome: 'aborted', durationMs: 10_000 });
  });

  it("stops with 'aborted' when the caller's signal aborts", async () => {
    const time = createFakeTime();
    const controller = new AbortController();
    const cancelling = defineTool({
      name: 'slow_tool',
      description: 'The user closes the page while this runs.',
      input: z.strictObject({}),
      run: () => {
        controller.abort();
        return new Promise<unknown>(() => undefined);
      },
    });
    const model = scriptedModel([callTools([toolCall('c1', 'slow_tool', {})]), reply('never reached')]);
    const result = await time.run(
      runAgent(TASK, optionsFor(time, model, [cancelling], { signal: controller.signal })),
    );
    expect(result).toMatchObject({ status: 'aborted', steps: 1 });
    expect(result.trace[1]).toMatchObject({ outcome: 'aborted' });
  });

  it('passes the signal to the model, which can stop early when it aborts', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([hang()]);
    const limits = { ...LIMITS, deadlineMs: 5_000 };
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools, { limits })));
    expect(result.status).toBe('deadline');
    expect(time.now()).toBe(5_000);
  });

  it("ends with 'model-error' and the message when the model call fails", async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const model = scriptedModel([
      () => {
        throw new Error('provider unavailable after 3 retries');
      },
    ]);
    const result = await time.run(runAgent(TASK, optionsFor(time, model, tools)));
    expect(result).toMatchObject({
      status: 'model-error',
      error: 'provider unavailable after 3 retries',
      answer: undefined,
      steps: 1,
    });
    expect(result.trace).toMatchObject([
      { type: 'model', error: 'provider unavailable after 3 retries', usage: undefined },
    ]);
  });

  it('rejects limits that are not positive integers before calling the model', async () => {
    const time = createFakeTime();
    const { tools } = setupTools(time);
    const bad: Partial<AgentLimits>[] = [
      { maxSteps: 0 },
      { maxToolCallsPerStep: 1.5 },
      { maxTokens: -1 },
      { toolTimeoutMs: Number.NaN },
      { deadlineMs: 0 },
    ];
    for (const override of bad) {
      const model = scriptedModel([reply('never reached')]);
      const limits = { ...LIMITS, ...override };
      const error = await rejection(() =>
        time.run(runAgent(TASK, optionsFor(time, model, tools, { limits }))),
      );
      expect(error, JSON.stringify(override)).toBeInstanceOf(RangeError);
      expect(model.requests).toHaveLength(0);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { collectText, parseSse, type SseEvent } from '#impl/6.1-llm/sse.ts';
import { StreamError, StreamInterruptedError } from './llm.ts';

const encoder = new TextEncoder();

async function* chunksOf(...parts: (string | Uint8Array)[]): AsyncGenerator<Uint8Array> {
  for (const part of parts) yield typeof part === 'string' ? encoder.encode(part) : part;
  await Promise.resolve();
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of iterable) items.push(item);
  return items;
}

const parse = (...parts: (string | Uint8Array)[]) => collect(parseSse(chunksOf(...parts)));
const message = (data: string, id = ''): SseEvent => ({ event: 'message', data, id });

async function* eventsOf(events: readonly SseEvent[], thenFail = false): AsyncGenerator<SseEvent> {
  for (const event of events) yield event;
  await Promise.resolve();
  if (thenFail) throw new Error('read past the terminal event');
}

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

// What an OpenAI-compatible Chat Completions stream sends (Ollama's /v1/chat/completions too).
const CHAT: SseEvent[] = [
  message(
    '{"id":"c1","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}',
  ),
  message('{"id":"c1","choices":[{"index":0,"delta":{"content":"Disk "},"finish_reason":null}]}'),
  message('{"id":"c1","choices":[{"index":0,"delta":{"content":"full."},"finish_reason":null}]}'),
  message('{"id":"c1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}'),
  message(
    '{"id":"c1","choices":[],"usage":{"prompt_tokens":42,"completion_tokens":3,"total_tokens":45,"prompt_tokens_details":{"cached_tokens":0}}}',
  ),
  message('[DONE]'),
];

const responses = (type: string, data: Record<string, unknown>): SseEvent => ({
  event: type,
  data: JSON.stringify({ type, ...data }),
  id: '',
});
const delta = (text: string) =>
  responses('response.output_text.delta', {
    item_id: 'msg_1',
    output_index: 0,
    content_index: 0,
    delta: text,
  });

// What the Responses API sends, trimmed to the fields that matter here.
const RESPONSES: SseEvent[] = [
  responses('response.created', { response: { id: 'resp_1', status: 'in_progress' } }),
  responses('response.in_progress', { response: { id: 'resp_1', status: 'in_progress' } }),
  delta('Disk '),
  delta('full.'),
  responses('response.output_text.done', { text: 'Disk full.' }),
  responses('response.completed', {
    response: {
      id: 'resp_1',
      status: 'completed',
      usage: {
        input_tokens: 1_200,
        input_tokens_details: { cached_tokens: 1_024, cache_write_tokens: 0 },
        output_tokens: 3,
        output_tokens_details: { reasoning_tokens: 0 },
        total_tokens: 1_203,
      },
    },
  }),
];

describe('2. parsing server-sent events', () => {
  it('dispatches one event per empty line, with its name, data and id', async () => {
    expect(await parse('event: delta\nid: 7\ndata: hello\n\ndata: second\n\n')).toEqual([
      { event: 'delta', data: 'hello', id: '7' },
      { event: 'message', data: 'second', id: '7' },
    ]);
  });

  it('joins multi-line data with \\n', async () => {
    expect(await parse('data: line one\ndata: line two\n\n')).toEqual([message('line one\nline two')]);
  });

  it('accepts CRLF, LF and CR line endings, even a CRLF split across chunks', async () => {
    const events = await parse('data: a\r', '\ndata: b\r\n\r', '\n', 'data: c\r\rdata: d\n\n');
    expect(events.map((event) => event.data)).toEqual(['a\nb', 'c', 'd']);
  });

  it('ignores comments, retry and unknown fields', async () => {
    expect(await parse(': keep-alive\nretry: 3000\nfoo: bar\ndata: x\n\n: ping\n\n')).toEqual([message('x')]);
  });

  it('removes exactly one space after the colon, and reads a bare field name as an empty value', async () => {
    const events = await parse('data:no-space\n\ndata:  two spaces\n\ndata\n\n');
    expect(events.map((event) => event.data)).toEqual(['no-space', ' two spaces', '']);
  });

  it('dispatches nothing for an event without data, and resets its name', async () => {
    expect(await parse('event: ping\n\nid: 9\n\ndata: real\n\n')).toEqual([message('real', '9')]);
  });

  it('keeps the last event id across events and ignores an id containing NULL', async () => {
    const events = await parse('id: 1\ndata: a\n\ndata: b\n\nid: bad\u0000id\ndata: c\n\nid\ndata: d\n\n');
    expect(events.map((event) => event.id)).toEqual(['1', '1', '1', '']);
  });

  it('gives the same events when the bytes arrive one at a time', async () => {
    const text =
      'event: response.output_text.delta\r\ndata: {"delta":"Disk "}\r\n\r\n' +
      ': keep-alive\n\nevent: response.output_text.delta\ndata: {"delta":"full."}\n\n';
    const bytes = encoder.encode(text);
    const oneByOne = Array.from(bytes, (byte) => Uint8Array.of(byte));
    const expected = [
      { event: 'response.output_text.delta', data: '{"delta":"Disk "}', id: '' },
      { event: 'response.output_text.delta', data: '{"delta":"full."}', id: '' },
    ];
    expect(await parse(text)).toEqual(expected);
    expect(await parse(...oneByOne)).toEqual(expected);
  });

  it('decodes a multi-byte character split across chunks', async () => {
    const bytes = encoder.encode('data: 20 € café ☕ 🙂\n\n');
    const euro = bytes.indexOf(0xe2); // first of the 3 bytes of €
    const smile = bytes.indexOf(0xf0); // first of the 4 bytes of 🙂
    const parts = [bytes.slice(0, euro + 1), bytes.slice(euro + 1, smile + 2), bytes.slice(smile + 2)];
    expect(await parse(...parts)).toEqual([message('20 € café ☕ 🙂')]);
  });

  it('strips a leading byte order mark', async () => {
    expect(await parse('\uFEFFdata: first\n\n')).toEqual([message('first')]);
  });

  it('discards an event the stream cut off before its empty line', async () => {
    expect(await parse('data: complete\n\n', 'data: cut off\n')).toEqual([message('complete')]);
  });
});

describe('2. assembling the answer', () => {
  it('assembles a Chat Completions stream until [DONE], with its usage', async () => {
    expect(await collectText(eventsOf(CHAT))).toEqual({
      text: 'Disk full.',
      status: 'completed',
      incompleteReason: undefined,
      usage: { inputTokens: 42, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 3 },
    });
  });

  it('assembles a Responses API stream until response.completed, with cached tokens', async () => {
    expect(await collectText(eventsOf(RESPONSES))).toEqual({
      text: 'Disk full.',
      status: 'completed',
      incompleteReason: undefined,
      usage: { inputTokens: 1_200, cachedInputTokens: 1_024, cacheWriteTokens: 0, outputTokens: 3 },
    });
  });

  it('passes each text piece to onDelta as it arrives', async () => {
    for (const stream of [CHAT, RESPONSES]) {
      const pieces: string[] = [];
      await collectText(eventsOf(stream), (piece) => pieces.push(piece));
      expect(pieces).toEqual(['Disk ', 'full.']);
    }
  });

  it('returns at the terminal event without reading further', async () => {
    await expect(collectText(eventsOf(CHAT, true))).resolves.toMatchObject({ text: 'Disk full.' });
    await expect(collectText(eventsOf(RESPONSES, true))).resolves.toMatchObject({ text: 'Disk full.' });
  });

  it('reports an answer cut at the output limit as incomplete', async () => {
    const responsesCut = [
      delta('The root cause was'),
      responses('response.incomplete', {
        response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, usage: null },
      }),
    ];
    expect(await collectText(eventsOf(responsesCut))).toEqual({
      text: 'The root cause was',
      status: 'incomplete',
      incompleteReason: 'max_output_tokens',
      usage: undefined,
    });

    const chatCut = [
      message('{"choices":[{"index":0,"delta":{"content":"The root cause was"},"finish_reason":"length"}]}'),
      message('[DONE]'),
    ];
    expect(await collectText(eventsOf(chatCut))).toMatchObject({
      status: 'incomplete',
      incompleteReason: 'length',
    });
  });

  it('throws StreamInterruptedError with the partial text when the stream just stops', async () => {
    for (const stream of [CHAT.slice(0, 2), RESPONSES.slice(0, 3)]) {
      const error = await rejection(collectText(eventsOf(stream)));
      expect(error).toBeInstanceOf(StreamInterruptedError);
      expect(error).toMatchObject({ partialText: 'Disk ' });
    }
  });

  it('turns error events into a StreamError with the provider code', async () => {
    const failures: [SseEvent[], string][] = [
      [
        [delta('Disk '), responses('error', { code: 'server_error', message: 'The server had an error' })],
        'server_error',
      ],
      [
        [
          delta('Disk '),
          responses('response.failed', {
            response: { status: 'failed', error: { code: 'rate_limit_exceeded', message: 'Slow down' } },
          }),
        ],
        'rate_limit_exceeded',
      ],
      [[CHAT[1] ?? message('{}'), message('{"error":{"message":"model overloaded"}}')], 'error'],
    ];
    for (const [stream, code] of failures) {
      const error = await rejection(collectText(eventsOf(stream)));
      expect(error).toBeInstanceOf(StreamError);
      expect(error).toMatchObject({ code });
    }
  });

  it('rejects data that is not JSON', async () => {
    const error = await rejection(collectText(eventsOf([message('{"choices": [')])));
    expect(error).toBeInstanceOf(StreamError);
    expect(error).toMatchObject({ code: 'invalid_json' });
  });
});

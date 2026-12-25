/** Reference solution for lab 6.1, exercise 2. */
import { z } from 'zod';
import { StreamError, StreamInterruptedError, type Usage } from '../../exercises/6.1-llm/llm.ts';

export interface SseEvent {
  readonly event: string;
  readonly data: string;
  readonly id: string;
}

export interface StreamResult {
  readonly text: string;
  readonly status: 'completed' | 'incomplete';
  readonly incompleteReason: string | undefined;
  readonly usage: Usage | undefined;
}

export async function* parseSse(
  chunks: AsyncIterable<Uint8Array>,
): AsyncGenerator<SseEvent, void, undefined> {
  // One decoder for the whole stream: with { stream: true } it keeps the first bytes of a
  // character split across chunks until the rest arrives. It also strips a leading BOM.
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let data = '';
  let name = '';
  let lastId = '';

  const handleLine = (line: string): SseEvent | undefined => {
    if (line === '') {
      const hasData = data !== '';
      const event = { event: name === '' ? 'message' : name, data: data.slice(0, -1), id: lastId };
      data = '';
      name = '';
      return hasData ? event : undefined;
    }
    if (line.startsWith(':')) return undefined; // a comment, often a keep-alive
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') data += `${value}\n`;
    else if (field === 'event') name = value;
    else if (field === 'id' && !value.includes('\u0000')) lastId = value;
    return undefined;
  };

  // Yields the events of every complete line in the buffer. A CR at the very end might be the
  // first half of a CRLF whose LF is in the next chunk, so it waits unless the stream is over.
  function* drain(final: boolean): Generator<SseEvent, void, undefined> {
    let start = 0;
    let index = 0;
    while (index < buffer.length) {
      const char = buffer[index];
      if (char !== '\n' && char !== '\r') {
        index += 1;
        continue;
      }
      if (char === '\r' && index === buffer.length - 1 && !final) break;
      const event = handleLine(buffer.slice(start, index));
      if (event !== undefined) yield event;
      index += char === '\r' && buffer[index + 1] === '\n' ? 2 : 1;
      start = index;
    }
    buffer = buffer.slice(start);
  }

  for await (const chunk of chunks) {
    buffer += decoder.decode(chunk, { stream: true });
    yield* drain(false);
  }
  buffer += decoder.decode();
  yield* drain(true);
  // Whatever is left has no line ending, and an event without its empty line is discarded.
}

const ChatChunk = z.object({
  choices: z
    .array(
      z.object({
        delta: z.object({ content: z.string().nullish() }).nullish(),
        finish_reason: z.string().nullish(),
      }),
    )
    .nullish(),
  usage: z
    .object({
      prompt_tokens: z.number(),
      completion_tokens: z.number(),
      prompt_tokens_details: z.object({ cached_tokens: z.number().nullish() }).nullish(),
    })
    .nullish(),
  error: z.object({ code: z.string().nullish(), message: z.string() }).nullish(),
});

const ResponsesUsage = z.object({
  input_tokens: z.number(),
  output_tokens: z.number(),
  input_tokens_details: z
    .object({ cached_tokens: z.number().nullish(), cache_write_tokens: z.number().nullish() })
    .nullish(),
});

const TextDelta = z.object({ delta: z.string() });
const Finished = z.object({
  response: z.object({
    usage: ResponsesUsage.nullish(),
    incomplete_details: z.object({ reason: z.string() }).nullish(),
  }),
});
const Failed = z.object({
  response: z.object({ error: z.object({ code: z.string(), message: z.string() }) }),
});
const ErrorEvent = z.object({ code: z.string().nullish(), message: z.string() });

/** Provider data is untrusted input: parse it, then check its shape. */
function parse<T>(schema: z.ZodType<T>, event: SseEvent): T {
  let json: unknown;
  try {
    json = JSON.parse(event.data);
  } catch {
    throw new StreamError('invalid_json', `The ${event.event} event's data isn't JSON`);
  }
  const result = schema.safeParse(json);
  if (!result.success)
    throw new StreamError('invalid_event', `Unexpected ${event.event} event: ${result.error.message}`);
  return result.data;
}

export async function collectText(
  events: AsyncIterable<SseEvent>,
  onDelta?: (text: string) => void,
): Promise<StreamResult> {
  let text = '';
  let usage: Usage | undefined;
  let cutAtLength = false;

  const append = (piece: string | null | undefined) => {
    if (piece === undefined || piece === null || piece === '') return;
    text += piece;
    onDelta?.(piece);
  };
  const result = (status: StreamResult['status'], incompleteReason: string | undefined): StreamResult => ({
    text,
    status,
    incompleteReason,
    usage,
  });

  for await (const event of events) {
    if (event.event === 'message') {
      // Chat Completions format: data-only events, terminated by a literal [DONE].
      if (event.data === '[DONE]')
        return cutAtLength ? result('incomplete', 'length') : result('completed', undefined);
      const chunk = parse(ChatChunk, event);
      if (chunk.error) throw new StreamError(chunk.error.code ?? 'error', chunk.error.message);
      const choice = chunk.choices?.[0];
      append(choice?.delta?.content);
      if (choice?.finish_reason === 'length') cutAtLength = true;
      if (chunk.usage) {
        usage = {
          inputTokens: chunk.usage.prompt_tokens,
          cachedInputTokens: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0,
          cacheWriteTokens: 0,
          outputTokens: chunk.usage.completion_tokens,
        };
      }
      continue;
    }

    // Responses API format: the event name is the event type.
    switch (event.event) {
      case 'response.output_text.delta':
        append(parse(TextDelta, event).delta);
        break;
      case 'response.completed':
      case 'response.incomplete': {
        const { response } = parse(Finished, event);
        if (response.usage) {
          usage = {
            inputTokens: response.usage.input_tokens,
            cachedInputTokens: response.usage.input_tokens_details?.cached_tokens ?? 0,
            cacheWriteTokens: response.usage.input_tokens_details?.cache_write_tokens ?? 0,
            outputTokens: response.usage.output_tokens,
          };
        }
        // Returning closes the iterator: nothing after the terminal event is read.
        return event.event === 'response.completed'
          ? result('completed', undefined)
          : result('incomplete', response.incomplete_details?.reason ?? 'unknown');
      }
      case 'response.failed': {
        const { error } = parse(Failed, event).response;
        throw new StreamError(error.code, error.message);
      }
      case 'error': {
        const error = parse(ErrorEvent, event);
        throw new StreamError(error.code ?? 'error', error.message);
      }
      default:
        break; // response.created, response.output_text.done, ...: nothing to assemble
    }
  }
  // No terminal event: the connection dropped or a proxy cut it. The text is not an answer.
  throw new StreamInterruptedError(text);
}

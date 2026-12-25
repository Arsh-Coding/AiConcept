/**
 * Exercise 2 (checkpoint 6.1): read a streamed LLM answer from server-sent events.
 *
 * Streaming shows the first words in under a second instead of after the whole answer. The bytes
 * arrive in network chunks that ignore line boundaries and can even split a multi-byte UTF-8
 * character, so a parser that splits each chunk on "\n" garbles text and drops events. And a
 * stream can stop early (a dropped connection, a proxy timeout) without any error: unless you
 * check for the terminal event, a cut-off answer looks complete.
 *
 * TODO: implement both functions.
 *
 * - `parseSse(chunks)` yields the events of a `text/event-stream` body, per the HTML standard:
 *   - Decode UTF-8 across chunk boundaries (a TextDecoder with `stream: true`); strip one leading
 *     byte order mark.
 *   - Lines end with CRLF, LF or CR, including a CRLF split across two chunks.
 *   - A line starting with ':' is a comment. Otherwise the field name is the text before the first
 *     ':' and the value is the rest, minus one leading space if there is one; a line without ':'
 *     is a field with an empty value.
 *   - `data` appends its value plus '\n' to the data buffer; `event` sets the event name; `id`
 *     sets the last event ID (ignored if it contains U+0000). Other fields, `retry` included, are
 *     ignored.
 *   - An empty line dispatches the event: nothing if the data buffer is empty; otherwise
 *     `{ event: name or 'message', data: buffer without its final '\n', id: last event ID }`.
 *     Then the data buffer and the event name reset; the last event ID persists.
 *   - At the end of the stream, an event without its final empty line is discarded.
 *
 * - `collectText(events, onDelta?)` assembles the answer from either wire format and calls
 *   `onDelta` with each text piece as it arrives:
 *   - Events named 'message' are Chat Completions chunks (OpenAI-compatible servers such as
 *     Ollama's /v1/chat/completions). Data `[DONE]` ends the stream. Otherwise the data is JSON:
 *     `choices[0].delta.content` (a string) is text; `choices[0].finish_reason: 'length'` makes the
 *     result incomplete with reason 'length'; `usage` ({ prompt_tokens, completion_tokens,
 *     prompt_tokens_details?.cached_tokens }) is the usage; an `error` object ({ code?, message })
 *     throws StreamError(code ?? 'error', message).
 *   - Any other event name is a Responses API event type, with JSON data.
 *     `response.output_text.delta`: `delta` is text. `response.completed` and
 *     `response.incomplete` end the stream; usage comes from `response.usage` ({ input_tokens,
 *     input_tokens_details: { cached_tokens, cache_write_tokens? }, output_tokens }) and an
 *     incomplete response's reason from `response.incomplete_details.reason`.
 *     `response.failed` throws StreamError(response.error.code, response.error.message); `error`
 *     throws StreamError(code, message) from the data. Other `response.*` events are ignored.
 *   - Data that isn't valid JSON throws StreamError('invalid_json', ...); a Responses event
 *     without the fields above throws StreamError('invalid_event', ...).
 *   - Return as soon as the terminal event arrives, without reading further. If the events end
 *     first, throw StreamInterruptedError with the text received so far.
 *
 * Docs: https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation,
 * https://developers.openai.com/api/docs/guides/streaming-responses,
 * https://developers.openai.com/api/reference/resources/responses/streaming-events,
 * https://nodejs.org/api/util.html#class-utiltextdecoder
 */
import { todo } from '../../todo.ts';
import type { Usage } from './llm.ts';

export interface SseEvent {
  /** The `event` field, or 'message' when the event had none. */
  readonly event: string;
  /** The `data` lines joined with '\n'. */
  readonly data: string;
  /** The last `id` seen in the stream so far, '' before the first. */
  readonly id: string;
}

export interface StreamResult {
  readonly text: string;
  /** 'incomplete' when the provider stopped early, e.g. at the output token limit. */
  readonly status: 'completed' | 'incomplete';
  /** Why the answer is incomplete ('max_output_tokens', 'length', ...); undefined when completed. */
  readonly incompleteReason: string | undefined;
  /** Usage from the final events, if the stream reported it. */
  readonly usage: Usage | undefined;
}

export function parseSse(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<SseEvent, void, undefined> {
  return todo('6.1', 'parseSse', chunks);
}

export function collectText(
  events: AsyncIterable<SseEvent>,
  onDelta?: (text: string) => void,
): Promise<StreamResult> {
  return todo('6.1', 'collectText', events, onDelta);
}

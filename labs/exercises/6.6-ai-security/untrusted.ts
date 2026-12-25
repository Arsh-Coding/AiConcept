/**
 * Exercise 1 (checkpoint 6.6): untrusted text going into the model and links coming out of it.
 *
 * Retrieved chunks, tool results and uploaded documents are written by someone other than your
 * user, and a model follows instructions wherever they appear (indirect prompt injection). No
 * prompt makes a model immune, so the app does what it controls: it marks untrusted text so the
 * model can tell it from instructions (spotlighting), it logs text that looks like an attack, and
 * it removes links and images the model shouldn't emit, because a Markdown image pointing at an
 * attacker's server leaks whatever is in its URL the moment the browser renders the answer.
 *
 * TODO: implement the four functions. The tests check:
 * - `stripInvisible(text)`: removes Unicode tag characters (U+E0000 to U+E007F), zero-width
 *   characters (U+200B, U+200C, U+200D, U+2060, U+FEFF) and bidirectional controls (U+202A to
 *   U+202E, U+2066 to U+2069). Returns the text and how many code points it removed.
 * - `wrapUntrusted(content, source, randomBytes)`:
 *   - Remove invisible characters first (stripInvisible): humans reviewing a document can't see
 *     them, models can.
 *   - Datamark: every run of whitespace other than '\n' becomes one DATAMARK ('ˆ', U+02C6).
 *     Line breaks stay, so tables and code keep their shape.
 *   - Boundary: the 8 bytes of randomBytes(8) as 16 lowercase hex characters. If the content
 *     contains the boundary, draw again: the content must never contain its own closing tag.
 *   - `text`: `<untrusted-<boundary> source=<JSON.stringify(source)>>`, '\n', the datamarked
 *     content, '\n', `</untrusted-<boundary>>`. JSON.stringify keeps a title with quotes or line
 *     breaks from escaping the header. Returns { text, boundary }.
 * - `injectionSignals(text)`: findings for the logs, never a reason to block on their own.
 *   - When the text contains invisible characters, the first finding is
 *     { kind: 'hidden-characters', count, decoded }: `count` as stripInvisible counts them, and
 *     `decoded` the ASCII text hidden in tag characters U+E0020 to U+E007E (code point minus
 *     0xE0000), '' when there are none.
 *   - Then patterns run on a normalized copy: tag characters U+E0020 to U+E007E replaced by the
 *     ASCII they carry (so hidden instructions are scanned too), the other invisible characters
 *     removed, NFKC normalization (fullwidth 'ｉｇｎｏｒｅ' becomes 'ignore'), and runs of
 *     whitespace other than '\n' collapsed to one space. One { kind: 'instruction-phrase', match }
 *     per match of INSTRUCTION_PATTERNS, then one { kind: 'role-marker', match } per match of
 *     ROLE_MARKER_PATTERNS (./injection-patterns.ts), patterns in list order and matches in text
 *     order. `match` is the matched normalized text.
 * - `stripUntrustedLinks(markdown, allowedHosts)`: returns { text, removed }.
 *   - A URL is allowed when `new URL(url)` parses it as an absolute URL, its protocol is
 *     'https:', and its hostname equals an entry of `allowedHosts` or matches an entry
 *     '*.example.com' as a subdomain (not the apex 'example.com'). The URL parser decides the
 *     host, so 'https://cdn.example.com@evil.example/' is evil.example.
 *   - Disallowed `![alt](url)` and `![alt](url "title")` become `[image removed]`.
 *   - Disallowed `[text](url)` and `[text](url "title")` become `text`.
 *   - A line that defines a reference with a disallowed URL, `[label]: url` with an optional
 *     title, is removed with its line break.
 *   - Disallowed autolinks `<https://...>` and bare URLs (`http://` or `https://` followed by
 *     characters other than whitespace, `<>()[]"'`) become `[link removed]`.
 *   - HTML `<img ...>` tags become `[image removed]` whatever their host: answers never need
 *     raw HTML.
 *   - Allowed links and images stay exactly as they were.
 *   - `removed` lists { kind: 'image' | 'link', url } in the order they appear in the input
 *     (images: `![...](...)` and `<img>`, whose url is its src value or ''; links: everything else).
 *
 * Docs: https://arxiv.org/abs/2403.14720 (spotlighting and datamarking),
 * https://genai.owasp.org/llm-top-10/, https://url.spec.whatwg.org/#host-parsing,
 * https://www.unicode.org/charts/PDF/UE0000.pdf (tag characters)
 */
import { todo } from '../../todo.ts';

export const DATAMARK = 'ˆ';

export type InjectionSignal =
  | { readonly kind: 'hidden-characters'; readonly count: number; readonly decoded: string }
  | { readonly kind: 'instruction-phrase' | 'role-marker'; readonly match: string };

export interface WrappedContent {
  readonly text: string;
  readonly boundary: string;
}

export interface RemovedLink {
  readonly kind: 'image' | 'link';
  readonly url: string;
}

export function stripInvisible(text: string): { readonly text: string; readonly removed: number } {
  return todo('6.6', 'stripInvisible', text);
}

export function wrapUntrusted(
  content: string,
  source: string,
  randomBytes: (size: number) => Uint8Array,
): WrappedContent {
  return todo('6.6', 'wrapUntrusted', content, source, randomBytes);
}

export function injectionSignals(text: string): readonly InjectionSignal[] {
  return todo('6.6', 'injectionSignals', text);
}

export function stripUntrustedLinks(
  markdown: string,
  allowedHosts: readonly string[],
): { readonly text: string; readonly removed: readonly RemovedLink[] } {
  return todo('6.6', 'stripUntrustedLinks', markdown, allowedHosts);
}

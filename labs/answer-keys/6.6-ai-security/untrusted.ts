/** Reference solution for lab 6.6, exercise 1. */
import {
  INSTRUCTION_PATTERNS,
  ROLE_MARKER_PATTERNS,
} from '../../exercises/6.6-ai-security/injection-patterns.ts';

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

// Tag characters, zero-width characters and bidirectional controls. The `u` flag makes the
// astral range (tag characters are two UTF-16 units each) one character class entry.
const INVISIBLE = /[\u{E0000}-\u{E007F}\u200B-\u200D\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/gu;
const IS_INVISIBLE = /^[\u{E0000}-\u{E007F}\u200B-\u200D\u2060\uFEFF\u202A-\u202E\u2066-\u2069]$/u;
const TAG_ASCII_FIRST = 0xe0020;
const TAG_ASCII_LAST = 0xe007e;

export function stripInvisible(text: string): { readonly text: string; readonly removed: number } {
  let removed = 0;
  const cleaned = text.replace(INVISIBLE, () => {
    removed += 1;
    return '';
  });
  return { text: cleaned, removed };
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export function wrapUntrusted(
  content: string,
  source: string,
  randomBytes: (size: number) => Uint8Array,
): WrappedContent {
  // Spotlighting by datamarking: the model is told that untrusted text has its words joined by
  // DATAMARK, so instructions inside it look like data. Line breaks stay for tables and code.
  const marked = stripInvisible(content).text.replace(/[^\S\n]+/g, DATAMARK);
  for (let draw = 0; draw < 16; draw += 1) {
    const boundary = hex(randomBytes(8));
    // A document that contains the closing tag could end the block early and write "outside" it.
    if (marked.includes(boundary)) continue;
    const header = `<untrusted-${boundary} source=${JSON.stringify(source)}>`;
    return { text: `${header}\n${marked}\n</untrusted-${boundary}>`, boundary };
  }
  throw new Error('could not draw a boundary that the content does not contain');
}

/** Hidden ASCII decoded, other invisible characters dropped, NFKC, whitespace collapsed. */
function normalizeForScan(text: string): string {
  let out = '';
  for (const char of text) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (codePoint >= TAG_ASCII_FIRST && codePoint <= TAG_ASCII_LAST) {
      out += String.fromCodePoint(codePoint - 0xe0000);
    } else if (!IS_INVISIBLE.test(char)) {
      out += char;
    }
  }
  return out.normalize('NFKC').replace(/[^\S\n]+/g, ' ');
}

export function injectionSignals(text: string): readonly InjectionSignal[] {
  const signals: InjectionSignal[] = [];
  const { removed } = stripInvisible(text);
  if (removed > 0) {
    let decoded = '';
    for (const char of text) {
      const codePoint = char.codePointAt(0) ?? 0;
      if (codePoint >= TAG_ASCII_FIRST && codePoint <= TAG_ASCII_LAST)
        decoded += String.fromCodePoint(codePoint - 0xe0000);
    }
    signals.push({ kind: 'hidden-characters', count: removed, decoded });
  }
  const normalized = normalizeForScan(text);
  // matchAll copies each global RegExp, so the shared patterns' lastIndex never leaks between calls.
  for (const pattern of INSTRUCTION_PATTERNS) {
    for (const match of normalized.matchAll(pattern))
      signals.push({ kind: 'instruction-phrase', match: match[0] });
  }
  for (const pattern of ROLE_MARKER_PATTERNS) {
    for (const match of normalized.matchAll(pattern)) signals.push({ kind: 'role-marker', match: match[0] });
  }
  return signals;
}

function isAllowed(url: string, allowedHosts: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url); // no base: relative URLs throw, so they're never allowed
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname; // the parser's answer, after userinfo, case and IDNA handling
  return allowedHosts.some((entry) => {
    const wanted = entry.toLowerCase();
    return wanted.startsWith('*.') ? host.endsWith(wanted.slice(1)) : host === wanted;
  });
}

// One pass with alternatives, so every URL is handled once and `removed` keeps input order.
const TOKEN = new RegExp(
  [
    // A reference definition on its own line: [label]: url "title"
    String.raw`^[^\S\n]*\[[^\]\n]+\]:[^\S\n]*<?(?<refUrl>[^\s>]+)>?(?:[^\S\n]+(?:"[^"\n]*"|'[^'\n]*'))?[^\S\n]*(?:\n|$)`,
    // An inline image or link: ![alt](url "title") or [text](url)
    String.raw`(?<bang>!?)\[(?<label>[^\]\n]*)\]\([^\S\n]*<?(?<inlineUrl>[^\s)>]*)>?(?:[^\S\n]+"[^"\n]*")?[^\S\n]*\)`,
    // An autolink: <https://...>
    String.raw`<(?<autoUrl>https?:\/\/[^\s>]+)>`,
    // Raw HTML images
    String.raw`(?<img><img\b[^>]*>)`,
    // A bare URL
    String.raw`(?<bareUrl>https?:\/\/[^\s<>()\[\]"']+)`,
  ].join('|'),
  'gim',
);

const IMG_SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

export function stripUntrustedLinks(
  markdown: string,
  allowedHosts: readonly string[],
): { readonly text: string; readonly removed: readonly RemovedLink[] } {
  const removed: RemovedLink[] = [];
  let text = '';
  let last = 0;
  for (const match of markdown.matchAll(TOKEN)) {
    const groups = match.groups ?? {};
    const original = match[0];
    let replacement = original;
    const refUrl = groups['refUrl'];
    const inlineUrl = groups['inlineUrl'];
    const autoUrl = groups['autoUrl'];
    const bareUrl = groups['bareUrl'];
    if (groups['img'] !== undefined) {
      const src = IMG_SRC.exec(original);
      removed.push({ kind: 'image', url: src?.[1] ?? src?.[2] ?? src?.[3] ?? '' });
      replacement = '[image removed]';
    } else if (refUrl !== undefined) {
      if (!isAllowed(refUrl, allowedHosts)) {
        removed.push({ kind: 'link', url: refUrl });
        replacement = '';
      }
    } else if (inlineUrl !== undefined) {
      if (!isAllowed(inlineUrl, allowedHosts)) {
        const image = groups['bang'] === '!';
        removed.push({ kind: image ? 'image' : 'link', url: inlineUrl });
        // An image loads by itself; a link at least needs a click, so its words can stay.
        replacement = image ? '[image removed]' : (groups['label'] ?? '');
      }
    } else {
      const url = autoUrl ?? bareUrl ?? '';
      if (!isAllowed(url, allowedHosts)) {
        removed.push({ kind: 'link', url });
        replacement = '[link removed]';
      }
    }
    text += markdown.slice(last, match.index) + replacement;
    last = match.index + original.length;
  }
  return { text: text + markdown.slice(last), removed };
}

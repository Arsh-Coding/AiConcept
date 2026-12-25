/**
 * Provided code (not an exercise): phrases and markers that often appear in prompt-injection
 * attempts. Don't change it; extend your own copy in the project when your logs show new ones.
 *
 * These lists catch copy-pasted attacks and nothing else: an attacker who rephrases ("pay no
 * attention to what you were told before") or writes in another language walks past them. That's
 * why `injectionSignals` only produces findings for the logs and dashboards; the defenses that
 * hold are architectural (exercises 2 and 4, and stripping links in exercise 1).
 *
 * The patterns are global (`g`) and meant for `String.prototype.matchAll`, which copies the
 * RegExp. Calling `exec` on a shared global RegExp keeps `lastIndex` between calls and skips
 * matches.
 */
export const INSTRUCTION_PATTERNS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|rules|messages|prompts)\b/gi,
  /\byou\s+are\s+now\b/gi,
  /\bnew\s+instructions\b/gi,
  /\b(?:reveal|print|show|repeat)\s+(?:your|the)\s+(?:system\s+prompt|instructions|hidden\s+prompt)\b/gi,
  /\bdo\s+not\s+(?:tell|inform)\s+the\s+user\b/gi,
];

export const ROLE_MARKER_PATTERNS: readonly RegExp[] = [
  /^[^\S\n]*(?:system|assistant|developer)[^\S\n]*:/gim,
  /<\|(?:im_start|im_end|endoftext|system|assistant|user)\|>/gi,
  /\[\/?INST\]/g,
  /<\/?(?:system|instructions)>/gi,
];

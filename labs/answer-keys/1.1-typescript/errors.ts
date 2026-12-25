/** Reference solution for lab 1.1, exercise 6. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return 'Unknown error';
}

export function isErrnoException(error: unknown): error is NodeJS.ErrnoException & { code: string } {
  return error instanceof Error && 'code' in error && typeof error.code === 'string';
}

const MAX_CHAIN = 10;

export function causeChain(error: unknown): string[] {
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== undefined && current !== null && messages.length < MAX_CHAIN && !seen.has(current)) {
    seen.add(current);
    messages.push(errorMessage(current));
    current = typeof current === 'object' && 'cause' in current ? current.cause : undefined;
  }
  return messages;
}

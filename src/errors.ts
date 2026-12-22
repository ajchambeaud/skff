/** An error caused by user input. The CLI prints its message without a stack trace. */
export class SkffError extends Error {
  override name = 'SkffError';
}

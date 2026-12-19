/** Помилка, текст якої можна показати користувачу як є. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}

export function userMessage(err: unknown, fallback: string): string {
  return err instanceof UserError ? err.message : fallback;
}

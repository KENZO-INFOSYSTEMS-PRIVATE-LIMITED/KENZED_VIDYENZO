export class Fail extends Error {
  constructor(
    public readonly status: number,
    msg: string,
  ) {
    super(msg);
  }
}

export function fail(msg: string, status = 400): never {
  throw new Fail(status, msg);
}

export function friendly(e: unknown): { status: number; message: string } {
  if (e instanceof Fail) return { status: e.status, message: e.message };
  const msg = e instanceof Error ? e.message : String(e);
  if (/UNIQUE constraint failed/.test(msg)) {
    const cols = msg
      .split(': ')[1]
      .split(', ')
      .map(c => c.split('.')[1].replace(/_id$/, '').replace(/_/g, ' '));
    return { status: 409, message: `There is already a record with this ${cols.join(' and ')}.` };
  }
  if (/FOREIGN KEY constraint failed/.test(msg)) {
    return { status: 409, message: 'Other records use this one, so it cannot be deleted.' };
  }
  console.error(e);
  return { status: 500, message: 'Something went wrong on the server. Please try again.' };
}


class Fail extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

const fail = (msg: string, status = 400): never => {
  throw new Fail(status, msg);
};

function friendly(e: any) {
  if (e instanceof Fail) return { status: e.status, message: e.message };
  if (/UNIQUE constraint failed/.test(e.message)) {
    const cols = e.message.split(': ')[1].split(', ').map(c => c.split('.')[1].replace(/_id$/, '').replace(/_/g, ' '));
    return { status: 409, message: `There is already a record with this ${cols.join(' and ')}.` };
  }
  if (/FOREIGN KEY constraint failed/.test(e.message)) {
    return { status: 409, message: 'Other records use this one, so it cannot be deleted.' };
  }
  console.error(e);
  return { status: 500, message: 'Something went wrong on the server. Please try again.' };
}

export { Fail, fail, friendly };

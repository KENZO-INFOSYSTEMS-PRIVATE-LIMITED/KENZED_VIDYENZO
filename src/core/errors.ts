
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
  if (e.code === '23505') {
    const cols = (/^Key \((.*?)\)=\(/.exec(e.detail || '')?.[1] || 'value').replace(/lower\((\w+)\)?/g, '$1').split(', ').map(c => c.replace(/_id$/, '').replace(/_/g, ' '));
    return { status: 409, message: `There is already a record with this ${cols.join(' and ')}.` };
  }
  if (e.code === '23503') {
    return { status: 409, message: 'Other records use this one, so it cannot be deleted.' };
  }
  // Text where a number belongs, a number that is too large, or characters that cannot be stored
  if (['22P02', '22003', '22021'].includes(e.code)) return { status: 400, message: 'That value is not valid.' };
  console.error(e);
  if (e.lost || e.code === '55P03') return { status: 503, message: 'The database is not answering right now. Please try again in a moment.' };
  return { status: 500, message: 'Something went wrong on the server. Please try again.' };
}

export { Fail, fail, friendly };

import type { OptionItem } from './types';

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export async function api<T = any>(
  path: string,
  { method = 'GET', body, raw }: { method?: string; body?: any; raw?: boolean } = {},
): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api/' + path, {
      method,
      headers: {
        'X-Vidyenzo': '1',
        ...(body && !raw ? { 'Content-Type': 'application/json' } : {}),
      },
      body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the server. Check your connection.');
  }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && onUnauthorized) {
    onUnauthorized();
    throw new Error('Your session has ended. Please sign in again.');
  }
  if (!r.ok) throw new Error(d.error || 'Something went wrong.');
  return d as T;
}

export const act = <T = any>(name: string, body: Record<string, any> = {}) =>
  api<T>('action/' + name, { method: 'POST', body });

const optCache = new Map<string, Promise<OptionItem[]>>();

export function fetchOptions(ref: string): Promise<OptionItem[]> {
  if (!optCache.has(ref)) {
    optCache.set(ref, api<OptionItem[]>('options/' + ref).catch(() => []));
  }
  return optCache.get(ref)!;
}

export function clearOptionsCache(ref?: string) {
  if (ref) optCache.delete(ref);
  else optCache.clear();
}

export function uploadFile(file: File, q: Record<string, string> = {}): Promise<{ id: number; name: string }> {
  if (file.size > 10 * 1024 * 1024) throw new Error('Files can be up to 10 MB.');
  return api('upload?' + new URLSearchParams({ name: file.name, ...q }), {
    method: 'POST',
    body: file,
    raw: true,
  });
}

export class ApiError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, status: number, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

type Query = Record<string, string | number | boolean | undefined>;

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/login')) {
      window.dispatchEvent(new Event('auth:unauthorized'));
    }
    const error = data.error ?? {};
    throw new ApiError(error.code ?? 'REQUEST_FAILED', error.message ?? 'Request failed', response.status, error.details);
  }
  return data as T;
}

export function queryString(query: Query): string {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value));
  });
  const result = params.toString();
  return result ? `?${result}` : '';
}

export const jsonBody = (value: unknown): RequestInit => ({ body: JSON.stringify(value) });
export const post = <T>(path: string, value: unknown) => api<T>(path, { method: 'POST', ...jsonBody(value) });
export const patch = <T>(path: string, value: unknown) => api<T>(path, { method: 'PATCH', ...jsonBody(value) });
export const put = <T>(path: string, value: unknown) => api<T>(path, { method: 'PUT', ...jsonBody(value) });
export const remove = <T>(path: string) => api<T>(path, { method: 'DELETE' });

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  fetchImpl?: typeof fetch;
  getCsrfToken: () => string | null;
  onUnauthorized: () => void;
}

export interface ApiInit {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createApiClient(options: ApiClientOptions) {
  return async function apiFetch<T = unknown>(path: string, init: ApiInit = {}): Promise<T> {
    const method = init.method ?? 'GET';
    const headers: Record<string, string> = { accept: 'application/json' };
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    if (MUTATING.has(method)) {
      const token = options.getCsrfToken();
      if (token) headers['x-csrf-token'] = token;
    }
    const doFetch = options.fetchImpl ?? fetch;
    const res = await doFetch(path, {
      method,
      headers,
      credentials: 'include',
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    });
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      if (res.status === 401) options.onUnauthorized();
      const err = (data as { error?: { code?: string; message?: string } } | undefined)?.error;
      throw new ApiError(err?.message ?? `Erreur ${res.status}`, res.status, err?.code);
    }
    return data as T;
  };
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = /(?:^|;\s*)arasaka_csrf=([^;]+)/.exec(document.cookie);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/** Client par défaut du navigateur : jeton CSRF lu dans le cookie, redirection vers /login sur 401. */
export const apiFetch = createApiClient({
  getCsrfToken: readCsrfCookie,
  onUnauthorized: () => {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
  },
});

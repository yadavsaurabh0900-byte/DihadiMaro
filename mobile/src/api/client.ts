const ACCESS_KEY = 'hadimart_access_token';
const REFRESH_KEY = 'hadimart_refresh_token';
const API_ORIGIN = ((import.meta as any).env?.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

export function setTokens(access: string, refresh: string): void {
  localStorage.setItem(ACCESS_KEY, access);
  localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export function getCached<T>(key: string, maxAgeMs = 15 * 60 * 1000): T | null {
  try {
    const raw = localStorage.getItem(`hm_cache_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && '__ts' in parsed && 'data' in parsed) {
      if (Date.now() - parsed.__ts > maxAgeMs) {
        localStorage.removeItem(`hm_cache_${key}`);
        return null;
      }
      return parsed.data as T;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

export function setCached<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`hm_cache_${key}`, JSON.stringify({ __ts: Date.now(), data: value }));
  } catch {
    // ignore storage quota errors
  }
}

export function invalidateAppCaches(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith('hm_cache_') && k !== 'hm_cache_me') {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function tryRefresh(): Promise<boolean> {
  const refresh = localStorage.getItem(REFRESH_KEY);
  if (!refresh) return false;
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    if (!res.ok) {
      clearTokens();
      return false;
    }
    const data = await res.json();
    setTokens(data.access_token, data.refresh_token);
    return true;
  } catch {
    return false;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string; retryOn401?: boolean; retriesLeft?: number } = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const {
    idempotencyKey,
    retryOn401 = true,
    retriesLeft = method === 'GET' ? 2 : 0,
    ...fetchOpts
  } = options;
  const headers = new Headers(fetchOpts.headers || {});
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
  if (fetchOpts.body && !(fetchOpts.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25000);

  let res: Response;
  try {
    res = await fetch(`${API_ORIGIN}/api/v1${path}`, { ...fetchOpts, headers, signal: controller.signal });
  } catch (err: any) {
    window.clearTimeout(timeoutId);
    if (retriesLeft > 0) {
      await new Promise((r) => setTimeout(r, 550));
      return apiFetch<T>(path, { ...options, retriesLeft: retriesLeft - 1 });
    }
    const isTimeout = err?.name === 'AbortError';
    const target = API_ORIGIN || window.location.origin;
    throw new ApiError(
      0,
      isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
      isTimeout
        ? `Request timed out reaching ${target}/api/v1${path}.`
        : `Network error reaching ${target}: ${err?.message || 'Failed to fetch'}`,
    );
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (res.status >= 502 && res.status <= 504 && retriesLeft > 0) {
    await new Promise((r) => setTimeout(r, 550));
    return apiFetch<T>(path, { ...options, retriesLeft: retriesLeft - 1 });
  }

  if (res.status === 401 && retryOn401 && localStorage.getItem(REFRESH_KEY)) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, retryOn401: false });
    }
  }

  let json: any = null;
  const text = await res.text();
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const errObj = json?.error || json?.detail?.error;
    const message =
      errObj?.message ||
      (Array.isArray(json?.detail) ? json.detail[0]?.msg : undefined) ||
      'Something went wrong. Please try again.';
    throw new ApiError(res.status, errObj?.code || `HTTP_${res.status}`, message);
  }
  if (method !== 'GET' && !path.startsWith('/auth/')) {
    invalidateAppCaches();
  }
  return json as T;
}

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  let path = url;
  if (path.startsWith('http://127.0.0.1:8000/')) {
    path = path.slice('http://127.0.0.1:8000'.length);
  } else if (path.startsWith('http://localhost:8000/')) {
    path = path.slice('http://localhost:8000'.length);
  }
  if (API_ORIGIN && path.startsWith('/')) {
    return `${API_ORIGIN}${path}`;
  }
  return path;
}

export async function uploadJobPhoto(file: File): Promise<{ id: string; url: string }> {
  const fd = new FormData();
  fd.append('file', file);
  return apiFetch<{ id: string; url: string }>('/media/upload', {
    method: 'POST',
    body: fd,
  });
}

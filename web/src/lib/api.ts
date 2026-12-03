'use client';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? '';

let inMemoryToken: string | null = null;
let activeTenantOverride: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryToken = token;
  if (typeof window !== 'undefined') {
    if (token) {
      sessionStorage.setItem('as_token', token);
    } else {
      sessionStorage.removeItem('as_token');
    }
  }
}

export function getAccessToken(): string | null {
  if (inMemoryToken) return inMemoryToken;
  if (typeof window !== 'undefined') {
    inMemoryToken = sessionStorage.getItem('as_token');
  }
  return inMemoryToken;
}

export function setActiveTenantOverride(tenantId: string | null): void {
  activeTenantOverride = tenantId;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  requestId: string;
  currentVersion?: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly payload: ApiErrorPayload;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.status = status;
    this.payload = payload;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (activeTenantOverride) {
    headers.set('X-Tenant-Id', activeTenantOverride);
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  let res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !path.startsWith('/api/v1/auth/login') && !path.startsWith('/api/v1/auth/refresh')) {
    const refreshRes = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (refreshRes.ok) {
      const data = (await refreshRes.json()) as { accessToken: string };
      setAccessToken(data.accessToken);
      headers.set('Authorization', `Bearer ${data.accessToken}`);
      res = await fetch(`${API_BASE}${path}`, { ...options, headers, credentials: 'include' });
    }
  }

  if (!res.ok) {
    let payload: ApiErrorPayload = { code: 'HTTP_ERROR', message: res.statusText || 'Request failed', requestId: 'unknown' };
    try {
      const json = (await res.json()) as { error?: ApiErrorPayload };
      if (json.error) payload = json.error;
    } catch {}
    throw new ApiError(res.status, payload);
  }

  return (await res.json()) as T;
}

import { ClientApiError } from './apiError';
import { buildDevPreviewAnalyticsCsv, handleDevPreviewRequest } from './devPreviewAdapter';
import { isDevPreviewActive, type DevPreviewEnvLike } from './devPreviewGuard';
import { supabaseClient } from './supabase';

export { ClientApiError };

async function getAccessToken(): Promise<string | null> {
  if (!supabaseClient) return null;
  const { data } = await supabaseClient.auth.getSession();
  return data.session?.access_token || null;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    formData?: FormData;
    requireAuth?: boolean;
    envOverride?: DevPreviewEnvLike;
  } = {}
): Promise<T> {
  if (isDevPreviewActive(options.envOverride)) {
    return handleDevPreviewRequest<T>(path, options);
  }

  const headers = new Headers();
  if (options.requireAuth !== false) {
    const token = await getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let payload: BodyInit | undefined;
  if (options.formData) {
    payload = options.formData;
  } else if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    payload = JSON.stringify(options.body);
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: payload,
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const text = await res.text();
    throw new ClientApiError(
      res.status,
      'NON_JSON_RESPONSE',
      text.slice(0, 200) || `Unexpected HTTP ${res.status} response.`
    );
  }

  const data = (await res.json()) as T & { error?: string; code?: string };
  if (!res.ok) {
    if (
      typeof window !== 'undefined' &&
      (res.status === 401 || data.code === 'ACCOUNT_SUSPENDED' || data.code === 'ACCESS_DENIED')
    ) {
      window.dispatchEvent(new CustomEvent('namma:auth-revoked'));
    }
    throw new ClientApiError(
      res.status,
      data.code || 'API_ERROR',
      data.error || `Request failed with status ${res.status}`
    );
  }
  return data;
}

export async function downloadAuthenticatedBlob(path: string, fallbackFileName: string): Promise<void> {
  if (isDevPreviewActive()) {
    const blob = buildDevPreviewAnalyticsCsv();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fallbackFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return;
  }

  const token = await getAccessToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(path, { headers });
  if (!res.ok) {
    throw new ClientApiError(res.status, 'DOWNLOAD_FAILED', `Failed to export file (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildWhatsAppShareUrl(phoneRaw: string, message: string): string {
  const digits = phoneRaw.replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const encodedMsg = encodeURIComponent(message);
  return normalized ? `https://wa.me/${normalized}?text=${encodedMsg}` : `https://wa.me/?text=${encodedMsg}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

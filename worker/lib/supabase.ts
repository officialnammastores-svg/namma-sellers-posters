import { ApiError, type WorkerEnv } from '../types';

export function isSupabaseConfigured(env: WorkerEnv): boolean {
  return Boolean(env.SUPABASE_URL?.trim() && env.SUPABASE_SECRET_KEY?.trim());
}

function getBaseConfig(env: WorkerEnv): { url: string; key: string } {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) {
    throw new ApiError(
      503,
      'SUPABASE_NOT_CONFIGURED',
      'Supabase server credentials (SUPABASE_URL and SUPABASE_SECRET_KEY) are not configured.'
    );
  }
  return { url, key };
}

function buildServerAuthHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: key,
  };
  // New Supabase secret keys (sb_secret_...) are opaque API keys and must only be sent in `apikey`.
  // Legacy service_role keys are 3-part JWTs and expect Authorization: Bearer as well.
  const isLegacyJwt = !key.startsWith('sb_secret_') && key.split('.').length === 3;
  if (isLegacyJwt) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export interface SupabaseAuthUser {
  id: string;
  email: string;
  email_confirmed_at?: string | null;
  user_metadata?: {
    full_name?: string;
    name?: string;
    avatar_url?: string;
  };
  app_metadata?: {
    provider?: string;
    providers?: string[];
  };
}

export async function verifySupabaseAccessToken(
  env: WorkerEnv,
  accessToken: string
): Promise<SupabaseAuthUser | null> {
  const { url, key } = getBaseConfig(env);
  const res = await fetch(`${url}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: key,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as SupabaseAuthUser;
  if (!user?.id || !user?.email) return null;
  return user;
}

export async function supabaseRest<T>(
  env: WorkerEnv,
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    prefer?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<{ data: T; count: number | null }> {
  const { url, key } = getBaseConfig(env);
  const headers: Record<string, string> = {
    ...buildServerAuthHeaders(key),
    Accept: 'application/json',
    ...options.headers,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.prefer) {
    headers['Prefer'] = options.prefer;
  }

  const res = await fetch(`${url}/rest/v1/${path.replace(/^\//, '')}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    const errText = await res.text();
    let msg = errText;
    try {
      const parsed = JSON.parse(errText) as { message?: string; details?: string; hint?: string };
      msg = parsed.message || parsed.details || errText;
    } catch {
      // keep raw text
    }
    throw new ApiError(res.status >= 400 && res.status < 500 ? res.status : 502, 'SUPABASE_DB_ERROR', msg);
  }

  const contentRange = res.headers.get('content-range');
  let count: number | null = null;
  if (contentRange && contentRange.includes('/')) {
    const totalPart = contentRange.split('/')[1];
    if (totalPart && totalPart !== '*') {
      const parsed = Number(totalPart);
      if (Number.isFinite(parsed)) count = parsed;
    }
  }

  const text = await res.text();
  const data = (text ? JSON.parse(text) : null) as T;
  return { data, count };
}

export async function supabaseRpc<T>(
  env: WorkerEnv,
  fnName: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data } = await supabaseRest<T>(env, `rpc/${fnName}`, {
    method: 'POST',
    body: args,
  });
  return data;
}

export async function supabaseStorageUpload(
  env: WorkerEnv,
  bucket: string,
  storagePath: string,
  body: ArrayBuffer | Uint8Array,
  contentType: string
): Promise<{ key: string }> {
  const { url, key } = getBaseConfig(env);
  const encodedPath = storagePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  const res = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`, {
    method: 'POST',
    headers: {
      ...buildServerAuthHeaders(key),
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
    body: body instanceof Uint8Array ? new Uint8Array(body).buffer : body,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new ApiError(502, 'STORAGE_UPLOAD_FAILED', `Storage upload failed (${bucket}): ${errText}`);
  }
  const result = (await res.json()) as { Key?: string };
  return { key: result.Key || `${bucket}/${storagePath}` };
}

export async function supabaseStorageSignedUrl(
  env: WorkerEnv,
  bucket: string,
  storagePath: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  if (!storagePath) return null;
  const { url, key } = getBaseConfig(env);
  const encodedPath = storagePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  const res = await fetch(
    `${url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: 'POST',
      headers: {
        ...buildServerAuthHeaders(key),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { signedURL?: string; signedUrl?: string };
  const pathPart = data.signedURL || data.signedUrl;
  if (!pathPart) return null;
  return pathPart.startsWith('http') ? pathPart : `${url}/storage/v1${pathPart.startsWith('/') ? '' : '/'}${pathPart}`;
}

export async function supabaseStorageDownloadBytes(
  env: WorkerEnv,
  bucket: string,
  storagePath: string
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const { url, key } = getBaseConfig(env);
  const encodedPath = storagePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const res = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`, {
    method: 'GET',
    headers: buildServerAuthHeaders(key),
  });
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  return {
    bytes: new Uint8Array(buf),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

export async function supabaseCheckBucket(env: WorkerEnv, bucket: string): Promise<boolean> {
  try {
    const { url, key } = getBaseConfig(env);
    const res = await fetch(`${url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
      method: 'GET',
      headers: buildServerAuthHeaders(key),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function logActivity(
  env: WorkerEnv,
  actor: { id: string | null; email: string },
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  try {
    await supabaseRest(env, 'activity_logs', {
      method: 'POST',
      body: {
        actor_id: actor.id,
        actor_email: actor.email,
        action,
        entity_type: entityType,
        entity_id: entityId,
        metadata,
      },
    });
  } catch {
    // Non-blocking audit log write
  }
}

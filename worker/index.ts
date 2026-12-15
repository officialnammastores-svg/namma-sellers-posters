import { isResendConfigured } from './lib/resend';
import { jsonResponse, withSecurityHeaders } from './lib/security';
import { isSupabaseConfigured } from './lib/supabase';
import { handleApiRequest } from './routes/api';
import { handlePublicQrRedirect } from './routes/publicQr';
import type { WorkerEnv } from './types';

export async function handleWorkerFetch(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  // 1. Lightweight Worker health check (boolean status only, never exposes secrets)
  if (path === '/health') {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' }, 405);
    }
    return jsonResponse({
      ok: true,
      service: 'namma-stores-console',
      runtime: 'cloudflare-worker',
      supabase_configured: isSupabaseConfigured(env),
      owner_email_configured: Boolean(env.OWNER_EMAIL?.trim()),
      app_url_configured: Boolean(env.APP_URL?.trim()),
      resend_configured: isResendConfigured(env),
      resend_webhook_configured: Boolean(env.RESEND_WEBHOOK_SECRET?.trim()),
      timestamp: new Date().toISOString(),
    });
  }

  // 2. Public QR tracking & redirect route: GET /q/:token
  if (path.startsWith('/q/')) {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' }, 405);
    }
    const token = decodeURIComponent(path.slice('/q/'.length).split('/')[0] || '');
    return handlePublicQrRedirect(request, env, token);
  }

  // 3. API routes — strictly JSON, NEVER fall back to index.html
  if (path === '/api' || path.startsWith('/api/')) {
    return handleApiRequest(request, env);
  }

  // 4. Static assets & SPA routing via Cloudflare Workers Static Assets binding
  if (env.ASSETS) {
    const assetResponse = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResponse);
  }

  return jsonResponse({ error: 'Not found' }, 404);
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerFetch(request, env);
  },
};

export interface SafeOAuthDiagnostics {
  browserOrigin: string;
  pageUrlWithoutQuery: string;
  supabaseProjectRef: string;
  supabaseProjectUrl: string;
  intendedCallbackUrl: string;
  oauthProvider: 'google';
  embeddedInIframe: boolean;
  supabaseClientConfigured: boolean;
  supabaseSessionExists: boolean;
}

export function buildOAuthCallbackUrl(origin: string): string {
  return new URL('/auth/callback', origin).toString();
}

export function extractSupabaseProjectRef(supabaseUrl: string): string {
  const trimmed = supabaseUrl.trim();
  if (!trimmed) return 'Not configured';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname;
    if (host.endsWith('.supabase.co')) {
      return host.slice(0, -'.supabase.co'.length) || host;
    }
    return host;
  } catch {
    return 'Invalid URL';
  }
}

export function isEmbeddedInIframe(win?: { self: unknown; top: unknown }): boolean {
  try {
    const target = win ?? (typeof window !== 'undefined' ? window : undefined);
    if (!target) return false;
    return target.self !== target.top;
  } catch {
    // Cross-origin frame access error implies embedded inside an iframe
    return true;
  }
}

export function getSafePageUrlWithoutQuery(loc?: { origin: string; pathname: string }): string {
  const target = loc ?? (typeof window !== 'undefined' ? window.location : undefined);
  if (!target) return '';
  return `${target.origin}${target.pathname}`;
}

export function buildSafeOAuthDiagnostics(input: {
  origin: string;
  pathname: string;
  supabaseUrl: string;
  embeddedInIframe: boolean;
  supabaseClientConfigured: boolean;
  supabaseSessionExists: boolean;
}): SafeOAuthDiagnostics {
  const cleanOrigin = input.origin.replace(/\/$/, '');
  return {
    browserOrigin: cleanOrigin,
    pageUrlWithoutQuery: `${cleanOrigin}${input.pathname || '/'}`,
    supabaseProjectRef: extractSupabaseProjectRef(input.supabaseUrl),
    supabaseProjectUrl: input.supabaseUrl.trim() || 'Not configured',
    intendedCallbackUrl: cleanOrigin ? buildOAuthCallbackUrl(cleanOrigin) : '/auth/callback',
    oauthProvider: 'google',
    embeddedInIframe: input.embeddedInIframe,
    supabaseClientConfigured: input.supabaseClientConfigured,
    supabaseSessionExists: input.supabaseSessionExists,
  };
}

export function parseOAuthCallbackError(search: string, hash: string): string | null {
  const params = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  const rawDesc = (params.get('error_description') || hashParams.get('error_description') || '').trim();
  const rawCode = (params.get('error') || hashParams.get('error') || '').trim();
  const display = rawDesc || rawCode;
  if (!display) return null;

  const inspect = `${rawCode} ${rawDesc}`.toLowerCase();
  if (inspect.includes('access_denied') || inspect.includes('org_internal')) {
    return `${display}. Verify that your Google account is permitted by the Google Cloud OAuth Consent Screen audience (Test Users if External/Testing, or same Workspace organization if Internal) and open the preview in a separate browser tab.`;
  }
  if (inspect.includes('redirect_uri_mismatch')) {
    return `${display}. Google Cloud OAuth Authorized Redirect URIs must include https://vqbmoshfwhkwbzkkxjkr.supabase.co/auth/v1/callback.`;
  }
  return display;
}

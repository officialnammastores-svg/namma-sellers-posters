import type { BrandAsset, PublicSellerStorefront } from '../../src/types/domain';
import type { WorkerEnv } from '../types';
import {
  buildVisitorCookie,
  checkRateLimit,
  generateSecureToken,
  isLikelyBot,
  jsonResponse,
  parseCookies,
  sha256Hex,
  validateSafeDestinationUrl,
} from '../lib/security';
import {
  isSupabaseConfigured,
  supabaseRest,
  supabaseRpc,
  supabaseStorageSignedUrl,
} from '../lib/supabase';

interface ResolvedPublicQrRow {
  qr_code_id: string;
  seller_id: string;
  seller_code: string;
  seller_slug: string;
  shop_name: string;
  qr_is_active: boolean;
  seller_status: 'active' | 'inactive';
  destination_url: string;
  default_qr_destination: string;
  attribution_window_days: number;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderStatusHtml(title: string, message: string, status: number): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)} — Namma Stores</title>
  <style>
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', sans-serif; background:#FAF8F3; color:#17211C; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
    .card { max-width:440px; width:100%; background:#FFFFFF; border:1px solid #E5E1D8; border-radius:12px; padding:32px; }
    .brand { font-size:14px; font-weight:700; color:#143D2B; letter-spacing:0.01em; margin-bottom:16px; }
    h1 { font-size:20px; font-weight:600; margin:0 0 8px; }
    p { font-size:14px; line-height:1.6; color:#4A5851; margin:0; }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">Namma Stores</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
  </main>
</body>
</html>`;

  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}

export async function handlePublicQrRedirect(
  request: Request,
  env: WorkerEnv,
  rawToken: string
): Promise<Response> {
  const token = rawToken.trim();
  if (!token || token.length < 12 || token.length > 128 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return renderStatusHtml(
      'Invalid QR Code',
      'This QR link is not recognized. Please scan an official Namma Stores poster.',
      404
    );
  }

  if (!isSupabaseConfigured(env)) {
    return renderStatusHtml(
      'Service Unavailable',
      'Namma Stores QR routing is not configured in this environment yet.',
      503
    );
  }

  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';
  const ipHash = await sha256Hex(`ip:${clientIp}`);

  if (!checkRateLimit(`qr:${ipHash}`, 90, 60_000)) {
    return renderStatusHtml(
      'Too Many Requests',
      'Please wait a moment and scan this QR code again.',
      429
    );
  }

  const tokenHash = await sha256Hex(token);
  const rows = await supabaseRpc<ResolvedPublicQrRow[]>(env, 'resolve_public_qr', {
    p_token_hash: tokenHash,
  });

  const record = rows?.[0];
  if (!record) {
    return renderStatusHtml(
      'QR Code Not Found',
      'This Namma Stores QR code could not be found.',
      404
    );
  }

  if (!record.qr_is_active || record.seller_status !== 'active') {
    return renderStatusHtml(
      'QR Code Inactive',
      'This seller QR code is currently inactive and cannot redirect.',
      410
    );
  }

  const userAgent = request.headers.get('user-agent') || '';
  const referrer = request.headers.get('referer') || '';
  const countryCode = request.headers.get('cf-ipcountry') || '';
  const botFlag = isLikelyBot(userAgent);

  const cookies = parseCookies(request.headers.get('cookie'));
  const existingVisitorId = cookies.ns_vid;
  const visitorId = existingVisitorId && existingVisitorId.length >= 16 ? existingVisitorId : generateSecureToken(18);
  const visitorHash = await sha256Hex(`vid:${visitorId}`);

  const attributionDays = Math.max(1, Number(record.attribution_window_days || 30));

  try {
    await supabaseRpc(env, 'record_qr_scan', {
      p_qr_code_id: record.qr_code_id,
      p_seller_id: record.seller_id,
      p_visitor_hash: visitorHash,
      p_is_bot: botFlag,
      p_user_agent: userAgent,
      p_referrer: referrer,
      p_ip_hash: ipHash,
      p_country_code: countryCode,
      p_attribution_days: attributionDays,
    });
  } catch {
    // Do not block customer redirect if scan logging experiences a transient write issue
  }

  const reqUrl = new URL(request.url);
  const appOrigin = (env.APP_URL?.trim() || reqUrl.origin).replace(/\/$/, '');
  const fallbackStorefront = `${appOrigin}/s/${encodeURIComponent(record.seller_slug)}`;

  const expandDestination = (tpl: string) =>
    tpl
      .replace(/:slug\b/g, encodeURIComponent(record.seller_slug))
      .replace(/:code\b/g, encodeURIComponent(record.seller_code));

  const configuredDestination =
    validateSafeDestinationUrl(expandDestination(record.destination_url || ''), appOrigin) ||
    validateSafeDestinationUrl(expandDestination(record.default_qr_destination || ''), appOrigin) ||
    fallbackStorefront;

  const isSecure = reqUrl.protocol === 'https:';
  const headers = new Headers();
  headers.set('Location', configuredDestination);
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Set-Cookie', buildVisitorCookie(visitorId, attributionDays, isSecure));

  return new Response(null, { status: 302, headers });
}

export async function handlePublicStorefront(
  env: WorkerEnv,
  slug: string
): Promise<Response> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug || !/^[a-z0-9-]+$/.test(cleanSlug)) {
    return jsonResponse({ error: 'Invalid seller storefront slug.' }, 400);
  }
  if (!isSupabaseConfigured(env)) {
    return jsonResponse({ error: 'Supabase is not configured.' }, 503);
  }

  const rows = await supabaseRpc<PublicSellerStorefront[]>(env, 'get_public_seller_storefront', {
    p_slug: cleanSlug,
  });

  const seller = rows?.[0];
  if (!seller) {
    return jsonResponse({ error: 'Storefront not found or currently inactive.' }, 404);
  }

  // Strictly return ONLY non-PII public fields
  return jsonResponse({
    storefront: {
      seller_code: seller.seller_code,
      slug: seller.slug,
      shop_name: seller.shop_name,
      shop_name_kn: seller.shop_name_kn,
      area: seller.area,
      city: seller.city,
      category_name: seller.category_name,
      status: seller.status,
    },
  });
}

export async function handlePublicBrand(env: WorkerEnv): Promise<Response> {
  if (!isSupabaseConfigured(env)) {
    return jsonResponse({
      brand_name: 'Namma Stores',
      light_logo_url: null,
      dark_logo_url: null,
    });
  }

  try {
    const [{ data: assets }, { data: settings }] = await Promise.all([
      supabaseRest<BrandAsset[]>(env, 'brand_assets?is_active=eq.true'),
      supabaseRest<Array<{ brand_name: string }>>(env, 'platform_settings?id=eq.1&select=brand_name&limit=1'),
    ]);

    let lightLogoUrl: string | null = null;
    let darkLogoUrl: string | null = null;

    for (const asset of assets || []) {
      const signed = await supabaseStorageSignedUrl(env, asset.storage_bucket, asset.storage_path, 3600);
      if (asset.variant === 'light_logo') lightLogoUrl = signed;
      if (asset.variant === 'dark_logo') darkLogoUrl = signed;
    }

    return jsonResponse({
      brand_name: settings?.[0]?.brand_name || 'Namma Stores',
      light_logo_url: lightLogoUrl,
      dark_logo_url: darkLogoUrl,
    });
  } catch {
    return jsonResponse({
      brand_name: 'Namma Stores',
      light_logo_url: null,
      dark_logo_url: null,
    });
  }
}

import { z } from 'zod';
import {
  DEFAULT_EN_LAYOUT,
  DEFAULT_KN_LAYOUT,
  ROLE_DEFAULT_PERMISSIONS,
  type ActivityLog,
  type AnalyticsSummary,
  type BrandAsset,
  type GeneratedPoster,
  type PlatformSettings,
  type PosterDesignSlot,
  type PosterMasterVersion,
  type Seller,
  type SellerCategory,
  type SellerQrCode,
  type SystemHealthStatus,
  type TeamMember,
  type TeamRole,
} from '../../src/types/domain';
import { ApiError, type WorkerEnv } from '../types';
import {
  requireAuthenticated,
  requireOwner,
  requirePermission,
  resolveAuthenticatedMember,
} from '../lib/auth';
import { isResendConfigured, sendEmailViaResend, uint8ArrayToBase64 } from '../lib/resend';
import {
  generateSecureToken,
  jsonResponse,
  sanitizeCsvCell,
  sha256Hex,
  slugify,
  validateSafeDestinationUrl,
  verifyResendWebhookSignature,
} from '../lib/security';
import {
  isSupabaseConfigured,
  logActivity,
  supabaseCheckBucket,
  supabaseRest,
  supabaseRpc,
  supabaseStorageDownloadBytes,
  supabaseStorageSignedUrl,
  supabaseStorageUpload,
} from '../lib/supabase';
import { handlePublicBrand, handlePublicStorefront } from './publicQr';

const sellerCreateSchema = z.object({
  shop_name: z.string().trim().min(2).max(160),
  shop_name_kn: z.string().trim().max(160).optional().default(''),
  owner_name: z.string().trim().min(2).max(120),
  mobile_number: z.string().trim().min(7).max(24),
  whatsapp_number: z.string().trim().max(24).optional().default(''),
  email: z.union([z.string().trim().email(), z.literal('')]).optional().default(''),
  shop_address: z.string().trim().max(400).optional().default(''),
  area: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80).optional().default('Bengaluru'),
  category_id: z.string().uuid().nullable().optional().default(null),
  status: z.enum(['active', 'inactive']).optional().default('active'),
  notes: z.string().trim().max(1000).optional().default(''),
  destination_url: z.string().trim().max(500).optional().default(''),
});

const sellerUpdateSchema = sellerCreateSchema.partial();

const qrCreateSchema = z.object({
  seller_id: z.string().uuid(),
  campaign_name: z.string().trim().min(2).max(120),
  destination_url: z.string().trim().max(500).optional().default(''),
  is_active: z.boolean().optional().default(true),
});

const qrUpdateSchema = z.object({
  campaign_name: z.string().trim().min(2).max(120).optional(),
  destination_url: z.string().trim().max(500).optional(),
  is_active: z.boolean().optional(),
});

const teamInviteSchema = z.object({
  email: z.string().trim().email().transform((v) => v.toLowerCase()),
  full_name: z.string().trim().min(2).max(120),
  role: z.enum(['ADMIN', 'MARKETING', 'VIEWER']),
  perm_manage_team: z.boolean().optional(),
  perm_manage_sellers: z.boolean().optional(),
  perm_generate_qr: z.boolean().optional(),
  perm_generate_posters: z.boolean().optional(),
  perm_view_analytics: z.boolean().optional(),
  perm_manage_settings: z.boolean().optional(),
});

const teamUpdateSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(['ADMIN', 'MARKETING', 'VIEWER']).optional(),
  status: z.enum(['invited', 'active', 'suspended']).optional(),
  perm_manage_team: z.boolean().optional(),
  perm_manage_sellers: z.boolean().optional(),
  perm_generate_qr: z.boolean().optional(),
  perm_generate_posters: z.boolean().optional(),
  perm_view_analytics: z.boolean().optional(),
  perm_manage_settings: z.boolean().optional(),
});

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  sort_order: z.number().int().min(0).max(999).optional(),
  is_active: z.boolean().optional(),
});

const settingsSchema = z.object({
  brand_name: z.string().trim().min(2).max(80).optional(),
  app_url: z.string().trim().max(300).optional(),
  default_qr_destination: z.string().trim().max(500).optional(),
  attribution_window_days: z.number().int().min(1).max(365).optional(),
  qr_error_correction: z.enum(['L', 'M', 'Q', 'H']).optional(),
  qr_quiet_zone: z.number().int().min(2).max(10).optional(),
  default_poster_format: z.enum(['a4', 'a5', 'square', '4x5', 'png']).optional(),
});

async function parseJsonBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      `${firstIssue?.path.join('.') || 'input'}: ${firstIssue?.message || 'Invalid value'}`
    );
  }
  return result.data;
}

function getDateWindow(url: URL): { start: string; end: string } {
  const startParam = url.searchParams.get('start');
  const endParam = url.searchParams.get('end');
  const daysParam = Number(url.searchParams.get('days') || '30');

  const endDate = endParam && !Number.isNaN(Date.parse(endParam)) ? new Date(endParam) : new Date();
  let startDate: Date;
  if (startParam && !Number.isNaN(Date.parse(startParam))) {
    startDate = new Date(startParam);
  } else {
    const safeDays = Number.isFinite(daysParam) && daysParam > 0 && daysParam <= 365 ? daysParam : 30;
    startDate = new Date(endDate.getTime() - safeDays * 86_400_000);
  }
  if (startDate.getTime() > endDate.getTime()) {
    throw new ApiError(400, 'INVALID_DATE_RANGE', 'Start date must be on or before end date.');
  }
  return { start: startDate.toISOString(), end: endDate.toISOString() };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getAppBaseUrl(request: Request, env: WorkerEnv): string {
  return (env.APP_URL?.trim() || new URL(request.url).origin).replace(/\/$/, '');
}

const KNOWN_PROTECTED_API_EXACT = new Set([
  '/api/overview',
  '/api/sellers',
  '/api/qr-codes',
  '/api/analytics',
  '/api/analytics/export',
  '/api/posters/slots',
  '/api/posters/masters',
  '/api/posters/generated',
  '/api/categories',
  '/api/team',
  '/api/team/invite',
  '/api/brand',
  '/api/brand/upload',
  '/api/settings',
  '/api/settings/health',
  '/api/settings/test-email',
]);

const KNOWN_PROTECTED_API_PATTERNS = [
  /^\/api\/sellers\/[0-9a-f-]{36}$/i,
  /^\/api\/qr-codes\/[0-9a-f-]{36}(?:\/(?:verify|scans))?$/i,
  /^\/api\/posters\/slots\/design_[123]\/activate$/i,
  /^\/api\/posters\/masters\/[0-9a-f-]{36}(?:\/rollback)?$/i,
  /^\/api\/posters\/generated\/[0-9a-f-]{36}(?:\/(?:download|email|whatsapp))?$/i,
  /^\/api\/categories\/[0-9a-f-]{36}$/i,
  /^\/api\/team\/[0-9a-f-]{36}(?:\/resend)?$/i,
];

function isKnownProtectedApiRoute(path: string): boolean {
  if (KNOWN_PROTECTED_API_EXACT.has(path)) return true;
  return KNOWN_PROTECTED_API_PATTERNS.some((pattern) => pattern.test(path));
}

export async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  try {
    // Public endpoints under /api/public/*
    if (method === 'GET' && path.startsWith('/api/public/storefront/')) {
      const slug = decodeURIComponent(path.slice('/api/public/storefront/'.length));
      return await handlePublicStorefront(env, slug);
    }

    if (method === 'GET' && path === '/api/public/brand') {
      return await handlePublicBrand(env);
    }

    // Resend webhook endpoint (authenticated by Svix HMAC signature, never browser session)
    if (method === 'POST' && path === '/api/webhooks/resend') {
      const secret = env.RESEND_WEBHOOK_SECRET?.trim();
      if (!secret) {
        return jsonResponse({ error: 'RESEND_WEBHOOK_SECRET is not configured.' }, 503);
      }
      const rawBody = await request.text();
      const valid = await verifyResendWebhookSignature(rawBody, request.headers, secret);
      if (!valid) {
        return jsonResponse({ error: 'Invalid webhook signature.' }, 401);
      }
      const event = JSON.parse(rawBody) as {
        type?: string;
        data?: { email_id?: string };
      };
      const emailId = event.data?.email_id;
      if (emailId && isSupabaseConfigured(env)) {
        const mappedStatus =
          event.type === 'email.delivered'
            ? 'delivered'
            : event.type === 'email.bounced' || event.type === 'email.complained'
              ? 'failed'
              : null;
        if (mappedStatus) {
          await supabaseRest(env, `team_members?invite_message_id=eq.${encodeURIComponent(emailId)}`, {
            method: 'PATCH',
            body: { invite_delivery_status: mappedStatus },
          });
          await supabaseRest(env, `generated_posters?email_message_id=eq.${encodeURIComponent(emailId)}`, {
            method: 'PATCH',
            body: { email_status: mappedStatus },
          });
        }
      }
      return jsonResponse({ received: true });
    }

    // Auth status / session verification
    if (method === 'GET' && path === '/api/auth/me') {
      const resolution = await resolveAuthenticatedMember(request, env);
      if (resolution.kind === 'authenticated') {
        const [{ count: sellerCount }, { count: activeQrCount }] = await Promise.all([
          supabaseRest(env, 'sellers?select=id&limit=1', { prefer: 'count=exact' }),
          supabaseRest(env, 'seller_qr_codes?is_active=eq.true&select=id&limit=1', {
            prefer: 'count=exact',
          }),
        ]);
        return jsonResponse({
          status: 'authenticated',
          member: resolution.ctx.member,
          counts: {
            sellers: sellerCount ?? 0,
            active_qrs: activeQrCount ?? 0,
          },
          resend_configured: isResendConfigured(env),
        });
      }
      if (resolution.kind === 'misconfigured') {
        return jsonResponse({ status: 'misconfigured', message: resolution.message }, 503);
      }
      if (resolution.kind === 'suspended') {
        return jsonResponse(
          { status: 'suspended', email: resolution.email, message: resolution.message },
          403
        );
      }
      if (resolution.kind === 'unauthorized') {
        return jsonResponse(
          { status: 'unauthorized', email: resolution.email, message: resolution.message },
          403
        );
      }
      return jsonResponse({ status: 'unauthenticated', message: resolution.message }, 401);
    }

    // Return strict JSON 404 for unknown /api/* routes before auth check
    if (!isKnownProtectedApiRoute(path)) {
      return jsonResponse({ error: 'API endpoint not found.', code: 'NOT_FOUND' }, 404);
    }

    // All remaining /api/* endpoints require an active authenticated team member
    const ctx = await requireAuthenticated(request, env);

    // =========================================================================
    // OVERVIEW
    // =========================================================================
    if (method === 'GET' && path === '/api/overview') {
      const { start, end } = getDateWindow(url);
      const [
        analytics,
        { count: totalSellers },
        { count: activeQrCodes },
        { data: recentActivity },
      ] = await Promise.all([
        supabaseRpc<AnalyticsSummary>(env, 'get_analytics_summary', {
          p_start: start,
          p_end: end,
          p_seller_id: null,
        }),
        supabaseRest(env, 'sellers?select=id&limit=1', { prefer: 'count=exact' }),
        supabaseRest(env, 'seller_qr_codes?is_active=eq.true&select=id&limit=1', {
          prefer: 'count=exact',
        }),
        supabaseRest<ActivityLog[]>(env, 'activity_logs?order=created_at.desc&limit=12'),
      ]);

      return jsonResponse({
        range: { start, end },
        metrics: {
          total_sellers: totalSellers ?? 0,
          active_qr_codes: activeQrCodes ?? 0,
          total_qr_scans: analytics.valid_redirects,
          unique_visitors: analytics.unique_visitors,
          customer_registrations: analytics.registrations,
          first_orders_attributed: analytics.first_orders,
          marketplace_connected: analytics.marketplace_connected,
        },
        seller_performance: analytics.seller_breakdown,
        top_sellers: analytics.seller_breakdown.filter((s) => s.unique_visitors > 0).slice(0, 5),
        recent_activity: recentActivity || [],
      });
    }

    // =========================================================================
    // SELLERS
    // =========================================================================
    if (method === 'GET' && path === '/api/sellers') {
      const search = (url.searchParams.get('search') || '').trim();
      const categoryId = (url.searchParams.get('category_id') || '').trim();
      const statusFilter = (url.searchParams.get('status') || '').trim();
      const page = Math.max(1, Number(url.searchParams.get('page') || '1'));
      const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') || '20')));
      const offset = (page - 1) * pageSize;

      const filters: string[] = ['order=created_at.desc'];
      if (categoryId && /^[0-9a-f-]{36}$/i.test(categoryId)) {
        filters.push(`category_id=eq.${encodeURIComponent(categoryId)}`);
      }
      if (statusFilter === 'active' || statusFilter === 'inactive') {
        filters.push(`status=eq.${statusFilter}`);
      }
      if (search) {
        const cleanSearch = search.replace(/[(),*.:%]/g, '').trim();
        if (cleanSearch) {
          const pattern = `*${cleanSearch}*`;
          filters.push(
            `or=(shop_name.ilike.${encodeURIComponent(pattern)},shop_name_kn.ilike.${encodeURIComponent(pattern)},seller_code.ilike.${encodeURIComponent(pattern)},owner_name.ilike.${encodeURIComponent(pattern)},mobile_number.ilike.${encodeURIComponent(pattern)},area.ilike.${encodeURIComponent(pattern)})`
          );
        }
      }

      const [{ data: sellers, count }, { data: categories }, { data: qrCodes }] = await Promise.all([
        supabaseRest<Seller[]>(
          env,
          `sellers?${filters.join('&')}&limit=${pageSize}&offset=${offset}`,
          { prefer: 'count=exact' }
        ),
        supabaseRest<SellerCategory[]>(env, 'seller_categories?order=sort_order.asc'),
        supabaseRest<SellerQrCode[]>(env, 'seller_qr_codes?order=is_primary.desc,created_at.asc'),
      ]);

      const catMap = new Map((categories || []).map((c) => [c.id, c.name]));
      const qrBySeller = new Map<string, SellerQrCode[]>();
      for (const qr of qrCodes || []) {
        const list = qrBySeller.get(qr.seller_id) || [];
        list.push(qr);
        qrBySeller.set(qr.seller_id, list);
      }

      const enriched = (sellers || []).map((s) => {
        const list = qrBySeller.get(s.id) || [];
        const primary = list.find((q) => q.is_primary) || list[0] || null;
        return {
          ...s,
          category_name: s.category_id ? catMap.get(s.category_id) || 'Uncategorized' : 'Uncategorized',
          primary_qr: primary,
          qr_count: list.length,
          total_scans: list.reduce((sum, q) => sum + Number(q.scan_count || 0), 0),
          unique_visitors: list.reduce((sum, q) => sum + Number(q.unique_visitor_count || 0), 0),
        };
      });

      return jsonResponse({
        sellers: enriched,
        total: count ?? enriched.length,
        page,
        page_size: pageSize,
      });
    }

    if (method === 'POST' && path === '/api/sellers') {
      requirePermission(ctx, 'perm_manage_sellers');
      const payload = await parseJsonBody(request, sellerCreateSchema);

      const appBase = getAppBaseUrl(request, env);
      if (payload.destination_url && !validateSafeDestinationUrl(payload.destination_url, appBase)) {
        throw new ApiError(400, 'INVALID_URL', 'Destination URL must be a valid http(s) or relative path.');
      }

      const qrToken = generateSecureToken(24);
      const qrTokenHash = await sha256Hex(qrToken);
      const uniqueSuffix = generateSecureToken(4).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6);
      const slug = `${slugify(payload.shop_name)}-${uniqueSuffix}`;

      const result = await supabaseRpc<{ seller: Seller; primary_qr: SellerQrCode }>(
        env,
        'create_seller_with_primary_qr',
        {
          p_shop_name: payload.shop_name,
          p_shop_name_kn: payload.shop_name_kn,
          p_owner_name: payload.owner_name,
          p_mobile_number: payload.mobile_number,
          p_whatsapp_number: payload.whatsapp_number || payload.mobile_number,
          p_email: payload.email,
          p_shop_address: payload.shop_address,
          p_area: payload.area,
          p_city: payload.city || 'Bengaluru',
          p_category_id: payload.category_id,
          p_status: payload.status,
          p_notes: payload.notes,
          p_slug: slug,
          p_qr_token: qrToken,
          p_qr_token_hash: qrTokenHash,
          p_destination_url: payload.destination_url,
          p_actor_id: ctx.member.id,
        }
      );

      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'seller_created', 'seller', result.seller.id, {
        seller_code: result.seller.seller_code,
        shop_name: result.seller.shop_name,
      });

      return jsonResponse({ seller: { ...result.seller, primary_qr: result.primary_qr } }, 201);
    }

    const sellerIdMatch = path.match(/^\/api\/sellers\/([0-9a-f-]{36})$/i);
    if (sellerIdMatch) {
      const sellerId = sellerIdMatch[1];

      if (method === 'GET') {
        const [{ data: sellers }, { data: qrs }, { data: posters }, { data: categories }] =
          await Promise.all([
            supabaseRest<Seller[]>(env, `sellers?id=eq.${sellerId}&limit=1`),
            supabaseRest<SellerQrCode[]>(
              env,
              `seller_qr_codes?seller_id=eq.${sellerId}&order=is_primary.desc,created_at.asc`
            ),
            supabaseRest<GeneratedPoster[]>(
              env,
              `generated_posters?seller_id=eq.${sellerId}&order=created_at.desc&limit=30`
            ),
            supabaseRest<SellerCategory[]>(env, 'seller_categories?order=sort_order.asc'),
          ]);

        const seller = sellers?.[0];
        if (!seller) throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller not found.');
        const catName =
          categories?.find((c) => c.id === seller.category_id)?.name || 'Uncategorized';

        return jsonResponse({
          seller: {
            ...seller,
            category_name: catName,
            primary_qr: qrs?.find((q) => q.is_primary) || qrs?.[0] || null,
          },
          qr_codes: qrs || [],
          posters: posters || [],
        });
      }

      if (method === 'PATCH') {
        requirePermission(ctx, 'perm_manage_sellers');
        const payload = await parseJsonBody(request, sellerUpdateSchema);
        const updateBody: Record<string, unknown> = { updated_at: new Date().toISOString() };
        const fields = [
          'shop_name',
          'shop_name_kn',
          'owner_name',
          'mobile_number',
          'whatsapp_number',
          'email',
          'shop_address',
          'area',
          'city',
          'category_id',
          'status',
          'notes',
        ] as const;
        for (const field of fields) {
          if (payload[field] !== undefined) {
            updateBody[field] = payload[field];
          }
        }

        // Editing a seller NEVER regenerates or modifies their permanent QR token
        const { data: updated } = await supabaseRest<Seller[]>(env, `sellers?id=eq.${sellerId}`, {
          method: 'PATCH',
          prefer: 'return=representation',
          body: updateBody,
        });
        const seller = updated?.[0];
        if (!seller) throw new ApiError(404, 'SELLER_NOT_FOUND', 'Seller not found.');

        // Deactivating a seller prevents their associated QR codes from active redirects;
        // reactivating restores the seller's primary permanent QR while keeping campaign QRs manual.
        if (payload.status === 'inactive') {
          await supabaseRest(env, `seller_qr_codes?seller_id=eq.${sellerId}`, {
            method: 'PATCH',
            body: { is_active: false, updated_at: new Date().toISOString() },
          });
        } else if (payload.status === 'active') {
          await supabaseRest(env, `seller_qr_codes?seller_id=eq.${sellerId}&is_primary=eq.true`, {
            method: 'PATCH',
            body: { is_active: true, updated_at: new Date().toISOString() },
          });
        }

        await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'seller_updated', 'seller', seller.id, {
          seller_code: seller.seller_code,
          status: seller.status,
        });

        return jsonResponse({ seller });
      }
    }

    // =========================================================================
    // QR CODES
    // =========================================================================
    if (method === 'GET' && path === '/api/qr-codes') {
      const sellerId = url.searchParams.get('seller_id');
      const query = sellerId && /^[0-9a-f-]{36}$/i.test(sellerId)
        ? `seller_qr_codes?seller_id=eq.${sellerId}&order=is_primary.desc,created_at.desc`
        : 'seller_qr_codes?order=created_at.desc';

      const [{ data: qrs }, { data: sellers }] = await Promise.all([
        supabaseRest<SellerQrCode[]>(env, query),
        supabaseRest<Array<Pick<Seller, 'id' | 'seller_code' | 'shop_name' | 'status' | 'slug'>>>(
          env,
          'sellers?select=id,seller_code,shop_name,status,slug'
        ),
      ]);

      const sellerMap = new Map((sellers || []).map((s) => [s.id, s]));
      const enriched = (qrs || []).map((qr) => {
        const s = sellerMap.get(qr.seller_id);
        return {
          ...qr,
          seller_code: s?.seller_code || '',
          shop_name: s?.shop_name || 'Unknown Seller',
          seller_status: s?.status || 'inactive',
        };
      });

      return jsonResponse({ qr_codes: enriched });
    }

    if (method === 'POST' && path === '/api/qr-codes') {
      requirePermission(ctx, 'perm_generate_qr');
      const payload = await parseJsonBody(request, qrCreateSchema);
      const appBase = getAppBaseUrl(request, env);

      if (payload.destination_url && !validateSafeDestinationUrl(payload.destination_url, appBase)) {
        throw new ApiError(400, 'INVALID_URL', 'Destination URL must be a valid http(s) URL or relative path.');
      }

      const token = generateSecureToken(24);
      const tokenHash = await sha256Hex(token);

      const { data: created } = await supabaseRest<SellerQrCode[]>(env, 'seller_qr_codes', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          seller_id: payload.seller_id,
          token,
          token_hash: tokenHash,
          is_primary: false,
          campaign_name: payload.campaign_name,
          destination_url: payload.destination_url,
          is_active: payload.is_active,
          created_by: ctx.member.id,
        },
      });

      const qr = created?.[0];
      if (!qr) throw new ApiError(500, 'QR_CREATE_FAILED', 'Failed to create campaign QR code.');

      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'qr_created', 'qr_code', qr.id, {
        seller_id: qr.seller_id,
        campaign_name: qr.campaign_name,
      });

      return jsonResponse({ qr_code: qr }, 201);
    }

    const qrIdMatch = path.match(/^\/api\/qr-codes\/([0-9a-f-]{36})$/i);
    if (qrIdMatch && method === 'PATCH') {
      requirePermission(ctx, 'perm_generate_qr');
      const qrId = qrIdMatch[1];
      const payload = await parseJsonBody(request, qrUpdateSchema);
      const appBase = getAppBaseUrl(request, env);

      if (payload.destination_url && !validateSafeDestinationUrl(payload.destination_url, appBase)) {
        throw new ApiError(400, 'INVALID_URL', 'Destination URL must be a valid http(s) URL or relative path.');
      }

      // Token is strictly immutable (enforced here AND by PostgreSQL trigger)
      const updateBody: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (payload.campaign_name !== undefined) updateBody.campaign_name = payload.campaign_name;
      if (payload.destination_url !== undefined) updateBody.destination_url = payload.destination_url;
      if (payload.is_active !== undefined) updateBody.is_active = payload.is_active;

      const { data: updated } = await supabaseRest<SellerQrCode[]>(
        env,
        `seller_qr_codes?id=eq.${qrId}`,
        {
          method: 'PATCH',
          prefer: 'return=representation',
          body: updateBody,
        }
      );

      const qr = updated?.[0];
      if (!qr) throw new ApiError(404, 'QR_NOT_FOUND', 'QR code not found.');

      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'qr_updated', 'qr_code', qr.id, {
        is_active: qr.is_active,
        campaign_name: qr.campaign_name,
      });

      return jsonResponse({ qr_code: qr });
    }

    const qrVerifyMatch = path.match(/^\/api\/qr-codes\/([0-9a-f-]{36})\/verify$/i);
    if (qrVerifyMatch && method === 'GET') {
      const qrId = qrVerifyMatch[1];
      const { data: qrs } = await supabaseRest<SellerQrCode[]>(
        env,
        `seller_qr_codes?id=eq.${qrId}&limit=1`
      );
      const qr = qrs?.[0];
      if (!qr) throw new ApiError(404, 'QR_NOT_FOUND', 'QR code not found.');

      const resolvedRows = await supabaseRpc<
        Array<{
          qr_is_active: boolean;
          seller_status: 'active' | 'inactive';
          seller_slug: string;
          seller_code: string;
          destination_url: string;
          default_qr_destination: string;
        }>
      >(env, 'resolve_public_qr', { p_token_hash: qr.token_hash });

      const rec = resolvedRows?.[0];
      if (!rec) {
        return jsonResponse({
          valid: false,
          active: false,
          resolved_destination: null,
          reason: 'Token hash did not resolve to an active seller record.',
        });
      }

      const appBase = getAppBaseUrl(request, env);
      const expand = (tpl: string) =>
        tpl
          .replace(/:slug\b/g, encodeURIComponent(rec.seller_slug))
          .replace(/:code\b/g, encodeURIComponent(rec.seller_code));
      const resolvedDest =
        validateSafeDestinationUrl(expand(rec.destination_url || ''), appBase) ||
        validateSafeDestinationUrl(expand(rec.default_qr_destination || ''), appBase) ||
        `${appBase}/s/${encodeURIComponent(rec.seller_slug)}`;

      const active = rec.qr_is_active && rec.seller_status === 'active';
      return jsonResponse({
        valid: true,
        active,
        resolved_destination: resolvedDest,
        reason: active
          ? 'QR token resolves cleanly and redirects to destination.'
          : rec.seller_status !== 'active'
            ? 'Blocked: parent seller is inactive.'
            : 'Blocked: QR code is deactivated.',
      });
    }

    const qrScansMatch = path.match(/^\/api\/qr-codes\/([0-9a-f-]{36})\/scans$/i);
    if (qrScansMatch && method === 'GET') {
      if (
        ctx.member.role !== 'OWNER' &&
        !ctx.member.perm_view_analytics &&
        !ctx.member.perm_generate_qr
      ) {
        throw new ApiError(403, 'FORBIDDEN', 'Insufficient permission to view QR scan history.');
      }
      const qrId = qrScansMatch[1];
      const { data: events } = await supabaseRest<
        Array<{
          id: string;
          visitor_hash: string;
          is_bot: boolean;
          is_duplicate: boolean;
          is_valid_redirect: boolean;
          country_code: string;
          referrer: string;
          scanned_at: string;
        }>
      >(
        env,
        `qr_scan_events?qr_code_id=eq.${qrId}&select=id,visitor_hash,is_bot,is_duplicate,is_valid_redirect,country_code,referrer,scanned_at&order=scanned_at.desc&limit=50`
      );
      return jsonResponse({ scans: events || [] });
    }

    // =========================================================================
    // ANALYTICS & CSV EXPORT
    // =========================================================================
    if (method === 'GET' && path === '/api/analytics') {
      requirePermission(ctx, 'perm_view_analytics');
      const { start, end } = getDateWindow(url);
      const sellerIdParam = url.searchParams.get('seller_id');
      const sellerId = sellerIdParam && /^[0-9a-f-]{36}$/i.test(sellerIdParam) ? sellerIdParam : null;

      const ledgerFilter = sellerId ? `&seller_id=eq.${sellerId}` : '';

      const [summary, { data: ledger }, { data: sellers }] = await Promise.all([
        supabaseRpc<AnalyticsSummary>(env, 'get_analytics_summary', {
          p_start: start,
          p_end: end,
          p_seller_id: sellerId,
        }),
        supabaseRest<
          Array<{
            id: string;
            seller_id: string;
            qr_code_id: string;
            visitor_hash: string;
            first_seen_at: string;
            last_seen_at: string;
            scan_count: number;
            attribution_expires_at: string;
          }>
        >(
          env,
          `qr_unique_visitors?first_seen_at=gte.${encodeURIComponent(start)}&first_seen_at=lte.${encodeURIComponent(end)}${ledgerFilter}&order=last_seen_at.desc&limit=100`
        ),
        supabaseRest<Array<Pick<Seller, 'id' | 'seller_code' | 'shop_name' | 'area'>>>(
          env,
          'sellers?select=id,seller_code,shop_name,area'
        ),
      ]);

      const sellerMap = new Map((sellers || []).map((s) => [s.id, s]));
      const enrichedLedger = (ledger || []).map((row) => {
        const s = sellerMap.get(row.seller_id);
        return {
          ...row,
          visitor_short: row.visitor_hash.slice(0, 10),
          seller_code: s?.seller_code || '',
          shop_name: s?.shop_name || '',
          area: s?.area || '',
        };
      });

      return jsonResponse({
        range: { start, end },
        summary,
        unique_scan_ledger: enrichedLedger,
      });
    }

    if (method === 'GET' && path === '/api/analytics/export') {
      requirePermission(ctx, 'perm_view_analytics');
      const { start, end } = getDateWindow(url);
      const sellerIdParam = url.searchParams.get('seller_id');
      const sellerId = sellerIdParam && /^[0-9a-f-]{36}$/i.test(sellerIdParam) ? sellerIdParam : null;

      const summary = await supabaseRpc<AnalyticsSummary>(env, 'get_analytics_summary', {
        p_start: start,
        p_end: end,
        p_seller_id: sellerId,
      });

      const header = [
        'Seller Code',
        'Shop Name',
        'Area',
        'Category',
        'Status',
        'Valid Scans',
        'Unique Visitors',
        'Last Scanned At',
      ];
      const rows = summary.seller_breakdown.map((r) => [
        sanitizeCsvCell(r.seller_code),
        sanitizeCsvCell(r.shop_name),
        sanitizeCsvCell(r.area),
        sanitizeCsvCell(r.category_name),
        sanitizeCsvCell(r.status),
        sanitizeCsvCell(r.total_scans),
        sanitizeCsvCell(r.unique_visitors),
        sanitizeCsvCell(r.last_scanned_at || ''),
      ]);

      const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="namma-stores-analytics-${start.slice(0, 10)}.csv"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // =========================================================================
    // POSTER MASTER SLOTS & VERSIONS
    // =========================================================================
    if (method === 'GET' && path === '/api/posters/slots') {
      const [{ data: slots }, { data: versions }] = await Promise.all([
        supabaseRest<PosterDesignSlot[]>(env, 'poster_design_slots?order=slot_key.asc'),
        supabaseRest<PosterMasterVersion[]>(
          env,
          'poster_master_versions?order=slot_key.asc,language.asc,version_number.desc'
        ),
      ]);

      const withSigned = await Promise.all(
        (versions || []).map(async (v) => ({
          ...v,
          signed_url: v.storage_path
            ? await supabaseStorageSignedUrl(env, v.storage_bucket, v.storage_path, 3600)
            : null,
        }))
      );

      const enrichedSlots = (slots || []).map((slot) => ({
        ...slot,
        versions: withSigned.filter((v) => v.slot_key === slot.slot_key),
      }));

      return jsonResponse({ slots: enrichedSlots });
    }

    if (method === 'POST' && path === '/api/posters/masters') {
      requireOwner(ctx);
      const formData = await request.formData();
      const slotKey = String(formData.get('slot_key') || '');
      const language = String(formData.get('language') || '');
      const layoutRaw = String(formData.get('layout_config') || '');
      const file = formData.get('file');

      if (!['design_1', 'design_2', 'design_3'].includes(slotKey)) {
        throw new ApiError(400, 'INVALID_SLOT', 'slot_key must be design_1, design_2, or design_3.');
      }
      if (language !== 'en' && language !== 'kn') {
        throw new ApiError(400, 'INVALID_LANGUAGE', 'language must be en or kn.');
      }
      if (!(file instanceof File)) {
        throw new ApiError(400, 'MISSING_FILE', 'Master poster image file is required.');
      }
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        throw new ApiError(400, 'INVALID_MIME', 'Master poster must be PNG, JPEG, or WebP.');
      }
      if (file.size <= 0 || file.size > 15 * 1024 * 1024) {
        throw new ApiError(400, 'INVALID_SIZE', 'Master poster file must be under 15 MB.');
      }

      const { data: existing } = await supabaseRest<Array<{ version_number: number }>>(
        env,
        `poster_master_versions?slot_key=eq.${slotKey}&language=eq.${language}&select=version_number&order=version_number.desc&limit=1`
      );
      const nextVersion = (existing?.[0]?.version_number || 0) + 1;
      const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png';
      const storagePath = `${slotKey}/${language}/v${nextVersion}-${Date.now()}.${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());

      await supabaseStorageUpload(env, 'poster-masters', storagePath, bytes, file.type);

      let layoutConfig = language === 'kn' ? DEFAULT_KN_LAYOUT : DEFAULT_EN_LAYOUT;
      if (layoutRaw) {
        try {
          layoutConfig = JSON.parse(layoutRaw);
        } catch {
          throw new ApiError(400, 'INVALID_LAYOUT', 'layout_config must be valid JSON.');
        }
      }

      const { data: inserted } = await supabaseRest<PosterMasterVersion[]>(env, 'poster_master_versions', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          slot_key: slotKey,
          language,
          version_number: nextVersion,
          status: 'draft',
          storage_bucket: 'poster-masters',
          storage_path: storagePath,
          fallback_public_path: '',
          file_name: file.name,
          mime_type: file.type,
          file_size_bytes: file.size,
          layout_config: layoutConfig,
          created_by: ctx.member.id,
        },
      });

      const version = inserted?.[0];
      if (!version) throw new ApiError(500, 'MASTER_CREATE_FAILED', 'Failed to save master version.');

      const signedUrl = await supabaseStorageSignedUrl(env, 'poster-masters', storagePath, 3600);
      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'poster_master_uploaded', 'poster_master', version.id, {
        slot_key: slotKey,
        language,
        version_number: nextVersion,
      });

      return jsonResponse({ version: { ...version, signed_url: signedUrl } }, 201);
    }

    const masterIdMatch = path.match(/^\/api\/posters\/masters\/([0-9a-f-]{36})$/i);
    if (masterIdMatch && method === 'PATCH') {
      requireOwner(ctx);
      const masterId = masterIdMatch[1];
      const body = (await request.json()) as {
        status?: 'draft' | 'published' | 'archived';
        layout_config?: unknown;
      };

      const updateBody: Record<string, unknown> = {};
      if (body.layout_config) updateBody.layout_config = body.layout_config;
      if (body.status && ['draft', 'published', 'archived'].includes(body.status)) {
        updateBody.status = body.status;
        if (body.status === 'published') {
          updateBody.published_at = new Date().toISOString();
        }
      }

      const { data: updated } = await supabaseRest<PosterMasterVersion[]>(
        env,
        `poster_master_versions?id=eq.${masterId}`,
        { method: 'PATCH', prefer: 'return=representation', body: updateBody }
      );
      const version = updated?.[0];
      if (!version) throw new ApiError(404, 'MASTER_NOT_FOUND', 'Master version not found.');

      if (body.status === 'published') {
        const col = version.language === 'en' ? 'active_en_version_id' : 'active_kn_version_id';
        await supabaseRest(env, `poster_design_slots?slot_key=eq.${version.slot_key}`, {
          method: 'PATCH',
          body: { [col]: version.id, updated_by: ctx.member.id, updated_at: new Date().toISOString() },
        });
      }

      return jsonResponse({ version });
    }

    const activateSlotMatch = path.match(/^\/api\/posters\/slots\/(design_[123])\/activate$/i);
    if (activateSlotMatch && method === 'POST') {
      requireOwner(ctx);
      const slotKey = activateSlotMatch[1];
      const { data: slots } = await supabaseRest<PosterDesignSlot[]>(
        env,
        `poster_design_slots?slot_key=eq.${slotKey}&limit=1`
      );
      const slot = slots?.[0];
      if (!slot || !slot.active_en_version_id || !slot.active_kn_version_id) {
        throw new ApiError(
          400,
          'INCOMPLETE_PAIR',
          'Cannot activate this design slot until both English and Kannada published master versions exist.'
        );
      }

      await supabaseRest(env, 'poster_design_slots?slot_key=neq.none', {
        method: 'PATCH',
        body: { is_active_for_new_sellers: false },
      });
      await supabaseRest(env, `poster_design_slots?slot_key=eq.${slotKey}`, {
        method: 'PATCH',
        body: {
          is_active_for_new_sellers: true,
          updated_by: ctx.member.id,
          updated_at: new Date().toISOString(),
        },
      });

      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'poster_slot_activated', 'poster_slot', slotKey);
      return jsonResponse({ activated: slotKey });
    }

    const rollbackMatch = path.match(/^\/api\/posters\/masters\/([0-9a-f-]{36})\/rollback$/i);
    if (rollbackMatch && method === 'POST') {
      requireOwner(ctx);
      const masterId = rollbackMatch[1];
      const { data: versions } = await supabaseRest<PosterMasterVersion[]>(
        env,
        `poster_master_versions?id=eq.${masterId}&limit=1`
      );
      const target = versions?.[0];
      if (!target) throw new ApiError(404, 'MASTER_NOT_FOUND', 'Master version not found.');

      await supabaseRest(env, `poster_master_versions?id=eq.${masterId}`, {
        method: 'PATCH',
        body: { status: 'published', published_at: new Date().toISOString() },
      });
      const col = target.language === 'en' ? 'active_en_version_id' : 'active_kn_version_id';
      await supabaseRest(env, `poster_design_slots?slot_key=eq.${target.slot_key}`, {
        method: 'PATCH',
        body: { [col]: target.id, updated_by: ctx.member.id, updated_at: new Date().toISOString() },
      });

      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'poster_master_rollback', 'poster_master', target.id, {
        slot_key: target.slot_key,
        language: target.language,
        version_number: target.version_number,
      });
      return jsonResponse({ rolled_back: target });
    }

    // =========================================================================
    // GENERATED SELLER POSTERS (private storage, signed downloads, email/WA)
    // =========================================================================
    if (method === 'GET' && path === '/api/posters/generated') {
      if (
        ctx.member.role !== 'OWNER' &&
        !ctx.member.perm_generate_posters &&
        !ctx.member.perm_manage_sellers
      ) {
        throw new ApiError(403, 'FORBIDDEN', 'Insufficient permission to view generated posters.');
      }
      const sellerId = url.searchParams.get('seller_id');
      const filter = sellerId && /^[0-9a-f-]{36}$/i.test(sellerId) ? `seller_id=eq.${sellerId}&` : '';
      const [{ data: posters }, { data: sellers }] = await Promise.all([
        supabaseRest<GeneratedPoster[]>(env, `generated_posters?${filter}order=created_at.desc&limit=50`),
        supabaseRest<Array<Pick<Seller, 'id' | 'seller_code' | 'shop_name'>>>(
          env,
          'sellers?select=id,seller_code,shop_name'
        ),
      ]);
      const sellerMap = new Map((sellers || []).map((s) => [s.id, s]));
      return jsonResponse({
        posters: (posters || []).map((p) => ({
          ...p,
          seller_code: sellerMap.get(p.seller_id)?.seller_code || '',
          shop_name: sellerMap.get(p.seller_id)?.shop_name || '',
        })),
      });
    }

    if (method === 'POST' && path === '/api/posters/generated') {
      requirePermission(ctx, 'perm_generate_posters');
      const formData = await request.formData();
      const sellerId = String(formData.get('seller_id') || '');
      const qrCodeId = String(formData.get('qr_code_id') || '');
      const slotKey = String(formData.get('slot_key') || 'design_1');
      const masterVersionId = String(formData.get('master_version_id') || '') || null;
      const language = String(formData.get('language') || '');
      const format = String(formData.get('format') || '');
      const file = formData.get('file');

      if (!/^[0-9a-f-]{36}$/i.test(sellerId) || !/^[0-9a-f-]{36}$/i.test(qrCodeId)) {
        throw new ApiError(400, 'INVALID_IDS', 'Valid seller_id and qr_code_id are required.');
      }
      if (language !== 'en' && language !== 'kn') {
        throw new ApiError(400, 'INVALID_LANGUAGE', 'language must be en or kn.');
      }
      if (!['a4', 'a5', 'square', '4x5', 'png'].includes(format)) {
        throw new ApiError(400, 'INVALID_FORMAT', 'Unsupported poster format.');
      }
      if (!(file instanceof File)) {
        throw new ApiError(400, 'MISSING_FILE', 'Rendered poster file is required.');
      }
      if (!['application/pdf', 'image/png'].includes(file.type)) {
        throw new ApiError(400, 'INVALID_MIME', 'Poster must be PDF or PNG.');
      }
      if (file.size <= 0 || file.size > 25 * 1024 * 1024) {
        throw new ApiError(400, 'INVALID_SIZE', 'Poster file must be between 1 byte and 25 MB.');
      }

      const ext = file.type === 'application/pdf' ? 'pdf' : 'png';
      const storagePath = `${sellerId}/${language}-${format}-${Date.now()}.${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());

      // Upload to private seller-posters bucket (never Base64 in PostgreSQL)
      await supabaseStorageUpload(env, 'seller-posters', storagePath, bytes, file.type);

      const { data: inserted } = await supabaseRest<GeneratedPoster[]>(env, 'generated_posters', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          seller_id: sellerId,
          qr_code_id: qrCodeId,
          slot_key: slotKey,
          master_version_id: masterVersionId,
          language,
          format,
          storage_bucket: 'seller-posters',
          storage_path: storagePath,
          file_name: file.name,
          mime_type: file.type,
          file_size_bytes: file.size,
          created_by: ctx.member.id,
        },
      });

      const poster = inserted?.[0];
      if (!poster) throw new ApiError(500, 'POSTER_RECORD_FAILED', 'Failed to record generated poster.');

      const signedUrl = await supabaseStorageSignedUrl(env, 'seller-posters', storagePath, 3600);
      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'poster_generated', 'generated_poster', poster.id, {
        seller_id: sellerId,
        language,
        format,
      });

      return jsonResponse({ poster, download_url: signedUrl }, 201);
    }

    const posterDownloadMatch = path.match(/^\/api\/posters\/generated\/([0-9a-f-]{36})\/download$/i);
    if (posterDownloadMatch && method === 'GET') {
      if (
        ctx.member.role !== 'OWNER' &&
        !ctx.member.perm_generate_posters &&
        !ctx.member.perm_manage_sellers
      ) {
        throw new ApiError(403, 'FORBIDDEN', 'Insufficient permission to download generated posters.');
      }
      const posterId = posterDownloadMatch[1];
      const { data: posters } = await supabaseRest<GeneratedPoster[]>(
        env,
        `generated_posters?id=eq.${posterId}&limit=1`
      );
      const poster = posters?.[0];
      if (!poster) throw new ApiError(404, 'POSTER_NOT_FOUND', 'Generated poster not found.');

      const signedUrl = await supabaseStorageSignedUrl(
        env,
        poster.storage_bucket,
        poster.storage_path,
        900
      );
      if (!signedUrl) {
        throw new ApiError(
          503,
          'STORAGE_SIGN_FAILED',
          'Could not generate a signed download URL. Verify Supabase Storage bucket configuration.'
        );
      }
      return jsonResponse({ download_url: signedUrl, file_name: poster.file_name, expires_in: 900 });
    }

    const posterEmailMatch = path.match(/^\/api\/posters\/generated\/([0-9a-f-]{36})\/email$/i);
    if (posterEmailMatch && method === 'POST') {
      requirePermission(ctx, 'perm_generate_posters');
      const posterId = posterEmailMatch[1];

      const { data: posters } = await supabaseRest<GeneratedPoster[]>(
        env,
        `generated_posters?id=eq.${posterId}&limit=1`
      );
      const poster = posters?.[0];
      if (!poster) throw new ApiError(404, 'POSTER_NOT_FOUND', 'Generated poster not found.');

      const { data: sellers } = await supabaseRest<Seller[]>(
        env,
        `sellers?id=eq.${poster.seller_id}&limit=1`
      );
      const seller = sellers?.[0];
      if (!seller || !seller.email) {
        throw new ApiError(400, 'MISSING_SELLER_EMAIL', 'This seller does not have an email address configured.');
      }

      if (!isResendConfigured(env)) {
        return jsonResponse(
          {
            configured: false,
            sent: false,
            message: 'Resend email is not configured (RESEND_API_KEY missing). Download the poster directly or share via WhatsApp.',
          },
          200
        );
      }

      const fileData = await supabaseStorageDownloadBytes(env, poster.storage_bucket, poster.storage_path);
      if (!fileData) {
        throw new ApiError(502, 'STORAGE_READ_FAILED', 'Unable to read poster file from private storage.');
      }

      const result = await sendEmailViaResend(env, {
        to: seller.email,
        subject: `Your Namma Stores QR Poster — ${seller.shop_name} (${seller.seller_code})`,
        html: `<p>Hello ${escapeHtml(seller.owner_name)},</p><p>Attached is your print-ready Namma Stores QR poster for <strong>${escapeHtml(seller.shop_name)}</strong> (${escapeHtml(seller.seller_code)}).</p><p>Regards,<br/>Namma Stores Operations Team</p>`,
        attachments: [
          {
            filename: poster.file_name,
            content: uint8ArrayToBase64(fileData.bytes),
          },
        ],
      });

      await supabaseRest(env, `generated_posters?id=eq.${poster.id}`, {
        method: 'PATCH',
        body: {
          email_status: result.sent ? 'sent' : 'failed',
          email_message_id: result.messageId,
        },
      });

      return jsonResponse(result, result.sent ? 200 : 502);
    }

    const posterWhatsappMatch = path.match(/^\/api\/posters\/generated\/([0-9a-f-]{36})\/whatsapp$/i);
    if (posterWhatsappMatch && method === 'POST') {
      requirePermission(ctx, 'perm_generate_posters');
      const posterId = posterWhatsappMatch[1];
      await supabaseRest(env, `generated_posters?id=eq.${posterId}`, {
        method: 'PATCH',
        body: { whatsapp_status: 'share_opened' },
      });
      return jsonResponse({ whatsapp_status: 'share_opened' });
    }

    // =========================================================================
    // CATEGORIES
    // =========================================================================
    if (method === 'GET' && path === '/api/categories') {
      const { data: categories } = await supabaseRest<SellerCategory[]>(
        env,
        'seller_categories?order=sort_order.asc,name.asc'
      );
      return jsonResponse({ categories: categories || [] });
    }

    if (method === 'POST' && path === '/api/categories') {
      requirePermission(ctx, 'perm_manage_settings');
      const payload = await parseJsonBody(request, categorySchema);
      const { data: created } = await supabaseRest<SellerCategory[]>(env, 'seller_categories', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          name: payload.name,
          slug: slugify(payload.name),
          sort_order: payload.sort_order ?? 10,
          is_active: payload.is_active ?? true,
        },
      });
      return jsonResponse({ category: created?.[0] }, 201);
    }

    const catIdMatch = path.match(/^\/api\/categories\/([0-9a-f-]{36})$/i);
    if (catIdMatch) {
      const catId = catIdMatch[1];
      if (method === 'PATCH') {
        requirePermission(ctx, 'perm_manage_settings');
        const payload = await parseJsonBody(request, categorySchema.partial());
        const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (payload.name !== undefined) {
          body.name = payload.name;
          body.slug = slugify(payload.name);
        }
        if (payload.sort_order !== undefined) body.sort_order = payload.sort_order;
        if (payload.is_active !== undefined) body.is_active = payload.is_active;

        const { data: updated } = await supabaseRest<SellerCategory[]>(
          env,
          `seller_categories?id=eq.${catId}`,
          { method: 'PATCH', prefer: 'return=representation', body }
        );
        return jsonResponse({ category: updated?.[0] });
      }
      if (method === 'DELETE') {
        requirePermission(ctx, 'perm_manage_settings');
        await supabaseRest(env, `seller_categories?id=eq.${catId}`, { method: 'DELETE' });
        return jsonResponse({ deleted: true });
      }
    }

    // =========================================================================
    // TEAM MEMBERS (Owner-controlled allowlist & permissions)
    // =========================================================================
    if (method === 'GET' && path === '/api/team') {
      requirePermission(ctx, 'perm_manage_team');
      const { data: members } = await supabaseRest<TeamMember[]>(
        env,
        'team_members?order=created_at.asc'
      );
      return jsonResponse({ members: members || [], resend_configured: isResendConfigured(env) });
    }

    if (method === 'POST' && path === '/api/team/invite') {
      requireOwner(ctx);
      const payload = await parseJsonBody(request, teamInviteSchema);
      const defaults = ROLE_DEFAULT_PERMISSIONS[payload.role as TeamRole];
      const inviteToken = generateSecureToken(20);
      const loginLink = `${getAppBaseUrl(request, env)}/login?invite=${encodeURIComponent(inviteToken)}`;

      const emailResult = await sendEmailViaResend(env, {
        to: payload.email,
        subject: 'You are invited to Namma Stores Operations Console',
        html: `<p>Hello ${escapeHtml(payload.full_name)},</p><p>You have been granted <strong>${escapeHtml(payload.role)}</strong> access to the Namma Stores Seller QR &amp; Poster Console.</p><p>Sign in with your Google account (${escapeHtml(payload.email)}) at:<br/><a href="${escapeHtml(loginLink)}">${escapeHtml(loginLink)}</a></p>`,
      });

      const deliveryStatus = emailResult.configured
        ? emailResult.sent
          ? 'sent'
          : 'failed'
        : 'manual_link';

      const { data: inserted } = await supabaseRest<TeamMember[]>(env, 'team_members', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          email: payload.email,
          full_name: payload.full_name,
          role: payload.role,
          status: 'invited',
          perm_manage_team: payload.perm_manage_team ?? defaults.perm_manage_team,
          perm_manage_sellers: payload.perm_manage_sellers ?? defaults.perm_manage_sellers,
          perm_generate_qr: payload.perm_generate_qr ?? defaults.perm_generate_qr,
          perm_generate_posters: payload.perm_generate_posters ?? defaults.perm_generate_posters,
          perm_view_analytics: payload.perm_view_analytics ?? defaults.perm_view_analytics,
          perm_manage_settings: payload.perm_manage_settings ?? defaults.perm_manage_settings,
          invite_token: inviteToken,
          invite_sent_at: emailResult.sent ? new Date().toISOString() : null,
          invite_delivery_status: deliveryStatus,
          invite_message_id: emailResult.messageId,
          invited_by: ctx.member.id,
        },
      });

      const member = inserted?.[0];
      if (!member) throw new ApiError(500, 'INVITE_FAILED', 'Failed to create team member.');

      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'team_invited', 'team_member', member.id, {
        email: member.email,
        role: member.role,
        delivery_status: deliveryStatus,
      });

      return jsonResponse(
        {
          member,
          invite_link: loginLink,
          email_result: emailResult,
        },
        201
      );
    }

    const teamIdMatch = path.match(/^\/api\/team\/([0-9a-f-]{36})$/i);
    if (teamIdMatch) {
      const memberId = teamIdMatch[1];
      if (method === 'PATCH') {
        requireOwner(ctx);
        if (memberId === ctx.member.id) {
          throw new ApiError(400, 'SELF_EDIT_BLOCKED', 'Owner cannot modify their own role or suspend themselves.');
        }
        const payload = await parseJsonBody(request, teamUpdateSchema);
        const { data: updated } = await supabaseRest<TeamMember[]>(
          env,
          `team_members?id=eq.${memberId}&role=neq.OWNER`,
          {
            method: 'PATCH',
            prefer: 'return=representation',
            body: { ...payload, updated_at: new Date().toISOString() },
          }
        );
        const member = updated?.[0];
        if (!member) throw new ApiError(404, 'MEMBER_NOT_FOUND', 'Team member not found.');
        await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'team_updated', 'team_member', member.id, {
          role: member.role,
          status: member.status,
        });
        return jsonResponse({ member });
      }
      if (method === 'DELETE') {
        requireOwner(ctx);
        if (memberId === ctx.member.id) {
          throw new ApiError(400, 'SELF_DELETE_BLOCKED', 'Owner cannot remove themselves.');
        }
        await supabaseRest(env, `team_members?id=eq.${memberId}&role=neq.OWNER`, { method: 'DELETE' });
        await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'team_removed', 'team_member', memberId);
        return jsonResponse({ deleted: true });
      }
    }

    const teamResendMatch = path.match(/^\/api\/team\/([0-9a-f-]{36})\/resend$/i);
    if (teamResendMatch && method === 'POST') {
      requireOwner(ctx);
      const memberId = teamResendMatch[1];
      const { data: members } = await supabaseRest<TeamMember[]>(
        env,
        `team_members?id=eq.${memberId}&limit=1`
      );
      const target = members?.[0];
      if (!target) throw new ApiError(404, 'MEMBER_NOT_FOUND', 'Team member not found.');

      const inviteToken = target.invite_token || generateSecureToken(20);
      const loginLink = `${getAppBaseUrl(request, env)}/login?invite=${encodeURIComponent(inviteToken)}`;
      const emailResult = await sendEmailViaResend(env, {
        to: target.email,
        subject: 'Reminder: Your Namma Stores Console Access',
        html: `<p>Hello ${escapeHtml(target.full_name || target.email)},</p><p>Sign in with Google at <a href="${escapeHtml(loginLink)}">${escapeHtml(loginLink)}</a>.</p>`,
      });

      const deliveryStatus = emailResult.configured
        ? emailResult.sent
          ? 'sent'
          : 'failed'
        : 'manual_link';

      await supabaseRest(env, `team_members?id=eq.${memberId}`, {
        method: 'PATCH',
        body: {
          invite_token: inviteToken,
          invite_sent_at: emailResult.sent ? new Date().toISOString() : target.invite_sent_at,
          invite_delivery_status: deliveryStatus,
          invite_message_id: emailResult.messageId || target.invite_message_id,
          updated_at: new Date().toISOString(),
        },
      });

      return jsonResponse({ invite_link: loginLink, email_result: emailResult, delivery_status: deliveryStatus });
    }

    // =========================================================================
    // BRAND ASSETS
    // =========================================================================
    if (method === 'GET' && path === '/api/brand') {
      const { data: assets } = await supabaseRest<BrandAsset[]>(env, 'brand_assets?order=variant.asc');
      const withSigned = await Promise.all(
        (assets || []).map(async (asset) => ({
          ...asset,
          signed_url: await supabaseStorageSignedUrl(env, asset.storage_bucket, asset.storage_path, 3600),
        }))
      );
      return jsonResponse({ assets: withSigned });
    }

    if (method === 'POST' && path === '/api/brand/upload') {
      requireOwner(ctx);
      const formData = await request.formData();
      const variant = String(formData.get('variant') || '');
      const file = formData.get('file');

      if (variant !== 'light_logo' && variant !== 'dark_logo') {
        throw new ApiError(400, 'INVALID_VARIANT', 'variant must be light_logo or dark_logo.');
      }
      if (!(file instanceof File)) {
        throw new ApiError(400, 'MISSING_FILE', 'Logo file is required.');
      }
      if (!['image/svg+xml', 'image/png', 'image/jpeg'].includes(file.type)) {
        throw new ApiError(400, 'INVALID_MIME', 'Logo must be SVG, PNG, or JPG.');
      }
      if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
        throw new ApiError(400, 'INVALID_SIZE', 'Logo file must be under 5 MB.');
      }

      const ext = file.type === 'image/svg+xml' ? 'svg' : file.type === 'image/jpeg' ? 'jpg' : 'png';
      const storagePath = `${variant}-${Date.now()}.${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());

      await supabaseStorageUpload(env, 'brand-assets', storagePath, bytes, file.type);

      const { data: upserted } = await supabaseRest<BrandAsset[]>(
        env,
        'brand_assets?on_conflict=variant',
        {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=representation',
          body: {
            variant,
            storage_bucket: 'brand-assets',
            storage_path: storagePath,
            file_name: file.name,
            mime_type: file.type,
            file_size_bytes: file.size,
            is_active: true,
            uploaded_by: ctx.member.id,
            updated_at: new Date().toISOString(),
          },
        }
      );

      const asset = upserted?.[0];
      const signedUrl = await supabaseStorageSignedUrl(env, 'brand-assets', storagePath, 3600);
      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'brand_logo_updated', 'brand_asset', variant);

      return jsonResponse({ asset: asset ? { ...asset, signed_url: signedUrl } : null });
    }

    // =========================================================================
    // PLATFORM SETTINGS & SYSTEM HEALTH
    // =========================================================================
    if (method === 'GET' && path === '/api/settings') {
      const { data: rows } = await supabaseRest<PlatformSettings[]>(env, 'platform_settings?id=eq.1&limit=1');
      return jsonResponse({
        settings: rows?.[0] || null,
        resend_configured: isResendConfigured(env),
      });
    }

    if (method === 'PATCH' && path === '/api/settings') {
      requirePermission(ctx, 'perm_manage_settings');
      const payload = await parseJsonBody(request, settingsSchema);
      const appBase = getAppBaseUrl(request, env);

      if (payload.default_qr_destination && !validateSafeDestinationUrl(payload.default_qr_destination, appBase)) {
        throw new ApiError(400, 'INVALID_URL', 'Default QR destination must be a valid URL or relative path.');
      }

      const { data: updated } = await supabaseRest<PlatformSettings[]>(env, 'platform_settings?id=eq.1', {
        method: 'PATCH',
        prefer: 'return=representation',
        body: {
          ...payload,
          updated_by: ctx.member.id,
          updated_at: new Date().toISOString(),
        },
      });
      await logActivity(env, { id: ctx.member.id, email: ctx.email }, 'settings_updated', 'platform_settings', '1');
      return jsonResponse({ settings: updated?.[0] });
    }

    if (method === 'GET' && path === '/api/settings/health') {
      const supabaseReady = isSupabaseConfigured(env);
      let dbReachable = false;
      let bMasters = false;
      let bBrand = false;
      let bPosters = false;

      if (supabaseReady) {
        try {
          await supabaseRest(env, 'platform_settings?id=eq.1&select=id&limit=1');
          dbReachable = true;
        } catch {
          dbReachable = false;
        }
        [bMasters, bBrand, bPosters] = await Promise.all([
          supabaseCheckBucket(env, 'poster-masters'),
          supabaseCheckBucket(env, 'brand-assets'),
          supabaseCheckBucket(env, 'seller-posters'),
        ]);
      }

      const health: SystemHealthStatus = {
        cloudflare_worker: true,
        supabase_configured: supabaseReady,
        database_reachable: dbReachable,
        storage_buckets: {
          poster_masters: bMasters,
          brand_assets: bBrand,
          seller_posters: bPosters,
        },
        owner_email_configured: Boolean(env.OWNER_EMAIL?.trim()),
        resend_configured: isResendConfigured(env),
        resend_webhook_configured: Boolean(env.RESEND_WEBHOOK_SECRET?.trim()),
        checked_at: new Date().toISOString(),
      };

      return jsonResponse({ health });
    }

    if (method === 'POST' && path === '/api/settings/test-email') {
      requirePermission(ctx, 'perm_manage_settings');
      const body = (await request.json()) as { to?: string };
      const targetEmail = (body.to || ctx.email).trim();
      const result = await sendEmailViaResend(env, {
        to: targetEmail,
        subject: 'Namma Stores — Test Email Configuration',
        html: `<p>This is a verification email from <strong>Namma Stores Operations Console</strong>.</p><p>Sent at ${new Date().toISOString()}.</p>`,
      });
      return jsonResponse(result, result.configured && !result.sent ? 502 : 200);
    }

    return jsonResponse({ error: 'API endpoint not found.', code: 'NOT_FOUND' }, 404);
  } catch (err) {
    if (err instanceof ApiError) {
      return jsonResponse({ error: err.message, code: err.code }, err.status);
    }
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : 'Unexpected server error.',
        code: 'INTERNAL_ERROR',
      },
      500
    );
  }
}

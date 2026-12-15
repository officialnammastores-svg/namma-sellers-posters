import {
  DEFAULT_EN_LAYOUT,
  DEFAULT_KN_LAYOUT,
  ROLE_DEFAULT_PERMISSIONS,
  type ActivityLog,
  type BrandAsset,
  type GeneratedPoster,
  type PlatformSettings,
  type PosterDesignSlot,
  type PosterFormat,
  type PosterLanguage,
  type PosterMasterVersion,
  type PosterSlotKey,
  type Seller,
  type SellerCategory,
  type SellerQrCode,
  type SystemHealthStatus,
  type TeamMember,
  type TeamRole,
} from '../types/domain';
import { ClientApiError } from './apiError';
import { canEnableDevPreview, type DevPreviewEnvLike } from './devPreviewGuard';

interface PreviewState {
  nextSellerNumber: number;
  categories: SellerCategory[];
  sellers: Seller[];
  qrCodes: SellerQrCode[];
  slots: PosterDesignSlot[];
  generatedPosters: GeneratedPoster[];
  posterBlobUrls: Map<string, string>;
  brandAssets: BrandAsset[];
  teamMembers: TeamMember[];
  settings: PlatformSettings;
  activities: ActivityLog[];
}

export function createSimulatedPreviewOwner(): TeamMember {
  const now = new Date().toISOString();
  return {
    id: 'preview-owner-0000-0000-000000000001',
    auth_user_id: null,
    email: 'preview-owner@nammastores.local',
    full_name: 'Development Preview (Simulated Owner)',
    role: 'OWNER',
    status: 'active',
    perm_manage_team: true,
    perm_manage_sellers: true,
    perm_generate_qr: true,
    perm_generate_posters: true,
    perm_view_analytics: true,
    perm_manage_settings: true,
    invite_token: null,
    invite_sent_at: null,
    invite_delivery_status: 'not_sent',
    invite_message_id: null,
    invited_by: null,
    last_login_at: now,
    created_at: now,
    updated_at: now,
  };
}

function makeUuid(prefix: string, seq: number): string {
  const suffix = String(seq).padStart(12, '0');
  return `${prefix}-0000-4000-8000-${suffix}`;
}

function slugifyLocal(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'preview-store'
  );
}

function createInitialPreviewState(): PreviewState {
  const now = new Date();
  const isoNow = now.toISOString();
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const twoDaysAgo = new Date(now.getTime() - 2 * 86_400_000).toISOString();

  const categories: SellerCategory[] = [
    { id: makeUuid('10000000', 1), name: 'Grocery', slug: 'grocery', sort_order: 1, is_active: true, created_at: twoDaysAgo, updated_at: twoDaysAgo },
    { id: makeUuid('10000000', 2), name: 'Fruits and Vegetables', slug: 'fruits-and-vegetables', sort_order: 2, is_active: true, created_at: twoDaysAgo, updated_at: twoDaysAgo },
    { id: makeUuid('10000000', 3), name: 'Chicken and Meat', slug: 'chicken-and-meat', sort_order: 3, is_active: true, created_at: twoDaysAgo, updated_at: twoDaysAgo },
    { id: makeUuid('10000000', 4), name: 'Seafood', slug: 'seafood', sort_order: 4, is_active: true, created_at: twoDaysAgo, updated_at: twoDaysAgo },
    { id: makeUuid('10000000', 5), name: 'Flowers and Pooja', slug: 'flowers-and-pooja', sort_order: 5, is_active: true, created_at: twoDaysAgo, updated_at: twoDaysAgo },
    { id: makeUuid('10000000', 6), name: 'Other', slug: 'other', sort_order: 6, is_active: true, created_at: twoDaysAgo, updated_at: twoDaysAgo },
  ];

  const seller1Id = makeUuid('20000000', 1);
  const seller2Id = makeUuid('20000000', 2);
  const qr1Id = makeUuid('30000000', 1);
  const qr2Id = makeUuid('30000000', 2);

  const qrCodes: SellerQrCode[] = [
    {
      id: qr1Id,
      seller_id: seller1Id,
      token: 'preview_token_ns001_primary',
      token_hash: 'preview_hash_ns001_primary',
      is_primary: true,
      campaign_name: 'Primary Storefront (Preview)',
      destination_url: '',
      is_active: true,
      scan_count: 14,
      unique_visitor_count: 9,
      created_by: null,
      created_at: twoDaysAgo,
      updated_at: dayAgo,
      seller_code: 'NS001',
      shop_name: '[Preview] Sri Lakshmi Fresh Mart',
      seller_status: 'active',
    },
    {
      id: qr2Id,
      seller_id: seller2Id,
      token: 'preview_token_ns002_primary',
      token_hash: 'preview_hash_ns002_primary',
      is_primary: true,
      campaign_name: 'Primary Storefront (Preview)',
      destination_url: '',
      is_active: true,
      scan_count: 7,
      unique_visitor_count: 5,
      created_by: null,
      created_at: dayAgo,
      updated_at: isoNow,
      seller_code: 'NS002',
      shop_name: '[Preview] Malnad Fruits & Vegetables',
      seller_status: 'active',
    },
  ];

  const sellers: Seller[] = [
    {
      id: seller1Id,
      seller_code: 'NS001',
      slug: 'preview-sri-lakshmi-fresh',
      shop_name: '[Preview] Sri Lakshmi Fresh Mart',
      shop_name_kn: 'ಶ್ರೀ ಲಕ್ಷ್ಮೀ ಫ್ರೆಶ್ ಮಾರ್ಟ್ (ಪ್ರಿವ್ಯೂ)',
      owner_name: 'Ramesh Kumar (Preview)',
      mobile_number: '+91 98450 00001',
      whatsapp_number: '+91 98450 00001',
      email: 'preview.seller1@nammastores.local',
      shop_address: '4th Block, Jayanagar, Bengaluru',
      area: 'Jayanagar',
      city: 'Bengaluru',
      category_id: categories[0].id,
      category_name: 'Grocery',
      status: 'active',
      notes: 'In-memory sample record for UI preview only. Not stored in Supabase.',
      created_by: null,
      created_at: twoDaysAgo,
      updated_at: dayAgo,
      primary_qr: qrCodes[0],
      total_scans: 14,
      unique_visitors: 9,
    },
    {
      id: seller2Id,
      seller_code: 'NS002',
      slug: 'preview-malnad-fruits',
      shop_name: '[Preview] Malnad Fruits & Vegetables',
      shop_name_kn: 'ಮಲೆನಾಡು ಹಣ್ಣು ಮತ್ತು ತರಕಾರಿ (ಪ್ರಿವ್ಯೂ)',
      owner_name: 'Lakshmi Devi (Preview)',
      mobile_number: '+91 98450 00002',
      whatsapp_number: '+91 98450 00002',
      email: 'preview.seller2@nammastores.local',
      shop_address: '80 Feet Road, Indiranagar, Bengaluru',
      area: 'Indiranagar',
      city: 'Bengaluru',
      category_id: categories[1].id,
      category_name: 'Fruits and Vegetables',
      status: 'active',
      notes: 'In-memory sample record for UI preview only. Not stored in Supabase.',
      created_by: null,
      created_at: dayAgo,
      updated_at: isoNow,
      primary_qr: qrCodes[1],
      total_scans: 7,
      unique_visitors: 5,
    },
  ];

  const enMasterId = makeUuid('40000000', 1);
  const knMasterId = makeUuid('40000000', 2);

  const enMaster: PosterMasterVersion = {
    id: enMasterId,
    slot_key: 'design_1',
    language: 'en',
    version_number: 2,
    status: 'published',
    storage_bucket: 'poster-masters',
    storage_path: '',
    fallback_public_path: '/assets/aistudio/namma_stores_en_master_v2.png',
    file_name: 'namma_stores_en_master_v2.png',
    mime_type: 'image/png',
    file_size_bytes: 0,
    layout_config: DEFAULT_EN_LAYOUT,
    created_by: null,
    published_at: twoDaysAgo,
    created_at: twoDaysAgo,
  };

  const knMaster: PosterMasterVersion = {
    id: knMasterId,
    slot_key: 'design_1',
    language: 'kn',
    version_number: 2,
    status: 'published',
    storage_bucket: 'poster-masters',
    storage_path: '',
    fallback_public_path: '/assets/aistudio/namma_stores_kn_master_v2.png',
    file_name: 'namma_stores_kn_master_v2.png',
    mime_type: 'image/png',
    file_size_bytes: 0,
    layout_config: DEFAULT_KN_LAYOUT,
    created_by: null,
    published_at: twoDaysAgo,
    created_at: twoDaysAgo,
  };

  const slots: PosterDesignSlot[] = [
    {
      slot_key: 'design_1',
      label: 'Design 1 — Official v2 Master',
      active_en_version_id: enMasterId,
      active_kn_version_id: knMasterId,
      is_active_for_new_sellers: true,
      updated_at: twoDaysAgo,
      versions: [enMaster, knMaster],
    },
    {
      slot_key: 'design_2',
      label: 'Design 2 — Seasonal / Alternate',
      active_en_version_id: null,
      active_kn_version_id: null,
      is_active_for_new_sellers: false,
      updated_at: twoDaysAgo,
      versions: [],
    },
    {
      slot_key: 'design_3',
      label: 'Design 3 — Counter / Custom',
      active_en_version_id: null,
      active_kn_version_id: null,
      is_active_for_new_sellers: false,
      updated_at: twoDaysAgo,
      versions: [],
    },
  ];

  const owner = createSimulatedPreviewOwner();
  const teamMembers: TeamMember[] = [
    owner,
    {
      id: makeUuid('50000000', 2),
      auth_user_id: null,
      email: 'preview-ops@nammastores.local',
      full_name: 'Operations Admin (Preview)',
      role: 'ADMIN',
      status: 'active',
      ...ROLE_DEFAULT_PERMISSIONS.ADMIN,
      invite_token: null,
      invite_sent_at: null,
      invite_delivery_status: 'manual_link',
      invite_message_id: null,
      invited_by: owner.id,
      last_login_at: dayAgo,
      created_at: twoDaysAgo,
      updated_at: dayAgo,
    },
    {
      id: makeUuid('50000000', 3),
      auth_user_id: null,
      email: 'preview-marketing@nammastores.local',
      full_name: 'Poster Designer (Preview)',
      role: 'MARKETING',
      status: 'invited',
      ...ROLE_DEFAULT_PERMISSIONS.MARKETING,
      invite_token: 'preview_invite_token',
      invite_sent_at: null,
      invite_delivery_status: 'manual_link',
      invite_message_id: null,
      invited_by: owner.id,
      last_login_at: null,
      created_at: dayAgo,
      updated_at: dayAgo,
    },
  ];

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const settings: PlatformSettings = {
    id: 1,
    brand_name: 'Namma Stores',
    app_url: origin,
    default_qr_destination: '/s/:slug',
    attribution_window_days: 30,
    qr_error_correction: 'H',
    qr_quiet_zone: 4,
    default_poster_format: 'a4',
    marketplace_connected: false,
    updated_at: isoNow,
  };

  const activities: ActivityLog[] = [
    {
      id: makeUuid('60000000', 1),
      actor_id: owner.id,
      actor_email: owner.email,
      action: 'development_preview_session_started',
      entity_type: 'workspace',
      entity_id: 'preview',
      metadata: { preview_only: true },
      created_at: isoNow,
    },
  ];

  return {
    nextSellerNumber: 3,
    categories,
    sellers,
    qrCodes,
    slots,
    generatedPosters: [],
    posterBlobUrls: new Map(),
    brandAssets: [],
    teamMembers,
    settings,
    activities,
  };
}

let state: PreviewState = createInitialPreviewState();

export function resetDevPreviewState(): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const url of state.posterBlobUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  }
  state = createInitialPreviewState();
}

export function getDevPreviewCounts(): { sellers: number; active_qrs: number } {
  return {
    sellers: state.sellers.length,
    active_qrs: state.qrCodes.filter((q) => q.is_active).length,
  };
}

function recordPreviewActivity(action: string, entityType: string, entityId: string): void {
  state.activities.unshift({
    id: `preview-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    actor_id: state.teamMembers[0]?.id || null,
    actor_email: 'preview-owner@nammastores.local',
    action: `[preview] ${action}`,
    entity_type: entityType,
    entity_id: entityId,
    metadata: { preview_only: true },
    created_at: new Date().toISOString(),
  });
}

function buildPreviewAnalyticsSummary(sellerIdFilter?: string) {
  const filteredSellers = sellerIdFilter
    ? state.sellers.filter((s) => s.id === sellerIdFilter)
    : state.sellers;

  const totalValid = filteredSellers.reduce((acc, s) => acc + (s.total_scans || 0), 0);
  const totalUnique = filteredSellers.reduce((acc, s) => acc + (s.unique_visitors || 0), 0);
  const sellersWithScans = filteredSellers.filter((s) => (s.total_scans || 0) > 0).length;

  const today = new Date();
  const fmtDay = (offset: number) =>
    new Date(today.getTime() - offset * 86_400_000).toISOString().slice(0, 10);

  return {
    raw_requests: totalValid + (totalValid > 0 ? 3 : 0),
    valid_redirects: totalValid,
    unique_visitors: totalUnique,
    sellers_with_scans: sellersWithScans,
    registrations: 0,
    first_orders: 0,
    repeat_orders: 0,
    marketplace_connected: false,
    daily_trend:
      totalValid > 0
        ? [
            { day: fmtDay(2), total_scans: Math.max(1, Math.floor(totalValid * 0.25)), unique_visitors: Math.max(1, Math.floor(totalUnique * 0.3)) },
            { day: fmtDay(1), total_scans: Math.max(1, Math.floor(totalValid * 0.35)), unique_visitors: Math.max(1, Math.floor(totalUnique * 0.35)) },
            { day: fmtDay(0), total_scans: Math.max(1, totalValid - Math.floor(totalValid * 0.6)), unique_visitors: Math.max(1, totalUnique - Math.floor(totalUnique * 0.65)) },
          ]
        : [],
    seller_breakdown: filteredSellers.map((s) => ({
      seller_id: s.id,
      seller_code: s.seller_code,
      shop_name: s.shop_name,
      area: s.area,
      category_name: s.category_name || 'Uncategorized',
      status: s.status,
      total_scans: s.total_scans || 0,
      unique_visitors: s.unique_visitors || 0,
      last_scanned_at: s.updated_at,
    })),
  };
}

/**
 * In-memory API adapter for Development Preview Mode.
 * Strictly blocked unless `canEnableDevPreview()` is true.
 * Never performs any network request, Supabase call, Storage upload, or browser storage write.
 */
export async function handleDevPreviewRequest<T>(
  rawPath: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    formData?: FormData;
    envOverride?: DevPreviewEnvLike;
  } = {}
): Promise<T> {
  if (!canEnableDevPreview(options.envOverride)) {
    throw new ClientApiError(403, 'PREVIEW_DISABLED', 'Development preview is disabled outside development mode.');
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const parsed = new URL(rawPath, origin);
  const path = parsed.pathname;
  const method = (options.method || 'GET').toUpperCase();
  const nowIso = new Date().toISOString();

  // Public brand
  if (method === 'GET' && path === '/api/public/brand') {
    const light = state.brandAssets.find((a) => a.variant === 'light_logo');
    const dark = state.brandAssets.find((a) => a.variant === 'dark_logo');
    return {
      brand_name: state.settings.brand_name,
      light_logo_url: light?.signed_url || null,
      dark_logo_url: dark?.signed_url || null,
    } as T;
  }

  // Overview
  if (method === 'GET' && path === '/api/overview') {
    const summary = buildPreviewAnalyticsSummary();
    return {
      range: {
        start: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        end: nowIso,
      },
      metrics: {
        total_sellers: state.sellers.length,
        active_qr_codes: state.qrCodes.filter((q) => q.is_active).length,
        total_qr_scans: summary.valid_redirects,
        unique_visitors: summary.unique_visitors,
        customer_registrations: 0,
        first_orders_attributed: 0,
        marketplace_connected: false,
      },
      seller_performance: summary.seller_breakdown,
      top_sellers: summary.seller_breakdown.filter((s) => s.unique_visitors > 0).slice(0, 5),
      recent_activity: state.activities.slice(0, 12),
    } as T;
  }

  // Sellers list
  if (method === 'GET' && path === '/api/sellers') {
    const search = (parsed.searchParams.get('search') || '').trim().toLowerCase();
    const catId = (parsed.searchParams.get('category_id') || '').trim();
    const statusFilter = (parsed.searchParams.get('status') || '').trim();
    let list = [...state.sellers];
    if (search) {
      list = list.filter(
        (s) =>
          s.shop_name.toLowerCase().includes(search) ||
          s.seller_code.toLowerCase().includes(search) ||
          s.owner_name.toLowerCase().includes(search) ||
          s.mobile_number.toLowerCase().includes(search) ||
          s.area.toLowerCase().includes(search)
      );
    }
    if (catId) list = list.filter((s) => s.category_id === catId);
    if (statusFilter === 'active' || statusFilter === 'inactive') {
      list = list.filter((s) => s.status === statusFilter);
    }
    return { sellers: list, total: list.length } as T;
  }

  // Create seller (in-memory only)
  if (method === 'POST' && path === '/api/sellers') {
    const body = (options.body || {}) as Record<string, unknown>;
    const seq = state.nextSellerNumber++;
    const code = seq < 1000 ? `NS${String(seq).padStart(3, '0')}` : `NS${seq}`;
    const sellerId = makeUuid('20000000', seq);
    const qrId = makeUuid('30000000', state.qrCodes.length + 1);
    const shopName = String(body.shop_name || 'New Preview Shop').trim();
    const slug = `${slugifyLocal(shopName)}-${code.toLowerCase()}`;
    const categoryId = body.category_id ? String(body.category_id) : null;
    const categoryName = state.categories.find((c) => c.id === categoryId)?.name || 'Uncategorized';
    const status = body.status === 'inactive' ? 'inactive' : 'active';

    const primaryQr: SellerQrCode = {
      id: qrId,
      seller_id: sellerId,
      token: `preview_token_${code.toLowerCase()}_${Date.now().toString(36)}`,
      token_hash: `preview_hash_${code.toLowerCase()}`,
      is_primary: true,
      campaign_name: 'Primary Storefront (Preview)',
      destination_url: String(body.destination_url || ''),
      is_active: status === 'active',
      scan_count: 0,
      unique_visitor_count: 0,
      created_by: null,
      created_at: nowIso,
      updated_at: nowIso,
      seller_code: code,
      shop_name: shopName,
      seller_status: status,
    };

    const seller: Seller = {
      id: sellerId,
      seller_code: code,
      slug,
      shop_name: shopName,
      shop_name_kn: String(body.shop_name_kn || ''),
      owner_name: String(body.owner_name || ''),
      mobile_number: String(body.mobile_number || ''),
      whatsapp_number: String(body.whatsapp_number || ''),
      email: String(body.email || ''),
      shop_address: String(body.shop_address || ''),
      area: String(body.area || ''),
      city: String(body.city || 'Bengaluru'),
      category_id: categoryId,
      category_name: categoryName,
      status,
      notes: String(body.notes || ''),
      created_by: null,
      created_at: nowIso,
      updated_at: nowIso,
      primary_qr: primaryQr,
      total_scans: 0,
      unique_visitors: 0,
    };

    state.sellers.unshift(seller);
    state.qrCodes.unshift(primaryQr);
    recordPreviewActivity('seller_created', 'seller', seller.id);
    return { seller, primary_qr: primaryQr } as T;
  }

  // Seller detail / update
  const sellerMatch = path.match(/^\/api\/sellers\/([^/]+)$/);
  if (sellerMatch) {
    const id = sellerMatch[1];
    const seller = state.sellers.find((s) => s.id === id);
    if (!seller) throw new ClientApiError(404, 'SELLER_NOT_FOUND', 'Preview seller not found.');

    if (method === 'GET') {
      return {
        seller,
        qr_codes: state.qrCodes.filter((q) => q.seller_id === id),
        posters: state.generatedPosters.filter((p) => p.seller_id === id),
      } as T;
    }
    if (method === 'PATCH') {
      const body = (options.body || {}) as Record<string, unknown>;
      Object.assign(seller, {
        shop_name: body.shop_name !== undefined ? String(body.shop_name) : seller.shop_name,
        shop_name_kn: body.shop_name_kn !== undefined ? String(body.shop_name_kn) : seller.shop_name_kn,
        owner_name: body.owner_name !== undefined ? String(body.owner_name) : seller.owner_name,
        mobile_number: body.mobile_number !== undefined ? String(body.mobile_number) : seller.mobile_number,
        whatsapp_number: body.whatsapp_number !== undefined ? String(body.whatsapp_number) : seller.whatsapp_number,
        email: body.email !== undefined ? String(body.email) : seller.email,
        shop_address: body.shop_address !== undefined ? String(body.shop_address) : seller.shop_address,
        area: body.area !== undefined ? String(body.area) : seller.area,
        city: body.city !== undefined ? String(body.city) : seller.city,
        category_id: body.category_id !== undefined ? (body.category_id ? String(body.category_id) : null) : seller.category_id,
        status: body.status === 'inactive' || body.status === 'active' ? body.status : seller.status,
        notes: body.notes !== undefined ? String(body.notes) : seller.notes,
        updated_at: nowIso,
      });
      seller.category_name =
        state.categories.find((c) => c.id === seller.category_id)?.name || 'Uncategorized';

      for (const qr of state.qrCodes) {
        if (qr.seller_id === seller.id) {
          qr.shop_name = seller.shop_name;
          qr.seller_status = seller.status;
          if (seller.status === 'inactive') qr.is_active = false;
          if (seller.status === 'active' && qr.is_primary) qr.is_active = true;
        }
      }
      recordPreviewActivity('seller_updated', 'seller', seller.id);
      return { seller } as T;
    }
  }

  // QR codes
  if (method === 'GET' && path === '/api/qr-codes') {
    const sellerId = parsed.searchParams.get('seller_id') || '';
    const list = sellerId ? state.qrCodes.filter((q) => q.seller_id === sellerId) : state.qrCodes;
    return { qr_codes: list } as T;
  }

  if (method === 'POST' && path === '/api/qr-codes') {
    const body = (options.body || {}) as Record<string, unknown>;
    const seller = state.sellers.find((s) => s.id === String(body.seller_id || ''));
    if (!seller) throw new ClientApiError(404, 'SELLER_NOT_FOUND', 'Select a valid seller.');
    const qr: SellerQrCode = {
      id: makeUuid('30000000', state.qrCodes.length + 1),
      seller_id: seller.id,
      token: `preview_campaign_${Date.now().toString(36)}`,
      token_hash: `preview_campaign_hash_${Date.now().toString(36)}`,
      is_primary: false,
      campaign_name: String(body.campaign_name || 'Campaign QR (Preview)'),
      destination_url: String(body.destination_url || ''),
      is_active: true,
      scan_count: 0,
      unique_visitor_count: 0,
      created_by: null,
      created_at: nowIso,
      updated_at: nowIso,
      seller_code: seller.seller_code,
      shop_name: seller.shop_name,
      seller_status: seller.status,
    };
    state.qrCodes.unshift(qr);
    recordPreviewActivity('campaign_qr_created', 'qr_code', qr.id);
    return { qr_code: qr } as T;
  }

  const qrVerifyMatch = path.match(/^\/api\/qr-codes\/([^/]+)\/verify$/);
  if (method === 'GET' && qrVerifyMatch) {
    const qr = state.qrCodes.find((q) => q.id === qrVerifyMatch[1]);
    if (!qr) throw new ClientApiError(404, 'QR_NOT_FOUND', 'Preview QR not found.');
    const seller = state.sellers.find((s) => s.id === qr.seller_id);
    const active = qr.is_active && qr.seller_status === 'active';
    return {
      valid: true,
      active,
      resolved_destination: active ? `${origin}/s/${seller?.slug || 'preview-store'}` : null,
      reason: active
        ? 'Development preview check: QR configuration is valid (in-memory only).'
        : 'QR code or seller is currently inactive.',
    } as T;
  }

  const qrScansMatch = path.match(/^\/api\/qr-codes\/([^/]+)\/scans$/);
  if (method === 'GET' && qrScansMatch) {
    return {
      scans: [
        {
          id: 'preview-scan-1',
          visitor_hash: 'preview_hash_a1b2c3d4',
          is_bot: false,
          is_duplicate: false,
          is_valid_redirect: true,
          country_code: 'IN',
          referrer: 'direct',
          scanned_at: nowIso,
        },
      ],
    } as T;
  }

  const qrIdMatch = path.match(/^\/api\/qr-codes\/([^/]+)$/);
  if (qrIdMatch && method === 'PATCH') {
    const qr = state.qrCodes.find((q) => q.id === qrIdMatch[1]);
    if (!qr) throw new ClientApiError(404, 'QR_NOT_FOUND', 'Preview QR not found.');
    const body = (options.body || {}) as Record<string, unknown>;
    if (typeof body.is_active === 'boolean') qr.is_active = body.is_active;
    if (typeof body.campaign_name === 'string') qr.campaign_name = body.campaign_name;
    if (typeof body.destination_url === 'string') qr.destination_url = body.destination_url;
    qr.updated_at = nowIso;
    recordPreviewActivity('qr_updated', 'qr_code', qr.id);
    return { qr_code: qr } as T;
  }

  // Analytics
  if (method === 'GET' && path === '/api/analytics') {
    const sellerId = parsed.searchParams.get('seller_id') || undefined;
    const summary = buildPreviewAnalyticsSummary(sellerId);
    return {
      range: {
        start: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        end: nowIso,
      },
      summary,
      unique_scan_ledger: state.sellers
        .filter((s) => !sellerId || s.id === sellerId)
        .map((s, idx) => ({
          id: `preview-ledger-${idx + 1}`,
          seller_code: s.seller_code,
          shop_name: s.shop_name,
          area: s.area,
          visitor_short: `prev_${String(idx + 1).padStart(4, '0')}`,
          first_seen_at: s.created_at,
          last_seen_at: s.updated_at,
          scan_count: s.total_scans || 1,
          attribution_expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        })),
    } as T;
  }

  // Poster slots & master versions
  if (method === 'GET' && path === '/api/posters/slots') {
    return { slots: state.slots } as T;
  }

  if (method === 'POST' && path === '/api/posters/masters') {
    const fd = options.formData;
    const slotKey = String(fd?.get('slot_key') || 'design_1') as PosterSlotKey;
    const language = (String(fd?.get('language') || 'en') === 'kn' ? 'kn' : 'en') as PosterLanguage;
    const file = fd?.get('file');
    const slot = state.slots.find((s) => s.slot_key === slotKey);
    if (!slot) throw new ClientApiError(404, 'SLOT_NOT_FOUND', 'Design slot not found.');
    const existing = (slot.versions || []).filter((v) => v.language === language);
    const nextNum = existing.reduce((m, v) => Math.max(m, v.version_number), 0) + 1;

    let previewUrl: string | null = null;
    let fileName = `preview-${slotKey}-${language}-v${nextNum}.png`;
    let mimeType = 'image/png';
    let fileSize = 0;

    if (file instanceof File) {
      fileName = file.name;
      mimeType = file.type || 'image/png';
      fileSize = file.size;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        previewUrl = URL.createObjectURL(file);
      }
    }

    const version: PosterMasterVersion = {
      id: makeUuid('40000000', Date.now() % 1_000_000),
      slot_key: slotKey,
      language,
      version_number: nextNum,
      status: 'draft',
      storage_bucket: 'poster-masters',
      storage_path: '',
      fallback_public_path: '',
      file_name: fileName,
      mime_type: mimeType,
      file_size_bytes: fileSize,
      layout_config: language === 'kn' ? DEFAULT_KN_LAYOUT : DEFAULT_EN_LAYOUT,
      created_by: null,
      published_at: null,
      created_at: nowIso,
      signed_url: previewUrl,
    };
    slot.versions = [version, ...(slot.versions || [])];
    recordPreviewActivity('master_draft_uploaded_in_memory', 'poster_master', version.id);
    return { version } as T;
  }

  const slotActivateMatch = path.match(/^\/api\/posters\/slots\/(design_[123])\/activate$/);
  if (method === 'POST' && slotActivateMatch) {
    const key = slotActivateMatch[1] as PosterSlotKey;
    const slot = state.slots.find((s) => s.slot_key === key);
    if (!slot || !slot.active_en_version_id || !slot.active_kn_version_id) {
      throw new ClientApiError(
        400,
        'INCOMPLETE_PAIR',
        'Both English and Kannada published master versions are required before activating a design slot.'
      );
    }
    for (const s of state.slots) {
      s.is_active_for_new_sellers = s.slot_key === key;
    }
    recordPreviewActivity('poster_slot_activated', 'poster_slot', key);
    return { activated: key } as T;
  }

  const masterRollbackMatch = path.match(/^\/api\/posters\/masters\/([^/]+)\/rollback$/);
  if (method === 'POST' && masterRollbackMatch) {
    const versionId = masterRollbackMatch[1];
    for (const slot of state.slots) {
      const target = (slot.versions || []).find((v) => v.id === versionId);
      if (target) {
        target.status = 'published';
        target.published_at = nowIso;
        if (target.language === 'en') slot.active_en_version_id = target.id;
        else slot.active_kn_version_id = target.id;
        return { rolled_back: target } as T;
      }
    }
    throw new ClientApiError(404, 'MASTER_NOT_FOUND', 'Preview master version not found.');
  }

  const masterPatchMatch = path.match(/^\/api\/posters\/masters\/([^/]+)$/);
  if (method === 'PATCH' && masterPatchMatch) {
    const versionId = masterPatchMatch[1];
    const body = (options.body || {}) as {
      status?: 'draft' | 'published' | 'archived';
      layout_config?: PosterMasterVersion['layout_config'];
    };
    for (const slot of state.slots) {
      const target = (slot.versions || []).find((v) => v.id === versionId);
      if (target) {
        if (body.layout_config) target.layout_config = body.layout_config;
        if (body.status) {
          target.status = body.status;
          if (body.status === 'published') {
            target.published_at = nowIso;
            if (target.language === 'en') slot.active_en_version_id = target.id;
            else slot.active_kn_version_id = target.id;
          }
        }
        return { version: target } as T;
      }
    }
    throw new ClientApiError(404, 'MASTER_NOT_FOUND', 'Preview master version not found.');
  }

  // Generated posters (strictly in memory — never uploads to Supabase Storage)
  if (method === 'GET' && path === '/api/posters/generated') {
    return { posters: state.generatedPosters } as T;
  }

  if (method === 'POST' && path === '/api/posters/generated') {
    const fd = options.formData;
    const sellerId = String(fd?.get('seller_id') || '');
    const qrCodeId = String(fd?.get('qr_code_id') || '');
    const slotKey = String(fd?.get('slot_key') || 'design_1') as PosterSlotKey;
    const language = (String(fd?.get('language') || 'en') === 'kn' ? 'kn' : 'en') as PosterLanguage;
    const format = String(fd?.get('format') || 'a4') as PosterFormat;
    const file = fd?.get('file');
    const seller = state.sellers.find((s) => s.id === sellerId);
    const id = makeUuid('70000000', state.generatedPosters.length + 1);

    let fileName = `${seller?.seller_code || 'NS'}-${language}-${format}.pdf`;
    let mimeType = format === 'png' ? 'image/png' : 'application/pdf';
    let fileSize = 0;

    if (file instanceof File) {
      fileName = file.name;
      mimeType = file.type || mimeType;
      fileSize = file.size;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        state.posterBlobUrls.set(id, URL.createObjectURL(file));
      }
    }

    const poster: GeneratedPoster = {
      id,
      seller_id: sellerId,
      qr_code_id: qrCodeId,
      slot_key: slotKey,
      master_version_id: null,
      language,
      format,
      storage_bucket: 'preview-memory-only',
      storage_path: `memory/${fileName}`,
      file_name: fileName,
      mime_type: mimeType,
      file_size_bytes: fileSize,
      email_status: 'not_sent',
      email_message_id: null,
      whatsapp_status: 'not_shared',
      created_at: nowIso,
      seller_code: seller?.seller_code || '',
      shop_name: seller?.shop_name || '',
    };
    state.generatedPosters.unshift(poster);
    recordPreviewActivity('poster_generated_in_memory', 'generated_poster', poster.id);
    return { poster, download_url: state.posterBlobUrls.get(id) || null } as T;
  }

  const posterDownloadMatch = path.match(/^\/api\/posters\/generated\/([^/]+)\/download$/);
  if (method === 'GET' && posterDownloadMatch) {
    const poster = state.generatedPosters.find((p) => p.id === posterDownloadMatch[1]);
    const url = poster ? state.posterBlobUrls.get(poster.id) : null;
    if (!poster || !url) {
      throw new ClientApiError(404, 'PREVIEW_FILE_MISSING', 'In-memory preview file is unavailable.');
    }
    return { download_url: url, file_name: poster.file_name, expires_in: 900 } as T;
  }

  const posterEmailMatch = path.match(/^\/api\/posters\/generated\/([^/]+)\/email$/);
  if (method === 'POST' && posterEmailMatch) {
    return {
      configured: false,
      sent: false,
      message: 'Development Preview does not send emails. Connect Resend after production setup.',
    } as T;
  }

  const posterWaMatch = path.match(/^\/api\/posters\/generated\/([^/]+)\/whatsapp$/);
  if (method === 'POST' && posterWaMatch) {
    const poster = state.generatedPosters.find((p) => p.id === posterWaMatch[1]);
    if (poster) poster.whatsapp_status = 'share_opened';
    return { whatsapp_status: 'share_opened' } as T;
  }

  // Categories
  if (method === 'GET' && path === '/api/categories') {
    return { categories: state.categories } as T;
  }
  if (method === 'POST' && path === '/api/categories') {
    const body = (options.body || {}) as { name?: string; sort_order?: number; is_active?: boolean };
    const cat: SellerCategory = {
      id: makeUuid('10000000', state.categories.length + 10),
      name: String(body.name || 'New Category'),
      slug: slugifyLocal(String(body.name || 'new-category')),
      sort_order: body.sort_order ?? state.categories.length + 1,
      is_active: body.is_active ?? true,
      created_at: nowIso,
      updated_at: nowIso,
    };
    state.categories.push(cat);
    return { category: cat } as T;
  }
  const catMatch = path.match(/^\/api\/categories\/([^/]+)$/);
  if (catMatch) {
    const idx = state.categories.findIndex((c) => c.id === catMatch[1]);
    if (idx === -1) throw new ClientApiError(404, 'CATEGORY_NOT_FOUND', 'Category not found.');
    if (method === 'PATCH') {
      const body = (options.body || {}) as Partial<SellerCategory>;
      Object.assign(state.categories[idx], body, { updated_at: nowIso });
      return { category: state.categories[idx] } as T;
    }
    if (method === 'DELETE') {
      state.categories.splice(idx, 1);
      return { deleted: true } as T;
    }
  }

  // Team
  if (method === 'GET' && path === '/api/team') {
    return { members: state.teamMembers, resend_configured: false } as T;
  }
  if (method === 'POST' && path === '/api/team/invite') {
    const body = (options.body || {}) as Record<string, unknown>;
    const role = (body.role === 'ADMIN' || body.role === 'MARKETING' ? body.role : 'VIEWER') as Exclude<TeamRole, 'OWNER'>;
    const defaults = ROLE_DEFAULT_PERMISSIONS[role];
    const token = `preview_invite_${Date.now().toString(36)}`;
    const member: TeamMember = {
      id: makeUuid('50000000', state.teamMembers.length + 10),
      auth_user_id: null,
      email: String(body.email || '').trim().toLowerCase(),
      full_name: String(body.full_name || '').trim(),
      role,
      status: 'invited',
      perm_manage_team: Boolean(body.perm_manage_team ?? defaults.perm_manage_team),
      perm_manage_sellers: Boolean(body.perm_manage_sellers ?? defaults.perm_manage_sellers),
      perm_generate_qr: Boolean(body.perm_generate_qr ?? defaults.perm_generate_qr),
      perm_generate_posters: Boolean(body.perm_generate_posters ?? defaults.perm_generate_posters),
      perm_view_analytics: Boolean(body.perm_view_analytics ?? defaults.perm_view_analytics),
      perm_manage_settings: Boolean(body.perm_manage_settings ?? defaults.perm_manage_settings),
      invite_token: token,
      invite_sent_at: null,
      invite_delivery_status: 'manual_link',
      invite_message_id: null,
      invited_by: state.teamMembers[0]?.id || null,
      last_login_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    state.teamMembers.push(member);
    return {
      member,
      invite_link: `${origin}/login?invite=${encodeURIComponent(token)}`,
      email_result: {
        configured: false,
        sent: false,
        messageId: null,
        error: 'Development Preview does not send invitations or write to Supabase.',
      },
    } as T;
  }
  const teamResendMatch = path.match(/^\/api\/team\/([^/]+)\/resend$/);
  if (method === 'POST' && teamResendMatch) {
    const target = state.teamMembers.find((m) => m.id === teamResendMatch[1]);
    if (!target) throw new ClientApiError(404, 'MEMBER_NOT_FOUND', 'Team member not found.');
    return {
      invite_link: `${origin}/login?invite=${encodeURIComponent(target.invite_token || 'preview')}`,
      email_result: {
        configured: false,
        sent: false,
        messageId: null,
        error: 'Development Preview does not send emails.',
      },
      delivery_status: 'manual_link',
    } as T;
  }
  const teamIdMatch = path.match(/^\/api\/team\/([^/]+)$/);
  if (teamIdMatch) {
    const idx = state.teamMembers.findIndex((m) => m.id === teamIdMatch[1]);
    if (idx === -1) throw new ClientApiError(404, 'MEMBER_NOT_FOUND', 'Team member not found.');
    if (state.teamMembers[idx].role === 'OWNER') {
      throw new ClientApiError(400, 'SELF_EDIT_BLOCKED', 'Owner account cannot be modified or removed.');
    }
    if (method === 'PATCH') {
      Object.assign(state.teamMembers[idx], options.body, { updated_at: nowIso });
      return { member: state.teamMembers[idx] } as T;
    }
    if (method === 'DELETE') {
      state.teamMembers.splice(idx, 1);
      return { deleted: true } as T;
    }
  }

  // Brand
  if (method === 'GET' && path === '/api/brand') {
    return { assets: state.brandAssets } as T;
  }
  if (method === 'POST' && path === '/api/brand/upload') {
    const fd = options.formData;
    const variant = String(fd?.get('variant') || '') as 'light_logo' | 'dark_logo';
    const file = fd?.get('file');
    if (variant !== 'light_logo' && variant !== 'dark_logo') {
      throw new ClientApiError(400, 'INVALID_VARIANT', 'Invalid logo variant.');
    }
    const url =
      file instanceof File && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : null;
    const asset: BrandAsset = {
      id: `preview-brand-${variant}`,
      variant,
      storage_bucket: 'preview-memory-only',
      storage_path: `memory/${variant}`,
      file_name: file instanceof File ? file.name : `${variant}.png`,
      mime_type: file instanceof File ? file.type : 'image/png',
      file_size_bytes: file instanceof File ? file.size : 0,
      is_active: true,
      updated_at: nowIso,
      signed_url: url,
    };
    state.brandAssets = [...state.brandAssets.filter((a) => a.variant !== variant), asset];
    return { asset } as T;
  }

  // Settings & System Health
  if (method === 'GET' && path === '/api/settings') {
    return { settings: state.settings, resend_configured: false } as T;
  }
  if (method === 'PATCH' && path === '/api/settings') {
    Object.assign(state.settings, options.body, { updated_at: nowIso });
    return { settings: state.settings } as T;
  }
  if (method === 'GET' && path === '/api/settings/health') {
    const health: SystemHealthStatus = {
      cloudflare_worker: true,
      supabase_configured: true,
      database_reachable: false,
      storage_buckets: {
        poster_masters: false,
        brand_assets: false,
        seller_posters: false,
      },
      owner_email_configured: false,
      resend_configured: false,
      resend_webhook_configured: false,
      checked_at: nowIso,
    };
    return { health } as T;
  }
  if (method === 'POST' && path === '/api/settings/test-email') {
    return {
      configured: false,
      sent: false,
      messageId: null,
      error: 'Development Preview never sends emails. Configure RESEND_API_KEY in live environment.',
    } as T;
  }

  throw new ClientApiError(404, 'NOT_FOUND', `Preview API route not found: ${path}`);
}

export function buildDevPreviewAnalyticsCsv(): Blob {
  const summary = buildPreviewAnalyticsSummary();
  const header = 'Seller Code,Shop Name (Preview),Area,Category,Status,Valid Scans,Unique Visitors';
  const rows = summary.seller_breakdown.map((r) =>
    [r.seller_code, `"${r.shop_name}"`, `"${r.area}"`, `"${r.category_name}"`, r.status, r.total_scans, r.unique_visitors].join(',')
  );
  return new Blob(['\uFEFF' + [header, ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

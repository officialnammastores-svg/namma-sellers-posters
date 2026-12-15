export type TeamRole = 'OWNER' | 'ADMIN' | 'MARKETING' | 'VIEWER';
export type MemberStatus = 'invited' | 'active' | 'suspended';
export type SellerStatus = 'active' | 'inactive';
export type PosterLanguage = 'en' | 'kn';
export type PosterFormat = 'a4' | 'a5' | 'square' | '4x5' | 'png';
export type PosterSlotKey = 'design_1' | 'design_2' | 'design_3';
export type PosterVersionStatus = 'draft' | 'published' | 'archived';

export interface PermissionSet {
  perm_manage_team: boolean;
  perm_manage_sellers: boolean;
  perm_generate_qr: boolean;
  perm_generate_posters: boolean;
  perm_view_analytics: boolean;
  perm_manage_settings: boolean;
}

export const ROLE_DEFAULT_PERMISSIONS: Record<TeamRole, PermissionSet> = {
  OWNER: {
    perm_manage_team: true,
    perm_manage_sellers: true,
    perm_generate_qr: true,
    perm_generate_posters: true,
    perm_view_analytics: true,
    perm_manage_settings: true,
  },
  ADMIN: {
    perm_manage_team: false,
    perm_manage_sellers: true,
    perm_generate_qr: true,
    perm_generate_posters: true,
    perm_view_analytics: true,
    perm_manage_settings: false,
  },
  MARKETING: {
    perm_manage_team: false,
    perm_manage_sellers: false,
    perm_generate_qr: false,
    perm_generate_posters: true,
    perm_view_analytics: true,
    perm_manage_settings: false,
  },
  VIEWER: {
    perm_manage_team: false,
    perm_manage_sellers: false,
    perm_generate_qr: false,
    perm_generate_posters: false,
    perm_view_analytics: true,
    perm_manage_settings: false,
  },
};

export interface TeamMember extends PermissionSet {
  id: string;
  auth_user_id: string | null;
  email: string;
  full_name: string;
  role: TeamRole;
  status: MemberStatus;
  invite_token: string | null;
  invite_sent_at: string | null;
  invite_delivery_status: 'not_sent' | 'manual_link' | 'sent' | 'delivered' | 'failed';
  invite_message_id: string | null;
  invited_by: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SellerCategory {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Seller {
  id: string;
  seller_code: string;
  slug: string;
  shop_name: string;
  shop_name_kn: string;
  owner_name: string;
  mobile_number: string;
  whatsapp_number: string;
  email: string;
  shop_address: string;
  area: string;
  city: string;
  category_id: string | null;
  category_name?: string;
  status: SellerStatus;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  primary_qr?: SellerQrCode | null;
  qr_count?: number;
  total_scans?: number;
  unique_visitors?: number;
  poster_count?: number;
}

export interface PublicSellerStorefront {
  seller_code: string;
  slug: string;
  shop_name: string;
  shop_name_kn: string;
  area: string;
  city: string;
  category_name: string;
  status: SellerStatus;
}

export interface SellerQrCode {
  id: string;
  seller_id: string;
  seller_code?: string;
  shop_name?: string;
  seller_status?: SellerStatus;
  token: string;
  token_hash: string;
  is_primary: boolean;
  campaign_name: string;
  destination_url: string;
  is_active: boolean;
  scan_count: number;
  unique_visitor_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PosterTextPlacement {
  x: number;
  y: number;
  maxWidth: number;
  fontSize: number;
  color: string;
  align: 'left' | 'center' | 'right';
  fontFamily: string;
  maskColor: string;
}

export interface PosterQrPlacement {
  x: number;
  y: number;
  size: number;
  padding: number;
  bgColor: string;
  fgColor: string;
}

export interface PosterLayoutConfig {
  shopName: PosterTextPlacement;
  qrBox: PosterQrPlacement;
  location: PosterTextPlacement;
}

export const DEFAULT_EN_LAYOUT: PosterLayoutConfig = {
  shopName: {
    x: 0.5,
    y: 0.23,
    maxWidth: 0.8,
    fontSize: 56,
    color: '#143D2B',
    align: 'center',
    fontFamily: 'Plus Jakarta Sans',
    maskColor: '#FAF8F3',
  },
  qrBox: {
    x: 0.5,
    y: 0.54,
    size: 0.42,
    padding: 0.03,
    bgColor: '#FFFFFF',
    fgColor: '#143D2B',
  },
  location: {
    x: 0.5,
    y: 0.81,
    maxWidth: 0.78,
    fontSize: 28,
    color: '#2E4539',
    align: 'center',
    fontFamily: 'Plus Jakarta Sans',
    maskColor: '#FAF8F3',
  },
};

export const DEFAULT_KN_LAYOUT: PosterLayoutConfig = {
  shopName: {
    x: 0.5,
    y: 0.23,
    maxWidth: 0.8,
    fontSize: 52,
    color: '#143D2B',
    align: 'center',
    fontFamily: 'Noto Sans Kannada',
    maskColor: '#FAF8F3',
  },
  qrBox: {
    x: 0.5,
    y: 0.54,
    size: 0.42,
    padding: 0.03,
    bgColor: '#FFFFFF',
    fgColor: '#143D2B',
  },
  location: {
    x: 0.5,
    y: 0.81,
    maxWidth: 0.78,
    fontSize: 26,
    color: '#2E4539',
    align: 'center',
    fontFamily: 'Noto Sans Kannada',
    maskColor: '#FAF8F3',
  },
};

export interface PosterMasterVersion {
  id: string;
  slot_key: PosterSlotKey;
  language: PosterLanguage;
  version_number: number;
  status: PosterVersionStatus;
  storage_bucket: string;
  storage_path: string;
  fallback_public_path: string;
  signed_url?: string | null;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  layout_config: PosterLayoutConfig;
  created_by: string | null;
  published_at: string | null;
  created_at: string;
}

export interface PosterDesignSlot {
  slot_key: PosterSlotKey;
  label: string;
  active_en_version_id: string | null;
  active_kn_version_id: string | null;
  is_active_for_new_sellers: boolean;
  updated_at: string;
  versions?: PosterMasterVersion[];
}

export interface GeneratedPoster {
  id: string;
  seller_id: string;
  seller_code?: string;
  shop_name?: string;
  qr_code_id: string;
  slot_key: PosterSlotKey;
  master_version_id: string | null;
  language: PosterLanguage;
  format: PosterFormat;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  email_status: 'not_sent' | 'sent' | 'delivered' | 'failed';
  email_message_id: string | null;
  whatsapp_status: 'not_shared' | 'share_opened' | 'awaiting_manual_send';
  created_at: string;
}

export interface BrandAsset {
  id: string;
  variant: 'light_logo' | 'dark_logo';
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  is_active: boolean;
  signed_url?: string | null;
  updated_at: string;
}

export interface PlatformSettings {
  id: number;
  brand_name: string;
  app_url: string;
  default_qr_destination: string;
  attribution_window_days: number;
  qr_error_correction: 'L' | 'M' | 'Q' | 'H';
  qr_quiet_zone: number;
  default_poster_format: PosterFormat;
  marketplace_connected: boolean;
  updated_at: string;
}

export interface ActivityLog {
  id: string;
  actor_id: string | null;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AnalyticsSummary {
  raw_requests: number;
  valid_redirects: number;
  unique_visitors: number;
  sellers_with_scans: number;
  registrations: number;
  first_orders: number;
  repeat_orders: number;
  marketplace_connected: boolean;
  daily_trend: Array<{
    day: string;
    total_scans: number;
    unique_visitors: number;
  }>;
  seller_breakdown: Array<{
    seller_id: string;
    seller_code: string;
    shop_name: string;
    area: string;
    category_name: string;
    status: SellerStatus;
    total_scans: number;
    unique_visitors: number;
    last_scanned_at: string | null;
  }>;
}

export interface SystemHealthStatus {
  cloudflare_worker: boolean;
  supabase_configured: boolean;
  database_reachable: boolean;
  storage_buckets: {
    poster_masters: boolean;
    brand_assets: boolean;
    seller_posters: boolean;
  };
  owner_email_configured: boolean;
  resend_configured: boolean;
  resend_webhook_configured: boolean;
  checked_at: string;
}

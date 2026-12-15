-- Namma Stores — Seller QR & Poster Management
-- Migration 0001: Core relational schema, sequences, immutability triggers, RLS, and RPCs

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Private schema for internal security helpers (never exposed via PostgREST)
CREATE SCHEMA IF NOT EXISTS app_private;

-- Enum types
DO $$ BEGIN
  CREATE TYPE public.team_role AS ENUM ('OWNER', 'ADMIN', 'MARKETING', 'VIEWER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.member_status AS ENUM ('invited', 'active', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.seller_status AS ENUM ('active', 'inactive');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.poster_version_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.poster_language AS ENUM ('en', 'kn');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.poster_format AS ENUM ('a4', 'a5', 'square', '4x5', 'png');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.conversion_event_type AS ENUM ('registration', 'first_order', 'repeat_order');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Sequential seller code generator (NS001, NS002, ...)
CREATE SEQUENCE IF NOT EXISTS public.seller_code_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

CREATE OR REPLACE FUNCTION public.next_seller_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  seq_val bigint;
BEGIN
  seq_val := nextval('public.seller_code_seq');
  IF seq_val < 1000 THEN
    RETURN 'NS' || lpad(seq_val::text, 3, '0');
  END IF;
  RETURN 'NS' || seq_val::text;
END;
$$;

-- 1. Platform Settings (single workspace row)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  brand_name text NOT NULL DEFAULT 'Namma Stores',
  app_url text NOT NULL DEFAULT '',
  default_qr_destination text NOT NULL DEFAULT '',
  attribution_window_days integer NOT NULL DEFAULT 30 CHECK (attribution_window_days BETWEEN 1 AND 365),
  qr_error_correction text NOT NULL DEFAULT 'H' CHECK (qr_error_correction IN ('L', 'M', 'Q', 'H')),
  qr_quiet_zone integer NOT NULL DEFAULT 4 CHECK (qr_quiet_zone BETWEEN 2 AND 10),
  default_poster_format public.poster_format NOT NULL DEFAULT 'a4',
  marketplace_connected boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 2. Team Members (authoritative allowlist & RBAC)
CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  full_name text NOT NULL DEFAULT '',
  role public.team_role NOT NULL DEFAULT 'VIEWER',
  status public.member_status NOT NULL DEFAULT 'invited',
  perm_manage_team boolean NOT NULL DEFAULT false,
  perm_manage_sellers boolean NOT NULL DEFAULT false,
  perm_generate_qr boolean NOT NULL DEFAULT false,
  perm_generate_posters boolean NOT NULL DEFAULT false,
  perm_view_analytics boolean NOT NULL DEFAULT true,
  perm_manage_settings boolean NOT NULL DEFAULT false,
  invite_token text UNIQUE,
  invite_sent_at timestamptz,
  invite_delivery_status text NOT NULL DEFAULT 'not_sent' CHECK (invite_delivery_status IN ('not_sent', 'manual_link', 'sent', 'delivered', 'failed')),
  invite_message_id text,
  invited_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_members_auth_user_id ON public.team_members(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_team_members_email ON public.team_members(email);

-- 3. Seller Categories
CREATE TABLE IF NOT EXISTS public.seller_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.seller_categories (name, slug, sort_order) VALUES
  ('Grocery', 'grocery', 1),
  ('Fruits and Vegetables', 'fruits-and-vegetables', 2),
  ('Chicken and Meat', 'chicken-and-meat', 3),
  ('Seafood', 'seafood', 4),
  ('Flowers and Pooja', 'flowers-and-pooja', 5),
  ('Other', 'other', 6)
ON CONFLICT (slug) DO NOTHING;

-- 4. Sellers
CREATE TABLE IF NOT EXISTS public.sellers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_code text NOT NULL UNIQUE DEFAULT public.next_seller_code(),
  slug text NOT NULL UNIQUE,
  shop_name text NOT NULL,
  shop_name_kn text NOT NULL DEFAULT '',
  owner_name text NOT NULL,
  mobile_number text NOT NULL,
  whatsapp_number text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  shop_address text NOT NULL DEFAULT '',
  area text NOT NULL,
  city text NOT NULL DEFAULT 'Bengaluru',
  category_id uuid REFERENCES public.seller_categories(id) ON DELETE SET NULL,
  status public.seller_status NOT NULL DEFAULT 'active',
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sellers_status ON public.sellers(status);
CREATE INDEX IF NOT EXISTS idx_sellers_category ON public.sellers(category_id);
CREATE INDEX IF NOT EXISTS idx_sellers_area ON public.sellers(area);
CREATE INDEX IF NOT EXISTS idx_sellers_code ON public.sellers(seller_code);

-- Prevent seller_code mutation after creation
CREATE OR REPLACE FUNCTION app_private.prevent_seller_code_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.seller_code IS DISTINCT FROM OLD.seller_code THEN
    RAISE EXCEPTION 'seller_code is immutable after creation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sellers_immutable_code ON public.sellers;
CREATE TRIGGER trg_sellers_immutable_code
  BEFORE UPDATE ON public.sellers
  FOR EACH ROW EXECUTE FUNCTION app_private.prevent_seller_code_change();

-- 5. Seller QR Codes
CREATE TABLE IF NOT EXISTS public.seller_qr_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  token_hash text NOT NULL UNIQUE,
  is_primary boolean NOT NULL DEFAULT false,
  campaign_name text NOT NULL DEFAULT 'Primary Storefront',
  destination_url text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  scan_count bigint NOT NULL DEFAULT 0,
  unique_visitor_count bigint NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_primary_qr
  ON public.seller_qr_codes(seller_id)
  WHERE is_primary = true;
CREATE INDEX IF NOT EXISTS idx_qr_codes_seller_id ON public.seller_qr_codes(seller_id);
CREATE INDEX IF NOT EXISTS idx_qr_codes_token_hash ON public.seller_qr_codes(token_hash);

-- Enforce QR token immutability after creation
CREATE OR REPLACE FUNCTION app_private.prevent_qr_token_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.token IS DISTINCT FROM OLD.token OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.seller_id IS DISTINCT FROM OLD.seller_id THEN
    RAISE EXCEPTION 'QR token, token_hash, and seller_id are immutable after creation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qr_token_immutable ON public.seller_qr_codes;
CREATE TRIGGER trg_qr_token_immutable
  BEFORE UPDATE ON public.seller_qr_codes
  FOR EACH ROW EXECUTE FUNCTION app_private.prevent_qr_token_mutation();

-- 6. QR Scan Events (raw requests, bot-filtered, dedup-marked)
CREATE TABLE IF NOT EXISTS public.qr_scan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_code_id uuid NOT NULL REFERENCES public.seller_qr_codes(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  visitor_hash text NOT NULL,
  is_bot boolean NOT NULL DEFAULT false,
  is_duplicate boolean NOT NULL DEFAULT false,
  is_valid_redirect boolean NOT NULL DEFAULT true,
  user_agent text NOT NULL DEFAULT '',
  referrer text NOT NULL DEFAULT '',
  ip_hash text NOT NULL DEFAULT '',
  country_code text NOT NULL DEFAULT '',
  scanned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qr_scan_events_scanned_at ON public.qr_scan_events(scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_qr_scan_events_seller_date ON public.qr_scan_events(seller_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_qr_scan_events_qr_visitor ON public.qr_scan_events(qr_code_id, visitor_hash, scanned_at DESC);

-- 7. QR Unique Visitors
CREATE TABLE IF NOT EXISTS public.qr_unique_visitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_code_id uuid NOT NULL REFERENCES public.seller_qr_codes(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  visitor_hash text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  scan_count integer NOT NULL DEFAULT 1,
  attribution_expires_at timestamptz NOT NULL,
  UNIQUE (qr_code_id, visitor_hash)
);

CREATE INDEX IF NOT EXISTS idx_qr_unique_visitors_seller_first ON public.qr_unique_visitors(seller_id, first_seen_at DESC);

-- 8. Customer Attributions (first-touch + last-touch, 30-day window)
CREATE TABLE IF NOT EXISTS public.customer_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_hash text NOT NULL UNIQUE,
  first_touch_seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  first_touch_qr_id uuid NOT NULL REFERENCES public.seller_qr_codes(id) ON DELETE CASCADE,
  first_touch_at timestamptz NOT NULL DEFAULT now(),
  last_touch_seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  last_touch_qr_id uuid NOT NULL REFERENCES public.seller_qr_codes(id) ON DELETE CASCADE,
  last_touch_at timestamptz NOT NULL DEFAULT now(),
  attribution_expires_at timestamptz NOT NULL,
  customer_external_id text
);

-- 9. Seller Conversions (only real authenticated integration or operator events)
CREATE TABLE IF NOT EXISTS public.seller_conversions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  qr_code_id uuid REFERENCES public.seller_qr_codes(id) ON DELETE SET NULL,
  attribution_id uuid REFERENCES public.customer_attributions(id) ON DELETE SET NULL,
  event_type public.conversion_event_type NOT NULL,
  external_reference text NOT NULL UNIQUE,
  order_amount_inr numeric(12,2),
  source text NOT NULL CHECK (source IN ('integration', 'operator')),
  recorded_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_seller_conversions_seller_type ON public.seller_conversions(seller_id, event_type, occurred_at DESC);

-- 10. Poster Design Slots (design_1, design_2, design_3)
CREATE TABLE IF NOT EXISTS public.poster_design_slots (
  slot_key text PRIMARY KEY CHECK (slot_key IN ('design_1', 'design_2', 'design_3')),
  label text NOT NULL,
  active_en_version_id uuid,
  active_kn_version_id uuid,
  is_active_for_new_sellers boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.poster_design_slots (slot_key, label, is_active_for_new_sellers) VALUES
  ('design_1', 'Design 1 — Official v2 Master', true),
  ('design_2', 'Design 2 — Seasonal / Alternate', false),
  ('design_3', 'Design 3 — Counter / Custom', false)
ON CONFLICT (slot_key) DO NOTHING;

-- 11. Poster Master Versions
CREATE TABLE IF NOT EXISTS public.poster_master_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_key text NOT NULL REFERENCES public.poster_design_slots(slot_key) ON DELETE CASCADE,
  language public.poster_language NOT NULL,
  version_number integer NOT NULL,
  status public.poster_version_status NOT NULL DEFAULT 'draft',
  storage_bucket text NOT NULL DEFAULT 'poster-masters',
  storage_path text NOT NULL DEFAULT '',
  fallback_public_path text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  mime_type text NOT NULL DEFAULT 'image/png',
  file_size_bytes integer NOT NULL DEFAULT 0,
  layout_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slot_key, language, version_number)
);

-- 12. Generated Posters (bilingual EN/KN files stored separately)
CREATE TABLE IF NOT EXISTS public.generated_posters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE CASCADE,
  qr_code_id uuid NOT NULL REFERENCES public.seller_qr_codes(id) ON DELETE CASCADE,
  slot_key text NOT NULL REFERENCES public.poster_design_slots(slot_key),
  master_version_id uuid REFERENCES public.poster_master_versions(id) ON DELETE SET NULL,
  language public.poster_language NOT NULL,
  format public.poster_format NOT NULL,
  storage_bucket text NOT NULL DEFAULT 'seller-posters',
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes integer NOT NULL DEFAULT 0,
  email_status text NOT NULL DEFAULT 'not_sent' CHECK (email_status IN ('not_sent', 'sent', 'delivered', 'failed')),
  email_message_id text,
  whatsapp_status text NOT NULL DEFAULT 'not_shared' CHECK (whatsapp_status IN ('not_shared', 'share_opened', 'awaiting_manual_send')),
  created_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_generated_posters_seller ON public.generated_posters(seller_id, created_at DESC);

-- 13. Brand Assets
CREATE TABLE IF NOT EXISTS public.brand_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant text NOT NULL UNIQUE CHECK (variant IN ('light_logo', 'dark_logo')),
  storage_bucket text NOT NULL DEFAULT 'brand-assets',
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/svg+xml', 'image/png', 'image/jpeg')),
  file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
  is_active boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 14. Activity Logs
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON public.activity_logs(created_at DESC);

-- ============================================================================
-- SECURITY HELPER FUNCTIONS (private schema, never relies on user_metadata)
-- ============================================================================

CREATE OR REPLACE FUNCTION app_private.is_active_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE auth_user_id = auth.uid()
      AND status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION app_private.has_permission(p_perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE auth_user_id = auth.uid()
      AND status = 'active'
      AND (
        role = 'OWNER'
        OR (p_perm = 'manage_team' AND perm_manage_team)
        OR (p_perm = 'manage_sellers' AND perm_manage_sellers)
        OR (p_perm = 'generate_qr' AND perm_generate_qr)
        OR (p_perm = 'generate_posters' AND perm_generate_posters)
        OR (p_perm = 'view_analytics' AND perm_view_analytics)
        OR (p_perm = 'manage_settings' AND perm_manage_settings)
      )
  );
$$;

CREATE OR REPLACE FUNCTION app_private.is_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE auth_user_id = auth.uid()
      AND status = 'active'
      AND role = 'OWNER'
  );
$$;

REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.is_active_member() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_private.has_permission(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_private.is_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_active_member() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_permission(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.is_owner() TO authenticated, service_role;

-- ============================================================================
-- ROW LEVEL SECURITY (enabled on EVERY exposed business table)
-- ============================================================================

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_scan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_unique_visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poster_design_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poster_master_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generated_posters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brand_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Platform settings: active members read, manage_settings updates
DROP POLICY IF EXISTS platform_settings_select ON public.platform_settings;
CREATE POLICY platform_settings_select ON public.platform_settings
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS platform_settings_update ON public.platform_settings;
CREATE POLICY platform_settings_update ON public.platform_settings
  FOR UPDATE TO authenticated USING (app_private.has_permission('manage_settings'))
  WITH CHECK (app_private.has_permission('manage_settings'));

-- Team members: active member reads self; OWNER / manage_team reads & manages all (cannot self-escalate)
DROP POLICY IF EXISTS team_members_select_self_or_manager ON public.team_members;
CREATE POLICY team_members_select_self_or_manager ON public.team_members
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR app_private.has_permission('manage_team'));
DROP POLICY IF EXISTS team_members_insert_owner ON public.team_members;
CREATE POLICY team_members_insert_owner ON public.team_members
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_owner() AND role <> 'OWNER');
DROP POLICY IF EXISTS team_members_update_owner ON public.team_members;
CREATE POLICY team_members_update_owner ON public.team_members
  FOR UPDATE TO authenticated
  USING (app_private.is_owner())
  WITH CHECK (app_private.is_owner());
DROP POLICY IF EXISTS team_members_delete_owner ON public.team_members;
CREATE POLICY team_members_delete_owner ON public.team_members
  FOR DELETE TO authenticated
  USING (app_private.is_owner() AND role <> 'OWNER');

-- Categories: active members read; manage_settings modifies
DROP POLICY IF EXISTS categories_select ON public.seller_categories;
CREATE POLICY categories_select ON public.seller_categories
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS categories_write ON public.seller_categories;
CREATE POLICY categories_write ON public.seller_categories
  FOR ALL TO authenticated
  USING (app_private.has_permission('manage_settings'))
  WITH CHECK (app_private.has_permission('manage_settings'));

-- Sellers: strictly team members only (NO public/anon access to seller PII)
DROP POLICY IF EXISTS sellers_select ON public.sellers;
CREATE POLICY sellers_select ON public.sellers
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS sellers_insert ON public.sellers;
CREATE POLICY sellers_insert ON public.sellers
  FOR INSERT TO authenticated WITH CHECK (app_private.has_permission('manage_sellers'));
DROP POLICY IF EXISTS sellers_update ON public.sellers;
CREATE POLICY sellers_update ON public.sellers
  FOR UPDATE TO authenticated
  USING (app_private.has_permission('manage_sellers'))
  WITH CHECK (app_private.has_permission('manage_sellers'));
DROP POLICY IF EXISTS sellers_delete ON public.sellers;
CREATE POLICY sellers_delete ON public.sellers
  FOR DELETE TO authenticated USING (app_private.is_owner());

-- Seller QR codes
DROP POLICY IF EXISTS qr_codes_select ON public.seller_qr_codes;
CREATE POLICY qr_codes_select ON public.seller_qr_codes
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS qr_codes_insert ON public.seller_qr_codes;
CREATE POLICY qr_codes_insert ON public.seller_qr_codes
  FOR INSERT TO authenticated WITH CHECK (app_private.has_permission('generate_qr') OR app_private.has_permission('manage_sellers'));
DROP POLICY IF EXISTS qr_codes_update ON public.seller_qr_codes;
CREATE POLICY qr_codes_update ON public.seller_qr_codes
  FOR UPDATE TO authenticated
  USING (app_private.has_permission('generate_qr'))
  WITH CHECK (app_private.has_permission('generate_qr'));

-- Scan events, unique visitors, attributions: analytics read only; writes via server-side service_role RPC only
DROP POLICY IF EXISTS scan_events_select ON public.qr_scan_events;
CREATE POLICY scan_events_select ON public.qr_scan_events
  FOR SELECT TO authenticated USING (app_private.has_permission('view_analytics'));
DROP POLICY IF EXISTS unique_visitors_select ON public.qr_unique_visitors;
CREATE POLICY unique_visitors_select ON public.qr_unique_visitors
  FOR SELECT TO authenticated USING (app_private.has_permission('view_analytics'));
DROP POLICY IF EXISTS attributions_select ON public.customer_attributions;
CREATE POLICY attributions_select ON public.customer_attributions
  FOR SELECT TO authenticated USING (app_private.has_permission('view_analytics'));

-- Conversions: analytics read; only OWNER or server integration inserts
DROP POLICY IF EXISTS conversions_select ON public.seller_conversions;
CREATE POLICY conversions_select ON public.seller_conversions
  FOR SELECT TO authenticated USING (app_private.has_permission('view_analytics'));
DROP POLICY IF EXISTS conversions_insert_owner ON public.seller_conversions;
CREATE POLICY conversions_insert_owner ON public.seller_conversions
  FOR INSERT TO authenticated WITH CHECK (app_private.is_owner() AND source = 'operator');

-- Poster design slots & master versions: active members read, OWNER manages masters
DROP POLICY IF EXISTS design_slots_select ON public.poster_design_slots;
CREATE POLICY design_slots_select ON public.poster_design_slots
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS design_slots_update_owner ON public.poster_design_slots;
CREATE POLICY design_slots_update_owner ON public.poster_design_slots
  FOR UPDATE TO authenticated USING (app_private.is_owner()) WITH CHECK (app_private.is_owner());

DROP POLICY IF EXISTS master_versions_select ON public.poster_master_versions;
CREATE POLICY master_versions_select ON public.poster_master_versions
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS master_versions_write_owner ON public.poster_master_versions;
CREATE POLICY master_versions_write_owner ON public.poster_master_versions
  FOR ALL TO authenticated USING (app_private.is_owner()) WITH CHECK (app_private.is_owner());

-- Generated posters
DROP POLICY IF EXISTS generated_posters_select ON public.generated_posters;
CREATE POLICY generated_posters_select ON public.generated_posters
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS generated_posters_insert ON public.generated_posters;
CREATE POLICY generated_posters_insert ON public.generated_posters
  FOR INSERT TO authenticated WITH CHECK (app_private.has_permission('generate_posters'));
DROP POLICY IF EXISTS generated_posters_update ON public.generated_posters;
CREATE POLICY generated_posters_update ON public.generated_posters
  FOR UPDATE TO authenticated
  USING (app_private.has_permission('generate_posters'))
  WITH CHECK (app_private.has_permission('generate_posters'));

-- Brand assets: active members read, OWNER writes
DROP POLICY IF EXISTS brand_assets_select ON public.brand_assets;
CREATE POLICY brand_assets_select ON public.brand_assets
  FOR SELECT TO authenticated USING (app_private.is_active_member());
DROP POLICY IF EXISTS brand_assets_write_owner ON public.brand_assets;
CREATE POLICY brand_assets_write_owner ON public.brand_assets
  FOR ALL TO authenticated USING (app_private.is_owner()) WITH CHECK (app_private.is_owner());

-- Activity logs: active members read; server writes
DROP POLICY IF EXISTS activity_logs_select ON public.activity_logs;
CREATE POLICY activity_logs_select ON public.activity_logs
  FOR SELECT TO authenticated USING (app_private.is_active_member());

-- ============================================================================
-- ATOMIC & RESTRICTED RPC FUNCTIONS
-- ============================================================================

-- 1. Atomic Owner bootstrap (called strictly by Cloudflare Worker with service_role)
CREATE OR REPLACE FUNCTION public.bootstrap_owner(
  p_auth_user_id uuid,
  p_email text,
  p_full_name text
)
RETURNS public.team_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_owner public.team_members;
  v_created public.team_members;
BEGIN
  PERFORM pg_advisory_xact_lock(948271635);

  SELECT * INTO v_existing_owner
  FROM public.team_members
  WHERE role = 'OWNER'
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Workspace owner is already registered';
  END IF;

  INSERT INTO public.team_members (
    auth_user_id, email, full_name, role, status,
    perm_manage_team, perm_manage_sellers, perm_generate_qr,
    perm_generate_posters, perm_view_analytics, perm_manage_settings,
    invite_delivery_status, last_login_at
  ) VALUES (
    p_auth_user_id, lower(trim(p_email)), coalesce(nullif(trim(p_full_name), ''), split_part(lower(trim(p_email)), '@', 1)),
    'OWNER', 'active',
    true, true, true, true, true, true,
    'not_sent', now()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.activity_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
  VALUES (v_created.id, v_created.email, 'owner_bootstrapped', 'team_member', v_created.id::text, jsonb_build_object('role', 'OWNER'));

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_owner(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_owner(uuid, text, text) TO service_role;

-- 2. Atomic Seller + Primary Permanent QR creation
CREATE OR REPLACE FUNCTION public.create_seller_with_primary_qr(
  p_shop_name text,
  p_shop_name_kn text,
  p_owner_name text,
  p_mobile_number text,
  p_whatsapp_number text,
  p_email text,
  p_shop_address text,
  p_area text,
  p_city text,
  p_category_id uuid,
  p_status public.seller_status,
  p_notes text,
  p_slug text,
  p_qr_token text,
  p_qr_token_hash text,
  p_destination_url text,
  p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seller public.sellers;
  v_qr public.seller_qr_codes;
BEGIN
  INSERT INTO public.sellers (
    slug, shop_name, shop_name_kn, owner_name, mobile_number, whatsapp_number,
    email, shop_address, area, city, category_id, status, notes, created_by
  ) VALUES (
    p_slug, trim(p_shop_name), coalesce(trim(p_shop_name_kn), ''), trim(p_owner_name),
    trim(p_mobile_number), coalesce(trim(p_whatsapp_number), ''), coalesce(trim(p_email), ''),
    coalesce(trim(p_shop_address), ''), trim(p_area), coalesce(nullif(trim(p_city), ''), 'Bengaluru'),
    p_category_id, coalesce(p_status, 'active'), coalesce(p_notes, ''), p_actor_id
  )
  RETURNING * INTO v_seller;

  INSERT INTO public.seller_qr_codes (
    seller_id, token, token_hash, is_primary, campaign_name, destination_url, is_active, created_by
  ) VALUES (
    v_seller.id, p_qr_token, p_qr_token_hash, true, 'Primary Storefront', coalesce(p_destination_url, ''),
    (v_seller.status = 'active'), p_actor_id
  )
  RETURNING * INTO v_qr;

  RETURN jsonb_build_object(
    'seller', to_jsonb(v_seller),
    'primary_qr', to_jsonb(v_qr)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_seller_with_primary_qr(text, text, text, text, text, text, text, text, text, uuid, public.seller_status, text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_seller_with_primary_qr(text, text, text, text, text, text, text, text, text, uuid, public.seller_status, text, text, text, text, text, uuid) TO service_role;

-- 3. Restricted Public QR Lookup (NO PII exposed)
CREATE OR REPLACE FUNCTION public.resolve_public_qr(p_token_hash text)
RETURNS TABLE (
  qr_code_id uuid,
  seller_id uuid,
  seller_code text,
  seller_slug text,
  shop_name text,
  qr_is_active boolean,
  seller_status public.seller_status,
  destination_url text,
  default_qr_destination text,
  attribution_window_days integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    q.id AS qr_code_id,
    s.id AS seller_id,
    s.seller_code,
    s.slug AS seller_slug,
    s.shop_name,
    q.is_active AS qr_is_active,
    s.status AS seller_status,
    q.destination_url,
    ps.default_qr_destination,
    ps.attribution_window_days
  FROM public.seller_qr_codes q
  JOIN public.sellers s ON s.id = q.seller_id
  CROSS JOIN public.platform_settings ps
  WHERE q.token_hash = p_token_hash
    AND ps.id = 1
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_public_qr(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_public_qr(text) TO service_role;

-- 4. Restricted Public Scan Recording + Deduplication + First/Last-Touch 30-Day Attribution
CREATE OR REPLACE FUNCTION public.record_qr_scan(
  p_qr_code_id uuid,
  p_seller_id uuid,
  p_visitor_hash text,
  p_is_bot boolean,
  p_user_agent text,
  p_referrer text,
  p_ip_hash text,
  p_country_code text,
  p_attribution_days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_duplicate boolean := false;
  v_is_new_unique boolean := false;
  v_expires_at timestamptz := now() + make_interval(days => greatest(1, p_attribution_days));
BEGIN
  -- Detect duplicate rapid scan within 30 minutes for same QR + visitor
  SELECT EXISTS (
    SELECT 1 FROM public.qr_scan_events
    WHERE qr_code_id = p_qr_code_id
      AND visitor_hash = p_visitor_hash
      AND is_bot = false
      AND scanned_at > now() - interval '30 minutes'
  ) INTO v_is_duplicate;

  INSERT INTO public.qr_scan_events (
    qr_code_id, seller_id, visitor_hash, is_bot, is_duplicate, is_valid_redirect,
    user_agent, referrer, ip_hash, country_code
  ) VALUES (
    p_qr_code_id, p_seller_id, p_visitor_hash, p_is_bot, v_is_duplicate, (NOT p_is_bot),
    left(coalesce(p_user_agent, ''), 512), left(coalesce(p_referrer, ''), 512),
    coalesce(p_ip_hash, ''), left(coalesce(p_country_code, ''), 8)
  );

  IF NOT p_is_bot THEN
    IF NOT v_is_duplicate THEN
      UPDATE public.seller_qr_codes
      SET scan_count = scan_count + 1
      WHERE id = p_qr_code_id;
    END IF;

    INSERT INTO public.qr_unique_visitors (
      qr_code_id, seller_id, visitor_hash, first_seen_at, last_seen_at, scan_count, attribution_expires_at
    ) VALUES (
      p_qr_code_id, p_seller_id, p_visitor_hash, now(), now(), 1, v_expires_at
    )
    ON CONFLICT (qr_code_id, visitor_hash) DO UPDATE
      SET last_seen_at = now(),
          scan_count = public.qr_unique_visitors.scan_count + CASE WHEN v_is_duplicate THEN 0 ELSE 1 END,
          attribution_expires_at = EXCLUDED.attribution_expires_at
    RETURNING (xmax = 0) INTO v_is_new_unique;

    IF v_is_new_unique THEN
      UPDATE public.seller_qr_codes
      SET unique_visitor_count = unique_visitor_count + 1
      WHERE id = p_qr_code_id;
    END IF;

    -- First-touch (immutable) & Last-touch (updated) attribution
    INSERT INTO public.customer_attributions (
      visitor_hash, first_touch_seller_id, first_touch_qr_id, first_touch_at,
      last_touch_seller_id, last_touch_qr_id, last_touch_at, attribution_expires_at
    ) VALUES (
      p_visitor_hash, p_seller_id, p_qr_code_id, now(),
      p_seller_id, p_qr_code_id, now(), v_expires_at
    )
    ON CONFLICT (visitor_hash) DO UPDATE
      SET last_touch_seller_id = EXCLUDED.last_touch_seller_id,
          last_touch_qr_id = EXCLUDED.last_touch_qr_id,
          last_touch_at = now(),
          attribution_expires_at = EXCLUDED.attribution_expires_at;
  END IF;

  RETURN jsonb_build_object(
    'recorded', true,
    'is_bot', p_is_bot,
    'is_duplicate', v_is_duplicate,
    'is_new_unique', v_is_new_unique
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_qr_scan(uuid, uuid, text, boolean, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_qr_scan(uuid, uuid, text, boolean, text, text, text, text, integer) TO service_role;

-- 5. Public-safe Seller Storefront lookup (strictly non-PII fields only)
CREATE OR REPLACE FUNCTION public.get_public_seller_storefront(p_slug text)
RETURNS TABLE (
  seller_code text,
  slug text,
  shop_name text,
  shop_name_kn text,
  area text,
  city text,
  category_name text,
  status public.seller_status
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.seller_code,
    s.slug,
    s.shop_name,
    s.shop_name_kn,
    s.area,
    s.city,
    coalesce(c.name, 'Store') AS category_name,
    s.status
  FROM public.sellers s
  LEFT JOIN public.seller_categories c ON c.id = s.category_id
  WHERE s.slug = p_slug
    AND s.status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_seller_storefront(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_seller_storefront(text) TO service_role;

-- 6. Server-side aggregated Analytics RPC (avoids loading raw tables into browser)
CREATE OR REPLACE FUNCTION public.get_analytics_summary(
  p_start timestamptz,
  p_end timestamptz,
  p_seller_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw_requests bigint;
  v_valid_redirects bigint;
  v_unique_visitors bigint;
  v_sellers_with_scans bigint;
  v_registrations bigint;
  v_first_orders bigint;
  v_repeat_orders bigint;
  v_daily_trend jsonb;
  v_seller_breakdown jsonb;
  v_marketplace_connected boolean;
BEGIN
  SELECT marketplace_connected INTO v_marketplace_connected FROM public.platform_settings WHERE id = 1;

  SELECT
    count(*),
    count(*) FILTER (WHERE is_bot = false AND is_valid_redirect = true),
    count(DISTINCT visitor_hash) FILTER (WHERE is_bot = false),
    count(DISTINCT seller_id) FILTER (WHERE is_bot = false)
  INTO v_raw_requests, v_valid_redirects, v_unique_visitors, v_sellers_with_scans
  FROM public.qr_scan_events
  WHERE scanned_at >= p_start AND scanned_at <= p_end
    AND (p_seller_id IS NULL OR seller_id = p_seller_id);

  SELECT
    count(*) FILTER (WHERE event_type = 'registration'),
    count(*) FILTER (WHERE event_type = 'first_order'),
    count(*) FILTER (WHERE event_type = 'repeat_order')
  INTO v_registrations, v_first_orders, v_repeat_orders
  FROM public.seller_conversions
  WHERE occurred_at >= p_start AND occurred_at <= p_end
    AND (p_seller_id IS NULL OR seller_id = p_seller_id);

  SELECT coalesce(jsonb_agg(row_to_json(d) ORDER BY d.day), '[]'::jsonb)
  INTO v_daily_trend
  FROM (
    SELECT
      to_char(date_trunc('day', scanned_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
      count(*) FILTER (WHERE is_bot = false) AS total_scans,
      count(DISTINCT visitor_hash) FILTER (WHERE is_bot = false) AS unique_visitors
    FROM public.qr_scan_events
    WHERE scanned_at >= p_start AND scanned_at <= p_end
      AND (p_seller_id IS NULL OR seller_id = p_seller_id)
    GROUP BY 1
  ) d;

  SELECT coalesce(jsonb_agg(row_to_json(sb) ORDER BY sb.unique_visitors DESC, sb.total_scans DESC), '[]'::jsonb)
  INTO v_seller_breakdown
  FROM (
    SELECT
      s.id AS seller_id,
      s.seller_code,
      s.shop_name,
      s.area,
      coalesce(c.name, 'Uncategorized') AS category_name,
      s.status,
      count(e.id) FILTER (WHERE e.is_bot = false) AS total_scans,
      count(DISTINCT e.visitor_hash) FILTER (WHERE e.is_bot = false) AS unique_visitors,
      max(e.scanned_at) FILTER (WHERE e.is_bot = false) AS last_scanned_at
    FROM public.sellers s
    LEFT JOIN public.seller_categories c ON c.id = s.category_id
    LEFT JOIN public.qr_scan_events e
      ON e.seller_id = s.id AND e.scanned_at >= p_start AND e.scanned_at <= p_end
    WHERE (p_seller_id IS NULL OR s.id = p_seller_id)
    GROUP BY s.id, c.name
  ) sb;

  RETURN jsonb_build_object(
    'raw_requests', coalesce(v_raw_requests, 0),
    'valid_redirects', coalesce(v_valid_redirects, 0),
    'unique_visitors', coalesce(v_unique_visitors, 0),
    'sellers_with_scans', coalesce(v_sellers_with_scans, 0),
    'registrations', coalesce(v_registrations, 0),
    'first_orders', coalesce(v_first_orders, 0),
    'repeat_orders', coalesce(v_repeat_orders, 0),
    'marketplace_connected', coalesce(v_marketplace_connected, false),
    'daily_trend', v_daily_trend,
    'seller_breakdown', v_seller_breakdown
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_analytics_summary(timestamptz, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_analytics_summary(timestamptz, timestamptz, uuid) TO service_role;

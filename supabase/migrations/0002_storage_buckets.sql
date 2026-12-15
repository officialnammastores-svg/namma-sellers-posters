-- Namma Stores — Seller QR & Poster Management
-- Migration 0002: Private Supabase Storage buckets and access policies

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'poster-masters',
    'poster-masters',
    false,
    15728640,
    ARRAY['image/png', 'image/jpeg', 'image/webp']
  ),
  (
    'brand-assets',
    'brand-assets',
    false,
    5242880,
    ARRAY['image/svg+xml', 'image/png', 'image/jpeg']
  ),
  (
    'seller-posters',
    'seller-posters',
    false,
    26214400,
    ARRAY['application/pdf', 'image/png']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS: deny anonymous access; allow authenticated team members strictly by permission
DROP POLICY IF EXISTS poster_masters_read ON storage.objects;
CREATE POLICY poster_masters_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'poster-masters' AND app_private.is_active_member());

DROP POLICY IF EXISTS poster_masters_write ON storage.objects;
CREATE POLICY poster_masters_write ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'poster-masters' AND app_private.is_owner())
  WITH CHECK (bucket_id = 'poster-masters' AND app_private.is_owner());

DROP POLICY IF EXISTS brand_assets_read ON storage.objects;
CREATE POLICY brand_assets_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'brand-assets' AND app_private.is_active_member());

DROP POLICY IF EXISTS brand_assets_write ON storage.objects;
CREATE POLICY brand_assets_write ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'brand-assets' AND app_private.is_owner())
  WITH CHECK (bucket_id = 'brand-assets' AND app_private.is_owner());

DROP POLICY IF EXISTS seller_posters_read ON storage.objects;
CREATE POLICY seller_posters_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'seller-posters' AND app_private.is_active_member());

DROP POLICY IF EXISTS seller_posters_write ON storage.objects;
CREATE POLICY seller_posters_write ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'seller-posters' AND app_private.has_permission('generate_posters'));

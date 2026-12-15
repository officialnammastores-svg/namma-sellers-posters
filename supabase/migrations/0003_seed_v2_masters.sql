-- Namma Stores — Seller QR & Poster Management
-- Migration 0003: Seed default v2 master poster metadata slots (pointing to official artwork paths)

INSERT INTO public.poster_master_versions (
  slot_key, language, version_number, status, storage_bucket, storage_path,
  fallback_public_path, file_name, mime_type, layout_config, published_at
) VALUES
  (
    'design_1', 'en', 2, 'published', 'poster-masters', '',
    '/assets/aistudio/namma_stores_en_master_v2.png',
    'namma_stores_en_master_v2.png', 'image/png',
    '{
      "shopName": { "x": 0.5, "y": 0.23, "maxWidth": 0.80, "fontSize": 56, "color": "#143D2B", "align": "center", "fontFamily": "Plus Jakarta Sans", "maskColor": "#FAF8F3" },
      "qrBox": { "x": 0.5, "y": 0.54, "size": 0.42, "padding": 0.03, "bgColor": "#FFFFFF", "fgColor": "#143D2B" },
      "location": { "x": 0.5, "y": 0.81, "maxWidth": 0.78, "fontSize": 28, "color": "#2E4539", "align": "center", "fontFamily": "Plus Jakarta Sans", "maskColor": "#FAF8F3" }
    }'::jsonb,
    now()
  ),
  (
    'design_1', 'kn', 2, 'published', 'poster-masters', '',
    '/assets/aistudio/namma_stores_kn_master_v2.png',
    'namma_stores_kn_master_v2.png', 'image/png',
    '{
      "shopName": { "x": 0.5, "y": 0.23, "maxWidth": 0.80, "fontSize": 52, "color": "#143D2B", "align": "center", "fontFamily": "Noto Sans Kannada", "maskColor": "#FAF8F3" },
      "qrBox": { "x": 0.5, "y": 0.54, "size": 0.42, "padding": 0.03, "bgColor": "#FFFFFF", "fgColor": "#143D2B" },
      "location": { "x": 0.5, "y": 0.81, "maxWidth": 0.78, "fontSize": 26, "color": "#2E4539", "align": "center", "fontFamily": "Noto Sans Kannada", "maskColor": "#FAF8F3" }
    }'::jsonb,
    now()
  )
ON CONFLICT (slot_key, language, version_number) DO NOTHING;

UPDATE public.poster_design_slots
SET
  active_en_version_id = (
    SELECT id FROM public.poster_master_versions
    WHERE slot_key = 'design_1' AND language = 'en' AND version_number = 2 LIMIT 1
  ),
  active_kn_version_id = (
    SELECT id FROM public.poster_master_versions
    WHERE slot_key = 'design_1' AND language = 'kn' AND version_number = 2 LIMIT 1
  ),
  is_active_for_new_sellers = true
WHERE slot_key = 'design_1'
  AND (active_en_version_id IS NULL OR active_kn_version_id IS NULL);

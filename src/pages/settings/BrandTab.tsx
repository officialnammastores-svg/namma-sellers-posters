import { Upload } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../components/ui/Toast';
import { apiRequest, formatBytes, formatDateTime } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { BrandAsset } from '../../types/domain';

export function BrandTab() {
  const { isOwner, refreshBrand } = useAuth();
  const { pushToast } = useToast();
  const [assets, setAssets] = useState<BrandAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadingVariant, setUploadingVariant] = useState<string | null>(null);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ assets: BrandAsset[] }>('/api/brand');
      setAssets(res.assets || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load brand assets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  async function handleFileSelect(variant: 'light_logo' | 'dark_logo', file: File | null) {
    if (!file) return;
    if (!['image/svg+xml', 'image/png', 'image/jpeg'].includes(file.type)) {
      pushToast({ variant: 'error', title: 'Unsupported format', description: 'Use SVG, PNG, or JPG.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      pushToast({ variant: 'error', title: 'File too large', description: 'Maximum size is 5 MB.' });
      return;
    }

    setUploadingVariant(variant);
    try {
      const fd = new FormData();
      fd.append('variant', variant);
      fd.append('file', file);
      await apiRequest('/api/brand/upload', { method: 'POST', formData: fd });
      pushToast({ variant: 'success', title: 'Brand logo updated' });
      await Promise.all([loadAssets(), refreshBrand()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Logo upload failed',
        description: err instanceof Error ? err.message : 'Verify Supabase brand-assets bucket.',
      });
    } finally {
      setUploadingVariant(null);
    }
  }

  if (loading) return <LoadingState message="Loading brand assets…" />;
  if (error) return <ErrorState message={error} onRetry={() => void loadAssets()} />;

  const variants: Array<{
    key: 'light_logo' | 'dark_logo';
    title: string;
    subtitle: string;
    previewBg: string;
  }> = [
    {
      key: 'light_logo',
      title: 'Light Surface Logo',
      subtitle: 'Displayed on Login, Sidebar, and Public Storefront headers.',
      previewBg: 'bg-[#FAF8F3]',
    },
    {
      key: 'dark_logo',
      title: 'Dark Surface Logo',
      subtitle: 'Displayed on dark green bands inside Poster Studio templates.',
      previewBg: 'bg-[#143D2B]',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-[#17211C]">Central Brand Assets</h2>
        <p className="text-xs text-[#5B6862]">
          Upload official SVG, PNG, or JPG logos (max 5 MB) to private Supabase Storage. Falls back
          to <span className="font-mono">public/assets/namma-stores-logo.png</span> when unset.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {variants.map((v) => {
          const asset = assets.find((a) => a.variant === v.key);
          return (
            <div key={v.key} className="rounded-xl border border-[#E5E0D5] bg-white p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#17211C]">{v.title}</h3>
                <p className="text-xs text-[#717F78]">{v.subtitle}</p>
              </div>

              <div
                className={`flex h-28 items-center justify-center rounded-lg border border-[#E5E0D5] p-4 ${v.previewBg}`}
              >
                {asset?.signed_url ? (
                  <img
                    src={asset.signed_url}
                    alt={v.title}
                    referrerPolicy="no-referrer"
                    className="max-h-20 w-auto object-contain"
                  />
                ) : (
                  <span
                    className={`text-xs ${v.key === 'dark_logo' ? 'text-white/70' : 'text-[#717F78]'}`}
                  >
                    No custom logo uploaded
                  </span>
                )}
              </div>

              {asset && (
                <p className="font-mono text-[11px] text-[#5B6862]">
                  {asset.file_name} · {formatBytes(asset.file_size_bytes)} · Updated{' '}
                  {formatDateTime(asset.updated_at)}
                </p>
              )}

              {isOwner && (
                <label className="inline-block">
                  <input
                    type="file"
                    accept="image/svg+xml,image/png,image/jpeg"
                    className="sr-only"
                    onChange={(e) => void handleFileSelect(v.key, e.target.files?.[0] || null)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={uploadingVariant === v.key}
                    onClick={(e) => {
                      const input = e.currentTarget.previousElementSibling as HTMLInputElement | null;
                      input?.click();
                    }}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {asset ? 'Replace Logo' : 'Upload Logo'}
                  </Button>
                </label>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

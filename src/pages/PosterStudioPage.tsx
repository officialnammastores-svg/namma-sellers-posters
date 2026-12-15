import {
  AlertTriangle,
  Download,
  FileCheck2,
  Mail,
  MessageCircle,
  Save,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Field, Select } from '../components/ui/FormFields';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';
import { apiRequest, buildWhatsAppShareUrl, formatBytes, formatDateTime } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  exportPosterFile,
  getDefaultLayout,
  POSTER_FORMAT_SPECS,
  renderPosterToCanvas,
} from '../lib/posterRenderer';
import type {
  GeneratedPoster,
  PosterDesignSlot,
  PosterFormat,
  PosterLanguage,
  PosterMasterVersion,
  PosterSlotKey,
  Seller,
} from '../types/domain';

export function PosterStudioPage() {
  const [searchParams] = useSearchParams();
  const { brand, resendConfigured } = useAuth();
  const { pushToast } = useToast();

  const [sellers, setSellers] = useState<Seller[]>([]);
  const [slots, setSlots] = useState<PosterDesignSlot[]>([]);
  const [generatedHistory, setGeneratedHistory] = useState<GeneratedPoster[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const initialSellerId = searchParams.get('sellerId') || '';
  const initialLangParam = searchParams.get('lang');
  const initialSlotParam = searchParams.get('slotKey');
  const initialVersionParam = searchParams.get('versionId') || '';

  const [selectedSellerId, setSelectedSellerId] = useState(initialSellerId);
  const [language, setLanguage] = useState<PosterLanguage>(
    initialLangParam === 'kn' ? 'kn' : 'en'
  );
  const [slotKey, setSlotKey] = useState<PosterSlotKey>(
    initialSlotParam === 'design_2' || initialSlotParam === 'design_3'
      ? initialSlotParam
      : 'design_1'
  );
  const [previewVersionId, setPreviewVersionId] = useState<string>(initialVersionParam);
  const [format, setFormat] = useState<PosterFormat>('a4');

  const [usedMasterArtwork, setUsedMasterArtwork] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [generating, setGenerating] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sellersRes, slotsRes, historyRes] = await Promise.all([
        apiRequest<{ sellers: Seller[] }>('/api/sellers?page_size=100'),
        apiRequest<{ slots: PosterDesignSlot[] }>('/api/posters/slots'),
        apiRequest<{ posters: GeneratedPoster[] }>('/api/posters/generated'),
      ]);
      const loadedSellers = sellersRes.sellers || [];
      const loadedSlots = slotsRes.slots || [];
      setSellers(loadedSellers);
      setSlots(loadedSlots);
      setGeneratedHistory(historyRes.posters || []);

      setSelectedSellerId((prev) => prev || loadedSellers[0]?.id || '');
      if (!initialSlotParam) {
        const activeSlot = loadedSlots.find((s) => s.is_active_for_new_sellers);
        if (activeSlot) setSlotKey(activeSlot.slot_key);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Poster Studio.');
    } finally {
      setLoading(false);
    }
  }, [initialSlotParam]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const selectedSeller = useMemo(
    () => sellers.find((s) => s.id === selectedSellerId) || null,
    [sellers, selectedSellerId]
  );

  const selectedSlot = useMemo(
    () => slots.find((s) => s.slot_key === slotKey) || null,
    [slots, slotKey]
  );

  const availableVersionsForSlotLang = useMemo(() => {
    return (selectedSlot?.versions || []).filter((v) => v.language === language);
  }, [selectedSlot, language]);

  const activeMasterVersion: PosterMasterVersion | null = useMemo(() => {
    if (previewVersionId) {
      const found = availableVersionsForSlotLang.find((v) => v.id === previewVersionId);
      if (found) return found;
    }
    const activeId =
      language === 'kn' ? selectedSlot?.active_kn_version_id : selectedSlot?.active_en_version_id;
    return (
      availableVersionsForSlotLang.find((v) => v.id === activeId) ||
      availableVersionsForSlotLang[0] ||
      null
    );
  }, [availableVersionsForSlotLang, language, previewVersionId, selectedSlot]);

  const trackingUrl = selectedSeller?.primary_qr
    ? `${window.location.origin}/q/${selectedSeller.primary_qr.token}`
    : `${window.location.origin}/q/preview`;

  // Live Canvas preview
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedSeller) return;
    let cancelled = false;

    async function draw() {
      setRendering(true);
      try {
        const masterUrl =
          activeMasterVersion?.signed_url || activeMasterVersion?.fallback_public_path || null;
        const result = await renderPosterToCanvas(canvas!, {
          shopName: selectedSeller!.shop_name,
          shopNameKn: selectedSeller!.shop_name_kn,
          sellerCode: selectedSeller!.seller_code,
          area: selectedSeller!.area,
          city: selectedSeller!.city,
          trackingUrl,
          language,
          format,
          masterImageUrl: masterUrl,
          brandLogoUrl: brand.darkLogoUrl || brand.lightLogoUrl,
          layoutConfig: activeMasterVersion?.layout_config || getDefaultLayout(language),
          previewScale: 0.32,
        });
        if (!cancelled) {
          setUsedMasterArtwork(result.usedMasterArtwork);
        }
      } catch {
        // handled cleanly
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    void draw();
    return () => {
      cancelled = true;
    };
  }, [selectedSeller, language, format, activeMasterVersion, trackingUrl, brand]);

  async function handleDownloadDirect() {
    if (!selectedSeller) return;
    setGenerating(true);
    try {
      const masterUrl =
        activeMasterVersion?.signed_url || activeMasterVersion?.fallback_public_path || null;
      const file = await exportPosterFile({
        shopName: selectedSeller.shop_name,
        shopNameKn: selectedSeller.shop_name_kn,
        sellerCode: selectedSeller.seller_code,
        area: selectedSeller.area,
        city: selectedSeller.city,
        trackingUrl,
        language,
        format,
        masterImageUrl: masterUrl,
        brandLogoUrl: brand.darkLogoUrl || brand.lightLogoUrl,
        layoutConfig: activeMasterVersion?.layout_config || getDefaultLayout(language),
      });

      const url = URL.createObjectURL(file.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      pushToast({
        variant: 'success',
        title: 'Print-ready poster downloaded',
        description: `${file.fileName} (${formatBytes(file.blob.size)})`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Unable to generate poster.',
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleGenerateAndStore(storeBothLanguages = false) {
    if (!selectedSeller || !selectedSeller.primary_qr) {
      pushToast({
        variant: 'error',
        title: 'Missing seller QR',
        description: 'Select a seller with an active primary QR code.',
      });
      return;
    }

    setGenerating(true);
    try {
      const langsToGenerate: PosterLanguage[] = storeBothLanguages ? ['en', 'kn'] : [language];

      for (const lang of langsToGenerate) {
        const activeId =
          lang === 'kn' ? selectedSlot?.active_kn_version_id : selectedSlot?.active_en_version_id;
        const version =
          (selectedSlot?.versions || []).find((v) => v.id === activeId) ||
          (selectedSlot?.versions || []).find((v) => v.language === lang) ||
          null;

        const file = await exportPosterFile({
          shopName: selectedSeller.shop_name,
          shopNameKn: selectedSeller.shop_name_kn,
          sellerCode: selectedSeller.seller_code,
          area: selectedSeller.area,
          city: selectedSeller.city,
          trackingUrl,
          language: lang,
          format,
          masterImageUrl: version?.signed_url || version?.fallback_public_path || null,
          brandLogoUrl: brand.darkLogoUrl || brand.lightLogoUrl,
          layoutConfig: version?.layout_config || getDefaultLayout(lang),
        });

        const fd = new FormData();
        fd.append('seller_id', selectedSeller.id);
        fd.append('qr_code_id', selectedSeller.primary_qr.id);
        fd.append('slot_key', slotKey);
        if (version?.id) fd.append('master_version_id', version.id);
        fd.append('language', lang);
        fd.append('format', format);
        fd.append('file', new File([file.blob], file.fileName, { type: file.mimeType }));

        await apiRequest('/api/posters/generated', { method: 'POST', formData: fd });
      }

      pushToast({
        variant: 'success',
        title: storeBothLanguages
          ? 'English & Kannada posters saved to private storage'
          : 'Poster saved to private storage',
      });
      const historyRes = await apiRequest<{ posters: GeneratedPoster[] }>('/api/posters/generated');
      setGeneratedHistory(historyRes.posters || []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Storage upload failed',
        description:
          err instanceof Error
            ? err.message
            : 'Check Supabase Storage seller-posters bucket configuration.',
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleSignedDownload(posterId: string) {
    try {
      const res = await apiRequest<{ download_url: string; file_name: string }>(
        `/api/posters/generated/${posterId}/download`
      );
      const a = document.createElement('a');
      a.href = res.download_url;
      a.download = res.file_name;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Signed download unavailable',
        description: err instanceof Error ? err.message : 'Unable to sign URL.',
      });
    }
  }

  async function handleEmailPoster(posterId: string) {
    try {
      const res = await apiRequest<{ configured: boolean; sent: boolean; message?: string; error?: string }>(
        `/api/posters/generated/${posterId}/email`,
        { method: 'POST' }
      );
      if (!res.configured) {
        pushToast({
          variant: 'info',
          title: 'Email not configured',
          description: res.message || 'Configure RESEND_API_KEY to email posters.',
        });
      } else if (res.sent) {
        pushToast({ variant: 'success', title: 'Poster emailed to seller' });
      } else {
        pushToast({ variant: 'error', title: 'Email failed', description: res.error || '' });
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Email failed',
        description: err instanceof Error ? err.message : 'Unable to dispatch email.',
      });
    }
  }

  function getPosterWhatsAppUrl(poster: GeneratedPoster): string {
    const seller = sellers.find((s) => s.id === poster.seller_id);
    if (!seller) return 'https://wa.me/';
    return buildWhatsAppShareUrl(
      seller.whatsapp_number || seller.mobile_number,
      `Namaskara ${seller.owner_name}, your Namma Stores ${poster.language.toUpperCase()} QR poster (${poster.file_name}) is ready for ${seller.shop_name}.`
    );
  }

  async function markWhatsAppShareOpened(poster: GeneratedPoster) {
    try {
      await apiRequest(`/api/posters/generated/${poster.id}/whatsapp`, { method: 'POST' });
      const historyRes = await apiRequest<{ posters: GeneratedPoster[] }>('/api/posters/generated');
      setGeneratedHistory(historyRes.posters || []);
    } catch {
      // non-blocking
    }
  }

  if (loading) return <LoadingState message="Loading Poster Studio…" />;
  if (error) return <ErrorState message={error} onRetry={() => void loadWorkspace()} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#17211C]">Poster Studio</h1>
          <p className="mt-0.5 text-xs text-[#5B6862]">
            Generate 300-DPI bilingual English &amp; Kannada seller posters using approved master artwork.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void handleDownloadDirect()}
            loading={generating}
            disabled={!selectedSeller}
          >
            <Download className="h-4 w-4" />
            Download {format.toUpperCase()}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleGenerateAndStore(false)}
            loading={generating}
            disabled={!selectedSeller}
          >
            <Save className="h-4 w-4" />
            Store ({language.toUpperCase()})
          </Button>
          <Button
            onClick={() => void handleGenerateAndStore(true)}
            loading={generating}
            disabled={!selectedSeller}
          >
            <FileCheck2 className="h-4 w-4" />
            Save EN + KN Pair
          </Button>
        </div>
      </div>

      {sellers.length === 0 ? (
        <EmptyState
          title="No sellers available"
          description="Create a seller first so Poster Studio can bind their permanent QR token and shop details."
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Controls Column */}
          <div className="lg:col-span-5 space-y-5 rounded-xl border border-[#E5E0D5] bg-white p-5 h-fit">
            <Field label="Seller" required>
              <Select
                value={selectedSellerId}
                onChange={(e) => setSelectedSellerId(e.target.value)}
              >
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.seller_code} — {s.shop_name} ({s.area})
                  </option>
                ))}
              </Select>
            </Field>

            <div>
              <span className="block text-xs font-medium text-[#313E38] mb-1.5">Language</span>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setLanguage('en');
                    setPreviewVersionId('');
                  }}
                  className={`rounded-md py-2 text-xs font-medium transition-colors ${
                    language === 'en' ? 'bg-[#143D2B] text-white' : 'text-[#4D5B54] hover:text-[#17211C]'
                  }`}
                >
                  English (EN)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLanguage('kn');
                    setPreviewVersionId('');
                  }}
                  className={`rounded-md py-2 text-xs font-medium transition-colors font-kannada ${
                    language === 'kn' ? 'bg-[#143D2B] text-white' : 'text-[#4D5B54] hover:text-[#17211C]'
                  }`}
                >
                  ಕನ್ನಡ (KN)
                </button>
              </div>
            </div>

            <Field label="Master Design Slot">
              <Select
                value={slotKey}
                onChange={(e) => {
                  setSlotKey(e.target.value as PosterSlotKey);
                  setPreviewVersionId('');
                }}
              >
                {slots.map((slot) => (
                  <option key={slot.slot_key} value={slot.slot_key}>
                    {slot.label}
                    {slot.is_active_for_new_sellers ? ' (Active Default)' : ''}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label="Preview Specific Master Version"
              hint="Non-destructive preview without activating"
            >
              <Select
                value={previewVersionId}
                onChange={(e) => setPreviewVersionId(e.target.value)}
              >
                <option value="">Active published version</option>
                {availableVersionsForSlotLang.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version_number} ({v.status}) — {v.file_name || 'Master'}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Output Print Format">
              <Select
                value={format}
                onChange={(e) => setFormat(e.target.value as PosterFormat)}
              >
                {Object.values(POSTER_FORMAT_SPECS).map((spec) => (
                  <option key={spec.key} value={spec.key}>
                    {spec.label}
                  </option>
                ))}
              </Select>
            </Field>

            {selectedSeller && (
              <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#717F78]">Seller Code</span>
                  <span className="font-mono font-semibold text-[#143D2B]">
                    {selectedSeller.seller_code}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#717F78]">Artwork Source</span>
                  <span className="text-[#17211C]">
                    {usedMasterArtwork ? 'Approved Master PNG' : 'Vector Fallback (upload master in Settings)'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#717F78]">QR Encoding</span>
                  <span className="font-mono text-[#17211C]">EC Level H · 4-mod quiet</span>
                </div>
                {language === 'kn' && !selectedSeller.shop_name_kn && (
                  <p className="pt-1 text-[11px] text-[#92400E]">
                    Note: This seller has no Kannada shop name entered yet; English shop name is
                    displayed. Edit the seller to add Kannada text.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Live Preview Column */}
          <div className="lg:col-span-7 rounded-xl border border-[#E5E0D5] bg-white p-5">
            <div className="flex items-center justify-between border-b border-[#EFECE4] pb-3 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-[#17211C]">Live Print Preview</h2>
                <p className="text-[11px] text-[#717F78]">
                  {POSTER_FORMAT_SPECS[format].widthMm} × {POSTER_FORMAT_SPECS[format].heightMm} mm ·{' '}
                  {POSTER_FORMAT_SPECS[format].widthPx} × {POSTER_FORMAT_SPECS[format].heightPx} px
                </p>
              </div>
              {rendering && <span className="text-xs text-[#717F78]">Rendering…</span>}
            </div>

            {!rendering && selectedSeller && !usedMasterArtwork && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#F0D59E] bg-[#FEF9EC] px-3.5 py-2.5 text-xs text-[#78350F]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                <div>
                  <p className="font-semibold">
                    Approved official master PNG not found — showing fallback layout
                  </p>
                  <p className="mt-0.5 leading-relaxed text-[#92400E]">
                    Expected{' '}
                    <span className="font-mono">
                      {language === 'kn'
                        ? 'public/assets/aistudio/namma_stores_kn_master_v2.png'
                        : 'public/assets/aistudio/namma_stores_en_master_v2.png'}
                    </span>{' '}
                    or a published master uploaded in Settings &rarr; Master Posters. Do not treat
                    this fallback as the official approved artwork.
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-center rounded-lg bg-[#F3F0E8] p-4 sm:p-6">
              <canvas
                ref={canvasRef}
                className="max-h-[560px] w-auto max-w-full rounded border border-[#DDD7CB] bg-[#FAF8F3] shadow-sm"
              />
            </div>
          </div>
        </div>
      )}

      {/* Stored Generated Posters History */}
      <div className="rounded-xl border border-[#E5E0D5] bg-white">
        <div className="border-b border-[#EFECE4] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#17211C]">
            Stored Seller Posters (Private Storage)
          </h2>
          <p className="text-xs text-[#717F78]">
            Generated English and Kannada files are stored separately in private Supabase Storage and
            served via short-lived signed URLs.
          </p>
        </div>

        {generatedHistory.length === 0 ? (
          <p className="px-5 py-10 text-center text-xs text-[#717F78]">
            No generated posters stored yet. Click “Save EN + KN Pair” to archive print-ready files.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] text-[#717F78]">
                  <th className="px-5 py-2.5">Seller &amp; File</th>
                  <th className="px-4 py-2.5">Lang / Format</th>
                  <th className="px-4 py-2.5">Delivery Status</th>
                  <th className="px-4 py-2.5">Generated</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F0E8]">
                {generatedHistory.map((p) => (
                  <tr key={p.id} className="hover:bg-[#FAF8F3]/70">
                    <td className="px-5 py-2.5">
                      <p className="font-medium text-[#17211C]">
                        <span className="font-mono text-[#143D2B] mr-1.5">{p.seller_code}</span>
                        {p.shop_name}
                      </p>
                      <p className="font-mono text-[11px] text-[#717F78]">
                        {p.file_name} · {formatBytes(p.file_size_bytes)}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 font-mono uppercase text-[#394741]">
                      {p.language} · {p.format}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          label={`Email: ${p.email_status}`}
                          tone={
                            p.email_status === 'delivered' || p.email_status === 'sent'
                              ? 'success'
                              : p.email_status === 'failed'
                                ? 'danger'
                                : 'neutral'
                          }
                        />
                        <StatusBadge
                          label={`WA: ${p.whatsapp_status}`}
                          tone={p.whatsapp_status === 'share_opened' ? 'primary' : 'neutral'}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#5B6862]">
                      {formatDateTime(p.created_at)}
                    </td>
                    <td className="px-5 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleSignedDownload(p.id)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleEmailPoster(p.id)}
                          title={
                            resendConfigured ? 'Send poster PDF via Resend' : 'Resend not configured'
                          }
                        >
                          <Mail className="h-3.5 w-3.5" />
                        </Button>
                        <a
                          href={getPosterWhatsAppUrl(p)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => void markWhatsAppShareOpened(p)}
                          title="Open WhatsApp manual share"
                          className="inline-flex h-8 items-center justify-center rounded-lg border border-[#DDD7CB] bg-white px-2.5 text-[#15623B] hover:bg-[#ECF7F0] transition-colors"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

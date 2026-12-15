import {
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  History,
  Plus,
  Power,
  ShieldCheck,
} from 'lucide-react';
import QRCode from 'qrcode';
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Field, Input, Select } from '../components/ui/FormFields';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';
import { apiRequest, formatDateTime } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { Seller, SellerQrCode } from '../types/domain';

interface ScanEventRow {
  id: string;
  visitor_hash: string;
  is_bot: boolean;
  is_duplicate: boolean;
  is_valid_redirect: boolean;
  country_code: string;
  referrer: string;
  scanned_at: string;
}

export function QrCodesPage() {
  const [searchParams] = useSearchParams();
  const { can, refreshSession } = useAuth();
  const { pushToast } = useToast();

  const [qrCodes, setQrCodes] = useState<SellerQrCode[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sellerFilter, setSellerFilter] = useState(searchParams.get('sellerId') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previewQr, setPreviewQr] = useState<SellerQrCode | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    seller_id: '',
    campaign_name: '',
    destination_url: '',
  });
  const [saving, setSaving] = useState(false);

  const [editQr, setEditQr] = useState<SellerQrCode | null>(null);
  const [editForm, setEditForm] = useState({ campaign_name: '', destination_url: '' });

  const [historyQr, setHistoryQr] = useState<SellerQrCode | null>(null);
  const [scanEvents, setScanEvents] = useState<ScanEventRow[]>([]);
  const [loadingScans, setLoadingScans] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qrPath = sellerFilter
        ? `/api/qr-codes?seller_id=${encodeURIComponent(sellerFilter)}`
        : '/api/qr-codes';
      const [qrRes, sellersRes] = await Promise.all([
        apiRequest<{ qr_codes: SellerQrCode[] }>(qrPath),
        apiRequest<{ sellers: Seller[] }>('/api/sellers?page_size=100'),
      ]);
      setQrCodes(qrRes.qr_codes || []);
      setSellers(sellersRes.sellers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load QR codes.');
    } finally {
      setLoading(false);
    }
  }, [sellerFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function trackingUrl(token: string): string {
    return `${window.location.origin}/q/${token}`;
  }

  async function openPreview(qr: SellerQrCode) {
    setPreviewQr(qr);
    const dataUrl = await QRCode.toDataURL(trackingUrl(qr.token), {
      errorCorrectionLevel: 'H',
      margin: 4,
      width: 600,
      color: {
        dark: '#143D2B',
        light: '#FFFFFF',
      },
    });
    setPreviewDataUrl(dataUrl);
  }

  async function downloadPng(qr: SellerQrCode) {
    const dataUrl = await QRCode.toDataURL(trackingUrl(qr.token), {
      errorCorrectionLevel: 'H',
      margin: 4,
      width: 1400,
      color: {
        dark: '#143D2B',
        light: '#FFFFFF',
      },
    });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${qr.seller_code || 'namma'}-${qr.is_primary ? 'primary' : 'campaign'}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function downloadSvg(qr: SellerQrCode) {
    const svg = await QRCode.toString(trackingUrl(qr.token), {
      type: 'svg',
      errorCorrectionLevel: 'H',
      margin: 4,
      color: {
        dark: '#143D2B',
        light: '#FFFFFF',
      },
    });
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${qr.seller_code || 'namma'}-${qr.is_primary ? 'primary' : 'campaign'}-qr.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function copyUrl(qr: SellerQrCode) {
    try {
      await navigator.clipboard.writeText(trackingUrl(qr.token));
      pushToast({ variant: 'success', title: 'Tracking URL copied' });
    } catch {
      pushToast({ variant: 'error', title: 'Clipboard copy unavailable' });
    }
  }

  async function verifyQr(qr: SellerQrCode) {
    try {
      const res = await apiRequest<{
        valid: boolean;
        active: boolean;
        resolved_destination: string | null;
        reason: string;
      }>(`/api/qr-codes/${qr.id}/verify`);
      pushToast({
        variant: res.valid && res.active ? 'success' : 'info',
        title: res.valid && res.active ? 'QR verified live' : 'QR redirect inactive',
        description: res.resolved_destination
          ? `${res.reason} Destination: ${res.resolved_destination}`
          : res.reason,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Verification failed',
        description: err instanceof Error ? err.message : 'Unable to verify QR code.',
      });
    }
  }

  async function toggleActive(qr: SellerQrCode) {
    try {
      await apiRequest(`/api/qr-codes/${qr.id}`, {
        method: 'PATCH',
        body: { is_active: !qr.is_active },
      });
      pushToast({
        variant: 'success',
        title: qr.is_active ? 'QR code deactivated' : 'QR code reactivated',
      });
      await Promise.all([loadData(), refreshSession()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Status update failed',
        description: err instanceof Error ? err.message : 'Unable to toggle QR.',
      });
    }
  }

  async function handleCreateCampaignQr(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/qr-codes', {
        method: 'POST',
        body: {
          seller_id: createForm.seller_id,
          campaign_name: createForm.campaign_name,
          destination_url: createForm.destination_url,
          is_active: true,
        },
      });
      pushToast({ variant: 'success', title: 'Campaign QR code created' });
      setCreateOpen(false);
      setCreateForm({ seller_id: '', campaign_name: '', destination_url: '' });
      await Promise.all([loadData(), refreshSession()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Creation failed',
        description: err instanceof Error ? err.message : 'Unable to create campaign QR.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editQr) return;
    setSaving(true);
    try {
      await apiRequest(`/api/qr-codes/${editQr.id}`, {
        method: 'PATCH',
        body: {
          campaign_name: editForm.campaign_name,
          destination_url: editForm.destination_url,
        },
      });
      pushToast({ variant: 'success', title: 'QR configuration updated' });
      setEditQr(null);
      await loadData();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update QR.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function openHistory(qr: SellerQrCode) {
    setHistoryQr(qr);
    setLoadingScans(true);
    try {
      const res = await apiRequest<{ scans: ScanEventRow[] }>(`/api/qr-codes/${qr.id}/scans`);
      setScanEvents(res.scans || []);
    } catch {
      setScanEvents([]);
    } finally {
      setLoadingScans(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#17211C]">QR Codes</h1>
          <p className="mt-0.5 text-xs text-[#5B6862]">
            Permanent seller tokens and campaign QR codes (Level H · 4-module quiet zone · Deep Forest Green).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select
            value={sellerFilter}
            onChange={(e) => setSellerFilter(e.target.value)}
            className="w-52"
            aria-label="Filter by seller"
          >
            <option value="">All Sellers</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.seller_code} — {s.shop_name}
              </option>
            ))}
          </Select>

          {can('perm_generate_qr') && (
            <Button
              onClick={() => {
                setCreateForm({
                  seller_id: sellerFilter || sellers[0]?.id || '',
                  campaign_name: '',
                  destination_url: '',
                });
                setCreateOpen(true);
              }}
              disabled={sellers.length === 0}
            >
              <Plus className="h-4 w-4" />
              Campaign QR
            </Button>
          )}
        </div>
      </div>

      {loading && <LoadingState message="Loading QR codes…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadData()} />}

      {!loading && !error && qrCodes.length === 0 && (
        <EmptyState
          title="No QR codes yet"
          description="Onboard a seller to automatically issue their immutable primary permanent QR token."
        />
      )}

      {!loading && !error && qrCodes.length > 0 && (
        <div className="rounded-xl border border-[#E5E0D5] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#EFECE4] text-xs font-medium text-[#717F78]">
                  <th className="px-5 py-3">Seller &amp; Campaign</th>
                  <th className="px-4 py-3">Tracking Token</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Scans / Unique</th>
                  <th className="px-5 py-3 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F0E8]">
                {qrCodes.map((qr) => (
                  <tr key={qr.id} className="hover:bg-[#FAF8F3]/70">
                    <td className="px-5 py-3">
                      <p className="font-medium text-[#17211C]">
                        <span className="font-mono text-xs text-[#143D2B] mr-1.5">
                          {qr.seller_code}
                        </span>
                        {qr.shop_name}
                      </p>
                      <p className="mt-0.5 text-xs text-[#717F78]">
                        {qr.campaign_name} {qr.is_primary ? '· Primary Permanent' : '· Campaign'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-[#17211C]">/q/{qr.token.slice(0, 14)}…</p>
                      <p className="max-w-[240px] truncate text-[11px] text-[#717F78]">
                        {qr.destination_url || 'Default storefront (/s/:slug)'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={
                          qr.is_active && qr.seller_status === 'active'
                            ? 'Active'
                            : qr.seller_status === 'inactive'
                              ? 'Seller Inactive'
                              : 'Inactive'
                        }
                        tone={qr.is_active && qr.seller_status === 'active' ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      <span>{qr.scan_count}</span>
                      <span className="text-[#8E9993]"> / </span>
                      <span className="font-semibold text-[#143D2B]">{qr.unique_visitor_count}</span>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button size="sm" variant="secondary" onClick={() => void openPreview(qr)}>
                          Preview
                        </Button>
                        <button
                          type="button"
                          onClick={() => void copyUrl(qr)}
                          title="Copy tracking URL"
                          className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8]"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadPng(qr)}
                          title="Download High-Res PNG"
                          className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8]"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void verifyQr(qr)}
                          title="Verify QR status"
                          className="rounded-md p-1.5 text-[#143D2B] hover:bg-[#EDF2EF]"
                        >
                          <ShieldCheck className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openHistory(qr)}
                          title="Scan history"
                          className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8]"
                        >
                          <History className="h-4 w-4" />
                        </button>
                        {can('perm_generate_qr') && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditQr(qr);
                                setEditForm({
                                  campaign_name: qr.campaign_name,
                                  destination_url: qr.destination_url || '',
                                });
                              }}
                              title="Edit campaign & destination"
                              className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8]"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleActive(qr)}
                              title={qr.is_active ? 'Deactivate QR' : 'Reactivate QR'}
                              className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8]"
                            >
                              <Power className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* QR Preview & Download Modal */}
      <Modal
        open={Boolean(previewQr)}
        onClose={() => setPreviewQr(null)}
        title={previewQr ? `${previewQr.seller_code} — ${previewQr.campaign_name}` : 'QR Preview'}
        size="md"
        footer={
          previewQr ? (
            <>
              <Button variant="secondary" onClick={() => void downloadSvg(previewQr)}>
                Download SVG
              </Button>
              <Button onClick={() => void downloadPng(previewQr)}>
                Download High-Res PNG
              </Button>
            </>
          ) : null
        }
      >
        {previewQr && (
          <div className="flex flex-col items-center space-y-4">
            <div className="rounded-xl border border-[#E5E0D5] bg-white p-4">
              {previewDataUrl && (
                <img
                  src={previewDataUrl}
                  alt={`QR Code for ${previewQr.shop_name}`}
                  className="h-60 w-60"
                />
              )}
            </div>
            <div className="w-full rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-3 text-center">
              <p className="text-[11px] text-[#717F78]">Immutable Permanent Tracking URL</p>
              <p className="mt-1 break-all font-mono text-xs text-[#17211C]">
                {trackingUrl(previewQr.token)}
              </p>
              <div className="mt-2 flex items-center justify-center gap-3 text-[11px] text-[#4D5B54]">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#143D2B]" />
                  Error Correction H
                </span>
                <span>·</span>
                <span>Quiet Zone: 4 modules</span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Create Campaign QR */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Campaign QR Code"
        description="Adds an additional immutable QR token for a specific campaign without altering the seller's primary permanent QR."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-qr-form" loading={saving}>
              Generate QR Token
            </Button>
          </>
        }
      >
        <form id="create-qr-form" onSubmit={handleCreateCampaignQr} className="space-y-4">
          <Field label="Seller" required>
            <Select
              required
              value={createForm.seller_id}
              onChange={(e) => setCreateForm({ ...createForm, seller_id: e.target.value })}
            >
              <option value="">Select seller…</option>
              {sellers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.seller_code} — {s.shop_name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Campaign Name" required>
            <Input
              required
              value={createForm.campaign_name}
              onChange={(e) => setCreateForm({ ...createForm, campaign_name: e.target.value })}
              placeholder="e.g. Festival Counter Standee"
            />
          </Field>
          <Field label="Custom Destination URL" hint="Optional (defaults to seller storefront)">
            <Input
              value={createForm.destination_url}
              onChange={(e) => setCreateForm({ ...createForm, destination_url: e.target.value })}
              placeholder="https://nammastores.in/..."
            />
          </Field>
        </form>
      </Modal>

      {/* Edit QR Campaign / Destination */}
      <Modal
        open={Boolean(editQr)}
        onClose={() => setEditQr(null)}
        title="Edit QR Configuration"
        description="The QR token itself is permanently immutable after creation."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditQr(null)}>
              Cancel
            </Button>
            <Button type="submit" form="edit-qr-form" loading={saving}>
              Save Changes
            </Button>
          </>
        }
      >
        <form id="edit-qr-form" onSubmit={handleSaveEdit} className="space-y-4">
          <Field label="Campaign Name" required>
            <Input
              required
              value={editForm.campaign_name}
              onChange={(e) => setEditForm({ ...editForm, campaign_name: e.target.value })}
            />
          </Field>
          <Field label="Custom Destination URL" hint="Leave blank to use default storefront">
            <Input
              value={editForm.destination_url}
              onChange={(e) => setEditForm({ ...editForm, destination_url: e.target.value })}
              placeholder="https://..."
            />
          </Field>
        </form>
      </Modal>

      {/* Scan History Modal */}
      <Modal
        open={Boolean(historyQr)}
        onClose={() => setHistoryQr(null)}
        title={historyQr ? `Scan History — ${historyQr.seller_code}` : 'Scan History'}
        size="lg"
      >
        {loadingScans ? (
          <LoadingState message="Loading scan events…" />
        ) : scanEvents.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#717F78]">
            No scan events recorded for this QR code yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EFECE4] text-[#717F78]">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 px-3">Visitor Hash</th>
                  <th className="py-2 px-3">Classification</th>
                  <th className="py-2 pl-3">Country</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F0E8]">
                {scanEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2 pr-3 font-mono text-[#17211C]">
                      {formatDateTime(ev.scanned_at)}
                    </td>
                    <td className="py-2 px-3 font-mono text-[#5B6862]">
                      {ev.visitor_hash.slice(0, 12)}…
                    </td>
                    <td className="py-2 px-3">
                      {ev.is_bot ? (
                        <StatusBadge label="Bot filtered" tone="warning" />
                      ) : ev.is_duplicate ? (
                        <StatusBadge label="Duplicate window" tone="neutral" />
                      ) : (
                        <StatusBadge label="Valid human redirect" tone="success" />
                      )}
                    </td>
                    <td className="py-2 pl-3 font-mono text-[#5B6862]">{ev.country_code || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}

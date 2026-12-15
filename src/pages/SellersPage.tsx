import {
  Download,
  Edit3,
  Eye,
  FileImage,
  Mail,
  MessageCircle,
  Plus,
  QrCode,
  Search,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Field, Input, Select, Textarea } from '../components/ui/FormFields';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';
import { apiRequest, buildWhatsAppShareUrl, formatDateTime } from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  GeneratedPoster,
  Seller,
  SellerCategory,
  SellerQrCode,
  SellerStatus,
} from '../types/domain';

interface SellerFormState {
  shop_name: string;
  shop_name_kn: string;
  owner_name: string;
  mobile_number: string;
  whatsapp_number: string;
  email: string;
  shop_address: string;
  area: string;
  city: string;
  category_id: string;
  status: SellerStatus;
  notes: string;
}

const EMPTY_FORM: SellerFormState = {
  shop_name: '',
  shop_name_kn: '',
  owner_name: '',
  mobile_number: '',
  whatsapp_number: '',
  email: '',
  shop_address: '',
  area: '',
  city: 'Bengaluru',
  category_id: '',
  status: 'active',
  notes: '',
};

export function SellersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { can, resendConfigured, refreshSession } = useAuth();
  const { pushToast } = useToast();

  const [sellers, setSellers] = useState<Seller[]>([]);
  const [categories, setCategories] = useState<SellerCategory[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSeller, setEditingSeller] = useState<Seller | null>(null);
  const [form, setForm] = useState<SellerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [createdSeller, setCreatedSeller] = useState<Seller | null>(null);

  const [detailSellerId, setDetailSellerId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<{
    seller: Seller;
    qr_codes: SellerQrCode[];
    posters: GeneratedPoster[];
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadCategories = useCallback(async () => {
    try {
      const res = await apiRequest<{ categories: SellerCategory[] }>('/api/categories');
      setCategories(res.categories || []);
    } catch {
      // ignore
    }
  }, []);

  const loadSellers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set('page_size', String(pageSize));
      if (search.trim()) qs.set('search', search.trim());
      if (categoryFilter) qs.set('category_id', categoryFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const res = await apiRequest<{ sellers: Seller[]; total: number }>(
        `/api/sellers?${qs.toString()}`
      );
      setSellers(res.sellers || []);
      setTotal(res.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sellers.');
    } finally {
      setLoading(false);
    }
  }, [page, search, categoryFilter, statusFilter]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    void loadSellers();
  }, [loadSellers]);

  useEffect(() => {
    if (searchParams.get('new') === '1' && can('perm_manage_sellers')) {
      openCreateModal();
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
    const urlSearch = searchParams.get('search');
    if (urlSearch !== null && urlSearch !== search) {
      setSearch(urlSearch);
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  function openCreateModal() {
    setEditingSeller(null);
    setForm({
      ...EMPTY_FORM,
      category_id: categories[0]?.id || '',
    });
    setFormOpen(true);
  }

  function openEditModal(seller: Seller) {
    setEditingSeller(seller);
    setForm({
      shop_name: seller.shop_name,
      shop_name_kn: seller.shop_name_kn || '',
      owner_name: seller.owner_name,
      mobile_number: seller.mobile_number,
      whatsapp_number: seller.whatsapp_number || '',
      email: seller.email || '',
      shop_address: seller.shop_address || '',
      area: seller.area,
      city: seller.city || 'Bengaluru',
      category_id: seller.category_id || '',
      status: seller.status,
      notes: seller.notes || '',
    });
    setFormOpen(true);
  }

  async function handleSaveSeller(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        category_id: form.category_id || null,
      };
      if (editingSeller) {
        await apiRequest(`/api/sellers/${editingSeller.id}`, {
          method: 'PATCH',
          body: payload,
        });
        pushToast({
          variant: 'success',
          title: 'Seller updated',
          description: `${form.shop_name} saved. Permanent QR token was preserved.`,
        });
        setFormOpen(false);
      } else {
        const res = await apiRequest<{ seller: Seller }>('/api/sellers', {
          method: 'POST',
          body: payload,
        });
        setFormOpen(false);
        setCreatedSeller(res.seller);
        pushToast({
          variant: 'success',
          title: `Seller ${res.seller.seller_code} created`,
          description: 'Permanent primary QR code generated automatically.',
        });
      }
      await Promise.all([loadSellers(), refreshSession()]);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save seller.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(sellerId: string) {
    setDetailSellerId(sellerId);
    setDetailLoading(true);
    setDetailData(null);
    try {
      const res = await apiRequest<{
        seller: Seller;
        qr_codes: SellerQrCode[];
        posters: GeneratedPoster[];
      }>(`/api/sellers/${sellerId}`);
      setDetailData(res);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Unable to load seller details',
        description: err instanceof Error ? err.message : 'Unknown error',
      });
      setDetailSellerId(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleDownloadPoster(posterId: string) {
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
        title: 'Download failed',
        description: err instanceof Error ? err.message : 'Could not sign download URL.',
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
          description: res.message || 'Configure RESEND_API_KEY to send poster emails.',
        });
      } else if (res.sent) {
        pushToast({ variant: 'success', title: 'Poster email dispatched' });
        if (detailSellerId) void openDetail(detailSellerId);
      } else {
        pushToast({ variant: 'error', title: 'Email dispatch failed', description: res.error || '' });
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Email failed',
        description: err instanceof Error ? err.message : 'Unable to send email.',
      });
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#17211C]">Sellers</h1>
          <p className="mt-0.5 text-xs text-[#5B6862]">
            Onboard sellers with sequential codes, permanent QR tokens, and bilingual posters.
          </p>
        </div>

        {can('perm_manage_sellers') && (
          <Button onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Add Seller
          </Button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E5E0D5] bg-white p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#717F78]" />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by shop name, seller code, owner, mobile, or area…"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="w-44"
            aria-label="Filter by category"
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </Select>

          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-36"
            aria-label="Filter by status"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </div>
      </div>

      {loading && <LoadingState message="Loading sellers…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadSellers()} />}

      {!loading && !error && sellers.length === 0 && (
        <EmptyState
          title="No sellers found"
          description={
            search || categoryFilter || statusFilter
              ? 'No sellers match your active search or filters.'
              : 'Create your first seller to issue sequential seller code NS001 and a permanent QR token.'
          }
          actionLabel={can('perm_manage_sellers') ? 'Add Seller' : undefined}
          onAction={can('perm_manage_sellers') ? openCreateModal : undefined}
        />
      )}

      {!loading && !error && sellers.length > 0 && (
        <div className="rounded-xl border border-[#E5E0D5] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#EFECE4] text-xs font-medium text-[#717F78]">
                  <th className="px-5 py-3">Code &amp; Shop</th>
                  <th className="px-4 py-3">Owner &amp; Contact</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Scans / Unique</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F0E8]">
                {sellers.map((seller) => {
                  const qrUrl = seller.primary_qr
                    ? `${window.location.origin}/q/${seller.primary_qr.token}`
                    : '';
                  const waHref = buildWhatsAppShareUrl(
                    seller.whatsapp_number || seller.mobile_number,
                    `Hello ${seller.owner_name}, here is your Namma Stores QR link for ${seller.shop_name} (${seller.seller_code}): ${qrUrl}`
                  );

                  return (
                    <tr key={seller.id} className="hover:bg-[#FAF8F3]/70">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#143D2B]">
                            {seller.seller_code}
                          </span>
                          <span className="font-medium text-[#17211C]">{seller.shop_name}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#717F78]">
                          {seller.shop_name_kn ? (
                            <span className="font-kannada mr-1.5 text-[#394741]">
                              {seller.shop_name_kn} ·
                            </span>
                          ) : null}
                          {seller.category_name}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-medium text-[#17211C]">{seller.owner_name}</p>
                        <p className="font-mono text-[11px] text-[#5B6862]">{seller.mobile_number}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#4D5B54]">
                        {seller.area}, {seller.city}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          label={seller.status === 'active' ? 'Active' : 'Inactive'}
                          tone={seller.status === 'active' ? 'success' : 'neutral'}
                        />
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="text-[#17211C]">{seller.total_scans ?? 0}</span>
                        <span className="text-[#8E9993]"> / </span>
                        <span className="font-semibold text-[#143D2B]">
                          {seller.unique_visitors ?? 0}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => void openDetail(seller.id)}
                            title="View seller details"
                            className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8] hover:text-[#17211C]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {can('perm_manage_sellers') && (
                            <button
                              type="button"
                              onClick={() => openEditModal(seller)}
                              title="Edit seller"
                              className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8] hover:text-[#17211C]"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                          )}
                          {can('perm_generate_posters') && (
                            <button
                              type="button"
                              onClick={() => navigate(`/poster-studio?sellerId=${seller.id}`)}
                              title="Open in Poster Studio"
                              className="rounded-md p-1.5 text-[#143D2B] hover:bg-[#EDF2EF]"
                            >
                              <FileImage className="h-4 w-4" />
                            </button>
                          )}
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Share via WhatsApp (manual send)"
                            className="rounded-md p-1.5 text-[#15623B] hover:bg-[#ECF7F0]"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-[#EFECE4] px-5 py-3 text-xs text-[#5B6862]">
            <span>
              Showing <span className="font-mono font-medium">{sellers.length}</span> of{' '}
              <span className="font-mono font-medium">{total}</span> sellers
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="font-mono">
                {page} / {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Seller Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingSeller ? `Edit Seller ${editingSeller.seller_code}` : 'Add New Seller'}
        description={
          editingSeller
            ? 'Updating seller details never alters their permanent QR token.'
            : 'A sequential seller code (NS001…) and permanent QR token are generated atomically.'
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="seller-form" loading={saving}>
              {editingSeller ? 'Save Changes' : 'Create Seller'}
            </Button>
          </>
        }
      >
        <form id="seller-form" onSubmit={handleSaveSeller} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Shop Name" required>
            <Input
              required
              value={form.shop_name}
              onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
              placeholder="e.g. Sri Lakshmi Fresh Mart"
            />
          </Field>

          <Field label="Shop Name in Kannada" hint="Optional">
            <Input
              className="font-kannada"
              value={form.shop_name_kn}
              onChange={(e) => setForm({ ...form, shop_name_kn: e.target.value })}
              placeholder="ಉದಾ. ಶ್ರೀ ಲಕ್ಷ್ಮೀ ಫ್ರೆಶ್ ಮಾರ್ಟ್"
            />
          </Field>

          <Field label="Seller / Owner Name" required>
            <Input
              required
              value={form.owner_name}
              onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
              placeholder="Full name"
            />
          </Field>

          <Field label="Seller Category">
            <Select
              value={form.category_id}
              onChange={(e) => setForm({ ...form, category_id: e.target.value })}
            >
              <option value="">Select category…</option>
              {categories
                .filter((c) => c.is_active)
                .map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
            </Select>
          </Field>

          <Field label="Mobile Number" required>
            <Input
              required
              type="tel"
              value={form.mobile_number}
              onChange={(e) => setForm({ ...form, mobile_number: e.target.value })}
              placeholder="+91 98450 00000"
            />
          </Field>

          <Field label="WhatsApp Number" hint="Defaults to mobile if blank">
            <Input
              type="tel"
              value={form.whatsapp_number}
              onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
              placeholder="+91 98450 00000"
            />
          </Field>

          <Field label="Email" hint="Used for poster delivery when Resend is configured">
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="owner@shop.in"
            />
          </Field>

          <Field label="Status">
            <Select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as SellerStatus })}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive (disables QR redirects)</option>
            </Select>
          </Field>

          <Field label="Area" required>
            <Input
              required
              value={form.area}
              onChange={(e) => setForm({ ...form, area: e.target.value })}
              placeholder="e.g. Indiranagar, Jayanagar"
            />
          </Field>

          <Field label="City" required>
            <Input
              required
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder="Bengaluru"
            />
          </Field>

          <div className="sm:col-span-2">
            <Field label="Shop Address">
              <Textarea
                value={form.shop_address}
                onChange={(e) => setForm({ ...form, shop_address: e.target.value })}
                placeholder="Street, building, landmark"
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Internal Notes">
              <Textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Onboarding notes (private, never shown publicly)"
              />
            </Field>
          </div>
        </form>
      </Modal>

      {/* Post-Creation Prompt: Generate Seller QR & Poster */}
      <Modal
        open={Boolean(createdSeller)}
        onClose={() => setCreatedSeller(null)}
        title="Seller Onboarded Successfully"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreatedSeller(null)}>
              Done
            </Button>
            {createdSeller && (
              <Button
                onClick={() => {
                  const id = createdSeller.id;
                  setCreatedSeller(null);
                  navigate(`/poster-studio?sellerId=${id}`);
                }}
              >
                <FileImage className="h-4 w-4" />
                Generate Seller QR &amp; Poster
              </Button>
            )}
          </>
        }
      >
        {createdSeller && (
          <div className="space-y-3">
            <p className="text-sm text-[#394741]">
              <strong>{createdSeller.shop_name}</strong> has been assigned permanent seller code{' '}
              <span className="font-mono font-semibold text-[#143D2B]">
                {createdSeller.seller_code}
              </span>
              .
            </p>
            {createdSeller.primary_qr && (
              <div className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] p-3">
                <p className="text-[11px] text-[#717F78]">Permanent Tracking URL</p>
                <p className="mt-1 break-all font-mono text-xs text-[#17211C]">
                  {`${window.location.origin}/q/${createdSeller.primary_qr.token}`}
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Seller Detail Modal */}
      <Modal
        open={Boolean(detailSellerId)}
        onClose={() => setDetailSellerId(null)}
        title={
          detailData
            ? `${detailData.seller.seller_code} — ${detailData.seller.shop_name}`
            : 'Seller Details'
        }
        size="xl"
        footer={
          detailData ? (
            <>
              <Button variant="secondary" onClick={() => setDetailSellerId(null)}>
                Close
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  const id = detailData.seller.id;
                  setDetailSellerId(null);
                  navigate(`/qr-codes?sellerId=${id}`);
                }}
              >
                <QrCode className="h-4 w-4" />
                Manage QRs
              </Button>
              {can('perm_generate_posters') && (
                <Button
                  onClick={() => {
                    const id = detailData.seller.id;
                    setDetailSellerId(null);
                    navigate(`/poster-studio?sellerId=${id}`);
                  }}
                >
                  <FileImage className="h-4 w-4" />
                  Generate Seller QR &amp; Poster
                </Button>
              )}
            </>
          ) : null
        }
      >
        {detailLoading && <LoadingState message="Loading seller record…" />}
        {!detailLoading && detailData && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] text-[#717F78]">Owner</p>
                <p className="text-sm font-medium text-[#17211C]">{detailData.seller.owner_name}</p>
                <p className="font-mono text-xs text-[#5B6862]">{detailData.seller.mobile_number}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#717F78]">Location</p>
                <p className="text-sm font-medium text-[#17211C]">
                  {detailData.seller.area}, {detailData.seller.city}
                </p>
                <p className="text-xs text-[#5B6862]">{detailData.seller.shop_address || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#717F78]">Storefront &amp; Email</p>
                <p className="text-xs text-[#17211C]">{detailData.seller.email || 'No email set'}</p>
                <a
                  href={`/s/${detailData.seller.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block font-mono text-xs text-[#143D2B] hover:underline"
                >
                  /s/{detailData.seller.slug}
                </a>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#17211C]">
                QR Codes ({detailData.qr_codes.length})
              </h3>
              <div className="mt-2 divide-y divide-[#F3F0E8] rounded-lg border border-[#E5E0D5]">
                {detailData.qr_codes.map((qr) => (
                  <div key={qr.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                    <div>
                      <span className="font-medium text-[#17211C]">{qr.campaign_name}</span>
                      {qr.is_primary && (
                        <span className="ml-2 text-[#143D2B] font-medium">· Primary Permanent</span>
                      )}
                      <p className="font-mono text-[11px] text-[#717F78]">/q/{qr.token}</p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono tabular-nums text-[#4D5B54]">
                        {qr.scan_count} scans · {qr.unique_visitor_count} unique
                      </span>
                      <StatusBadge
                        label={qr.is_active ? 'Active' : 'Inactive'}
                        tone={qr.is_active ? 'success' : 'neutral'}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#17211C]">
                Generated Posters ({detailData.posters.length})
              </h3>
              {detailData.posters.length === 0 ? (
                <p className="mt-2 text-xs text-[#717F78]">
                  No posters have been generated and stored for this seller yet.
                </p>
              ) : (
                <div className="mt-2 divide-y divide-[#F3F0E8] rounded-lg border border-[#E5E0D5]">
                  {detailData.posters.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
                      <div>
                        <p className="font-medium text-[#17211C]">{p.file_name}</p>
                        <p className="text-[11px] text-[#717F78]">
                          {p.language.toUpperCase()} · {p.format.toUpperCase()} ·{' '}
                          {formatDateTime(p.created_at)} · Email: {p.email_status} · WhatsApp:{' '}
                          {p.whatsapp_status}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleDownloadPoster(p.id)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </Button>
                        {detailData.seller.email && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleEmailPoster(p.id)}
                            title={
                              resendConfigured
                                ? 'Send poster PDF to seller email'
                                : 'Resend not configured'
                            }
                          >
                            <Mail className="h-3.5 w-3.5" />
                            Email
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

import { ArrowUpRight, FileImage, Plus, QrCode, Store } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { StatusBadge } from '../components/ui/StatusBadge';
import { apiRequest, formatDateTime } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { ActivityLog, SellerStatus } from '../types/domain';

type DatePreset = '7' | '30' | '90' | 'custom';

interface OverviewResponse {
  range: { start: string; end: string };
  metrics: {
    total_sellers: number;
    active_qr_codes: number;
    total_qr_scans: number;
    unique_visitors: number;
    customer_registrations: number;
    first_orders_attributed: number;
    marketplace_connected: boolean;
  };
  seller_performance: Array<{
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
  top_sellers: Array<{
    seller_id: string;
    seller_code: string;
    shop_name: string;
    area: string;
    total_scans: number;
    unique_visitors: number;
  }>;
  recent_activity: ActivityLog[];
}

export function OverviewPage() {
  const navigate = useNavigate();
  const { can, isDevPreview } = useAuth();
  const [preset, setPreset] = useState<DatePreset>('30');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (preset === 'custom' && customStart && customEnd) {
        qs.set('start', new Date(customStart).toISOString());
        qs.set('end', new Date(`${customEnd}T23:59:59.999Z`).toISOString());
      } else {
        qs.set('days', preset === 'custom' ? '30' : preset);
      }
      const res = await apiRequest<OverviewResponse>(`/api/overview?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview metrics.');
    } finally {
      setLoading(false);
    }
  }, [preset, customStart, customEnd]);

  useEffect(() => {
    if (preset === 'custom' && (!customStart || !customEnd)) return;
    void loadOverview();
  }, [loadOverview, preset, customStart, customEnd]);

  const metrics = data?.metrics;
  const conversionsAvailable =
    Boolean(metrics?.marketplace_connected) ||
    (metrics?.customer_registrations || 0) > 0 ||
    (metrics?.first_orders_attributed || 0) > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-[#17211C]">Overview</h1>
            {isDevPreview && (
              <StatusBadge label="Preview sample data (in-memory only)" tone="warning" />
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#5B6862]">
            {isDevPreview
              ? 'Simulated seller QR metrics for UI preview only — not connected to live Supabase analytics.'
              : 'Live seller QR performance, attribution counts, and operational activity.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#E5E0D5] bg-white p-0.5">
            {(['7', '30', '90', 'custom'] as DatePreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  preset === p
                    ? 'bg-[#143D2B] text-white'
                    : 'text-[#4D5B54] hover:text-[#17211C]'
                }`}
              >
                {p === 'custom' ? 'Custom' : `${p} days`}
              </button>
            ))}
          </div>

          {can('perm_manage_sellers') && (
            <Button size="sm" onClick={() => navigate('/sellers?new=1')}>
              <Plus className="h-3.5 w-3.5" />
              Add Seller
            </Button>
          )}
        </div>
      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[#E5E0D5] bg-white px-4 py-3">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-[#5B6862]">Start date</span>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-8 rounded-md border border-[#DDD7CB] px-2.5 text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-[#5B6862]">End date</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-8 rounded-md border border-[#DDD7CB] px-2.5 text-xs"
            />
          </label>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void loadOverview()}
            disabled={!customStart || !customEnd}
          >
            Apply Range
          </Button>
        </div>
      )}

      {loading && <LoadingState message="Loading overview metrics…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadOverview()} />}

      {!loading && !error && data && metrics && (
        <>
          {/* 6 Executive Metrics */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <MetricCard label="Total Sellers" value={metrics.total_sellers.toLocaleString()} />
            <MetricCard label="Active QR Codes" value={metrics.active_qr_codes.toLocaleString()} />
            <MetricCard label="Total QR Scans" value={metrics.total_qr_scans.toLocaleString()} />
            <MetricCard label="Unique Visitors" value={metrics.unique_visitors.toLocaleString()} />
            <MetricCard
              label="Customer Registrations"
              value={conversionsAvailable ? metrics.customer_registrations.toLocaleString() : 'Not connected'}
              muted={!conversionsAvailable}
            />
            <MetricCard
              label="First Orders Attributed"
              value={conversionsAvailable ? metrics.first_orders_attributed.toLocaleString() : 'Not connected'}
              muted={!conversionsAvailable}
            />
          </section>

          {/* Quick Actions */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {can('perm_manage_sellers') && (
              <button
                type="button"
                onClick={() => navigate('/sellers?new=1')}
                className="flex items-center justify-between rounded-xl border border-[#E5E0D5] bg-white px-4 py-3.5 text-left hover:border-[#143D2B]/40 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Store className="h-4 w-4 text-[#143D2B]" />
                  <div>
                    <p className="text-sm font-medium text-[#17211C]">Onboard New Seller</p>
                    <p className="text-xs text-[#717F78]">Assign sequential code &amp; permanent QR</p>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 text-[#717F78]" />
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/qr-codes')}
              className="flex items-center justify-between rounded-xl border border-[#E5E0D5] bg-white px-4 py-3.5 text-left hover:border-[#143D2B]/40 transition-colors"
            >
              <div className="flex items-center gap-3">
                <QrCode className="h-4 w-4 text-[#143D2B]" />
                <div>
                  <p className="text-sm font-medium text-[#17211C]">Manage QR Codes</p>
                  <p className="text-xs text-[#717F78]">Download SVG/PNG or verify redirects</p>
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 text-[#717F78]" />
            </button>

            {can('perm_generate_posters') && (
              <button
                type="button"
                onClick={() => navigate('/poster-studio')}
                className="flex items-center justify-between rounded-xl border border-[#E5E0D5] bg-white px-4 py-3.5 text-left hover:border-[#143D2B]/40 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <FileImage className="h-4 w-4 text-[#143D2B]" />
                  <div>
                    <p className="text-sm font-medium text-[#17211C]">Open Poster Studio</p>
                    <p className="text-xs text-[#717F78]">Generate print-ready EN &amp; KN posters</p>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 text-[#717F78]" />
              </button>
            )}
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Seller Performance Table */}
            <div className="lg:col-span-2 rounded-xl border border-[#E5E0D5] bg-white">
              <div className="flex items-center justify-between border-b border-[#EFECE4] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[#17211C]">Seller Performance</h2>
                <button
                  type="button"
                  onClick={() => navigate('/analytics')}
                  className="text-xs font-medium text-[#143D2B] hover:underline"
                >
                  Full analytics
                </button>
              </div>

              {data.seller_performance.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No sellers onboarded yet"
                    description="Add your first seller to automatically generate a permanent QR token and track scans."
                    actionLabel={can('perm_manage_sellers') ? 'Add Seller' : undefined}
                    onAction={can('perm_manage_sellers') ? () => navigate('/sellers?new=1') : undefined}
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#EFECE4] text-xs font-medium text-[#717F78]">
                        <th className="px-5 py-2.5">Seller</th>
                        <th className="px-4 py-2.5">Area</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Scans</th>
                        <th className="px-5 py-2.5 text-right">Unique</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3F0E8]">
                      {data.seller_performance.slice(0, 10).map((row) => (
                        <tr key={row.seller_id} className="hover:bg-[#FAF8F3]/70">
                          <td className="px-5 py-2.5">
                            <p className="font-medium text-[#17211C]">{row.shop_name}</p>
                            <p className="font-mono text-[11px] text-[#717F78]">
                              {row.seller_code} · {row.category_name}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-[#4D5B54]">{row.area}</td>
                          <td className="px-4 py-2.5">
                            <StatusBadge
                              label={row.status === 'active' ? 'Active' : 'Inactive'}
                              tone={row.status === 'active' ? 'success' : 'neutral'}
                            />
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[#17211C]">
                            {Number(row.total_scans).toLocaleString()}
                          </td>
                          <td className="px-5 py-2.5 text-right font-mono text-xs font-medium tabular-nums text-[#143D2B]">
                            {Number(row.unique_visitors).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Right Column: Top Performing Sellers + Recent Activity */}
            <div className="space-y-6">
              <div className="rounded-xl border border-[#E5E0D5] bg-white">
                <div className="border-b border-[#EFECE4] px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-[#17211C]">Top Performing Sellers</h2>
                </div>
                {data.top_sellers.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#717F78]">
                    No unique QR scans recorded in this period.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#F3F0E8]">
                    {data.top_sellers.map((s) => (
                      <li key={s.seller_id} className="flex items-center justify-between px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#17211C]">{s.shop_name}</p>
                          <p className="text-[11px] text-[#717F78]">
                            <span className="font-mono">{s.seller_code}</span> · {s.area}
                          </p>
                        </div>
                        <div className="text-right shrink-0 pl-3">
                          <p className="font-mono text-sm font-semibold text-[#143D2B] tabular-nums">
                            {s.unique_visitors}
                          </p>
                          <p className="text-[10px] text-[#717F78]">unique</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-[#E5E0D5] bg-white">
                <div className="border-b border-[#EFECE4] px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-[#17211C]">Recent Activity</h2>
                </div>
                {data.recent_activity.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#717F78]">
                    No recent operations logged.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#F3F0E8]">
                    {data.recent_activity.slice(0, 6).map((act) => (
                      <li key={act.id} className="px-5 py-2.5">
                        <p className="text-xs font-medium text-[#17211C]">
                          {act.action.replace(/_/g, ' ')}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#717F78]">
                          {act.actor_email || 'System'} · {formatDateTime(act.created_at)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  muted = false,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[#E5E0D5] bg-white px-4 py-3.5">
      <p className="text-xs text-[#5B6862]">{label}</p>
      <p
        className={`mt-1.5 tabular-nums ${
          muted
            ? 'text-xs font-medium text-[#717F78]'
            : 'font-mono text-xl font-semibold text-[#17211C]'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

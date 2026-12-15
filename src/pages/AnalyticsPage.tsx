import { Download } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/FormFields';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/Toast';
import { apiRequest, downloadAuthenticatedBlob, formatDateTime } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { AnalyticsSummary, Seller } from '../types/domain';

interface UniqueScanLedgerRow {
  id: string;
  seller_code: string;
  shop_name: string;
  area: string;
  visitor_short: string;
  first_seen_at: string;
  last_seen_at: string;
  scan_count: number;
  attribution_expires_at: string;
}

interface AnalyticsResponse {
  range: { start: string; end: string };
  summary: AnalyticsSummary;
  unique_scan_ledger: UniqueScanLedgerRow[];
}

export function AnalyticsPage() {
  const { isDevPreview } = useAuth();
  const { pushToast } = useToast();
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sellerId, setSellerId] = useState('');
  const [days, setDays] = useState<'7' | '30' | '90' | 'custom'>('30');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    if (sellerId) qs.set('seller_id', sellerId);
    if (days === 'custom' && customStart && customEnd) {
      qs.set('start', new Date(customStart).toISOString());
      qs.set('end', new Date(`${customEnd}T23:59:59.999Z`).toISOString());
    } else {
      qs.set('days', days === 'custom' ? '30' : days);
    }
    return qs.toString();
  }, [sellerId, days, customStart, customEnd]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [analyticsRes, sellersRes] = await Promise.all([
        apiRequest<AnalyticsResponse>(`/api/analytics?${buildQueryString()}`),
        apiRequest<{ sellers: Seller[] }>('/api/sellers?page_size=100'),
      ]);
      setData(analyticsRes);
      setSellers(sellersRes.sellers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    if (days === 'custom' && (!customStart || !customEnd)) return;
    void loadAnalytics();
  }, [loadAnalytics, days, customStart, customEnd]);

  async function handleExportCsv() {
    setExporting(true);
    try {
      await downloadAuthenticatedBlob(
        `/api/analytics/export?${buildQueryString()}`,
        `namma-stores-analytics.csv`
      );
      pushToast({ variant: 'success', title: 'CSV exported' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Unable to download CSV.',
      });
    } finally {
      setExporting(false);
    }
  }

  const summary = data?.summary;
  const maxDailyUnique = Math.max(
    1,
    ...(summary?.daily_trend.map((d) => Number(d.unique_visitors || 0)) || [1])
  );
  const maxSellerUnique = Math.max(
    1,
    ...(summary?.seller_breakdown.map((s) => Number(s.unique_visitors || 0)) || [1])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-[#17211C]">Analytics</h1>
            {isDevPreview && (
              <StatusBadge label="Preview sample data (in-memory only)" tone="warning" />
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#5B6862]">
            {isDevPreview
              ? 'Simulated in-memory analytics for UI inspection only — not live Supabase scan records.'
              : 'Server-aggregated unique visitor deduplication, daily trends, and attribution ledger.'}
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={() => void handleExportCsv()} loading={exporting}>
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E5E0D5] bg-white p-4">
        <Select
          value={sellerId}
          onChange={(e) => setSellerId(e.target.value)}
          className="w-60"
          aria-label="Filter analytics by seller"
        >
          <option value="">All Sellers</option>
          {sellers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.seller_code} — {s.shop_name}
            </option>
          ))}
        </Select>

        <div className="inline-flex rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] p-0.5">
          {(['7', '30', '90', 'custom'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                days === d ? 'bg-[#143D2B] text-white' : 'text-[#4D5B54] hover:text-[#17211C]'
              }`}
            >
              {d === 'custom' ? 'Custom' : `${d} days`}
            </button>
          ))}
        </div>

        {days === 'custom' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-9 rounded-lg border border-[#DDD7CB] px-2.5 text-xs"
            />
            <span className="text-xs text-[#717F78]">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-9 rounded-lg border border-[#DDD7CB] px-2.5 text-xs"
            />
          </div>
        )}
      </div>

      {loading && <LoadingState message="Calculating analytics…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => void loadAnalytics()} />}

      {!loading && !error && data && summary && (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatBox label="Unique Visitors" value={summary.unique_visitors.toLocaleString()} accent />
            <StatBox label="Valid Redirects" value={summary.valid_redirects.toLocaleString()} />
            <StatBox label="Raw Scan Requests" value={summary.raw_requests.toLocaleString()} />
            <StatBox label="Sellers With Scans" value={summary.sellers_with_scans.toLocaleString()} />
            <StatBox
              label="Conversions"
              value={
                summary.marketplace_connected || summary.registrations > 0 || summary.first_orders > 0
                  ? `${summary.registrations} reg · ${summary.first_orders} orders`
                  : 'Integration not connected'
              }
              muted={!summary.marketplace_connected && summary.registrations === 0 && summary.first_orders === 0}
            />
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Daily Unique Scan Trend */}
            <div className="rounded-xl border border-[#E5E0D5] bg-white p-5">
              <h2 className="text-sm font-semibold text-[#17211C]">Daily Unique Scan Trend</h2>
              <p className="mt-0.5 text-xs text-[#717F78]">
                Bot-filtered unique visitors per UTC day
              </p>

              {summary.daily_trend.length === 0 ? (
                <p className="py-12 text-center text-xs text-[#717F78]">
                  No scan activity in the selected window.
                </p>
              ) : (
                <div className="mt-5 space-y-2">
                  {summary.daily_trend.map((day) => {
                    const pct = Math.max(4, Math.round((Number(day.unique_visitors) / maxDailyUnique) * 100));
                    return (
                      <div key={day.day} className="grid grid-cols-[88px_1fr_72px] items-center gap-3 text-xs">
                        <span className="font-mono text-[11px] text-[#5B6862]">{day.day}</span>
                        <div className="h-5 w-full rounded bg-[#F3F0E8]">
                          <div
                            className="h-5 rounded bg-[#143D2B]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-right font-mono text-[11px] tabular-nums text-[#17211C]">
                          {day.unique_visitors} / {day.total_scans}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Seller-wise Scan Comparison */}
            <div className="rounded-xl border border-[#E5E0D5] bg-white p-5">
              <h2 className="text-sm font-semibold text-[#17211C]">Seller-Wise Unique Comparison</h2>
              <p className="mt-0.5 text-xs text-[#717F78]">
                Top sellers ranked by deduplicated unique visitors
              </p>

              {summary.seller_breakdown.filter((s) => s.unique_visitors > 0).length === 0 ? (
                <p className="py-12 text-center text-xs text-[#717F78]">
                  No seller scan comparisons available for this date range.
                </p>
              ) : (
                <div className="mt-5 space-y-3">
                  {summary.seller_breakdown
                    .filter((s) => s.unique_visitors > 0)
                    .slice(0, 8)
                    .map((s) => {
                      const pct = Math.max(
                        6,
                        Math.round((Number(s.unique_visitors) / maxSellerUnique) * 100)
                      );
                      return (
                        <div key={s.seller_id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="truncate font-medium text-[#17211C]">
                              <span className="font-mono text-[#143D2B] mr-1.5">{s.seller_code}</span>
                              {s.shop_name}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-[#4D5B54]">
                              {s.unique_visitors} unique · {s.total_scans} scans
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded bg-[#F3F0E8]">
                            <div
                              className="h-2.5 rounded bg-[#245740]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>

          {/* Seller Breakdown Table */}
          <div className="rounded-xl border border-[#E5E0D5] bg-white">
            <div className="border-b border-[#EFECE4] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#17211C]">Seller Breakdown</h2>
            </div>
            {summary.seller_breakdown.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No seller records"
                  description="Seller scan breakdowns appear here once sellers are created."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#EFECE4] text-xs font-medium text-[#717F78]">
                      <th className="px-5 py-2.5">Seller</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Valid Scans</th>
                      <th className="px-4 py-2.5 text-right">Unique Visitors</th>
                      <th className="px-5 py-2.5 text-right">Last Scan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F0E8]">
                    {summary.seller_breakdown.map((row) => (
                      <tr key={row.seller_id} className="hover:bg-[#FAF8F3]/70">
                        <td className="px-5 py-2.5">
                          <span className="font-mono text-xs font-semibold text-[#143D2B] mr-1.5">
                            {row.seller_code}
                          </span>
                          <span className="font-medium text-[#17211C]">{row.shop_name}</span>
                          <span className="ml-2 text-xs text-[#717F78]">· {row.area}</span>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[#4D5B54]">{row.category_name}</td>
                        <td className="px-4 py-2.5">
                          <StatusBadge
                            label={row.status === 'active' ? 'Active' : 'Inactive'}
                            tone={row.status === 'active' ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          {Number(row.total_scans).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-[#143D2B] tabular-nums">
                          {Number(row.unique_visitors).toLocaleString()}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono text-xs text-[#5B6862]">
                          {formatDateTime(row.last_scanned_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Unique Scan Ledger */}
          <div className="rounded-xl border border-[#E5E0D5] bg-white">
            <div className="border-b border-[#EFECE4] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#17211C]">Recent Unique Scan Ledger</h2>
            </div>
            {data.unique_scan_ledger.length === 0 ? (
              <p className="px-5 py-10 text-center text-xs text-[#717F78]">
                No unique visitor scans recorded in this period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#EFECE4] text-[#717F78]">
                      <th className="px-5 py-2.5">Visitor ID (Hashed)</th>
                      <th className="px-4 py-2.5">Seller</th>
                      <th className="px-4 py-2.5 text-right">Total Scans</th>
                      <th className="px-4 py-2.5">First Seen</th>
                      <th className="px-5 py-2.5">Attribution Window Ends</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F0E8]">
                    {data.unique_scan_ledger.map((row) => (
                      <tr key={row.id}>
                        <td className="px-5 py-2.5 font-mono text-[#17211C]">
                          {row.visitor_short}…
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-mono font-medium text-[#143D2B] mr-1.5">
                            {row.seller_code}
                          </span>
                          <span>{row.shop_name}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {row.scan_count}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#5B6862]">
                          {formatDateTime(row.first_seen_at)}
                        </td>
                        <td className="px-5 py-2.5 font-mono text-[#5B6862]">
                          {formatDateTime(row.attribution_expires_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function StatBox({
  label,
  value,
  accent = false,
  muted = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[#E5E0D5] bg-white px-4 py-3.5">
      <p className="text-xs text-[#5B6862]">{label}</p>
      <p
        className={`mt-1.5 tabular-nums ${
          muted
            ? 'text-xs font-medium text-[#717F78]'
            : accent
              ? 'font-mono text-xl font-semibold text-[#143D2B]'
              : 'font-mono text-xl font-semibold text-[#17211C]'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

import { RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/FormFields';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { apiRequest, formatDateTime } from '../../lib/api';
import type { PlatformSettings, PosterFormat, SystemHealthStatus } from '../../types/domain';

export function PlatformTab() {
  const { pushToast } = useToast();
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [health, setHealth] = useState<SystemHealthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settingsRes, healthRes] = await Promise.all([
        apiRequest<{ settings: PlatformSettings }>('/api/settings'),
        apiRequest<{ health: SystemHealthStatus }>('/api/settings/health'),
      ]);
      setSettings(settingsRes.settings);
      setHealth(healthRes.health);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: PlatformSettings }>('/api/settings', {
        method: 'PATCH',
        body: {
          brand_name: settings.brand_name,
          app_url: settings.app_url,
          default_qr_destination: settings.default_qr_destination,
          attribution_window_days: Number(settings.attribution_window_days),
          qr_error_correction: settings.qr_error_correction,
          qr_quiet_zone: Number(settings.qr_quiet_zone),
          default_poster_format: settings.default_poster_format,
        },
      });
      setSettings(res.settings);
      pushToast({ variant: 'success', title: 'Platform settings saved' });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save platform settings.',
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState message="Loading platform settings…" />;
  if (error) return <ErrorState message={error} onRetry={() => void loadAll()} />;

  return (
    <div className="space-y-6">
      {settings && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-[#E5E0D5] bg-white p-5 space-y-5"
        >
          <div>
            <h2 className="text-base font-semibold text-[#17211C]">Platform Configuration</h2>
            <p className="text-xs text-[#5B6862]">
              Production routing defaults, attribution window, and print standards.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Brand Name">
              <Input
                value={settings.brand_name}
                onChange={(e) => setSettings({ ...settings, brand_name: e.target.value })}
              />
            </Field>
            <Field label="Production Application URL" hint="e.g. https://namma-stores.workers.dev">
              <Input
                value={settings.app_url}
                onChange={(e) => setSettings({ ...settings, app_url: e.target.value })}
                placeholder="https://namma-stores-console.<subdomain>.workers.dev"
              />
            </Field>
            <Field label="Default QR Destination" hint="Blank defaults to /s/:slug storefront">
              <Input
                value={settings.default_qr_destination}
                onChange={(e) =>
                  setSettings({ ...settings, default_qr_destination: e.target.value })
                }
                placeholder="/s/:slug or https://..."
              />
            </Field>
            <Field label="Attribution Window (Days)" hint="Default 30 days">
              <Input
                type="number"
                min={1}
                max={365}
                value={settings.attribution_window_days}
                onChange={(e) =>
                  setSettings({ ...settings, attribution_window_days: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="QR Error Correction Level">
              <Select
                value={settings.qr_error_correction}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    qr_error_correction: e.target.value as 'L' | 'M' | 'Q' | 'H',
                  })
                }
              >
                <option value="H">Level H (30% recovery — Recommended)</option>
                <option value="Q">Level Q (25% recovery)</option>
                <option value="M">Level M (15% recovery)</option>
                <option value="L">Level L (7% recovery)</option>
              </Select>
            </Field>
            <Field label="QR Quiet Zone (Modules)" hint="Minimum 4 recommended">
              <Input
                type="number"
                min={2}
                max={10}
                value={settings.qr_quiet_zone}
                onChange={(e) =>
                  setSettings({ ...settings, qr_quiet_zone: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Default Poster Format">
              <Select
                value={settings.default_poster_format}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    default_poster_format: e.target.value as PosterFormat,
                  })
                }
              >
                <option value="a4">A4 Portrait PDF</option>
                <option value="a5">A5 Portrait PDF</option>
                <option value="square">Square Counter PDF</option>
                <option value="4x5">4:5 Full Poster PDF</option>
                <option value="png">High-Resolution PNG</option>
              </Select>
            </Field>
          </div>

          <div className="flex justify-end border-t border-[#EFECE4] pt-4">
            <Button type="submit" loading={saving}>
              Save Platform Settings
            </Button>
          </div>
        </form>
      )}

      {/* Lightweight Boolean System Health Panel */}
      {health && (
        <div className="rounded-xl border border-[#E5E0D5] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#17211C]">System Health</h3>
              <p className="text-xs text-[#717F78]">
                Boolean configuration checks only (secrets are never exposed). Checked{' '}
                {formatDateTime(health.checked_at)}.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => void loadAll()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Recheck
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            <HealthRow label="Cloudflare Worker Runtime" ok={health.cloudflare_worker} />
            <HealthRow label="Supabase Configuration" ok={health.supabase_configured} />
            <HealthRow label="PostgreSQL Database Access" ok={health.database_reachable} />
            <HealthRow label="Bucket: poster-masters" ok={health.storage_buckets.poster_masters} />
            <HealthRow label="Bucket: brand-assets" ok={health.storage_buckets.brand_assets} />
            <HealthRow label="Bucket: seller-posters" ok={health.storage_buckets.seller_posters} />
            <HealthRow label="OWNER_EMAIL Configured" ok={health.owner_email_configured} />
            <HealthRow label="Resend Email (Optional)" ok={health.resend_configured} optional />
            <HealthRow
              label="Resend Webhook Secret (Optional)"
              ok={health.resend_webhook_configured}
              optional
            />
          </div>
        </div>
      )}
    </div>
  );
}

function HealthRow({
  label,
  ok,
  optional = false,
}: {
  label: string;
  ok: boolean;
  optional?: boolean;
}) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-[#EFECE4] bg-[#FAF8F3] px-3.5 py-2.5">
      <span className="font-medium text-[#17211C]">{label}</span>
      <StatusBadge
        label={ok ? 'OK' : optional ? 'Unset' : 'Missing'}
        tone={ok ? 'success' : optional ? 'neutral' : 'danger'}
      />
    </div>
  );
}

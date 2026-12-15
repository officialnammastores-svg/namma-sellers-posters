import { Archive, CheckCircle2, Eye, RotateCcw, Sliders, Upload } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/FormFields';
import { Modal } from '../../components/ui/Modal';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { apiRequest, formatDateTime } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  DEFAULT_EN_LAYOUT,
  DEFAULT_KN_LAYOUT,
  type PosterDesignSlot,
  type PosterLanguage,
  type PosterLayoutConfig,
  type PosterMasterVersion,
  type PosterSlotKey,
} from '../../types/domain';

export function MasterPostersTab() {
  const navigate = useNavigate();
  const { isOwner } = useAuth();
  const { pushToast } = useToast();

  const [slots, setSlots] = useState<PosterDesignSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [uploadSlot, setUploadSlot] = useState<PosterSlotKey | null>(null);
  const [uploadLang, setUploadLang] = useState<PosterLanguage>('en');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const [calibrating, setCalibrating] = useState<PosterMasterVersion | null>(null);
  const [layoutDraft, setLayoutDraft] = useState<PosterLayoutConfig>(DEFAULT_EN_LAYOUT);
  const [savingCalib, setSavingCalib] = useState(false);

  const loadSlots = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ slots: PosterDesignSlot[] }>('/api/posters/slots');
      setSlots(res.slots || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load master poster slots.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  async function handleUploadMaster(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadSlot || !uploadFile) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('slot_key', uploadSlot);
      fd.append('language', uploadLang);
      fd.append('file', uploadFile);
      fd.append(
        'layout_config',
        JSON.stringify(uploadLang === 'kn' ? DEFAULT_KN_LAYOUT : DEFAULT_EN_LAYOUT)
      );

      await apiRequest('/api/posters/masters', { method: 'POST', formData: fd });
      pushToast({
        variant: 'success',
        title: 'Draft master uploaded',
        description: 'Preview and calibrate before publishing. Active artwork was not replaced.',
      });
      setUploadSlot(null);
      setUploadFile(null);
      await loadSlots();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Upload failed',
        description: err instanceof Error ? err.message : 'Unable to upload master artwork.',
      });
    } finally {
      setUploading(false);
    }
  }

  async function handlePublishVersion(version: PosterMasterVersion) {
    try {
      await apiRequest(`/api/posters/masters/${version.id}`, {
        method: 'PATCH',
        body: { status: 'published' },
      });
      pushToast({
        variant: 'success',
        title: `Published ${version.slot_key} (${version.language.toUpperCase()}) v${version.version_number}`,
      });
      await loadSlots();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Publish failed',
        description: err instanceof Error ? err.message : 'Unable to publish version.',
      });
    }
  }

  async function handleActivateSlot(slotKey: PosterSlotKey) {
    try {
      await apiRequest(`/api/posters/slots/${slotKey}/activate`, { method: 'POST' });
      pushToast({
        variant: 'success',
        title: `${slotKey} activated for new sellers`,
      });
      await loadSlots();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Activation blocked',
        description: err instanceof Error ? err.message : 'Both EN and KN published masters are required.',
      });
    }
  }

  async function handleRollback(version: PosterMasterVersion) {
    try {
      await apiRequest(`/api/posters/masters/${version.id}/rollback`, { method: 'POST' });
      pushToast({
        variant: 'success',
        title: `Rolled back to v${version.version_number}`,
      });
      await loadSlots();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Rollback failed',
        description: err instanceof Error ? err.message : 'Unable to roll back.',
      });
    }
  }

  async function handleSaveCalibration(e: React.FormEvent) {
    e.preventDefault();
    if (!calibrating) return;
    setSavingCalib(true);
    try {
      await apiRequest(`/api/posters/masters/${calibrating.id}`, {
        method: 'PATCH',
        body: { layout_config: layoutDraft },
      });
      pushToast({ variant: 'success', title: 'Layout calibration saved' });
      setCalibrating(null);
      await loadSlots();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Calibration failed',
        description: err instanceof Error ? err.message : 'Unable to save calibration.',
      });
    } finally {
      setSavingCalib(false);
    }
  }

  if (loading) return <LoadingState message="Loading master poster slots…" />;
  if (error) return <ErrorState message={error} onRetry={() => void loadSlots()} />;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-[#17211C]">Master Poster Management</h2>
        <p className="text-xs text-[#5B6862]">
          Manage three design slots (design_1, design_2, design_3) with separate English and Kannada
          version history, calibration, non-destructive drafts, and rollback.
        </p>
      </div>

      <div className="space-y-4">
        {slots.map((slot) => {
          const versions = slot.versions || [];
          const hasCompletePair = Boolean(slot.active_en_version_id && slot.active_kn_version_id);

          return (
            <div key={slot.slot_key} className="rounded-xl border border-[#E5E0D5] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] pb-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#17211C]">{slot.label}</h3>
                    <span className="font-mono text-[11px] text-[#717F78]">{slot.slot_key}</span>
                    {slot.is_active_for_new_sellers && (
                      <StatusBadge label="Active for New Sellers" tone="success" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[#717F78]">
                    {hasCompletePair
                      ? 'Complete EN & KN published pair ready.'
                      : 'Empty or incomplete EN/KN pair — upload and publish both languages before activating.'}
                  </p>
                </div>

                {isOwner && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setUploadSlot(slot.slot_key);
                        setUploadLang('en');
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload Master
                    </Button>
                    {!slot.is_active_for_new_sellers && (
                      <Button
                        size="sm"
                        disabled={!hasCompletePair}
                        onClick={() => void handleActivateSlot(slot.slot_key)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Activate Slot
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {versions.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#717F78]">
                  Slot is empty. No master artwork uploaded yet.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[#F3F0E8]">
                  {versions.map((v) => {
                    const isActiveVersion =
                      v.id === slot.active_en_version_id || v.id === slot.active_kn_version_id;
                    return (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[#143D2B]">
                              {v.language.toUpperCase()} v{v.version_number}
                            </span>
                            <span className="font-medium text-[#17211C]">{v.file_name}</span>
                            <StatusBadge
                              label={isActiveVersion ? 'Active Published' : v.status}
                              tone={
                                isActiveVersion
                                  ? 'success'
                                  : v.status === 'draft'
                                    ? 'warning'
                                    : 'neutral'
                              }
                            />
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#717F78]">
                            Created {formatDateTime(v.created_at)}
                            {v.fallback_public_path ? ` · Asset: ${v.fallback_public_path}` : ''}
                          </p>
                        </div>

                        {isOwner && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                navigate(
                                  `/poster-studio?slotKey=${slot.slot_key}&lang=${v.language}&versionId=${v.id}`
                                )
                              }
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Preview
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setCalibrating(v);
                                setLayoutDraft(
                                  v.layout_config ||
                                    (v.language === 'kn' ? DEFAULT_KN_LAYOUT : DEFAULT_EN_LAYOUT)
                                );
                              }}
                            >
                              <Sliders className="h-3.5 w-3.5" />
                              Calibrate
                            </Button>
                            {v.status === 'draft' && (
                              <Button
                                size="sm"
                                onClick={() => void handlePublishVersion(v)}
                              >
                                Publish
                              </Button>
                            )}
                            {!isActiveVersion && (v.status === 'published' || v.status === 'archived') && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => void handleRollback(v)}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Rollback
                              </Button>
                            )}
                            {!isActiveVersion && v.status === 'published' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={async () => {
                                  try {
                                    await apiRequest(`/api/posters/masters/${v.id}`, {
                                      method: 'PATCH',
                                      body: { status: 'archived' },
                                    });
                                    pushToast({ variant: 'success', title: `Archived v${v.version_number}` });
                                    await loadSlots();
                                  } catch (err) {
                                    pushToast({
                                      variant: 'error',
                                      title: 'Archive failed',
                                      description: err instanceof Error ? err.message : 'Unable to archive.',
                                    });
                                  }
                                }}
                                title="Archive inactive version"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Upload Master Modal */}
      <Modal
        open={Boolean(uploadSlot)}
        onClose={() => setUploadSlot(null)}
        title={`Upload Master Artwork (${uploadSlot})`}
        description="Uploaded artwork starts as Draft so you can preview and calibrate in Poster Studio before publishing."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setUploadSlot(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="upload-master-form"
              loading={uploading}
              disabled={!uploadFile}
            >
              Upload Draft
            </Button>
          </>
        }
      >
        <form id="upload-master-form" onSubmit={handleUploadMaster} className="space-y-4">
          <Field label="Language" required>
            <Select
              value={uploadLang}
              onChange={(e) => setUploadLang(e.target.value as PosterLanguage)}
            >
              <option value="en">English (EN)</option>
              <option value="kn">Kannada (KN)</option>
            </Select>
          </Field>
          <Field label="Master Image (PNG / JPG / WebP, max 15 MB)" required>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              required
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-[#4D5B54] file:mr-3 file:rounded-md file:border file:border-[#DDD7CB] file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium"
            />
          </Field>
        </form>
      </Modal>

      {/* Calibration Modal */}
      <Modal
        open={Boolean(calibrating)}
        onClose={() => setCalibrating(null)}
        title={
          calibrating
            ? `Calibrate Layout — ${calibrating.slot_key} (${calibrating.language.toUpperCase()} v${calibrating.version_number})`
            : 'Calibrate Layout'
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCalibrating(null)}>
              Cancel
            </Button>
            <Button type="submit" form="calibrate-form" loading={savingCalib}>
              Save Calibration
            </Button>
          </>
        }
      >
        <form id="calibrate-form" onSubmit={handleSaveCalibration} className="space-y-5">
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-[#17211C]">Shop Name Placement</h4>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="X (0–1)">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.shopName.x}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: { ...layoutDraft.shopName, x: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Y (0–1)">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.shopName.y}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: { ...layoutDraft.shopName, y: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Max Width (0–1)">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.shopName.maxWidth}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: { ...layoutDraft.shopName, maxWidth: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Font Size">
                <Input
                  type="number"
                  value={layoutDraft.shopName.fontSize}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: { ...layoutDraft.shopName, fontSize: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Font Color">
                <Input
                  value={layoutDraft.shopName.color}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: { ...layoutDraft.shopName, color: e.target.value },
                    })
                  }
                />
              </Field>
              <Field label="Mask Color">
                <Input
                  value={layoutDraft.shopName.maskColor}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: { ...layoutDraft.shopName, maskColor: e.target.value },
                    })
                  }
                />
              </Field>
              <Field label="Alignment">
                <Select
                  value={layoutDraft.shopName.align}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: {
                        ...layoutDraft.shopName,
                        align: e.target.value as 'left' | 'center' | 'right',
                      },
                    })
                  }
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </Select>
              </Field>
              <Field label="Font Family">
                <Select
                  value={layoutDraft.shopName.fontFamily}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      shopName: { ...layoutDraft.shopName, fontFamily: e.target.value },
                    })
                  }
                >
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  <option value="Noto Sans Kannada">Noto Sans Kannada</option>
                </Select>
              </Field>
            </div>
          </div>

          <div className="space-y-3 border-t border-[#EFECE4] pt-4">
            <h4 className="text-xs font-semibold text-[#17211C]">QR Box Placement</h4>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="X (0–1)">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.qrBox.x}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      qrBox: { ...layoutDraft.qrBox, x: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Y (0–1)">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.qrBox.y}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      qrBox: { ...layoutDraft.qrBox, y: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Size Ratio">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.qrBox.size}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      qrBox: { ...layoutDraft.qrBox, size: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="QR Color">
                <Input
                  value={layoutDraft.qrBox.fgColor}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      qrBox: { ...layoutDraft.qrBox, fgColor: e.target.value },
                    })
                  }
                />
              </Field>
            </div>
          </div>

          <div className="space-y-3 border-t border-[#EFECE4] pt-4">
            <h4 className="text-xs font-semibold text-[#17211C]">Store Location Placement</h4>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="X (0–1)">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.location.x}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      location: { ...layoutDraft.location, x: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Y (0–1)">
                <Input
                  type="number"
                  step="0.01"
                  value={layoutDraft.location.y}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      location: { ...layoutDraft.location, y: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Font Size">
                <Input
                  type="number"
                  value={layoutDraft.location.fontSize}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      location: { ...layoutDraft.location, fontSize: Number(e.target.value) },
                    })
                  }
                />
              </Field>
              <Field label="Font Color">
                <Input
                  value={layoutDraft.location.color}
                  onChange={(e) =>
                    setLayoutDraft({
                      ...layoutDraft,
                      location: { ...layoutDraft.location, color: e.target.value },
                    })
                  }
                />
              </Field>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}

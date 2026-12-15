import { Copy, Mail, Plus, RefreshCw, Trash2, UserX } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select } from '../../components/ui/FormFields';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { apiRequest, formatDateTime } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  ROLE_DEFAULT_PERMISSIONS,
  type PermissionSet,
  type TeamMember,
  type TeamRole,
} from '../../types/domain';

const PERM_LABELS: Array<{ key: keyof PermissionSet; label: string }> = [
  { key: 'perm_manage_team', label: 'Manage Team' },
  { key: 'perm_manage_sellers', label: 'Manage Sellers' },
  { key: 'perm_generate_qr', label: 'Generate QR' },
  { key: 'perm_generate_posters', label: 'Generate Posters' },
  { key: 'perm_view_analytics', label: 'View Analytics' },
  { key: 'perm_manage_settings', label: 'Manage Settings' },
];

export function TeamTab() {
  const { isOwner } = useAuth();
  const { pushToast } = useToast();

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [resendConfigured, setResendConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    email: '',
    full_name: '',
    role: 'ADMIN' as Exclude<TeamRole, 'OWNER'>,
    ...ROLE_DEFAULT_PERMISSIONS.ADMIN,
  });
  const [saving, setSaving] = useState(false);
  const [manualInviteLink, setManualInviteLink] = useState<string | null>(null);

  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [removingMember, setRemovingMember] = useState<TeamMember | null>(null);

  const loadTeam = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ members: TeamMember[]; resend_configured: boolean }>('/api/team');
      setMembers(res.members || []);
      setResendConfigured(res.resend_configured);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team members.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  function handleRoleChange(role: Exclude<TeamRole, 'OWNER'>) {
    setInviteForm((prev) => ({
      ...prev,
      role,
      ...ROLE_DEFAULT_PERMISSIONS[role],
    }));
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{
        member: TeamMember;
        invite_link: string;
        email_result: { configured: boolean; sent: boolean; error: string | null };
      }>('/api/team/invite', {
        method: 'POST',
        body: inviteForm,
      });

      setInviteOpen(false);
      setInviteForm({
        email: '',
        full_name: '',
        role: 'ADMIN',
        ...ROLE_DEFAULT_PERMISSIONS.ADMIN,
      });

      if (!res.email_result.configured || !res.email_result.sent) {
        setManualInviteLink(res.invite_link);
        pushToast({
          variant: 'info',
          title: 'Team member added — copy login link manually',
          description: res.email_result.configured
            ? res.email_result.error || 'Email dispatch failed.'
            : 'Resend is not configured; email was not sent.',
        });
      } else {
        pushToast({ variant: 'success', title: 'Invitation email sent' });
      }
      await loadTeam();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invite failed',
        description: err instanceof Error ? err.message : 'Unable to invite member.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMember) return;
    setSaving(true);
    try {
      await apiRequest(`/api/team/${editingMember.id}`, {
        method: 'PATCH',
        body: {
          full_name: editingMember.full_name,
          role: editingMember.role === 'OWNER' ? undefined : editingMember.role,
          status: editingMember.status,
          perm_manage_team: editingMember.perm_manage_team,
          perm_manage_sellers: editingMember.perm_manage_sellers,
          perm_generate_qr: editingMember.perm_generate_qr,
          perm_generate_posters: editingMember.perm_generate_posters,
          perm_view_analytics: editingMember.perm_view_analytics,
          perm_manage_settings: editingMember.perm_manage_settings,
        },
      });
      pushToast({ variant: 'success', title: 'Member permissions updated' });
      setEditingMember(null);
      await loadTeam();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update team member.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function toggleSuspend(m: TeamMember) {
    try {
      await apiRequest(`/api/team/${m.id}`, {
        method: 'PATCH',
        body: { status: m.status === 'suspended' ? 'active' : 'suspended' },
      });
      pushToast({
        variant: 'success',
        title: m.status === 'suspended' ? 'Access reactivated' : 'Access suspended',
      });
      await loadTeam();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Unable to update status.',
      });
    }
  }

  async function handleResend(m: TeamMember) {
    try {
      const res = await apiRequest<{
        invite_link: string;
        email_result: { configured: boolean; sent: boolean; error: string | null };
      }>(`/api/team/${m.id}/resend`, { method: 'POST' });

      if (!res.email_result.configured || !res.email_result.sent) {
        setManualInviteLink(res.invite_link);
        pushToast({
          variant: 'info',
          title: 'Copy invitation link manually',
          description: res.email_result.configured
            ? res.email_result.error || 'Resend failed.'
            : 'RESEND_API_KEY is not configured.',
        });
      } else {
        pushToast({ variant: 'success', title: 'Invitation email re-sent' });
      }
      await loadTeam();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Resend failed',
        description: err instanceof Error ? err.message : 'Unable to resend invitation.',
      });
    }
  }

  async function handleRemove() {
    if (!removingMember) return;
    setSaving(true);
    try {
      await apiRequest(`/api/team/${removingMember.id}`, { method: 'DELETE' });
      pushToast({ variant: 'success', title: 'Team member removed' });
      setRemovingMember(null);
      await loadTeam();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Remove failed',
        description: err instanceof Error ? err.message : 'Unable to remove member.',
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState message="Loading team allowlist…" />;
  if (error) return <ErrorState message={error} onRetry={() => void loadTeam()} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[#17211C]">Team &amp; Access Allowlist</h2>
          <p className="text-xs text-[#5B6862]">
            Only authorized emails listed here can access the console after Google sign-in.
            {!resendConfigured && ' Resend is not configured — copy invite links manually.'}
          </p>
        </div>

        {isOwner && (
          <Button size="sm" onClick={() => setInviteOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Invite Team Member
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-[#E5E0D5] bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#EFECE4] text-[#717F78]">
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Role &amp; Status</th>
              <th className="px-4 py-3">Active Permissions</th>
              <th className="px-4 py-3">Invite Delivery</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F0E8]">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-3">
                  <p className="font-medium text-[#17211C]">{m.full_name || '—'}</p>
                  <p className="font-mono text-[11px] text-[#5B6862]">{m.email}</p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    <StatusBadge
                      label={m.role}
                      tone={m.role === 'OWNER' ? 'primary' : 'neutral'}
                    />
                    <StatusBadge
                      label={m.status}
                      tone={
                        m.status === 'active'
                          ? 'success'
                          : m.status === 'suspended'
                            ? 'danger'
                            : 'warning'
                      }
                    />
                  </div>
                </td>
                <td className="px-4 py-3 text-[#4D5B54]">
                  {PERM_LABELS.filter((p) => m.role === 'OWNER' || m[p.key])
                    .map((p) => p.label)
                    .join(' · ') || 'None'}
                </td>
                <td className="px-4 py-3">
                  <p className="text-[#17211C]">{m.invite_delivery_status}</p>
                  {m.last_login_at && (
                    <p className="text-[11px] text-[#717F78]">
                      Last login: {formatDateTime(m.last_login_at)}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3">
                  {isOwner && m.role !== 'OWNER' ? (
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditingMember({ ...m })}
                      >
                        Edit
                      </Button>
                      <button
                        type="button"
                        onClick={() => void handleResend(m)}
                        title="Resend invite / get manual link"
                        className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8]"
                      >
                        {resendConfigured ? (
                          <Mail className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleSuspend(m)}
                        title={m.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                        className="rounded-md p-1.5 text-[#4D5B54] hover:bg-[#F3F0E8]"
                      >
                        {m.status === 'suspended' ? (
                          <RefreshCw className="h-3.5 w-3.5" />
                        ) : (
                          <UserX className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemovingMember(m)}
                        title="Remove member"
                        className="rounded-md p-1.5 text-[#991B1B] hover:bg-[#FDF0F0]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="block text-right text-[11px] text-[#717F78]">Protected</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Invite Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Team Member"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="invite-team-form" loading={saving}>
              Add &amp; Invite
            </Button>
          </>
        }
      >
        <form id="invite-team-form" onSubmit={handleInvite} className="space-y-4">
          <Field label="Google Email" required>
            <Input
              required
              type="email"
              value={inviteForm.email}
              onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
              placeholder="teammate@nammastores.in"
            />
          </Field>
          <Field label="Full Name" required>
            <Input
              required
              value={inviteForm.full_name}
              onChange={(e) => setInviteForm({ ...inviteForm, full_name: e.target.value })}
            />
          </Field>
          <Field label="Role">
            <Select
              value={inviteForm.role}
              onChange={(e) => handleRoleChange(e.target.value as Exclude<TeamRole, 'OWNER'>)}
            >
              <option value="ADMIN">ADMIN (Sellers, QRs, Posters, Analytics)</option>
              <option value="MARKETING">MARKETING (Posters, Analytics)</option>
              <option value="VIEWER">VIEWER (Analytics only)</option>
            </Select>
          </Field>
          <div className="space-y-2 rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-3">
            <p className="text-xs font-medium text-[#17211C]">Permission Switches</p>
            <div className="grid grid-cols-2 gap-2">
              {PERM_LABELS.map((perm) => (
                <label key={perm.key} className="flex items-center gap-2 text-xs text-[#394741]">
                  <input
                    type="checkbox"
                    checked={inviteForm[perm.key]}
                    onChange={(e) =>
                      setInviteForm({ ...inviteForm, [perm.key]: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-[#143D2B]"
                  />
                  <span>{perm.label}</span>
                </label>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit Member Modal */}
      <Modal
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={editingMember ? `Edit ${editingMember.email}` : 'Edit Member'}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditingMember(null)}>
              Cancel
            </Button>
            <Button type="submit" form="edit-team-form" loading={saving}>
              Save Permissions
            </Button>
          </>
        }
      >
        {editingMember && (
          <form id="edit-team-form" onSubmit={handleSaveEdit} className="space-y-4">
            <Field label="Full Name" required>
              <Input
                required
                value={editingMember.full_name}
                onChange={(e) =>
                  setEditingMember({ ...editingMember, full_name: e.target.value })
                }
              />
            </Field>
            <Field label="Role">
              <Select
                value={editingMember.role}
                onChange={(e) => {
                  const role = e.target.value as Exclude<TeamRole, 'OWNER'>;
                  setEditingMember({
                    ...editingMember,
                    role,
                    ...ROLE_DEFAULT_PERMISSIONS[role],
                  });
                }}
              >
                <option value="ADMIN">ADMIN</option>
                <option value="MARKETING">MARKETING</option>
                <option value="VIEWER">VIEWER</option>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#EFECE4] bg-[#FAF8F3] p-3">
              {PERM_LABELS.map((perm) => (
                <label key={perm.key} className="flex items-center gap-2 text-xs text-[#394741]">
                  <input
                    type="checkbox"
                    checked={editingMember[perm.key]}
                    onChange={(e) =>
                      setEditingMember({ ...editingMember, [perm.key]: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-[#143D2B]"
                  />
                  <span>{perm.label}</span>
                </label>
              ))}
            </div>
          </form>
        )}
      </Modal>

      {/* Manual Invite Link Modal */}
      <Modal
        open={Boolean(manualInviteLink)}
        onClose={() => setManualInviteLink(null)}
        title="Manual Invitation Link"
        description="Email delivery is not configured (or failed). Share this sign-in link directly with the team member."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setManualInviteLink(null)}>
              Close
            </Button>
            <Button
              onClick={async () => {
                if (!manualInviteLink) return;
                await navigator.clipboard.writeText(manualInviteLink);
                pushToast({ variant: 'success', title: 'Invitation link copied' });
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Link
            </Button>
          </>
        }
      >
        <div className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] p-3 font-mono text-xs break-all text-[#17211C]">
          {manualInviteLink}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(removingMember)}
        onClose={() => setRemovingMember(null)}
        onConfirm={() => void handleRemove()}
        title="Remove Team Member"
        description={`Remove ${removingMember?.email} from the access allowlist? They will immediately lose console access.`}
        confirmLabel="Remove Member"
        destructive
        loading={saving}
      />
    </div>
  );
}

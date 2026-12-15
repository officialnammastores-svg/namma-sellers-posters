import { Mail, MessageCircle } from 'lucide-react';
import React, { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/FormFields';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { apiRequest } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export function MessagingTab() {
  const { member, resendConfigured } = useAuth();
  const { pushToast } = useToast();
  const [testEmail, setTestEmail] = useState(member?.email || '');
  const [sending, setSending] = useState(false);

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      const res = await apiRequest<{ configured: boolean; sent: boolean; messageId: string | null; error: string | null }>(
        '/api/settings/test-email',
        {
          method: 'POST',
          body: { to: testEmail },
        }
      );
      if (!res.configured) {
        pushToast({
          variant: 'info',
          title: 'Resend not configured',
          description: res.error || 'Set RESEND_API_KEY as a Worker secret to send email.',
        });
      } else if (res.sent) {
        pushToast({
          variant: 'success',
          title: 'Test email dispatched',
          description: res.messageId ? `Resend ID: ${res.messageId}` : undefined,
        });
      } else {
        pushToast({
          variant: 'error',
          title: 'Dispatch failed',
          description: res.error || 'Resend rejected the request.',
        });
      }
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Test email failed',
        description: err instanceof Error ? err.message : 'Unable to dispatch test email.',
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-[#17211C]">Messaging &amp; Sharing</h2>
        <p className="text-xs text-[#5B6862]">
          Optional Resend email integration and manual WhatsApp sharing behaviour.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="rounded-xl border border-[#E5E0D5] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#143D2B]" />
              <h3 className="text-sm font-semibold text-[#17211C]">Resend Email (Optional)</h3>
            </div>
            <StatusBadge
              label={resendConfigured ? 'Configured' : 'Not Configured'}
              tone={resendConfigured ? 'success' : 'warning'}
            />
          </div>

          <p className="text-xs leading-relaxed text-[#5B6862]">
            {resendConfigured
              ? 'RESEND_API_KEY is active on the Worker. Team invitations and seller poster PDFs can be emailed directly.'
              : 'RESEND_API_KEY is not set. Poster downloads and manual invitation link copying remain fully operational. Emails will not be falsely marked as sent.'}
          </p>

          <form onSubmit={handleSendTest} className="space-y-3 border-t border-[#EFECE4] pt-4">
            <Field label="Send Test Email To">
              <Input
                type="email"
                required
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
              />
            </Field>
            <Button type="submit" size="sm" variant="secondary" loading={sending}>
              Send Test Email
            </Button>
          </form>
        </div>

        <div className="rounded-xl border border-[#E5E0D5] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-[#15623B]" />
              <h3 className="text-sm font-semibold text-[#17211C]">WhatsApp Manual Sharing</h3>
            </div>
            <StatusBadge label="wa.me Active" tone="success" />
          </div>
          <p className="text-xs leading-relaxed text-[#5B6862]">
            WhatsApp sharing opens an official <span className="font-mono">https://wa.me/</span>{' '}
            link prefilled with the seller’s phone number and tracking message.
          </p>
          <p className="text-xs leading-relaxed text-[#5B6862]">
            Because no paid WhatsApp Business API webhook is connected, Namma Stores records only
            honest states (<span className="font-mono">share_opened</span> or{' '}
            <span className="font-mono">awaiting_manual_send</span>) and never fabricates
            delivered or read receipts.
          </p>
        </div>
      </div>
    </div>
  );
}

import type { WorkerEnv } from '../types';

export interface EmailSendResult {
  configured: boolean;
  sent: boolean;
  messageId: string | null;
  error: string | null;
}

export interface EmailAttachment {
  filename: string;
  content: string; // base64
}

export function isResendConfigured(env: WorkerEnv): boolean {
  return Boolean(env.RESEND_API_KEY?.trim());
}

export async function sendEmailViaResend(
  env: WorkerEnv,
  params: {
    to: string;
    subject: string;
    html: string;
    text?: string;
    attachments?: EmailAttachment[];
  }
): Promise<EmailSendResult> {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      sent: false,
      messageId: null,
      error: 'RESEND_API_KEY is not configured. Email was not sent.',
    };
  }

  const from = env.RESEND_FROM_EMAIL?.trim() || 'Namma Stores <onboarding@resend.dev>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
        attachments: params.attachments,
      }),
    });

    const data = (await res.json()) as { id?: string; message?: string };
    if (!res.ok) {
      return {
        configured: true,
        sent: false,
        messageId: null,
        error: data.message || `Resend returned HTTP ${res.status}`,
      };
    }

    return {
      configured: true,
      sent: true,
      messageId: data.id || null,
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      sent: false,
      messageId: null,
      error: err instanceof Error ? err.message : 'Network error sending email via Resend',
    };
  }
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

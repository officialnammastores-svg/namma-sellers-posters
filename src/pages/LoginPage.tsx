import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { useAuth } from '../lib/auth';
import { buildSafeOAuthDiagnostics, isEmbeddedInIframe } from '../lib/authDiagnostics';
import { isSupabaseBrowserConfigured, supabaseBrowserUrl } from '../lib/supabase';

export function LoginPage() {
  const navigate = useNavigate();
  const {
    status,
    deniedEmail,
    errorMessage,
    devPreviewAvailable,
    hasSupabaseSession,
    signInWithGoogle,
    signOut,
    enterDevPreview,
  } = useAuth();
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const embedded = useMemo(() => isEmbeddedInIframe(), []);
  const diagnostics = useMemo(
    () =>
      buildSafeOAuthDiagnostics({
        origin: typeof window !== 'undefined' ? window.location.origin : '',
        pathname: typeof window !== 'undefined' ? window.location.pathname : '/login',
        supabaseUrl: supabaseBrowserUrl,
        embeddedInIframe: embedded,
        supabaseClientConfigured: isSupabaseBrowserConfigured,
        supabaseSessionExists: hasSupabaseSession,
      }),
    [embedded, hasSupabaseSession]
  );

  if (status === 'authenticated' || status === 'dev_preview') {
    return <Navigate to="/" replace />;
  }

  const currentPageHref = typeof window !== 'undefined' ? window.location.href : '/login';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8F3] px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-[#E5E0D5] bg-white p-8 shadow-sm space-y-5">
        <div>
          <BrandLogo />
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-[#17211C]">
            Seller QR &amp; Poster Console
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#5B6862]">
            Internal operations portal for seller onboarding, permanent QR management, and bilingual
            poster generation.
          </p>
        </div>

        {embedded && (
          <div className="space-y-2.5 rounded-lg border border-[#D4DFD8] bg-[#F4F8F5] p-3.5 text-left">
            <p className="text-xs leading-relaxed text-[#1E3B2C]">
              Google authentication works best in a separate browser tab. Open the application
              preview in a new tab and sign in there.
            </p>
            <a
              href={currentPageHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#143D2B] bg-white px-3 py-2 text-xs font-semibold text-[#143D2B] hover:bg-[#ECF7F0] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Preview in New Tab
            </a>
          </div>
        )}

        {status === 'loading' && (
          <div className="flex items-center gap-3 rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] px-4 py-3 text-sm text-[#4D5B54]">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#143D2B] border-t-transparent" />
            <span>Verifying session…</span>
          </div>
        )}

        {(status === 'misconfigured' || !isSupabaseBrowserConfigured) && (
          <div className="space-y-3 rounded-lg border border-[#F0D59E] bg-[#FEF9EC] p-4 text-left">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#92400E]" />
              <div>
                <h2 className="text-sm font-semibold text-[#78350F]">
                  Configuration Notice
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#92400E]">
                  {errorMessage ||
                    'Supabase credentials or database migrations are not fully configured yet. Configure VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY, and OWNER_EMAIL.'}
                </p>
              </div>
            </div>
            {hasSupabaseSession && (
              <Button variant="secondary" size="sm" onClick={() => void signOut()} className="w-full">
                Sign out current session
              </Button>
            )}
          </div>
        )}

        {status === 'unauthorized' && (
          <div className="space-y-4 rounded-lg border border-[#F0CACA] bg-[#FFF8F8] p-4">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#991B1B]" />
              <div>
                <h2 className="text-sm font-semibold text-[#7F1D1D]">Access Denied</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#991B1B]">
                  {deniedEmail ? (
                    <>
                      The account <span className="font-mono font-medium">{deniedEmail}</span> is not
                      authorized to access this workspace. Ask the workspace Owner to invite your
                      email address.
                    </>
                  ) : (
                    errorMessage
                  )}
                </p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void signOut()} className="w-full">
              Sign out and switch account
            </Button>
          </div>
        )}

        {status === 'suspended' && (
          <div className="space-y-4 rounded-lg border border-[#F0CACA] bg-[#FFF8F8] p-4">
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#991B1B]" />
              <div>
                <h2 className="text-sm font-semibold text-[#7F1D1D]">Account Suspended</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#991B1B]">
                  Access for <span className="font-mono font-medium">{deniedEmail}</span> has been
                  suspended by the workspace Owner.
                </p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void signOut()} className="w-full">
              Sign out
            </Button>
          </div>
        )}

        {(status === 'unauthenticated' || status === 'misconfigured') && isSupabaseBrowserConfigured && (
          <div className="space-y-3">
            {status === 'unauthenticated' && errorMessage && (
              <p className="rounded-lg border border-[#F0CACA] bg-[#FFF8F8] px-3 py-2 text-xs text-[#991B1B]">
                {errorMessage}
              </p>
            )}
            <Button
              size="lg"
              className="w-full"
              onClick={() => void signInWithGoogle()}
            >
              Continue with Google
            </Button>
            <p className="text-center text-xs text-[#717F78]">
              Restricted to authorized Namma Stores team members and the configured Owner account.
            </p>
          </div>
        )}

        {devPreviewAvailable && (
          <div className="space-y-2 border-t border-[#EFECE4] pt-4">
            <Button
              variant="secondary"
              size="md"
              className="w-full"
              onClick={() => {
                enterDevPreview();
                navigate('/', { replace: true });
              }}
            >
              <Eye className="h-4 w-4" />
              Open Development Preview
            </Button>
            <p className="text-center text-[11px] leading-relaxed text-[#717F78]">
              Development only — simulated Owner UI with in-memory sample data. Never writes to
              Supabase or sends emails.
            </p>
          </div>
        )}

        {/* Safe Non-Secret OAuth Diagnostics */}
        <div className="border-t border-[#EFECE4] pt-3">
          <button
            type="button"
            onClick={() => setShowDiagnostics((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-medium text-[#5B6862] hover:text-[#17211C]"
          >
            <span>OAuth &amp; Origin Diagnostics (Safe / Non-Secret)</span>
            {showDiagnostics ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showDiagnostics && (
            <dl className="mt-3 space-y-1.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F3] p-3 text-[11px]">
              <DiagRow label="Browser Origin" value={diagnostics.browserOrigin} />
              <DiagRow label="Page URL" value={diagnostics.pageUrlWithoutQuery} />
              <DiagRow label="Supabase Project Ref" value={diagnostics.supabaseProjectRef} />
              <DiagRow label="Supabase Project URL" value={diagnostics.supabaseProjectUrl} />
              <DiagRow label="Intended Callback URL" value={diagnostics.intendedCallbackUrl} />
              <DiagRow label="OAuth Provider" value={diagnostics.oauthProvider} />
              <DiagRow
                label="Embedded in Iframe"
                value={diagnostics.embeddedInIframe ? 'Yes (open in new tab recommended)' : 'No (top-level tab)'}
              />
              <DiagRow
                label="Supabase Browser Client"
                value={diagnostics.supabaseClientConfigured ? 'Configured' : 'Missing VITE_SUPABASE_*'}
              />
              <DiagRow
                label="Supabase Session Exists"
                value={diagnostics.supabaseSessionExists ? 'Yes' : 'No'}
              />
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}

function DiagRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <dt className="shrink-0 font-medium text-[#5B6862]">{label}</dt>
      <dd className="break-all font-mono text-[#17211C] sm:text-right">{value || '—'}</dd>
    </div>
  );
}

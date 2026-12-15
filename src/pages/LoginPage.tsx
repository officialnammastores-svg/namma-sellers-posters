import { AlertTriangle, Lock, ShieldAlert } from 'lucide-react';
import React from 'react';
import { Navigate } from 'react-router-dom';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { useAuth } from '../lib/auth';
import { isSupabaseBrowserConfigured } from '../lib/supabase';

export function LoginPage() {
  const { status, deniedEmail, errorMessage, signInWithGoogle, signOut } = useAuth();

  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8F3] px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-[#E5E0D5] bg-white p-8 shadow-sm">
        <div className="mb-6">
          <BrandLogo />
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-[#17211C]">
            Seller QR &amp; Poster Console
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#5B6862]">
            Internal operations portal for seller onboarding, permanent QR management, and bilingual
            poster generation.
          </p>
        </div>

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
                  Authentication Configuration Required
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#92400E]">
                  {errorMessage ||
                    'Supabase Google OAuth credentials are not configured yet. Configure VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY, and OWNER_EMAIL to enable sign-in.'}
                </p>
              </div>
            </div>
            <div className="rounded-md bg-white/80 px-3 py-2 font-mono text-[11px] text-[#5B4721] border border-[#F0DFBA]">
              <div>VITE_SUPABASE_URL</div>
              <div>VITE_SUPABASE_PUBLISHABLE_KEY</div>
              <div>SUPABASE_URL / SUPABASE_SECRET_KEY</div>
              <div>OWNER_EMAIL</div>
            </div>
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

        {status === 'unauthenticated' && isSupabaseBrowserConfigured && (
          <div className="space-y-4">
            {errorMessage && (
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
      </div>
    </div>
  );
}

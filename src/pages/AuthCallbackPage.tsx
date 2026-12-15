import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { useAuth } from '../lib/auth';
import { supabaseClient } from '../lib/supabase';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const { refreshSession } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function completeOAuth() {
      if (!supabaseClient) {
        setError('Supabase browser client is not configured.');
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const oauthError =
        params.get('error_description') ||
        params.get('error') ||
        hashParams.get('error_description') ||
        hashParams.get('error');
      if (oauthError) {
        setError(oauthError);
        return;
      }

      const code = params.get('code');
      if (code) {
        const { error: exchangeErr } = await supabaseClient.auth.exchangeCodeForSession(code);
        if (exchangeErr) {
          if (!cancelled) setError(exchangeErr.message);
          return;
        }
      } else {
        await supabaseClient.auth.getSession();
      }

      await refreshSession();
      if (!cancelled) {
        navigate('/', { replace: true });
      }
    }

    void completeOAuth();
    return () => {
      cancelled = true;
    };
  }, [navigate, refreshSession]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] px-4">
      <div className="w-full max-w-md rounded-xl border border-[#E5E0D5] bg-white p-8 text-center">
        <div className="flex justify-center">
          <BrandLogo />
        </div>
        {error ? (
          <div className="mt-6 space-y-4">
            <h1 className="text-base font-semibold text-[#7F1D1D]">Sign-in could not complete</h1>
            <p className="text-xs leading-relaxed text-[#991B1B]">{error}</p>
            <Button variant="secondary" onClick={() => navigate('/login', { replace: true })}>
              Return to sign in
            </Button>
          </div>
        ) : (
          <div className="mt-6 flex flex-col items-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#143D2B] border-t-transparent" />
            <p className="mt-3 text-sm text-[#4D5B54]">Completing Google sign-in…</p>
          </div>
        )}
      </div>
    </div>
  );
}

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PermissionSet, TeamMember } from '../types/domain';
import { apiRequest } from './api';
import { buildOAuthCallbackUrl } from './authDiagnostics';
import {
  createSimulatedPreviewOwner,
  getDevPreviewCounts,
  resetDevPreviewState,
} from './devPreviewAdapter';
import { canEnableDevPreview, isDevPreviewActive, setDevPreviewActive } from './devPreviewGuard';
import { isSupabaseBrowserConfigured, supabaseClient } from './supabase';

export type AuthStateKind =
  | 'loading'
  | 'misconfigured'
  | 'unauthenticated'
  | 'authenticated'
  | 'dev_preview'
  | 'unauthorized'
  | 'suspended';

export interface BrandState {
  brandName: string;
  lightLogoUrl: string | null;
  darkLogoUrl: string | null;
}

interface AuthContextValue {
  status: AuthStateKind;
  member: TeamMember | null;
  deniedEmail: string | null;
  errorMessage: string | null;
  counts: { sellers: number; active_qrs: number };
  resendConfigured: boolean;
  brand: BrandState;
  isDevPreview: boolean;
  devPreviewAvailable: boolean;
  hasSupabaseSession: boolean;
  can: (perm: keyof PermissionSet) => boolean;
  isOwner: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  enterDevPreview: () => void;
  exitDevPreview: () => void;
  refreshSession: () => Promise<void>;
  refreshBrand: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const devPreviewAvailable = canEnableDevPreview();
  const [status, setStatus] = useState<AuthStateKind>(
    isSupabaseBrowserConfigured ? 'loading' : 'misconfigured'
  );
  const [member, setMember] = useState<TeamMember | null>(null);
  const [deniedEmail, setDeniedEmail] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    isSupabaseBrowserConfigured
      ? null
      : 'Supabase browser environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY) are not configured.'
  );
  const [counts, setCounts] = useState({ sellers: 0, active_qrs: 0 });
  const [resendConfigured, setResendConfigured] = useState(false);
  const [hasSupabaseSession, setHasSupabaseSession] = useState(false);
  const [brand, setBrand] = useState<BrandState>({
    brandName: 'Namma Stores',
    lightLogoUrl: null,
    darkLogoUrl: null,
  });

  const refreshBrand = useCallback(async () => {
    try {
      const res = await apiRequest<{
        brand_name: string;
        light_logo_url: string | null;
        dark_logo_url: string | null;
      }>('/api/public/brand', { requireAuth: false });
      setBrand({
        brandName: res.brand_name || 'Namma Stores',
        lightLogoUrl: res.light_logo_url,
        darkLogoUrl: res.dark_logo_url,
      });
    } catch {
      // Keep defaults safely if public brand endpoint is unavailable
    }
  }, []);

  const verifyServerSession = useCallback(async () => {
    if (isDevPreviewActive()) {
      setCounts(getDevPreviewCounts());
      setStatus('dev_preview');
      return;
    }

    if (!isSupabaseBrowserConfigured || !supabaseClient) {
      setHasSupabaseSession(false);
      setStatus('misconfigured');
      setErrorMessage(
        'Supabase browser credentials (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY) are missing.'
      );
      return;
    }

    const { data: sessionData } = await supabaseClient.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    setHasSupabaseSession(Boolean(accessToken));

    if (!accessToken) {
      setMember(null);
      setStatus('unauthenticated');
      setErrorMessage(null);
      return;
    }

    try {
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const contentType = res.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? ((await res.json()) as {
            status?: string;
            member?: TeamMember;
            counts?: { sellers: number; active_qrs: number };
            resend_configured?: boolean;
            email?: string;
            message?: string;
            error?: string;
          })
        : {};

      if (res.ok && payload.status === 'authenticated' && payload.member) {
        setMember(payload.member);
        setCounts(payload.counts || { sellers: 0, active_qrs: 0 });
        setResendConfigured(Boolean(payload.resend_configured));
        setDeniedEmail(null);
        setErrorMessage(null);
        setStatus('authenticated');
        return;
      }

      if (payload.status === 'misconfigured' || res.status >= 500) {
        setMember(null);
        setStatus('misconfigured');
        setErrorMessage(
          payload.message ||
            payload.error ||
            'Server Supabase configuration or database schema is not ready yet.'
        );
        return;
      }

      if (payload.status === 'suspended') {
        setMember(null);
        setDeniedEmail(payload.email || null);
        setErrorMessage(payload.message || 'Your account has been suspended.');
        setStatus('suspended');
        return;
      }

      if (payload.status === 'unauthorized') {
        setMember(null);
        setDeniedEmail(payload.email || null);
        setErrorMessage(payload.message || 'Your Google account is not on the authorized team allowlist.');
        setStatus('unauthorized');
        return;
      }

      setMember(null);
      setStatus('unauthenticated');
    } catch (err) {
      setStatus('misconfigured');
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to reach Namma Stores API server.'
      );
    }
  }, []);

  useEffect(() => {
    void refreshBrand();
    void verifyServerSession();

    const onRevoked = () => {
      if (!isDevPreviewActive()) {
        void verifyServerSession();
      }
    };
    window.addEventListener('namma:auth-revoked', onRevoked);

    if (!supabaseClient) {
      return () => window.removeEventListener('namma:auth-revoked', onRevoked);
    }
    const { data: sub } = supabaseClient.auth.onAuthStateChange((_event, session) => {
      setHasSupabaseSession(Boolean(session?.access_token));
      if (isDevPreviewActive()) {
        return;
      }
      if (!session) {
        setMember(null);
        setStatus('unauthenticated');
      } else {
        void verifyServerSession();
      }
    });

    return () => {
      window.removeEventListener('namma:auth-revoked', onRevoked);
      sub.subscription.unsubscribe();
    };
  }, [refreshBrand, verifyServerSession]);

  const signInWithGoogle = useCallback(async () => {
    if (!supabaseClient) {
      setStatus('misconfigured');
      setErrorMessage('Google OAuth cannot start because Supabase is not configured.');
      return;
    }
    setDevPreviewActive(false);
    setErrorMessage(null);
    const redirectTo = buildOAuthCallbackUrl(window.location.origin);
    const { error } = await supabaseClient.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) {
      setErrorMessage(error.message);
    }
  }, []);

  const enterDevPreview = useCallback(() => {
    if (!setDevPreviewActive(true)) {
      return;
    }
    resetDevPreviewState();
    setMember(createSimulatedPreviewOwner());
    setCounts(getDevPreviewCounts());
    setResendConfigured(false);
    setDeniedEmail(null);
    setErrorMessage(null);
    setStatus('dev_preview');
    void refreshBrand();
  }, [refreshBrand]);

  const exitDevPreview = useCallback(() => {
    setDevPreviewActive(false);
    resetDevPreviewState();
    setMember(null);
    setCounts({ sellers: 0, active_qrs: 0 });
    setStatus(isSupabaseBrowserConfigured ? 'unauthenticated' : 'misconfigured');
    void verifyServerSession();
  }, [verifyServerSession]);

  const signOut = useCallback(async () => {
    if (isDevPreviewActive()) {
      exitDevPreview();
      return;
    }
    setDevPreviewActive(false);
    if (supabaseClient) {
      await supabaseClient.auth.signOut();
    }
    setHasSupabaseSession(false);
    setMember(null);
    setDeniedEmail(null);
    setErrorMessage(null);
    setStatus('unauthenticated');
  }, [exitDevPreview]);

  const can = useCallback(
    (perm: keyof PermissionSet): boolean => {
      if (!member || member.status !== 'active') return false;
      if (member.role === 'OWNER') return true;
      return Boolean(member[perm]);
    },
    [member]
  );

  const isDevPreview = status === 'dev_preview' && isDevPreviewActive();

  return (
    <AuthContext.Provider
      value={{
        status,
        member,
        deniedEmail,
        errorMessage,
        counts,
        resendConfigured,
        brand,
        isDevPreview,
        devPreviewAvailable,
        hasSupabaseSession,
        can,
        isOwner: Boolean(member && member.status === 'active' && member.role === 'OWNER'),
        signInWithGoogle,
        signOut,
        enterDevPreview,
        exitDevPreview,
        refreshSession: verifyServerSession,
        refreshBrand,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui/States';
import { ToastProvider } from './components/ui/Toast';
import { AuthProvider, useAuth } from './lib/auth';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { PosterStudioPage } from './pages/PosterStudioPage';
import { PublicQrStatusPage } from './pages/PublicQrStatusPage';
import { PublicStorefrontPage } from './pages/PublicStorefrontPage';
import { QrCodesPage } from './pages/QrCodesPage';
import { SellersPage } from './pages/SellersPage';
import { SettingsPage } from './pages/SettingsPage';
import type { PermissionSet } from './types/domain';

function ProtectedShell() {
  const { status, isDevPreview } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] p-6">
        <div className="w-full max-w-sm">
          <LoadingState message="Restoring Namma Stores session…" />
        </div>
      </div>
    );
  }

  if (status !== 'authenticated' && !(status === 'dev_preview' && isDevPreview)) {
    return <Navigate to="/login" replace />;
  }

  return <AppShell />;
}

function RequirePermission({
  permission,
  allowOwnerOrAny,
  children,
}: {
  permission?: keyof PermissionSet;
  allowOwnerOrAny?: Array<keyof PermissionSet>;
  children: React.ReactNode;
}) {
  const { can, isOwner } = useAuth();

  let allowed = true;
  if (permission) {
    allowed = can(permission);
  } else if (allowOwnerOrAny) {
    allowed = isOwner || allowOwnerOrAny.some((p) => can(p));
  }

  if (!allowed) {
    return (
      <div className="rounded-xl border border-[#E5E0D5] bg-white p-8 text-center">
        <h2 className="text-base font-semibold text-[#17211C]">Insufficient Permissions</h2>
        <p className="mt-1 text-xs text-[#5B6862]">
          Your current workspace role does not have permission to view this section.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/q/:token" element={<PublicQrStatusPage />} />
            <Route path="/s/:slug" element={<PublicStorefrontPage />} />

            {/* Protected operational routes */}
            <Route element={<ProtectedShell />}>
              <Route path="/" element={<OverviewPage />} />
              <Route path="/sellers" element={<SellersPage />} />
              <Route path="/qr-codes" element={<QrCodesPage />} />
              <Route
                path="/poster-studio"
                element={
                  <RequirePermission permission="perm_generate_posters">
                    <PosterStudioPage />
                  </RequirePermission>
                }
              />
              <Route
                path="/analytics"
                element={
                  <RequirePermission permission="perm_view_analytics">
                    <AnalyticsPage />
                  </RequirePermission>
                }
              />
              <Route
                path="/settings"
                element={
                  <RequirePermission allowOwnerOrAny={['perm_manage_settings', 'perm_manage_team']}>
                    <SettingsPage />
                  </RequirePermission>
                }
              />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

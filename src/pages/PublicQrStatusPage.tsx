import React, { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { BrandLogo } from '../components/ui/BrandLogo';

export function PublicQrStatusPage() {
  const { token } = useParams<{ token: string }>();

  useEffect(() => {
    if (token) {
      window.location.replace(`/q/${encodeURIComponent(token)}`);
    }
  }, [token]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] px-4">
      <div className="w-full max-w-md rounded-xl border border-[#E5E0D5] bg-white p-8 text-center">
        <div className="flex justify-center">
          <BrandLogo />
        </div>
        <p className="mt-5 text-sm text-[#4D5B54]">Redirecting through Namma Stores QR routing…</p>
      </div>
    </div>
  );
}

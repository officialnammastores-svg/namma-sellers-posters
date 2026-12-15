import { MapPin, Store } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BrandLogo } from '../components/ui/BrandLogo';
import { ErrorState, LoadingState } from '../components/ui/States';
import { apiRequest } from '../lib/api';
import type { PublicSellerStorefront } from '../types/domain';

export function PublicStorefrontPage() {
  const { slug } = useParams<{ slug: string }>();
  const [storefront, setStorefront] = useState<PublicSellerStorefront | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!slug) return;
      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<{ storefront: PublicSellerStorefront }>(
          `/api/public/storefront/${encodeURIComponent(slug)}`,
          { requireAuth: false }
        );
        if (active) setStorefront(res.storefront);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'This storefront could not be found.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  return (
    <div className="min-h-screen bg-[#FAF8F3] px-4 py-12">
      <div className="mx-auto max-w-lg">
        <div className="mb-8 flex justify-center">
          <BrandLogo />
        </div>

        {loading && <LoadingState message="Loading storefront…" />}
        {!loading && error && (
          <ErrorState title="Storefront Unavailable" message={error} />
        )}
        {!loading && storefront && (
          <main className="rounded-xl border border-[#E5E0D5] bg-white p-8">
            <div className="flex items-center justify-between gap-4 border-b border-[#EFECE4] pb-5">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#143D2B] text-[#FAF8F3]">
                <Store className="h-5 w-5" />
              </div>
              <span className="font-mono text-xs text-[#5B6862]">
                {storefront.seller_code}
              </span>
            </div>

            <div className="mt-5">
              <p className="text-xs font-medium text-[#143D2B]">{storefront.category_name}</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#17211C]">
                {storefront.shop_name}
              </h1>
              {storefront.shop_name_kn && (
                <p className="mt-1 font-kannada text-lg font-medium text-[#2E4539]">
                  {storefront.shop_name_kn}
                </p>
              )}
            </div>

            <div className="mt-6 flex items-center gap-2 rounded-lg bg-[#FAF8F3] px-4 py-3 text-sm text-[#394741] border border-[#ECE7DC]">
              <MapPin className="h-4 w-4 shrink-0 text-[#143D2B]" />
              <span>
                {storefront.area}, {storefront.city}
              </span>
            </div>

            <p className="mt-6 text-xs leading-relaxed text-[#717F78]">
              Verified partner store on Namma Stores. Private owner contact details and internal
              records are never exposed on public storefront links.
            </p>
          </main>
        )}
      </div>
    </div>
  );
}

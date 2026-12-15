import React, { useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth';

interface BrandLogoProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export function BrandLogo({ variant = 'light', compact = false }: BrandLogoProps) {
  const { brand } = useAuth();
  const [imgIndex, setImgIndex] = useState(0);

  useEffect(() => {
    setImgIndex(0);
  }, [brand.lightLogoUrl, brand.darkLogoUrl, variant]);

  const candidates = [
    variant === 'dark' ? brand.darkLogoUrl || brand.lightLogoUrl : brand.lightLogoUrl || brand.darkLogoUrl,
    '/assets/namma-stores-logo.png',
  ].filter((src): src is string => Boolean(src));

  const activeSrc = candidates[imgIndex] || null;

  if (activeSrc) {
    return (
      <div className="flex items-center gap-2.5 shrink-0">
        <img
          src={activeSrc}
          alt={brand.brandName}
          referrerPolicy="no-referrer"
          onError={() => setImgIndex((i) => i + 1)}
          className={compact ? 'h-8 w-auto max-w-[140px] object-contain' : 'h-10 w-auto max-w-[180px] object-contain'}
        />
      </div>
    );
  }

  // Clean geometric vector emblem fallback when PNG asset is not yet uploaded or placed in public/assets/
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div
        className={`flex items-center justify-center rounded-lg font-bold tracking-tight ${
          variant === 'dark'
            ? 'bg-white text-[#143D2B]'
            : 'bg-[#143D2B] text-[#FAF8F3]'
        } ${compact ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-sm'}`}
        aria-hidden="true"
      >
        NS
      </div>
      <span
        className={`font-semibold tracking-tight whitespace-nowrap ${
          variant === 'dark' ? 'text-white' : 'text-[#143D2B]'
        } ${compact ? 'text-[15px]' : 'text-base'}`}
      >
        {brand.brandName}
      </span>
    </div>
  );
}

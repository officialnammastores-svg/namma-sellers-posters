import { AlertCircle, Inbox } from 'lucide-react';
import React from 'react';
import { Button } from './Button';

export function LoadingState({ message = 'Loading data…' }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-[#E5E0D5] bg-white px-6 py-14 text-center">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#143D2B] border-t-transparent" />
      <p className="mt-3 text-sm text-[#5B6862]">{message}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-[#E5E0D5] bg-white px-6 py-14 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F3F0E8] text-[#4D5B54]">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-[#17211C]">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-[#5B6862]">{description}</p>
      {actionLabel && onAction && (
        <div className="mt-5">
          <Button size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load records',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-[#F0CACA] bg-[#FFFBFB] px-6 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FDF0F0] text-[#991B1B]">
        <AlertCircle className="h-5 w-5" />
      </div>
      <h3 className="mt-3 text-sm font-semibold text-[#7F1D1D]">{title}</h3>
      <p className="mt-1 max-w-lg text-xs leading-relaxed text-[#991B1B]">{message}</p>
      {onRetry && (
        <div className="mt-4">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}

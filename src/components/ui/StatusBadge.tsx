import React from 'react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'primary';

const TONE_MAP: Record<StatusTone, string> = {
  success: 'text-[#15623B] bg-[#ECF7F0] border-[#CFE8D7]',
  warning: 'text-[#92400E] bg-[#FEF7E6] border-[#F4DFB0]',
  danger: 'text-[#991B1B] bg-[#FDF0F0] border-[#F3CACA]',
  primary: 'text-[#143D2B] bg-[#EDF2EF] border-[#CEDAD3]',
  neutral: 'text-[#4D5B54] bg-[#F3F0E8] border-[#E2DDD2]',
};

export function StatusBadge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: StatusTone;
}) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_MAP[tone]}`}
    >
      {label}
    </span>
  );
}

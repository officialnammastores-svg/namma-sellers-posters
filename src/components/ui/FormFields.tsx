import React from 'react';

interface FieldProps {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}

export function Field({ label, required, hint, error, children }: FieldProps) {
  return (
    <label className="block space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#313E38]">
          {label}
          {required && <span className="ml-0.5 text-[#B91C1C]">*</span>}
        </span>
        {hint && <span className="text-xs text-[#717F78]">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
    </label>
  );
}

const INPUT_BASE =
  'w-full rounded-lg border border-[#DDD7CB] bg-white px-3 text-sm text-[#17211C] placeholder:text-[#8E9993] transition-colors focus:border-[#143D2B] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15 disabled:bg-[#F3F0E8] disabled:text-[#717F78]';

export function Input({
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`h-9 ${INPUT_BASE} ${className}`} {...props} />;
}

export function Select({
  className = '',
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`h-9 ${INPUT_BASE} pr-8 ${className}`} {...props}>
      {children}
    </select>
  );
}

export function Textarea({
  className = '',
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`py-2 min-h-[84px] ${INPUT_BASE} ${className}`} {...props} />;
}

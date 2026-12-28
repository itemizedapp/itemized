import React from "react";

export interface BulkFieldRowProps {
  isBulk: boolean;
  label?: React.ReactNode;
  labelRight?: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  checkboxAriaLabel: string;
  disabled?: boolean;
  alignTop?: boolean;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const BulkFieldRow: React.FC<BulkFieldRowProps> = ({
  isBulk,
  label,
  labelRight,
  checked,
  onCheckedChange,
  checkboxAriaLabel,
  disabled = false,
  alignTop = false,
  hint,
  className = "",
  children,
}) => {
  const hasLabelRow = label !== undefined || labelRight !== undefined;

  if (!isBulk) {
    return (
      <div className={`block min-w-0 text-xs text-slate-600 dark:text-slate-400 ${className}`}>
        {hasLabelRow && (
          <div className="mb-1 flex items-center justify-between gap-1">
            <span>{label}</span>
            {labelRight}
          </div>
        )}
        {children}
        {hint && <div className="mt-1">{hint}</div>}
      </div>
    );
  }

  return (
    <div className={`block min-w-0 text-xs text-slate-600 dark:text-slate-400 ${className}`}>
      {hasLabelRow && (
        <div className="mb-1 flex items-center justify-between gap-1 pl-6">
          <span>{label}</span>
          {labelRight}
        </div>
      )}
      <div className={`flex gap-2 ${alignTop ? "items-start" : "items-center"}`}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-label={checkboxAriaLabel}
          onChange={(e) => onCheckedChange(e.target.checked)}
          className={`h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 ${
            alignTop ? "mt-2.5" : ""
          }`}
        />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {hint && <div className="mt-1 pl-6">{hint}</div>}
    </div>
  );
};

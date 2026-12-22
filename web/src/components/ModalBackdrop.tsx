import React, { useRef } from "react";

interface ModalBackdropProps {
  onClose: () => void;
  ariaLabel: string;
  className?: string;
  zIndexClassName?: string;
  children: React.ReactNode;
}

export const ModalBackdrop: React.FC<ModalBackdropProps> = ({
  onClose,
  ariaLabel,
  className = "",
  zIndexClassName = "z-50",
  children,
}) => {
  const mouseDownInsideRef = useRef(false);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    mouseDownInsideRef.current = e.target !== e.currentTarget;
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mouseDownInsideRef.current) {
      mouseDownInsideRef.current = false;
      return;
    }
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      className={`fixed inset-0 ${zIndexClassName} bg-slate-950/50 dark:bg-black/70 ${className}`.trim()}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
    >
      {children}
    </div>
  );
};

export interface ModalSheetProps {
  onClose: () => void;
  ariaLabel: string;
  zIndexClassName?: string;
  maxWidthClassName?: string;
  surface?: "slate-950" | "slate-900";
  padded?: boolean;
  maxHeight?: boolean;
  testId?: string;
  panelClassName?: string;
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
  children: React.ReactNode;
}

export const ModalSheet: React.FC<ModalSheetProps> = ({
  onClose,
  ariaLabel,
  zIndexClassName,
  maxWidthClassName = "max-w-2xl",
  surface = "slate-950",
  padded = false,
  maxHeight = !padded,
  testId,
  panelClassName = "",
  onSubmit,
  children,
}) => {
  const surfaceClass = surface === "slate-900" ? "dark:bg-slate-900" : "dark:bg-slate-950";
  const panelClass = padded
    ? [
        "w-full",
        maxWidthClassName,
        "rounded-t-2xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800",
        surfaceClass,
        "sm:rounded-2xl sm:pb-5",
        panelClassName,
      ]
        .filter(Boolean)
        .join(" ")
    : [
        "flex",
        maxHeight ? "max-h-[92dvh]" : "",
        "w-full",
        maxWidthClassName,
        "flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl dark:border-slate-800",
        surfaceClass,
        "sm:rounded-2xl sm:pb-0",
        panelClassName,
      ]
        .filter(Boolean)
        .join(" ");

  return (
    <ModalBackdrop
      onClose={onClose}
      ariaLabel={ariaLabel}
      zIndexClassName={zIndexClassName}
      className="flex items-end justify-center sm:items-center sm:p-4"
    >
      {onSubmit ? (
        <form onSubmit={onSubmit} data-testid={testId} className={panelClass}>
          {children}
        </form>
      ) : (
        <div data-testid={testId} className={panelClass}>
          {children}
        </div>
      )}
    </ModalBackdrop>
  );
};

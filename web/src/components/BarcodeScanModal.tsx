import React from "react";
import { X } from "lucide-react";
import { BarcodeScanner } from "./BarcodeScanner";
import { ModalBackdrop } from "./ModalBackdrop";

interface BarcodeScanModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  allowQrCodes?: boolean;
  defaultCameraEnabled?: boolean;
  onCapture: (code: string) => void;
  onClose: () => void;
}

export const BarcodeScanModal: React.FC<BarcodeScanModalProps> = ({
  open,
  title = "Scan Barcode",
  subtitle,
  allowQrCodes = true,
  defaultCameraEnabled = false,
  onCapture,
  onClose,
}) => {
  if (!open) return null;

  return (
    <ModalBackdrop
      onClose={onClose}
      ariaLabel={title}
      className="flex items-end justify-center sm:items-center"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close barcode scanner"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <BarcodeScanner
            active={open}
            allowQrCodes={allowQrCodes}
            defaultCameraEnabled={defaultCameraEnabled}
            placeholder="Scan or enter barcode..."
            onScan={(code) => {
              onCapture(code);
              onClose();
            }}
          />
        </div>
      </div>
    </ModalBackdrop>
  );
};

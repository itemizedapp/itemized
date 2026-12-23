import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { BarcodeScanner, type ScanSource } from "./BarcodeScanner";
import { ModalSheet } from "./ModalBackdrop";

const MODAL_CAPTURE_HOLD_MS = 220;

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
  title,
  subtitle,
  allowQrCodes = true,
  defaultCameraEnabled = false,
  onCapture,
  onClose,
}) => {
  const { t } = useTranslation();
  const resolvedTitle = title ?? t("scanner.modal.defaultTitle");
  const [decodeLocked, setDecodeLocked] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const lastSourceRef = useRef<ScanSource>("manual");

  const clearPendingClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      clearPendingClose();
      setDecodeLocked(false);
    }
    return () => {
      clearPendingClose();
    };
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    clearPendingClose();
    setDecodeLocked(false);
    onClose();
  };

  return (
    <ModalSheet onClose={handleClose} ariaLabel={resolvedTitle}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
              {resolvedTitle}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t("scanner.modal.closeAria")}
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
            decodeLocked={decodeLocked}
            placeholder={t("scanner.modal.placeholder")}
            onScanCapture={({ source }) => {
              lastSourceRef.current = source;
              if (source === "camera") {
                setDecodeLocked(true);
              }
            }}
            onScan={(code) => {
              if (lastSourceRef.current === "camera") {
                clearPendingClose();
                setDecodeLocked(true);
                closeTimerRef.current = window.setTimeout(() => {
                  closeTimerRef.current = null;
                  setDecodeLocked(false);
                  onCapture(code);
                  onClose();
                }, MODAL_CAPTURE_HOLD_MS);
                return;
              }
              onCapture(code);
              onClose();
            }}
          />
        </div>
    </ModalSheet>
  );
};

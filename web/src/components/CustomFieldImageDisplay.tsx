import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { EyeOff, Lock, X } from "lucide-react";
import { CategoryCustomField, customFieldImageUrl } from "../api";

interface ImageLightboxProps {
  url: string;
  alt: string;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ url, alt, onClose }) => {
  const { t } = useTranslation();
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      data-testid="image-lightbox"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
    >
      <div className="relative max-h-full max-w-full" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label={t("customFields.closeImageAria")}
          onClick={onClose}
          className="absolute right-2 top-2 z-10 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
        >
          <X className="h-4 w-4" />
        </button>
        <img
          src={url}
          alt={alt}
          className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
        />
      </div>
    </div>
  );
};

interface CustomFieldImageValueProps {
  field: CategoryCustomField;
  value?: string;
  revealed: boolean;
  revealing?: boolean;
  onReveal?: () => void;
  onHide?: () => void;
  testIdPrefix?: string;
  thumbnailClassName?: string;
}

/**
 * Displays an `image` custom field value. Non-sensitive values render a
 * clickable thumbnail that opens a zoom lightbox. Sensitive values render a
 * frosted placeholder with no image request until revealed.
 */
export const CustomFieldImageValue: React.FC<CustomFieldImageValueProps> = ({
  field,
  value,
  revealed,
  revealing = false,
  onReveal,
  onHide,
  testIdPrefix,
  thumbnailClassName = "h-16 w-16",
}) => {
  const { t } = useTranslation();
  const [lightboxOpen, setLightboxOpen] = useState(false);

  if (!field.sensitive) {
    if (!value) return null;
    const url = customFieldImageUrl(value);
    return (
      <>
        <button
          type="button"
          aria-label={t("customFields.zoomAria", { name: field.name })}
          data-testid={testIdPrefix ? `${testIdPrefix}-thumb` : undefined}
          onClick={() => setLightboxOpen(true)}
          className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-slate-100 transition hover:ring-2 hover:ring-indigo-400 dark:border-slate-700 dark:bg-slate-800"
        >
          <img src={url} alt={field.name} className={`${thumbnailClassName} object-cover`} />
        </button>
        {lightboxOpen && (
          <ImageLightbox url={url} alt={field.name} onClose={() => setLightboxOpen(false)} />
        )}
      </>
    );
  }

  if (!revealed) {
    return (
      <button
        type="button"
        disabled={revealing}
        aria-label={t("customFields.revealAria", { label: field.name })}
        data-testid={testIdPrefix ? `${testIdPrefix}-placeholder` : undefined}
        onClick={() => onReveal?.()}
        className="relative inline-flex h-16 w-24 items-center justify-center overflow-hidden rounded-lg border border-slate-300 bg-gradient-to-br from-slate-200 via-slate-300 to-slate-200 text-[11px] font-semibold text-slate-700 backdrop-blur-md disabled:opacity-50 dark:border-slate-700 dark:from-slate-700 dark:via-slate-800 dark:to-slate-700 dark:text-slate-200"
      >
        <span className="inline-flex items-center gap-1">
          <Lock className="h-3.5 w-3.5" />
          {revealing ? t("customFields.revealing") : t("customFields.reveal")}
        </span>
      </button>
    );
  }

  if (!value) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
        <Lock className="h-3 w-3" /> {t("customFields.revealed")}
      </span>
    );
  }

  const url = customFieldImageUrl(value);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        aria-label={t("customFields.zoomAria", { name: field.name })}
        data-testid={testIdPrefix ? `${testIdPrefix}-thumb` : undefined}
        onClick={() => setLightboxOpen(true)}
        className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-slate-100 transition hover:ring-2 hover:ring-indigo-400 dark:border-slate-700 dark:bg-slate-800"
      >
        <img
          src={url}
          alt={field.name}
          className={`${thumbnailClassName} object-cover`}
          onError={(e) => {
            // Avoid a broken-image icon if the browser retries after Hide.
            e.currentTarget.style.visibility = "hidden";
          }}
        />
      </button>
      {onHide && (
        <button
          type="button"
          aria-label={t("customFields.hideAria", { label: field.name })}
          title={t("customFields.hideAria", { label: field.name })}
          onClick={() => {
            setLightboxOpen(false);
            onHide();
          }}
          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <EyeOff className="h-3 w-3" />
          <span>{t("customFields.hide")}</span>
        </button>
      )}
      {lightboxOpen && (
        <ImageLightbox url={url} alt={field.name} onClose={() => setLightboxOpen(false)} />
      )}
    </span>
  );
};


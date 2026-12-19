import React, { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, EyeOff, Lock, Upload } from "lucide-react";
import {
  apiFetch,
  AuthStatus,
  CategoryCustomField,
  customFieldImageUrl,
  CustomFieldsMap,
  CustomFieldType,
  CustomFieldValue,
  uploadCustomFieldImage,
} from "../api";
import { downscaleImage } from "../utils/imageResize";

export type CustomFieldDraftMap = Record<string, string>;

export function formatCustomFieldTypeLabel(fieldType: CustomFieldType): string {
  switch (fieldType) {
    case "boolean":
      return "Yes/No";
    case "number":
      return "Number";
    case "image":
      return "Image";
    default:
      return "Text";
  }
}

export function validateRequiredCustomFieldsDraft(
  fields: CategoryCustomField[],
  draft: CustomFieldDraftMap,
  opts?: {
    enforceRequired?: boolean;
    dirtyKeys?: Set<string>;
    existingSensitiveSet?: string[];
    inheritedValues?: CustomFieldsMap;
    inheritedSensitiveSet?: string[];
  }
): string | null {
  if (opts?.enforceRequired === false) return null;
  for (const f of fields) {
    if (!f.required) continue;
    if (
      opts?.inheritedValues?.[f.key] !== undefined ||
      opts?.inheritedSensitiveSet?.includes(f.key)
    ) {
      continue;
    }
    if (
      f.sensitive &&
      opts?.existingSensitiveSet?.includes(f.key) &&
      !opts?.dirtyKeys?.has(f.key)
    ) {
      continue;
    }
    const raw = draft[f.key] ?? "";
    const missing = f.field_type === "number" ? raw.trim() === "" : raw === "";
    if (missing) {
      return `${f.name} is required.`;
    }
  }
  return null;
}

export function formatCustomFieldValue(
  field: Pick<CategoryCustomField, "field_type">,
  value: string | number | boolean | undefined
): string {
  if (value === undefined) return "";
  if (field.field_type === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function customFieldsToDraft(
  fields: CategoryCustomField[],
  values?: CustomFieldsMap
): CustomFieldDraftMap {
  const draft: CustomFieldDraftMap = {};
  if (!values) return draft;
  for (const f of fields) {
    const val = values[f.key];
    if (val === undefined) continue;
    if (f.field_type === "boolean") {
      draft[f.key] = val ? "true" : "false";
    } else {
      draft[f.key] = String(val);
    }
  }
  return draft;
}

export function serializeCustomFieldsDraft(
  fields: CategoryCustomField[],
  draft: CustomFieldDraftMap,
  dirtyKeys?: Set<string>
): { payload: Record<string, CustomFieldValue>; error: string | null } {
  const payload: Record<string, CustomFieldValue> = {};
  for (const f of fields) {
    if (dirtyKeys && !dirtyKeys.has(f.key)) continue;
    const raw = draft[f.key];
    if (raw === undefined) continue;
    if (f.field_type === "text") {
      // Preserve leading zeros and exact strings; empty string clears.
      payload[f.key] = raw === "" ? null : raw;
    } else if (f.field_type === "number") {
      const trimmed = raw.trim();
      if (trimmed === "") {
        payload[f.key] = null;
      } else {
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) {
          return { payload: {}, error: `Enter a valid number for ${f.name}.` };
        }
        payload[f.key] = parsed;
      }
    } else if (f.field_type === "boolean") {
      if (raw === "") {
        payload[f.key] = null;
      } else {
        payload[f.key] = raw === "true";
      }
    } else if (f.field_type === "image") {
      payload[f.key] = raw === "" ? null : raw;
    }
  }
  return { payload, error: null };
}

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function formatFileSizeLimit(bytes: number): string {
  if (bytes >= 1_000_000) {
    const mb = bytes / 1_000_000;
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1_000) {
    const kb = bytes / 1_000;
    return `${Number.isInteger(kb) ? kb : kb.toFixed(1)} KB`;
  }
  return `${bytes} bytes`;
}

interface CustomFieldImageInputProps {
  field: CategoryCustomField;
  label: string;
  value: string;
  onChange: (key: string, value: string) => void;
  inheritedImageId?: string;
  inheritedSensitive: boolean;
  masked: boolean;
  sensitiveRevealed: boolean;
  revealingSensitive: boolean;
  onRevealSensitive?: () => void;
  isEffectivelyRequired: boolean;
}

const CustomFieldImageInput: React.FC<CustomFieldImageInputProps> = ({
  field,
  label,
  value,
  onChange,
  inheritedImageId,
  inheritedSensitive,
  masked,
  sensitiveRevealed,
  revealingSensitive,
  onRevealSensitive,
  isEffectivelyRequired,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: status } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });
  const uploadsEnabled = status?.media_uploads_enabled !== false;
  const maxFileSize = status?.media_max_file_size ?? 5_000_000;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setError(null);
    if (!uploadsEnabled) {
      setError("Image uploads are disabled in demo mode.");
      return;
    }
    if (file.type && !ALLOWED_IMAGE_TYPES.has(file.type)) {
      setError("Only JPEG, PNG, and WebP images are supported.");
      return;
    }
    setUploading(true);
    try {
      const resized = await downscaleImage(file, { fallbackName: "custom-field-image" });
      if (resized.size > maxFileSize) {
        setError(`Image is too large (maximum ${formatFileSizeLimit(maxFileSize)}).`);
        return;
      }
      const res = await uploadCustomFieldImage(resized);
      onChange(field.key, res.image.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload image");
    } finally {
      setUploading(false);
    }
  };

  const showValue = value !== "" && !masked;
  const pickerLabel = uploading
    ? "Uploading..."
    : masked || value !== ""
      ? "Replace photo"
      : inheritedImageId || inheritedSensitive
        ? "Override photo"
        : "Upload photo";

  return (
    <div className="space-y-1.5" data-testid={`image-field-${field.key}`}>
      {masked ? (
        <div
          data-testid={`sensitive-image-placeholder-${field.key}`}
          className="relative flex h-24 w-40 items-center justify-center overflow-hidden rounded-lg border border-slate-300 bg-gradient-to-br from-slate-200 via-slate-300 to-slate-200 dark:border-slate-700 dark:from-slate-700 dark:via-slate-800 dark:to-slate-700"
        >
          <div className="absolute inset-0 backdrop-blur-md" aria-hidden="true" />
          <div className="relative flex items-center gap-2 rounded-md bg-white/70 px-2 py-1 text-[11px] font-medium text-slate-700 dark:bg-slate-950/70 dark:text-slate-200">
            <Lock className="h-3.5 w-3.5" aria-label="Sensitive" />
            {onRevealSensitive ? (
              <button
                type="button"
                disabled={revealingSensitive}
                aria-label={`Reveal ${label}`}
                onClick={onRevealSensitive}
                className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline disabled:opacity-50 dark:text-indigo-300"
              >
                <Eye className="h-3 w-3" />
                {revealingSensitive ? "Revealing..." : "Reveal"}
              </button>
            ) : (
              <span>Sensitive image</span>
            )}
          </div>
        </div>
      ) : showValue ? (
        <div className="inline-block">
          <img
            src={customFieldImageUrl(value)}
            alt={`${field.name} preview`}
            data-testid={`image-preview-${field.key}`}
            className="h-24 max-w-[160px] rounded-lg border border-slate-200 object-cover dark:border-slate-700"
          />
        </div>
      ) : null}

      {inheritedImageId && !value && !masked && (
        <div
          data-testid={`inherited-image-${field.key}`}
          className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400"
        >
          <img
            src={customFieldImageUrl(inheritedImageId)}
            alt={`Inherited ${field.name}`}
            className="h-10 w-10 rounded border border-slate-200 object-cover dark:border-slate-700"
          />
          <span>Inherited from product</span>
        </div>
      )}
      {inheritedSensitive && !value && !masked && (
        <div
          data-testid={`inherited-image-${field.key}`}
          className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-slate-100 px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          <Lock className="h-3 w-3" />
          Inherited sensitive image
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900 ${
            !uploadsEnabled || uploading ? "cursor-not-allowed opacity-50" : ""
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          {pickerLabel}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            aria-label={`${label} photo`}
            disabled={!uploadsEnabled || uploading}
            required={isEffectivelyRequired && value === ""}
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
          />
        </label>
        {field.sensitive && showValue && sensitiveRevealed && (
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <Eye className="h-3 w-3" /> Revealed
          </span>
        )}
      </div>

      {!uploadsEnabled && (
        <div
          data-testid={`image-uploads-disabled-${field.key}`}
          className="text-[11px] text-amber-700 dark:text-amber-300"
        >
          Image uploads are disabled in demo mode.
        </div>
      )}
      {error && (
        <div role="alert" className="text-[11px] text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}
    </div>
  );
};

interface SensitiveValueDisplayProps {
  label: string;
  value?: string | number | boolean;
  revealed: boolean;
  revealing?: boolean;
  onReveal: () => void;
  onHide?: () => void;
  fieldType?: CategoryCustomField["field_type"];
  testIdPrefix?: string;
}

export const SensitiveValueDisplay: React.FC<SensitiveValueDisplayProps> = ({
  label,
  value,
  revealed,
  revealing = false,
  onReveal,
  onHide,
  fieldType = "text",
  testIdPrefix,
}) => {
  const displayPlain =
    value !== undefined
      ? fieldType === "boolean"
        ? value
          ? "Yes"
          : "No"
        : String(value)
      : "";

  return (
    <span
      data-testid={testIdPrefix}
      className="inline-flex flex-wrap items-center gap-1 text-xs"
    >
      <span className="font-mono text-slate-800 dark:text-slate-100">
        {revealed && value !== undefined ? displayPlain : "••••"}
      </span>
      {revealed ? (
        onHide ? (
          <button
            type="button"
            aria-label={`Hide ${label}`}
            title={`Hide ${label}`}
            onClick={onHide}
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <EyeOff className="h-3 w-3" />
            <span>Hide</span>
          </button>
        ) : null
      ) : (
        <button
          type="button"
          disabled={revealing}
          aria-label={`Reveal ${label}`}
          title={`Reveal ${label}`}
          onClick={onReveal}
          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
        >
          <Eye className="h-3 w-3" />
          <span>{revealing ? "Revealing..." : "Reveal"}</span>
        </button>
      )}
    </span>
  );
};

interface CustomFieldInputsProps {
  fields: CategoryCustomField[];
  draft: CustomFieldDraftMap;
  dirtyKeys?: Set<string>;
  onChange: (key: string, value: string) => void;
  onClear?: (key: string) => void;
  /** Optional Product defaults shown as placeholders / inherit labels on Variants. */
  inheritedValues?: CustomFieldsMap;
  inheritedSensitiveSet?: string[];
  /** Sensitive keys known to have a stored value on this entity. */
  sensitiveSet?: string[];
  /** Whether sensitive plaintext has been revealed for this form. */
  sensitiveRevealed?: boolean;
  revealingSensitive?: boolean;
  onRevealSensitive?: () => void;
  ariaPrefix?: string;
  enforceRequired?: boolean;
}

export const CustomFieldInputs: React.FC<CustomFieldInputsProps> = ({
  fields,
  draft,
  dirtyKeys,
  onChange,
  onClear,
  inheritedValues,
  inheritedSensitiveSet,
  sensitiveSet,
  sensitiveRevealed = false,
  revealingSensitive = false,
  onRevealSensitive,
  ariaPrefix = "",
  enforceRequired = true,
}) => {
  const [replacingKeys, setReplacingKeys] = useState<Set<string>>(() => new Set());

  if (fields.length === 0) return null;

  const isReplacing = (key: string) => replacingKeys.has(key);
  const startReplace = (key: string) => {
    setReplacingKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      {fields.map((f) => {
        const label = ariaPrefix ? `${ariaPrefix} ${f.name}` : f.name;
        const isPopulatedSensitive =
          f.sensitive && Boolean(sensitiveSet?.includes(f.key));
        const isTouched = Boolean(dirtyKeys?.has(f.key));
        const maskLocked =
          isPopulatedSensitive && !sensitiveRevealed && !isReplacing(f.key) && !isTouched;

        const hasInherited =
          inheritedValues !== undefined &&
          inheritedValues[f.key] !== undefined;
        const inheritedIsSensitive = Boolean(
          f.sensitive && inheritedSensitiveSet?.includes(f.key)
        );
        const inheritedLabel = inheritedIsSensitive
          ? "••••"
          : hasInherited
            ? formatCustomFieldValue(f, inheritedValues?.[f.key])
            : "";
        const val = draft[f.key] ?? "";
        const isEffectivelyRequired =
          enforceRequired &&
          Boolean(f.required) &&
          !hasInherited &&
          !inheritedIsSensitive;
        const canClear =
          Boolean(onClear) &&
          !isEffectivelyRequired &&
          (val !== "" || (isPopulatedSensitive && !isTouched));

        return (
          <div key={f.key} className="block text-xs text-slate-600 dark:text-slate-400">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                <span>
                  {f.name}
                  {isEffectivelyRequired && (
                    <span className="ml-0.5 text-rose-500" aria-hidden="true">*</span>
                  )}
                </span>
                {f.sensitive && (
                  <Lock className="h-3 w-3 text-slate-400 dark:text-slate-500" aria-label="Sensitive" />
                )}
              </span>
              <span className="inline-flex items-center gap-2">
                {canClear && onClear && (
                  <button
                    type="button"
                    aria-label={inheritedValues ? `Clear override for ${f.name}` : `Clear ${f.name}`}
                    onClick={() => {
                      setReplacingKeys((prev) => {
                        const next = new Set(prev);
                        next.delete(f.key);
                        return next;
                      });
                      onClear(f.key);
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    {inheritedValues ? "Inherit" : "Clear"}
                  </button>
                )}
              </span>
            </div>

            {f.field_type === "image" ? (
              <CustomFieldImageInput
                field={f}
                label={label}
                value={val}
                onChange={onChange}
                inheritedImageId={
                  typeof inheritedValues?.[f.key] === "string"
                    ? String(inheritedValues[f.key])
                    : undefined
                }
                inheritedSensitive={inheritedIsSensitive}
                masked={maskLocked}
                sensitiveRevealed={sensitiveRevealed}
                revealingSensitive={revealingSensitive}
                onRevealSensitive={onRevealSensitive}
                isEffectivelyRequired={isEffectivelyRequired}
              />
            ) : maskLocked ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                <span className="font-mono text-sm text-slate-700 dark:text-slate-300">••••</span>
                <div className="flex items-center gap-2">
                  {onRevealSensitive && (
                    <button
                      type="button"
                      disabled={revealingSensitive}
                      aria-label={`Reveal ${f.name}`}
                      onClick={onRevealSensitive}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
                    >
                      <Eye className="h-3 w-3" />
                      {revealingSensitive ? "Revealing..." : "Reveal"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => startReplace(f.key)}
                    className="rounded px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Replace
                  </button>
                </div>
              </div>
            ) : f.field_type === "boolean" ? (
              <select
                aria-label={label}
                required={isEffectivelyRequired}
                value={val}
                onChange={(e) => onChange(f.key, e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">
                  {inheritedLabel
                    ? `Inherit (${inheritedLabel})`
                    : isEffectivelyRequired
                      ? "Select Yes or No"
                      : "Not set"}
                </option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            ) : f.field_type === "number" ? (
              <input
                type="number"
                step="any"
                aria-label={label}
                required={isEffectivelyRequired}
                value={val}
                onChange={(e) => onChange(f.key, e.target.value)}
                placeholder={
                  inheritedLabel
                    ? `Inherit (${inheritedLabel})`
                    : isEffectivelyRequired
                      ? "Required"
                      : "Optional"
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
              />
            ) : (
              <input
                type="text"
                aria-label={label}
                required={isEffectivelyRequired}
                value={val}
                onChange={(e) => onChange(f.key, e.target.value)}
                placeholder={
                  inheritedLabel
                    ? `Inherit (${inheritedLabel})`
                    : isEffectivelyRequired
                      ? "Required"
                      : "Optional"
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

import React, { useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { CategoryCustomField, CustomFieldsMap, CustomFieldType, CustomFieldValue } from "../api";

export type CustomFieldDraftMap = Record<string, string>;

export function formatCustomFieldTypeLabel(fieldType: CustomFieldType): string {
  switch (fieldType) {
    case "boolean":
      return "Yes/No";
    case "number":
      return "Number";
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
    }
  }
  return { payload, error: null };
}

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

            {maskLocked ? (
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

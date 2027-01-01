import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight } from "lucide-react";
import { OptionalNumberInput } from "./NumberInput";
import {
  formatCanonicalNumericStringForLocale,
  formatDecimalNumber,
  parseDecimalString,
} from "../utils/numberFormat";

export type MeasurementType = "" | "volume" | "weight" | "length" | "count";

export interface MeasurementDraft {
  type: MeasurementType;
  value: string;
  unit: string;
}

export interface HasMeasurement {
  volume_value: number | null;
  volume_unit: string | null;
  weight_value: number | null;
  weight_unit: string | null;
  length_value: number | null;
  length_unit: string | null;
  count_value: number | null;
  count_unit: string | null;
}

export const EMPTY_MEASUREMENT: MeasurementDraft = { type: "", value: "", unit: "" };

export const MEASUREMENT_UNITS: Record<Exclude<MeasurementType, "">, string[]> = {
  volume: ["ml", "l", "tsp", "tbsp", "fl_oz", "cup", "pt", "qt", "gal"],
  weight: ["mg", "g", "kg", "oz", "lb", "t", "short_ton"],
  length: ["mm", "cm", "m", "km", "in", "ft", "yd", "mi"],
  count: ["ct"],
};

export function measurementFromEntity(entity: HasMeasurement): MeasurementDraft {
  if (entity.volume_value != null && entity.volume_unit) {
    return { type: "volume", value: String(entity.volume_value), unit: entity.volume_unit };
  }
  if (entity.weight_value != null && entity.weight_unit) {
    return { type: "weight", value: String(entity.weight_value), unit: entity.weight_unit };
  }
  if (entity.length_value != null && entity.length_unit) {
    return { type: "length", value: String(entity.length_value), unit: entity.length_unit };
  }
  if (entity.count_value != null && entity.count_unit) {
    return { type: "count", value: String(entity.count_value), unit: entity.count_unit };
  }
  // Unit-only defaults (value == null with a unit) used by variable-measurement products.
  if (entity.volume_unit) return { type: "volume", value: "", unit: entity.volume_unit };
  if (entity.weight_unit) return { type: "weight", value: "", unit: entity.weight_unit };
  if (entity.length_unit) return { type: "length", value: "", unit: entity.length_unit };
  if (entity.count_unit) return { type: "count", value: "", unit: entity.count_unit };
  return { ...EMPTY_MEASUREMENT };
}

export function hasPositiveMeasurement(draft: MeasurementDraft | null | undefined): boolean {
  if (!draft || !draft.type || !draft.unit) return false;
  const parsed = parseDecimalString(draft.value);
  return parsed !== null && Number.isFinite(parsed) && parsed > 0;
}

export function productDefaultUnitDraft(
  entity: HasMeasurement | null | undefined
): MeasurementDraft {
  if (!entity) return { ...EMPTY_MEASUREMENT };
  const d = measurementFromEntity(entity);
  if (d.type && d.unit) {
    return { type: d.type, value: "", unit: d.unit };
  }
  return { ...EMPTY_MEASUREMENT };
}

export function resolveItemMeasurementDraft(
  product: HasMeasurement | null | undefined,
  variant?: HasMeasurement | null
): MeasurementDraft {
  if (variant) {
    const variantDraft = measurementFromEntity(variant);
    if (hasPositiveMeasurement(variantDraft)) {
      return variantDraft;
    }
  }
  return product ? measurementFromEntity(product) : { ...EMPTY_MEASUREMENT };
}

export function measurementFromLLM(
  value?: number | null,
  unitType?: string | null,
  unit?: string | null
): MeasurementDraft {
  if (value == null || !unitType || !unit) return { ...EMPTY_MEASUREMENT };
  if (unitType !== "volume" && unitType !== "weight" && unitType !== "length" && unitType !== "count") {
    return { ...EMPTY_MEASUREMENT };
  }
  if (!MEASUREMENT_UNITS[unitType].includes(unit)) {
    return { ...EMPTY_MEASUREMENT };
  }
  return { type: unitType, value: String(value), unit };
}

export interface MeasurementPayloadOptions {
  allowUnitOnly?: boolean;
}

export function measurementToPayload(
  draft: MeasurementDraft,
  options?: boolean | MeasurementPayloadOptions
) {
  const allowUnitOnly =
    typeof options === "boolean" ? options : Boolean(options?.allowUnitOnly);
  const validNum = parseDecimalString(draft.value);
  const includeUnit = Boolean(draft.type && draft.unit) && (validNum != null || allowUnitOnly);
  const includeValue = includeUnit && validNum != null;
  return {
    volume_value: draft.type === "volume" && includeValue ? validNum : null,
    volume_unit: draft.type === "volume" && includeUnit ? draft.unit : null,
    weight_value: draft.type === "weight" && includeValue ? validNum : null,
    weight_unit: draft.type === "weight" && includeUnit ? draft.unit : null,
    length_value: draft.type === "length" && includeValue ? validNum : null,
    length_unit: draft.type === "length" && includeUnit ? draft.unit : null,
    count_value: draft.type === "count" && includeValue ? validNum : null,
    count_unit: draft.type === "count" && includeUnit ? draft.unit : null,
  };
}

export function measurementToVariantWorkflowPayload(draft: MeasurementDraft) {
  const p = measurementToPayload(draft);
  return {
    variant_volume_value: p.volume_value,
    variant_volume_unit: p.volume_unit,
    variant_weight_value: p.weight_value,
    variant_weight_unit: p.weight_unit,
    variant_length_value: p.length_value,
    variant_length_unit: p.length_unit,
    variant_count_value: p.count_value,
    variant_count_unit: p.count_unit,
  };
}

export function formatMeasurement(
  entity: HasMeasurement | MeasurementDraft,
  locale?: string
): string | null {
  if ("type" in entity) {
    const trimmed = entity.value.trim();
    if (!entity.type || trimmed === "" || !entity.unit) return null;
    const parsed = parseDecimalString(trimmed);
    const formatted =
      parsed !== null
        ? formatDecimalNumber(parsed, { locale, maximumFractionDigits: 4 })
        : formatCanonicalNumericStringForLocale(trimmed, locale);
    return `${formatted} ${entity.unit}`;
  }
  if (entity.volume_value != null && entity.volume_unit) {
    return `${formatDecimalNumber(entity.volume_value, { locale, maximumFractionDigits: 4 })} ${entity.volume_unit}`;
  }
  if (entity.weight_value != null && entity.weight_unit) {
    return `${formatDecimalNumber(entity.weight_value, { locale, maximumFractionDigits: 4 })} ${entity.weight_unit}`;
  }
  if (entity.length_value != null && entity.length_unit) {
    return `${formatDecimalNumber(entity.length_value, { locale, maximumFractionDigits: 4 })} ${entity.length_unit}`;
  }
  if (entity.count_value != null && entity.count_unit) {
    return `${formatDecimalNumber(entity.count_value, { locale, maximumFractionDigits: 4 })} ${entity.count_unit}`;
  }
  return null;
}

interface MeasurementFieldsProps {
  value: MeasurementDraft;
  onChange: (next: MeasurementDraft) => void;
  label?: string;
  ariaPrefix?: string;
  defaultOpen?: boolean;
  allowUnitOnly?: boolean;
}

export const MeasurementFields: React.FC<MeasurementFieldsProps> = ({
  value,
  onChange,
  label,
  ariaPrefix,
  defaultOpen = false,
  allowUnitOnly = false,
}) => {
  const { t } = useTranslation();
  const resolvedLabel = label ?? t("measurement.labelOptional");
  const resolvedAriaPrefix = ariaPrefix ?? t("measurement.ariaPrefix");
  const [open, setOpen] = useState(defaultOpen);
  const summary = allowUnitOnly
    ? value.type && value.unit
      ? value.value.trim() !== ""
        ? formatMeasurement(value)
        : value.unit
      : null
    : formatMeasurement(value);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-950/40">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between text-left text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
      >
        <span className="flex items-center gap-1.5">
          {open ? <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />}
          <span>{resolvedLabel}</span>
        </span>
        {summary && (
          <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-normal text-indigo-800 dark:bg-slate-800 dark:text-indigo-300">
            {summary}
          </span>
        )}
      </button>

      {open && (
        <div className={`mt-2.5 grid gap-2 ${allowUnitOnly ? "grid-cols-2" : "grid-cols-3"}`}>
          <select
            aria-label={t("measurement.typeAria", { prefix: resolvedAriaPrefix })}
            value={value.type}
            onChange={(e) => {
              const nextType = e.target.value as MeasurementType;
              if (!nextType) {
                onChange({ ...EMPTY_MEASUREMENT });
              } else {
                const allowed = MEASUREMENT_UNITS[nextType];
                const nextUnit = allowed.includes(value.unit) ? value.unit : allowed[0];
                onChange({ type: nextType, value: allowUnitOnly ? "" : value.value, unit: nextUnit });
              }
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          >
            <option value="">{t("common.none")}</option>
            <option value="volume">{t("measurement.types.volume")}</option>
            <option value="weight">{t("measurement.types.weight")}</option>
            <option value="length">{t("measurement.types.length")}</option>
            <option value="count">{t("measurement.types.count")}</option>
          </select>

          {!allowUnitOnly && (
            <OptionalNumberInput
              allowDecimal
              disabled={!value.type}
              value={value.value}
              onChange={(val) => onChange({ ...value, value: val })}
              placeholder={t("measurement.valuePlaceholder")}
              aria-label={t("measurement.valueAria", { prefix: resolvedAriaPrefix })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          )}

          <select
            disabled={!value.type}
            aria-label={t("measurement.unitAria", { prefix: resolvedAriaPrefix })}
            value={value.unit}
            onChange={(e) => onChange({ ...value, unit: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          >
            <option value="">{allowUnitOnly ? t("measurement.defaultUnit") : t("measurement.unit")}</option>
            {value.type &&
              MEASUREMENT_UNITS[value.type].map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
          </select>
        </div>
      )}
    </div>
  );
};

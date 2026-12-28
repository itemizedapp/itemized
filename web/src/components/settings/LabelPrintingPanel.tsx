import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  GripVertical,
  HelpCircle,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import {
  AnchorPosition,
  apiFetch,
  AppSettings,
  LabelPrintMode,
  LabelTemplate,
  LabelTemplateField,
  LabelTemplateSpec,
  openPDFForPrint,
  PrinterDriver,
  PrinterMediaType,
  PrinterRecord,
  PrinterRotation,
  PrintersResponse,
  TextAlign,
} from "../../api";
import { useHelp } from "../HelpContext";
import { withBase } from "../../basePath";
import { arrayMove, usePointerSortable } from "../../hooks/usePointerSortable";
import { formatDecimalNumber } from "../../utils/numberFormat";
import { CARD_CLASS, INLINE_INPUT_CLASS, LEARN_MORE_CLASS, SettingsFeedbackProps } from "./styles";

interface LabelPreset {
  id: string;
  label: string;
  widthMM: number;
  heightMM: number;
  mediaType: PrinterMediaType;
  dpi?: number;
}

const LABEL_PRESETS: LabelPreset[] = [
  { id: "2.25x1.25", label: '2.25" × 1.25" (57.15 × 31.75 mm)', widthMM: 57.15, heightMM: 31.75, mediaType: "die_cut" },
  { id: "2x1", label: '2" × 1" (50.8 × 25.4 mm)', widthMM: 50.8, heightMM: 25.4, mediaType: "die_cut" },
  { id: "dk1209", label: "Brother DK-1209 (62 × 29 mm)", widthMM: 62, heightMM: 29, mediaType: "die_cut", dpi: 300 },
  { id: "dk2205", label: "Brother DK-2205 (62 × 40 mm continuous)", widthMM: 62, heightMM: 40, mediaType: "continuous", dpi: 300 },
  { id: "40x30", label: "40 × 30 mm (Small thermal)", widthMM: 40, heightMM: 30, mediaType: "die_cut" },
  { id: "40x40", label: "40 × 40 mm (Square)", widthMM: 40, heightMM: 40, mediaType: "die_cut" },
  { id: "4x2", label: '4" × 2" (101.6 × 50.8 mm)', widthMM: 101.6, heightMM: 50.8, mediaType: "die_cut" },
];

// Ordered by expected self-hosted network popularity, putting model first and Browser Print last.
const DRIVER_OPTIONS: {
  value: PrinterDriver;
  defaultDPI: number;
  kind: "ipp" | "tcp" | "browser";
  supportsMediaType: boolean;
}[] = [
  { value: "brother_ql_tcp", defaultDPI: 300, kind: "tcp", supportsMediaType: true },
  { value: "ipp_pdf", defaultDPI: 300, kind: "ipp", supportsMediaType: false },
  { value: "raw_tcp_zpl", defaultDPI: 203, kind: "tcp", supportsMediaType: false },
  { value: "ipp_zpl", defaultDPI: 300, kind: "ipp", supportsMediaType: false },
  { value: "tspl_tcp", defaultDPI: 203, kind: "tcp", supportsMediaType: true },
  { value: "browser_pdf", defaultDPI: 300, kind: "browser", supportsMediaType: false },
];

const ANCHOR_POSITIONS: AnchorPosition[] = [
  "top_left",
  "top_center",
  "top_right",
  "middle_left",
  "middle_center",
  "middle_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
];

const ALL_FIELDS: LabelTemplateField["field"][] = [
  "product_name",
  "item_name",
  "due_date",
  "purchased_date",
  "location_name",
  "parent_location_name",
  "category_name",
  "freezer_badge",
  "barcode_text",
  "custom_text",
];

const DEFAULT_FALLBACK_SPEC: LabelTemplateSpec = {
  version: 1,
  padding_mm: 2,
  qr: { enabled: true, position: "middle_left", size: "sm" },
  fields: [
    { field: "product_name", enabled: true, position: "middle_right", align: "left", size: "md", bold: true, max_lines: 3, icon: "none" },
    { field: "item_name", enabled: true, position: "middle_right", align: "left", size: "sm", bold: false, max_lines: 2, icon: "none" },
    { field: "due_date", enabled: true, position: "middle_right", align: "left", size: "sm", bold: false, max_lines: 1, icon: "hourglass", date_format: "2006-01-02" },
  ],
};

const ROTATION_OPTIONS: PrinterRotation[] = [0, 90, 180, 270];

function normalizeRotation(value?: number): PrinterRotation {
  if (value === 90 || value === 180 || value === 270) return value;
  return 0;
}

function driverKind(driver: PrinterDriver): "ipp" | "tcp" | "browser" {
  return DRIVER_OPTIONS.find((d) => d.value === driver)?.kind ?? "ipp";
}

function defaultDPIForDriver(driver: PrinterDriver): number {
  return DRIVER_OPTIONS.find((d) => d.value === driver)?.defaultDPI ?? 300;
}

function driverSupportsMediaType(driver: PrinterDriver): boolean {
  return DRIVER_OPTIONS.find((d) => d.value === driver)?.supportsMediaType ?? false;
}

function defaultAlignForCell(pos: AnchorPosition): TextAlign {
  if (pos.endsWith("_right")) return "right";
  if (pos.endsWith("_center")) return "center";
  return "left";
}

function parseTemplateSpec(raw?: string): LabelTemplateSpec {
  if (!raw) return DEFAULT_FALLBACK_SPEC;
  try {
    const parsed = JSON.parse(raw) as Partial<LabelTemplateSpec>;
    if (parsed && Array.isArray(parsed.fields)) {
      return {
        version: parsed.version || 1,
        padding_mm: typeof parsed.padding_mm === "number" ? parsed.padding_mm : 2,
        qr: {
          enabled: parsed.qr?.enabled ?? true,
          position: parsed.qr?.position || "middle_left",
          size: parsed.qr?.size || "md",
        },
        fields: parsed.fields.map((f) => ({
          ...f,
          position: f.position || "top_right",
          align: f.align || "left",
        })),
      };
    }
  } catch {
    // Fallback to default spec.
  }
  return DEFAULT_FALLBACK_SPEC;
}

const AlignPicker: React.FC<{
  label: string;
  value: TextAlign;
  onChange: (align: TextAlign) => void;
}> = ({ label, value, onChange }) => {
  const { t } = useTranslation();
  const opts: { val: TextAlign; icon: React.ReactNode; title: string }[] = [
    { val: "left", icon: <AlignLeft className="h-3.5 w-3.5" />, title: t("settings.printing.alignLeft") },
    { val: "center", icon: <AlignCenter className="h-3.5 w-3.5" />, title: t("settings.printing.alignCenter") },
    { val: "right", icon: <AlignRight className="h-3.5 w-3.5" />, title: t("settings.printing.alignRight") },
  ];
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
    >
      {opts.map((opt) => (
        <button
          key={opt.val}
          type="button"
          title={opt.title}
          aria-label={t("settings.printing.alignOptionAria", {
            label,
            align: t(`settings.printing.alignValue.${opt.val}`),
          })}
          aria-pressed={value === opt.val}
          onClick={() => onChange(opt.val)}
          className={`rounded-md p-1 transition ${
            value === opt.val
              ? "bg-indigo-600 text-white"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          }`}
        >
          {opt.icon}
        </button>
      ))}
    </div>
  );
};

type AddChoice = "qr" | LabelTemplateField["field"];

interface LabelPrintingPanelProps extends SettingsFeedbackProps {
  settings?: AppSettings;
}

export const LabelPrintingPanel: React.FC<LabelPrintingPanelProps> = ({
  settings,
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { openHelpForScreen } = useHelp();

  const driverLabel = (driver: PrinterDriver): string =>
    t(`settings.printing.drivers.${driver}`, { defaultValue: driver });
  const cellLabel = (pos: AnchorPosition): string =>
    t(`settings.printing.positions.${pos}`, { defaultValue: pos });
  const fieldLabel = (field: LabelTemplateField["field"]): string =>
    t(`settings.printing.fields.${field}`, { defaultValue: field });
  const presetLabel = (preset: LabelPreset): string =>
    t(`settings.printing.presets.${preset.id.replace(/\./g, "_")}`, { defaultValue: preset.label });

  const { data: printersData } = useQuery({
    queryKey: ["printers"],
    queryFn: () => apiFetch<PrintersResponse>("/api/printers"),
  });
  const printers = printersData?.printers || [];
  const networkPrintersEnabled = printersData?.network_printers_enabled !== false;
  const availableDriverOptions = networkPrintersEnabled
    ? DRIVER_OPTIONS
    : DRIVER_OPTIONS.filter((opt) => opt.value === "browser_pdf");
  const enabledAllowedPrinters = useMemo(
    () =>
      printers.filter(
        (pr) => pr.enabled && (networkPrintersEnabled || pr.driver === "browser_pdf")
      ),
    [printers, networkPrintersEnabled]
  );
  const effectiveDefaultPrinterId = useMemo(() => {
    if (
      settings?.default_printer_id != null &&
      enabledAllowedPrinters.some((pr) => pr.id === settings.default_printer_id)
    ) {
      return settings.default_printer_id;
    }
    return enabledAllowedPrinters[0]?.id ?? null;
  }, [settings?.default_printer_id, enabledAllowedPrinters]);

  const [defaultLabelMode, setDefaultLabelMode] = useState<LabelPrintMode>(
    settings?.default_label_print_mode ?? "per_item"
  );
  const [savingDefaultMode, setSavingDefaultMode] = useState(false);
  const [savingDefaultPrinter, setSavingDefaultPrinter] = useState(false);

  useEffect(() => {
    setDefaultLabelMode(settings?.default_label_print_mode ?? "per_item");
  }, [settings?.default_label_print_mode]);

  const handleDefaultLabelModeChange = async (next: LabelPrintMode) => {
    if (next === defaultLabelMode || savingDefaultMode) return;
    const previous = defaultLabelMode;
    setDefaultLabelMode(next);
    setSavingDefaultMode(true);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ default_label_print_mode: next }),
      });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      onFlash(t("settings.printing.defaultLabelModeSaved"));
    } catch (err) {
      setDefaultLabelMode(previous);
      onError(
        err instanceof Error
          ? err.message
          : t("settings.printing.defaultLabelModeSaveError")
      );
    } finally {
      setSavingDefaultMode(false);
    }
  };

  const handleHouseholdDefaultPrinterChange = async (raw: string) => {
    const nextId = Number(raw);
    if (!Number.isInteger(nextId) || nextId <= 0 || savingDefaultPrinter) return;
    setSavingDefaultPrinter(true);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ default_printer_id: nextId }),
      });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
      onFlash(t("settings.printing.defaultPrinterSaved"));
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : t("settings.printing.defaultPrinterSaveError")
      );
    } finally {
      setSavingDefaultPrinter(false);
    }
  };

  // Add/Edit printer form state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [pName, setPName] = useState("");
  const [pDriver, setPDriver] = useState<PrinterDriver>("brother_ql_tcp");
  const [pEndpoint, setPEndpoint] = useState("");
  const [pPreset, setPPreset] = useState("dk1209");
  const [pUnit, setPUnit] = useState<"mm" | "in">("mm");
  const [pWidthMM, setPWidthMM] = useState(62);
  const [pHeightMM, setPHeightMM] = useState(29);
  const [pDPI, setPDPI] = useState(300);
  const [pMediaType, setPMediaType] = useState<PrinterMediaType>("die_cut");
  const [pRotation, setPRotation] = useState<PrinterRotation>(0);
  const [pAutoDetect, setPAutoDetect] = useState(false);

  useEffect(() => {
    if (!networkPrintersEnabled && editingId == null) {
      setPDriver("browser_pdf");
      setPDPI(defaultDPIForDriver("browser_pdf"));
    }
  }, [networkPrintersEnabled, editingId]);

  const resetPrinterForm = () => {
    setEditingId(null);
    setPName("");
    setPDriver(networkPrintersEnabled ? "brother_ql_tcp" : "browser_pdf");
    setPEndpoint("");
    setPPreset("dk1209");
    setPWidthMM(62);
    setPHeightMM(29);
    setPDPI(300);
    setPMediaType("die_cut");
    setPRotation(0);
    setPAutoDetect(false);
  };

  const applyPreset = (presetId: string) => {
    setPPreset(presetId);
    if (presetId === "auto") {
      setPAutoDetect(true);
      return;
    }
    setPAutoDetect(false);
    const found = LABEL_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setPWidthMM(found.widthMM);
      setPHeightMM(found.heightMM);
      setPMediaType(found.mediaType);
      if (found.dpi) setPDPI(found.dpi);
    }
  };

  const startEditPrinter = (pr: PrinterRecord) => {
    setEditingId(pr.id);
    setPName(pr.name);
    setPDriver(pr.driver);
    setPEndpoint(pr.endpoint || "");
    const w = pr.label_width_mm ?? 57.15;
    const h = pr.label_height_mm ?? 31.75;
    const mt = pr.media_type ?? "die_cut";
    setPWidthMM(w);
    setPHeightMM(h);
    setPDPI(pr.dpi ?? defaultDPIForDriver(pr.driver));
    setPMediaType(mt);
    setPRotation(normalizeRotation(pr.rotation));
    const isAuto = Boolean(pr.auto_detect_media) && driverKind(pr.driver) === "ipp";
    setPAutoDetect(isAuto);
    if (isAuto) {
      setPPreset("auto");
      return;
    }
    const usesMediaType = driverSupportsMediaType(pr.driver);
    const matched = LABEL_PRESETS.find(
      (p) =>
        Math.abs(p.widthMM - w) < 0.2 &&
        Math.abs(p.heightMM - h) < 0.2 &&
        (!usesMediaType || p.mediaType === mt)
    );
    setPPreset(matched ? matched.id : "custom");
  };

  // Visual template builder state (cell-focused)
  const { data: tmplData } = useQuery({
    queryKey: ["label-templates"],
    queryFn: () => apiFetch<{ templates: LabelTemplate[] }>("/api/label-templates"),
  });
  const [activeEntity, setActiveEntity] = useState<"item" | "product" | "location">("item");
  const [spec, setSpec] = useState<LabelTemplateSpec>(DEFAULT_FALLBACK_SPEC);
  const [selectedCell, setSelectedCell] = useState<AnchorPosition>("middle_right");
  const [addChoice, setAddChoice] = useState<AddChoice>("location_name");
  const [previewTarget, setPreviewTarget] = useState<string>("preset:2.25x1.25");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    const found = tmplData?.templates?.find((tmpl) => tmpl.entity_type === activeEntity);
    if (found) {
      setSpec(parseTemplateSpec(found.content));
    }
  }, [tmplData, activeEntity]);

  const previewDimensions = useMemo(() => {
    if (previewTarget.startsWith("printer:")) {
      const id = Number(previewTarget.slice("printer:".length));
      const pr = printers.find((p) => p.id === id);
      if (pr) {
        return {
          width_mm: pr.label_width_mm ?? 57.15,
          height_mm: pr.label_height_mm ?? 31.75,
          dpi: pr.dpi ?? defaultDPIForDriver(pr.driver),
          media_type: pr.media_type ?? "die_cut",
          rotation: normalizeRotation(pr.rotation),
        };
      }
    }
    const presetId = previewTarget.replace(/^preset:/, "");
    const preset = LABEL_PRESETS.find((p) => p.id === presetId) ?? LABEL_PRESETS[0];
    return {
      width_mm: preset.widthMM,
      height_mm: preset.heightMM,
      dpi: preset.dpi ?? 300,
      media_type: preset.mediaType,
      rotation: 0 as PrinterRotation,
    };
  }, [previewTarget, printers]);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(withBase("/api/label-templates/preview"), {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entity_type: activeEntity,
            template: spec,
            ...previewDimensions,
          }),
        });
        if (!res.ok) {
          if (!cancelled) setPreviewError(t("settings.printing.previewUnavailable"));
          return;
        }
        const blob = await res.blob();
        if (cancelled) return;
        if (typeof URL.createObjectURL === "function") {
          createdUrl = URL.createObjectURL(blob);
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return createdUrl;
          });
        }
        setPreviewError(null);
      } catch {
        if (!cancelled) setPreviewError(t("settings.printing.previewUnavailable"));
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeEntity, spec, previewDimensions, t]);

  const updateField = (idx: number, patch: Partial<LabelTemplateField>) => {
    setSpec((prev) => ({
      ...prev,
      fields: prev.fields.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    }));
  };

  const reorderCellFields = (fromPosInCell: number, toPosInCell: number) => {
    setSpec((prev) => {
      const sameCellIndices = prev.fields
        .map((f, i) => ({ f, i }))
        .filter(({ f }) => f.enabled && f.position === selectedCell)
        .map(({ i }) => i);
      if (
        fromPosInCell < 0 ||
        fromPosInCell >= sameCellIndices.length ||
        toPosInCell < 0 ||
        toPosInCell >= sameCellIndices.length ||
        fromPosInCell === toPosInCell
      ) {
        return prev;
      }
      const reordered = arrayMove(
        sameCellIndices.map((idx) => prev.fields[idx]),
        fromPosInCell,
        toPosInCell
      );
      const next = [...prev.fields];
      sameCellIndices.forEach((slotIdx, i) => {
        next[slotIdx] = reordered[i];
      });
      return { ...prev, fields: next };
    });
  };

  const moveCellField = (fieldIndex: number, dir: -1 | 1) => {
    const posInCell = spec.fields
      .map((f, i) => ({ f, i }))
      .filter(({ f }) => f.enabled && f.position === selectedCell)
      .findIndex(({ i }) => i === fieldIndex);
    if (posInCell < 0) return;
    reorderCellFields(posInCell, posInCell + dir);
  };

  const handleAddToSelectedCell = () => {
    if (addChoice === "qr") {
      setSpec((prev) => ({
        ...prev,
        qr: { ...prev.qr, enabled: true, position: selectedCell },
      }));
      return;
    }
    const existingDisabledIdx = spec.fields.findIndex((f) => f.field === addChoice && !f.enabled);
    if (existingDisabledIdx >= 0) {
      updateField(existingDisabledIdx, {
        enabled: true,
        position: selectedCell,
        align: defaultAlignForCell(selectedCell),
      });
      return;
    }
    setSpec((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          field: addChoice,
          enabled: true,
          position: selectedCell,
          align: defaultAlignForCell(selectedCell),
          size: "sm",
          bold: false,
          max_lines: 2,
          icon: addChoice === "due_date" ? "hourglass" : addChoice === "freezer_badge" ? "snowflake" : "none",
          date_format: addChoice === "due_date" || addChoice === "purchased_date" ? "2006-01-02" : undefined,
        },
      ],
    }));
  };

  const kind = driverKind(pDriver);
  const supportsMediaType = driverSupportsMediaType(pDriver);
  const displayWidth = pUnit === "in" ? Number((pWidthMM / 25.4).toFixed(2)) : Number(pWidthMM.toFixed(2));
  const displayHeight = pUnit === "in" ? Number((pHeightMM / 25.4).toFixed(2)) : Number(pHeightMM.toFixed(2));
  const minDim = pUnit === "in" ? 0.2 : 5;
  const maxDim = pUnit === "in" ? 12 : 300;

  const selectedCellHasQR = spec.qr.enabled && spec.qr.position === selectedCell;
  const selectedCellFields = spec.fields
    .map((f, index) => ({ f, index }))
    .filter(({ f }) => f.enabled && f.position === selectedCell);

  const mobileSortable = usePointerSortable({
    itemCount: selectedCellFields.length,
    onReorder: reorderCellFields,
  });

  const desktopSortable = usePointerSortable({
    itemCount: selectedCellFields.length,
    onReorder: reorderCellFields,
  });

  return (
    <div className="min-w-0 space-y-6">
      <section className={`${CARD_CLASS} min-w-0 overflow-x-hidden`}>
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {t("settings.printing.defaultsTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t("settings.printing.defaultsDescription")}
          </p>
        </div>

        <div className="space-y-4">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <label
                htmlFor="default-label-print-mode"
                className="block text-sm font-medium text-slate-900 dark:text-white"
              >
                {t("settings.printing.defaultLabelModeLabel")}
              </label>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t("settings.printing.defaultLabelModeDescription")}
              </p>
            </div>
            <select
              id="default-label-print-mode"
              aria-label={t("settings.printing.defaultLabelModeLabel")}
              disabled={savingDefaultMode}
              value={defaultLabelMode}
              onChange={(e) =>
                void handleDefaultLabelModeChange(e.target.value as LabelPrintMode)
              }
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 sm:w-auto disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <option value="per_item">{t("productForm.labelModes.per_item")}</option>
              <option value="single">{t("productForm.labelModes.single")}</option>
              <option value="none">{t("productForm.labelModes.none")}</option>
            </select>
          </div>

          {enabledAllowedPrinters.length >= 2 && (
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="min-w-0">
                <label
                  htmlFor="household-default-printer"
                  className="block text-sm font-medium text-slate-900 dark:text-white"
                >
                  {t("settings.printing.defaultPrinterLabel")}
                </label>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {t("settings.printing.defaultPrinterDescription")}
                </p>
              </div>
              <select
                id="household-default-printer"
                aria-label={t("settings.printing.defaultPrinterLabel")}
                disabled={savingDefaultPrinter}
                value={effectiveDefaultPrinterId != null ? String(effectiveDefaultPrinterId) : ""}
                onChange={(e) => void handleHouseholdDefaultPrinterChange(e.target.value)}
                className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 sm:w-auto disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {enabledAllowedPrinters.map((pr) => (
                  <option key={pr.id} value={String(pr.id)}>
                    {pr.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </section>

      <section className={`${CARD_CLASS} min-w-0 overflow-x-hidden`}>
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.printing.title")}</h2>
          <button
            type="button"
            data-help-screen="settings/printers"
            onClick={() => openHelpForScreen("settings/printers")}
            className={LEARN_MORE_CLASS}
          >
            <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const body = {
              name: pName,
              driver: pDriver,
              endpoint: kind === "browser" ? "" : pEndpoint,
              enabled: true,
              label_width_mm: pWidthMM,
              label_height_mm: pHeightMM,
              dpi: pDPI,
              media_type: supportsMediaType ? pMediaType : "die_cut",
              rotation: pRotation,
              auto_detect_media: kind === "ipp" ? pAutoDetect : false,
            };
            try {
              let savedId: number | null = editingId;
              const isUpdate = editingId != null;
              if (isUpdate) {
                await apiFetch(`/api/printers/${editingId}`, {
                  method: "PATCH",
                  body: JSON.stringify(body),
                });
              } else {
                const created = await apiFetch<{ printer: PrinterRecord }>("/api/printers", {
                  method: "POST",
                  body: JSON.stringify(body),
                });
                savedId = created.printer.id;
              }
              if (body.auto_detect_media && savedId != null) {
                try {
                  await apiFetch(`/api/printers/${savedId}/detect-media`, {
                    method: "POST",
                  });
                  onFlash(
                    isUpdate
                      ? t("settings.printing.printerUpdatedDetected")
                      : t("settings.printing.printerAddedDetected")
                  );
                } catch (detectErr) {
                  onError(
                    detectErr instanceof Error
                      ? t("settings.printing.printerSavedDetectErrorWithMsg", { message: detectErr.message })
                      : t("settings.printing.printerSavedDetectError")
                  );
                }
              } else {
                onFlash(isUpdate ? t("settings.printing.printerUpdated") : t("settings.printing.printerAdded"));
              }
              resetPrinterForm();
              void qc.invalidateQueries({ queryKey: ["printers"] });
              void qc.invalidateQueries({ queryKey: ["settings"] });
              void qc.invalidateQueries({ queryKey: ["auth-status"] });
            } catch (err) {
              onError(err instanceof Error ? err.message : t("settings.printing.printerSaveError"));
            }
          }}
          className="space-y-3"
        >
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder={t("settings.printing.printerNamePlaceholder")}
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 sm:col-span-4`}
            />
            <select
              aria-label={t("settings.printing.printerDriverAriaLabel")}
              value={pDriver}
              onChange={(e) => {
                const next = e.target.value as PrinterDriver;
                setPDriver(next);
                setPDPI(defaultDPIForDriver(next));
                const nextKind = driverKind(next);
                if (nextKind === "ipp") {
                  setPPreset("auto");
                  setPAutoDetect(true);
                } else {
                  setPAutoDetect(false);
                  if (next === "brother_ql_tcp") {
                    applyPreset("dk1209");
                  } else if (pPreset === "auto") {
                    applyPreset("2.25x1.25");
                  }
                }
              }}
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 sm:col-span-8`}
            >
              {availableDriverOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {driverLabel(opt.value)}
                </option>
              ))}
            </select>
          </div>

          {kind !== "browser" && (
            <input
              required
              value={pEndpoint}
              onChange={(e) => setPEndpoint(e.target.value)}
              placeholder={
                kind === "tcp"
                  ? t("settings.printing.endpointTcpPlaceholder")
                  : t("settings.printing.endpointIppPlaceholder")
              }
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0`}
            />
          )}

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select
              aria-label={t("settings.printing.labelSizePresetAriaLabel")}
              value={pPreset}
              onChange={(e) => applyPreset(e.target.value)}
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 sm:w-auto sm:min-w-52 sm:flex-1`}
            >
              {kind === "ipp" && <option value="auto">{t("settings.printing.autoDetect")}</option>}
              {LABEL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {presetLabel(p)}
                </option>
              ))}
              <option value="custom">{t("settings.printing.customSize")}</option>
            </select>

            {pPreset !== "auto" && (
              <div className="flex max-w-full flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  min={minDim}
                  max={maxDim}
                  aria-label={t("settings.printing.labelWidthAriaLabel")}
                  value={displayWidth}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val > 0) {
                      setPWidthMM(pUnit === "in" ? val * 25.4 : val);
                      setPPreset("custom");
                      setPAutoDetect(false);
                    }
                  }}
                  className={`${INLINE_INPUT_CLASS} w-20`}
                />
                <span className="text-xs text-slate-500">×</span>
                <input
                  type="number"
                  step="0.01"
                  min={minDim}
                  max={maxDim}
                  aria-label={t("settings.printing.labelHeightAriaLabel")}
                  value={displayHeight}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val > 0) {
                      setPHeightMM(pUnit === "in" ? val * 25.4 : val);
                      setPPreset("custom");
                      setPAutoDetect(false);
                    }
                  }}
                  className={`${INLINE_INPUT_CLASS} w-20`}
                />
                <select
                  aria-label={t("settings.printing.dimensionUnitAriaLabel")}
                  value={pUnit}
                  onChange={(e) => setPUnit(e.target.value as "mm" | "in")}
                  className={`${INLINE_INPUT_CLASS} w-18`}
                >
                  <option value="mm">{t("units.mm")}</option>
                  <option value="in">{t("units.in")}</option>
                </select>
              </div>
            )}

            <div className="flex max-w-full flex-wrap items-center gap-2">
              <select
                aria-label={t("settings.printing.printerDpiAriaLabel")}
                value={pDPI}
                onChange={(e) => setPDPI(Number(e.target.value))}
                className={`${INLINE_INPUT_CLASS} w-28`}
              >
                <option value={203}>{t("settings.printing.dpiOption", { dpi: 203 })}</option>
                <option value={300}>{t("settings.printing.dpiOption", { dpi: 300 })}</option>
              </select>

              {supportsMediaType && (
                <select
                  aria-label={t("settings.printing.mediaTypeAriaLabel")}
                  value={pMediaType}
                  onChange={(e) => setPMediaType(e.target.value as PrinterMediaType)}
                  className={`${INLINE_INPUT_CLASS} w-32`}
                >
                  <option value="die_cut">{t("settings.printing.mediaDieCut")}</option>
                  <option value="continuous">{t("settings.printing.mediaContinuous")}</option>
                </select>
              )}

              <select
                aria-label={t("settings.printing.rotationAriaLabel")}
                value={pRotation}
                onChange={(e) => setPRotation(normalizeRotation(Number(e.target.value)))}
                className={`${INLINE_INPUT_CLASS} w-24`}
              >
                {ROTATION_OPTIONS.map((deg) => (
                  <option key={deg} value={deg}>
                    {t("settings.printing.rotationOption", { degrees: deg })}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {editingId != null && (
              <button
                type="button"
                onClick={resetPrinterForm}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <X className="h-3.5 w-3.5" /> {t("common.cancel")}
              </button>
            )}
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              {editingId != null ? t("settings.printing.savePrinter") : t("settings.printing.addPrinter")}
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {printers.map((pr) => (
            <div key={pr.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 break-words font-medium text-slate-900 dark:text-white">
                  <span>{pr.name}</span>
                  <span className="text-xs font-normal text-slate-600 dark:text-slate-400">
                    ({driverLabel(pr.driver)})
                  </span>
                  {enabledAllowedPrinters.length >= 2 && pr.id === effectiveDefaultPrinterId && (
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300">
                      {t("settings.printing.defaultBadge")}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                  <span className="break-all font-mono">{pr.driver === "browser_pdf" ? t("settings.printing.clientSidePdf") : pr.endpoint}</span>
                  <span>·</span>
                  <span>
                    {t("settings.printing.dimensionsMm", {
                      width: formatDecimalNumber(pr.label_width_mm ?? 57.15, {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      }),
                      height: formatDecimalNumber(pr.label_height_mm ?? 31.75, {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      }),
                    })}
                  </span>
                  <span>·</span>
                  <span>{t("settings.printing.dpiOption", { dpi: pr.dpi ?? defaultDPIForDriver(pr.driver) })}</span>
                  {driverSupportsMediaType(pr.driver) && (
                    <>
                      <span>·</span>
                      <span>
                        {pr.media_type === "continuous"
                          ? t("settings.printing.mediaContinuous")
                          : t("settings.printing.mediaDieCut")}
                      </span>
                    </>
                  )}
                  {normalizeRotation(pr.rotation) !== 0 && (
                    <>
                      <span>·</span>
                      <span>{t("settings.printing.rotationOption", { degrees: normalizeRotation(pr.rotation) })}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={t("settings.printing.editPrinterAriaLabel", { name: pr.name })}
                  onClick={() => startEditPrinter(pr)}
                  className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      if (pr.driver === "browser_pdf") {
                        await openPDFForPrint(`/api/printers/${pr.id}/test?format=pdf`, { method: "POST" });
                        onFlash(t("settings.printing.testPdfOpened", { name: pr.name }));
                      } else {
                        await apiFetch(`/api/printers/${pr.id}/test`, { method: "POST" });
                        onFlash(t("settings.printing.testSent", { name: pr.name }));
                      }
                    } catch (err) {
                      onError(err instanceof Error ? err.message : t("settings.printing.testFailed"));
                    }
                  }}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Printer className="h-3.5 w-3.5" /> {t("settings.printing.testPrint")}
                </button>
                <button
                  type="button"
                  aria-label={t("settings.printing.deletePrinterAriaLabel", { name: pr.name })}
                  onClick={async () => {
                    await apiFetch(`/api/printers/${pr.id}`, { method: "DELETE" });
                    void qc.invalidateQueries({ queryKey: ["printers"] });
                    void qc.invalidateQueries({ queryKey: ["settings"] });
                    void qc.invalidateQueries({ queryKey: ["auth-status"] });
                  }}
                  className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="min-w-0 space-y-4 overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.printing.designerTitle")}</h2>
            <button
              type="button"
              data-help-screen="settings/label-templates"
              onClick={() => openHelpForScreen("settings/label-templates")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
            </button>
          </div>
          <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs dark:border-slate-800 dark:bg-slate-950">
            {(["item", "product", "location"] as const).map((et) => (
              <button
                key={et}
                type="button"
                onClick={() => setActiveEntity(et)}
                className={`rounded-md px-3 py-1 capitalize ${
                  activeEntity === et ? "bg-indigo-600 text-white" : "text-slate-600 dark:text-slate-400"
                }`}
              >
                {t(`settings.printing.entityTypes.${et}`)}
              </button>
            ))}
          </div>
        </div>

        {/* Live Server-Rendered Preview */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {previewDimensions.rotation !== 0
                ? t("settings.printing.livePreviewRotated", {
                    width: formatDecimalNumber(previewDimensions.width_mm, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }),
                    height: formatDecimalNumber(previewDimensions.height_mm, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }),
                    dpi: previewDimensions.dpi,
                    rotation: previewDimensions.rotation,
                  })
                : t("settings.printing.livePreview", {
                    width: formatDecimalNumber(previewDimensions.width_mm, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }),
                    height: formatDecimalNumber(previewDimensions.height_mm, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    }),
                    dpi: previewDimensions.dpi,
                  })}
            </span>
            <select
              aria-label={t("settings.printing.previewLabelSizeAriaLabel")}
              value={previewTarget}
              onChange={(e) => setPreviewTarget(e.target.value)}
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 text-xs sm:w-auto`}
            >
              {printers.length > 0 && (
                <optgroup label={t("settings.printing.configuredPrintersGroup")}>
                  {printers.map((pr) => {
                    const rot = normalizeRotation(pr.rotation);
                    return (
                      <option key={pr.id} value={`printer:${pr.id}`}>
                        {pr.name} (
                        {t("settings.printing.dimensionsMm", {
                          width: formatDecimalNumber(pr.label_width_mm ?? 57.15, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          }),
                          height: formatDecimalNumber(pr.label_height_mm ?? 31.75, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          }),
                        })}
                        {rot !== 0 ? ` · ${t("settings.printing.rotationOption", { degrees: rot })}` : ""}
                        )
                      </option>
                    );
                  })}
                </optgroup>
              )}
              <optgroup label={t("settings.printing.sizePresetsGroup")}>
                {LABEL_PRESETS.map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {presetLabel(p)}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div className="flex min-h-28 items-center justify-center rounded-lg bg-slate-200/70 p-4 dark:bg-slate-900">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={t("settings.printing.previewAlt", { entity: t(`settings.printing.entityTypes.${activeEntity}`) })}
                className="max-h-48 max-w-full rounded border border-slate-300 bg-white shadow-sm"
                style={{ imageRendering: "pixelated" }}
              />
            ) : (
              <span className="text-xs text-slate-500">{previewError || t("settings.printing.renderingPreview")}</span>
            )}
          </div>
        </div>

        {/* Cell-Focused 3x3 Label Grid */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              {t("settings.printing.gridHelp")}
            </span>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>{t("settings.printing.paddingMm")}</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="10"
                aria-label={t("settings.printing.labelPaddingAriaLabel")}
                value={spec.padding_mm}
                onChange={(e) =>
                  setSpec((prev) => ({ ...prev, padding_mm: Math.max(0, Math.min(10, Number(e.target.value) || 0)) }))
                }
                className={`${INLINE_INPUT_CLASS} w-20 text-xs`}
              />
            </label>
          </div>

          <div
            role="grid"
            aria-label={t("settings.printing.layoutGridAriaLabel")}
            className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-100/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
          >
            {ANCHOR_POSITIONS.map((cell) => {
              const hasQRHere = spec.qr.enabled && spec.qr.position === cell;
              const cellFields = spec.fields.filter((f) => f.enabled && f.position === cell);
              const isSelected = selectedCell === cell;

              return (
                <button
                  key={cell}
                  type="button"
                  aria-label={t("settings.printing.selectCellAriaLabel", { cell: cellLabel(cell) })}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedCell(cell)}
                  className={`flex min-h-16 min-w-0 flex-col items-start gap-1.5 overflow-hidden rounded-lg border p-2 text-left transition ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500 dark:border-indigo-400 dark:bg-indigo-950/40"
                      : "border-slate-300 bg-white hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900/70 dark:hover:border-indigo-500"
                  }`}
                >
                  <span
                    className={`max-w-full break-words text-[10px] font-semibold uppercase tracking-wider ${
                      isSelected ? "text-indigo-700 dark:text-indigo-300" : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    {cellLabel(cell)}
                  </span>
                  <div className="flex max-w-full flex-wrap gap-1">
                    {hasQRHere && (
                      <span className="inline-flex max-w-full items-center gap-1 break-words rounded bg-slate-200/90 px-1.5 py-0.5 text-[11px] font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                        <QrCode className="h-3 w-3 shrink-0" /> {t("settings.printing.qrCode")}
                      </span>
                    )}
                    {cellFields.map((f, i) => (
                      <span
                        key={`${f.field}-${i}`}
                        className="inline-flex max-w-full items-center break-words rounded bg-slate-200/90 px-1.5 py-0.5 text-[11px] font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {fieldLabel(f.field)}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Cell Elements (Stacked cards below @[680px], compact table at @[680px]+) */}
        <div
          data-testid="label-elements-container"
          className="@container min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-slate-900 dark:text-white">
              {t("settings.printing.cellElementsTitle", { cell: cellLabel(selectedCell) })}
            </h3>
            <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
              <select
                aria-label={t("settings.printing.addElementToCellAriaLabel", { cell: cellLabel(selectedCell) })}
                value={addChoice}
                onChange={(e) => setAddChoice(e.target.value as AddChoice)}
                className={`${INLINE_INPUT_CLASS} min-w-0 max-w-full flex-1 text-xs sm:flex-initial`}
              >
                {!spec.qr.enabled && <option value="qr">{t("settings.printing.qrCode")}</option>}
                {ALL_FIELDS.map((fk) => (
                  <option key={fk} value={fk}>
                    {fieldLabel(fk)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddToSelectedCell}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" /> {t("common.add")}
              </button>
            </div>
          </div>

          {!selectedCellHasQR && selectedCellFields.length === 0 ? (
            <p className="py-2 text-slate-500 dark:text-slate-400">
              {t("settings.printing.noElementsInCell", { cell: cellLabel(selectedCell) })}
            </p>
          ) : (
            <>
              {/* Stacked multi-line element cards (zero horizontal scroll below @[680px]) */}
              <div data-testid="label-elements-mobile-list" className="space-y-2.5 @[680px]:hidden">
                {selectedCellHasQR && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
                        <QrCode className="h-3.5 w-3.5 text-indigo-600" /> {t("settings.printing.qrCode")}
                      </span>
                      <button
                        type="button"
                        aria-label={t("settings.printing.deleteQrAriaLabel")}
                        onClick={() => {
                          setSpec((prev) => ({ ...prev, qr: { ...prev.qr, enabled: false } }));
                          setAddChoice("qr");
                        }}
                        className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        {t("settings.printing.size")}
                      </span>
                      <select
                        aria-label={t("settings.printing.qrSizeAriaLabel")}
                        value={spec.qr.size}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            qr: { ...prev.qr, size: e.target.value as LabelTemplateSpec["qr"]["size"] },
                          }))
                        }
                        className={`${INLINE_INPUT_CLASS} min-w-0 max-w-full flex-1 text-xs`}
                      >
                        <option value="sm">{t("settings.printing.qrSizes.sm")}</option>
                        <option value="md">{t("settings.printing.qrSizes.md")}</option>
                        <option value="lg">{t("settings.printing.qrSizes.lg")}</option>
                      </select>
                    </div>
                  </div>
                )}

                {selectedCellFields.map(({ f, index }, posInCell) => {
                  const indicator = mobileSortable.getRowIndicator(posInCell);
                  const isDragged = mobileSortable.activeIndex === posInCell;
                  const indicatorClass =
                    indicator === "before"
                      ? "shadow-[inset_0_2px_0_0_#6366f1]"
                      : indicator === "after"
                      ? "shadow-[inset_0_-2px_0_0_#6366f1]"
                      : "";
                  return (
                  <div
                    key={`mobile-${f.field}-${index}`}
                    ref={mobileSortable.setItemRef(posInCell)}
                    data-testid={`label-mobile-field-${f.field}`}
                    className={`space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 transition-opacity dark:border-slate-800 dark:bg-slate-900/70 ${
                      isDragged ? "opacity-50 ring-1 ring-inset ring-indigo-500/40" : ""
                    } ${indicatorClass}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1">
                        <button
                          {...mobileSortable.getHandleProps(posInCell, t("settings.printing.dragToReorderAriaLabel", { field: fieldLabel(f.field) }))}
                          className="shrink-0 cursor-grab select-none rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing disabled:cursor-default disabled:opacity-30 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                        >
                          <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span className="truncate font-medium text-slate-900 dark:text-white">{fieldLabel(f.field)}</span>
                      </div>
                      <div className="inline-flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={t("settings.printing.moveUpAriaLabel", { field: fieldLabel(f.field) })}
                          disabled={posInCell === 0}
                          onClick={() => moveCellField(index, -1)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={t("settings.printing.moveDownAriaLabel", { field: fieldLabel(f.field) })}
                          disabled={posInCell === selectedCellFields.length - 1}
                          onClick={() => moveCellField(index, 1)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={t("settings.printing.deleteFieldAriaLabel", { field: fieldLabel(f.field) })}
                          onClick={() => updateField(index, { enabled: false })}
                          className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <AlignPicker
                        label={t("settings.printing.fieldAlignmentAriaLabel", { field: fieldLabel(f.field) })}
                        value={f.align}
                        onChange={(align) => updateField(index, { align })}
                      />
                      <select
                        aria-label={t("settings.printing.fieldFontSizeAriaLabel", { field: fieldLabel(f.field) })}
                        value={f.size}
                        onChange={(e) => updateField(index, { size: e.target.value as LabelTemplateField["size"] })}
                        className={`${INLINE_INPUT_CLASS} min-w-0 text-xs`}
                      >
                        <option value="xs">{t("settings.printing.fontSizes.xs")}</option>
                        <option value="sm">{t("settings.printing.fontSizes.sm")}</option>
                        <option value="md">{t("settings.printing.fontSizes.md")}</option>
                        <option value="lg">{t("settings.printing.fontSizes.lg")}</option>
                        <option value="xl">{t("settings.printing.fontSizes.xl")}</option>
                        <option value="auto">{t("settings.printing.fontSizes.auto")}</option>
                      </select>
                      <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={f.bold}
                          onChange={(e) => updateField(index, { bold: e.target.checked })}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        {t("settings.printing.bold")}
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        aria-label={t("settings.printing.fieldIconAriaLabel", { field: fieldLabel(f.field) })}
                        value={f.icon || "none"}
                        onChange={(e) => updateField(index, { icon: e.target.value as LabelTemplateField["icon"] })}
                        className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 text-xs`}
                      >
                        <option value="none">{t("settings.printing.icons.none")}</option>
                        <option value="hourglass">{t("settings.printing.icons.hourglass")}</option>
                        <option value="snowflake">{t("settings.printing.icons.snowflake")}</option>
                        <option value="calendar">{t("settings.printing.icons.calendar")}</option>
                        <option value="box">{t("settings.printing.icons.box")}</option>
                        <option value="pin">{t("settings.printing.icons.pin")}</option>
                      </select>
                      <input
                        type="text"
                        value={f.prefix || ""}
                        onChange={(e) => updateField(index, { prefix: e.target.value })}
                        placeholder={f.field === "custom_text" ? t("settings.printing.customTextPlaceholder") : t("settings.printing.prefixPlaceholder")}
                        className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 text-xs`}
                      />
                    </div>
                  </div>
                  );
                })}
              </div>

              {/* Compact multi-column elements table (only when container >= 680px so all columns fit cleanly) */}
              <div data-testid="label-elements-desktop-table" className="hidden @[680px]:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-1.5 pr-2 font-medium">{t("settings.printing.colElement")}</th>
                    <th className="py-1.5 pr-2 font-medium">{t("settings.printing.colAlignment")}</th>
                    <th className="py-1.5 pr-2 font-medium">{t("settings.printing.colSize")}</th>
                    <th className="py-1.5 pr-2 font-medium">{t("settings.printing.colStyle")}</th>
                    <th className="py-1.5 pr-2 font-medium">{t("settings.printing.colPrefix")}</th>
                    <th className="py-1.5 text-right font-medium">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {selectedCellHasQR && (
                    <tr>
                      <td className="py-2 pr-2 font-medium text-slate-900 dark:text-white">
                        <span className="inline-flex items-center gap-1.5">
                          <QrCode className="h-3.5 w-3.5 text-indigo-600" /> {t("settings.printing.qrCode")}
                        </span>
                      </td>
                      <td className="py-2 pr-2 text-slate-400">—</td>
                      <td className="py-2 pr-2">
                        <select
                          aria-label={t("settings.printing.qrSizeAriaLabel")}
                          value={spec.qr.size}
                          onChange={(e) =>
                            setSpec((prev) => ({
                              ...prev,
                              qr: { ...prev.qr, size: e.target.value as LabelTemplateSpec["qr"]["size"] },
                            }))
                          }
                          className={`${INLINE_INPUT_CLASS} px-2 py-1.5 text-xs`}
                        >
                          <option value="sm">{t("settings.printing.qrSizes.sm")}</option>
                          <option value="md">{t("settings.printing.qrSizes.md")}</option>
                          <option value="lg">{t("settings.printing.qrSizes.lg")}</option>
                        </select>
                      </td>
                      <td className="py-2 pr-2 text-slate-400">—</td>
                      <td className="py-2 pr-2 text-slate-400">—</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          aria-label={t("settings.printing.deleteQrAriaLabel")}
                          onClick={() => {
                            setSpec((prev) => ({ ...prev, qr: { ...prev.qr, enabled: false } }));
                            setAddChoice("qr");
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  )}
                  {selectedCellFields.map(({ f, index }, posInCell) => {
                    const indicator = desktopSortable.getRowIndicator(posInCell);
                    const isDragged = desktopSortable.activeIndex === posInCell;
                    const indicatorClass =
                      indicator === "before"
                        ? "[&>td]:shadow-[inset_0_2px_0_0_#6366f1]"
                        : indicator === "after"
                        ? "[&>td]:shadow-[inset_0_-2px_0_0_#6366f1]"
                        : "";
                    return (
                    <tr
                      key={`${f.field}-${index}`}
                      ref={desktopSortable.setItemRef(posInCell)}
                      data-testid={`label-desktop-field-${f.field}`}
                      className={`transition-opacity ${isDragged ? "opacity-50" : ""} ${indicatorClass}`}
                    >
                      <td className="py-2 pr-2 font-medium whitespace-nowrap text-slate-900 dark:text-white">
                        <div className="inline-flex items-center gap-1">
                          <button
                            {...desktopSortable.getHandleProps(posInCell, t("settings.printing.dragToReorderAriaLabel", { field: fieldLabel(f.field) }))}
                            className="shrink-0 cursor-grab select-none rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing disabled:cursor-default disabled:opacity-30 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                          >
                            <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span>{fieldLabel(f.field)}</span>
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <AlignPicker
                          label={t("settings.printing.fieldAlignmentAriaLabel", { field: fieldLabel(f.field) })}
                          value={f.align}
                          onChange={(align) => updateField(index, { align })}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <select
                          aria-label={t("settings.printing.fieldFontSizeAriaLabel", { field: fieldLabel(f.field) })}
                          value={f.size}
                          onChange={(e) => updateField(index, { size: e.target.value as LabelTemplateField["size"] })}
                          className={`${INLINE_INPUT_CLASS} px-2 py-1.5 text-xs`}
                        >
                          <option value="xs">{t("settings.printing.fontSizes.xs")}</option>
                          <option value="sm">{t("settings.printing.fontSizes.sm")}</option>
                          <option value="md">{t("settings.printing.fontSizes.md")}</option>
                          <option value="lg">{t("settings.printing.fontSizes.lg")}</option>
                          <option value="xl">{t("settings.printing.fontSizes.xl")}</option>
                          <option value="auto">{t("settings.printing.fontSizes.auto")}</option>
                        </select>
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-1.5">
                          <label className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={f.bold}
                              onChange={(e) => updateField(index, { bold: e.target.checked })}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            {t("settings.printing.bold")}
                          </label>
                          <select
                            aria-label={t("settings.printing.fieldIconAriaLabel", { field: fieldLabel(f.field) })}
                            value={f.icon || "none"}
                            onChange={(e) => updateField(index, { icon: e.target.value as LabelTemplateField["icon"] })}
                            className={`${INLINE_INPUT_CLASS} px-2 py-1.5 text-xs`}
                          >
                            <option value="none">{t("settings.printing.icons.none")}</option>
                            <option value="hourglass">{t("settings.printing.icons.hourglass")}</option>
                            <option value="snowflake">{t("settings.printing.icons.snowflake")}</option>
                            <option value="calendar">{t("settings.printing.icons.calendar")}</option>
                            <option value="box">{t("settings.printing.icons.box")}</option>
                            <option value="pin">{t("settings.printing.icons.pin")}</option>
                          </select>
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="text"
                          value={f.prefix || ""}
                          onChange={(e) => updateField(index, { prefix: e.target.value })}
                          placeholder={f.field === "custom_text" ? t("settings.printing.customTextPlaceholder") : t("settings.printing.prefixPlaceholder")}
                          className={`${INLINE_INPUT_CLASS} w-24 px-2 py-1.5 text-xs`}
                        />
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={t("settings.printing.moveUpAriaLabel", { field: fieldLabel(f.field) })}
                            disabled={posInCell === 0}
                            onClick={() => moveCellField(index, -1)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={t("settings.printing.moveDownAriaLabel", { field: fieldLabel(f.field) })}
                            disabled={posInCell === selectedCellFields.length - 1}
                            onClick={() => moveCellField(index, 1)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={t("settings.printing.deleteFieldAriaLabel", { field: fieldLabel(f.field) })}
                            onClick={() => updateField(index, { enabled: false })}
                            className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                await apiFetch(`/api/label-templates/${activeEntity}`, {
                  method: "PUT",
                  body: JSON.stringify({ content: JSON.stringify(spec, null, 2) }),
                });
                void qc.invalidateQueries({ queryKey: ["label-templates"] });
                onFlash(t("settings.printing.templateSaved", { entity: t(`settings.printing.entityTypes.${activeEntity}`) }));
              } catch (err) {
                onError(err instanceof Error ? err.message : t("settings.printing.invalidTemplate"));
              }
            }}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            {t("settings.printing.saveTemplate")}
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await apiFetch<{ content: string }>(`/api/label-templates/${activeEntity}`, {
                method: "DELETE",
              });
              setSpec(parseTemplateSpec(res.content));
              void qc.invalidateQueries({ queryKey: ["label-templates"] });
              onFlash(t("settings.printing.templateReset", { entity: t(`settings.printing.entityTypes.${activeEntity}`) }));
            }}
            className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" /> {t("settings.printing.resetToDefault")}
          </button>
        </div>
      </section>
    </div>
  );
};

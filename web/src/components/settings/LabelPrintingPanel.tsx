import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
  LabelTemplate,
  LabelTemplateField,
  LabelTemplateSpec,
  openPDFForPrint,
  PrinterDriver,
  PrinterMediaType,
  PrinterRecord,
  PrintersResponse,
  TextAlign,
} from "../../api";
import { useHelp } from "../HelpContext";
import { withBase } from "../../basePath";
import { arrayMove, usePointerSortable } from "../../hooks/usePointerSortable";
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
  label: string;
  defaultDPI: number;
  kind: "ipp" | "tcp" | "browser";
  supportsMediaType: boolean;
}[] = [
  { value: "brother_ql_tcp", label: "Brother QL — QL-720NW / 810W / 820NWB (TCP :9100)", defaultDPI: 300, kind: "tcp", supportsMediaType: true },
  { value: "ipp_pdf", label: "CUPS / AirPrint / IPP Everywhere (IPP PDF)", defaultDPI: 300, kind: "ipp", supportsMediaType: false },
  { value: "raw_tcp_zpl", label: "Zebra / ZPL Compatible (Raw TCP :9100)", defaultDPI: 203, kind: "tcp", supportsMediaType: false },
  { value: "ipp_zpl", label: "Zebra ZSB Series (IPP ZPL)", defaultDPI: 300, kind: "ipp", supportsMediaType: false },
  { value: "tspl_tcp", label: "Rollo / Munbyn / TSC / iDPRT (TSPL :9100)", defaultDPI: 203, kind: "tcp", supportsMediaType: true },
  { value: "browser_pdf", label: "Browser Print / PDF (Local Printer)", defaultDPI: 300, kind: "browser", supportsMediaType: false },
];

const ANCHOR_POSITIONS: { value: AnchorPosition; label: string }[] = [
  { value: "top_left", label: "Top Left" },
  { value: "top_center", label: "Top Center" },
  { value: "top_right", label: "Top Right" },
  { value: "middle_left", label: "Middle Left" },
  { value: "middle_center", label: "Middle Center" },
  { value: "middle_right", label: "Middle Right" },
  { value: "bottom_left", label: "Bottom Left" },
  { value: "bottom_center", label: "Bottom Center" },
  { value: "bottom_right", label: "Bottom Right" },
];

const FIELD_LABELS: Record<LabelTemplateField["field"], string> = {
  product_name: "Product Name",
  item_name: "Item Name",
  due_date: "Due Date",
  purchased_date: "Purchased Date",
  location_name: "Location Name",
  parent_location_name: "Parent Location",
  category_name: "Category Name",
  freezer_badge: "Freezer Badge",
  barcode_text: "Barcode / URL",
  custom_text: "Custom Text",
};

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

function driverKind(driver: PrinterDriver): "ipp" | "tcp" | "browser" {
  return DRIVER_OPTIONS.find((d) => d.value === driver)?.kind ?? "ipp";
}

function driverLabel(driver: PrinterDriver): string {
  return DRIVER_OPTIONS.find((d) => d.value === driver)?.label ?? driver;
}

function defaultDPIForDriver(driver: PrinterDriver): number {
  return DRIVER_OPTIONS.find((d) => d.value === driver)?.defaultDPI ?? 300;
}

function driverSupportsMediaType(driver: PrinterDriver): boolean {
  return DRIVER_OPTIONS.find((d) => d.value === driver)?.supportsMediaType ?? false;
}

function cellLabel(pos: AnchorPosition): string {
  return ANCHOR_POSITIONS.find((p) => p.value === pos)?.label ?? pos;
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
  const opts: { val: TextAlign; icon: React.ReactNode; title: string }[] = [
    { val: "left", icon: <AlignLeft className="h-3.5 w-3.5" />, title: "Align left" },
    { val: "center", icon: <AlignCenter className="h-3.5 w-3.5" />, title: "Align center" },
    { val: "right", icon: <AlignRight className="h-3.5 w-3.5" />, title: "Align right" },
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
          aria-label={`${label}: ${opt.val}`}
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

export const LabelPrintingPanel: React.FC<SettingsFeedbackProps> = ({
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { openHelpForScreen } = useHelp();

  const { data: printersData } = useQuery({
    queryKey: ["printers"],
    queryFn: () => apiFetch<PrintersResponse>("/api/printers"),
  });
  const printers = printersData?.printers || [];
  const networkPrintersEnabled = printersData?.network_printers_enabled !== false;
  const availableDriverOptions = networkPrintersEnabled
    ? DRIVER_OPTIONS
    : DRIVER_OPTIONS.filter((opt) => opt.value === "browser_pdf");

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
    const found = tmplData?.templates?.find((t) => t.entity_type === activeEntity);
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
          if (!cancelled) setPreviewError("Preview unavailable");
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
        if (!cancelled) setPreviewError("Preview unavailable");
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeEntity, spec, previewDimensions]);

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
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Label Printers</h2>
          <button
            type="button"
            data-help-screen="settings/printers"
            onClick={() => openHelpForScreen("settings/printers")}
            className={LEARN_MORE_CLASS}
          >
            <HelpCircle className="h-3.5 w-3.5" /> Learn more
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
                  onFlash(isUpdate ? "Printer updated and label size detected." : "Printer added and label size detected.");
                } catch (detectErr) {
                  onError(
                    detectErr instanceof Error
                      ? `Printer saved, but ${detectErr.message}`
                      : "Printer saved, but could not auto-detect label size."
                  );
                }
              } else {
                onFlash(isUpdate ? "Printer updated." : "Printer added.");
              }
              resetPrinterForm();
              void qc.invalidateQueries({ queryKey: ["printers"] });
              void qc.invalidateQueries({ queryKey: ["auth-status"] });
            } catch (err) {
              onError(err instanceof Error ? err.message : "Failed to save printer");
            }
          }}
          className="space-y-3"
        >
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder="Printer name"
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 sm:col-span-4`}
            />
            <select
              aria-label="Printer driver"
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
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {kind !== "browser" && (
            <input
              required
              value={pEndpoint}
              onChange={(e) => setPEndpoint(e.target.value)}
              placeholder={kind === "tcp" ? "192.168.1.50:9100" : "http://192.168.1.50:631/ipp/print"}
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0`}
            />
          )}

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select
              aria-label="Label size preset"
              value={pPreset}
              onChange={(e) => applyPreset(e.target.value)}
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 sm:w-auto sm:min-w-52 sm:flex-1`}
            >
              {kind === "ipp" && <option value="auto">Auto-detect...</option>}
              {LABEL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom size...</option>
            </select>

            {pPreset !== "auto" && (
              <div className="flex max-w-full flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  min={minDim}
                  max={maxDim}
                  aria-label="Label width"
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
                  aria-label="Label height"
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
                  aria-label="Dimension unit"
                  value={pUnit}
                  onChange={(e) => setPUnit(e.target.value as "mm" | "in")}
                  className={`${INLINE_INPUT_CLASS} w-18`}
                >
                  <option value="mm">mm</option>
                  <option value="in">in</option>
                </select>
              </div>
            )}

            <div className="flex max-w-full flex-wrap items-center gap-2">
              <select
                aria-label="Printer DPI"
                value={pDPI}
                onChange={(e) => setPDPI(Number(e.target.value))}
                className={`${INLINE_INPUT_CLASS} w-28`}
              >
                <option value={203}>203 DPI</option>
                <option value={300}>300 DPI</option>
              </select>

              {supportsMediaType && (
                <select
                  aria-label="Media type"
                  value={pMediaType}
                  onChange={(e) => setPMediaType(e.target.value as PrinterMediaType)}
                  className={`${INLINE_INPUT_CLASS} w-32`}
                >
                  <option value="die_cut">Die-Cut</option>
                  <option value="continuous">Continuous</option>
                </select>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {editingId != null && (
              <button
                type="button"
                onClick={resetPrinterForm}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <X className="h-3.5 w-3.5" /> Cancel
              </button>
            )}
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
            >
              {editingId != null ? "Save Printer" : "Add Printer"}
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {printers.map((pr) => (
            <div key={pr.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="break-words font-medium text-slate-900 dark:text-white">
                  {pr.name}{" "}
                  <span className="text-xs font-normal text-slate-600 dark:text-slate-400">
                    ({driverLabel(pr.driver)})
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                  <span className="break-all font-mono">{pr.driver === "browser_pdf" ? "Client-side PDF" : pr.endpoint}</span>
                  <span>·</span>
                  <span>
                    {(pr.label_width_mm ?? 57.15).toFixed(1)} × {(pr.label_height_mm ?? 31.75).toFixed(1)} mm
                  </span>
                  <span>·</span>
                  <span>{pr.dpi ?? defaultDPIForDriver(pr.driver)} DPI</span>
                  {driverSupportsMediaType(pr.driver) && (
                    <>
                      <span>·</span>
                      <span>{pr.media_type === "continuous" ? "Continuous" : "Die-Cut"}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={`Edit ${pr.name}`}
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
                        onFlash(`Opened test label PDF for ${pr.name}`);
                      } else {
                        await apiFetch(`/api/printers/${pr.id}/test`, { method: "POST" });
                        onFlash(`Test label sent to ${pr.name}`);
                      }
                    } catch (err) {
                      onError(err instanceof Error ? err.message : "Test print failed");
                    }
                  }}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Printer className="h-3.5 w-3.5" /> Test Print
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${pr.name}`}
                  onClick={async () => {
                    await apiFetch(`/api/printers/${pr.id}`, { method: "DELETE" });
                    void qc.invalidateQueries({ queryKey: ["printers"] });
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
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Label Designer</h2>
            <button
              type="button"
              data-help-screen="settings/label-templates"
              onClick={() => openHelpForScreen("settings/label-templates")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> Learn more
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
                {et}
              </button>
            ))}
          </div>
        </div>

        {/* Live Server-Rendered Preview */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Live Preview ({previewDimensions.width_mm.toFixed(1)} × {previewDimensions.height_mm.toFixed(1)} mm @{" "}
              {previewDimensions.dpi} DPI)
            </span>
            <select
              aria-label="Preview label size"
              value={previewTarget}
              onChange={(e) => setPreviewTarget(e.target.value)}
              className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 text-xs sm:w-auto`}
            >
              {printers.length > 0 && (
                <optgroup label="Configured Printers">
                  {printers.map((pr) => (
                    <option key={pr.id} value={`printer:${pr.id}`}>
                      {pr.name} ({(pr.label_width_mm ?? 57.15).toFixed(1)} × {(pr.label_height_mm ?? 31.75).toFixed(1)} mm)
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Size Presets">
                {LABEL_PRESETS.map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div className="flex min-h-28 items-center justify-center rounded-lg bg-slate-200/70 p-4 dark:bg-slate-900">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={`Live ${activeEntity} label preview`}
                className="max-h-48 max-w-full rounded border border-slate-300 bg-white shadow-sm"
                style={{ imageRendering: "pixelated" }}
              />
            ) : (
              <span className="text-xs text-slate-500">{previewError || "Rendering preview..."}</span>
            )}
          </div>
        </div>

        {/* Cell-Focused 3x3 Label Grid */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              Select a section of the label grid to view, edit, add, or remove its elements.
            </span>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Padding (mm)</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="10"
                aria-label="Label padding"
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
            aria-label="Label layout grid"
            className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-100/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
          >
            {ANCHOR_POSITIONS.map((cell) => {
              const hasQRHere = spec.qr.enabled && spec.qr.position === cell.value;
              const cellFields = spec.fields.filter((f) => f.enabled && f.position === cell.value);
              const isSelected = selectedCell === cell.value;

              return (
                <button
                  key={cell.value}
                  type="button"
                  aria-label={`Select ${cell.label} cell`}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedCell(cell.value)}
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
                    {cell.label}
                  </span>
                  <div className="flex max-w-full flex-wrap gap-1">
                    {hasQRHere && (
                      <span className="inline-flex max-w-full items-center gap-1 break-words rounded bg-slate-200/90 px-1.5 py-0.5 text-[11px] font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                        <QrCode className="h-3 w-3 shrink-0" /> QR Code
                      </span>
                    )}
                    {cellFields.map((f, i) => (
                      <span
                        key={`${f.field}-${i}`}
                        className="inline-flex max-w-full items-center break-words rounded bg-slate-200/90 px-1.5 py-0.5 text-[11px] font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {FIELD_LABELS[f.field]}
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
              {cellLabel(selectedCell)} Elements
            </h3>
            <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
              <select
                aria-label={`Element to add to ${cellLabel(selectedCell)}`}
                value={addChoice}
                onChange={(e) => setAddChoice(e.target.value as AddChoice)}
                className={`${INLINE_INPUT_CLASS} min-w-0 max-w-full flex-1 text-xs sm:flex-initial`}
              >
                {!spec.qr.enabled && <option value="qr">QR Code</option>}
                {ALL_FIELDS.map((fk) => (
                  <option key={fk} value={fk}>
                    {FIELD_LABELS[fk]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddToSelectedCell}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </div>

          {!selectedCellHasQR && selectedCellFields.length === 0 ? (
            <p className="py-2 text-slate-500 dark:text-slate-400">
              No elements in {cellLabel(selectedCell)}. Use Add above to place one here.
            </p>
          ) : (
            <>
              {/* Stacked multi-line element cards (zero horizontal scroll below @[680px]) */}
              <div data-testid="label-elements-mobile-list" className="space-y-2.5 @[680px]:hidden">
                {selectedCellHasQR && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
                        <QrCode className="h-3.5 w-3.5 text-indigo-600" /> QR Code
                      </span>
                      <button
                        type="button"
                        aria-label="Delete QR Code"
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
                        Size
                      </span>
                      <select
                        aria-label="QR size"
                        value={spec.qr.size}
                        onChange={(e) =>
                          setSpec((prev) => ({
                            ...prev,
                            qr: { ...prev.qr, size: e.target.value as LabelTemplateSpec["qr"]["size"] },
                          }))
                        }
                        className={`${INLINE_INPUT_CLASS} min-w-0 max-w-full flex-1 text-xs`}
                      >
                        <option value="sm">Small</option>
                        <option value="md">Medium</option>
                        <option value="lg">Large</option>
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
                          {...mobileSortable.getHandleProps(posInCell, `Drag to reorder ${FIELD_LABELS[f.field]}`)}
                          className="shrink-0 cursor-grab select-none rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing disabled:cursor-default disabled:opacity-30 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                        >
                          <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span className="truncate font-medium text-slate-900 dark:text-white">{FIELD_LABELS[f.field]}</span>
                      </div>
                      <div className="inline-flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Move ${FIELD_LABELS[f.field]} up`}
                          disabled={posInCell === 0}
                          onClick={() => moveCellField(index, -1)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${FIELD_LABELS[f.field]} down`}
                          disabled={posInCell === selectedCellFields.length - 1}
                          onClick={() => moveCellField(index, 1)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${FIELD_LABELS[f.field]}`}
                          onClick={() => updateField(index, { enabled: false })}
                          className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <AlignPicker
                        label={`${FIELD_LABELS[f.field]} alignment`}
                        value={f.align}
                        onChange={(align) => updateField(index, { align })}
                      />
                      <select
                        aria-label={`${FIELD_LABELS[f.field]} font size`}
                        value={f.size}
                        onChange={(e) => updateField(index, { size: e.target.value as LabelTemplateField["size"] })}
                        className={`${INLINE_INPUT_CLASS} min-w-0 text-xs`}
                      >
                        <option value="xs">XS</option>
                        <option value="sm">SM</option>
                        <option value="md">MD</option>
                        <option value="lg">LG</option>
                        <option value="xl">XL</option>
                        <option value="auto">Auto</option>
                      </select>
                      <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={f.bold}
                          onChange={(e) => updateField(index, { bold: e.target.checked })}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        Bold
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        aria-label={`${FIELD_LABELS[f.field]} icon`}
                        value={f.icon || "none"}
                        onChange={(e) => updateField(index, { icon: e.target.value as LabelTemplateField["icon"] })}
                        className={`${INLINE_INPUT_CLASS} w-full max-w-full min-w-0 text-xs`}
                      >
                        <option value="none">No Icon</option>
                        <option value="hourglass">Hourglass</option>
                        <option value="snowflake">Snowflake</option>
                        <option value="calendar">Calendar</option>
                        <option value="box">Box</option>
                        <option value="pin">Pin</option>
                      </select>
                      <input
                        type="text"
                        value={f.prefix || ""}
                        onChange={(e) => updateField(index, { prefix: e.target.value })}
                        placeholder={f.field === "custom_text" ? "Custom text" : "Prefix"}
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
                    <th className="py-1.5 pr-2 font-medium">Element</th>
                    <th className="py-1.5 pr-2 font-medium">Alignment</th>
                    <th className="py-1.5 pr-2 font-medium">Size</th>
                    <th className="py-1.5 pr-2 font-medium">Style</th>
                    <th className="py-1.5 pr-2 font-medium">Prefix</th>
                    <th className="py-1.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {selectedCellHasQR && (
                    <tr>
                      <td className="py-2 pr-2 font-medium text-slate-900 dark:text-white">
                        <span className="inline-flex items-center gap-1.5">
                          <QrCode className="h-3.5 w-3.5 text-indigo-600" /> QR Code
                        </span>
                      </td>
                      <td className="py-2 pr-2 text-slate-400">—</td>
                      <td className="py-2 pr-2">
                        <select
                          aria-label="QR size"
                          value={spec.qr.size}
                          onChange={(e) =>
                            setSpec((prev) => ({
                              ...prev,
                              qr: { ...prev.qr, size: e.target.value as LabelTemplateSpec["qr"]["size"] },
                            }))
                          }
                          className={`${INLINE_INPUT_CLASS} px-2 py-1.5 text-xs`}
                        >
                          <option value="sm">Small</option>
                          <option value="md">Medium</option>
                          <option value="lg">Large</option>
                        </select>
                      </td>
                      <td className="py-2 pr-2 text-slate-400">—</td>
                      <td className="py-2 pr-2 text-slate-400">—</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          aria-label="Delete QR Code"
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
                            {...desktopSortable.getHandleProps(posInCell, `Drag to reorder ${FIELD_LABELS[f.field]}`)}
                            className="shrink-0 cursor-grab select-none rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing disabled:cursor-default disabled:opacity-30 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                          >
                            <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span>{FIELD_LABELS[f.field]}</span>
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <AlignPicker
                          label={`${FIELD_LABELS[f.field]} alignment`}
                          value={f.align}
                          onChange={(align) => updateField(index, { align })}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <select
                          aria-label={`${FIELD_LABELS[f.field]} font size`}
                          value={f.size}
                          onChange={(e) => updateField(index, { size: e.target.value as LabelTemplateField["size"] })}
                          className={`${INLINE_INPUT_CLASS} px-2 py-1.5 text-xs`}
                        >
                          <option value="xs">XS</option>
                          <option value="sm">SM</option>
                          <option value="md">MD</option>
                          <option value="lg">LG</option>
                          <option value="xl">XL</option>
                          <option value="auto">Auto</option>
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
                            Bold
                          </label>
                          <select
                            aria-label={`${FIELD_LABELS[f.field]} icon`}
                            value={f.icon || "none"}
                            onChange={(e) => updateField(index, { icon: e.target.value as LabelTemplateField["icon"] })}
                            className={`${INLINE_INPUT_CLASS} px-2 py-1.5 text-xs`}
                          >
                            <option value="none">No Icon</option>
                            <option value="hourglass">Hourglass</option>
                            <option value="snowflake">Snowflake</option>
                            <option value="calendar">Calendar</option>
                            <option value="box">Box</option>
                            <option value="pin">Pin</option>
                          </select>
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="text"
                          value={f.prefix || ""}
                          onChange={(e) => updateField(index, { prefix: e.target.value })}
                          placeholder={f.field === "custom_text" ? "Custom text" : "Prefix"}
                          className={`${INLINE_INPUT_CLASS} w-24 px-2 py-1.5 text-xs`}
                        />
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Move ${FIELD_LABELS[f.field]} up`}
                            disabled={posInCell === 0}
                            onClick={() => moveCellField(index, -1)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${FIELD_LABELS[f.field]} down`}
                            disabled={posInCell === selectedCellFields.length - 1}
                            onClick={() => moveCellField(index, 1)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${FIELD_LABELS[f.field]}`}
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
                onFlash(`Saved custom ${activeEntity} template.`);
              } catch (err) {
                onError(err instanceof Error ? err.message : "Invalid template");
              }
            }}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
          >
            Save Template
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await apiFetch<{ content: string }>(`/api/label-templates/${activeEntity}`, {
                method: "DELETE",
              });
              setSpec(parseTemplateSpec(res.content));
              void qc.invalidateQueries({ queryKey: ["label-templates"] });
              onFlash(`Reset ${activeEntity} template to built-in default.`);
            }}
            className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset to Default
          </button>
        </div>
      </section>
    </div>
  );
};

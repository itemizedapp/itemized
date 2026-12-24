import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { prepareZXingModule, readBarcodes, type ReaderOptions } from "zxing-wasm/reader";
import zxingReaderWasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import { Camera, Check, Flashlight, FlashlightOff, RefreshCw, Search } from "lucide-react";
import { isMobileDevice } from "../utils/scannerPreferences";
import {
  buildCornerBracketPaths,
  computeScanOverlayGeometry,
  extractNativeDetectorQuad,
  extractZxingQuad,
  type NativeBarcodeHitLike,
  type ScanOverlayGeometry,
} from "./barcodeOverlay";

export { isMobileDevice };

const ZXING_1D_FORMATS: NonNullable<ReaderOptions["formats"]> = [
  "UPCA",
  "UPCE",
  "EAN13",
  "EAN8",
  "Code128",
  "Code39",
  "ITF",
];

const ZXING_BASE_OPTIONS: Omit<ReaderOptions, "formats"> = {
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  maxNumberOfSymbols: 1,
};

const ZXING_READER_OPTIONS_WITH_QR: ReaderOptions = {
  ...ZXING_BASE_OPTIONS,
  formats: ["QRCode", ...ZXING_1D_FORMATS],
};

const ZXING_READER_OPTIONS_1D_ONLY: ReaderOptions = {
  ...ZXING_BASE_OPTIONS,
  formats: ZXING_1D_FORMATS,
};

const NATIVE_1D_FORMATS = [
  "upc_a",
  "upc_e",
  "ean_13",
  "ean_8",
  "code_128",
  "code_39",
  "itf",
];

const NATIVE_ALL_FORMATS = ["qr_code", ...NATIVE_1D_FORMATS];

const MAX_CAPTURE_DIMENSION = 1024;
const WASM_DECODE_INTERVAL_MS = 120;
const SCAN_FEEDBACK_DURATION_MS = 420;

export type ScanSource = "camera" | "manual";

export interface BarcodeScannerHandle {
  focusInput: () => void;
}

interface BarcodeScannerProps {
  onScan: (value: string) => void;
  onScanCapture?: (info: { code: string; source: ScanSource }) => void;
  onInputChange?: (value: string) => void;
  placeholder?: string;
  active?: boolean;
  defaultCameraEnabled?: boolean;
  cameraEnabled?: boolean;
  onCameraEnabledChange?: (enabled: boolean) => void;
  decodeLocked?: boolean;
  allowQrCodes?: boolean;
}

let sharedAudioCtx: AudioContext | null = null;
let sharedAudioCtor: unknown = null;

function getSharedAudioContext(): AudioContext | null {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed" || sharedAudioCtor !== AudioCtx) {
    sharedAudioCtx = new AudioCtx();
    sharedAudioCtor = AudioCtx;
  }
  return sharedAudioCtx;
}

function playScanChime() {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime ?? 0;
    const scheduleTone = (freq: number, start: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      if (typeof osc.frequency?.setValueAtTime === "function") {
        osc.frequency.setValueAtTime(freq, start);
      } else if (osc.frequency) {
        osc.frequency.value = freq;
      }
      if (
        typeof gain.gain?.setValueAtTime === "function" &&
        typeof gain.gain?.exponentialRampToValueAtTime === "function"
      ) {
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      } else if (gain.gain) {
        gain.gain.value = peakGain;
      }
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.005);
    };
    // Soft enveloped rising two-note chime (A5 -> E6) without speaker click artifacts
    scheduleTone(880, now, 0.055, 0.08);
    scheduleTone(1318.5, now + 0.05, 0.075, 0.09);
  } catch {
    // Audio playback may be unavailable in headless environments
  }
}

function triggerHaptic() {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(20);
    }
  } catch {
    // Haptic feedback may be unavailable or blocked
  }
}

function computeCaptureSize(videoWidth: number, videoHeight: number): { width: number; height: number } {
  const longest = Math.max(videoWidth, videoHeight);
  if (longest <= MAX_CAPTURE_DIMENSION) {
    return { width: videoWidth, height: videoHeight };
  }
  const scale = MAX_CAPTURE_DIMENSION / longest;
  return {
    width: Math.max(1, Math.round(videoWidth * scale)),
    height: Math.max(1, Math.round(videoHeight * scale)),
  };
}

function normalizeScanDebounceKey(code: string): string {
  if (/^\d{11,14}$/.test(code)) {
    return code.replace(/^0+/, "") || code;
  }
  return code;
}

export interface ScanFeedbackState {
  id: number;
  overlay: ScanOverlayGeometry | null;
  source: ScanSource;
}

export interface BarcodeCameraViewfinderProps {
  active?: boolean;
  decodeLocked?: boolean;
  allowQrCodes?: boolean;
  onScan?: (value: string) => void;
  onRawDecode?: (value: string, overlay: ScanOverlayGeometry | null) => void;
  scanFeedback?: ScanFeedbackState | null;
  className?: string;
}

export const BarcodeCameraViewfinder: React.FC<BarcodeCameraViewfinderProps> = ({
  active = true,
  decodeLocked = false,
  allowQrCodes = true,
  onScan,
  onRawDecode,
  scanFeedback: controlledScanFeedback,
  className,
}) => {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onRawDecodeRef = useRef(onRawDecode);
  onRawDecodeRef.current = onRawDecode;
  const decodeLockedRef = useRef(decodeLocked);
  decodeLockedRef.current = decodeLocked;
  const allowQrCodesRef = useRef(allowQrCodes);
  allowQrCodesRef.current = allowQrCodes;

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const activeDeviceIdRef = useRef<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [internalScanFeedback, setInternalScanFeedback] = useState<ScanFeedbackState | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const feedbackSeqRef = useRef(0);
  const lastCodeRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const scanFeedback =
    onRawDecode !== undefined ? (controlledScanFeedback ?? null) : internalScanFeedback;

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!active || !video) return;
    try {
      if (decodeLocked) {
        video.pause?.();
      } else if (video.srcObject) {
        const playResult = video.play?.();
        if (playResult && typeof playResult.catch === "function") {
          void playResult.catch(() => {});
        }
      }
    } catch {
      // Ignore playback errors in headless environments
    }
  }, [decodeLocked, active]);

  const handleDecode = (raw: string, overlay: ScanOverlayGeometry | null) => {
    if (onRawDecodeRef.current) {
      onRawDecodeRef.current(raw, overlay);
      return;
    }
    const code = raw.trim();
    if (!code) return;
    const now = Date.now();
    const debounceKey = normalizeScanDebounceKey(code);
    if (lastCodeRef.current.code === debounceKey && now - lastCodeRef.current.at < 1500) {
      return;
    }
    lastCodeRef.current = { code: debounceKey, at: now };
    playScanChime();
    triggerHaptic();
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackSeqRef.current += 1;
    setInternalScanFeedback({ id: feedbackSeqRef.current, overlay, source: "camera" });
    feedbackTimerRef.current = window.setTimeout(() => {
      setInternalScanFeedback(null);
      feedbackTimerRef.current = null;
    }, SCAN_FEEDBACK_DURATION_MS);
    onScanRef.current?.(code);
  };

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let frameId: number | null = null;
    let wasmTimerId: number | null = null;
    let captureCanvas: HTMLCanvasElement | null = null;
    let captureCtx: CanvasRenderingContext2D | null = null;

    async function startCamera() {
      setCameraError(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError(
            window.isSecureContext === false
              ? t("scanner.cameraRequiresHttps")
              : t("scanner.cameraUnavailable")
          );
          return;
        }

        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? {
              deviceId: { exact: selectedDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: "environment",
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };
        const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const track = stream.getVideoTracks()[0];
        const settings = track?.getSettings?.();
        activeDeviceIdRef.current = settings?.deviceId || selectedDeviceId;

        if (navigator.mediaDevices.enumerateDevices) {
          try {
            const allDevices = await navigator.mediaDevices.enumerateDevices();
            const videoInputs = allDevices.filter((d) => d.kind === "videoinput" && d.deviceId);
            if (!cancelled) setDevices(videoInputs);
          } catch {
            // Ignore device enumeration errors if camera stream already started
          }
        }

        const caps = track?.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
        setTorchSupported(Boolean(caps?.torch));

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // autoPlay handles playback; ignore AbortError from concurrent play attempts
        }
        if (cancelled) return;

        // Engine 1: Native hardware-accelerated BarcodeDetector when available
        const win = window as unknown as {
          BarcodeDetector?: {
            new (opts?: { formats?: string[] }): {
              detect: (
                el: HTMLVideoElement
              ) => Promise<Array<NativeBarcodeHitLike & { rawValue?: string; format?: string }>>;
            };
            getSupportedFormats?: () => Promise<string[]>;
          };
        };
        if (win.BarcodeDetector) {
          try {
            let formatsWithQr = NATIVE_ALL_FORMATS;
            let formats1dOnly = NATIVE_1D_FORMATS;
            if (typeof win.BarcodeDetector.getSupportedFormats === "function") {
              const supported = await win.BarcodeDetector.getSupportedFormats();
              const filteredAll = NATIVE_ALL_FORMATS.filter((f) => supported.includes(f));
              if (filteredAll.length > 0) {
                formatsWithQr = filteredAll;
              }
              const filtered1d = NATIVE_1D_FORMATS.filter((f) => supported.includes(f));
              if (filtered1d.length > 0) {
                formats1dOnly = filtered1d;
              }
            }
            if (!cancelled) {
              const detectorWithQr = new win.BarcodeDetector({ formats: formatsWithQr });
              const detector1dOnly = new win.BarcodeDetector({ formats: formats1dOnly });
              const loop = async () => {
                if (cancelled || !videoRef.current) return;
                if (!decodeLockedRef.current && videoRef.current.readyState >= 2) {
                  try {
                    const qrAllowed = allowQrCodesRef.current;
                    const detector = qrAllowed ? detectorWithQr : detector1dOnly;
                    const hits = await detector.detect(videoRef.current);
                    const hit = hits.find(
                      (h) => h.rawValue && (qrAllowed || h.format !== "qr_code")
                    );
                    if (hit?.rawValue && !cancelled && !decodeLockedRef.current) {
                      const videoEl = videoRef.current;
                      const overlay = videoEl
                        ? computeScanOverlayGeometry(
                            extractNativeDetectorQuad(hit),
                            { width: videoEl.videoWidth, height: videoEl.videoHeight },
                            { width: videoEl.clientWidth, height: videoEl.clientHeight }
                          )
                        : null;
                      handleDecode(hit.rawValue, overlay);
                    }
                  } catch {
                    // Ignore transient frame errors
                  }
                }
                if (!cancelled) {
                  frameId = requestAnimationFrame(loop);
                }
              };
              frameId = requestAnimationFrame(loop);
            }
          } catch {
            // Fall through to self-hosted ZXing-WASM engine
          }
        }

        // Engine 2: Self-hosted ZXing-C++ WebAssembly decoder (primary engine on iOS Safari)
        try {
          await prepareZXingModule({
            overrides: {
              locateFile: () => zxingReaderWasmUrl,
            },
            fireImmediately: true,
          });
        } catch (err) {
          if (!cancelled) {
            setCameraError(
              t("scanner.decoderInitFailed", {
                error: err instanceof Error ? err.message : t("scanner.unknownError"),
              })
            );
          }
          return;
        }
        if (cancelled) return;

        const decodeWasmFrame = async () => {
          if (cancelled) return;
          const el = videoRef.current;
          if (!decodeLockedRef.current && el && el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0) {
            try {
              const { width, height } = computeCaptureSize(el.videoWidth, el.videoHeight);
              if (!captureCanvas) {
                captureCanvas = document.createElement("canvas");
                captureCtx = captureCanvas.getContext("2d", { willReadFrequently: true });
              }
              if (captureCanvas.width !== width || captureCanvas.height !== height) {
                captureCanvas.width = width;
                captureCanvas.height = height;
              }
              if (captureCtx) {
                captureCtx.drawImage(el, 0, 0, width, height);
                const imageData = captureCtx.getImageData(0, 0, width, height);
                const readerOptions = allowQrCodesRef.current
                  ? ZXING_READER_OPTIONS_WITH_QR
                  : ZXING_READER_OPTIONS_1D_ONLY;
                const results = await readBarcodes(imageData, readerOptions);
                if (!cancelled && !decodeLockedRef.current && results[0]?.text) {
                  const overlay = computeScanOverlayGeometry(
                    extractZxingQuad(results[0].position),
                    { width, height },
                    { width: el.clientWidth, height: el.clientHeight }
                  );
                  handleDecode(results[0].text, overlay);
                }
              }
            } catch {
              // Ignore transient frame errors and keep scanning
            }
          }
          if (!cancelled) {
            wasmTimerId = window.setTimeout(() => {
              void decodeWasmFrame();
            }, WASM_DECODE_INTERVAL_MS);
          }
        };
        wasmTimerId = window.setTimeout(() => {
          void decodeWasmFrame();
        }, WASM_DECODE_INTERVAL_MS);
      } catch (err) {
        if (!cancelled) {
          setCameraError(err instanceof Error ? err.message : t("scanner.unableToStartCamera"));
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (frameId !== null) cancelAnimationFrame(frameId);
      if (wasmTimerId !== null) window.clearTimeout(wasmTimerId);
      captureCanvas = null;
      captureCtx = null;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setTorchOn(false);
    };
  }, [active, selectedDeviceId]);

  const switchCamera = () => {
    if (devices.length <= 1) return;
    const currentId = activeDeviceIdRef.current;
    const currentIdx = currentId ? devices.findIndex((d) => d.deviceId === currentId) : -1;
    const nextDevice = devices[(currentIdx + 1) % devices.length];
    if (nextDevice?.deviceId) {
      setSelectedDeviceId(nextDevice.deviceId);
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore unsupported torch constraint
    }
  };

  const spatialOverlay = scanFeedback?.overlay ?? null;
  const reticleFallbackActive = Boolean(scanFeedback && !spatialOverlay);

  return (
    <div className={className ?? "relative overflow-hidden rounded-xl border border-slate-800 bg-black"}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="h-52 w-full object-cover"
      />

      {/* Subtle idle corner reticle + center-reticle fallback */}
      <div
        data-testid="scan-reticle"
        data-reticle-active={reticleFallbackActive ? "true" : "false"}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center transition-opacity duration-150 ${
          spatialOverlay ? "opacity-25" : "opacity-100"
        }`}
      >
        <div
          className={`relative h-24 w-48 sm:w-56 ${
            reticleFallbackActive ? "scan-reticle-snap" : ""
          }`}
        >
          <span
            className={`absolute left-0 top-0 h-4 w-4 rounded-tl-md border-l-2 border-t-2 transition-colors duration-150 ${
              reticleFallbackActive
                ? "border-emerald-400 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                : "border-white/45 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
            }`}
          />
          <span
            className={`absolute right-0 top-0 h-4 w-4 rounded-tr-md border-r-2 border-t-2 transition-colors duration-150 ${
              reticleFallbackActive
                ? "border-emerald-400 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                : "border-white/45 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
            }`}
          />
          <span
            className={`absolute bottom-0 left-0 h-4 w-4 rounded-bl-md border-b-2 border-l-2 transition-colors duration-150 ${
              reticleFallbackActive
                ? "border-emerald-400 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                : "border-white/45 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
            }`}
          />
          <span
            className={`absolute bottom-0 right-0 h-4 w-4 rounded-br-md border-b-2 border-r-2 transition-colors duration-150 ${
              reticleFallbackActive
                ? "border-emerald-400 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                : "border-white/45 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]"
            }`}
          />
        </div>
      </div>

      {scanFeedback && spatialOverlay && (
        <div
          key={scanFeedback.id}
          data-testid="scan-lockon-overlay"
          data-lockon-mode="spatial"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
        >
          <svg
            viewBox={`0 0 ${spatialOverlay.viewWidth} ${spatialOverlay.viewHeight}`}
            className="h-full w-full overflow-visible"
          >
            <defs>
              <filter
                id={`scan-lockon-shadow-${scanFeedback.id}`}
                x="-20%"
                y="-20%"
                width="140%"
                height="140%"
              >
                <feDropShadow
                  dx="0"
                  dy="1"
                  stdDeviation="2"
                  floodColor="#000000"
                  floodOpacity="0.8"
                />
              </filter>
            </defs>
            <polygon
              points={spatialOverlay.corners
                .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
                .join(" ")}
              className="scan-lockon-fill fill-emerald-400"
            />
            <g
              className="scan-lockon-brackets"
              filter={`url(#scan-lockon-shadow-${scanFeedback.id})`}
            >
              {buildCornerBracketPaths(spatialOverlay.corners).map((d, idx) => (
                <path
                  key={idx}
                  d={d}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth={3.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </g>
          </svg>
          <div
            data-testid="scan-lockon-check"
            className="scan-lockon-badge absolute flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg ring-2 ring-white/90"
            style={{
              left: `${spatialOverlay.badgePoint.x}px`,
              top: `${spatialOverlay.badgePoint.y}px`,
            }}
          >
            <Check className="h-3.5 w-3.5 stroke-[3]" />
          </div>
        </div>
      )}

      {scanFeedback && !spatialOverlay && (
        <div
          key={scanFeedback.id}
          data-testid="scan-lockon-overlay"
          data-lockon-mode="reticle"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10"
        >
          <div
            data-testid="scan-lockon-check"
            className="scan-lockon-badge absolute left-1/2 top-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg ring-2 ring-white/90"
          >
            <Check className="h-4 w-4 stroke-[3]" />
          </div>
        </div>
      )}

      <div className="absolute right-2 top-2 z-20 flex gap-2">
        {torchSupported && (
          <button
            type="button"
            onClick={toggleTorch}
            aria-label={t("scanner.toggleTorch")}
            className="rounded-full bg-slate-900/80 p-2 text-slate-100 hover:bg-slate-800"
          >
            {torchOn ? <Flashlight className="h-4 w-4 text-amber-400" /> : <FlashlightOff className="h-4 w-4" />}
          </button>
        )}
        {devices.length > 1 && (
          <button
            type="button"
            onClick={switchCamera}
            aria-label={t("scanner.switchCamera")}
            className="rounded-full bg-slate-900/80 p-2 text-slate-100 hover:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        )}
      </div>
      {cameraError && (
        <div className="bg-rose-950/90 px-3 py-2 text-xs text-rose-200">{cameraError}</div>
      )}
    </div>
  );
};

export const BarcodeScanner = React.forwardRef<BarcodeScannerHandle, BarcodeScannerProps>(({
  onScan,
  onScanCapture,
  onInputChange,
  placeholder,
  active = true,
  defaultCameraEnabled = false,
  cameraEnabled: controlledCameraEnabled,
  onCameraEnabledChange,
  decodeLocked = false,
  allowQrCodes = true,
}, ref) => {
  const { t } = useTranslation();
  const resolvedPlaceholder = placeholder ?? t("scanner.inputPlaceholder");
  const inputRef = useRef<HTMLInputElement | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      focusInput: () => {
        inputRef.current?.focus();
      },
    }),
    []
  );
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onScanCaptureRef = useRef(onScanCapture);
  onScanCaptureRef.current = onScanCapture;
  const feedbackTimerRef = useRef<number | null>(null);
  const feedbackSeqRef = useRef(0);

  const [uncontrolledCameraEnabled, setUncontrolledCameraEnabled] = useState(defaultCameraEnabled);
  const cameraEnabled = controlledCameraEnabled ?? uncontrolledCameraEnabled;
  const [manualInput, setManualInput] = useState("");
  const [scanFeedback, setScanFeedback] = useState<ScanFeedbackState | null>(null);
  const lastCodeRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  const triggerScanFeedback = (overlay: ScanOverlayGeometry | null, source: ScanSource) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackSeqRef.current += 1;
    setScanFeedback({ id: feedbackSeqRef.current, overlay, source });
    feedbackTimerRef.current = window.setTimeout(() => {
      setScanFeedback(null);
      feedbackTimerRef.current = null;
    }, SCAN_FEEDBACK_DURATION_MS);
  };

  const emitScan = (raw: string, source: ScanSource, overlay: ScanOverlayGeometry | null) => {
    const code = raw.trim();
    if (!code) return;
    const now = Date.now();
    const debounceKey = normalizeScanDebounceKey(code);
    if (lastCodeRef.current.code === debounceKey && now - lastCodeRef.current.at < 1500) {
      return;
    }
    lastCodeRef.current = { code: debounceKey, at: now };
    playScanChime();
    triggerHaptic();
    triggerScanFeedback(overlay, source);
    onScanCaptureRef.current?.({ code, source });
    onScanRef.current(code);
  };

  const toggleCamera = () => {
    const next = !cameraEnabled;
    if (controlledCameraEnabled === undefined) {
      setUncontrolledCameraEnabled(next);
    }
    onCameraEnabledChange?.(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    emitScan(manualInput, "manual", null);
    setManualInput("");
    onInputChange?.("");
  };

  const inputHighlightActive = Boolean(scanFeedback && !cameraEnabled);

  return (
    <div className="space-y-3">
      <form
        onSubmit={handleSubmit}
        data-testid="scanner-bar"
        data-scan-feedback={scanFeedback ? "true" : "false"}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          {scanFeedback ? (
            <Check
              key={scanFeedback.id}
              data-testid="scanner-bar-check-icon"
              className="scan-bar-check-pop pointer-events-none absolute left-3 top-1/2 h-4 w-4 text-emerald-500 dark:text-emerald-400"
            />
          ) : (
            <Search
              data-testid="scanner-bar-search-icon"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
          )}
          <input
            ref={inputRef}
            type="text"
            value={manualInput}
            onChange={(e) => {
              setManualInput(e.target.value);
              onInputChange?.(e.target.value);
            }}
            placeholder={resolvedPlaceholder}
            aria-label={t("scanner.inputAria")}
            autoFocus={!defaultCameraEnabled}
            className={`w-full rounded-lg border bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 transition-colors duration-150 focus:outline-none dark:bg-slate-900 dark:text-slate-100 dark:placeholder-slate-500 ${
              inputHighlightActive
                ? "border-emerald-500 dark:border-emerald-400"
                : "border-slate-300 focus:border-indigo-600 dark:border-slate-700 dark:focus:border-indigo-500"
            }`}
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 dark:hover:bg-indigo-500"
        >
          {t("scanner.go")}
        </button>
        <button
          type="button"
          onClick={toggleCamera}
          aria-label={cameraEnabled ? t("scanner.stopCamera") : t("scanner.startCamera")}
          className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium ${
            cameraEnabled
              ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/60 dark:bg-emerald-500/15 dark:text-emerald-300"
              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          }`}
        >
          <Camera className="h-4 w-4" />
          <span className="hidden sm:inline">{cameraEnabled ? t("scanner.cameraOn") : t("scanner.camera")}</span>
        </button>
      </form>

      {cameraEnabled && (
        <BarcodeCameraViewfinder
          active={active && cameraEnabled}
          decodeLocked={decodeLocked}
          allowQrCodes={allowQrCodes}
          scanFeedback={scanFeedback}
          onRawDecode={(raw, overlay) => emitScan(raw, "camera", overlay)}
        />
      )}
    </div>
  );
});

BarcodeScanner.displayName = "BarcodeScanner";

# Design

## Context

See `proposal.md` for motivation. Currently, `web/src/components/BarcodeScanner.tsx` runs two live decode engines against a `<video className="h-52 w-full object-cover">` stream:
- Native `window.BarcodeDetector` (`detect(video)` returning `rawValue`, `format`, `cornerPoints`, `boundingBox`) on supported browsers.
- Self-hosted `zxing-wasm/reader` (`readBarcodes(imageData, ...)` returning `text`, `format`, `position`) on a downscaled capture canvas (`MAX_CAPTURE_DIMENSION = 1024`, `WASM_DECODE_INTERVAL_MS = 120`) as the primary engine on iOS Safari and fallback elsewhere.

`ScannerDrawer.tsx` currently passes `flashOnScan={mode === "consume"}` and calls `pauseCameraForPurchase()` synchronously during `handleScan`, while `BarcodeScanModal.tsx` calls `onClose()` synchronously inside `onScan`.

## Goals / Non-Goals

**Goals:**
- Provide instant, physical, and crisp spatial lock-on feedback on the actual decoded barcode (or center-reticle fallback) across every scan workflow without covering the video feed in a green tint.
- Separate **capture-time feedback** (immediate at decode, emerald lock-on + minimal check + chime + haptic) from **resolution outcome** (known/unrecognized/error cards below), so feedback never lags behind `/api/scan/resolve`.
- Hold the locked-on viewfinder beat for ~220ms before collapsing the camera in `Purchase` mode or closing `BarcodeScanModal`, while locking out duplicate frame decodes at `t = 0ms` and running `/api/scan/resolve` in parallel.

**Non-Goals:**
- Adding barcode value text pills inside the viewfinder overlay (the resolved product/barcode appears directly below; keeping the badge minimal avoids clutter).
- Introducing external animation libraries (pure React + SVG + CSS keyframes in `web/src/index.css` keep bundle size and runtime overhead minimal).
- Changing backend `/api/scan/resolve` or duplicate-scan debounce semantics.

## Decisions

### 1. Pure Geometry & `object-cover` Projection (`web/src/components/barcodeOverlay.ts`)
- **Decision**: Extract coordinate normalization, `object-cover` projection, and thin-1D-strip expansion into a pure TypeScript module with no DOM dependencies.
- **Coordinate mapping**:
  - `zxing-wasm` reports `position` (`topLeft`, `topRight`, `bottomRight`, `bottomLeft`) in capture-canvas pixel coordinates (`sourceWidth` x `sourceHeight` from `computeCaptureSize`).
  - Native `BarcodeDetector` reports `cornerPoints` (or `boundingBox` fallback) in intrinsic video coordinates (`videoWidth` x `videoHeight`).
  - Both map into displayed viewfinder CSS pixels (`viewWidth` x `viewHeight`) via `object-cover` math:
    `scale = Math.max(viewWidth / sourceWidth, viewHeight / sourceHeight)`
    `offsetX = (sourceWidth * scale - viewWidth) / 2`
    `offsetY = (sourceHeight * scale - viewHeight) / 2`
    `px = x * scale - offsetX`, `py = y * scale - offsetY`.
- **Thin 1D strip expansion**:
  - 1D decoders often return a collinear or near-zero-height quad along a single scanline across UPC/EAN/Code128 bars.
  - Project the 4 points into the barcode's oriented axes (edge vector `u` along the longest span and perpendicular unit normal `v`). Enforce a minimum perpendicular span (`Math.max(height, Math.min(56, Math.max(36, width * 0.35)))`) plus subtle padding (`~8px` on each side), then clamp corners into the visible viewport bounds.
  - If coordinates are missing, non-finite, zero-area/collinear along both axes, or project entirely outside the viewport (or if `clientWidth`/`clientHeight` are `0` in headless/jsdom environments), return `null` so the UI cleanly falls back to the center reticle.
- **Alternative considered**: Rendering a simple axis-aligned `<div>` box. Rejected because phone scans frequently hold barcodes at an angle; an oriented 4-point quad in an SVG overlay tracks tilted barcodes and QR codes cleanly.

### 2. SVG Spatial Overlay & CSS Choreography (`BarcodeScanner.tsx` + `web/src/index.css`)
- **Decision**: Render an absolute `pointer-events-none` SVG overlay inside the camera container with:
  - **Idle state**: Subtle dark-translucent / crisp-white muted 4-corner framing brackets in the center (`~56%` width, `~48%` height) so the viewfinder feels purposeful without obscuring the live image.
  - **Active lock-on (`scanEvent` keyed by incrementing `id`)**:
    - When `quad !== null`: render 4 crisp emerald (`#34d399`) corner L-brackets computed along each corner's adjacent edges, wrapped with a dark drop-shadow filter/stroke for high contrast against white product packaging, a very faint translucent emerald fill pulse (`~0.12` peak opacity), and a minimal floating emerald checkmark circle (`24px`) anchored cleanly above/beside the quad (clamped inside the viewfinder).
    - When `quad === null`: snap the center reticle brackets to emerald with a brief inward spring and show the minimal floating emerald checkmark circle at the center.
  - **Keyed re-trigger**: Incrementing `scanEvent.id` (`key={scanEvent.id}`) guarantees rapid consecutive scans restart CSS keyframe animations cleanly (`~420ms` total) without blocking subsequent reads.
  - **Reduced motion**: `@media (prefers-reduced-motion: reduce)` replaces spring overshoot (`scale`) with calm opacity fade transitions.

### 3. Clean Scanner Entry Bar Confirmation (`BarcodeScanner.tsx`)
- **Decision**: Remove the `bg-emerald-500/20 ring-2 ring-emerald-400` classes from `<form>` and the emerald background wash from `<input>`.
- **Behavior**:
  - On any accepted scan (`emitScan`), briefly swap the leading `Search` icon inside the input to an emerald `Check` icon (`~420ms`).
  - Only when `!cameraEnabled` (HID wedge or manual entry with no viewfinder visible), apply a subtle single-border emerald highlight (`border-emerald-500 dark:border-emerald-400`) on `<input>` for the same duration.

### 4. Immediate Decode Lockout & ~220ms Hold (`BarcodeScanner.tsx`, `ScannerDrawer.tsx`, `BarcodeScanModal.tsx`)
- **Decision**: Avoid delaying `/api/scan/resolve`; only delay tearing down the `<video>` element or closing the modal by up to `220ms`.
- **Mechanism**:
  - `BarcodeScanner` accepts an optional `decodeLocked?: boolean` prop (or internal lockout alongside parent control) that prevents `BarcodeDetector` and `zxing-wasm` loops from emitting new frames while `decodeLocked` is `true`, and optionally pauses `<video>` playback cleanly during the brief hold so the locked-on frame stays steady.
  - In `ScannerDrawer`: when `mode === "purchase"` and `cameraEnabled` is `true`, `handleScan` records `scanCapturedAt = Date.now()` and activates decode lockout immediately (`t = 0ms`), then fires `/api/scan/resolve` without waiting. `pauseCameraForPurchase()` schedules collapsing the camera (`setCameraEnabled(false)`) after `Math.max(0, 220 - (Date.now() - scanCapturedAt))`.
  - If `/api/scan/resolve` fails (or if the user manually toggles the camera), the pending collapse timer is cancelled and decode lockout clears so the camera stays on and usable.
  - In `BarcodeScanModal`: on camera capture, `BarcodeScanner` locks decoding immediately and `BarcodeScanModal` waits `220ms` before invoking `onCapture(code)` / `onClose()` (or fires `onCapture` and closes after `220ms`, cancelling the timer on unmount/manual close). Manual text/HID submission when the camera is off can close immediately without waiting `220ms`.
  - Retire the Consume-only `flashOnScan` prop (or keep it defaulted to `true` across all instances if backwards compatibility is desired, while removing `flashOnScan={mode === "consume"}` in `ScannerDrawer.tsx`). Removing `flashOnScan` in favor of always-on crisp micro-interactions keeps the API clean and avoids dead flags.

### 5. Two-Note Rising Chime & Haptics (`BarcodeScanner.tsx`)
- **Decision**: Maintain a module-level lazy `AudioContext` reference (resuming via `.resume()` if `"suspended"`) instead of instantiating and leaking a new `AudioContext` on every scan.
- **Audio envelope**: Schedule two short notes—e.g. `880 Hz` (A5, `0–55ms`) followed by `1318.5 Hz` (E6, `50–125ms`)—using a smooth `GainNode` ramp (`0.0001 -> 0.08` over ~8ms attack, exponential decay to `0.0001`), eliminating the speaker click/pop caused by abrupt `osc.stop()`.
- **Haptics**: Call `navigator.vibrate?.(20)` inside a `try/catch` alongside the chime.

## Risks / Trade-offs

- **iOS Safari lacks `navigator.vibrate`**: → Guarded optional call (`navigator.vibrate?.(20)`) degrades gracefully; iOS users still get the crisp spatial lock-on, check icon, and two-note chime.
- **Multi-pass frame mismatch during rapid camera movement**: If a user whips the phone fast between frame capture and `readBarcodes` completion, the bracket may lag by one frame (`~100ms`). → Freezing/pausing `<video>` or keeping the animation crisp and short (`~420ms` fade-out) keeps it natural; on Purchase/modal hold, pausing `<video>` during the `220ms` beat guarantees the bracket stays pinned directly over the barcode.
- **Tests in jsdom lack real video dimensions (`videoWidth === 0`, `clientWidth === 0`)**: → `barcodeOverlay.ts` returns `null` cleanly for zero-sized viewports, falling back to the center reticle so existing and new Vitest tests work deterministically with fake timers.

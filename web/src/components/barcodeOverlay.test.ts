import { describe, expect, it } from "vitest";
import {
  buildCornerBracketPaths,
  computeScanOverlayGeometry,
  extractNativeDetectorQuad,
  extractZxingQuad,
  projectPointObjectCover,
} from "./barcodeOverlay";

describe("barcodeOverlay", () => {
  it("projects points through object-cover scaling and centered cropping for landscape and portrait viewports", () => {
    // Source 1280x720 (16:9) inside wider/shorter 400x208 (h-52) container:
    // scale = max(400/1280, 208/720) = 0.3125; height scaled = 225 => offsetY = (225 - 208)/2 = 8.5
    const landscapeCenter = projectPointObjectCover(
      { x: 640, y: 360 },
      { width: 1280, height: 720 },
      { width: 400, height: 208 }
    );
    expect(landscapeCenter.x).toBeCloseTo(200, 3);
    expect(landscapeCenter.y).toBeCloseTo(104, 3);

    const landscapeTopLeft = projectPointObjectCover(
      { x: 0, y: 0 },
      { width: 1280, height: 720 },
      { width: 400, height: 208 }
    );
    expect(landscapeTopLeft.x).toBeCloseTo(0, 3);
    expect(landscapeTopLeft.y).toBeCloseTo(-8.5, 3);

    // Portrait source 720x1280 inside 400x208 container:
    // scale = max(400/720, 208/1280) = 400/720 = 0.5556; height scaled = 711.11 => offsetY = 251.555...
    const portraitCenter = projectPointObjectCover(
      { x: 360, y: 640 },
      { width: 720, height: 1280 },
      { width: 400, height: 208 }
    );
    expect(portraitCenter.x).toBeCloseTo(200, 3);
    expect(portraitCenter.y).toBeCloseTo(104, 3);
  });

  it("expands thin horizontal and rotated 1D barcode strips perpendicular to their long axis", () => {
    // Thin horizontal scanline strip across 1000x500 source in 500x250 view (scale 0.5)
    const horizontal = computeScanOverlayGeometry(
      [
        { x: 300, y: 250 },
        { x: 700, y: 250 },
        { x: 700, y: 252 },
        { x: 300, y: 252 },
      ],
      { width: 1000, height: 500 },
      { width: 500, height: 250 }
    );
    expect(horizontal).not.toBeNull();
    const hYs = horizontal!.corners.map((c) => c.y);
    const hHeight = Math.max(...hYs) - Math.min(...hYs);
    const hXs = horizontal!.corners.map((c) => c.x);
    const hWidth = Math.max(...hXs) - Math.min(...hXs);
    expect(hWidth).toBeCloseTo(216, 1); // 200px + 2*8px padding
    expect(hHeight).toBeGreaterThanOrEqual(52); // minShort >= 56 for 200px wide + padding

    // Rotated 45-deg thin 1D strip
    const rotated = computeScanOverlayGeometry(
      [
        { x: 400, y: 200 },
        { x: 560, y: 360 },
        { x: 561, y: 361 },
        { x: 401, y: 201 },
      ],
      { width: 1000, height: 500 },
      { width: 500, height: 250 }
    );
    expect(rotated).not.toBeNull();
    const edge01 = Math.hypot(
      rotated!.corners[1].x - rotated!.corners[0].x,
      rotated!.corners[1].y - rotated!.corners[0].y
    );
    const edge12 = Math.hypot(
      rotated!.corners[2].x - rotated!.corners[1].x,
      rotated!.corners[2].y - rotated!.corners[1].y
    );
    expect(edge01).toBeGreaterThan(100);
    expect(edge12).toBeGreaterThanOrEqual(48);
  });

  it("preserves rotated 2D QR code quads and clamps to viewport bounds", () => {
    const qr = computeScanOverlayGeometry(
      [
        { x: 480, y: 120 },
        { x: 640, y: 160 },
        { x: 600, y: 320 },
        { x: 440, y: 280 },
      ],
      { width: 1000, height: 500 },
      { width: 500, height: 250 }
    );
    expect(qr).not.toBeNull();
    for (const c of qr!.corners) {
      expect(c.x).toBeGreaterThanOrEqual(4);
      expect(c.x).toBeLessThanOrEqual(496);
      expect(c.y).toBeGreaterThanOrEqual(4);
      expect(c.y).toBeLessThanOrEqual(246);
    }
    expect(qr!.badgePoint.y).toBeLessThan(qr!.corners[0].y);
  });

  it("extracts quads from zxing position and native BarcodeDetector cornerPoints or boundingBox", () => {
    expect(
      extractZxingQuad({
        topLeft: { x: 1, y: 2 },
        topRight: { x: 10, y: 2 },
        bottomRight: { x: 10, y: 8 },
        bottomLeft: { x: 1, y: 8 },
      })
    ).toHaveLength(4);
    expect(extractZxingQuad({ topLeft: { x: 1, y: 2 } })).toBeNull();

    expect(
      extractNativeDetectorQuad({
        cornerPoints: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 10 },
          { x: 0, y: 10 },
        ],
      })
    ).toHaveLength(4);

    expect(
      extractNativeDetectorQuad({
        boundingBox: { x: 10, y: 20, width: 100, height: 40 },
      })
    ).toEqual([
      { x: 10, y: 20 },
      { x: 110, y: 20 },
      { x: 110, y: 60 },
      { x: 10, y: 60 },
    ]);
  });

  it("returns null for missing, zero-area, zero-viewport, or off-screen geometry", () => {
    expect(computeScanOverlayGeometry(null, { width: 1000, height: 500 }, { width: 400, height: 200 })).toBeNull();
    expect(
      computeScanOverlayGeometry(
        [
          { x: 100, y: 100 },
          { x: 100, y: 100 },
          { x: 100, y: 100 },
          { x: 100, y: 100 },
        ],
        { width: 1000, height: 500 },
        { width: 400, height: 200 }
      )
    ).toBeNull();
    expect(
      computeScanOverlayGeometry(
        [
          { x: 100, y: 100 },
          { x: 300, y: 100 },
          { x: 300, y: 150 },
          { x: 100, y: 150 },
        ],
        { width: 1000, height: 500 },
        { width: 0, height: 0 }
      )
    ).toBeNull();
    expect(
      computeScanOverlayGeometry(
        [
          { x: 2000, y: 100 },
          { x: 2200, y: 100 },
          { x: 2200, y: 150 },
          { x: 2000, y: 150 },
        ],
        { width: 1000, height: 500 },
        { width: 400, height: 200 }
      )
    ).toBeNull();
  });

  it("builds 4 SVG corner bracket paths without crossing opposite arms", () => {
    const paths = buildCornerBracketPaths([
      { x: 50, y: 50 },
      { x: 200, y: 50 },
      { x: 200, y: 110 },
      { x: 50, y: 110 },
    ]);
    expect(paths).toHaveLength(4);
    for (const d of paths) {
      expect(d).toMatch(/^M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+$/);
    }
  });
});

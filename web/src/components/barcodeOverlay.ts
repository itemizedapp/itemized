export interface Point2D {
  x: number;
  y: number;
}

export type Quad2D = [Point2D, Point2D, Point2D, Point2D];

export interface Size2D {
  width: number;
  height: number;
}

export interface ScanOverlayGeometry {
  corners: Quad2D;
  badgePoint: Point2D;
  viewWidth: number;
  viewHeight: number;
}

export interface ZxingPositionLike {
  topLeft?: Point2D;
  topRight?: Point2D;
  bottomRight?: Point2D;
  bottomLeft?: Point2D;
}

export interface NativeBarcodeHitLike {
  cornerPoints?: ReadonlyArray<Point2D>;
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

function isFinitePoint(p: Point2D | undefined | null): p is Point2D {
  return Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.y));
}

function clamp(val: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2;
  return Math.max(min, Math.min(max, val));
}

/**
 * Maps a point from decoded image/video coordinates into displayed CSS coordinates
 * inside a container styled with `object-fit: cover`.
 */
export function projectPointObjectCover(
  point: Point2D,
  source: Size2D,
  view: Size2D
): Point2D {
  const scale = Math.max(view.width / source.width, view.height / source.height);
  const offsetX = (source.width * scale - view.width) / 2;
  const offsetY = (source.height * scale - view.height) / 2;
  return {
    x: point.x * scale - offsetX,
    y: point.y * scale - offsetY,
  };
}

export function extractZxingQuad(position?: ZxingPositionLike | null): Quad2D | null {
  if (!position) return null;
  const { topLeft, topRight, bottomRight, bottomLeft } = position;
  if (
    !isFinitePoint(topLeft) ||
    !isFinitePoint(topRight) ||
    !isFinitePoint(bottomRight) ||
    !isFinitePoint(bottomLeft)
  ) {
    return null;
  }
  return [
    { x: topLeft.x, y: topLeft.y },
    { x: topRight.x, y: topRight.y },
    { x: bottomRight.x, y: bottomRight.y },
    { x: bottomLeft.x, y: bottomLeft.y },
  ];
}

export function extractNativeDetectorQuad(hit?: NativeBarcodeHitLike | null): Quad2D | null {
  if (!hit) return null;
  if (hit.cornerPoints && hit.cornerPoints.length >= 4) {
    const [p0, p1, p2, p3] = hit.cornerPoints;
    if (isFinitePoint(p0) && isFinitePoint(p1) && isFinitePoint(p2) && isFinitePoint(p3)) {
      return [
        { x: p0.x, y: p0.y },
        { x: p1.x, y: p1.y },
        { x: p2.x, y: p2.y },
        { x: p3.x, y: p3.y },
      ];
    }
  }
  const box = hit.boundingBox;
  if (
    box &&
    Number.isFinite(box.x) &&
    Number.isFinite(box.y) &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height) &&
    (box.width > 0 || box.height > 0)
  ) {
    return [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
      { x: box.x, y: box.y + box.height },
    ];
  }
  return null;
}

/**
 * Projects a raw barcode quad into displayed viewfinder coordinates, expanding thin 1D
 * scanline strips perpendicular to their long axis and clamping cleanly within the viewport.
 * Returns null if coordinates are missing, degenerate, or fall outside the viewport.
 */
export function computeScanOverlayGeometry(
  rawQuad: Quad2D | null,
  source: Size2D,
  view: Size2D
): ScanOverlayGeometry | null {
  if (
    !rawQuad ||
    !Number.isFinite(source.width) ||
    !Number.isFinite(source.height) ||
    !Number.isFinite(view.width) ||
    !Number.isFinite(view.height) ||
    source.width <= 0 ||
    source.height <= 0 ||
    view.width <= 0 ||
    view.height <= 0
  ) {
    return null;
  }

  const projected = rawQuad.map((pt) => projectPointObjectCover(pt, source, view)) as Quad2D;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of projected) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (maxX <= 0 || minX >= view.width || maxY <= 0 || minY >= view.height) {
    return null;
  }

  const centroid: Point2D = {
    x: (projected[0].x + projected[1].x + projected[2].x + projected[3].x) / 4,
    y: (projected[0].y + projected[1].y + projected[2].y + projected[3].y) / 4,
  };

  // Pick longest edge among the 4 quad sides to establish barcode orientation;
  // fall back to diagonals only if all edges are tiny.
  const edgeCandidates: Point2D[] = [
    { x: projected[1].x - projected[0].x, y: projected[1].y - projected[0].y },
    { x: projected[2].x - projected[1].x, y: projected[2].y - projected[1].y },
    { x: projected[3].x - projected[2].x, y: projected[3].y - projected[2].y },
    { x: projected[0].x - projected[3].x, y: projected[0].y - projected[3].y },
  ];
  let bestVec = edgeCandidates[0];
  let bestLen = 0;
  for (const vec of edgeCandidates) {
    const len = Math.hypot(vec.x, vec.y);
    if (len > bestLen) {
      bestLen = len;
      bestVec = vec;
    }
  }
  if (bestLen < 4) {
    const diagCandidates: Point2D[] = [
      { x: projected[2].x - projected[0].x, y: projected[2].y - projected[0].y },
      { x: projected[3].x - projected[1].x, y: projected[3].y - projected[1].y },
    ];
    for (const vec of diagCandidates) {
      const len = Math.hypot(vec.x, vec.y);
      if (len > bestLen) {
        bestLen = len;
        bestVec = vec;
      }
    }
  }
  if (bestLen < 4) {
    return null;
  }

  const u: Point2D = { x: bestVec.x / bestLen, y: bestVec.y / bestLen };
  const v: Point2D = { x: -u.y, y: u.x };

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const pt of projected) {
    const dx = pt.x - centroid.x;
    const dy = pt.y - centroid.y;
    const pu = dx * u.x + dy * u.y;
    const pv = dx * v.x + dy * v.y;
    if (pu < minU) minU = pu;
    if (pu > maxU) maxU = pu;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }

  const spanU = maxU - minU;
  const spanV = maxV - minV;
  if (spanU < 4 && spanV < 4) {
    return null;
  }

  const longSpan = Math.max(spanU, spanV);
  const minShort = Math.min(56, Math.max(36, longSpan * 0.35), Math.min(view.width, view.height) * 0.6);
  const pad = 8;

  const targetU = (spanU >= spanV ? spanU : Math.max(spanU, minShort)) + pad * 2;
  const targetV = (spanV > spanU ? spanV : Math.max(spanV, minShort)) + pad * 2;

  const centerU = (minU + maxU) / 2;
  const centerV = (minV + maxV) / 2;
  const mid: Point2D = {
    x: centroid.x + centerU * u.x + centerV * v.x,
    y: centroid.y + centerU * u.y + centerV * v.y,
  };

  const halfU = targetU / 2;
  const halfV = targetV / 2;

  const margin = Math.min(4, view.width / 4, view.height / 4);
  const rawCorners: Quad2D = [
    { x: mid.x - halfU * u.x - halfV * v.x, y: mid.y - halfU * u.y - halfV * v.y },
    { x: mid.x + halfU * u.x - halfV * v.x, y: mid.y + halfU * u.y - halfV * v.y },
    { x: mid.x + halfU * u.x + halfV * v.x, y: mid.y + halfU * u.y + halfV * v.y },
    { x: mid.x - halfU * u.x + halfV * v.x, y: mid.y - halfU * u.y + halfV * v.y },
  ];

  const corners = rawCorners.map((pt) => ({
    x: clamp(pt.x, margin, view.width - margin),
    y: clamp(pt.y, margin, view.height - margin),
  })) as Quad2D;

  let clampedMinY = Infinity;
  for (const pt of corners) {
    if (pt.y < clampedMinY) clampedMinY = pt.y;
  }

  const badgeMargin = Math.min(18, view.width / 2, view.height / 2);
  const rawBadgeY = clampedMinY >= 28 ? clampedMinY - 14 : mid.y;
  const badgePoint: Point2D = {
    x: clamp(mid.x, badgeMargin, view.width - badgeMargin),
    y: clamp(rawBadgeY, badgeMargin, view.height - badgeMargin),
  };

  return {
    corners,
    badgePoint,
    viewWidth: view.width,
    viewHeight: view.height,
  };
}

/**
 * Generates 4 SVG path strings forming crisp L-shaped corner brackets around a quad.
 */
export function buildCornerBracketPaths(
  corners: Quad2D,
  armFraction = 0.24,
  minArm = 10,
  maxArm = 22
): [string, string, string, string] {
  const paths: string[] = [];
  for (let i = 0; i < 4; i++) {
    const curr = corners[i];
    const prev = corners[(i + 3) % 4];
    const next = corners[(i + 1) % 4];

    const dxPrev = prev.x - curr.x;
    const dyPrev = prev.y - curr.y;
    const lenPrev = Math.hypot(dxPrev, dyPrev);

    const dxNext = next.x - curr.x;
    const dyNext = next.y - curr.y;
    const lenNext = Math.hypot(dxNext, dyNext);

    const armPrev = lenPrev > 0 ? Math.min(lenPrev * 0.45, clamp(lenPrev * armFraction, minArm, maxArm)) : 0;
    const armNext = lenNext > 0 ? Math.min(lenNext * 0.45, clamp(lenNext * armFraction, minArm, maxArm)) : 0;

    const p1x = lenPrev > 0 ? curr.x + (dxPrev / lenPrev) * armPrev : curr.x;
    const p1y = lenPrev > 0 ? curr.y + (dyPrev / lenPrev) * armPrev : curr.y;
    const p2x = lenNext > 0 ? curr.x + (dxNext / lenNext) * armNext : curr.x;
    const p2y = lenNext > 0 ? curr.y + (dyNext / lenNext) * armNext : curr.y;

    paths.push(
      `M ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)}`
    );
  }
  return paths as [string, string, string, string];
}

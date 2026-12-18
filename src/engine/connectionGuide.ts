import type {
  BlockAttributesConfig,
  BlockDef,
  ConnectionPoint,
  CustomBlockRecord,
  GuideDirectionAngle,
} from '../types/block';
import type { Point } from '../types/element';

/**
 * 嚴格限定 3 軸 6 向導引線角度（SVG 座標系 Y 軸向下）：
 * - 水平軸：0°（右 +X）、180°（左 -X）
 * - 垂直軸：90°（上 -Y）、270°（下 +Y）
 * - 45° 斜向軸：45°（右上 +X/-Y）、225°（左下 -X/+Y）
 */
export const ALLOWED_GUIDE_ANGLES: readonly GuideDirectionAngle[] = [
  0,
  45,
  90,
  180,
  225,
  270,
] as const;

export interface GuideDirectionOption {
  angle: GuideDirectionAngle;
  id: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'UP_RIGHT' | 'DOWN_LEFT';
  symbol: string;
  label: string;
  ux: number;
  uy: number;
}

const SQRT1_2 = Math.SQRT1_2;

export const GUIDE_DIRECTION_OPTIONS: readonly GuideDirectionOption[] = [
  { angle: 90, id: 'UP', symbol: '↑', label: '上 (90°)', ux: 0, uy: -1 },
  { angle: 270, id: 'DOWN', symbol: '↓', label: '下 (270°)', ux: 0, uy: 1 },
  { angle: 180, id: 'LEFT', symbol: '←', label: '左 (180°)', ux: -1, uy: 0 },
  { angle: 0, id: 'RIGHT', symbol: '→', label: '右 (0°)', ux: 1, uy: 0 },
  { angle: 45, id: 'UP_RIGHT', symbol: '↗', label: '右上 (45°)', ux: SQRT1_2, uy: -SQRT1_2 },
  { angle: 225, id: 'DOWN_LEFT', symbol: '↙', label: '左下 (225°)', ux: -SQRT1_2, uy: SQRT1_2 },
] as const;

const OPTION_BY_ANGLE = new Map<GuideDirectionAngle, GuideDirectionOption>(
  GUIDE_DIRECTION_OPTIONS.map((opt) => [opt.angle, opt])
);

export function isAllowedGuideAngle(value: unknown): value is GuideDirectionAngle {
  return (
    value === 0 ||
    value === 45 ||
    value === 90 ||
    value === 180 ||
    value === 225 ||
    value === 270
  );
}

export function guideAngleToUnitVector(angle: GuideDirectionAngle): Point {
  const opt = OPTION_BY_ANGLE.get(angle);
  return opt ? { x: opt.ux, y: opt.uy } : { x: 1, y: 0 };
}

export function getGuideDirectionOption(angle: GuideDirectionAngle): GuideDirectionOption {
  return OPTION_BY_ANGLE.get(angle) ?? GUIDE_DIRECTION_OPTIONS[3];
}

export function getOppositeGuideAngle(angle: GuideDirectionAngle): GuideDirectionAngle {
  switch (angle) {
    case 0:
      return 180;
    case 180:
      return 0;
    case 90:
      return 270;
    case 270:
      return 90;
    case 45:
      return 225;
    case 225:
      return 45;
  }
}

export function getNextGuideAngle(
  current: GuideDirectionAngle | undefined
): GuideDirectionAngle {
  const order: readonly GuideDirectionAngle[] = [90, 45, 0, 270, 225, 180];
  if (!isAllowedGuideAngle(current)) return order[0];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

/**
 * 將任意向量吸附至夾角最近的 6 向之一
 */
export function snapVectorToNearestGuideAngle(vx: number, vy: number): GuideDirectionAngle {
  const len = Math.hypot(vx, vy);
  if (len <= 1e-9 || !Number.isFinite(len)) return 0;
  const nx = vx / len;
  const ny = vy / len;

  let bestAngle: GuideDirectionAngle = 0;
  let bestDot = -Infinity;
  for (const opt of GUIDE_DIRECTION_OPTIONS) {
    const dot = nx * opt.ux + ny * opt.uy;
    if (dot > bestDot) {
      bestDot = dot;
      bestAngle = opt.angle;
    }
  }
  return bestAngle;
}

/**
 * 嚴格比對向量是否落在 6 向之一的容差範圍內（預設 ±2°）；
 * 若落在禁用方向（例如 135° 左上、315° 右下或任意非 6 向角度）則回傳 null。
 */
export function matchVectorToExactGuideAngle(
  vx: number,
  vy: number,
  toleranceDeg = 2
): GuideDirectionAngle | null {
  const len = Math.hypot(vx, vy);
  if (len <= 1e-9 || !Number.isFinite(len)) return null;
  const nx = vx / len;
  const ny = vy / len;
  const minDot = Math.cos((toleranceDeg * Math.PI) / 180);

  let bestAngle: GuideDirectionAngle | null = null;
  let bestDot = -Infinity;
  for (const opt of GUIDE_DIRECTION_OPTIONS) {
    const dot = nx * opt.ux + ny * opt.uy;
    if (dot >= minDot && dot > bestDot) {
      bestDot = dot;
      bestAngle = opt.angle;
    }
  }
  return bestAngle;
}

export interface TransformedGuideResult {
  /** 嚴格符合 6 向之一的世界導引方向；若變換後脫離 6 向（如 135°/315°）則為 null */
  worldGuide: GuideDirectionAngle | null;
  /** 吸附至最近 6 向的世界導引方向（供預覽與旋轉吸附參考） */
  snappedWorldGuide: GuideDirectionAngle;
  /** 是否嚴格落在 6 向內 */
  isValidSixWay: boolean;
}

/**
 * 將圖塊本地導引方向依元素變換（鏡射 flipX/flipY + 旋轉 angle）轉為世界方向：
 * 1. 先計算變換後的實際方向向量
 * 2. 驗證是否嚴格落在 6 向內（worldGuide / isValidSixWay）
 * 3. 同時計算最近 6 向吸附值（snappedWorldGuide）
 */
export function transformGuideAngle(
  localGuide: GuideDirectionAngle,
  transform: { angle?: number; flipX?: boolean; flipY?: boolean }
): TransformedGuideResult {
  const base = guideAngleToUnitVector(localGuide);
  const px = base.x * (transform.flipX ? -1 : 1);
  const py = base.y * (transform.flipY ? -1 : 1);
  const rad = ((transform.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const wx = px * cos - py * sin;
  const wy = px * sin + py * cos;

  const worldGuide = matchVectorToExactGuideAngle(wx, wy, 2);
  const snappedWorldGuide = worldGuide ?? snapVectorToNearestGuideAngle(wx, wy);
  return {
    worldGuide,
    snappedWorldGuide,
    isValidSixWay: worldGuide !== null,
  };
}

/**
 * 判斷兩個世界導引方向是否「共線且方向相對（對成一直線）」：
 * 任一方為 null/undefined（脫離 6 向）時一律回傳 false。
 */
export function areGuideAnglesOpposite(
  a?: GuideDirectionAngle | null,
  b?: GuideDirectionAngle | null
): boolean {
  if (!isAllowedGuideAngle(a) || !isAllowedGuideAngle(b)) {
    return false;
  }
  return getOppositeGuideAngle(a) === b;
}

/**
 * 判斷兩個世界導引方向是否相容（用於吸附、自動串接與即時拓撲判定）：
 * - 任一方為 null（旋轉／鏡射後脫離 6 向）→ 一律拒絕（false）
 * - 雙方皆具備 6 向導引線 → 必須共線且方向相對（相差 180°）
 * - 任一方為 undefined（未附導引資料之舊測試／舊資料相容）→ 允許對接（與 areConnectionGendersCompatible 一致）
 */
export function areGuideAnglesCompatible(
  a?: GuideDirectionAngle | null,
  b?: GuideDirectionAngle | null
): boolean {
  if (a === null || b === null) return false;
  if (isAllowedGuideAngle(a) && isAllowedGuideAngle(b)) {
    return getOppositeGuideAngle(a) === b;
  }
  return true;
}

/**
 * 依接續點相對位置／管段軸向推定各接續點預設的 6 向導引線方向（向外延伸）。
 */
export function inferDefaultGuideAnglesForPoints(
  points: Pick<ConnectionPoint, 'x' | 'y'>[],
  options: { isResizablePipe?: boolean; center?: Point } = {}
): GuideDirectionAngle[] {
  if (points.length === 0) return [];

  if (options.isResizablePipe && points.length >= 2) {
    const dx = points[1].x - points[0].x;
    const dy = points[1].y - points[0].y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-4) {
      const dirB = snapVectorToNearestGuideAngle(dx, dy);
      const dirA = getOppositeGuideAngle(dirB);
      const midX = (points[0].x + points[1].x) / 2;
      const midY = (points[0].y + points[1].y) / 2;
      return points.map((pt, idx) => {
        if (idx === 0) return dirA;
        if (idx === 1) return dirB;
        return snapVectorToNearestGuideAngle(pt.x - midX, pt.y - midY);
      });
    }
  }

  // 預設以圖塊本地中心 (0, 0)（或顯式傳入之 center）向外推定各接續點方向，
  // 避免 L 型彎頭（如 (-25, 0) 與 (0, -25)）因採兩點質心而誤判成 45° 斜向。
  const cx = options.center?.x ?? 0;
  const cy = options.center?.y ?? 0;
  const centroidX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const centroidY = points.reduce((sum, p) => sum + p.y, 0) / points.length;

  return points.map((pt) => {
    const vx = pt.x - cx;
    const vy = pt.y - cy;
    if (Math.hypot(vx, vy) > 1e-4) {
      return snapVectorToNearestGuideAngle(vx, vy);
    }
    const rx = pt.x - centroidX;
    const ry = pt.y - centroidY;
    if (Math.hypot(rx, ry) > 1e-4) {
      return snapVectorToNearestGuideAngle(rx, ry);
    }
    return 0;
  });
}

/**
 * fill-missing-only：僅為尚未設定有效 6 向 guideAngle 的接續點補齊推定值，絕不覆寫既有設定。
 */
export function ensureConnectionPointGuides(
  points: ConnectionPoint[] | undefined,
  options: { isResizablePipe?: boolean; center?: Point } = {}
): { points: ConnectionPoint[]; changed: boolean } {
  if (!Array.isArray(points) || points.length === 0) {
    return { points: Array.isArray(points) ? points : [], changed: false };
  }

  const inferred = inferDefaultGuideAnglesForPoints(points, options);
  let changed = false;

  const nextPoints = points.map((cp, idx) => {
    if (isAllowedGuideAngle(cp.guideAngle)) {
      return cp;
    }
    changed = true;
    return {
      ...cp,
      guideAngle: inferred[idx] ?? 0,
    };
  });

  return { points: changed ? nextPoints : points, changed };
}

/**
 * 批次補齊圖庫資料（customBlocks 與 blockMetadata）中缺少導引線方向的舊圖塊（fill-missing-only）。
 */
export function migrateLibraryConnectionGuides<
  T extends {
    customBlocks?: CustomBlockRecord[];
    blockMetadata?: Record<string, BlockAttributesConfig>;
  },
>(
  payload: T,
  builtinDefs: BlockDef[] = []
): { payload: T; changed: boolean } {
  const builtinById = new Map(builtinDefs.map((b) => [b.id, b]));
  let changed = false;

  const nextCustomBlocks = Array.isArray(payload.customBlocks)
    ? payload.customBlocks.map((cb) => {
        if (!cb || !Array.isArray(cb.connectionPoints) || cb.connectionPoints.length === 0) {
          return cb;
        }
        const res = ensureConnectionPointGuides(cb.connectionPoints, {
          isResizablePipe: Boolean(cb.isResizablePipe),
        });
        if (res.changed) {
          changed = true;
          return {
            ...cb,
            connectionPoints: res.points,
          };
        }
        return cb;
      })
    : payload.customBlocks;

  let nextBlockMetadata = payload.blockMetadata;
  if (payload.blockMetadata && typeof payload.blockMetadata === 'object') {
    const outMeta: Record<string, BlockAttributesConfig> = {};
    let metaChanged = false;

    for (const [id, meta] of Object.entries(payload.blockMetadata)) {
      if (!meta || !Array.isArray(meta.connectionPoints) || meta.connectionPoints.length === 0) {
        outMeta[id] = meta;
        continue;
      }
      const builtin = builtinById.get(id);
      const custom = Array.isArray(nextCustomBlocks)
        ? nextCustomBlocks.find((c) => c?.id === id)
        : undefined;
      const isResizablePipe =
        meta.isResizablePipe ?? builtin?.isResizablePipe ?? custom?.isResizablePipe ?? false;

      const res = ensureConnectionPointGuides(meta.connectionPoints, {
        isResizablePipe: Boolean(isResizablePipe),
      });

      if (res.changed) {
        metaChanged = true;
        changed = true;
        outMeta[id] = {
          ...meta,
          connectionPoints: res.points,
        };
      } else {
        outMeta[id] = meta;
      }
    }

    if (metaChanged) {
      nextBlockMetadata = outMeta;
    }
  }

  if (!changed) {
    return { payload, changed: false };
  }

  return {
    payload: {
      ...payload,
      ...(Array.isArray(payload.customBlocks) ? { customBlocks: nextCustomBlocks } : {}),
      ...(payload.blockMetadata ? { blockMetadata: nextBlockMetadata } : {}),
    },
    changed: true,
  };
}

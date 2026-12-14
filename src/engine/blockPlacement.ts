import { PX_PER_MM } from '../constants/canvas';
import { getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  CustomBlockRecord,
  ScaleContext,
} from '../types/block';
import type { CanvasElement, Point, WorldBounds } from '../types/element';
import type { BlockConnectionEdge } from '../types/project';
import {
  buildEffectiveConnectionsForTopology,
  getElementConnectionWorldPoints,
  getInitialPipeLengthM,
  isBlockResizablePipe,
} from './connectionTopology';
import { areConnectionGendersCompatible } from './connectionPolarity';
import { doElementPrimitivesIntersect } from './dragIntersections';
import { getElementWorldBounds } from './geometry';

export interface SafeViewportWorld {
  center: Point;
  bounds: WorldBounds;
}

export interface BlockPlacementConnection {
  targetElId: string;
  targetCpId: string;
  sourceCpId: string;
  snapPointWorld: Point;
}

export type BlockPlacementRule = 'A_BLANK_AREA' | 'B_VIEWPORT_CENTER' | 'C_SNAP_CHAIN';

export interface BlockPlacementResult {
  rule: BlockPlacementRule;
  x: number;
  y: number;
  connection?: BlockPlacementConnection;
}

export interface ComputeBlockPlacementInput {
  defId: string;
  elements: CanvasElement[];
  connections: BlockConnectionEdge[];
  selectedIds: string[];
  safeViewport: SafeViewportWorld;
  scaleCtx: ScaleContext;
  customBlocks?: CustomBlockRecord[];
  blockMetadata?: Record<string, BlockAttributesConfig>;
  extra?: Partial<CanvasElement>;
}

const RULE_A_SAFETY_PAD_PX = 5 * PX_PER_MM;
const RULE_A_SEARCH_STEP_PX = 20 * PX_PER_MM;
const RULE_A_FALLBACK_OFFSET_PX = 15 * PX_PER_MM;
const RULE_B_CASCADE_OFFSET_PX = 10 * PX_PER_MM;
const RULE_B_CENTER_PROXIMITY_PX = 5 * PX_PER_MM;

function boundsOverlap(a: WorldBounds, b: WorldBounds, pad = 0): boolean {
  return !(
    a.maxX + pad <= b.minX ||
    a.minX - pad >= b.maxX ||
    a.maxY + pad <= b.minY ||
    a.minY - pad >= b.maxY
  );
}

function isInsideBounds(inner: WorldBounds, outer: WorldBounds): boolean {
  return (
    inner.minX >= outer.minX &&
    inner.maxX <= outer.maxX &&
    inner.minY >= outer.minY &&
    inner.maxY <= outer.maxY
  );
}

/** 依序產生第 ring 圈搜尋格點：右 → 下 → 左 → 上 → 對角 → 其餘邊緣點 */
function getRingOffsets(ring: number): Array<[number, number]> {
  const result: Array<[number, number]> = [
    [ring, 0],
    [0, ring],
    [-ring, 0],
    [0, -ring],
    [ring, ring],
    [-ring, ring],
    [-ring, -ring],
    [ring, -ring],
  ];

  for (let d = 1; d < ring; d += 1) {
    result.push([ring, d], [ring, -d]);
    result.push([d, ring], [-d, ring]);
    result.push([-ring, d], [-ring, -d]);
    result.push([d, -ring], [-d, -ring]);
  }
  return result;
}

/**
 * 桌面版與手機版通用的圖塊點擊放置三大規則計算：
 * - 規則 A（無接續點）：安全可視範圍正中央優先 → 以 20mm 步進向外搜尋 5mm 安全間距不重疊空白區 → 擁擠保底向右下偏移 (15mm, 15mm)
 * - 規則 B（有接續點，無選取物件或無空閒接續點）：安全可視範圍正中央對齊，若中心重疊則依 (10mm, 10mm) 向右下偏移
 * - 規則 C（有接續點，且目前選取物件具空閒接續點）：取選取物件最後一個空閒接續點對齊新圖塊第 1 個接續點，精準吸附串接
 */
export function computeBlockPlacement({
  defId,
  elements,
  connections,
  selectedIds,
  safeViewport,
  scaleCtx,
  customBlocks = [],
  blockMetadata = {},
  extra = {},
}: ComputeBlockPlacementInput): BlockPlacementResult {
  const def = getDefById(defId, customBlocks);
  const isResizable = isBlockResizablePipe(def, blockMetadata);
  const defaultLenM = isResizable
    ? getInitialPipeLengthM(def, scaleCtx, blockMetadata)
    : def?.defaultLengthM || 1.0;
  const resolvedLengthM = extra.lengthM !== undefined ? extra.lengthM : defaultLenM;

  const probe: CanvasElement = {
    id: '__placement_probe__',
    defId,
    x: 0,
    y: 0,
    angle: extra.angle !== undefined ? extra.angle : def?.defaultAngle || 0,
    flipX: Boolean(extra.flipX),
    flipY: Boolean(extra.flipY),
    scale: extra.scale,
    locked: false,
    groupId: null,
    material: '',
    diameter: '',
    lengthM: resolvedLengthM,
    omitDraw: extra.omitDraw !== undefined ? extra.omitDraw : Boolean(def?.defaultOmit),
    customText: extra.customText !== undefined ? extra.customText : def?.defaultText || '',
    showLabel: false,
    labelAngle: 0,
    w: extra.w,
    h: extra.h,
    r: extra.r,
    sides: extra.sides,
    points: extra.points,
    x1: extra.x1,
    y1: extra.y1,
    x2: extra.x2,
    y2: extra.y2,
    cx: extra.cx,
    cy: extra.cy,
    fontSize: extra.fontSize,
    snapPoints: extra.snapPoints,
  };

  const probeCps = getElementConnectionWorldPoints(probe, def, scaleCtx, blockMetadata);
  const probeBounds = getElementWorldBounds(probe, scaleCtx, customBlocks, blockMetadata);
  const bboxOffsetX = (probeBounds.minX + probeBounds.maxX) / 2;
  const bboxOffsetY = (probeBounds.minY + probeBounds.maxY) / 2;
  const halfW = Math.max(1, (probeBounds.maxX - probeBounds.minX) / 2);
  const halfH = Math.max(1, (probeBounds.maxY - probeBounds.minY) / 2);

  const makeCenteredBounds = (cx: number, cy: number): WorldBounds => ({
    minX: cx - halfW,
    maxX: cx + halfW,
    minY: cy - halfH,
    maxY: cy + halfH,
  });

  const obstacleBounds: WorldBounds[] = [];
  const obstacleCenters: Point[] = [];
  for (const el of elements) {
    const elDef = getDefById(el.defId, customBlocks);
    if (elDef?.isFrame) continue;
    const b = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
    obstacleBounds.push(b);
    obstacleCenters.push({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
  }

  // 規則 A：未設定任何接續點 → 自動放置於安全可視範圍空白區
  if (probeCps.length === 0) {
    const { center, bounds: safeBounds } = safeViewport;
    const centerBox = makeCenteredBounds(center.x, center.y);
    const centerHasCollision = obstacleBounds.some((ob) =>
      boundsOverlap(centerBox, ob, RULE_A_SAFETY_PAD_PX)
    );

    if (!centerHasCollision) {
      return {
        rule: 'A_BLANK_AREA',
        x: Number((center.x - bboxOffsetX).toFixed(4)),
        y: Number((center.y - bboxOffsetY).toFixed(4)),
      };
    }

    const maxDistX = Math.max(center.x - safeBounds.minX, safeBounds.maxX - center.x);
    const maxDistY = Math.max(center.y - safeBounds.minY, safeBounds.maxY - center.y);
    const maxRing = Math.min(
      24,
      Math.max(1, Math.ceil(Math.max(maxDistX, maxDistY) / RULE_A_SEARCH_STEP_PX))
    );

    for (let ring = 1; ring <= maxRing; ring += 1) {
      const offsets = getRingOffsets(ring);
      for (const [gx, gy] of offsets) {
        const cx = center.x + gx * RULE_A_SEARCH_STEP_PX;
        const cy = center.y + gy * RULE_A_SEARCH_STEP_PX;
        const candBox = makeCenteredBounds(cx, cy);
        if (!isInsideBounds(candBox, safeBounds)) continue;
        const collides = obstacleBounds.some((ob) =>
          boundsOverlap(candBox, ob, RULE_A_SAFETY_PAD_PX)
        );
        if (!collides) {
          return {
            rule: 'A_BLANK_AREA',
            x: Number((cx - bboxOffsetX).toFixed(4)),
            y: Number((cy - bboxOffsetY).toFixed(4)),
          };
        }
      }
    }

    // 擁擠保底：安全可視範圍正中央向右下偏移 (15mm, 15mm)
    return {
      rule: 'A_BLANK_AREA',
      x: Number((center.x + RULE_A_FALLBACK_OFFSET_PX - bboxOffsetX).toFixed(4)),
      y: Number((center.y + RULE_A_FALLBACK_OFFSET_PX - bboxOffsetY).toFixed(4)),
    };
  }

  // 規則 C：有設定接續點，且目前畫布已選取具有空閒接續點的物件 → 連續接續點自動吸附
  if (selectedIds.length > 0) {
    const effectiveConns = buildEffectiveConnectionsForTopology(
      elements,
      connections,
      customBlocks,
      blockMetadata,
      scaleCtx
    );
    const isCpOccupied = (elId: string, cpId: string): boolean =>
      effectiveConns.some(
        (edge) =>
          (edge.fromElId === elId && edge.fromCpId === cpId) ||
          (edge.toElId === elId && edge.toCpId === cpId)
      );

    const elMap = new Map(elements.map((el) => [el.id, el]));
    for (let i = selectedIds.length - 1; i >= 0; i -= 1) {
      const selEl = elMap.get(selectedIds[i]);
      if (!selEl) continue;
      const selDef = getDefById(selEl.defId, customBlocks);
      const selCps = getElementConnectionWorldPoints(selEl, selDef, scaleCtx, blockMetadata);
      const freeCps = selCps.filter((cp) => !isCpOccupied(selEl.id, cp.id));
      if (freeCps.length === 0) continue;

      // 優先從出口端／最後一個未配對連接點起，尋找極性相容（公↔母）且不與他物重疊的配對
      let fallbackCandidate: BlockPlacementResult | null = null;
      for (let tIdx = freeCps.length - 1; tIdx >= 0; tIdx -= 1) {
        const targetCp = freeCps[tIdx];
        for (let sIdx = 0; sIdx < probeCps.length; sIdx += 1) {
          const sourceCp = probeCps[sIdx];
          if (!areConnectionGendersCompatible(targetCp.gender, sourceCp.gender)) {
            continue;
          }
          const candX = Number((targetCp.x - sourceCp.x).toFixed(4));
          const candY = Number((targetCp.y - sourceCp.y).toFixed(4));
          const candidateResult: BlockPlacementResult = {
            rule: 'C_SNAP_CHAIN',
            x: candX,
            y: candY,
            connection: {
              targetElId: selEl.id,
              targetCpId: targetCp.id,
              sourceCpId: sourceCp.id,
              snapPointWorld: { x: targetCp.x, y: targetCp.y },
            },
          };
          if (!fallbackCandidate) fallbackCandidate = candidateResult;

          // 以真實幾何線段／圓周交叉檢測取代外接矩形碰撞判定（並排除對接吸附點周圍 2.5px 端點接觸）
          const candEl: CanvasElement = { ...probe, x: candX, y: candY };
          const collidesOther = elements.some((other) => {
            if (other.id === selEl.id) return false;
            const otherDef = getDefById(other.defId, customBlocks);
            if (otherDef?.isFrame) return false;
            return doElementPrimitivesIntersect(
              candEl,
              other,
              scaleCtx,
              customBlocks,
              blockMetadata,
              {
                ignoreNearPoint: { x: targetCp.x, y: targetCp.y },
                ignoreRadiusPx: 2.5,
                touchEps: 0.5,
              }
            );
          });
          if (!collidesOther) {
            return candidateResult;
          }
        }
      }

      if (fallbackCandidate) {
        return fallbackCandidate;
      }
    }
  }

  // 規則 B：有設定接續點，但無選取物件或選取物件無空閒接續點 → 安全可視範圍正中央（重疊時向右下偏移 10mm）
  const { center } = safeViewport;
  const centerBox = makeCenteredBounds(center.x, center.y);
  const centerOverlaps = obstacleBounds.some((ob) => boundsOverlap(centerBox, ob, 0));

  if (!centerOverlaps) {
    return {
      rule: 'B_VIEWPORT_CENTER',
      x: Number((center.x - bboxOffsetX).toFixed(4)),
      y: Number((center.y - bboxOffsetY).toFixed(4)),
    };
  }

  for (let stepIdx = 1; stepIdx <= 16; stepIdx += 1) {
    const cx = center.x + stepIdx * RULE_B_CASCADE_OFFSET_PX;
    const cy = center.y + stepIdx * RULE_B_CASCADE_OFFSET_PX;
    const hasCloseCenter = obstacleCenters.some(
      (oc) => Math.hypot(oc.x - cx, oc.y - cy) < RULE_B_CENTER_PROXIMITY_PX
    );
    if (!hasCloseCenter) {
      return {
        rule: 'B_VIEWPORT_CENTER',
        x: Number((cx - bboxOffsetX).toFixed(4)),
        y: Number((cy - bboxOffsetY).toFixed(4)),
      };
    }
  }

  return {
    rule: 'B_VIEWPORT_CENTER',
    x: Number((center.x + RULE_B_CASCADE_OFFSET_PX - bboxOffsetX).toFixed(4)),
    y: Number((center.y + RULE_B_CASCADE_OFFSET_PX - bboxOffsetY).toFixed(4)),
  };
}

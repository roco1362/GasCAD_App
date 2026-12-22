import type { Point } from '../types/element';
import type { OutputCompassStyleId, OutputMapAnnotationPin } from '../types/project';
import {
  DEFAULT_COMPASS_DIAMETER_CM,
  getCompassRadiusPx,
  renderCompassGraphicSvg,
} from './compassLibrary';
import { escXml } from './scale';

export interface MapClipRectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderMapCompassOptions {
  styleId?: OutputCompassStyleId;
  customDataUrl?: string | null;
  diameterCm?: number | null;
  /** 是否印出指北針下方角度數字（匯出預設 false，編輯畫面可獨立顯示） */
  showAngleLabel?: boolean;
  highlightActive?: boolean;
}

/** 將角度歸一化至 [0, 360) 度（0° = 正北朝上，順時針為正） */
export function normalizeCompassAngle(rawDeg: number): number {
  if (!Number.isFinite(rawDeg)) return 0;
  const wrapped = ((rawDeg % 360) + 360) % 360;
  const rounded = Number(wrapped.toFixed(1));
  return rounded >= 360 || Math.abs(rounded) < 0.05 ? 0 : rounded;
}

/** 依指北針中心與指標紙張座標反算 360° 旋轉角度（正上方為 0°、正右方為 90°） */
export function computeCompassAngleFromPointer(
  compassCenter: Point,
  pointerPaper: Point
): number {
  const dx = pointerPaper.x - compassCenter.x;
  const dy = pointerPaper.y - compassCenter.y;
  if (Math.hypot(dx, dy) < 1e-4) return 0;
  const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  return normalizeCompassAngle(rawDeg);
}

/** 2D 順時針旋轉矩陣 R(α)（SVG +Y 向下座標系） */
export function rotatePoint2D(pt: Point, angleDeg: number): Point {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: pt.x * cos - pt.y * sin,
    y: pt.x * sin + pt.y * cos,
  };
}

/** 正向變換：位置略圖本地座標 → 紙張 SVG 座標（以遮罩中心為軸心同步旋轉） */
export function mapLocalToPaperPoint(
  localPt: Point,
  mapCenter: Point,
  compassAngleDeg: number
): Point {
  const r = rotatePoint2D(localPt, compassAngleDeg);
  return {
    x: mapCenter.x + r.x,
    y: mapCenter.y + r.y,
  };
}

/** 反向變換：紙張 SVG 座標 → 位置略圖本地座標（支援旋轉狀態下跟手拖曳標註與底圖） */
export function paperToMapLocalPoint(
  paperPt: Point,
  mapCenter: Point,
  compassAngleDeg: number
): Point {
  return rotatePoint2D(
    {
      x: paperPt.x - mapCenter.x,
      y: paperPt.y - mapCenter.y,
    },
    -compassAngleDeg
  );
}

/** 反向位移變換：紙張平移向量 (Δx, Δy) → 略圖旋轉後本地平移向量 */
export function paperDeltaToMapLocalDelta(
  deltaPaper: Point,
  compassAngleDeg: number
): Point {
  return rotatePoint2D(deltaPaper, -compassAngleDeg);
}

/** 計算位置略圖外框「左下方」360° 連動指北針的紙張 SVG 中心座標（支援自訂拖移位置與動態直徑） */
export function getMapCompassCenter(
  mapClip: MapClipRectLike,
  diameterCm: number | null = DEFAULT_COMPASS_DIAMETER_CM,
  customPos?: { x?: number | null; y?: number | null }
): Point {
  if (
    typeof customPos?.x === 'number' &&
    Number.isFinite(customPos.x) &&
    typeof customPos?.y === 'number' &&
    Number.isFinite(customPos.y)
  ) {
    return { x: customPos.x, y: customPos.y };
  }
  const radius = getCompassRadiusPx(diameterCm);
  return {
    x: Number((mapClip.x + radius + 4).toFixed(1)),
    y: Number((mapClip.y + mapClip.height + radius + 8).toFixed(1)),
  };
}

/** 產生一組全新的位置略圖紅色定位標記（圓圈水滴定位點 + 紅色引線 + 藍色基準線 + OF/DP 支距） */
export function createDefaultMapAnnotationPin(
  existingCount: number,
  idPrefix = 'map_pin'
): OutputMapAnnotationPin {
  const step = existingCount % 5;
  const ox = (step - 1) * 18;
  const oy = (step - 1) * 14;
  return {
    id: `${idPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    x: ox,
    y: oy,
    leaderEndX: ox + 46,
    leaderEndY: oy - 34,
    refLineP1: { x: ox - 56, y: oy + 26 },
    refLineP2: { x: ox + 56, y: oy + 26 },
    showRefLine: true,
    labelX: ox + 52,
    labelY: oy - 36,
    ofValue: '1.1',
    dpValue: '0.2',
  };
}

/** 格式化 OF / DP 顯示字串（允許使用者直接輸入純數字如 '1.1' 或完整字串如 'OF:1.1'） */
export function formatOfDpLine(prefix: 'OF' | 'DP', raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return `${prefix}:--`;
  if (new RegExp(`^${prefix}\\s*[:：]`, 'i').test(trimmed)) {
    return trimmed;
  }
  return `${prefix}:${trimmed}`;
}

/** 渲染位置略圖遮罩內所有紅色定位標記、藍色基準線與正向 OF/DP 支距文字（供出圖與匯出共用） */
export function renderMapInsetAnnotationsSvg(
  annotations: OutputMapAnnotationPin[] | undefined,
  compassAngleDeg = 0
): string {
  if (!Array.isArray(annotations) || annotations.length === 0) return '';
  const counterDeg = -normalizeCompassAngle(compassAngleDeg);

  return annotations
    .map((pin) => {
      const ofText = formatOfDpLine('OF', pin.ofValue);
      const dpText = formatOfDpLine('DP', pin.dpValue);
      const refLineSvg =
        pin.showRefLine !== false
          ? `<g class="map-ref-line">
              <line x1="${pin.refLineP1.x.toFixed(1)}" y1="${pin.refLineP1.y.toFixed(1)}" x2="${pin.refLineP2.x.toFixed(1)}" y2="${pin.refLineP2.y.toFixed(1)}" stroke="#2563eb" stroke-width="2.2" stroke-linecap="round" />
              <circle cx="${pin.refLineP1.x.toFixed(1)}" cy="${pin.refLineP1.y.toFixed(1)}" r="2.5" fill="#2563eb" />
              <circle cx="${pin.refLineP2.x.toFixed(1)}" cy="${pin.refLineP2.y.toFixed(1)}" r="2.5" fill="#2563eb" />
            </g>`
          : '';
      // 水滴形紅色定位標記（尖端精準對齊 pin.x, pin.y）
      const teardropPath = `M 0 0 C -5 -6 -8 -10.5 -8 -14.5 A 8 8 0 1 1 8 -14.5 C 8 -10.5 5 -6 0 0 Z`;

      return `<g class="map-annotation-pin">
        ${refLineSvg}
        <line x1="${pin.x.toFixed(1)}" y1="${pin.y.toFixed(1)}" x2="${pin.leaderEndX.toFixed(1)}" y2="${pin.leaderEndY.toFixed(1)}" stroke="#dc2626" stroke-width="1.6" stroke-linecap="round" />
        <g transform="translate(${pin.x.toFixed(1)}, ${pin.y.toFixed(1)}) rotate(${counterDeg.toFixed(1)})">
          <path d="${teardropPath}" fill="#dc2626" stroke="#ffffff" stroke-width="1.2" />
          <circle cx="0" cy="-14.5" r="3" fill="#ffffff" />
        </g>
        <g transform="translate(${pin.labelX.toFixed(1)}, ${pin.labelY.toFixed(1)}) rotate(${counterDeg.toFixed(1)})">
          <text x="0" y="-2" font-size="11.5" font-weight="700" fill="#dc2626" stroke="#ffffff" stroke-width="3" paint-order="stroke" font-family="'Noto Sans TC','Inter',sans-serif">${escXml(ofText)}</text>
          <text x="0" y="11" font-size="11.5" font-weight="700" fill="#dc2626" stroke="#ffffff" stroke-width="3" paint-order="stroke" font-family="'Noto Sans TC','Inter',sans-serif">${escXml(dpText)}</text>
        </g>
      </g>`;
    })
    .join('\n');
}

/** 渲染位置略圖 360° 連動指北針 SVG（預設直徑 4 cm、支援多款樣式與自訂圖檔；匯出預設不印角度數字） */
export function renderMapCompassSvg(
  compassCenter: Point,
  compassAngleDeg = 0,
  options: RenderMapCompassOptions = {}
): string {
  const deg = normalizeCompassAngle(compassAngleDeg);
  const diameterCm = options.diameterCm ?? DEFAULT_COMPASS_DIAMETER_CM;
  const radiusPx = getCompassRadiusPx(diameterCm);
  const innerGraphic = renderCompassGraphicSvg({
    styleId: options.styleId,
    customDataUrl: options.customDataUrl,
    diameterCm,
    angleDeg: deg,
    highlightActive: options.highlightActive,
  });
  const labelText = options.showAngleLabel
    ? `<text x="0" y="${(radiusPx + 14).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155" font-family="monospace">${escXml(
        `${Number.isInteger(deg) ? deg : deg.toFixed(1)}°`
      )}</text>`
    : '';
  return `<g id="output-map-compass" transform="translate(${compassCenter.x.toFixed(1)}, ${compassCenter.y.toFixed(1)})">
    ${innerGraphic}
    ${labelText}
  </g>`;
}

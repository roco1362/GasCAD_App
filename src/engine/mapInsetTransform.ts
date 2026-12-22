import { PX_PER_CM } from '../constants/canvas';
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

export const DEFAULT_PIN_STEM_LENGTH = 26;
export const MIN_PIN_STEM_LENGTH = 6;
export const MAX_PIN_STEM_LENGTH = 320;
export const DEFAULT_PIN_SCALE = 1;
export const MIN_PIN_SCALE = 0.5;
export const MAX_PIN_SCALE = 2.0;
/** 預設紅色空心圓半徑 = 1.0 cm（直徑 = 2.0 cm） */
export const PIN_BASE_CIRCLE_RADIUS = Number((1.0 * PX_PER_CM).toFixed(2));
/** 預設藍色基準線長度 = 2.0 cm */
export const DEFAULT_PIN_BAR_WIDTH_CM = 2.0;
export const MIN_PIN_BAR_WIDTH_CM = 1.0;
export const MAX_PIN_BAR_WIDTH_CM = 4.0;
export const DEFAULT_PIN_BAR_WIDTH = Number((DEFAULT_PIN_BAR_WIDTH_CM * PX_PER_CM).toFixed(2));
export const MIN_PIN_BAR_WIDTH = Number((MIN_PIN_BAR_WIDTH_CM * PX_PER_CM).toFixed(2));
export const MAX_PIN_BAR_WIDTH = Number((MAX_PIN_BAR_WIDTH_CM * PX_PER_CM).toFixed(2));

export interface ResolvedMapPinGeometry {
  scale: number;
  circleR: number;
  circleStroke: number;
  stemLength: number;
  barY: number;
  barHalfWidth: number;
  barStroke: number;
  angleDeg: number;
  rotateHandleY: number;
  labelPos: Point;
  fontSize: number;
  line1Y: number;
  line2Y: number;
}

export function normalizePinStemLength(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_PIN_STEM_LENGTH;
  return Number(Math.max(MIN_PIN_STEM_LENGTH, Math.min(MAX_PIN_STEM_LENGTH, raw)).toFixed(1));
}

export function normalizePinScale(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_PIN_SCALE;
  return Number(Math.max(MIN_PIN_SCALE, Math.min(MAX_PIN_SCALE, raw)).toFixed(2));
}

/**
 * 規範化藍色基準線長度（px）：
 * 若讀到舊版儲存的低於 1.0cm（例如舊版預設 28px ≈ 0.74cm）數值，自動升級為預設 2.0cm，避免舊標記藍線縮成 1.0cm。
 */
export function normalizePinBarWidth(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < MIN_PIN_BAR_WIDTH) {
    return DEFAULT_PIN_BAR_WIDTH;
  }
  return Number(Math.min(MAX_PIN_BAR_WIDTH, raw).toFixed(2));
}

/**
 * 計算一體化定位標記（直徑 2cm 紅色空心圓 + 可拉伸紅線 + 2cm 藍色水平基準線 + 自動正向文字）的精準幾何尺寸：
 * - 拉伸 stemLength 時，circleR / circleStroke / barHalfWidth / barStroke / fontSize 完全維持不變。
 * - 整組依 angleDeg 旋轉時，底下 OF/DP 文字跟隨至藍線外側並依總旋轉角自動避讓藍線且維持水平正向。
 */
export function resolveMapPinGeometry(
  pin: OutputMapAnnotationPin,
  compassAngleDeg = 0
): ResolvedMapPinGeometry {
  const scale = normalizePinScale(pin.scale);
  const circleR = PIN_BASE_CIRCLE_RADIUS * scale;
  const circleStroke = 5.2 * scale;
  const stemLength = normalizePinStemLength(pin.stemLength);
  const barY = circleR + stemLength;
  const barHalfWidth = (normalizePinBarWidth(pin.barWidth) * scale) / 2;
  const barStroke = 6.4 * scale;
  const angleDeg = normalizeCompassAngle(pin.angle || 0);
  const rotateHandleY = -(circleR + 22 * scale);

  const totalRad = ((angleDeg + normalizeCompassAngle(compassAngleDeg)) * Math.PI) / 180;
  const radialLabelOffset = barY + (26 + Math.abs(Math.sin(totalRad)) * 18) * scale;
  const baseLabelLocal = rotatePoint2D({ x: 0, y: radialLabelOffset }, angleDeg);
  const labelPos: Point = {
    x:
      pin.x +
      baseLabelLocal.x +
      (typeof pin.labelOffsetX === 'number' && Number.isFinite(pin.labelOffsetX)
        ? pin.labelOffsetX
        : 0),
    y:
      pin.y +
      baseLabelLocal.y +
      (typeof pin.labelOffsetY === 'number' && Number.isFinite(pin.labelOffsetY)
        ? pin.labelOffsetY
        : 0),
  };

  return {
    scale,
    circleR,
    circleStroke,
    stemLength,
    barY,
    barHalfWidth,
    barStroke,
    angleDeg,
    rotateHandleY,
    labelPos,
    fontSize: 18 * scale,
    line1Y: -4 * scale,
    line2Y: 16.5 * scale,
  };
}

/**
 * 拖曳「紅圓上的伸拉點（圓底與紅線交接處）」時，保持下方藍色基準線固定不動，
 * 沿軸向平移紅圓並伸長／縮短紅線長度（不改變角度、紅圓直徑與藍線長度）。
 */
export function computePinStretchAnchoredAtBar(
  origPin: OutputMapAnnotationPin,
  mapPt: Point
): { x: number; y: number; stemLength: number } {
  const scale = normalizePinScale(origPin.scale);
  const circleR = PIN_BASE_CIRCLE_RADIUS * scale;
  const origStem = normalizePinStemLength(origPin.stemLength);
  const rad = (normalizeCompassAngle(origPin.angle || 0) * Math.PI) / 180;
  // 標記本地 +Y 軸（圓心 → 藍線方向）單位向量
  const ux = -Math.sin(rad);
  const uy = Math.cos(rad);
  // 固定不動的藍線中心座標
  const barX = origPin.x + (circleR + origStem) * ux;
  const barY = origPin.y + (circleR + origStem) * uy;
  // 指標相對於藍線中心沿「藍線 → 紅圓」方向 (-u) 的投影即為新紅線長度
  const projFromBar = (barX - mapPt.x) * ux + (barY - mapPt.y) * uy;
  const nextStem = normalizePinStemLength(projFromBar);
  const deltaL = nextStem - origStem;
  return {
    x: Number((origPin.x - deltaL * ux).toFixed(1)),
    y: Number((origPin.y - deltaL * uy).toFixed(1)),
    stemLength: nextStem,
  };
}

/** 依略圖本地座標指標位置，沿定位標記軸向投影計算紅線拉伸長度（固定紅圓時使用） */
export function computePinStemLengthFromMapPoint(
  pin: OutputMapAnnotationPin,
  mapPt: Point
): number {
  const scale = normalizePinScale(pin.scale);
  const circleR = PIN_BASE_CIRCLE_RADIUS * scale;
  const rad = (normalizeCompassAngle(pin.angle || 0) * Math.PI) / 180;
  const ux = -Math.sin(rad);
  const uy = Math.cos(rad);
  const proj = (mapPt.x - pin.x) * ux + (mapPt.y - pin.y) * uy;
  return normalizePinStemLength(proj - circleR);
}

/** 依略圖本地座標指標位置計算定位標記整組旋轉角度（正上方旋轉把手為 0°） */
export function computePinAngleFromMapPoint(
  pin: OutputMapAnnotationPin,
  mapPt: Point
): number {
  const dx = mapPt.x - pin.x;
  const dy = mapPt.y - pin.y;
  if (Math.hypot(dx, dy) < 1e-4) return normalizeCompassAngle(pin.angle || 0);
  const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  return normalizeCompassAngle(rawDeg);
}

/** 產生一組全新的位置略圖一體化定位標記（紅色空心圓 + 可拉伸紅線 + 藍色基準線 + OF/DP 文字） */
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
    leaderEndX: ox,
    leaderEndY: oy + PIN_BASE_CIRCLE_RADIUS + DEFAULT_PIN_STEM_LENGTH,
    refLineP1: { x: ox - DEFAULT_PIN_BAR_WIDTH / 2, y: oy + PIN_BASE_CIRCLE_RADIUS + DEFAULT_PIN_STEM_LENGTH },
    refLineP2: { x: ox + DEFAULT_PIN_BAR_WIDTH / 2, y: oy + PIN_BASE_CIRCLE_RADIUS + DEFAULT_PIN_STEM_LENGTH },
    showRefLine: true,
    labelX: ox,
    labelY: oy + PIN_BASE_CIRCLE_RADIUS + DEFAULT_PIN_STEM_LENGTH + 18,
    ofValue: '1.1',
    dpValue: '0.2',
    stemLength: DEFAULT_PIN_STEM_LENGTH,
    angle: 0,
    scale: DEFAULT_PIN_SCALE,
    barWidth: DEFAULT_PIN_BAR_WIDTH,
    labelOffsetX: 0,
    labelOffsetY: 0,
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

/** 渲染位置略圖遮罩內所有一體化定位標記（紅空心圓 + 可拉伸紅線 + 藍基準線 + 正向 OF/DP 文字，供出圖與匯出共用） */
export function renderMapInsetAnnotationsSvg(
  annotations: OutputMapAnnotationPin[] | undefined,
  compassAngleDeg = 0
): string {
  if (!Array.isArray(annotations) || annotations.length === 0) return '';
  const counterDeg = -normalizeCompassAngle(compassAngleDeg);

  return annotations
    .map((pin) => {
      const g = resolveMapPinGeometry(pin, compassAngleDeg);
      const ofText = formatOfDpLine('OF', pin.ofValue);
      const dpText = formatOfDpLine('DP', pin.dpValue);
      const barSvg =
        pin.showRefLine !== false
          ? `<line x1="${(-g.barHalfWidth).toFixed(1)}" y1="${g.barY.toFixed(1)}" x2="${g.barHalfWidth.toFixed(1)}" y2="${g.barY.toFixed(1)}" stroke="#2563eb" stroke-width="${g.barStroke.toFixed(2)}" stroke-linecap="round" />`
          : '';

      return `<g class="map-annotation-pin">
        <g transform="translate(${pin.x.toFixed(1)}, ${pin.y.toFixed(1)}) rotate(${g.angleDeg.toFixed(1)})">
          <line x1="0" y1="${g.circleR.toFixed(1)}" x2="0" y2="${g.barY.toFixed(1)}" stroke="#dc2626" stroke-width="${g.circleStroke.toFixed(2)}" stroke-linecap="butt" />
          <circle cx="0" cy="0" r="${g.circleR.toFixed(1)}" fill="none" stroke="#dc2626" stroke-width="${g.circleStroke.toFixed(2)}" />
          ${barSvg}
        </g>
        <g transform="translate(${g.labelPos.x.toFixed(1)}, ${g.labelPos.y.toFixed(1)}) rotate(${counterDeg.toFixed(1)})">
          <text x="0" y="${g.line1Y.toFixed(1)}" text-anchor="middle" font-size="${g.fontSize.toFixed(1)}" font-weight="700" fill="#dc2626" stroke="#ffffff" stroke-width="3" paint-order="stroke" font-family="'Noto Sans TC','Inter',sans-serif">${escXml(ofText)}</text>
          <text x="0" y="${g.line2Y.toFixed(1)}" text-anchor="middle" font-size="${g.fontSize.toFixed(1)}" font-weight="700" fill="#dc2626" stroke="#ffffff" stroke-width="3" paint-order="stroke" font-family="'Noto Sans TC','Inter',sans-serif">${escXml(dpText)}</text>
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

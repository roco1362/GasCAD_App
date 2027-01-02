import {
  OUTPUT_PAPER_SIZES,
  PX_PER_CM,
  resolveTextFontFamily,
  TEXT_DEFAULT_COLOR,
  type OutputPaperSpec,
} from '../constants/canvas';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import type { CustomBlockRecord, ScaleContext } from '../types/block';
import { isCaseInfoFrameBinding } from '../types/caseInfo';
import type { CanvasElement, FrameData, WorldBounds } from '../types/element';
import type {
  OutputDynamicFieldBinding,
  OutputDynamicFieldDef,
  OutputMapAnnotationPin,
  OutputMapPhotoConfig,
  OutputMaskRect,
  OutputPaperSize,
  OutputTableConfig,
  OutputTableLayoutConfig,
  ProjectPayload,
} from '../types/project';
import { generateBomSummary, type BomResolveOptions } from './bom';
import {
  getElementTransformAttr,
  getElementWorldBounds,
  getUnionBounds,
} from './geometry';
import { renderElementLabelAndLeaderSvg } from './labelLayout';
import {
  getMapCompassCenter,
  MIN_PIN_BAR_WIDTH,
  normalizeCompassAngle,
  renderMapCompassSvg,
  renderMapInsetAnnotationsSvg,
} from './mapInsetTransform';
import { resolveStampElementRenderStrokeColor } from './materialCatalog';
import { escXml, getScaleRatioText } from './scale';
import { normalizeTextAlign, wrapTextLinesToWidth } from './textMetrics';

export interface OutputTableTemplateMeta {
  id: string;
  name: string;
  shortName: string;
  description: string;
  defaultPaperSize: OutputPaperSize;
  isBuiltin: boolean;
  hasHeaderFields: boolean;
  hasNoteField?: boolean;
  customBlock?: CustomBlockRecord;
}

export interface ClipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResolvedProjectLayers {
  drawElements: CanvasElement[];
  stampElements: CanvasElement[];
  outputConfig: OutputTableConfig;
}

export const DEFAULT_FRAME_DATA: FrameData = {
  projectTitle: '欣中天然氣公司管線竣工圖',
  zone: '711區',
  date: '115.11.29',
  permitNo: 'U151060173',
  dispatchNo: '第D301020479號',
  jobNo: '工 - 15 540344-1',
  address: '西屯路二段103-12號',
  contractor: '相互關懷',
  note: '該案整壓器由內管安裝',
};

export const BUILTIN_OUTPUT_TEMPLATES: OutputTableTemplateMeta[] = [
  {
    id: 'frame_sinchung_std',
    name: '欣中 A4 標準竣工圖框',
    shortName: '欣中標準表',
    description: 'A4 直式標準三列標題表（區域／日期／證號／工程資訊／審核欄）',
    defaultPaperSize: 'A4',
    isBuiltin: true,
    hasHeaderFields: true,
  },
  {
    id: 'frame_sinchung_ext',
    name: '欣中 A4 延伸竣工圖框（含備註）',
    shortName: '欣中延伸表',
    description: 'A4 直式四列標題表，增加備註欄說明工程特殊事項',
    defaultPaperSize: 'A4',
    isBuiltin: true,
    hasHeaderFields: true,
    hasNoteField: true,
  },
  {
    id: 'frame_sinchung_bom',
    name: '欣中 A4 竣工圖＋材料統計表',
    shortName: '竣工＋BOM表',
    description: '上方圖面遮罩區，下方內嵌自動材料統計表 (BOM) 與標準標題欄',
    defaultPaperSize: 'A4',
    isBuiltin: true,
    hasHeaderFields: true,
  },
  {
    id: 'frame_sinchung_a3',
    name: '欣中 A3 橫式大圖面表格',
    shortName: 'A3 橫式表',
    description: 'A3 橫式寬幅工程圖框，適合大範圍管線配置出圖',
    defaultPaperSize: 'A3_LANDSCAPE',
    isBuiltin: true,
    hasHeaderFields: true,
    hasNoteField: true,
  },
  {
    id: 'frame_clean_a4',
    name: '簡約純圖框遮罩（無表頭）',
    shortName: '簡約純圖框',
    description: '僅保留細線紙張外框與滿版遮罩視窗，不含工程標題欄',
    defaultPaperSize: 'A4',
    isBuiltin: true,
    hasHeaderFields: false,
  },
];

/** 將出圖紙張規格標準化為支援的四種規格：A4 直式、A4 橫式、A3 直式、A3 橫式 */
export function normalizeOutputPaperSize(paperSize?: string): OutputPaperSize {
  if (paperSize === 'A4_LANDSCAPE') return 'A4_LANDSCAPE';
  if (paperSize === 'A3') return 'A3';
  if (paperSize === 'A3_LANDSCAPE') return 'A3_LANDSCAPE';
  return 'A4';
}

export const OUTPUT_DYNAMIC_FIELD_BINDINGS: Array<{
  id: OutputDynamicFieldBinding;
  label: string;
}> = [
  { id: 'none', label: '自由填寫（不連動）' },
  { id: 'projectTitle', label: '工程名稱（案件資料）' },
  { id: 'jobNo', label: '工程編號（案件資料）' },
  { id: 'address', label: '工程位置（案件資料）' },
  { id: 'date', label: '施工日期（案件資料）' },
  { id: 'zone', label: '圖區（案件資料）' },
  { id: 'permitNo', label: '許可證號（案件資料）' },
  { id: 'dispatchNo', label: '派工編號（案件資料）' },
  { id: 'contractor', label: '承裝商（案件資料）' },
  { id: 'scale', label: '圖面比例尺（自動）' },
  { id: 'note', label: '備註（案件資料）' },
];

export type LayoutDragHandle =
  | 'move'
  | 'n'
  | 's'
  | 'e'
  | 'w'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se';

export function cloneMaskRect(rect?: OutputMaskRect | null): OutputMaskRect | null {
  if (!rect || typeof rect !== 'object') return null;
  const x = Number(rect.x);
  const y = Number(rect.y);
  const width = Number(rect.width);
  const height = Number(rect.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 12 ||
    height < 12
  ) {
    return null;
  }
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

export function clampMaskRectToPaper(
  rect: OutputMaskRect,
  paper: OutputPaperSpec,
  minW = 40,
  minH = 40
): OutputMaskRect {
  const halfW = paper.width / 2;
  const halfH = paper.height / 2;
  const width = Math.max(minW, Math.min(paper.width, rect.width));
  const height = Math.max(minH, Math.min(paper.height, rect.height));
  const x = Math.max(-halfW, Math.min(halfW - width, rect.x));
  const y = Math.max(-halfH, Math.min(halfH - height, rect.y));
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
  };
}

/** 依使用者拖曳的控點方向（移動或 8 向縮放）計算最新矩形並夾限於紙張範圍內 */
export function computeResizedMaskRect(
  orig: OutputMaskRect,
  handle: LayoutDragHandle,
  dx: number,
  dy: number,
  paper: OutputPaperSpec,
  minW = 40,
  minH = 24
): OutputMaskRect {
  const halfW = paper.width / 2;
  const halfH = paper.height / 2;
  if (handle === 'move') {
    return clampMaskRectToPaper(
      { x: orig.x + dx, y: orig.y + dy, width: orig.width, height: orig.height },
      paper,
      minW,
      minH
    );
  }

  let left = orig.x;
  let right = orig.x + orig.width;
  let top = orig.y;
  let bottom = orig.y + orig.height;

  if (handle.includes('w')) {
    left = Math.max(-halfW, Math.min(right - minW, orig.x + dx));
  }
  if (handle.includes('e')) {
    right = Math.min(halfW, Math.max(left + minW, orig.x + orig.width + dx));
  }
  if (handle.includes('n')) {
    top = Math.max(-halfH, Math.min(bottom - minH, orig.y + dy));
  }
  if (handle.includes('s')) {
    bottom = Math.min(halfH, Math.max(top + minH, orig.y + orig.height + dy));
  }

  return {
    x: Math.round(left * 10) / 10,
    y: Math.round(top * 10) / 10,
    width: Math.round((right - left) * 10) / 10,
    height: Math.round((bottom - top) * 10) / 10,
  };
}

export function cloneDynamicFields(
  list?: OutputDynamicFieldDef[]
): OutputDynamicFieldDef[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  return list
    .filter((f): f is OutputDynamicFieldDef => Boolean(f && typeof f === 'object'))
    .map((f, idx) => ({
      id: typeof f.id === 'string' && f.id.trim() ? f.id : `dyn_field_${idx + 1}`,
      label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : `文字欄位 ${idx + 1}`,
      x: Number.isFinite(f.x) ? Math.round(f.x * 10) / 10 : -80,
      y: Number.isFinite(f.y) ? Math.round(f.y * 10) / 10 : 0,
      width: Number.isFinite(f.width) ? Math.max(24, Math.round(f.width * 10) / 10) : 160,
      height: Number.isFinite(f.height) ? Math.max(16, Math.round(f.height * 10) / 10) : 28,
      fontSize: Number.isFinite(f.fontSize) ? Math.max(7, Math.min(72, Math.round(f.fontSize))) : 12,
      ...(f.fontFamily ? { fontFamily: f.fontFamily } : {}),
      ...(Number.isFinite(f.fontWeight) ? { fontWeight: f.fontWeight } : {}),
      ...(f.color ? { color: f.color } : {}),
      ...(f.textAlign ? { textAlign: normalizeTextAlign(f.textAlign) } : {}),
      ...(typeof f.defaultValue === 'string' ? { defaultValue: f.defaultValue } : {}),
      ...(f.binding ? { binding: f.binding } : {}),
    }));
}

function cloneDynamicValuesByTemplate(
  raw?: Record<string, Record<string, string>>
): Record<string, Record<string, string>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, Record<string, string>> = {};
  for (const [tplId, vals] of Object.entries(raw)) {
    if (!vals || typeof vals !== 'object') continue;
    const copy: Record<string, string> = {};
    for (const [fid, val] of Object.entries(vals)) {
      if (typeof val === 'string') copy[fid] = val;
    }
    out[tplId] = copy;
  }
  return out;
}

export function createDefaultDynamicField(
  existingCount: number,
  paper: OutputPaperSpec
): OutputDynamicFieldDef {
  const step = (existingCount % 6) * 18;
  const width = Math.min(180, Math.max(96, Math.round(paper.width * 0.24)));
  const height = 28;
  const x = Math.round(-width / 2 + (existingCount % 3) * 14);
  const y = Math.round(Math.min(paper.height / 2 - 48, paper.height * 0.28 + step));
  return {
    id: `dyn_${Date.now().toString(36)}_${existingCount + 1}`,
    label: `動態欄位 ${existingCount + 1}`,
    x,
    y,
    width,
    height,
    fontSize: 12,
    fontFamily: 'sans',
    fontWeight: 600,
    color: TEXT_DEFAULT_COLOR,
    textAlign: 'left',
    defaultValue: '',
    binding: 'none',
  };
}

export function buildTableLayoutSnapshotFromConfig(
  config: OutputTableConfig,
  customBlocks: CustomBlockRecord[] = []
): OutputTableLayoutConfig {
  const mainMask = getTableMaskClipRect(config, customBlocks);
  const mapMask = getMapInsetMaskClipRect(config, customBlocks);
  const dynamicFields = resolveOutputDynamicFields(config, customBlocks);
  return {
    paperSize: normalizeOutputPaperSize(config.paperSize),
    tableScale:
      typeof config.tableScale === 'number' && Number.isFinite(config.tableScale)
        ? Math.max(0.2, Math.min(3, Number(config.tableScale.toFixed(3))))
        : 1,
    tableOffsetX:
      typeof config.tableOffsetX === 'number' && Number.isFinite(config.tableOffsetX)
        ? Math.round(config.tableOffsetX * 10) / 10
        : 0,
    tableOffsetY:
      typeof config.tableOffsetY === 'number' && Number.isFinite(config.tableOffsetY)
        ? Math.round(config.tableOffsetY * 10) / 10
        : 0,
    mainMask: { ...mainMask },
    showMapMask: config.showMapMask !== false,
    mapMask: { ...mapMask },
    dynamicFields: cloneDynamicFields(dynamicFields),
  };
}

function cloneMapAnnotations(
  list?: OutputMapAnnotationPin[]
): OutputMapAnnotationPin[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  return list
    .filter((pin): pin is OutputMapAnnotationPin => Boolean(pin && typeof pin === 'object'))
    .map((pin, idx) => {
      const x = Number.isFinite(pin.x) ? pin.x : 0;
      const y = Number.isFinite(pin.y) ? pin.y : 0;
      const leaderEndX = Number.isFinite(pin.leaderEndX) ? pin.leaderEndX : x + 46;
      const leaderEndY = Number.isFinite(pin.leaderEndY) ? pin.leaderEndY : y - 34;
      const p1x = Number.isFinite(pin.refLineP1?.x) ? pin.refLineP1.x : x - 28;
      const p1y = Number.isFinite(pin.refLineP1?.y) ? pin.refLineP1.y : y + 18;
      const p2x = Number.isFinite(pin.refLineP2?.x) ? pin.refLineP2.x : x + 28;
      const p2y = Number.isFinite(pin.refLineP2?.y) ? pin.refLineP2.y : y + 18;
      const labelX = Number.isFinite(pin.labelX) ? pin.labelX : leaderEndX + 8;
      const labelY = Number.isFinite(pin.labelY) ? pin.labelY : leaderEndY - 6;
      return {
        id: typeof pin.id === 'string' && pin.id.trim() ? pin.id : `map_pin_${idx + 1}`,
        x,
        y,
        leaderEndX,
        leaderEndY,
        refLineP1: { x: p1x, y: p1y },
        refLineP2: { x: p2x, y: p2y },
        showRefLine: pin.showRefLine !== false,
        labelX,
        labelY,
        ofValue: typeof pin.ofValue === 'string' ? pin.ofValue : '',
        dpValue: typeof pin.dpValue === 'string' ? pin.dpValue : '',
        ...(typeof pin.stemLength === 'number' && Number.isFinite(pin.stemLength)
          ? { stemLength: pin.stemLength }
          : {}),
        ...(typeof pin.angle === 'number' && Number.isFinite(pin.angle)
          ? { angle: pin.angle }
          : {}),
        ...(typeof pin.scale === 'number' && Number.isFinite(pin.scale)
          ? { scale: pin.scale }
          : {}),
        ...(typeof pin.barWidth === 'number' &&
        Number.isFinite(pin.barWidth) &&
        pin.barWidth >= MIN_PIN_BAR_WIDTH
          ? { barWidth: pin.barWidth }
          : {}),
        ...(typeof pin.labelOffsetX === 'number' && Number.isFinite(pin.labelOffsetX)
          ? { labelOffsetX: pin.labelOffsetX }
          : {}),
        ...(typeof pin.labelOffsetY === 'number' && Number.isFinite(pin.labelOffsetY)
          ? { labelOffsetY: pin.labelOffsetY }
          : {}),
      };
    });
}

export function createDefaultOutputConfig(
  override?: Partial<OutputTableConfig>
): OutputTableConfig {
  const clonedMainMask = cloneMaskRect(override?.mainMaskRect);
  const clonedMapMask = cloneMaskRect(override?.mapMaskRect);
  const clonedDynamicFields =
    override?.dynamicFields !== undefined ? cloneDynamicFields(override.dynamicFields) : undefined;
  const clonedDynamicValues = cloneDynamicValuesByTemplate(override?.dynamicValuesByTemplate);
  return {
    templateId: override?.templateId ?? '',
    paperSize: normalizeOutputPaperSize(override?.paperSize),
    artworkOffsetX: override?.artworkOffsetX ?? 0,
    artworkOffsetY: override?.artworkOffsetY ?? 0,
    artworkScale: override?.artworkScale ?? 1,
    artworkAngle: override?.artworkAngle ?? 0,
    ...(override?.tableScale !== undefined ? { tableScale: override.tableScale } : {}),
    ...(override?.tableOffsetX !== undefined ? { tableOffsetX: override.tableOffsetX } : {}),
    ...(override?.tableOffsetY !== undefined ? { tableOffsetY: override.tableOffsetY } : {}),
    ...(clonedMainMask ? { mainMaskRect: clonedMainMask } : {}),
    ...(clonedMapMask ? { mapMaskRect: clonedMapMask } : {}),
    ...(clonedDynamicFields !== undefined ? { dynamicFields: clonedDynamicFields } : {}),
    ...(clonedDynamicValues ? { dynamicValuesByTemplate: clonedDynamicValues } : {}),
    frameData: {
      ...DEFAULT_FRAME_DATA,
      ...(override?.frameData || {}),
    },
    ...(override?.frameManualOverrides
      ? { frameManualOverrides: { ...override.frameManualOverrides } }
      : {}),
    maskInsetTop: override?.maskInsetTop ?? 24,
    maskInsetRight: override?.maskInsetRight ?? 24,
    maskInsetBottom: override?.maskInsetBottom ?? 24,
    maskInsetLeft: override?.maskInsetLeft ?? 24,
    showOverflowGhost: override?.showOverflowGhost ?? true,
    showMapMask: override?.showMapMask ?? true,
    mapPhoto: override?.mapPhoto ?? null,
    mapCompassAngle: normalizeCompassAngle(override?.mapCompassAngle ?? 0),
    ...(override?.mapCompassStyleId !== undefined
      ? { mapCompassStyleId: override.mapCompassStyleId }
      : {}),
    ...(override?.mapCompassCustomDataUrl !== undefined
      ? { mapCompassCustomDataUrl: override.mapCompassCustomDataUrl }
      : {}),
    ...(override?.mapCompassDiameterCm !== undefined
      ? { mapCompassDiameterCm: override.mapCompassDiameterCm }
      : {}),
    ...(override?.mapCompassShowAngleLabel !== undefined
      ? { mapCompassShowAngleLabel: override.mapCompassShowAngleLabel }
      : {}),
    ...(override?.mapCompassOffsetX !== undefined
      ? { mapCompassOffsetX: override.mapCompassOffsetX }
      : {}),
    ...(override?.mapCompassOffsetY !== undefined
      ? { mapCompassOffsetY: override.mapCompassOffsetY }
      : {}),
    mapAnnotations: cloneMapAnnotations(override?.mapAnnotations),
  };
}

/** 取得圖塊庫「圖表」分類之自訂表格清單（不再提供內建寫死表格） */
export function getAvailableOutputTemplates(
  customBlocks: CustomBlockRecord[] = [],
  includeAllCustomBlocks = false
): OutputTableTemplateMeta[] {
  const customTableBlocks = includeAllCustomBlocks
    ? customBlocks
    : customBlocks.filter((cb) => cb.category === 'FRAME_BLOCK');

  return customTableBlocks.map((cb) => {
    const bw = cb.customBounds?.width ?? 200;
    const bh = cb.customBounds?.height ?? 200;
    const savedPaper = cb.outputLayout?.paperSize;
    const inferredPaper: OutputPaperSize = savedPaper
      ? normalizeOutputPaperSize(savedPaper)
      : bw > bh * 1.15
        ? 'A4_LANDSCAPE'
        : 'A4';
    const dynCount = cb.outputLayout?.dynamicFields?.length ?? 0;
    const hasSavedLayout = Boolean(
      cb.outputLayout &&
        (cb.outputLayout.mainMask || cb.outputLayout.mapMask || dynCount > 0 || cb.outputLayout.paperSize)
    );
    return {
      id: cb.id,
      name: cb.name,
      shortName: cb.name,
      description: hasSavedLayout
        ? `${OUTPUT_PAPER_SIZES[inferredPaper].shortLabel} · ${dynCount} 個動態欄位`
        : '圖表分類自訂表格（可進入版型配置設定遮罩與動態欄位）',
      defaultPaperSize: inferredPaper,
      isBuiltin: false,
      hasHeaderFields: false,
      customBlock: cb,
    };
  });
}

function isLegacyFrameElement(
  el: CanvasElement,
  customBlocks: CustomBlockRecord[]
): boolean {
  if (el.defId === 'frame_sinchung_std' || el.defId === 'frame_sinchung_ext') {
    return true;
  }
  const def = getDefById(el.defId, customBlocks);
  return Boolean(def?.isFrame);
}

/**
 * 將任意專案 payload（含 v1 舊檔與 v2 新檔）統一解析為三區資料：
 * - drawElements（繪圖區）
 * - stampElements（貼圖區）
 * - outputConfig（出圖區表格遮罩設定）
 */
export function resolveProjectLayers(
  payload: ProjectPayload,
  customBlocks: CustomBlockRecord[] = []
): ResolvedProjectLayers {
  const hasV2Layers = Array.isArray(payload.stampElements);
  if (hasV2Layers) {
    return {
      drawElements: Array.isArray(payload.drawElements) ? payload.drawElements : [],
      stampElements: payload.stampElements || [],
      outputConfig: createDefaultOutputConfig(payload.outputConfig),
    };
  }

  // v1 舊版檔案自動升級：將既有圖框抽離至出圖區表格設定，其餘管線／圖塊歸入貼圖區
  const legacyElements = Array.isArray(payload.elements) ? payload.elements : [];
  let extractedTemplateId =
    payload.canvasSize === 'A3' ? 'frame_sinchung_a3' : 'frame_sinchung_std';
  let extractedPaperSize: OutputPaperSize =
    payload.canvasSize === 'A3' ? 'A3_LANDSCAPE' : 'A4';
  let extractedFrameData: FrameData | undefined;
  const stampElements: CanvasElement[] = [];

  for (const el of legacyElements) {
    if (isLegacyFrameElement(el, customBlocks)) {
      if (!extractedFrameData) {
        if (el.defId === 'frame_sinchung_ext') {
          extractedTemplateId = 'frame_sinchung_ext';
          extractedPaperSize = 'A4';
        } else if (el.defId === 'frame_sinchung_std') {
          extractedTemplateId = 'frame_sinchung_std';
          extractedPaperSize = 'A4';
        }
        if (el.frameData) {
          extractedFrameData = { ...DEFAULT_FRAME_DATA, ...el.frameData };
        }
      }
      continue;
    }
    stampElements.push(el);
  }

  return {
    drawElements: [],
    stampElements,
    outputConfig: createDefaultOutputConfig({
      templateId: extractedTemplateId,
      paperSize: extractedPaperSize,
      frameData: extractedFrameData || DEFAULT_FRAME_DATA,
    }),
  };
}

export function getOutputPaperSpec(paperSize: OutputPaperSize): OutputPaperSpec {
  return OUTPUT_PAPER_SIZES[normalizeOutputPaperSize(paperSize)];
}

/** 計算表格遮罩內的「貼圖作品裁切視窗（大遮罩）」座標（紙張中心為 0,0） */
export function getTableMaskClipRect(
  config: OutputTableConfig,
  customBlocks: CustomBlockRecord[] = []
): ClipRect {
  const paper = getOutputPaperSpec(config.paperSize);
  const x0 = -paper.width / 2;
  const y0 = -paper.height / 2;

  // 1. 優先採用專案內調整好的可變大遮罩矩形
  const explicitMain = cloneMaskRect(config.mainMaskRect);
  if (explicitMain) {
    return clampMaskRectToPaper(explicitMain, paper, 40, 40);
  }

  // 2. 次優先採用所選「圖表」圖塊範本儲存的預設大遮罩
  const cb = customBlocks.find((item) => item.id === config.templateId);
  const savedMain = cloneMaskRect(cb?.outputLayout?.mainMask);
  if (savedMain) {
    return clampMaskRectToPaper(savedMain, paper, 40, 40);
  }

  // 3. 尚未選表或使用圖表分類自訂表格（未自訂遮罩矩形時以四邊內縮推算）
  const isBuiltin = BUILTIN_OUTPUT_TEMPLATES.some((t) => t.id === config.templateId);
  if (cb || !isBuiltin) {
    const top = Math.max(0, config.maskInsetTop ?? 24);
    const right = Math.max(0, config.maskInsetRight ?? 24);
    const bottom = Math.max(0, config.maskInsetBottom ?? 24);
    const left = Math.max(0, config.maskInsetLeft ?? 24);
    return {
      x: x0 + left,
      y: y0 + top,
      width: Math.max(80, paper.width - left - right),
      height: Math.max(80, paper.height - top - bottom),
    };
  }

  // 4. 舊專案內建表格向下相容
  if (config.templateId === 'frame_clean_a4') {
    const pad = 26;
    return {
      x: x0 + pad,
      y: y0 + pad,
      width: Math.max(100, paper.width - pad * 2),
      height: Math.max(100, paper.height - pad * 2),
    };
  }

  const outerMargin = 26;
  const innerInset = 14;
  const ix0 = x0 + outerMargin + innerInset;
  const iy0 = y0 + outerMargin + innerInset;
  const iw = paper.width - (outerMargin + innerInset) * 2;
  const ih = paper.height - (outerMargin + innerInset) * 2;

  if (config.templateId === 'frame_sinchung_ext' || config.templateId === 'frame_sinchung_a3') {
    const tbH = 108;
    const metaH = 38;
    return {
      x: ix0 + 2,
      y: iy0 + 2,
      width: Math.max(100, iw - 4),
      height: Math.max(100, ih - tbH - metaH - 4),
    };
  }

  if (config.templateId === 'frame_sinchung_bom') {
    const tbH = 82;
    const metaH = 34;
    const bomH = 196;
    return {
      x: ix0 + 2,
      y: iy0 + 2,
      width: Math.max(100, iw - 4),
      height: Math.max(100, ih - tbH - metaH - bomH - 8),
    };
  }

  const tbH = 82;
  const metaH = 38;
  return {
    x: ix0 + 2,
    y: iy0 + 2,
    width: Math.max(100, iw - 4),
    height: Math.max(100, ih - tbH - metaH - 4),
  };
}

/** 取得出圖紙張對應的預設地圖小遮罩邊長（公分）：A4（直／橫）為 10cm、A3（直／橫）為 15cm */
export function getMapInsetMaskSizeCm(paperSize?: string): number {
  const norm = normalizeOutputPaperSize(paperSize);
  return norm === 'A3' || norm === 'A3_LANDSCAPE' ? 15 : 10;
}

/** 計算位置略圖「地圖相片小遮罩」座標（支援專案與表格範本自訂位置大小，未設定時預設左上角 10/15cm） */
export function getMapInsetMaskClipRect(
  config: OutputTableConfig,
  customBlocks: CustomBlockRecord[] = []
): ClipRect {
  const paper = getOutputPaperSpec(config.paperSize);

  const explicitMap = cloneMaskRect(config.mapMaskRect);
  if (explicitMap) {
    return clampMaskRectToPaper(explicitMap, paper, 40, 40);
  }

  const cb = customBlocks.find((item) => item.id === config.templateId);
  const savedMap = cloneMaskRect(cb?.outputLayout?.mapMask);
  if (savedMap) {
    return clampMaskRectToPaper(savedMap, paper, 40, 40);
  }

  const mainClip = getTableMaskClipRect(config, customBlocks);
  const sizePx = Math.round(getMapInsetMaskSizeCm(config.paperSize) * PX_PER_CM);
  return {
    x: mainClip.x,
    y: mainClip.y,
    width: Math.min(sizePx, mainClip.width),
    height: Math.min(sizePx, mainClip.height),
  };
}

/** 取得目前表格有效之動態文字輸入框定義清單（優先取 config.dynamicFields，否則取表格範本） */
export function resolveOutputDynamicFields(
  config: OutputTableConfig,
  customBlocks: CustomBlockRecord[] = []
): OutputDynamicFieldDef[] {
  if (Array.isArray(config.dynamicFields)) {
    return config.dynamicFields;
  }
  const cb = customBlocks.find((item) => item.id === config.templateId);
  if (cb?.outputLayout?.dynamicFields) {
    return cb.outputLayout.dynamicFields;
  }
  return [];
}

/** 解析單一動態文字輸入框於目前專案應顯示之文字（支援本案手動值、案件基本資料自動帶入與預設文字） */
export function resolveDynamicFieldDisplayValue(
  field: OutputDynamicFieldDef,
  config: OutputTableConfig,
  scaleCtx: ScaleContext
): { text: string; isManual: boolean; autoText: string } {
  const d: FrameData = { ...DEFAULT_FRAME_DATA, ...(config.frameData || {}) };
  let autoText = field.defaultValue ?? '';
  switch (field.binding) {
    case 'projectTitle':
      autoText = d.projectTitle || '';
      break;
    case 'jobNo':
      autoText = d.jobNo || '';
      break;
    case 'address':
      autoText = d.address || '';
      break;
    case 'date':
      autoText = d.date || '';
      break;
    case 'zone':
      autoText = d.zone || '';
      break;
    case 'permitNo':
      autoText = d.permitNo || '';
      break;
    case 'dispatchNo':
      autoText = d.dispatchNo || '';
      break;
    case 'contractor':
      autoText = d.contractor || '';
      break;
    case 'scale':
      autoText = getScaleRatioText(scaleCtx);
      break;
    case 'note':
      autoText = d.note || '';
      break;
    default:
      break;
  }

  if (isCaseInfoFrameBinding(field.binding)) {
    return {
      text: autoText,
      isManual: false,
      autoText,
    };
  }

  const tplKey = config.templateId || '__blank__';
  const tplVals = config.dynamicValuesByTemplate?.[tplKey];
  if (tplVals && Object.prototype.hasOwnProperty.call(tplVals, field.id)) {
    return {
      text: tplVals[field.id] ?? '',
      isManual: true,
      autoText,
    };
  }

  return {
    text: autoText,
    isManual: false,
    autoText,
  };
}

/** 將目前表格的所有動態文字輸入框渲染為向量 SVG（供匯出 PNG／SVG／PDF 與縮圖共用） */
export function renderOutputDynamicFieldsSvg(
  config: OutputTableConfig,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  clipPrefix = 'giso_dyn_clip'
): string {
  const fields = resolveOutputDynamicFields(config, customBlocks);
  if (fields.length === 0) return '';

  const parts: string[] = [];
  for (let idx = 0; idx < fields.length; idx += 1) {
    const f = fields[idx];
    const { text } = resolveDynamicFieldDisplayValue(f, config, scaleCtx);
    if (!text) continue;

    const fs = Math.max(7, Math.min(72, f.fontSize || 12));
    const fw = f.fontWeight || 600;
    const ff = resolveTextFontFamily(f.fontFamily);
    const col = f.color || TEXT_DEFAULT_COLOR;
    const align = normalizeTextAlign(f.textAlign ?? 'left');
    const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
    const padX = 4;
    const textX =
      align === 'left'
        ? f.x + padX
        : align === 'right'
          ? f.x + f.width - padX
          : f.x + f.width / 2;

    const availWidth = Math.max(fs, f.width - padX * 2);
    const lines = wrapTextLinesToWidth(text, availWidth, fs);
    const lineH = fs * 1.25;
    const totalTextH = lines.length * lineH;
    const centerY = f.y + f.height / 2;
    const startY =
      totalTextH >= f.height - 4
        ? f.y + fs * 1.05
        : centerY - ((lines.length - 1) * lineH) / 2 + fs * 0.35;
    const fieldClipId = `${clipPrefix}_${idx}`;

    const tspans =
      lines.length > 1
        ? lines
            .map(
              (line, i) =>
                `<tspan x="${textX.toFixed(1)}" dy="${i === 0 ? '0' : lineH.toFixed(1)}">${escXml(
                  line || ' '
                )}</tspan>`
            )
            .join('')
        : escXml(lines[0] ?? text);

    parts.push(`
      <clipPath id="${fieldClipId}">
        <rect x="${f.x.toFixed(1)}" y="${f.y.toFixed(1)}" width="${f.width.toFixed(1)}" height="${f.height.toFixed(1)}" />
      </clipPath>
      <g clip-path="url(#${fieldClipId})">
        <text x="${textX.toFixed(1)}" y="${startY.toFixed(1)}" text-anchor="${anchor}" font-size="${fs}" font-family="${escXml(
          ff
        )}" font-weight="${fw}" fill="${escXml(col)}">${tspans}</text>
      </g>
    `);
  }

  if (parts.length === 0) return '';
  return `<g id="output-dynamic-fields">${parts.join('')}</g>`;
}

/** 計算地圖相片以 cover 比例鋪滿小遮罩時的基準繪製寬高與中心點 */
export function computeMapPhotoDrawSize(
  mapPhoto: Pick<OutputMapPhotoConfig, 'naturalWidth' | 'naturalHeight'>,
  mapClip: ClipRect
): { drawW: number; drawH: number; centerX: number; centerY: number } {
  const natW = Math.max(1, mapPhoto.naturalWidth || 1);
  const natH = Math.max(1, mapPhoto.naturalHeight || 1);
  const baseScale = Math.max(mapClip.width / natW, mapClip.height / natH);
  return {
    drawW: natW * baseScale,
    drawH: natH * baseScale,
    centerX: mapClip.x + mapClip.width / 2,
    centerY: mapClip.y + mapClip.height / 2,
  };
}

/** 出圖區與遮罩內容最小數值安全下限（僅避免除以零與 scale(0)，視覺上不限制縮小範圍） */
export const OUTPUT_MIN_SCALE = 0.001;

/** 計算將貼圖區作品自動置中並適配表格遮罩視窗所需的偏移與縮放 */
export function computeAutoFitArtworkTransform(
  stampElements: CanvasElement[],
  config: OutputTableConfig,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): { artworkOffsetX: number; artworkOffsetY: number; artworkScale: number } {
  const clip = getTableMaskClipRect(config, customBlocks);
  const clipCx = clip.x + clip.width / 2;
  const clipCy = clip.y + clip.height / 2;

  if (stampElements.length === 0) {
    return { artworkOffsetX: 0, artworkOffsetY: 0, artworkScale: 1 };
  }

  const bounds = getUnionBounds(stampElements, scaleCtx, customBlocks);
  if (!bounds) {
    return { artworkOffsetX: 0, artworkOffsetY: 0, artworkScale: 1 };
  }

  const artW = Math.max(40, bounds.maxX - bounds.minX);
  const artH = Math.max(40, bounds.maxY - bounds.minY);
  const artCx = (bounds.minX + bounds.maxX) / 2;
  const artCy = (bounds.minY + bounds.maxY) / 2;

  const pad = 28;
  const availW = Math.max(60, clip.width - pad * 2);
  const availH = Math.max(60, clip.height - pad * 2);
  const rawScale = Math.min(availW / artW, availH / artH);
  const clampedScale = Number(Math.min(1.6, Math.max(OUTPUT_MIN_SCALE, rawScale)).toFixed(4));

  const offsetX = Number((clipCx - artCx * clampedScale).toFixed(1));
  const offsetY = Number((clipCy - artCy * clampedScale).toFixed(1));

  return {
    artworkOffsetX: offsetX,
    artworkOffsetY: offsetY,
    artworkScale: clampedScale,
  };
}

/** 將貼圖區世界座標轉換至出圖區紙張座標（與 buildOutputCompositionSvg 之 transform 完全一致） */
export function stampWorldToOutputPaperPoint(
  wx: number,
  wy: number,
  config: Pick<OutputTableConfig, 'artworkOffsetX' | 'artworkOffsetY' | 'artworkScale' | 'artworkAngle'>
): { x: number; y: number } {
  const artX = config.artworkOffsetX || 0;
  const artY = config.artworkOffsetY || 0;
  const artScale = Math.max(OUTPUT_MIN_SCALE, config.artworkScale || 1);
  const rad = ((config.artworkAngle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sx = wx * artScale;
  const sy = wy * artScale;
  return {
    x: artX + sx * cos - sy * sin,
    y: artY + sx * sin + sy * cos,
  };
}

/** 判斷貼圖區世界包圍盒在套用出圖區位移／縮放／旋轉後，是否落在出圖表格主遮罩區內 */
export function isWorldBoundsInOutputMask(
  bounds: WorldBounds,
  config: OutputTableConfig,
  customBlocks: CustomBlockRecord[] = []
): boolean {
  const clip = getTableMaskClipRect(config, customBlocks);
  const corners = [
    stampWorldToOutputPaperPoint(bounds.minX, bounds.minY, config),
    stampWorldToOutputPaperPoint(bounds.maxX, bounds.minY, config),
    stampWorldToOutputPaperPoint(bounds.maxX, bounds.maxY, config),
    stampWorldToOutputPaperPoint(bounds.minX, bounds.maxY, config),
  ];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }

  const eps = 1;
  return (
    maxX > clip.x + eps &&
    minX < clip.x + clip.width - eps &&
    maxY > clip.y + eps &&
    minY < clip.y + clip.height - eps
  );
}

/**
 * 篩選出實際落在「出圖區表格主遮罩」內的圖塊物件（供 BOM 統計使用）：
 * - 超出出圖區遮罩範圍外的物件全部排除
 * - 由自訂圖塊展開的群組以整體聯集包圍盒一次判定，確保群組完整納入或排除
 */
export function filterElementsInOutputMask(
  stampElements: CanvasElement[],
  config: OutputTableConfig,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): CanvasElement[] {
  if (stampElements.length === 0) return [];

  const groupBuckets = new Map<string, CanvasElement[]>();
  for (const el of stampElements) {
    if (el.sourceBlockId && el.groupId) {
      const key = `${el.groupId}|${el.sourceBlockId}`;
      const list = groupBuckets.get(key);
      if (list) list.push(el);
      else groupBuckets.set(key, [el]);
    }
  }

  const groupInMask = new Map<string, boolean>();
  for (const [key, members] of groupBuckets.entries()) {
    const union = getUnionBounds(members, scaleCtx, customBlocks);
    groupInMask.set(key, Boolean(union && isWorldBoundsInOutputMask(union, config, customBlocks)));
  }

  return stampElements.filter((el) => {
    if (el.sourceBlockId && el.groupId) {
      return Boolean(groupInMask.get(`${el.groupId}|${el.sourceBlockId}`));
    }
    const bounds = getElementWorldBounds(el, scaleCtx, customBlocks);
    return isWorldBoundsInOutputMask(bounds, config, customBlocks);
  });
}

/** 渲染貼圖區物件 SVG 群組內容（供出圖預覽、匯出與縮圖共用） */
export function renderElementsToSvgString(
  elements: CanvasElement[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, import('../types/block').BlockAttributesConfig> = {},
  bomOptions?: BomResolveOptions
): string {
  const layerRank = (el: CanvasElement) => {
    const def = getDefById(el.defId, customBlocks);
    if (def?.isFrame) return 0;
    if (el.defId === 'draw_fill_region') return 1;
    return 2;
  };

  const sorted = [...elements].sort((a, b) => layerRank(a) - layerRank(b));
  const effectiveMetadata = bomOptions?.blockMetadata ?? blockMetadata;

  return sorted
    .map((el) => {
      const def = getDefById(el.defId, customBlocks);
      if (!def) return '';
      const resolvedStrokeColor = resolveStampElementRenderStrokeColor(el, def, {
        customBlocks,
        blockMetadata: effectiveMetadata,
        blockGroups: bomOptions?.blockGroups,
        customCategories: bomOptions?.customCategories,
      });
      const renderEl =
        resolvedStrokeColor !== el.strokeColor
          ? { ...el, strokeColor: resolvedStrokeColor }
          : el;
      const inner = getBlockSvgContent(def, renderEl, false, scaleCtx, effectiveMetadata);
      const labelSvg = renderElementLabelAndLeaderSvg(
        el,
        def,
        scaleCtx,
        effectiveMetadata,
        customBlocks
      );
      return `<g transform="${getElementTransformAttr(el)}">${inner}</g>${labelSvg}`;
    })
    .join('\n');
}

function renderSinChungTableOverlaySvg(
  config: OutputTableConfig,
  stampElements: CanvasElement[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[],
  options: { isExt?: boolean; includeBom?: boolean; bomOptions?: BomResolveOptions }
): string {
  const paper = getOutputPaperSpec(config.paperSize);
  const outerMargin = 26;
  const innerInset = 14;
  const w = paper.width - outerMargin * 2;
  const h = paper.height - outerMargin * 2;
  const x0 = -w / 2;
  const y0 = -h / 2;

  const ix0 = x0 + innerInset;
  const iy0 = y0 + innerInset;
  const iw = w - innerInset * 2;
  const ih = h - innerInset * 2;

  const isExt = Boolean(options.isExt);
  const includeBom = Boolean(options.includeBom);
  const rowH = 27;
  const tbH = isExt ? rowH * 4 : rowH * 3;
  const tbY = iy0 + ih - tbH;
  const metaH = includeBom ? 34 : 38;
  const bomH = includeBom ? 196 : 0;

  const d: FrameData = { ...DEFAULT_FRAME_DATA, ...(config.frameData || {}) };
  const ratioTxt = getScaleRatioText(scaleCtx);
  const titleText = d.projectTitle?.trim() || '欣中天然氣公司管線竣工圖';

  // 標題欄比例化欄寬，支援 A4 直式 / 橫式 / A3 等不同寬度
  const c1 = ix0 + Math.round(iw * 0.125); // 標籤 1
  const c2 = ix0 + Math.round(iw * 0.52); // 主內容 1
  const c3 = ix0 + Math.round(iw * 0.635); // 標籤 2
  const c4 = ix0 + Math.round(iw * 0.785); // 主內容 2
  const c5 = ix0 + Math.round(iw * 0.885); // 審核標籤

  const mid1 = (ix0 + c1) / 2;
  const mid3 = (c2 + c3) / 2;
  const mid4 = (c3 + c4) / 2;
  const mid5 = (c4 + c5) / 2;

  // 遮罩底層白板：保護標題欄、中段文字與 BOM 區域不被下層圖面滲透
  const protectedTopY = tbY - metaH - bomH;
  const protectedHeight = iy0 + ih - protectedTopY;

  let bomSvg = '';
  if (includeBom) {
    const bomY = tbY - metaH - bomH;
    const maskedElements = filterElementsInOutputMask(
      stampElements,
      config,
      scaleCtx,
      customBlocks
    );
    const summary = generateBomSummary(maskedElements, customBlocks, options.bomOptions);
    const bomRows: Array<{ col1: string; col2: string; col3: string; col4: string }> = [];
    for (const p of summary.pipes.slice(0, 4)) {
      const spec = [p.material !== '-' ? p.material : '', p.diameter !== '-' ? p.diameter : '']
        .filter(Boolean)
        .join(' ');
      bomRows.push({
        col1: p.partCode,
        col2: `${p.name}${spec ? ` (${spec})` : ''}`,
        col3: `${p.segmentCount} 段`,
        col4: `${p.totalLengthM.toFixed(2)} M`,
      });
    }
    for (const f of summary.fittings.slice(0, Math.max(0, 6 - bomRows.length))) {
      const spec = [f.material !== '-' ? f.material : '', f.diameter !== '-' ? f.diameter : '']
        .filter(Boolean)
        .join(' ');
      bomRows.push({
        col1: f.partCode,
        col2: `${f.name}${spec ? ` (${spec})` : ''}`,
        col3: f.category || '個體',
        col4: `${f.count} 只`,
      });
    }

    const headerY = bomY + 24;
    const rowStart = bomY + 46;
    const bomRowH = 22;
    const colA = ix0 + Math.round(iw * 0.18);
    const colB = ix0 + Math.round(iw * 0.66);
    const colC = ix0 + Math.round(iw * 0.82);

    const rowsSvg =
      bomRows.length > 0
        ? bomRows
            .map((r, idx) => {
              const ry = rowStart + idx * bomRowH;
              return `
                <line x1="${ix0}" y1="${ry + bomRowH}" x2="${ix0 + iw}" y2="${ry + bomRowH}" stroke="#cbd5e1" stroke-width="0.8" />
                <text x="${ix0 + 10}" y="${ry + 15}" font-size="10.5" fill="#334155">${escXml(r.col1)}</text>
                <text x="${colA + 10}" y="${ry + 15}" font-size="10.5" fill="#0f172a" font-weight="600">${escXml(r.col2)}</text>
                <text x="${colB + 10}" y="${ry + 15}" font-size="10.5" fill="#475569">${escXml(r.col3)}</text>
                <text x="${ix0 + iw - 10}" y="${ry + 15}" text-anchor="end" font-size="10.5" fill="#0f172a" font-weight="700">${escXml(r.col4)}</text>
              `;
            })
            .join('')
        : `<text x="${ix0 + iw / 2}" y="${rowStart + 42}" text-anchor="middle" font-size="11.5" fill="#94a3b8">遮罩區內尚無具編號之全紅圖塊</text>`;

    bomSvg = `
      <g>
        <rect x="${ix0}" y="${bomY}" width="${iw}" height="${bomH}" fill="#ffffff" stroke="#1e293b" stroke-width="1.1" />
        <rect x="${ix0}" y="${bomY}" width="${iw}" height="24" fill="#f1f5f9" stroke="#1e293b" stroke-width="1" />
        <text x="${ix0 + 10}" y="${bomY + 16}" font-size="11.5" font-weight="700" fill="#0f172a">材料統計明細表 (BOM)</text>
        <text x="${ix0 + iw - 10}" y="${bomY + 16}" text-anchor="end" font-size="10.5" font-weight="600" fill="#dc2626">
          新設管 ${summary.totalNewPipeM.toFixed(2)}M ｜ 新設零件 ${summary.totalFittingCount}只
        </text>
        <rect x="${ix0}" y="${headerY}" width="${iw}" height="22" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.9" />
        <text x="${ix0 + 10}" y="${headerY + 15}" font-size="10.5" font-weight="600" fill="#475569">編號</text>
        <text x="${colA + 10}" y="${headerY + 15}" font-size="10.5" font-weight="600" fill="#475569">名稱 / 規格</text>
        <text x="${colB + 10}" y="${headerY + 15}" font-size="10.5" font-weight="600" fill="#475569">分類/段數</text>
        <text x="${ix0 + iw - 10}" y="${headerY + 15}" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">合計</text>
        <line x1="${colA}" y1="${headerY}" x2="${colA}" y2="${bomY + bomH}" stroke="#cbd5e1" stroke-width="0.8" />
        <line x1="${colB}" y1="${headerY}" x2="${colB}" y2="${bomY + bomH}" stroke="#cbd5e1" stroke-width="0.8" />
        <line x1="${colC}" y1="${headerY}" x2="${colC}" y2="${bomY + bomH}" stroke="#cbd5e1" stroke-width="0.8" />
        ${rowsSvg}
      </g>
    `;
  }

  return `
    <g id="output-table-mask">
      <!-- 保護表格區域底色不透明，確保遮罩乾淨 -->
      <rect x="${ix0}" y="${protectedTopY}" width="${iw}" height="${protectedHeight}" fill="#ffffff" />

      <!-- 外藍框與內黑框（圖面視窗中空，呈現下方貼圖區作品） -->
      <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="#2563eb" stroke-width="2.2" />
      <rect x="${ix0}" y="${iy0}" width="${iw}" height="${ih}" fill="none" stroke="#1e293b" stroke-width="1.3" />

      ${bomSvg}

      <!-- 表格上方基本工程資訊列 -->
      <text x="${ix0 + 10}" y="${tbY - 10}" font-size="13" fill="#2563eb" font-weight="600">${escXml(d.zone || '')}</text>
      <text x="${ix0 + Math.round(iw * 0.28)}" y="${tbY - 10}" font-size="13" fill="#2563eb">施工日期：${escXml(d.date || '')}</text>
      <text x="${ix0 + iw - 10}" y="${tbY - 23}" text-anchor="end" font-size="11.5" fill="#2563eb">挖路許可證號：${escXml(d.permitNo || '')}</text>
      <text x="${ix0 + iw - 10}" y="${tbY - 8}" text-anchor="end" font-size="11.5" fill="#2563eb">派工編號：${escXml(d.dispatchNo || '')}</text>

      <!-- 欣中標準標題欄 -->
      <rect x="${ix0}" y="${tbY}" width="${iw}" height="${tbH}" fill="#ffffff" stroke="#1e293b" stroke-width="1.2" />
      <line x1="${ix0}" y1="${tbY + rowH}" x2="${ix0 + iw}" y2="${tbY + rowH}" stroke="#1e293b" stroke-width="1" />
      <line x1="${ix0}" y1="${tbY + rowH * 2}" x2="${ix0 + iw}" y2="${tbY + rowH * 2}" stroke="#1e293b" stroke-width="1" />
      ${isExt ? `<line x1="${ix0}" y1="${tbY + rowH * 3}" x2="${ix0 + iw}" y2="${tbY + rowH * 3}" stroke="#1e293b" stroke-width="1" />` : ''}

      <line x1="${c1}" y1="${tbY}" x2="${c1}" y2="${tbY + tbH}" stroke="#1e293b" stroke-width="1" />
      <line x1="${c2}" y1="${tbY}" x2="${c2}" y2="${tbY + rowH * 3}" stroke="#1e293b" stroke-width="1" />
      <line x1="${c3}" y1="${tbY}" x2="${c3}" y2="${tbY + rowH * 3}" stroke="#1e293b" stroke-width="1" />
      <line x1="${c4}" y1="${tbY}" x2="${c4}" y2="${tbY + rowH * 3}" stroke="#1e293b" stroke-width="1" />
      <line x1="${c5}" y1="${tbY}" x2="${c5}" y2="${tbY + rowH * 3}" stroke="#1e293b" stroke-width="1" />

      <!-- 第 1 列 -->
      <text x="${mid1}" y="${tbY + 18}" text-anchor="middle" font-size="12" fill="#0f172a">工程類別</text>
      <text x="${c1 + 10}" y="${tbY + 18}" font-size="13" fill="#0f172a" font-weight="700">${escXml(titleText)}</text>
      <text x="${mid3}" y="${tbY + 18}" text-anchor="middle" font-size="12" fill="#0f172a">竣工日期</text>
      <text x="${mid4}" y="${tbY + 18}" text-anchor="middle" font-size="12" fill="#0f172a">${escXml(d.date || '')}</text>
      <text x="${mid5}" y="${tbY + 18}" text-anchor="middle" font-size="12" fill="#0f172a">監　工</text>

      <!-- 第 2 列 -->
      <text x="${mid1}" y="${tbY + rowH + 18}" text-anchor="middle" font-size="12" fill="#0f172a">工程編號</text>
      <text x="${c1 + 10}" y="${tbY + rowH + 18}" font-size="12" fill="#0f172a">${escXml(d.jobNo || '')}</text>
      <text x="${mid3}" y="${tbY + rowH + 18}" text-anchor="middle" font-size="12" fill="#0f172a">承裝商</text>
      <text x="${mid4}" y="${tbY + rowH + 18}" text-anchor="middle" font-size="12" fill="#0f172a">${escXml(d.contractor || '')}</text>
      <text x="${mid5}" y="${tbY + rowH + 18}" text-anchor="middle" font-size="12" fill="#0f172a">校　核</text>

      <!-- 第 3 列 -->
      <text x="${mid1}" y="${tbY + rowH * 2 + 18}" text-anchor="middle" font-size="12" fill="#0f172a">工程位置</text>
      <text x="${c1 + 10}" y="${tbY + rowH * 2 + 18}" font-size="12" fill="#0f172a">${escXml(d.address || '')}</text>
      <text x="${mid3}" y="${tbY + rowH * 2 + 18}" text-anchor="middle" font-size="12" fill="#0f172a">比　例</text>
      <text x="${mid4}" y="${tbY + rowH * 2 + 18}" text-anchor="middle" font-size="12" fill="#0f172a">${escXml(ratioTxt)}</text>
      <text x="${mid5}" y="${tbY + rowH * 2 + 18}" text-anchor="middle" font-size="12" fill="#0f172a">科　長</text>

      ${
        isExt
          ? `
      <!-- 第 4 列（備註） -->
      <text x="${mid1}" y="${tbY + rowH * 3 + 18}" text-anchor="middle" font-size="12" fill="#0f172a">備　註</text>
      <text x="${c1 + 10}" y="${tbY + rowH * 3 + 18}" font-size="11.5" fill="#475569">${escXml(d.note || '')}</text>`
          : ''
      }
    </g>
  `;
}

/** 渲染目前所選的表格圖層（圖表分類自訂表格支援縮放與偏移微調；舊專案內建表格保留向下相容） */
export function renderOutputTableMaskSvg(
  config: OutputTableConfig,
  stampElements: CanvasElement[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  bomOptions?: BomResolveOptions
): string {
  const paper = getOutputPaperSpec(config.paperSize);

  // 1. 圖塊庫「圖表」自訂表格（支援縮放倍率與 XY 偏移微調）
  const customBlock = customBlocks.find((cb) => cb.id === config.templateId);
  if (customBlock) {
    const bw = Math.max(24, customBlock.customBounds?.width ?? 400);
    const bh = Math.max(24, customBlock.customBounds?.height ?? 560);
    const availW = Math.max(100, paper.width - 40);
    const availH = Math.max(100, paper.height - 40);
    const baseFitScale = Math.min(availW / bw, availH / bh);
    const userScale = Math.max(
      0.2,
      Math.min(3, config.tableScale ?? customBlock.outputLayout?.tableScale ?? 1)
    );
    const finalScale = baseFitScale * userScale;
    const offX = config.tableOffsetX ?? customBlock.outputLayout?.tableOffsetX ?? 0;
    const offY = config.tableOffsetY ?? customBlock.outputLayout?.tableOffsetY ?? 0;

    return `
      <g id="output-table-mask">
        <g transform="translate(${offX.toFixed(2)}, ${offY.toFixed(2)}) scale(${finalScale.toFixed(4)})">
          ${customBlock.svgTemplate}
        </g>
      </g>
    `;
  }

  // 2. 舊專案內建表格向下相容（僅當 templateId 明確指涉舊內建 ID 時保留渲染；未選表則呈現純白紙張）
  if (config.templateId === 'frame_clean_a4') {
    const pad = 24;
    const x0 = -paper.width / 2 + pad;
    const y0 = -paper.height / 2 + pad;
    return `
      <g id="output-table-mask">
        <rect x="${x0}" y="${y0}" width="${paper.width - pad * 2}" height="${paper.height - pad * 2}" fill="none" stroke="#334155" stroke-width="1.5" />
      </g>
    `;
  }

  if (config.templateId === 'frame_sinchung_ext' || config.templateId === 'frame_sinchung_a3') {
    return renderSinChungTableOverlaySvg(config, stampElements, scaleCtx, customBlocks, {
      isExt: true,
      bomOptions,
    });
  }

  if (config.templateId === 'frame_sinchung_bom') {
    return renderSinChungTableOverlaySvg(config, stampElements, scaleCtx, customBlocks, {
      isExt: false,
      includeBom: true,
      bomOptions,
    });
  }

  if (config.templateId === 'frame_sinchung_std') {
    return renderSinChungTableOverlaySvg(config, stampElements, scaleCtx, customBlocks, {
      isExt: false,
      bomOptions,
    });
  }

  // 未選取表格時呈現乾淨空白紙張（不強制疊加內建圖框）
  return '';
}

let clipUidCounter = 0;

export interface BuildOutputSvgOptions {
  /** 供檔案總覽縮圖使用：額外繪製淡灰紙張外框襯底並使用響應式 class */
  forThumbnail?: boolean;
  /** 指定唯一 clipPath ID（避免多張縮圖同時渲染於 DOM 時 ID 衝突） */
  clipId?: string;
  /** 供內嵌 BOM 表解析圖塊群共享名稱與圖塊庫預設屬性 */
  bomOptions?: BomResolveOptions;
}

/**
 * 組合完整的「出圖區」SVG（紙張底板 + 大小遮罩裁切內容 + 圖表圖層 + 動態文字欄位）。
 * 供「出圖匯出 PNG / SVG / 列印 PDF」與「檔案總覽縮圖預覽」共用，確保完全所見即所得。
 */
export function buildOutputCompositionSvg(
  payload: ProjectPayload,
  customBlocks: CustomBlockRecord[] = [],
  options: BuildOutputSvgOptions = {}
): { svg: string; width: number; height: number; paper: OutputPaperSpec } {
  const { stampElements, outputConfig } = resolveProjectLayers(payload, customBlocks);
  const scaleCtx: ScaleContext = {
    scaleCm: payload.scaleCm || 1,
    scaleM: payload.scaleM || 1,
  };
  const paper = getOutputPaperSpec(outputConfig.paperSize);
  const clip = getTableMaskClipRect(outputConfig, customBlocks);
  const mapClip = getMapInsetMaskClipRect(outputConfig, customBlocks);
  const clipId = options.clipId || `giso_out_clip_${++clipUidCounter}`;
  const mapClipId = `${clipId}_map`;

  const artX = outputConfig.artworkOffsetX || 0;
  const artY = outputConfig.artworkOffsetY || 0;
  const artScale = Math.max(OUTPUT_MIN_SCALE, outputConfig.artworkScale || 1);
  const artAngle = outputConfig.artworkAngle || 0;

  const elementsSvg = renderElementsToSvgString(
    stampElements,
    scaleCtx,
    customBlocks,
    options.bomOptions?.blockMetadata,
    options.bomOptions
  );
  const tableMaskSvg = renderOutputTableMaskSvg(
    outputConfig,
    stampElements,
    scaleCtx,
    customBlocks,
    options.bomOptions
  );
  const dynamicFieldsSvg = renderOutputDynamicFieldsSvg(
    outputConfig,
    scaleCtx,
    customBlocks,
    `${clipId}_dyn`
  );

  const px0 = -paper.width / 2;
  const py0 = -paper.height / 2;

  const artworkGroup = elementsSvg
    ? `<g clip-path="url(#${clipId})">
        <g transform="translate(${artX.toFixed(2)}, ${artY.toFixed(2)}) rotate(${artAngle.toFixed(2)}) scale(${artScale.toFixed(4)})">
          ${elementsSvg}
        </g>
      </g>`
    : '';

  const mapPhoto = outputConfig.mapPhoto;
  const mapCompassAngle = normalizeCompassAngle(outputConfig.mapCompassAngle || 0);
  const mapAnnotations = outputConfig.mapAnnotations || [];
  const mapCenterX = mapClip.x + mapClip.width / 2;
  const mapCenterY = mapClip.y + mapClip.height / 2;
  const mapAnnotationsSvg = renderMapInsetAnnotationsSvg(mapAnnotations, mapCompassAngle);
  const hasMapContent = Boolean((mapPhoto && mapPhoto.dataUrl) || mapAnnotations.length > 0);

  const mapPhotoGroup =
    outputConfig.showMapMask !== false && hasMapContent
      ? (() => {
          const photoInner =
            mapPhoto && mapPhoto.dataUrl
              ? (() => {
                  const { drawW, drawH } = computeMapPhotoDrawSize(mapPhoto, mapClip);
                  const mScale = Math.max(OUTPUT_MIN_SCALE, mapPhoto.scale || 1);
                  const mOffX = mapPhoto.offsetX || 0;
                  const mOffY = mapPhoto.offsetY || 0;
                  const safeHref = escXml(mapPhoto.dataUrl);
                  return `<g transform="translate(${mOffX.toFixed(2)}, ${mOffY.toFixed(2)}) scale(${mScale.toFixed(4)})">
            <image href="${safeHref}" xlink:href="${safeHref}" x="${(-drawW / 2).toFixed(2)}" y="${(-drawH / 2).toFixed(2)}" width="${drawW.toFixed(2)}" height="${drawH.toFixed(2)}" preserveAspectRatio="none" />
          </g>`;
                })()
              : '';
          return `<g id="output-map-inset">
        <g clip-path="url(#${mapClipId})">
          <rect x="${mapClip.x.toFixed(2)}" y="${mapClip.y.toFixed(2)}" width="${mapClip.width.toFixed(2)}" height="${mapClip.height.toFixed(2)}" fill="#ffffff" />
          <g transform="translate(${mapCenterX.toFixed(2)}, ${mapCenterY.toFixed(2)}) rotate(${mapCompassAngle.toFixed(1)})">
            ${photoInner}
            ${mapAnnotationsSvg}
          </g>
        </g>
      </g>`;
        })()
      : '';

  const compassDiameterCm = outputConfig.mapCompassDiameterCm ?? null;
  const compassCenter = getMapCompassCenter(mapClip, compassDiameterCm, {
    x: outputConfig.mapCompassOffsetX,
    y: outputConfig.mapCompassOffsetY,
  });
  const mapCompassGroup =
    outputConfig.showMapMask !== false && (hasMapContent || mapCompassAngle !== 0)
      ? renderMapCompassSvg(compassCenter, mapCompassAngle, {
          styleId: outputConfig.mapCompassStyleId,
          customDataUrl: outputConfig.mapCompassCustomDataUrl,
          diameterCm: compassDiameterCm,
          showAngleLabel: outputConfig.mapCompassShowAngleLabel === true,
        })
      : '';

  if (options.forThumbnail) {
    // 檔案總覽縮圖：呈現乾淨紙張比例與完整表格遮罩預覽
    const pad = Math.round(Math.max(paper.width, paper.height) * 0.045);
    const vbX = px0 - pad;
    const vbY = py0 - pad;
    const vbW = paper.width + pad * 2;
    const vbH = paper.height + pad * 2;

    const svg = `<svg viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="w-full h-full">
      <defs>
        <clipPath id="${clipId}">
          <rect x="${clip.x.toFixed(2)}" y="${clip.y.toFixed(2)}" width="${clip.width.toFixed(2)}" height="${clip.height.toFixed(2)}" />
        </clipPath>
        <clipPath id="${mapClipId}">
          <rect x="${mapClip.x.toFixed(2)}" y="${mapClip.y.toFixed(2)}" width="${mapClip.width.toFixed(2)}" height="${mapClip.height.toFixed(2)}" />
        </clipPath>
      </defs>
      <rect x="${vbX.toFixed(1)}" y="${vbY.toFixed(1)}" width="${vbW.toFixed(1)}" height="${vbH.toFixed(1)}" fill="#f1f5f9" />
      <rect x="${px0.toFixed(2)}" y="${py0.toFixed(2)}" width="${paper.width.toFixed(2)}" height="${paper.height.toFixed(2)}" fill="#ffffff" stroke="#cbd5e1" stroke-width="4" />
      ${artworkGroup}
      ${mapPhotoGroup}
      ${tableMaskSvg}
      ${dynamicFieldsSvg}
      ${mapCompassGroup}
    </svg>`;

    return { svg, width: paper.width, height: paper.height, paper };
  }

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${paper.mmWidth}mm" height="${paper.mmHeight}mm" viewBox="${px0.toFixed(2)} ${py0.toFixed(2)} ${paper.width.toFixed(2)} ${paper.height.toFixed(2)}">
  <defs>
    <clipPath id="${clipId}">
      <rect x="${clip.x.toFixed(2)}" y="${clip.y.toFixed(2)}" width="${clip.width.toFixed(2)}" height="${clip.height.toFixed(2)}" />
    </clipPath>
    <clipPath id="${mapClipId}">
      <rect x="${mapClip.x.toFixed(2)}" y="${mapClip.y.toFixed(2)}" width="${mapClip.width.toFixed(2)}" height="${mapClip.height.toFixed(2)}" />
    </clipPath>
  </defs>
  <style>
    text { font-family: 'Noto Sans TC', 'Microsoft JhengHei', 'Inter', sans-serif; }
  </style>
  <rect x="${px0.toFixed(2)}" y="${py0.toFixed(2)}" width="${paper.width.toFixed(2)}" height="${paper.height.toFixed(2)}" fill="#ffffff" />
  ${artworkGroup}
  ${mapPhotoGroup}
  ${tableMaskSvg}
  ${dynamicFieldsSvg}
  ${mapCompassGroup}
</svg>`;

  return { svg, width: paper.width, height: paper.height, paper };
}

/** 判斷紙張 SVG 座標點 (paperX, paperY) 是否位於表格遮罩裁切視窗內 */
export function isPointInClipRect(
  point: { x: number; y: number },
  clipRect: ClipRect
): boolean {
  return (
    point.x >= clipRect.x &&
    point.x <= clipRect.x + clipRect.width &&
    point.y >= clipRect.y &&
    point.y <= clipRect.y + clipRect.height
  );
}

/** 將螢幕 client 座標換算為出圖紙張 SVG 座標（紙張中心為 0,0） */
export function clientToPaperPoint(
  clientX: number,
  clientY: number,
  paperRect: { left: number; top: number; width: number; height: number },
  paperWidth: number,
  paperHeight: number
): { x: number; y: number } {
  const safeW = Math.max(1, paperRect.width);
  const safeH = Math.max(1, paperRect.height);
  return {
    x: ((clientX - paperRect.left) / safeW - 0.5) * paperWidth,
    y: ((clientY - paperRect.top) / safeH - 0.5) * paperHeight,
  };
}

/**
 * 出圖區遮罩內雙指觸控縮放與平移計算：
 * - 2 指外撥（curDist > startDist）放大遮罩內畫布作品
 * - 2 指往內（curDist < startDist）縮小遮罩內畫布作品
 * - 以起始雙指中點為焦點精準縮放並跟隨雙指中點平移
 */
export function computeOutputArtworkPinch(
  startScale: number,
  startOffsetX: number,
  startOffsetY: number,
  startPaperX: number,
  startPaperY: number,
  startDist: number,
  curDist: number,
  curPaperX: number,
  curPaperY: number,
  minScale = OUTPUT_MIN_SCALE,
  maxScale = 4
): { artworkScale: number; artworkOffsetX: number; artworkOffsetY: number } {
  const safeStartScale = Math.max(OUTPUT_MIN_SCALE, startScale);
  const safeStartDist = Math.max(8, startDist);
  const nextScale = Math.min(
    maxScale,
    Math.max(minScale, safeStartScale * (Math.max(0.1, curDist) / safeStartDist))
  );
  const ratio = nextScale / safeStartScale;
  const nextOffsetX = curPaperX - (startPaperX - startOffsetX) * ratio;
  const nextOffsetY = curPaperY - (startPaperY - startOffsetY) * ratio;
  return {
    artworkScale: Number(nextScale.toFixed(4)),
    artworkOffsetX: Number(nextOffsetX.toFixed(1)),
    artworkOffsetY: Number(nextOffsetY.toFixed(1)),
  };
}

/** 出圖區遮罩啟用時，滑鼠滾輪以指定紙張焦點縮放遮罩內畫布 */
export function computeOutputArtworkWheelZoom(
  curScale: number,
  curOffsetX: number,
  curOffsetY: number,
  pivotPaperX: number,
  pivotPaperY: number,
  factor: number,
  minScale = OUTPUT_MIN_SCALE,
  maxScale = 4
): { artworkScale: number; artworkOffsetX: number; artworkOffsetY: number } {
  return computeOutputArtworkPinch(
    curScale,
    curOffsetX,
    curOffsetY,
    pivotPaperX,
    pivotPaperY,
    100,
    100 * factor,
    pivotPaperX,
    pivotPaperY,
    minScale,
    maxScale
  );
}

/** 出圖區整張紙張預覽縮放：以容器中心相對游標位置 (pivotRelX, pivotRelY) 為不動點，同步計算下一個 viewZoom 與 viewPan */
export function computeOutputViewWheelZoom(
  curZoom: number,
  curPanX: number,
  curPanY: number,
  pivotRelX: number,
  pivotRelY: number,
  factor: number,
  minZoom = OUTPUT_MIN_SCALE,
  maxZoom = 2.6
): { viewZoom: number; viewPanX: number; viewPanY: number } {
  const safeCurZoom = Math.max(OUTPUT_MIN_SCALE, curZoom);
  const nextZoom = Number(
    Math.min(maxZoom, Math.max(minZoom, safeCurZoom * factor)).toFixed(4)
  );
  const ratio = nextZoom / safeCurZoom;
  const nextPanX = pivotRelX - ratio * (pivotRelX - curPanX);
  const nextPanY = pivotRelY - ratio * (pivotRelY - curPanY);
  return {
    viewZoom: nextZoom,
    viewPanX: Number(nextPanX.toFixed(2)),
    viewPanY: Number(nextPanY.toFixed(2)),
  };
}

/**
 * 決定出圖區雙指縮放目標（比照滑鼠點擊遮罩區啟用規則）：
 * - 已鎖住遮罩（maskLocked === true）→ 一律縮放整張預覽紙張，防止誤觸遮罩內物件
 * - 已點擊啟用遮罩區（顯示虛線）且非手掌檢視模式 → 雙指縮放遮罩內畫布
 * - 未啟用遮罩區（或點擊遮罩外恢復正常） → 雙指縮放整張預覽紙張
 */
export function resolveOutputPinchTarget(
  maskActive: boolean,
  dragTarget: 'artwork' | 'view',
  maskLocked = false
): 'artwork' | 'view' {
  if (maskLocked) return 'view';
  return maskActive && dragTarget !== 'view' ? 'artwork' : 'view';
}

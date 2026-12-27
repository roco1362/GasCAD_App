import { createDefaultOutputConfig } from './outputComposer';
import { createUniqueId } from '../utils/id';
import { normalizeCaseBasicInfo, type CaseBasicInfo } from '../types/caseInfo';
import type { CanvasElement, FrameData, Point } from '../types/element';
import type {
  BlockConnectionEdge,
  CanvasSizeKey,
  OutputMapAnnotationPin,
  OutputPaperSize,
  OutputTableConfig,
  ProjectPayload,
  ProjectPhotoItem,
  ProjectStatus,
  SavedProject,
  WorkspaceMode,
} from '../types/project';

/**
 * Bidirectional Project Interoperability Engine (GasCAD_App <-> GasCAD_Studio).
 *
 * Version & Non-Breaking Compatibility Contract:
 * - App `.giso` remains `format: 'GISO_PROJECT', version: '4.0'` with additive optional `studioInterop`.
 * - Studio `.giso` (`format: 'gascad-giso', version: 1`, with optional `photos[]`) is parsed natively
 *   and converted losslessly into `SavedProject`, preserving all Studio-only fields in `payload.studioInterop`
 *   and per-element `studioRaw` so editing in App and exporting back to Studio loses zero Studio fields.
 */

export const GISO_PROJECT_INTEROP_SCHEMA_VERSION = 1;

const FIRESTORE_NESTED_ARRAY_JSON_KEY = '__gisoNestedArrayJson';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readStr(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function readNum(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function decodeFirestoreNestedArrays<T>(value: T): T {
  const decode = (val: unknown): unknown => {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map((el) => decode(el));
    const rec = val as Record<string, unknown>;
    const keys = Object.keys(rec);
    if (
      keys.length === 1 &&
      keys[0] === FIRESTORE_NESTED_ARRAY_JSON_KEY &&
      typeof rec[FIRESTORE_NESTED_ARRAY_JSON_KEY] === 'string'
    ) {
      try {
        return decode(JSON.parse(rec[FIRESTORE_NESTED_ARRAY_JSON_KEY] as string));
      } catch {
        return [];
      }
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      out[k] = decode(v);
    }
    return out;
  };
  return decode(value) as T;
}

function decodePassthrough(raw: unknown): Record<string, unknown> | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  return decodeFirestoreNestedArrays(cloneJson(rec)) as Record<string, unknown>;
}

function studioFillPatternToApp(raw: unknown): 'solid' | 'diagonal' | 'crosshatch' {
  if (raw === 'hatch45' || raw === 'diagonal') return 'diagonal';
  if (raw === 'crosshatch') return 'crosshatch';
  return 'solid';
}

function studioFontWeightToApp(raw: unknown, origWeight?: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw === 'bold') {
    return typeof origWeight === 'number' && origWeight >= 600 ? origWeight : 700;
  }
  if (raw === 'normal') {
    return typeof origWeight === 'number' && origWeight < 600 ? origWeight : 400;
  }
  return typeof origWeight === 'number' ? origWeight : undefined;
}

function mapStudioUnitToApp(unit: unknown): 'METER' | 'UNIT' | undefined {
  if (unit === 'M' || unit === 'm') return 'METER';
  if (unit === '只' || unit === '個' || unit === '組') return 'UNIT';
  return undefined;
}

function drawingScaleToScaleCtx(
  rawScale: unknown,
  fallback?: { scaleCm?: number; scaleM?: number }
): { scaleCm: number; scaleM: number } {
  const sc = asRecord(rawScale);
  const drawingMm = readNum(sc?.drawingMm);
  const actualMm = readNum(sc?.actualMm);
  if (drawingMm && drawingMm > 0 && actualMm && actualMm > 0) {
    const ratio = actualMm / drawingMm;
    return {
      scaleCm: Number((100 / ratio).toFixed(6)),
      scaleM: 1,
    };
  }
  return {
    scaleCm: fallback?.scaleCm && fallback.scaleCm > 0 ? fallback.scaleCm : 100,
    scaleM: fallback?.scaleM && fallback.scaleM > 0 ? fallback.scaleM : 1,
  };
}

function studioPaperToApp(paperFormat: unknown, origPaperSize?: unknown): OutputPaperSize {
  if (paperFormat === 'a3-landscape') {
    if (origPaperSize === 'A3' || origPaperSize === 'A3_LANDSCAPE') return origPaperSize;
    return 'A3_LANDSCAPE';
  }
  if (origPaperSize === 'A4' || origPaperSize === 'A4_LANDSCAPE') return origPaperSize;
  return 'A4';
}

function convertStudioEntityToAppElement(rawEnt: Record<string, unknown>): CanvasElement {
  const origApp = decodePassthrough(rawEnt.interopRaw) ?? {};
  const studioRaw: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawEnt)) {
    if (k === 'interopRaw' || v === undefined) continue;
    studioRaw[k] = cloneJson(v);
  }

  const id = readStr(rawEnt.id) || createUniqueId('el');
  const type = readStr(rawEnt.type) || 'line';
  const stroke = readStr(rawEnt.stroke) || readStr(origApp.strokeColor) || '#0F172A';
  const strokeWidth = readNum(rawEnt.strokeWidth) ?? readNum(origApp.strokeWidth) ?? 2;
  const rotation = readNum(rawEnt.rotation) ?? 0;

  const base: CanvasElement = {
    x: 0,
    y: 0,
    angle: rotation,
    flipX: false,
    flipY: false,
    locked: Boolean(rawEnt.locked),
    groupId: null,
    material: '',
    diameter: readStr(rawEnt.spec) ?? '',
    lengthM: 0,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...(origApp as Partial<CanvasElement>),
    id,
    defId: readStr(origApp.defId) || 'draw_line',
    strokeColor: stroke,
    strokeWidth,
    strokeDash: Boolean(rawEnt.dashed),
    locked: Boolean(rawEnt.locked),
    ...(readStr(rawEnt.sourceBlockId) ? { sourceBlockId: readStr(rawEnt.sourceBlockId) } : {}),
    ...(rawEnt.spec !== undefined ? { diameter: String(rawEnt.spec) } : {}),
    ...(rawEnt.materialCodeSuffix !== undefined ? { partCodeSuffix: String(rawEnt.materialCodeSuffix) } : {}),
    ...(typeof rawEnt.excludeFromBom === 'boolean' ? { excludeFromBom: rawEnt.excludeFromBom } : {}),
    ...(rawEnt.isExistingManual === true ? { installStatus: 'EXISTING' as const } : {}),
    ...(readNum(rawEnt.labelPosRatio) !== undefined ? { labelPosRatio: readNum(rawEnt.labelPosRatio) } : {}),
    ...(readNum(rawEnt.labelNormalOffsetPx) !== undefined
      ? { labelNormalOffsetPx: readNum(rawEnt.labelNormalOffsetPx) }
      : {}),
    studioRaw,
  };

  if (type === 'line') {
    const x1 = readNum(rawEnt.x1) ?? 0;
    const y1 = readNum(rawEnt.y1) ?? 0;
    const x2 = readNum(rawEnt.x2) ?? 0;
    const y2 = readNum(rawEnt.y2) ?? 0;
    const cx = Number(((x1 + x2) / 2).toFixed(3));
    const cy = Number(((y1 + y2) / 2).toFixed(3));
    return {
      ...base,
      defId: 'draw_line',
      x: cx,
      y: cy,
      angle: 0,
      flipX: false,
      flipY: false,
      scale: 1,
      x1: Number((x1 - cx).toFixed(3)),
      y1: Number((y1 - cy).toFixed(3)),
      x2: Number((x2 - cx).toFixed(3)),
      y2: Number((y2 - cy).toFixed(3)),
    };
  }

  if (type === 'polyline') {
    const pts: Point[] = Array.isArray(rawEnt.points)
      ? rawEnt.points
          .map((p) => asRecord(p))
          .filter((p): p is Record<string, unknown> => p !== null)
          .map((p) => ({ x: readNum(p.x) ?? 0, y: readNum(p.y) ?? 0 }))
      : [];
    if (rawEnt.smooth === true && pts.length === 3) {
      const [p1, pc, p2] = pts;
      const cx = Number(((p1.x + p2.x) / 2).toFixed(3));
      const cy = Number(((p1.y + p2.y) / 2).toFixed(3));
      return {
        ...base,
        defId: 'draw_curve',
        x: cx,
        y: cy,
        angle: 0,
        flipX: false,
        flipY: false,
        scale: 1,
        x1: Number((p1.x - cx).toFixed(3)),
        y1: Number((p1.y - cy).toFixed(3)),
        cx: Number((pc.x - cx).toFixed(3)),
        cy: Number((pc.y - cy).toFixed(3)),
        x2: Number((p2.x - cx).toFixed(3)),
        y2: Number((p2.y - cy).toFixed(3)),
      };
    }
    const cx = pts.length > 0 ? Number((pts.reduce((s, p) => s + p.x, 0) / pts.length).toFixed(3)) : 0;
    const cy = pts.length > 0 ? Number((pts.reduce((s, p) => s + p.y, 0) / pts.length).toFixed(3)) : 0;
    return {
      ...base,
      defId: 'draw_freehand',
      x: cx,
      y: cy,
      angle: 0,
      flipX: false,
      flipY: false,
      scale: 1,
      points: pts.map((p) => ({
        x: Number((p.x - cx).toFixed(3)),
        y: Number((p.y - cy).toFixed(3)),
      })),
    };
  }

  if (type === 'rect') {
    const w = readNum(rawEnt.width) ?? 60;
    const h = readNum(rawEnt.height) ?? 40;
    const cx = Number(((readNum(rawEnt.x) ?? 0) + w / 2).toFixed(3));
    const cy = Number(((readNum(rawEnt.y) ?? 0) + h / 2).toFixed(3));
    return {
      ...base,
      defId: origApp.defId === 'draw_polygon' ? 'draw_polygon' : 'draw_rect',
      ...(origApp.defId === 'draw_polygon' ? { sides: 4 } : {}),
      x: cx,
      y: cy,
      angle: rotation,
      scale: 1,
      w,
      h,
    };
  }

  if (type === 'circle') {
    return {
      ...base,
      defId: origApp.defId === 'draw_polygon' ? 'draw_polygon' : 'draw_circle',
      ...(origApp.defId === 'draw_polygon' ? { sides: 0 } : {}),
      x: readNum(rawEnt.cx) ?? 0,
      y: readNum(rawEnt.cy) ?? 0,
      angle: rotation,
      scale: 1,
      r: readNum(rawEnt.r) ?? 24,
    };
  }

  if (type === 'ellipse') {
    const rx = readNum(rawEnt.rx) ?? 30;
    const ry = readNum(rawEnt.ry) ?? 20;
    return {
      ...base,
      defId: 'draw_polygon',
      sides: 0,
      x: readNum(rawEnt.cx) ?? 0,
      y: readNum(rawEnt.cy) ?? 0,
      angle: rotation,
      scale: 1,
      w: Number((rx * 2).toFixed(3)),
      h: Number((ry * 2).toFixed(3)),
    };
  }

  if (type === 'polygon') {
    return {
      ...base,
      defId: 'draw_polygon',
      x: readNum(rawEnt.cx) ?? 0,
      y: readNum(rawEnt.cy) ?? 0,
      angle: rotation,
      scale: 1,
      r: readNum(rawEnt.r) ?? 30,
      sides: readNum(rawEnt.sides) ?? 6,
    };
  }

  if (type === 'text') {
    return {
      ...base,
      defId: 'draw_text',
      x: readNum(rawEnt.x) ?? 0,
      y: readNum(rawEnt.y) ?? 0,
      angle: rotation,
      scale: 1,
      customText: readStr(rawEnt.text) ?? '',
      showLabel: true,
      fontSize: readNum(rawEnt.fontSize) ?? 14,
    };
  }

  if (type === 'fillRegion') {
    const pts: Point[] = Array.isArray(rawEnt.points)
      ? rawEnt.points
          .map((p) => asRecord(p))
          .filter((p): p is Record<string, unknown> => p !== null)
          .map((p) => ({ x: readNum(p.x) ?? 0, y: readNum(p.y) ?? 0 }))
      : [];
    const cx = pts.length > 0 ? Number((pts.reduce((s, p) => s + p.x, 0) / pts.length).toFixed(3)) : 0;
    const cy = pts.length > 0 ? Number((pts.reduce((s, p) => s + p.y, 0) / pts.length).toFixed(3)) : 0;
    const localOuter = pts.map((p) => ({
      x: Number((p.x - cx).toFixed(3)),
      y: Number((p.y - cy).toFixed(3)),
    }));
    const origContours = Array.isArray(origApp.fillContours) ? (origApp.fillContours as Point[][]) : null;
    const fillContours: Point[][] =
      origContours && origContours.length > 1
        ? [localOuter, ...origContours.slice(1)]
        : [localOuter];
    return {
      ...base,
      defId: 'draw_fill_region',
      x: cx,
      y: cy,
      angle: 0,
      scale: 1,
      strokeColor: readStr(rawEnt.fill) || stroke,
      fillContours,
      fillPattern: studioFillPatternToApp(rawEnt.fillPattern),
      fillOpacity: readNum(rawEnt.fillOpacity) ?? 0.4,
    };
  }

  return {
    ...base,
    defId: readStr(origApp.defId) || 'draw_rect',
    x: readNum(rawEnt.cx) ?? readNum(rawEnt.x) ?? 0,
    y: readNum(rawEnt.cy) ?? readNum(rawEnt.y) ?? 0,
    w: readNum(rawEnt.width) ?? 40,
    h: readNum(rawEnt.height) ?? 40,
  };
}

function convertStudioInstanceToAppElement(rawInst: Record<string, unknown>): CanvasElement {
  const origApp = decodePassthrough(rawInst.interopRaw) ?? {};
  const studioRaw: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawInst)) {
    if (k === 'interopRaw' || v === undefined) continue;
    studioRaw[k] = cloneJson(v);
  }

  const snap = asRecord(rawInst.blockSnapshot);
  const measureMode =
    mapStudioUnitToApp(rawInst.unitOverride ?? snap?.unit) ??
    (origApp.measureMode === 'METER' || origApp.measureMode === 'UNIT' ? origApp.measureMode : undefined);
  const fontWeight = studioFontWeightToApp(rawInst.fontWeightOverride, origApp.fontWeight);
  const markedMeters = rawInst.markedLengthMeters;
  const pipeLabelLength =
    markedMeters === null
      ? ''
      : typeof markedMeters === 'number' && Number.isFinite(markedMeters)
        ? String(markedMeters)
        : readStr(origApp.pipeLabelLength);
  const stretchUnlocked =
    typeof rawInst.stretchLocked === 'boolean'
      ? !rawInst.stretchLocked
      : typeof origApp.stretchUnlocked === 'boolean'
        ? origApp.stretchUnlocked
        : false;
  const installStatus: 'NEW' | 'EXISTING' | undefined =
    rawInst.isExistingManual === true
      ? 'EXISTING'
      : rawInst.isExistingManual === false
        ? 'NEW'
        : origApp.installStatus === 'NEW' || origApp.installStatus === 'EXISTING'
          ? origApp.installStatus
          : undefined;

  return {
    flipX: false,
    flipY: false,
    locked: false,
    groupId: null,
    material: '',
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...(origApp as Partial<CanvasElement>),
    id: readStr(rawInst.id) || createUniqueId('el'),
    defId: readStr(rawInst.blockId) || readStr(origApp.defId) || 'unknown_block',
    x: readNum(rawInst.x) ?? 0,
    y: readNum(rawInst.y) ?? 0,
    angle: readNum(rawInst.rotation) ?? 0,
    flipX: Boolean(rawInst.flipX),
    flipY: Boolean(rawInst.flipY),
    ...(readNum(rawInst.scale) !== undefined ? { scale: readNum(rawInst.scale) } : {}),
    ...(typeof rawInst.rotationLocked === 'boolean' ? { rotationLocked: rawInst.rotationLocked } : {}),
    stretchUnlocked,
    diameter: readStr(rawInst.spec) ?? '',
    lengthM: readNum(rawInst.lengthMeters) ?? 1,
    ...(pipeLabelLength !== undefined ? { pipeLabelLength } : {}),
    ...(rawInst.labelText !== undefined ? { customText: String(rawInst.labelText) } : {}),
    ...(typeof rawInst.labelVisible === 'boolean' ? { showLabel: rawInst.labelVisible } : {}),
    ...(typeof rawInst.labelManual === 'boolean' ? { isLabelManuallyEdited: rawInst.labelManual } : {}),
    ...(rawInst.labelOrientation === 'parallel' || rawInst.labelOrientation === 'horizontal'
      ? { labelOrientation: rawInst.labelOrientation }
      : {}),
    ...(readNum(rawInst.labelPosRatio) !== undefined ? { labelPosRatio: readNum(rawInst.labelPosRatio) } : {}),
    ...(readNum(rawInst.labelNormalOffsetPx) !== undefined
      ? { labelNormalOffsetPx: readNum(rawInst.labelNormalOffsetPx) }
      : {}),
    ...(rawInst.nameOverride !== undefined ? { blockName: String(rawInst.nameOverride) } : {}),
    ...(rawInst.materialCodePrefixOverride !== undefined
      ? { partCodePrefix: String(rawInst.materialCodePrefixOverride) }
      : {}),
    ...(rawInst.materialCodeSuffix !== undefined ? { partCodeSuffix: String(rawInst.materialCodeSuffix) } : {}),
    ...(measureMode ? { measureMode } : {}),
    ...(readNum(rawInst.strokeWidthOverride) !== undefined
      ? { strokeWidth: readNum(rawInst.strokeWidthOverride) }
      : {}),
    ...(readStr(rawInst.strokeColorOverride) ? { strokeColor: readStr(rawInst.strokeColorOverride) } : {}),
    ...(readNum(rawInst.fontSizeOverride) !== undefined ? { fontSize: readNum(rawInst.fontSizeOverride) } : {}),
    ...(fontWeight !== undefined ? { fontWeight } : {}),
    ...(readStr(rawInst.textColorOverride) ? { labelColor: readStr(rawInst.textColorOverride) } : {}),
    ...(typeof rawInst.excludeFromBom === 'boolean' ? { excludeFromBom: rawInst.excludeFromBom } : {}),
    ...(installStatus ? { installStatus } : {}),
    studioRaw,
  };
}

function buildAppEdgesFromStudioRawInstances(rawInstances: unknown[]): BlockConnectionEdge[] {
  const edges: BlockConnectionEdge[] = [];
  const seen = new Set<string>();
  for (const item of rawInstances) {
    const inst = asRecord(item);
    if (!inst) continue;
    const instId = readStr(inst.id);
    if (!instId || !Array.isArray(inst.connections)) continue;
    for (const rawConn of inst.connections) {
      const c = asRecord(rawConn);
      if (!c) continue;
      const localPortId = readStr(c.localPortId);
      const targetInstanceId = readStr(c.targetInstanceId);
      const targetPortId = readStr(c.targetPortId);
      if (!localPortId || !targetInstanceId || !targetPortId) continue;
      const a = `${instId}::${localPortId}`;
      const b = `${targetInstanceId}::${targetPortId}`;
      const key = a < b ? `${a}<->${b}` : `${b}<->${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        id: `conn_${edges.length + 1}_${instId}_${localPortId}`,
        fromElId: instId,
        fromCpId: localPortId,
        toElId: targetInstanceId,
        toCpId: targetPortId,
      });
    }
  }
  return edges;
}

export function isStudioGisoProjectFile(raw: unknown): boolean {
  const obj = asRecord(raw);
  if (!obj) return false;
  if (obj.format === 'gascad-giso' && asRecord(obj.project)) return true;
  // Direct Studio GasProject JSON
  if (
    obj.format !== 'GISO_PROJECT' &&
    !asRecord(obj.payload) &&
    (asRecord(obj.meta) || Array.isArray(obj.drawingEntities) || Array.isArray(obj.pastingInstances))
  ) {
    return true;
  }
  return false;
}

export function convertStudioProjectToAppSavedProject(
  rawInput: unknown,
  fallbackName = '匯入專案',
  targetFolderId: string | null = null
): SavedProject {
  const wrapper = asRecord(rawInput);
  if (!wrapper) {
    throw new Error('無效的 Studio .giso 專案檔');
  }
  const studioProj =
    wrapper.format === 'gascad-giso' && asRecord(wrapper.project)
      ? (wrapper.project as Record<string, unknown>)
      : wrapper;
  const rawPhotos = Array.isArray(wrapper.photos) ? wrapper.photos : [];

  const meta = asRecord(studioProj.meta) ?? {};
  const plotTable = asRecord(studioProj.plotTable) ?? {};
  const locationMap = asRecord(studioProj.locationMap) ?? {};
  const bomSummary = asRecord(studioProj.bomSummary) ?? {};

  const appPassthrough = decodePassthrough(meta.interopPassthrough) ?? {};
  const origOutput = decodePassthrough(plotTable.interopOutputConfig) ?? {};
  const origPhotoMetaById = asRecord(appPassthrough.photoMetaById) as
    | Record<string, Record<string, unknown>>
    | undefined;
  const unknownTop = asRecord(appPassthrough.unknownTopLevelFields) ?? {};

  const scaleCtx = drawingScaleToScaleCtx(meta.drawingScale, {
    scaleCm: readNum(appPassthrough.scaleCm),
    scaleM: readNum(appPassthrough.scaleM),
  });

  const rawDrawingEntities = Array.isArray(studioProj.drawingEntities) ? studioProj.drawingEntities : [];
  const rawPastingInstances = Array.isArray(studioProj.pastingInstances) ? studioProj.pastingInstances : [];

  const drawElements: CanvasElement[] = rawDrawingEntities
    .map((e) => asRecord(e))
    .filter((e): e is Record<string, unknown> => e !== null)
    .map((e) => convertStudioEntityToAppElement(e));

  const stampElements: CanvasElement[] = rawPastingInstances
    .map((i) => asRecord(i))
    .filter((i): i is Record<string, unknown> => i !== null)
    .map((i) => convertStudioInstanceToAppElement(i));

  const stampConnections = buildAppEdgesFromStudioRawInstances(rawPastingInstances);

  const projectName =
    readStr(meta.fileName)?.trim() ||
    [readStr(meta.projectCode)?.trim(), readStr(meta.location)?.trim()].filter(Boolean).join(' ') ||
    fallbackName;

  const caseInfo: CaseBasicInfo = normalizeCaseBasicInfo(
    {
      fileName: projectName,
      projectCode: readStr(meta.projectCode) ?? '',
      drawingZone: readStr(meta.drawingZone) ?? '',
      projectLocation: readStr(meta.location) ?? '',
      contractor: readStr(meta.contractor) ?? '',
      excavationPermitNo: readStr(meta.roadPermitNo) ?? '',
      dispatchNo: readStr(meta.dispatchNo) ?? '',
      constructionDate: readStr(meta.constructionDate) ?? '',
      projectCategory: readStr(meta.projectCategory) || undefined,
      notes: readStr(meta.remarks) ?? '',
    },
    projectName
  );

  const topFields = asRecord(plotTable.topFields) ?? {};
  const titleFields = asRecord(plotTable.titleFields) ?? {};
  const origFrameData = asRecord(origOutput.frameData) ?? {};
  const frameData: FrameData = {
    projectTitle: readStr(titleFields.projectCategory) || readStr(origFrameData.projectTitle) || caseInfo.projectCategory,
    zone: readStr(topFields.drawingZone) ?? readStr(origFrameData.zone) ?? caseInfo.drawingZone,
    date: readStr(topFields.constructionDate) ?? readStr(origFrameData.date) ?? caseInfo.constructionDate,
    permitNo: readStr(topFields.roadPermitNo) ?? readStr(origFrameData.permitNo) ?? caseInfo.excavationPermitNo ?? '',
    dispatchNo: readStr(topFields.dispatchNo) ?? readStr(origFrameData.dispatchNo) ?? caseInfo.dispatchNo ?? '',
    jobNo: readStr(titleFields.projectCode) ?? readStr(origFrameData.jobNo) ?? caseInfo.projectCode,
    address: readStr(titleFields.location) ?? readStr(origFrameData.address) ?? caseInfo.projectLocation,
    contractor: readStr(titleFields.contractor) ?? readStr(origFrameData.contractor) ?? caseInfo.contractor,
    note: readStr(origFrameData.note) ?? caseInfo.notes ?? '',
  };

  const origMapPhotoMeta = asRecord(origOutput.mapPhoto) ?? {};
  const mapImageUrl = readStr(locationMap.imageDataUrl) ?? '';
  const mapPhoto = mapImageUrl
    ? {
        naturalWidth: readNum(origMapPhotoMeta.naturalWidth) ?? 0,
        naturalHeight: readNum(origMapPhotoMeta.naturalHeight) ?? 0,
        ...(readStr(origMapPhotoMeta.fileName) ? { fileName: readStr(origMapPhotoMeta.fileName) } : {}),
        dataUrl: mapImageUrl,
        offsetX: readNum(locationMap.panX) ?? readNum(origMapPhotoMeta.offsetX) ?? 0,
        offsetY: readNum(locationMap.panY) ?? readNum(origMapPhotoMeta.offsetY) ?? 0,
        scale: readNum(locationMap.zoom) ?? readNum(origMapPhotoMeta.scale) ?? 1,
      }
    : null;

  const baseOutputConfig = createDefaultOutputConfig(origOutput as Partial<OutputTableConfig>);
  const outputConfig: OutputTableConfig = {
    ...baseOutputConfig,
    ...(origOutput as Partial<OutputTableConfig>),
    paperSize: studioPaperToApp(plotTable.paperFormat, origOutput.paperSize),
    frameData,
    mapPhoto,
    mapCompassAngle:
      readNum(locationMap.compassAngle) ?? readNum(origOutput.mapCompassAngle) ?? baseOutputConfig.mapCompassAngle,
    ...(Array.isArray(origOutput.mapAnnotations)
      ? { mapAnnotations: origOutput.mapAnnotations as OutputMapAnnotationPin[] }
      : {}),
  };

  const photos: ProjectPhotoItem[] = rawPhotos
    .map((rawPh) => asRecord(rawPh))
    .filter((ph): ph is Record<string, unknown> => ph !== null)
    .map((ph) => {
      const id = readStr(ph.id) || createUniqueId('photo');
      const dataUrl = readStr(ph.imageDataUrl) || readStr(ph.dataUrl) || '';
      const origPh = origPhotoMetaById?.[id] ?? {};
      const estBytes = Math.round((dataUrl.length * 3) / 4);
      const addedAt =
        readStr(origPh.addedAt) ||
        (typeof ph.createdAt === 'string'
          ? ph.createdAt
          : typeof ph.createdAt === 'number'
            ? new Date(ph.createdAt).toISOString()
            : new Date().toISOString());
      return {
        ...(origPh as Partial<ProjectPhotoItem>),
        id,
        dataUrl,
        width: readNum(origPh.width) ?? 0,
        height: readNum(origPh.height) ?? 0,
        sizeBytes: readNum(origPh.sizeBytes) ?? estBytes,
        fileName: readStr(ph.fileName) || '現場原圖.jpg',
        takenAt: readStr(ph.capturedAt) || readStr(origPh.takenAt) || addedAt,
        addedAt,
        jobNo: readStr(origPh.jobNo) ?? caseInfo.projectCode,
        location: readStr(origPh.location) ?? caseInfo.projectLocation,
        note: readStr(ph.note) ?? '',
      };
    })
    .filter((ph) => Boolean(ph.dataUrl));

  // Package all Studio-only fields cleanly inside `payload.studioInterop`
  const { interopPassthrough: _omitMetaInterop, ...cleanStudioMeta } = meta;
  const { interopOutputConfig: _omitPlotInterop, ...cleanStudioPlotTable } = plotTable;
  const studioInterop: Record<string, unknown> = {
    interopSchemaVersion: GISO_PROJECT_INTEROP_SCHEMA_VERSION,
    projectId: readStr(studioProj.id) ?? '',
    folderId: readStr(studioProj.folderId) ?? '',
    createdAt: studioProj.createdAt,
    updatedAt: studioProj.updatedAt,
    metaExtras: cloneJson(cleanStudioMeta),
    bomSummary: cloneJson(bomSummary),
    plotTable: cloneJson(cleanStudioPlotTable),
    locationMap: cloneJson(locationMap),
  };

  const savedCanvasSize = readStr(appPassthrough.canvasSize);
  const canvasSize: CanvasSizeKey =
    savedCanvasSize === 'A4' || savedCanvasSize === 'A3' || savedCanvasSize === 'INFINITE'
      ? savedCanvasSize
      : 'INFINITE';
  const savedMode = readStr(appPassthrough.workspaceMode);
  const workspaceMode: WorkspaceMode =
    savedMode === 'DRAW' || savedMode === 'STAMP' || savedMode === 'OUTPUT' || savedMode === 'PHOTOS'
      ? savedMode
      : stampElements.length > 0
        ? 'STAMP'
        : 'DRAW';

  const payload: ProjectPayload & Record<string, unknown> = {
    ...unknownTop,
    format: 'GISO_PROJECT',
    version: readStr(appPassthrough.sourceVersion) || '4.0',
    canvasSize,
    scaleCm: scaleCtx.scaleCm,
    scaleM: scaleCtx.scaleM,
    nextId: Math.max(readNum(appPassthrough.nextId) ?? 1, drawElements.length + stampElements.length + 1),
    nextGroupId: readNum(appPassthrough.nextGroupId) ?? 1,
    elements: stampElements,
    workspaceMode,
    ...(readStr(appPassthrough.lastLibraryCategory)
      ? { lastLibraryCategory: readStr(appPassthrough.lastLibraryCategory) }
      : {}),
    drawElements,
    stampElements,
    connections: stampConnections,
    drawConnections: Array.isArray(appPassthrough.drawConnections)
      ? (appPassthrough.drawConnections as BlockConnectionEdge[])
      : [],
    stampConnections,
    outputConfig,
    photos,
    caseInfo,
    studioInterop,
  };

  const status: ProjectStatus = readStr(appPassthrough.status) === 'DONE' ? 'DONE' : 'PENDING';
  const updatedAtIso =
    typeof studioProj.updatedAt === 'string'
      ? studioProj.updatedAt
      : typeof studioProj.updatedAt === 'number'
        ? new Date(studioProj.updatedAt).toISOString()
        : new Date().toISOString();

  return {
    id: createUniqueId('proj'),
    name: projectName,
    status,
    folderId: targetFolderId,
    updatedAt: updatedAtIso,
    payload,
  };
}

/**
 * Unified `.giso` parser for GasCAD_App accepting BOTH:
 * 1. GasCAD_App native `GISO_PROJECT` (v1–v4, flat or wrapped `{ name, status, payload }`)
 * 2. GasCAD_Studio `gascad-giso` v1 (with optional embedded `photos[]`) or direct `GasProject` JSON
 */
export function parseAnyGisoProjectText(
  rawText: string,
  fallbackName = '匯入專案',
  targetFolderId: string | null = null,
  fallbackLastModifiedMs?: number
): SavedProject | null {
  const parsed = JSON.parse(rawText) as Partial<ProjectPayload> & {
    name?: string;
    status?: ProjectStatus;
    payload?: ProjectPayload;
  };
  if (!parsed || typeof parsed !== 'object') return null;

  if (isStudioGisoProjectFile(parsed)) {
    return convertStudioProjectToAppSavedProject(parsed, fallbackName, targetFolderId);
  }

  const payload: ProjectPayload | null =
    parsed.format === 'GISO_PROJECT' && Array.isArray(parsed.elements)
      ? (parsed as ProjectPayload)
      : parsed.payload && Array.isArray(parsed.payload.elements)
        ? parsed.payload
        : null;

  if (!payload) return null;

  return {
    id: createUniqueId('proj'),
    name: parsed.name || fallbackName,
    status: parsed.status === 'DONE' ? 'DONE' : 'PENDING',
    folderId: targetFolderId,
    updatedAt: new Date(fallbackLastModifiedMs || Date.now()).toISOString(),
    payload,
  };
}

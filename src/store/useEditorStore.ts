import { create } from 'zustand';
import {
  CANVAS_SIZES,
  clampDrawStrokeWidth,
  clampDrawTextSize,
  clampEndpointSizeScale,
  clampEraserSize,
  clampFillOpacity,
  clampFillSpacing,
  DEFAULT_ENDPOINT_SIZE_SCALE,
  DEFAULT_SCALE_CM,
  DEFAULT_SCALE_M,
  ELEMENT_COLOR_EXISTING,
  ELEMENT_COLOR_NEW,
  FACTORY_DRAW_DEFAULTS,
  normalizeDrawDefaults,
  normalizeFillPattern,
  sanitizeStrokeDashArray,
  STROKE_WIDTH_OPTIONS,
  type DimensionUnit,
  type DrawDefaultPrefs,
} from '../constants/canvas';
import { getDefById } from '../data/blocks';
import type { BlockPlacementResult } from '../engine/blockPlacement';
import {
  applyElementTransformWithPivot,
  computeDirectionalDeltaDeg,
  computePipeResizeWithTopology,
  computeSyncedPipeSnapPoints,
  findTransformPivotForElement,
  FREE_ROTATION_STEP_DEG,
  getEffectiveConnectionPoints,
  getNextIsometricAngle,
  isBlockResizablePipe,
  reconcileConnections,
  resolveInitialBlockAngle,
  resolveInitialBlockLengthM,
  resolveNearestSixWayAngleForElement,
  type PipeResizeTopologyResult,
  type RotationDirection,
} from '../engine/connectionTopology';
import { extractElementsFromCustomBlock } from '../engine/customBlockBuilder';
import { classifyHexColor } from '../engine/elementColor';
import { computeScaledElements } from '../engine/elementScale';
import {
  computeAutoLabelTextForElement,
  computeResizedDrawCurvePatch,
  computeResizedDrawLinePatch,
  getElementLabelColor,
  getElementLabelPose,
  getElementLabelText,
  getElementWorldBounds,
  getUnionBounds,
  type LineResizeAnchor,
} from '../engine/geometry';
import {
  buildLeaderObstacles,
  isNonLinearLeaderElement,
  resolveAutoAvoidInitialLeaderOffsets,
} from '../engine/labelLayout';
import { applyAndBakeTransform, bakeElementGeometry } from '../engine/transformBake';
import { cutElementsAtPoint, cutElementsWithLine } from '../engine/lineCutter';
import {
  BUILTIN_OUTPUT_TEMPLATES,
  cloneDynamicFields,
  cloneMaskRect,
  computeAutoFitArtworkTransform,
  createDefaultOutputConfig,
  DEFAULT_FRAME_DATA,
  normalizeOutputPaperSize,
  resolveProjectLayers,
} from '../engine/outputComposer';
import { findEnclosedRegionAtPoint, isSameFillRegionGeometry } from '../engine/regionFiller';
import { computeElementAlignmentOffsets, type ObjectAlignAction } from '../engine/alignment';
import { pxToMeters } from '../engine/scale';
import { applyAnchoredTextPatch } from '../engine/textMetrics';
import { eraseElementsWithCapsule } from '../engine/vectorEraser';
import {
  computeZoomAtPoint,
  computeZoomExtentsViewport,
  type ZoomExtentsInsets,
} from '../engine/viewport';
import type {
  BlockAttributesConfig,
  CustomBlockRecord,
  LibraryCategoryId,
  ScaleContext,
} from '../types/block';
import {
  applyCaseInfoToFrameData,
  applyFrameFieldToCaseInfo,
  caseInfoToFrameData,
  createBlankCaseInfo,
  deriveCaseInfoFromLegacy,
  isCaseInfoFrameBinding,
  normalizeCaseBasicInfo,
  resolveCaseFileName,
  saveLastContractor,
  type CaseBasicInfo,
} from '../types/caseInfo';
import type { CanvasElement, FillPatternType, FrameData, Point } from '../types/element';
import type { DrawTool, GridStyle, SelectDragMode } from '../types/interaction';
import type {
  BlockConnectionEdge,
  CanvasSizeKey,
  OutputDynamicFieldBinding,
  OutputDynamicFieldDef,
  OutputTableConfig,
  ProjectPayload,
  ProjectPhotoItem,
  ProjectStatus,
  SavedProject,
  WorkspaceMode,
} from '../types/project';
import { normalizeProjectPhotos, sortPhotosNewestFirst } from '../utils/projectPhoto';

const GRID_PREFS_KEY = 'giso_grid_prefs_v1';
const DRAW_DEFAULTS_KEY = 'giso_draw_defaults_v1';
const LEGACY_ERASER_SIZE_KEY = 'giso_eraser_size_v1';

interface GridPrefs {
  showGrid: boolean;
  gridStyle: GridStyle;
  gridSpacingCm: number;
  gridOpacity: number;
}

function loadGridPrefs(): GridPrefs {
  const fallback: GridPrefs = {
    showGrid: false,
    gridStyle: 'TRI_AXIS',
    gridSpacingCm: 1.0,
    gridOpacity: 0.6,
  };
  try {
    const raw = localStorage.getItem(GRID_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<GridPrefs>;
    return {
      // 起始網格預設為關閉，但保留使用者慣用的格式、間距與透明度
      showGrid: false,
      gridStyle: parsed.gridStyle || fallback.gridStyle,
      gridSpacingCm: Math.min(10, Math.max(0.2, Number(parsed.gridSpacingCm) || fallback.gridSpacingCm)),
      gridOpacity: Math.min(1, Math.max(0.05, Number(parsed.gridOpacity) || fallback.gridOpacity)),
    };
  } catch {
    return fallback;
  }
}

function saveGridPrefs(prefs: GridPrefs): void {
  try {
    localStorage.setItem(GRID_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

const ENDPOINT_SIZE_KEY = 'gascad_endpoint_size_scale_v1';

function loadEndpointSizeScale(): number {
  try {
    const raw = localStorage.getItem(ENDPOINT_SIZE_KEY);
    if (!raw) return DEFAULT_ENDPOINT_SIZE_SCALE;
    const parsed = Number(raw);
    return clampEndpointSizeScale(parsed);
  } catch {
    return DEFAULT_ENDPOINT_SIZE_SCALE;
  }
}

function saveEndpointSizeScale(scale: number): void {
  try {
    localStorage.setItem(ENDPOINT_SIZE_KEY, String(scale));
  } catch {
    // ignore
  }
}

function loadDrawDefaults(): DrawDefaultPrefs {
  try {
    const raw = localStorage.getItem(DRAW_DEFAULTS_KEY);
    if (raw) {
      return normalizeDrawDefaults(JSON.parse(raw) as Partial<DrawDefaultPrefs>);
    }
    const legacyEraser = localStorage.getItem(LEGACY_ERASER_SIZE_KEY);
    if (legacyEraser) {
      return normalizeDrawDefaults({ eraserSize: Number(legacyEraser) });
    }
    return { ...FACTORY_DRAW_DEFAULTS };
  } catch {
    return { ...FACTORY_DRAW_DEFAULTS };
  }
}

function saveDrawDefaults(prefs: DrawDefaultPrefs): void {
  try {
    localStorage.setItem(DRAW_DEFAULTS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

const initialGridPrefs = loadGridPrefs();
const initialDrawDefaults = loadDrawDefaults();

interface HistorySnapshot {
  elements: CanvasElement[];
  connections: BlockConnectionEdge[];
  selectedIds: string[];
  lastAnchoredBlockId: string | null;
  nextId: number;
  nextGroupId: number;
}

interface LayerHistoryCache {
  past: HistorySnapshot[];
  future: HistorySnapshot[];
}

interface ViewportCache {
  panX: number;
  panY: number;
  zoom: number;
  canvasAngle: number;
}

function cloneElements(els: CanvasElement[]): CanvasElement[] {
  return JSON.parse(JSON.stringify(els)) as CanvasElement[];
}

function cloneConnections(conns: BlockConnectionEdge[] | undefined): BlockConnectionEdge[] {
  if (!Array.isArray(conns) || conns.length === 0) return [];
  return conns.map((c) => ({ ...c }));
}

export interface TransformPreviewState {
  scalePercent?: number;
  dxPx?: number;
  dyPx?: number;
  rotateDeg?: number;
}

export interface EditorState {
  // 當前專案基本資料
  projectId: string | null;
  projectName: string;
  projectStatus: ProjectStatus;
  canvasSize: CanvasSizeKey;
  workspaceMode: WorkspaceMode;
  scaleCm: number;
  scaleM: number;

  // 視角與畫布設定
  panX: number;
  panY: number;
  zoom: number;
  canvasAngle: number;
  angleLocked: boolean;
  showGrid: boolean;
  gridStyle: GridStyle;
  gridSpacingCm: number;
  gridOpacity: number;
  snapEnabled: boolean;
  triAxisLock: boolean;
  endpointSizeScale: number;

  // 左側繪圖工具與樣式（支援本機持久化繪圖預設設定）
  activeTool: DrawTool;
  selectMode: SelectDragMode;
  drawColor: string;
  strokeWidth: number;
  strokeDash: boolean;
  strokeDashArray: string;
  defaultPolygonSides: number;
  defaultCircleMode: 'CIRCLE' | 'ELLIPSE';
  defaultTextColor: string;
  defaultTextSize: number;
  defaultTextFont: string;
  defaultTextWeight: number;
  eraserSize: number;
  defaultDimUnit: DimensionUnit;
  defaultFillPattern: FillPatternType;
  defaultFillSpacing: number;
  defaultFillOpacity: number;

  // 畫布物件與選取（elements / connections 為目前作用中分區之即時資料）
  elements: CanvasElement[];
  drawElements: CanvasElement[];
  stampElements: CanvasElement[];
  connections: BlockConnectionEdge[];
  drawConnections: BlockConnectionEdge[];
  stampConnections: BlockConnectionEdge[];
  outputConfig: OutputTableConfig;
  /** 案件基本資料（單一資料源 Single Source of Truth） */
  caseInfo: CaseBasicInfo;
  /** 相片存留區現場相片清單 */
  photos: ProjectPhotoItem[];
  selectedIds: string[];
  /** 最新接龍基準圖塊 ID（任何選取、貼圖、移動、旋轉、翻轉、微調後即時同步更新） */
  lastAnchoredBlockId: string | null;
  /** 剛透過點擊自動吸附貼入的同組圖塊多出口切換工作階段 */
  lastSnapChainSession: {
    placedElId: string;
    anchorElId: string;
    defId: string;
    candidates: BlockPlacementResult[];
    activeIndex: number;
  } | null;
  /** 剛完成吸附的圖塊記憶學習追蹤上下文（供後續切換出口／旋轉／翻轉／改接啟動記憶學習） */
  recentSnapContext: {
    placedElId: string;
    targetElId: string;
  } | null;
  nextId: number;
  nextGroupId: number;
  floatDetailsOpen: boolean;
  renderVersion: number;

  // 各分區獨立歷史與視角快取
  drawHistory: LayerHistoryCache;
  stampHistory: LayerHistoryCache;
  drawViewport: ViewportCache | null;
  stampViewport: ViewportCache | null;

  // Undo / Redo 歷史（目前作用中分區）
  past: HistorySnapshot[];
  future: HistorySnapshot[];

  // 載入 / 序列化
  lastLibraryCategory?: LibraryCategoryId;
  /** 跨版本雙向相容保留區：無損保存 GasCAD_Studio 專屬欄位 */
  studioInterop?: Record<string, unknown>;
  /** 未知頂層欄位保留區：避免靜默丟棄未來或他版新增的專案欄位 */
  unknownPayloadExtras?: Record<string, unknown>;
  loadProject: (
    project: SavedProject,
    customBlocks?: CustomBlockRecord[],
    initialModeOverride?: WorkspaceMode
  ) => void;
  buildPayload: (lastLibraryCategory?: LibraryCategoryId) => ProjectPayload;
  setProjectMeta: (name: string, status: ProjectStatus) => void;
  /** 更新案件基本資料主資料，同步檔名並單向更新未手動覆寫的出圖表欄位 */
  updateCaseInfo: (nextInfo: CaseBasicInfo) => void;
  getStampElements: () => CanvasElement[];

  // 工作區與出圖區控制
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  updateOutputConfig: (patch: Partial<OutputTableConfig>) => void;
  selectOutputTemplate: (templateId: string, customBlocks?: CustomBlockRecord[]) => void;
  updateOutputFrameField: (field: keyof FrameData, value: string) => void;
  setOutputDynamicFieldValue: (
    fieldId: string,
    value: string,
    binding?: OutputDynamicFieldBinding
  ) => void;
  clearOutputDynamicFieldValue: (fieldId: string) => void;
  upsertOutputDynamicField: (field: OutputDynamicFieldDef) => void;
  deleteOutputDynamicField: (fieldId: string) => void;
  /** 將出圖表欄位全部還原同步為目前案件基本資料，並清除手動覆寫標記 */
  syncOutputFrameFromCaseInfo: () => void;
  resetOutputArtworkTransform: () => void;
  autoFitOutputArtwork: (customBlocks?: CustomBlockRecord[]) => void;

  // 相片存留區控制
  addPhotos: (items: ProjectPhotoItem[]) => void;
  deletePhoto: (photoId: string) => void;
  reorderPhotos: (fromIndex: number, toIndex: number) => void;
  sortPhotosNewestFirst: () => void;
  updatePhotoNote: (photoId: string, note: string) => void;
  updatePhotoLocation: (photoId: string, location: string) => void;
  updatePhotoTakenAt: (photoId: string, takenAt: string) => void;
  clearPhotos: () => void;

  // 視角與設定控制
  setCanvasSize: (size: CanvasSizeKey) => void;
  setScale: (cm: number, m: number) => void;
  setPan: (panX: number, panY: number) => void;
  setViewport: (zoom: number, panX: number, panY: number) => void;
  setZoomAt: (factor: number, localX: number, localY: number) => void;
  resetView: (viewportWidth: number, viewportHeight: number) => void;
  zoomExtents: (
    viewportWidth: number,
    viewportHeight: number,
    insets?: ZoomExtentsInsets,
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>,
  ) => void;
  setCanvasAngle: (deg: number) => void;
  adjustCanvasAngle: (delta: number) => void;
  toggleAngleLock: () => void;
  toggleGrid: () => void;
  setShowGrid: (show: boolean) => void;
  setGridStyle: (style: GridStyle) => void;
  setGridSpacingCm: (cm: number) => void;
  setGridOpacity: (opacity: number) => void;
  toggleSnap: () => void;
  toggleTriAxisLock: () => void;
  setEndpointSizeScale: (scale: number) => void;

  // 繪圖工具與預設設定控制
  setActiveTool: (tool: DrawTool) => void;
  setSelectMode: (mode: SelectDragMode) => void;
  setDrawColor: (hex: string) => void;
  setStrokeWidth: (width: number) => void;
  cycleStrokeWidth: () => void;
  setStrokeDash: (dash: boolean) => void;
  toggleStrokeDash: () => void;
  setStrokeDashArray: (pattern: string) => void;
  setDefaultPolygonSides: (sides: number) => void;
  setDefaultCircleMode: (mode: 'CIRCLE' | 'ELLIPSE') => void;
  setDefaultTextColor: (hex: string) => void;
  setDefaultTextSize: (size: number) => void;
  setDefaultTextFont: (font: string) => void;
  setDefaultTextWeight: (weight: number) => void;
  setEraserSize: (size: number) => void;
  setDefaultDimUnit: (unit: DimensionUnit) => void;
  setDefaultFillPattern: (pattern: FillPatternType) => void;
  setDefaultFillSpacing: (spacing: number) => void;
  setDefaultFillOpacity: (opacity: number) => void;
  resetDrawDefaults: () => void;
  fillRegionAtPoint: (
    worldPt: Point
  ) => { ok: boolean; action: 'created' | 'updated' | 'not_found'; elementId?: string };

  // 歷史控制
  pendingScaleSnapshot: HistorySnapshot | null;
  beginWheelScaleSnapshot: () => void;
  commitWheelScaleSnapshot: (
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => void;
  pushHistory: () => void;
  undo: () => boolean;
  redo: () => boolean;

  // 即時變形半透明幽靈預覽（縮放 / 位移 / 旋轉）與烘焙確定
  transformPreview: TransformPreviewState | null;
  setTransformPreview: (preview: TransformPreviewState | null) => void;
  clearTransformPreview: () => void;
  commitTransformPreview: (
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => boolean;

  // 選取與群組
  setSelectedIds: (ids: string[], expandGroups?: boolean) => void;
  toggleSelectElement: (id: string) => 'added' | 'removed' | null;
  setLastAnchoredBlockId: (id: string | null) => void;
  setLastSnapChainSession: (session: EditorState['lastSnapChainSession']) => void;
  setRecentSnapContext: (ctx: EditorState['recentSnapContext']) => void;
  cycleLastSnapChainCandidate: (
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => boolean;
  clearSelection: () => void;
  setFloatDetailsOpen: (open: boolean) => void;
  toggleFloatDetails: () => void;
  areSelectedInSingleGroup: () => boolean;
  toggleGroupSelected: () => string | null;
  ungroupCustomBlock: (
    elementId: string,
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => number;

  // 物件 CRUD 與變換
  createAndAddElement: (
    defId: string,
    x: number,
    y: number,
    customBlocks?: CustomBlockRecord[],
    extra?: Partial<CanvasElement>,
    recordHistory?: boolean,
    selectAfterAdd?: boolean,
    blockMetadata?: Record<string, BlockAttributesConfig>,
    initialConnection?: { targetElId: string; targetCpId: string; sourceCpId: string }
  ) => CanvasElement;
  replaceElements: (elements: CanvasElement[]) => void;
  updateElementById: (id: string, patch: Partial<CanvasElement>) => void;
  updateSelectedProp: <K extends keyof CanvasElement>(key: K, value: CanvasElement[K]) => void;
  updateSelectedProps: (patch: Partial<CanvasElement>, recordHistory?: boolean) => void;
  resizeSelectedDrawLine: (
    opts: { lengthPx?: number; angleDeg?: number; anchor?: LineResizeAnchor },
    recordHistory?: boolean
  ) => void;
  resizeSelectedDrawCurve: (
    opts: { chordPx?: number; bendPx?: number; anchor?: LineResizeAnchor },
    recordHistory?: boolean
  ) => void;
  setSelectedColor: (color: string | undefined, recordHistory?: boolean) => void;
  setSelectedInstallStatus: (status: 'NEW' | 'EXISTING', recordHistory?: boolean) => void;
  setSelectedExcludeFromBom: (exclude: boolean, recordHistory?: boolean) => void;
  updateSelectedFrameField: (field: keyof FrameData, value: string) => void;
  toggleSelectedLabelVisibility: () => void;
  alignSelectedLabelToBlock: () => void;
  alignSelectedElements: (
    action: ObjectAlignAction,
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => number;
  toggleLockSelected: () => boolean;
  toggleRotationLockSelected: () => boolean;
  toggleStretchUnlockSelected: () => boolean;
  duplicateSelected: () => void;
  deleteSelected: () => void;
  deleteElementById: (id: string) => void;
  eraseDrawAtCapsule: (
    capA: Point,
    capB: Point,
    worldRadius: number,
    pushHistoryBefore?: boolean,
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => boolean;
  cutDrawElementsByLine: (
    cutA: Point,
    cutB: Point
  ) => { changed: boolean; cutCount: number; splitElementCount: number };
  cutDrawElementsAtPoint: (
    pt: Point,
    tolerancePx: number
  ) => { changed: boolean; cutCount: number; splitElementCount: number };
  mirrorSelected: (
    axis: 'X' | 'Y',
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => void;
  rotateSelected: (
    deltaDeg: number,
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>,
    recordHistory?: boolean
  ) => void;
  rotateSelectedByDirection: (
    direction: RotationDirection,
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => void;
  rotateSelectedTriAxis: (
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => void;
  reconcileElementConnections: (
    movedIds?: string[],
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => { addedCount: number; removedCount: number };
  resizePipeElementWithTopology: (
    elId: string,
    newLengthM: number,
    options?: { forcedFixedEnd?: 0 | 1; newAngleDeg?: number; recordHistory?: boolean },
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>
  ) => PipeResizeTopologyResult;
  togglePipeFixedEnd: (elId: string) => void;
  nudgeSelected: (dxPx: number, dyPx: number, recordHistory?: boolean) => void;
  scaleSelectedElements: (
    mode: 'factor' | 'percent',
    value: number,
    customBlocks?: CustomBlockRecord[],
    blockMetadata?: Record<string, BlockAttributesConfig>,
    recordHistory?: boolean
  ) => { changed: boolean; leadScalePercent: number };
  clearAllElements: () => void;
}

function expandIdsWithGroups(elements: CanvasElement[], ids: string[]): string[] {
  const idSet = new Set(ids);
  const groupIds = new Set<string>();
  for (const el of elements) {
    if (idSet.has(el.id) && el.groupId) {
      groupIds.add(el.groupId);
    }
  }
  if (groupIds.size > 0) {
    for (const el of elements) {
      if (el.groupId && groupIds.has(el.groupId)) {
        idSet.add(el.id);
      }
    }
  }
  return Array.from(idSet);
}

function extractDrawDefaults(
  s: Pick<
    EditorState,
    | 'drawColor'
    | 'strokeWidth'
    | 'strokeDash'
    | 'strokeDashArray'
    | 'defaultPolygonSides'
    | 'defaultTextColor'
    | 'defaultTextSize'
    | 'defaultTextFont'
    | 'defaultTextWeight'
    | 'triAxisLock'
    | 'snapEnabled'
    | 'eraserSize'
    | 'defaultDimUnit'
    | 'defaultFillPattern'
    | 'defaultFillSpacing'
    | 'defaultFillOpacity'
  >,
  overrides: Partial<DrawDefaultPrefs> = {}
): DrawDefaultPrefs {
  return {
    drawColor: s.drawColor,
    strokeWidth: s.strokeWidth,
    strokeDash: s.strokeDash,
    strokeDashArray: s.strokeDashArray,
    defaultPolygonSides: s.defaultPolygonSides,
    defaultTextColor: s.defaultTextColor,
    defaultTextSize: s.defaultTextSize,
    defaultTextFont: s.defaultTextFont,
    defaultTextWeight: s.defaultTextWeight,
    triAxisLock: s.triAxisLock,
    snapEnabled: s.snapEnabled,
    eraserSize: s.eraserSize,
    defaultDimUnit: s.defaultDimUnit,
    defaultFillPattern: s.defaultFillPattern,
    defaultFillSpacing: s.defaultFillSpacing,
    defaultFillOpacity: s.defaultFillOpacity,
    ...overrides,
  };
}

export const useEditorStore = create<EditorState>((set, get) => ({
  projectId: null,
  projectName: '未命名竣工圖',
  projectStatus: 'PENDING',
  canvasSize: 'INFINITE',
  workspaceMode: 'DRAW',
  scaleCm: DEFAULT_SCALE_CM,
  scaleM: DEFAULT_SCALE_M,

  panX: 520,
  panY: 420,
  zoom: 0.72,
  canvasAngle: 0,
  angleLocked: false,
  showGrid: initialGridPrefs.showGrid,
  gridStyle: initialGridPrefs.gridStyle,
  gridSpacingCm: initialGridPrefs.gridSpacingCm,
  gridOpacity: initialGridPrefs.gridOpacity,
  snapEnabled: initialDrawDefaults.snapEnabled,
  triAxisLock: initialDrawDefaults.triAxisLock,
  endpointSizeScale: loadEndpointSizeScale(),

  activeTool: 'SELECT',
  selectMode: 'RECT',
  drawColor: initialDrawDefaults.drawColor,
  strokeWidth: initialDrawDefaults.strokeWidth,
  strokeDash: initialDrawDefaults.strokeDash,
  strokeDashArray: initialDrawDefaults.strokeDashArray,
  defaultPolygonSides: initialDrawDefaults.defaultPolygonSides,
  defaultCircleMode: 'CIRCLE',
  defaultTextColor: initialDrawDefaults.defaultTextColor,
  defaultTextSize: initialDrawDefaults.defaultTextSize,
  defaultTextFont: initialDrawDefaults.defaultTextFont,
  defaultTextWeight: initialDrawDefaults.defaultTextWeight,
  eraserSize: initialDrawDefaults.eraserSize,
  defaultDimUnit: initialDrawDefaults.defaultDimUnit,
  defaultFillPattern: initialDrawDefaults.defaultFillPattern,
  defaultFillSpacing: initialDrawDefaults.defaultFillSpacing,
  defaultFillOpacity: initialDrawDefaults.defaultFillOpacity,

  elements: [],
  drawElements: [],
  stampElements: [],
  connections: [],
  drawConnections: [],
  stampConnections: [],
  outputConfig: createDefaultOutputConfig(),
  caseInfo: createBlankCaseInfo(undefined, { useRememberedContractor: false }),
  photos: [],
  selectedIds: [],
  lastAnchoredBlockId: null,
  lastSnapChainSession: null,
  recentSnapContext: null,
  nextId: 1,
  nextGroupId: 1,
  floatDetailsOpen: false,

  drawHistory: { past: [], future: [] },
  stampHistory: { past: [], future: [] },
  drawViewport: null,
  stampViewport: null,

  pendingScaleSnapshot: null,
  transformPreview: null,
  renderVersion: 0,
  past: [],
  future: [],
  lastLibraryCategory: undefined,
  studioInterop: undefined,
  unknownPayloadExtras: undefined,

  loadProject: (project, customBlocks = [], initialModeOverride) => {
    const p = project.payload;
    const { drawElements, stampElements, outputConfig } = resolveProjectLayers(p, customBlocks);
    const clonedDraw = cloneElements(drawElements);
    const clonedStamp = cloneElements(stampElements);
    const clonedDrawConns = cloneConnections(p.drawConnections);
    const clonedStampConns = cloneConnections(p.stampConnections ?? p.connections);
    const normalizedPhotos = normalizeProjectPhotos(p.photos);
    const resolvedCaseInfo = p.caseInfo
      ? normalizeCaseBasicInfo(p.caseInfo, project.name)
      : deriveCaseInfoFromLegacy(project.name, outputConfig.frameData);

    const KNOWN_PAYLOAD_KEYS = new Set([
      'format',
      'version',
      'canvasSize',
      'scaleCm',
      'scaleM',
      'nextId',
      'nextGroupId',
      'elements',
      'workspaceMode',
      'lastLibraryCategory',
      'drawElements',
      'stampElements',
      'outputConfig',
      'connections',
      'drawConnections',
      'stampConnections',
      'photos',
      'caseInfo',
      'studioInterop',
      'name',
      'status',
      'exportedAt',
    ]);
    const unknownPayloadExtras: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p as unknown as Record<string, unknown>)) {
      if (!KNOWN_PAYLOAD_KEYS.has(k) && v !== undefined) {
        unknownPayloadExtras[k] = JSON.parse(JSON.stringify(v));
      }
    }
    const preservedStudioInterop =
      p.studioInterop && typeof p.studioInterop === 'object' && !Array.isArray(p.studioInterop)
        ? (JSON.parse(JSON.stringify(p.studioInterop)) as Record<string, unknown>)
        : undefined;

    const savedMode = p.workspaceMode;
    const initialMode: WorkspaceMode =
      initialModeOverride ??
      (savedMode === 'DRAW' ||
      savedMode === 'STAMP' ||
      savedMode === 'OUTPUT' ||
      savedMode === 'PHOTOS'
        ? savedMode
        : clonedStamp.length > 0
          ? 'STAMP'
          : 'DRAW');

    const activeElements = initialMode === 'DRAW' ? clonedDraw : clonedStamp;
    const activeConns = initialMode === 'DRAW' ? clonedDrawConns : clonedStampConns;
    const maxCount = clonedDraw.length + clonedStamp.length;

    set({
      projectId: project.id,
      projectName: project.name,
      projectStatus: project.status,
      canvasSize: p.canvasSize || 'INFINITE',
      workspaceMode: initialMode,
      lastLibraryCategory: p.lastLibraryCategory,
      studioInterop: preservedStudioInterop,
      unknownPayloadExtras:
        Object.keys(unknownPayloadExtras).length > 0 ? unknownPayloadExtras : undefined,
      scaleCm: p.scaleCm || DEFAULT_SCALE_CM,
      scaleM: p.scaleM || DEFAULT_SCALE_M,
      elements: activeElements,
      drawElements: clonedDraw,
      stampElements: clonedStamp,
      connections: activeConns,
      drawConnections: clonedDrawConns,
      stampConnections: clonedStampConns,
      outputConfig,
      caseInfo: resolvedCaseInfo,
      photos: normalizedPhotos,
      activeTool: 'SELECT',
      nextId: Math.max(p.nextId || 1, maxCount + 1),
      nextGroupId: p.nextGroupId || 1,
      selectedIds: [],
      floatDetailsOpen: false,
      canvasAngle: 0,
      drawHistory: { past: [], future: [] },
      stampHistory: { past: [], future: [] },
      drawViewport: null,
      stampViewport: null,
      past: [],
      future: [],
    });
  },

  buildPayload: (lastLibraryCategory) => {
    const s = get();
    const finalDraw =
      s.workspaceMode === 'DRAW' ? cloneElements(s.elements) : cloneElements(s.drawElements);
    const finalStamp =
      s.workspaceMode === 'STAMP' ? cloneElements(s.elements) : cloneElements(s.stampElements);
    const finalDrawConns =
      s.workspaceMode === 'DRAW' ? cloneConnections(s.connections) : cloneConnections(s.drawConnections);
    const finalStampConns =
      s.workspaceMode === 'STAMP' ? cloneConnections(s.connections) : cloneConnections(s.stampConnections);
    const resolvedCategory = lastLibraryCategory ?? s.lastLibraryCategory;
    return {
      ...(s.unknownPayloadExtras
        ? (JSON.parse(JSON.stringify(s.unknownPayloadExtras)) as Record<string, unknown>)
        : {}),
      format: 'GISO_PROJECT',
      version: '4.0',
      canvasSize: s.canvasSize,
      scaleCm: s.scaleCm,
      scaleM: s.scaleM,
      nextId: s.nextId,
      nextGroupId: s.nextGroupId,
      elements: finalStamp,
      workspaceMode: s.workspaceMode,
      ...(resolvedCategory ? { lastLibraryCategory: resolvedCategory } : {}),
      drawElements: finalDraw,
      stampElements: finalStamp,
      connections: finalStampConns,
      drawConnections: finalDrawConns,
      stampConnections: finalStampConns,
      outputConfig: JSON.parse(JSON.stringify(s.outputConfig)) as OutputTableConfig,
      caseInfo: { ...s.caseInfo, fileName: s.caseInfo.fileName || s.projectName },
      photos: s.photos.map((photo) => ({ ...photo })),
      ...(s.studioInterop
        ? {
            studioInterop: JSON.parse(JSON.stringify(s.studioInterop)) as Record<string, unknown>,
          }
        : {}),
    };
  },

  setProjectMeta: (name, status) =>
    set((s) => ({
      projectName: name,
      projectStatus: status,
      caseInfo: {
        ...s.caseInfo,
        fileName: name,
      },
    })),

  updateCaseInfo: (nextInfo) =>
    set((s) => {
      const normalized = normalizeCaseBasicInfo(nextInfo, s.projectName);
      const finalFileName = resolveCaseFileName(normalized, s.projectName || '未命名竣工圖');
      const finalCaseInfo: CaseBasicInfo = {
        ...normalized,
        fileName: finalFileName,
      };
      if (finalCaseInfo.contractor.trim()) {
        saveLastContractor(finalCaseInfo.contractor);
      }
      const nextFrameData = applyCaseInfoToFrameData(
        s.outputConfig.frameData,
        finalCaseInfo,
        s.outputConfig.frameManualOverrides
      );
      return {
        caseInfo: finalCaseInfo,
        projectName: finalFileName,
        outputConfig: {
          ...s.outputConfig,
          frameData: nextFrameData,
        },
      };
    }),

  getStampElements: () => {
    const s = get();
    return s.workspaceMode === 'STAMP' ? s.elements : s.stampElements;
  },

  setWorkspaceMode: (nextMode) => {
    const s = get();
    if (nextMode === s.workspaceMode) return;

    let nextDrawElements = s.drawElements;
    let nextStampElements = s.stampElements;
    let nextDrawConnections = s.drawConnections;
    let nextStampConnections = s.stampConnections;
    let nextDrawHistory = s.drawHistory;
    let nextStampHistory = s.stampHistory;
    let nextDrawViewport = s.drawViewport;
    let nextStampViewport = s.stampViewport;

    // 1. 保存目前分區狀態
    if (s.workspaceMode === 'DRAW') {
      nextDrawElements = s.elements;
      nextDrawConnections = s.connections;
      nextDrawHistory = { past: s.past, future: s.future };
      nextDrawViewport = {
        panX: s.panX,
        panY: s.panY,
        zoom: s.zoom,
        canvasAngle: s.canvasAngle,
      };
    } else if (s.workspaceMode === 'STAMP') {
      nextStampElements = s.elements;
      nextStampConnections = s.connections;
      nextStampHistory = { past: s.past, future: s.future };
      nextStampViewport = {
        panX: s.panX,
        panY: s.panY,
        zoom: s.zoom,
        canvasAngle: s.canvasAngle,
      };
    }

    // 2. 切換至目標分區並還原其物件、拓撲、歷史與視角
    if (nextMode === 'DRAW') {
      const vp = nextDrawViewport;
      set({
        workspaceMode: 'DRAW',
        elements: nextDrawElements,
        drawElements: nextDrawElements,
        stampElements: nextStampElements,
        connections: nextDrawConnections,
        drawConnections: nextDrawConnections,
        stampConnections: nextStampConnections,
        drawHistory: nextDrawHistory,
        stampHistory: nextStampHistory,
        drawViewport: nextDrawViewport,
        stampViewport: nextStampViewport,
        past: nextDrawHistory.past,
        future: nextDrawHistory.future,
        panX: vp ? vp.panX : s.panX,
        panY: vp ? vp.panY : s.panY,
        zoom: vp ? vp.zoom : s.zoom,
        canvasAngle: vp ? vp.canvasAngle : s.canvasAngle,
        selectedIds: [],
        floatDetailsOpen: false,
      });
      return;
    }

    if (nextMode === 'STAMP') {
      const vp = nextStampViewport;
      set({
        workspaceMode: 'STAMP',
        elements: nextStampElements,
        drawElements: nextDrawElements,
        stampElements: nextStampElements,
        connections: nextStampConnections,
        drawConnections: nextDrawConnections,
        stampConnections: nextStampConnections,
        drawHistory: nextDrawHistory,
        stampHistory: nextStampHistory,
        drawViewport: nextDrawViewport,
        stampViewport: nextStampViewport,
        past: nextStampHistory.past,
        future: nextStampHistory.future,
        panX: vp ? vp.panX : s.panX,
        panY: vp ? vp.panY : s.panY,
        zoom: vp ? vp.zoom : s.zoom,
        canvasAngle: vp ? vp.canvasAngle : s.canvasAngle,
        activeTool: 'SELECT',
        selectedIds: [],
        floatDetailsOpen: false,
      });
      return;
    }

    // OUTPUT / PHOTOS 模式（完整保留繪圖區與貼圖區資料）
    set({
      workspaceMode: nextMode,
      elements: nextStampElements,
      drawElements: nextDrawElements,
      stampElements: nextStampElements,
      connections: nextStampConnections,
      drawConnections: nextDrawConnections,
      stampConnections: nextStampConnections,
      drawHistory: nextDrawHistory,
      stampHistory: nextStampHistory,
      drawViewport: nextDrawViewport,
      stampViewport: nextStampViewport,
      past: nextStampHistory.past,
      future: nextStampHistory.future,
      selectedIds: [],
      floatDetailsOpen: false,
    });
  },

  addPhotos: (items) =>
    set((s) => ({
      photos: items.length > 0 ? sortPhotosNewestFirst([...items, ...s.photos]) : s.photos,
    })),

  deletePhoto: (photoId) =>
    set((s) => ({
      photos: s.photos.filter((p) => p.id !== photoId),
    })),

  reorderPhotos: (fromIndex, toIndex) =>
    set((s) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= s.photos.length ||
        toIndex >= s.photos.length
      ) {
        return s;
      }
      const next = [...s.photos];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { photos: next };
    }),

  sortPhotosNewestFirst: () =>
    set((s) => ({
      photos: sortPhotosNewestFirst(s.photos),
    })),

  updatePhotoNote: (photoId, note) =>
    set((s) => ({
      photos: s.photos.map((p) => (p.id === photoId ? { ...p, note } : p)),
    })),

  updatePhotoLocation: (photoId, location) =>
    set((s) => ({
      photos: s.photos.map((p) => (p.id === photoId ? { ...p, location } : p)),
    })),

  updatePhotoTakenAt: (photoId, takenAt) =>
    set((s) => ({
      photos: s.photos.map((p) => (p.id === photoId ? { ...p, takenAt } : p)),
    })),

  clearPhotos: () => set({ photos: [] }),

  updateOutputConfig: (patch) =>
    set((s) => ({
      outputConfig: {
        ...s.outputConfig,
        ...patch,
      },
    })),

  selectOutputTemplate: (templateId, customBlocks = []) =>
    set((s) => {
      const builtin = BUILTIN_OUTPUT_TEMPLATES.find((t) => t.id === templateId);
      const custom = customBlocks.find((cb) => cb.id === templateId);
      const savedLayout = custom?.outputLayout;
      let nextPaper = s.outputConfig.paperSize;
      if (savedLayout?.paperSize) {
        nextPaper = normalizeOutputPaperSize(savedLayout.paperSize);
      } else if (builtin) {
        nextPaper = builtin.defaultPaperSize;
      }
      return {
        outputConfig: {
          ...s.outputConfig,
          templateId,
          paperSize: nextPaper,
          tableScale: savedLayout?.tableScale ?? 1,
          tableOffsetX: savedLayout?.tableOffsetX ?? 0,
          tableOffsetY: savedLayout?.tableOffsetY ?? 0,
          mainMaskRect: cloneMaskRect(savedLayout?.mainMask) ?? null,
          mapMaskRect: cloneMaskRect(savedLayout?.mapMask) ?? null,
          showMapMask:
            savedLayout?.showMapMask !== undefined
              ? savedLayout.showMapMask
              : s.outputConfig.showMapMask ?? true,
          dynamicFields: savedLayout?.dynamicFields
            ? cloneDynamicFields(savedLayout.dynamicFields)
            : [],
        },
      };
    }),

  updateOutputFrameField: (field, value) =>
    set((s) => {
      const synced = applyFrameFieldToCaseInfo(s.caseInfo, s.projectName, field, value);
      if (field === 'contractor' && value.trim()) {
        saveLastContractor(value);
      }
      const nextOverrides = { ...(s.outputConfig.frameManualOverrides || {}) };
      delete nextOverrides[field];
      return {
        caseInfo: synced.caseInfo,
        projectName: synced.projectName,
        outputConfig: {
          ...s.outputConfig,
          frameData: {
            ...DEFAULT_FRAME_DATA,
            ...s.outputConfig.frameData,
            [field]: value,
          },
          frameManualOverrides: nextOverrides,
        },
      };
    }),

  setOutputDynamicFieldValue: (fieldId, value, binding) =>
    set((s) => {
      const resolvedBinding =
        binding ?? s.outputConfig.dynamicFields?.find((item) => item.id === fieldId)?.binding;
      const tplKey = s.outputConfig.templateId || '__blank__';
      const prevMap = s.outputConfig.dynamicValuesByTemplate || {};

      if (isCaseInfoFrameBinding(resolvedBinding)) {
        const synced = applyFrameFieldToCaseInfo(
          s.caseInfo,
          s.projectName,
          resolvedBinding,
          value
        );
        if (resolvedBinding === 'contractor' && value.trim()) {
          saveLastContractor(value);
        }
        const nextOverrides = { ...(s.outputConfig.frameManualOverrides || {}) };
        delete nextOverrides[resolvedBinding];

        let nextValMap = prevMap;
        if (prevMap[tplKey] && Object.prototype.hasOwnProperty.call(prevMap[tplKey], fieldId)) {
          const nextTpl = { ...prevMap[tplKey] };
          delete nextTpl[fieldId];
          nextValMap = { ...prevMap, [tplKey]: nextTpl };
        }

        return {
          caseInfo: synced.caseInfo,
          projectName: synced.projectName,
          outputConfig: {
            ...s.outputConfig,
            frameData: {
              ...DEFAULT_FRAME_DATA,
              ...s.outputConfig.frameData,
              [resolvedBinding]: value,
            },
            frameManualOverrides: nextOverrides,
            dynamicValuesByTemplate: nextValMap,
          },
        };
      }

      return {
        outputConfig: {
          ...s.outputConfig,
          dynamicValuesByTemplate: {
            ...prevMap,
            [tplKey]: {
              ...(prevMap[tplKey] || {}),
              [fieldId]: value,
            },
          },
        },
      };
    }),

  clearOutputDynamicFieldValue: (fieldId) =>
    set((s) => {
      const tplKey = s.outputConfig.templateId || '__blank__';
      const prevMap = s.outputConfig.dynamicValuesByTemplate || {};
      const prevTpl = prevMap[tplKey];
      if (!prevTpl || !Object.prototype.hasOwnProperty.call(prevTpl, fieldId)) return s;
      const nextTpl = { ...prevTpl };
      delete nextTpl[fieldId];
      return {
        outputConfig: {
          ...s.outputConfig,
          dynamicValuesByTemplate: {
            ...prevMap,
            [tplKey]: nextTpl,
          },
        },
      };
    }),

  upsertOutputDynamicField: (field) =>
    set((s) => {
      const curList = Array.isArray(s.outputConfig.dynamicFields)
        ? s.outputConfig.dynamicFields
        : [];
      const exists = curList.some((item) => item.id === field.id);
      const nextList = exists
        ? curList.map((item) => (item.id === field.id ? { ...field } : item))
        : [...curList, { ...field }];
      return {
        outputConfig: {
          ...s.outputConfig,
          dynamicFields: nextList,
        },
      };
    }),

  deleteOutputDynamicField: (fieldId) =>
    set((s) => {
      const curList = Array.isArray(s.outputConfig.dynamicFields)
        ? s.outputConfig.dynamicFields
        : [];
      const tplKey = s.outputConfig.templateId || '__blank__';
      const prevMap = s.outputConfig.dynamicValuesByTemplate || {};
      let nextValMap = prevMap;
      if (prevMap[tplKey] && Object.prototype.hasOwnProperty.call(prevMap[tplKey], fieldId)) {
        const nextTpl = { ...prevMap[tplKey] };
        delete nextTpl[fieldId];
        nextValMap = { ...prevMap, [tplKey]: nextTpl };
      }
      return {
        outputConfig: {
          ...s.outputConfig,
          dynamicFields: curList.filter((item) => item.id !== fieldId),
          dynamicValuesByTemplate: nextValMap,
        },
      };
    }),

  syncOutputFrameFromCaseInfo: () =>
    set((s) => ({
      outputConfig: {
        ...s.outputConfig,
        frameData: caseInfoToFrameData(s.caseInfo),
        frameManualOverrides: {},
      },
    })),

  resetOutputArtworkTransform: () =>
    set((s) => ({
      outputConfig: {
        ...s.outputConfig,
        artworkOffsetX: 0,
        artworkOffsetY: 0,
        artworkScale: 1,
        artworkAngle: 0,
      },
    })),

  autoFitOutputArtwork: (customBlocks = []) => {
    const s = get();
    const stampEls = s.workspaceMode === 'STAMP' ? s.elements : s.stampElements;
    const fit = computeAutoFitArtworkTransform(
      stampEls,
      s.outputConfig,
      { scaleCm: s.scaleCm, scaleM: s.scaleM },
      customBlocks
    );
    set({
      outputConfig: {
        ...s.outputConfig,
        artworkOffsetX: fit.artworkOffsetX,
        artworkOffsetY: fit.artworkOffsetY,
        artworkScale: fit.artworkScale,
        artworkAngle: 0,
      },
    });
  },

  setCanvasSize: (size) => set({ canvasSize: size }),

  setScale: (cm, m) =>
    set({
      scaleCm: Math.max(0.0001, Number(cm) || DEFAULT_SCALE_CM),
      scaleM: Math.max(0.0001, Number(m) || DEFAULT_SCALE_M),
    }),

  setPan: (panX, panY) => set({ panX, panY }),

  setViewport: (zoom, panX, panY) =>
    set({
      zoom: Math.min(20, Math.max(0.05, zoom)),
      panX,
      panY,
    }),

  setZoomAt: (factor, localX, localY) => {
    const s = get();
    const res = computeZoomAtPoint(
      { panX: s.panX, panY: s.panY, zoom: s.zoom, canvasAngle: s.canvasAngle },
      factor,
      localX,
      localY
    );
    set(res);
  },

  resetView: (viewportWidth, viewportHeight) => {
    const s = get();
    let targetZoom = 0.72;
    if (s.workspaceMode !== 'DRAW' && s.workspaceMode !== 'STAMP') {
      const spec = CANVAS_SIZES[s.canvasSize];
      if (spec.width > 0 && spec.height > 0 && viewportWidth > 0 && viewportHeight > 0) {
        const zx = (viewportWidth - 64) / spec.width;
        const zy = (viewportHeight - 64) / spec.height;
        targetZoom = Math.min(1.3, Math.max(0.25, Math.min(zx, zy)));
      }
    }
    set({
      zoom: targetZoom,
      panX: viewportWidth / 2,
      panY: viewportHeight / 2,
      canvasAngle: s.angleLocked ? s.canvasAngle : 0,
    });
  },
  zoomExtents: (viewportWidth, viewportHeight, insets = {}, customBlocks = [], blockMetadata = {}) => {
    const s = get();
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const bounds = getUnionBounds(s.elements, scaleCtx, customBlocks, blockMetadata);
    const emptyZoom = s.workspaceMode === 'DRAW' ? 1.0 : 0.72;
    const next = computeZoomExtentsViewport(
      bounds,
      viewportWidth,
      viewportHeight,
      s.canvasAngle,
      insets,
      { paddingRatio: 0.12, emptyZoom },
    );
    set({
      zoom: next.zoom,
      panX: next.panX,
      panY: next.panY,
    });
  },

  setCanvasAngle: (deg) => {
    if (get().angleLocked) return;
    let normalized = ((deg + 180) % 360 + 360) % 360 - 180;
    if (Math.abs(normalized) < 0.01) normalized = 0;
    set({ canvasAngle: Math.round(normalized) });
  },

  adjustCanvasAngle: (delta) => {
    if (get().angleLocked) return;
    get().setCanvasAngle(get().canvasAngle + delta);
  },

  toggleAngleLock: () => set((s) => ({ angleLocked: !s.angleLocked })),
  toggleGrid: () =>
    set((s) => {
      const showGrid = !s.showGrid;
      saveGridPrefs({
        showGrid,
        gridStyle: s.gridStyle,
        gridSpacingCm: s.gridSpacingCm,
        gridOpacity: s.gridOpacity,
      });
      return { showGrid };
    }),
  setShowGrid: (showGrid) =>
    set((s) => {
      saveGridPrefs({
        showGrid,
        gridStyle: s.gridStyle,
        gridSpacingCm: s.gridSpacingCm,
        gridOpacity: s.gridOpacity,
      });
      return { showGrid };
    }),
  setGridStyle: (gridStyle) =>
    set((s) => {
      saveGridPrefs({
        showGrid: true,
        gridStyle,
        gridSpacingCm: s.gridSpacingCm,
        gridOpacity: s.gridOpacity,
      });
      return { gridStyle, showGrid: true };
    }),
  setEndpointSizeScale: (scale) => {
    const clamped = clampEndpointSizeScale(scale);
    saveEndpointSizeScale(clamped);
    set({ endpointSizeScale: clamped });
  },
  setGridSpacingCm: (cm) =>
    set((s) => {
      const gridSpacingCm = Math.round(Math.min(10, Math.max(0.2, Number(cm) || 1)) * 100) / 100;
      saveGridPrefs({
        showGrid: s.showGrid,
        gridStyle: s.gridStyle,
        gridSpacingCm,
        gridOpacity: s.gridOpacity,
      });
      return { gridSpacingCm };
    }),
  setGridOpacity: (opacity) =>
    set((s) => {
      const gridOpacity = Math.round(Math.min(1, Math.max(0.05, Number(opacity) || 0.6)) * 100) / 100;
      saveGridPrefs({
        showGrid: true,
        gridStyle: s.gridStyle,
        gridSpacingCm: s.gridSpacingCm,
        gridOpacity,
      });
      return { gridOpacity, showGrid: true };
    }),
  toggleSnap: () =>
    set((s) => {
      const snapEnabled = !s.snapEnabled;
      saveDrawDefaults(extractDrawDefaults(s, { snapEnabled }));
      return { snapEnabled };
    }),
  toggleTriAxisLock: () =>
    set((s) => {
      const triAxisLock = !s.triAxisLock;
      saveDrawDefaults(extractDrawDefaults(s, { triAxisLock }));
      return { triAxisLock };
    }),

  setActiveTool: (tool) =>
    set((s) => {
      const nextTool = s.workspaceMode === 'STAMP' ? 'SELECT' : tool;
      return {
        activeTool: nextTool,
        ...(nextTool === 'ERASER' || nextTool === 'FILL'
          ? { selectedIds: [], floatDetailsOpen: false }
          : {}),
      };
    }),
  setSelectMode: (mode) => set({ selectMode: mode }),
  setDrawColor: (hex) =>
    set((s) => {
      const merged = normalizeDrawDefaults(extractDrawDefaults(s, { drawColor: hex }));
      saveDrawDefaults(merged);
      return { drawColor: merged.drawColor };
    }),
  setStrokeWidth: (width) =>
    set((s) => {
      const strokeWidth = clampDrawStrokeWidth(width);
      saveDrawDefaults(extractDrawDefaults(s, { strokeWidth }));
      return { strokeWidth };
    }),
  cycleStrokeWidth: () =>
    set((s) => {
      const idx = STROKE_WIDTH_OPTIONS.findIndex((w) => Math.abs(w - s.strokeWidth) < 0.05);
      const next = STROKE_WIDTH_OPTIONS[(idx + 1) % STROKE_WIDTH_OPTIONS.length];
      saveDrawDefaults(extractDrawDefaults(s, { strokeWidth: next }));
      return { strokeWidth: next };
    }),
  setStrokeDash: (dash) =>
    set((s) => {
      saveDrawDefaults(extractDrawDefaults(s, { strokeDash: dash }));
      return { strokeDash: dash };
    }),
  toggleStrokeDash: () =>
    set((s) => {
      const strokeDash = !s.strokeDash;
      saveDrawDefaults(extractDrawDefaults(s, { strokeDash }));
      return { strokeDash };
    }),
  setStrokeDashArray: (pattern) =>
    set((s) => {
      const strokeDashArray = sanitizeStrokeDashArray(pattern);
      saveDrawDefaults(extractDrawDefaults(s, { strokeDashArray }));
      return { strokeDashArray };
    }),
  setDefaultPolygonSides: (sides) =>
    set((s) => {
      const defaultPolygonSides = sides === 0 ? 0 : Math.max(3, Math.min(64, Math.round(sides)));
      saveDrawDefaults(extractDrawDefaults(s, { defaultPolygonSides }));
      return { defaultPolygonSides };
    }),
  setDefaultCircleMode: (mode) => set({ defaultCircleMode: mode }),
  setDefaultTextColor: (hex) =>
    set((s) => {
      const merged = normalizeDrawDefaults(extractDrawDefaults(s, { defaultTextColor: hex }));
      saveDrawDefaults(merged);
      return { defaultTextColor: merged.defaultTextColor };
    }),
  setDefaultTextSize: (size) =>
    set((s) => {
      const defaultTextSize = clampDrawTextSize(size);
      saveDrawDefaults(extractDrawDefaults(s, { defaultTextSize }));
      return { defaultTextSize };
    }),
  setDefaultTextFont: (font) =>
    set((s) => {
      const merged = normalizeDrawDefaults(extractDrawDefaults(s, { defaultTextFont: font }));
      saveDrawDefaults(merged);
      return { defaultTextFont: merged.defaultTextFont };
    }),
  setDefaultTextWeight: (weight) =>
    set((s) => {
      const merged = normalizeDrawDefaults(extractDrawDefaults(s, { defaultTextWeight: weight }));
      saveDrawDefaults(merged);
      return { defaultTextWeight: merged.defaultTextWeight };
    }),
  setEraserSize: (size) =>
    set((s) => {
      const eraserSize = clampEraserSize(size);
      saveDrawDefaults(extractDrawDefaults(s, { eraserSize }));
      return { eraserSize };
    }),
  setDefaultDimUnit: (unit) =>
    set((s) => {
      saveDrawDefaults(extractDrawDefaults(s, { defaultDimUnit: unit }));
      return { defaultDimUnit: unit };
    }),
  setDefaultFillPattern: (pattern) =>
    set((s) => {
      const defaultFillPattern = normalizeFillPattern(pattern);
      saveDrawDefaults(extractDrawDefaults(s, { defaultFillPattern }));
      return { defaultFillPattern };
    }),
  setDefaultFillSpacing: (spacing) =>
    set((s) => {
      const defaultFillSpacing = clampFillSpacing(spacing);
      saveDrawDefaults(extractDrawDefaults(s, { defaultFillSpacing }));
      return { defaultFillSpacing };
    }),
  setDefaultFillOpacity: (opacity) =>
    set((s) => {
      const defaultFillOpacity = clampFillOpacity(opacity);
      saveDrawDefaults(extractDrawDefaults(s, { defaultFillOpacity }));
      return { defaultFillOpacity };
    }),
  resetDrawDefaults: () => {
    const fresh = { ...FACTORY_DRAW_DEFAULTS };
    saveDrawDefaults(fresh);
    set(fresh);
  },
  fillRegionAtPoint: (worldPt) => {
    const s = get();
    const detected = findEnclosedRegionAtPoint(worldPt, s.elements);
    if (!detected) {
      return { ok: false, action: 'not_found' };
    }

    const existing = s.elements.find((el) => isSameFillRegionGeometry(el, detected));
    if (existing) {
      s.pushHistory();
      set({
        elements: s.elements.map((el) =>
          el.id === existing.id
            ? {
                ...el,
                x: detected.x,
                y: detected.y,
                fillContours: detected.contours,
                strokeColor: s.drawColor,
                fillPattern: s.defaultFillPattern,
                fillSpacing: s.defaultFillSpacing,
                fillOpacity: s.defaultFillOpacity,
                hasMaterialAttrs: false,
                installStatus: undefined,
              }
            : el
        ),
      });
      return { ok: true, action: 'updated', elementId: existing.id };
    }

    const created = s.createAndAddElement(
      'draw_fill_region',
      detected.x,
      detected.y,
      [],
      {
        strokeColor: s.drawColor,
        fillContours: detected.contours,
        fillPattern: s.defaultFillPattern,
        fillSpacing: s.defaultFillSpacing,
        fillOpacity: s.defaultFillOpacity,
        hasMaterialAttrs: false,
        installStatus: undefined,
      },
      true,
      false
    );
    return { ok: true, action: 'created', elementId: created.id };
  },

  beginWheelScaleSnapshot: () => {
    const s = get();
    if (s.pendingScaleSnapshot) return;
    set({
      pendingScaleSnapshot: {
        elements: cloneElements(s.elements),
        connections: cloneConnections(s.connections),
        selectedIds: [...s.selectedIds],
        lastAnchoredBlockId: s.lastAnchoredBlockId,
        nextId: s.nextId,
        nextGroupId: s.nextGroupId,
      },
    });
  },

  commitWheelScaleSnapshot: (customBlocks = [], blockMetadata = {}) => {
    const s = get();
    const snap = s.pendingScaleSnapshot;
    if (!snap) return;
    const changed =
      snap.elements.length !== s.elements.length ||
      snap.elements.some((prevEl, idx) => {
        const curEl = s.elements[idx];
        return (
          !curEl ||
          curEl.id !== prevEl.id ||
          curEl.scale !== prevEl.scale ||
          curEl.x !== prevEl.x ||
          curEl.y !== prevEl.y
        );
      });
    if (changed) {
      const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
      const bakedElements = s.elements.map((el) =>
        el.scale !== undefined
          ? bakeElementGeometry(el, scaleCtx, customBlocks, blockMetadata)
          : el
      );
      const nextPast = [...s.past, snap];
      set({
        elements: bakedElements,
        past: nextPast,
        future: [],
        pendingScaleSnapshot: null,
        renderVersion: s.renderVersion + 1,
      });
    } else {
      set({ pendingScaleSnapshot: null });
    }
  },

  pushHistory: () => {
    const s = get();
    const snap: HistorySnapshot = {
      elements: cloneElements(s.elements),
      connections: cloneConnections(s.connections),
      selectedIds: [...s.selectedIds],
      lastAnchoredBlockId: s.lastAnchoredBlockId,
      nextId: s.nextId,
      nextGroupId: s.nextGroupId,
    };
    set({ past: [...s.past, snap], future: [], pendingScaleSnapshot: null });
  },

  undo: () => {
    get().commitWheelScaleSnapshot();
    const s = get();
    if (s.past.length === 0) return false;
    const prev = s.past[s.past.length - 1];
    const currentSnap: HistorySnapshot = {
      elements: cloneElements(s.elements),
      connections: cloneConnections(s.connections),
      selectedIds: [...s.selectedIds],
      lastAnchoredBlockId: s.lastAnchoredBlockId,
      nextId: s.nextId,
      nextGroupId: s.nextGroupId,
    };
    const restoredSelectedIds = [...prev.selectedIds];
    const restoredAnchor =
      prev.lastAnchoredBlockId ??
      (restoredSelectedIds.length > 0
        ? restoredSelectedIds[restoredSelectedIds.length - 1]
        : null);
    set({
      elements: cloneElements(prev.elements),
      connections: cloneConnections(prev.connections),
      selectedIds: restoredSelectedIds,
      lastAnchoredBlockId: restoredAnchor,
      lastSnapChainSession: null,
      nextId: prev.nextId,
      nextGroupId: prev.nextGroupId,
      past: s.past.slice(0, -1),
      future: [currentSnap, ...s.future],
      floatDetailsOpen: false,
      transformPreview: null,
      renderVersion: s.renderVersion + 1,
    });
    return true;
  },

  redo: () => {
    get().commitWheelScaleSnapshot();
    const s = get();
    if (s.future.length === 0) return false;
    const next = s.future[0];
    const currentSnap: HistorySnapshot = {
      elements: cloneElements(s.elements),
      connections: cloneConnections(s.connections),
      selectedIds: [...s.selectedIds],
      lastAnchoredBlockId: s.lastAnchoredBlockId,
      nextId: s.nextId,
      nextGroupId: s.nextGroupId,
    };
    const restoredSelectedIds = [...next.selectedIds];
    const restoredAnchor =
      next.lastAnchoredBlockId ??
      (restoredSelectedIds.length > 0
        ? restoredSelectedIds[restoredSelectedIds.length - 1]
        : null);
    set({
      elements: cloneElements(next.elements),
      connections: cloneConnections(next.connections),
      selectedIds: restoredSelectedIds,
      lastAnchoredBlockId: restoredAnchor,
      lastSnapChainSession: null,
      nextId: next.nextId,
      nextGroupId: next.nextGroupId,
      past: [...s.past, currentSnap],
      future: s.future.slice(1),
      floatDetailsOpen: false,
      transformPreview: null,
      renderVersion: s.renderVersion + 1,
    });
    return true;
  },

  setTransformPreview: (preview) => {
    if (!preview) {
      set({ transformPreview: null });
      return;
    }
    const hasScale =
      typeof preview.scalePercent === 'number' &&
      Number.isFinite(preview.scalePercent) &&
      preview.scalePercent > 0 &&
      Math.abs(preview.scalePercent - 100) >= 0.01;
    const hasDx =
      typeof preview.dxPx === 'number' &&
      Number.isFinite(preview.dxPx) &&
      Math.abs(preview.dxPx) >= 0.01;
    const hasDy =
      typeof preview.dyPx === 'number' &&
      Number.isFinite(preview.dyPx) &&
      Math.abs(preview.dyPx) >= 0.01;
    const hasRot =
      typeof preview.rotateDeg === 'number' &&
      Number.isFinite(preview.rotateDeg) &&
      Math.abs(preview.rotateDeg) >= 0.01;
    if (!hasScale && !hasDx && !hasDy && !hasRot) {
      set({ transformPreview: null });
      return;
    }
    set({
      transformPreview: {
        ...(hasScale ? { scalePercent: preview.scalePercent } : {}),
        ...(hasDx ? { dxPx: preview.dxPx } : {}),
        ...(hasDy ? { dyPx: preview.dyPx } : {}),
        ...(hasRot ? { rotateDeg: preview.rotateDeg } : {}),
      },
    });
  },

  clearTransformPreview: () => set({ transformPreview: null }),

  commitTransformPreview: (customBlocks = [], blockMetadata = {}) => {
    const s = get();
    const preview = s.transformPreview;
    if (!preview || s.selectedIds.length === 0) {
      if (preview) set({ transformPreview: null });
      return false;
    }
    const expandedIds = expandIdsWithGroups(s.elements, s.selectedIds);
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const res = applyAndBakeTransform(
      s.elements,
      expandedIds,
      preview,
      scaleCtx,
      customBlocks,
      blockMetadata,
      s.workspaceMode === 'DRAW'
    );
    if (!res.changed) {
      set({ transformPreview: null });
      return false;
    }
    s.pushHistory();
    const reconciled = reconcileConnections(
      res.elements,
      s.connections,
      customBlocks,
      blockMetadata,
      scaleCtx,
      new Set(expandedIds)
    );
    set({
      elements: res.elements,
      connections: reconciled.connections,
      transformPreview: null,
      renderVersion: s.renderVersion + 1,
      ...(s.selectedIds.length > 0
        ? { lastAnchoredBlockId: s.selectedIds[s.selectedIds.length - 1] }
        : {}),
      lastSnapChainSession: null,
    });
    return true;
  },

  setSelectedIds: (ids, expandGroups = true) => {
    get().commitWheelScaleSnapshot();
    const s = get();
    const elements = s.elements;
    const finalIds = expandGroups ? expandIdsWithGroups(elements, ids) : ids;
    const keepSession =
      s.lastSnapChainSession &&
      finalIds.length === 1 &&
      finalIds[0] === s.lastSnapChainSession.placedElId;
    const keepRecentSnap =
      s.recentSnapContext &&
      finalIds.length === 1 &&
      finalIds[0] === s.recentSnapContext.placedElId;
    set({
      selectedIds: finalIds,
      transformPreview: null,
      ...(finalIds.length > 0 ? { lastAnchoredBlockId: finalIds[finalIds.length - 1] } : {}),
      ...(keepSession ? {} : { lastSnapChainSession: null }),
      ...(keepRecentSnap ? {} : { recentSnapContext: null }),
    });
  },

  toggleSelectElement: (id) => {
    const s = get();
    const target = s.elements.find((el) => el.id === id);
    if (!target) return null;
    const unitIds = target.groupId
      ? s.elements.filter((el) => el.groupId === target.groupId).map((el) => el.id)
      : [target.id];
    const alreadySelected = s.selectedIds.includes(target.id);
    if (alreadySelected) {
      const removeSet = new Set(unitIds);
      const nextIds = s.selectedIds.filter((sid) => !removeSet.has(sid));
      s.setSelectedIds(nextIds, false);
      return 'removed';
    }
    const nextIds = Array.from(new Set([...s.selectedIds, ...unitIds]));
    s.setSelectedIds(nextIds, true);
    return 'added';
  },

  setLastAnchoredBlockId: (id) => set({ lastAnchoredBlockId: id }),

  setLastSnapChainSession: (session) => set({ lastSnapChainSession: session }),

  setRecentSnapContext: (ctx) => set({ recentSnapContext: ctx }),

  cycleLastSnapChainCandidate: (customBlocks = [], blockMetadata = {}) => {
    const s = get();
    const session = s.lastSnapChainSession;
    if (!session || session.candidates.length <= 1) return false;
    const placedIdx = s.elements.findIndex((el) => el.id === session.placedElId);
    if (placedIdx < 0) {
      set({ lastSnapChainSession: null });
      return false;
    }

    const nextIndex = (session.activeIndex + 1) % session.candidates.length;
    const nextCand = session.candidates[nextIndex];
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const placedEl = s.elements[placedIdx];
    const def = getDefById(placedEl.defId, customBlocks);
    const updated: CanvasElement = {
      ...placedEl,
      x: nextCand.x,
      y: nextCand.y,
      angle: nextCand.angle ?? resolveInitialBlockAngle(def, blockMetadata),
      flipX: Boolean(nextCand.flipX),
      flipY: Boolean(nextCand.flipY),
    };
    updated.labelAngle = getElementLabelPose(updated, def).angleDeg;
    const baked = bakeElementGeometry(updated, scaleCtx, customBlocks, blockMetadata);
    const nextElements = s.elements.map((el, idx) => (idx === placedIdx ? baked : el));

    const nextConnections = reconcileConnections(
      nextElements,
      s.connections,
      customBlocks,
      blockMetadata,
      scaleCtx,
      new Set([placedEl.id])
    ).connections;

    set({
      elements: nextElements,
      connections: nextConnections,
      selectedIds: [placedEl.id],
      lastAnchoredBlockId: placedEl.id,
      lastSnapChainSession: {
        ...session,
        activeIndex: nextIndex,
      },
      renderVersion: s.renderVersion + 1,
    });
    return true;
  },

  clearSelection: () => {
    get().commitWheelScaleSnapshot();
    set({
      selectedIds: [],
      floatDetailsOpen: false,
      transformPreview: null,
      recentSnapContext: null,
    });
  },
  setFloatDetailsOpen: (open) => set({ floatDetailsOpen: open }),
  toggleFloatDetails: () => set((s) => ({ floatDetailsOpen: !s.floatDetailsOpen })),

  areSelectedInSingleGroup: () => {
    const s = get();
    if (s.selectedIds.length < 2) return false;
    const sel = s.elements.filter((e) => s.selectedIds.includes(e.id));
    if (sel.length < 2) return false;
    const gid = sel[0].groupId;
    return Boolean(gid) && sel.every((e) => e.groupId === gid);
  },

  toggleGroupSelected: () => {
    const s = get();
    if (s.selectedIds.length < 2) return null;
    s.pushHistory();
    const isGrouped = s.areSelectedInSingleGroup();
    if (isGrouped) {
      const selSet = new Set(s.selectedIds);
      set({
        elements: s.elements.map((el) =>
          selSet.has(el.id)
            ? { ...el, groupId: null, sourceBlockId: undefined, sourceBlockName: undefined }
            : el
        ),
      });
      return 'ungrouped';
    } else {
      const newGroupId = `grp_${s.nextGroupId}`;
      const selSet = new Set(s.selectedIds);
      set({
        nextGroupId: s.nextGroupId + 1,
        elements: s.elements.map((el) => (selSet.has(el.id) ? { ...el, groupId: newGroupId } : el)),
      });
      return 'grouped';
    }
  },

  ungroupCustomBlock: (elementId, customBlocks = [], blockMetadata = {}) => {
    const s = get();
    const targetIdx = s.elements.findIndex((el) => el.id === elementId);
    if (targetIdx < 0) return 0;
    const target = s.elements[targetIdx];
    if (target.locked) return 0;

    const def = getDefById(target.defId, customBlocks);
    const { elements: extracted, nextId } = extractElementsFromCustomBlock(
      target,
      def,
      s.nextId,
      customBlocks,
      blockMetadata
    );
    if (extracted.length === 0) return 0;

    const sanitizedExtracted =
      s.workspaceMode === 'DRAW'
        ? extracted.map((item) => ({
            ...item,
            material: '',
            diameter: '',
            blockName: undefined,
            partCode: undefined,
            partCodePrefix: undefined,
            partCodeSuffix: undefined,
            blockCategory: undefined,
            measureMode: undefined,
            hasMaterialAttrs: false,
            installStatus: undefined,
            sourceBlockId: undefined,
            sourceBlockName: undefined,
          }))
        : extracted;

    s.pushHistory();
    const nextElements = [
      ...s.elements.slice(0, targetIdx),
      ...sanitizedExtracted,
      ...s.elements.slice(targetIdx + 1),
    ];
    const nextConnections = s.connections.filter(
      (c) => c.fromElId !== elementId && c.toElId !== elementId
    );
    set({
      nextId,
      elements: nextElements,
      connections: nextConnections,
      selectedIds: sanitizedExtracted.map((el) => el.id),
      floatDetailsOpen: false,
      renderVersion: s.renderVersion + 1,
    });
    return sanitizedExtracted.length;
  },

  createAndAddElement: (
    defId,
    x,
    y,
    customBlocks = [],
    extra = {},
    recordHistory = true,
    selectAfterAdd = true,
    blockMetadata = {},
    initialConnection
  ) => {
    const s = get();
    if (recordHistory) s.pushHistory();
    const def = getDefById(defId, customBlocks);
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const isResizable = isBlockResizablePipe(def, blockMetadata);
    const metaDefaults = blockMetadata[defId];
    const resolvedLengthM = resolveInitialBlockLengthM(def, scaleCtx, blockMetadata, extra.lengthM);
    const isDrawMode = s.workspaceMode === 'DRAW';
    const resolvedCps = getEffectiveConnectionPoints(def, blockMetadata);
    const basePreservedSnapPoints =
      Array.isArray(extra.snapPoints) && extra.snapPoints.length > 0
        ? extra.snapPoints.map((cp) => ({ ...cp }))
        : resolvedCps.length > 0
          ? resolvedCps.map((cp) => ({ ...cp }))
          : undefined;
    const preservedSnapPoints = isResizable
      ? (computeSyncedPipeSnapPoints(
          { lengthM: resolvedLengthM, snapPoints: basePreservedSnapPoints },
          def,
          scaleCtx,
          blockMetadata
        ) ?? basePreservedSnapPoints)
      : basePreservedSnapPoints;

    const id = `el_${s.nextId}`;
    const rawAngle = resolveInitialBlockAngle(def, blockMetadata, extra.angle);
    const resolvedDefaultText =
      metaDefaults?.defaultText !== undefined ? metaDefaults.defaultText : def?.defaultText || '';
    const resolvedShowLabel =
      extra.showLabel !== undefined
        ? extra.showLabel
        : defId === 'draw_text'
          ? true
          : metaDefaults?.defaultShowLabel ?? def?.defaultShowLabel ?? false;
    const resolvedLabelOrientation =
      extra.labelOrientation !== undefined
        ? extra.labelOrientation
        : metaDefaults?.defaultLabelOrientation ?? def?.defaultLabelOrientation;
    const el: CanvasElement = {
      id,
      defId,
      x,
      y,
      angle: rawAngle,
      flipX: Boolean(extra.flipX),
      flipY: Boolean(extra.flipY),
      locked: Boolean(extra.locked),
      groupId: extra.groupId || null,
      material: isDrawMode ? '' : extra.material !== undefined ? extra.material : def?.material || '',
      diameter: isDrawMode ? '' : extra.diameter !== undefined ? extra.diameter : def?.diameter || '',
      lengthM: resolvedLengthM,
      omitDraw: extra.omitDraw !== undefined ? extra.omitDraw : Boolean(def?.defaultOmit),
      customText: isDrawMode
        ? def?.isDrawShape || defId === 'draw_text'
          ? extra.customText !== undefined
            ? extra.customText
            : resolvedDefaultText
          : resolvedDefaultText
        : extra.customText !== undefined
          ? extra.customText
          : resolvedDefaultText,
      isLabelManuallyEdited: Boolean(extra.isLabelManuallyEdited),
      // 圖塊區貼上圖塊後依圖塊預設顯示設定（預設隱藏，僅獨立文字工具 draw_text 預設顯示）
      showLabel: resolvedShowLabel,
      ...(resolvedLabelOrientation ? { labelOrientation: resolvedLabelOrientation } : {}),
      labelAngle: extra.labelAngle !== undefined ? extra.labelAngle : rawAngle,
      pipeLabelLength: isDrawMode ? undefined : extra.pipeLabelLength,
      x1: extra.x1,
      y1: extra.y1,
      x2: extra.x2,
      y2: extra.y2,
      cx: extra.cx,
      cy: extra.cy,
      w: extra.w,
      h: extra.h,
      r: extra.r,
      sides: extra.sides,
      points: extra.points,
      strokeColor:
        extra.strokeColor !== undefined
          ? extra.strokeColor
          : metaDefaults?.defaultColor ?? def?.defaultColor,
      strokeWidth:
        extra.strokeWidth !== undefined
          ? extra.strokeWidth
          : metaDefaults?.defaultStrokeWidth ?? def?.defaultStrokeWidth,
      strokeDash: extra.strokeDash,
      strokeDashArray: extra.strokeDashArray,
      fontSize:
        extra.fontSize !== undefined
          ? extra.fontSize
          : metaDefaults?.defaultFontSize ?? def?.defaultFontSize,
      fontFamily:
        extra.fontFamily !== undefined
          ? extra.fontFamily
          : metaDefaults?.defaultFontFamily ?? def?.defaultFontFamily,
      fontWeight:
        extra.fontWeight !== undefined
          ? extra.fontWeight
          : metaDefaults?.defaultFontWeight ?? def?.defaultFontWeight,
      ...(extra.textAlign !== undefined ? { textAlign: extra.textAlign } : {}),
      labelColor:
        extra.labelColor !== undefined
          ? extra.labelColor
          : metaDefaults?.defaultLabelColor ?? def?.defaultLabelColor,
      fillContours: extra.fillContours,
      fillPattern: extra.fillPattern,
      fillSpacing: extra.fillSpacing,
      fillOpacity: extra.fillOpacity,
      blockName: isDrawMode ? undefined : extra.blockName !== undefined ? extra.blockName : def?.name,
      partCode: isDrawMode ? undefined : extra.partCode !== undefined ? extra.partCode : def?.partCode || '',
      partCodePrefix: isDrawMode ? undefined : extra.partCodePrefix,
      partCodeSuffix: isDrawMode ? undefined : extra.partCodeSuffix,
      blockCategory: isDrawMode
        ? undefined
        : extra.blockCategory !== undefined
          ? extra.blockCategory
          : def?.category && def.category !== '_DRAW_'
            ? def.category
            : '',
      measureMode: isDrawMode
        ? undefined
        : extra.measureMode !== undefined
          ? extra.measureMode
          : isResizable
            ? 'METER'
            : def?.measureMode || 'UNIT',
      hasMaterialAttrs: isDrawMode ? false : extra.hasMaterialAttrs,
      installStatus: isDrawMode ? undefined : extra.installStatus,
      pipeFixedEnd: extra.pipeFixedEnd ?? 0,
      snapPoints: preservedSnapPoints,
      frameData:
        extra.frameData ||
        (def?.isFrame
          ? {
              zone: '711區',
              date: '115.11.29',
              permitNo: 'U151060173',
              dispatchNo: '第D301020479號',
              jobNo: '工 - 15 540344-1',
              address: '西屯路二段103-12號',
              contractor: '相互關懷',
            }
          : undefined),
    };

    if (s.workspaceMode === 'STAMP') {
      el.angle = resolveNearestSixWayAngleForElement(
        el,
        el.angle,
        customBlocks,
        blockMetadata,
        scaleCtx
      );
      if (extra.customText === undefined && !el.customText && !el.isLabelManuallyEdited) {
        const autoLabel = computeAutoLabelTextForElement(el, def, { blockMetadata });
        if (autoLabel) {
          el.customText = autoLabel;
        }
      }
    }

    // 確保初始 labelAngle 與線段方向完全平行
    el.labelAngle = getElementLabelPose(el, def).angleDeg;

    // 所有圖塊（含自訂圖塊）置入畫布皆保持為單一整體圖塊實例，
    // 僅以自製 connectionPoints 對接、不產生干擾端點，且可支援管段伸縮與拓撲連動；
    // 若需編輯內部幾何，仍可於浮動列手動點選「拆解／解除群組」。

    const nextElements = [...s.elements, el];
    let nextConnections = s.connections;
    if (initialConnection) {
      const edgeId = `conn_${initialConnection.targetElId}::${initialConnection.targetCpId}<->${id}::${initialConnection.sourceCpId}`;
      const seeded: BlockConnectionEdge[] = [
        ...s.connections,
        {
          id: edgeId,
          fromElId: initialConnection.targetElId,
          fromCpId: initialConnection.targetCpId,
          toElId: id,
          toCpId: initialConnection.sourceCpId,
        },
      ];
      nextConnections = reconcileConnections(
        nextElements,
        seeded,
        customBlocks,
        blockMetadata,
        scaleCtx,
        new Set([id])
      ).connections;
    }

    set({
      nextId: s.nextId + 1,
      elements: nextElements,
      connections: nextConnections,
      selectedIds: selectAfterAdd ? [id] : [],
      ...(selectAfterAdd ? { lastAnchoredBlockId: id } : {}),
      lastSnapChainSession: null,
      floatDetailsOpen: false,
    });
    return el;
  },

  replaceElements: (elements) => set({ elements }),

  updateElementById: (id, patch) =>
    set((s) => ({
      elements: s.elements.map((el) => (el.id === id ? applyAnchoredTextPatch(el, patch) : el)),
    })),

  updateSelectedProp: (key, value) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const id = s.selectedIds[0];
    set({
      elements: s.elements.map((el) =>
        el.id === id ? applyAnchoredTextPatch(el, { [key]: value } as Partial<CanvasElement>) : el
      ),
      renderVersion: s.renderVersion + 1,
    });
  },

  updateSelectedProps: (patch, recordHistory = false) => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const selSet = new Set(expandIdsWithGroups(s.elements, s.selectedIds));
    const hasEditable = s.elements.some((el) => {
      if (!selSet.has(el.id) || el.locked) return false;
      return !getDefById(el.defId)?.isFrame;
    });
    if (!hasEditable) return;
    if (recordHistory) s.pushHistory();
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const nextElements: CanvasElement[] = [];
    for (let idx = 0; idx < s.elements.length; idx += 1) {
      const el = s.elements[idx];
      if (!selSet.has(el.id) || el.locked || getDefById(el.defId)?.isFrame) {
        nextElements.push(el);
        continue;
      }
      let nextEl = applyAnchoredTextPatch(el, patch);
      if (
        patch.showLabel === true &&
        !nextEl.labelLeaderElbow &&
        !nextEl.labelLeaderText
      ) {
        const def = getDefById(nextEl.defId);
        if (isNonLinearLeaderElement(nextEl, def)) {
          const labelText = getElementLabelText(nextEl, def, scaleCtx);
          if (labelText) {
            const workingAll = [
              ...nextElements,
              nextEl,
              ...s.elements.slice(idx + 1),
            ];
            const ownerBounds = getElementWorldBounds(nextEl, scaleCtx);
            const obstacles = buildLeaderObstacles(workingAll, nextEl.id, scaleCtx);
            const autoOffsets = resolveAutoAvoidInitialLeaderOffsets(
              nextEl,
              labelText,
              ownerBounds,
              obstacles
            );
            nextEl = { ...nextEl, ...autoOffsets };
          }
        }
      }
      nextElements.push(nextEl);
    }
    set({
      elements: nextElements,
      renderVersion: s.renderVersion + 1,
    });
  },

  resizeSelectedDrawLine: (opts, recordHistory = true) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const id = s.selectedIds[0];
    const target = s.elements.find((el) => el.id === id);
    if (!target || target.locked || target.defId !== 'draw_line') return;
    if (recordHistory) s.pushHistory();
    const patch = computeResizedDrawLinePatch(target, opts);
    const lenPx = Math.hypot(
      (patch.x2 ?? 0) - (patch.x1 ?? 0),
      (patch.y2 ?? 0) - (patch.y1 ?? 0)
    );
    const syncedLengthM = Math.max(
      0.01,
      Number(pxToMeters(lenPx, { scaleCm: s.scaleCm, scaleM: s.scaleM }).toFixed(2))
    );
    set({
      elements: s.elements.map((el) =>
        el.id === id ? { ...el, ...patch, lengthM: syncedLengthM } : el
      ),
      renderVersion: s.renderVersion + 1,
    });
  },

  resizeSelectedDrawCurve: (opts, recordHistory = true) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const id = s.selectedIds[0];
    const target = s.elements.find((el) => el.id === id);
    if (!target || target.locked || target.defId !== 'draw_curve') return;
    if (recordHistory) s.pushHistory();
    const patch = computeResizedDrawCurvePatch(target, opts, {
      scaleCm: s.scaleCm,
      scaleM: s.scaleM,
    });
    set({
      elements: s.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
      renderVersion: s.renderVersion + 1,
    });
  },

  setSelectedColor: (color, recordHistory = true) => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const selSet = new Set(expandIdsWithGroups(s.elements, s.selectedIds));
    const hasEditable = s.elements.some((el) => {
      if (!selSet.has(el.id) || el.locked) return false;
      return !getDefById(el.defId)?.isFrame;
    });
    if (!hasEditable) return;
    if (recordHistory) s.pushHistory();
    const role = color ? classifyHexColor(color) : null;
    set({
      elements: s.elements.map((el) => {
        if (!selSet.has(el.id) || el.locked) return el;
        if (getDefById(el.defId)?.isFrame) return el;
        if (s.workspaceMode === 'DRAW' || el.defId === 'draw_fill_region') {
          return {
            ...el,
            strokeColor: color,
            hasMaterialAttrs: false,
            installStatus: undefined,
          };
        }
        // 貼圖區紅藍切換時同步更新 installStatus，並完整保留已填寫的全部 6 項物料屬性
        const nextStatus =
          role === 'NEW' ? 'NEW' : role === 'EXISTING' ? 'EXISTING' : el.installStatus;
        return { ...el, strokeColor: color, installStatus: nextStatus };
      }),
      renderVersion: s.renderVersion + 1,
    });
  },

  setSelectedInstallStatus: (status, recordHistory = true) => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const selSet = new Set(expandIdsWithGroups(s.elements, s.selectedIds));
    const hasEditable = s.elements.some((el) => {
      if (!selSet.has(el.id) || el.locked) return false;
      return !getDefById(el.defId)?.isFrame;
    });
    if (!hasEditable) return;
    if (recordHistory) s.pushHistory();
    const nextColor = status === 'EXISTING' ? ELEMENT_COLOR_EXISTING : ELEMENT_COLOR_NEW;
    set({
      elements: s.elements.map((el) => {
        if (!selSet.has(el.id) || el.locked) return el;
        if (getDefById(el.defId)?.isFrame) return el;
        // 紅（新設）↔ 藍（既設）切換：僅切換顏色與狀態，絕不清空任何 6 項物料屬性
        return {
          ...el,
          strokeColor: nextColor,
          installStatus: status,
        };
      }),
      renderVersion: s.renderVersion + 1,
    });
  },

  setSelectedExcludeFromBom: (exclude, recordHistory = true) => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const selSet = new Set(expandIdsWithGroups(s.elements, s.selectedIds));
    const hasEditable = s.elements.some((el) => {
      if (!selSet.has(el.id) || el.locked) return false;
      return !getDefById(el.defId)?.isFrame;
    });
    if (!hasEditable) return;
    if (recordHistory) s.pushHistory();
    const nextColor = exclude ? ELEMENT_COLOR_EXISTING : ELEMENT_COLOR_NEW;
    const nextStatus: 'NEW' | 'EXISTING' = exclude ? 'EXISTING' : 'NEW';
    set({
      elements: s.elements.map((el) => {
        if (!selSet.has(el.id) || el.locked) return el;
        if (getDefById(el.defId)?.isFrame) return el;
        // 轉為不計入 BOM 零件時，保留全部 6 項物料屬性並將物件切為既設藍（恢復計入時切回新設紅）；
        // 若文字尚未獨立指定顏色，先鎖定切換前的文字色，確保標註文字顏色不隨之改變
        const preservedLabelColor =
          el.labelColor && el.labelColor.trim() ? el.labelColor : getElementLabelColor(el);
        return {
          ...el,
          excludeFromBom: exclude,
          strokeColor: nextColor,
          labelColor: preservedLabelColor,
          installStatus: nextStatus,
        };
      }),
      renderVersion: s.renderVersion + 1,
    });
  },

  updateSelectedFrameField: (field, value) => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const id = s.selectedIds[0];
    set({
      elements: s.elements.map((el) => {
        if (el.id !== id) return el;
        const fd: FrameData = el.frameData || {
          zone: '',
          date: '',
          permitNo: '',
          dispatchNo: '',
          jobNo: '',
          address: '',
          contractor: '',
        };
        return { ...el, frameData: { ...fd, [field]: value } };
      }),
    });
  },

  toggleSelectedLabelVisibility: () => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    s.pushHistory();
    const id = s.selectedIds[0];
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    set({
      elements: s.elements.map((el) => {
        if (el.id !== id) return el;
        const nextShow = el.showLabel !== true;
        if (nextShow && !el.labelLeaderElbow && !el.labelLeaderText) {
          const def = getDefById(el.defId);
          if (isNonLinearLeaderElement(el, def)) {
            const labelText = getElementLabelText({ ...el, showLabel: true }, def, scaleCtx);
            if (labelText) {
              const ownerBounds = getElementWorldBounds(el, scaleCtx);
              const obstacles = buildLeaderObstacles(s.elements, el.id, scaleCtx);
              const autoOffsets = resolveAutoAvoidInitialLeaderOffsets(
                el,
                labelText,
                ownerBounds,
                obstacles
              );
              return { ...el, showLabel: true, ...autoOffsets };
            }
          }
        }
        return { ...el, showLabel: nextShow };
      }),
    });
  },

  alignSelectedLabelToBlock: () => {
    const s = get();
    if (s.selectedIds.length !== 1) return;
    const id = s.selectedIds[0];
    set({
      elements: s.elements.map((el) => (el.id === id ? { ...el, labelAngle: el.angle || 0 } : el)),
    });
  },

  alignSelectedElements: (action, customBlocks = [], blockMetadata = {}) => {
    const s = get();
    if (s.selectedIds.length < 2) return 0;
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const offsets = computeElementAlignmentOffsets(
      s.elements,
      s.selectedIds,
      action,
      scaleCtx,
      customBlocks,
      blockMetadata
    );
    if (offsets.size === 0) return 0;

    s.pushHistory();
    const nextElements = s.elements.map((el) => {
      const delta = offsets.get(el.id);
      if (!delta) return el;
      return {
        ...el,
        x: Math.round((el.x + delta.dx) * 1000) / 1000,
        y: Math.round((el.y + delta.dy) * 1000) / 1000,
      };
    });

    const movedIds = new Set(offsets.keys());
    const nextConnections =
      s.workspaceMode === 'STAMP' && s.connections.length > 0
        ? reconcileConnections(
            nextElements,
            s.connections,
            customBlocks,
            blockMetadata,
            scaleCtx,
            movedIds
          ).connections
        : s.connections;

    set({
      elements: nextElements,
      connections: nextConnections,
      lastSnapChainSession: null,
      renderVersion: s.renderVersion + 1,
    });
    return offsets.size;
  },

  toggleLockSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return false;
    s.pushHistory();
    const selSet = new Set(s.selectedIds);
    const selEls = s.elements.filter((el) => selSet.has(el.id));
    const allLocked = selEls.every((el) => el.locked);
    const nextLocked = !allLocked;
    set({
      elements: s.elements.map((el) => (selSet.has(el.id) ? { ...el, locked: nextLocked } : el)),
    });
    return nextLocked;
  },

  toggleRotationLockSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return false;
    s.pushHistory();
    const selSet = new Set(s.selectedIds);
    const selEls = s.elements.filter((el) => selSet.has(el.id));
    const allRotLocked = selEls.every((el) => Boolean(el.rotationLocked));
    const nextRotLocked = !allRotLocked;
    set({
      elements: s.elements.map((el) =>
        selSet.has(el.id) ? { ...el, rotationLocked: nextRotLocked } : el
      ),
    });
    return nextRotLocked;
  },

  toggleStretchUnlockSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return false;
    s.pushHistory();
    const selSet = new Set(s.selectedIds);
    const selEls = s.elements.filter((el) => selSet.has(el.id));
    const allUnlocked = selEls.every((el) => Boolean(el.stretchUnlocked));
    const nextUnlocked = !allUnlocked;
    set({
      elements: s.elements.map((el) =>
        selSet.has(el.id) ? { ...el, stretchUnlocked: nextUnlocked } : el
      ),
    });
    return nextUnlocked;
  },

  duplicateSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    s.pushHistory();
    const selSet = new Set(s.selectedIds);
    const selEls = s.elements.filter((el) => selSet.has(el.id));
    let nid = s.nextId;
    let ngid = s.nextGroupId;
    const groupMap = new Map<string, string>();
    const copies: CanvasElement[] = selEls.map((src) => {
      const cloned = JSON.parse(JSON.stringify(src)) as CanvasElement;
      cloned.id = `el_${nid++}`;
      cloned.x += 24;
      cloned.y += 24;
      cloned.locked = false;
      if (cloned.groupId) {
        if (!groupMap.has(cloned.groupId)) {
          groupMap.set(cloned.groupId, `grp_${ngid++}`);
        }
        cloned.groupId = groupMap.get(cloned.groupId)!;
      }
      return cloned;
    });
    set({
      nextId: nid,
      nextGroupId: ngid,
      elements: [...s.elements, ...copies],
      selectedIds: copies.map((c) => c.id),
    });
  },

  deleteSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const selSet = new Set(s.selectedIds);
    const deletableIds = new Set(
      s.elements.filter((el) => selSet.has(el.id) && !el.locked).map((el) => el.id)
    );
    if (deletableIds.size === 0) return;
    s.pushHistory();
    set({
      elements: s.elements.filter((el) => !deletableIds.has(el.id)),
      connections: s.connections.filter(
        (c) => !deletableIds.has(c.fromElId) && !deletableIds.has(c.toElId)
      ),
      selectedIds: s.selectedIds.filter((id) => !deletableIds.has(id)),
      floatDetailsOpen: false,
    });
  },

  deleteElementById: (id) => {
    const s = get();
    const target = s.elements.find((el) => el.id === id);
    if (!target || target.locked) return;
    s.pushHistory();
    set({
      elements: s.elements.filter((el) => el.id !== id),
      connections: s.connections.filter((c) => c.fromElId !== id && c.toElId !== id),
      selectedIds: s.selectedIds.filter((sid) => sid !== id),
    });
  },

  eraseDrawAtCapsule: (
    capA,
    capB,
    worldRadius,
    pushHistoryBefore = true,
    customBlocks = [],
    blockMetadata = {}
  ) => {
    const s = get();
    if (s.workspaceMode !== 'DRAW' || s.elements.length === 0) return false;
    let nextId = s.nextId;
    const allocId = () => `el_${nextId++}`;
    const res = eraseElementsWithCapsule(
      s.elements,
      capA,
      capB,
      worldRadius,
      { scaleCm: s.scaleCm, scaleM: s.scaleM },
      allocId,
      {
        customBlocks,
        blockMetadata,
        eraseBlocks: true,
      }
    );
    if (!res.changed) return false;
    if (pushHistoryBefore) s.pushHistory();
    const removedSet = new Set(res.removedIds);
    const nextSelectedIds =
      removedSet.size > 0
        ? s.selectedIds.filter((sid) => !removedSet.has(sid))
        : s.selectedIds;
    set({
      elements: res.elements,
      connections:
        removedSet.size > 0
          ? s.connections.filter((c) => !removedSet.has(c.fromElId) && !removedSet.has(c.toElId))
          : s.connections,
      nextId,
      selectedIds: nextSelectedIds,
      ...(nextSelectedIds.length === 0 ? { floatDetailsOpen: false } : {}),
    });
    return true;
  },

  cutDrawElementsByLine: (cutA, cutB) => {
    const s = get();
    if (s.workspaceMode !== 'DRAW' || s.elements.length === 0) {
      return { changed: false, cutCount: 0, splitElementCount: 0 };
    }
    let nextId = s.nextId;
    const allocId = () => `el_${nextId++}`;
    const res = cutElementsWithLine(
      s.elements,
      cutA,
      cutB,
      { scaleCm: s.scaleCm, scaleM: s.scaleM },
      allocId
    );
    if (!res.changed) {
      return { changed: false, cutCount: 0, splitElementCount: 0 };
    }
    s.pushHistory();
    set({
      elements: res.elements,
      nextId,
      selectedIds: [],
      floatDetailsOpen: false,
    });
    return {
      changed: true,
      cutCount: res.cutCount,
      splitElementCount: res.splitElementCount,
    };
  },

  cutDrawElementsAtPoint: (pt, tolerancePx) => {
    const s = get();
    if (s.workspaceMode !== 'DRAW' || s.elements.length === 0) {
      return { changed: false, cutCount: 0, splitElementCount: 0 };
    }
    let nextId = s.nextId;
    const allocId = () => `el_${nextId++}`;
    const res = cutElementsAtPoint(
      s.elements,
      pt,
      tolerancePx,
      { scaleCm: s.scaleCm, scaleM: s.scaleM },
      allocId
    );
    if (!res.changed) {
      return { changed: false, cutCount: 0, splitElementCount: 0 };
    }
    s.pushHistory();
    set({
      elements: res.elements,
      nextId,
      selectedIds: [],
      floatDetailsOpen: false,
    });
    return {
      changed: true,
      cutCount: res.cutCount,
      splitElementCount: res.splitElementCount,
    };
  },

  mirrorSelected: (axis, customBlocks = [], blockMetadata = {}) => {
    const s = get();
    const selSet = new Set(s.selectedIds);
    const movable = s.elements.filter((el) => selSet.has(el.id) && !el.locked);
    if (movable.length === 0) return;
    s.pushHistory();

    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const movableIds = new Set(movable.map((m) => m.id));
    const isStamp = s.workspaceMode === 'STAMP';

    let nextElements: CanvasElement[];
    if (movable.length === 1) {
      const target = movable[0];
      const pivot = findTransformPivotForElement(
        target,
        s.connections,
        customBlocks,
        blockMetadata,
        scaleCtx
      );
      const nextPose =
        axis === 'X'
          ? {
              angle: target.angle ? -target.angle : 0,
              flipX: !target.flipX,
              flipY: target.flipY,
            }
          : {
              angle: target.angle ? -target.angle : 0,
              flipX: target.flipX,
              flipY: !target.flipY,
            };
      if (isStamp) {
        nextPose.angle = resolveNearestSixWayAngleForElement(
          { ...target, ...nextPose },
          nextPose.angle,
          customBlocks,
          blockMetadata,
          scaleCtx
        );
      }
      const transformed = applyElementTransformWithPivot(
        target,
        nextPose,
        pivot,
        customBlocks,
        blockMetadata,
        scaleCtx
      );
      nextElements = s.elements.map((el) => (el.id === target.id ? transformed : el));
    } else {
      const union = getUnionBounds(movable, scaleCtx, customBlocks, blockMetadata);
      const cx = union ? (union.minX + union.maxX) / 2 : movable[0].x;
      const cy = union ? (union.minY + union.maxY) / 2 : movable[0].y;
      nextElements = s.elements.map((el) => {
        if (!movableIds.has(el.id)) return el;
        const next = { ...el };
        if (axis === 'X') {
          next.x = cx - (el.x - cx);
          next.flipX = !el.flipX;
          if (el.angle) next.angle = -el.angle;
        } else {
          next.y = cy - (el.y - cy);
          next.flipY = !el.flipY;
          if (el.angle) next.angle = -el.angle;
        }
        if (isStamp) {
          next.angle = resolveNearestSixWayAngleForElement(
            next,
            next.angle || 0,
            customBlocks,
            blockMetadata,
            scaleCtx
          );
        }
        next.labelAngle = getElementLabelPose(next, getDefById(next.defId, customBlocks)).angleDeg;
        return next;
      });
    }

    const bakedElements = nextElements.map((el) =>
      movableIds.has(el.id)
        ? bakeElementGeometry(el, scaleCtx, customBlocks, blockMetadata)
        : el
    );

    const reconciled = reconcileConnections(
      bakedElements,
      s.connections,
      customBlocks,
      blockMetadata,
      scaleCtx,
      movableIds,
      2.5,
      isStamp
    );
    set({
      elements: bakedElements,
      connections: reconciled.connections,
      lastAnchoredBlockId: movable[movable.length - 1].id,
      lastSnapChainSession: null,
    });
  },

  rotateSelected: (deltaDeg, customBlocks = [], blockMetadata = {}, recordHistory = true) => {
    const s = get();
    const selSet = new Set(s.selectedIds);
    const movable = s.elements.filter((el) => selSet.has(el.id) && !el.locked && !el.rotationLocked);
    if (movable.length === 0) return;
    if (recordHistory) {
      s.pushHistory();
    }

    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const movableIds = new Set(movable.map((m) => m.id));
    const isStamp = s.workspaceMode === 'STAMP';

    let nextElements: CanvasElement[];
    if (movable.length === 1) {
      const target = movable[0];
      const pivot = findTransformPivotForElement(
        target,
        s.connections,
        customBlocks,
        blockMetadata,
        scaleCtx
      );
      const desiredAngle = (target.angle || 0) + deltaDeg;
      const nextAngle = isStamp
        ? resolveNearestSixWayAngleForElement(
            target,
            desiredAngle,
            customBlocks,
            blockMetadata,
            scaleCtx
          )
        : desiredAngle;
      const transformed = applyElementTransformWithPivot(
        target,
        {
          angle: nextAngle,
          flipX: target.flipX,
          flipY: target.flipY,
        },
        pivot,
        customBlocks,
        blockMetadata,
        scaleCtx
      );
      nextElements = s.elements.map((el) => (el.id === target.id ? transformed : el));
    } else {
      const union = getUnionBounds(movable, scaleCtx, customBlocks, blockMetadata);
      const cx = union ? (union.minX + union.maxX) / 2 : movable[0].x;
      const cy = union ? (union.minY + union.maxY) / 2 : movable[0].y;
      const rad = (deltaDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      nextElements = s.elements.map((el) => {
        if (!movableIds.has(el.id)) return el;
        const next = { ...el };
        const rx = el.x - cx;
        const ry = el.y - cy;
        next.x = cx + rx * cos - ry * sin;
        next.y = cy + rx * sin + ry * cos;
        let nextAngle = ((el.angle || 0) + deltaDeg) % 360;
        if (nextAngle > 180) nextAngle -= 360;
        if (nextAngle <= -180) nextAngle += 360;
        if (Math.abs(nextAngle) < 0.001) nextAngle = 0;
        next.angle = isStamp
          ? resolveNearestSixWayAngleForElement(
              next,
              nextAngle,
              customBlocks,
              blockMetadata,
              scaleCtx
            )
          : Number(nextAngle.toFixed(2));
        next.labelAngle = getElementLabelPose(next, getDefById(next.defId, customBlocks)).angleDeg;
        return next;
      });
    }

    const bakedElements = nextElements.map((el) =>
      movableIds.has(el.id)
        ? bakeElementGeometry(el, scaleCtx, customBlocks, blockMetadata)
        : el
    );

    const reconciled = reconcileConnections(
      bakedElements,
      s.connections,
      customBlocks,
      blockMetadata,
      scaleCtx,
      movableIds,
      2.5,
      isStamp
    );
    set({
      elements: bakedElements,
      connections: reconciled.connections,
      lastAnchoredBlockId: movable[movable.length - 1].id,
      lastSnapChainSession: null,
    });
  },

  rotateSelectedByDirection: (direction, customBlocks = [], blockMetadata = {}) => {
    const s = get();
    const selSet = new Set(s.selectedIds);
    const movable = s.elements.filter((el) => selSet.has(el.id) && !el.locked && !el.rotationLocked);
    if (movable.length === 0) return;
    const isStamp = s.workspaceMode === 'STAMP';

    // 繪圖區一律自由步進旋轉（SVG +Y 向下：順時針 +15°、逆時針 -15°）；貼圖區才使用三向鎖定
    if (!isStamp) {
      const stepDeg = direction === 'cw' ? FREE_ROTATION_STEP_DEG : -FREE_ROTATION_STEP_DEG;
      s.rotateSelected(stepDeg, customBlocks, blockMetadata);
      return;
    }

    // 貼圖區或開啟三向角度鎖定：貼圖區一律依各圖塊 6 向導引線合法角度循環切換
    if (movable.length === 1) {
      s.pushHistory();
      const target = movable[0];
      const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
      const pivot = findTransformPivotForElement(
        target,
        s.connections,
        customBlocks,
        blockMetadata,
        scaleCtx
      );
      const nextAngle = isStamp
        ? resolveNearestSixWayAngleForElement(
            target,
            target.angle || 0,
            customBlocks,
            blockMetadata,
            scaleCtx,
            direction
          )
        : getNextIsometricAngle(target.angle || 0, direction);
      const transformed = applyElementTransformWithPivot(
        target,
        {
          angle: nextAngle,
          flipX: target.flipX,
          flipY: target.flipY,
        },
        pivot,
        customBlocks,
        blockMetadata,
        scaleCtx
      );
      const baked = bakeElementGeometry(transformed, scaleCtx, customBlocks, blockMetadata);
      const nextElements = s.elements.map((el) => (el.id === target.id ? baked : el));
      const reconciled = reconcileConnections(
        nextElements,
        s.connections,
        customBlocks,
        blockMetadata,
        scaleCtx,
        new Set([target.id]),
        2.5,
        isStamp
      );
      set({
        elements: nextElements,
        connections: reconciled.connections,
        lastAnchoredBlockId: target.id,
        lastSnapChainSession: null,
      });
      return;
    }

    // 多選時依領頭物件與方向計算有號角度差（順時針恆正、逆時針恆負），整體繞聯集中心旋轉
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const leadAngle = movable[0].angle || 0;
    const nextAngle = isStamp
      ? resolveNearestSixWayAngleForElement(
          movable[0],
          leadAngle,
          customBlocks,
          blockMetadata,
          scaleCtx,
          direction
        )
      : getNextIsometricAngle(leadAngle, direction);
    const deltaDeg = computeDirectionalDeltaDeg(leadAngle, nextAngle, direction);
    s.rotateSelected(deltaDeg, customBlocks, blockMetadata);
  },

  rotateSelectedTriAxis: (customBlocks = [], blockMetadata = {}) => {
    get().rotateSelectedByDirection('cw', customBlocks, blockMetadata);
  },

  reconcileElementConnections: (movedIds, customBlocks = [], blockMetadata = {}) => {
    const s = get();
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const res = reconcileConnections(
      s.elements,
      s.connections,
      customBlocks,
      blockMetadata,
      scaleCtx,
      movedIds ? new Set(movedIds) : undefined,
      2.5,
      s.workspaceMode === 'STAMP'
    );
    const nextAnchor =
      movedIds && movedIds.length > 0
        ? movedIds[movedIds.length - 1]
        : s.selectedIds.length > 0
          ? s.selectedIds[s.selectedIds.length - 1]
          : s.lastAnchoredBlockId;
    if (
      res.addedCount > 0 ||
      res.removedCount > 0 ||
      res.connections.length !== s.connections.length ||
      nextAnchor !== s.lastAnchoredBlockId ||
      (movedIds && movedIds.length > 0 && s.lastSnapChainSession !== null)
    ) {
      set({
        connections: res.connections,
        lastAnchoredBlockId: nextAnchor,
        ...(movedIds && movedIds.length > 0 ? { lastSnapChainSession: null } : {}),
      });
    }
    return { addedCount: res.addedCount, removedCount: res.removedCount };
  },

  resizePipeElementWithTopology: (
    elId,
    newLengthM,
    options = {},
    customBlocks = [],
    blockMetadata = {}
  ) => {
    const s = get();
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const result = computePipeResizeWithTopology(
      elId,
      newLengthM,
      {
        forcedFixedEnd: options.forcedFixedEnd,
        newAngleDeg: options.newAngleDeg,
      },
      s.elements,
      s.connections,
      customBlocks,
      blockMetadata,
      scaleCtx
    );
    if (!result.ok) {
      return result;
    }
    if (options.recordHistory !== false) {
      s.pushHistory();
    }
    set({
      elements: result.elements,
      connections: result.connections ?? s.connections,
      lastAnchoredBlockId: elId,
    });
    return result;
  },

  togglePipeFixedEnd: (elId) => {
    const s = get();
    set({
      elements: s.elements.map((el) =>
        el.id === elId ? { ...el, pipeFixedEnd: el.pipeFixedEnd === 1 ? 0 : 1 } : el
      ),
    });
  },

  nudgeSelected: (dxPx, dyPx, recordHistory = true) => {
    const s = get();
    const selSet = new Set(s.selectedIds);
    const hasMovable = s.elements.some((el) => selSet.has(el.id) && !el.locked);
    if (!hasMovable) return;
    if (recordHistory) s.pushHistory();
    set({
      elements: s.elements.map((el) =>
        selSet.has(el.id) && !el.locked ? { ...el, x: el.x + dxPx, y: el.y + dyPx } : el
      ),
    });
  },

  scaleSelectedElements: (
    mode,
    value,
    customBlocks = [],
    blockMetadata = {},
    recordHistory = true
  ) => {
    const s = get();
    const scaleCtx: ScaleContext = { scaleCm: s.scaleCm, scaleM: s.scaleM };
    const res = computeScaledElements(
      s.elements,
      s.selectedIds,
      mode,
      value,
      scaleCtx,
      customBlocks,
      blockMetadata,
      s.workspaceMode === 'DRAW'
    );
    if (!res.changed) {
      return { changed: false, leadScalePercent: res.leadScalePercent };
    }
    if (recordHistory) {
      s.commitWheelScaleSnapshot(customBlocks, blockMetadata);
      s.pushHistory();
      const selSet = new Set(s.selectedIds);
      const bakedElements = res.elements.map((el) =>
        selSet.has(el.id) && !el.locked
          ? bakeElementGeometry(el, scaleCtx, customBlocks, blockMetadata)
          : el
      );
      set({ elements: bakedElements, renderVersion: s.renderVersion + 1 });
      return { changed: true, leadScalePercent: 100 };
    }
    set({ elements: res.elements, renderVersion: s.renderVersion + 1 });
    return { changed: true, leadScalePercent: res.leadScalePercent };
  },

  clearAllElements: () => {
    const s = get();
    if (s.elements.length === 0) return;
    s.pushHistory();
    set({
      elements: [],
      connections: [],
      selectedIds: [],
      floatDetailsOpen: false,
      transformPreview: null,
    });
  },
}));

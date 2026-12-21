import {
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  clampFillOpacity,
  clampFillSpacing,
  DASH_PATTERN_PRESETS,
  ELEMENT_COLOR_EXISTING,
  ELEMENT_COLOR_NEW,
  ELEMENT_COLOR_PRESETS,
  FILL_HATCH_STROKE_WIDTH,
  FILL_OPACITY_DEFAULT,
  FILL_PATTERN_OPTIONS,
  FILL_SPACING_DEFAULT,
  FILL_SPACING_MAX,
  FILL_SPACING_MIN,
  FILL_SPACING_PRESETS,
  formatDashLengthGap,
  normalizeFillPattern,
  parseDashLengthGap,
  PX_PER_CM,
  resolveTextFontFamily,
  sanitizeStrokeDashArray,
  STROKE_WIDTH_OPTIONS,
  TEXT_FONT_OPTIONS,
  TEXT_FONT_WEIGHT_OPTIONS,
} from '../../constants/canvas';
import { getBlockSvgContent, getDefById } from '../../data/blocks';
import { FillPatternIcon } from '../common/FillPatternIcon';
import {
  FavoriteColorQueue,
  useCommittedColorPicker,
} from '../common/FavoriteColorQueue';
import {
  isBlockResizablePipe,
  resolvePipeAnchorWithCoincidence,
} from '../../engine/connectionTopology';
import {
  extractVisibleSvgColors,
  getColorRoleFromColors,
  getColorRoleMeta,
  getUniformHexFromColors,
} from '../../engine/elementColor';
import {
  chooseFloatingBarPlacement,
  chooseFloatingDrawerPlacement,
  clampFloatingDrawerPos,
  type FloatingBarSide,
  type ScreenBox,
} from '../../engine/floatingDodge';
import {
  computeAutoLabelTextForElement,
  extractPipeLengthTokenFromLabel,
  formatBlockAutoLabelText,
  formatPipeLabelPrefix,
  getDrawCurveMetrics,
  getDrawLineMetrics,
  getElementLabelColor,
  getElementScale,
  getUnionBounds,
  normalizePipeLengthNumber,
  resolveBlockAutoLabelCategory,
  resolveCategoryLabelForAutoText,
  resolvePipeMaterialCode,
  type LineResizeAnchor,
} from '../../engine/geometry';
import {
  combinePartCode,
  COMMON_SPEC_PRESETS,
  composeSpecFromDiameterParts,
  derivePartCodeSuffixFromSpec,
  getCatalogEntriesForPrefix,
  isSpecQuickPickTokenDisabled,
  isValidPartCodeSuffix,
  isValidSpecDiameterOrder,
  lookupSpecBySuffix,
  lookupSuffixBySpec,
  mergePartCodeSuffixParts,
  normalizePartCodeSegment,
  normalizeSpecKey,
  parseSpecDiameterParts,
  resolveElementMaterialState,
  resolvePartCodeSuffixSegmentInput,
  sanitizeSpecDiameterPartInput,
  splitPartCodeSuffixParts,
} from '../../engine/materialCatalog';
import {
  computePolygonSideLengthPatch,
  computePolygonSidesPatch,
  getPolygonElementDimensions,
  getPolygonShapeLabel,
  getPolygonSideLengthPx,
  MAX_POLYGON_SIDES,
  MIN_POLYGON_SIDES,
} from '../../engine/polygon';
import {
  formatMetersInUnit,
  formatMetersWithUnit,
  getDimensionUnitLabel,
  getMinLengthForUnit,
  getStepForUnit,
  MAX_PIPE_LENGTH_M,
  metersToPx,
  metersToUnitValue,
  MIN_PIPE_LENGTH_M,
  pxToMeters,
  unitValueToMeters,
} from '../../engine/scale';
import { countAlignableUnits, type ObjectAlignAction } from '../../engine/alignment';
import { normalizeTextAlign } from '../../engine/textMetrics';
import { worldToContainerPoint } from '../../engine/viewport';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { BlockMeasureMode } from '../../types/block';
import type { Point, TextAlignMode } from '../../types/element';
import type { DrawTool } from '../../types/interaction';
import { learnSnapCorrectionIfEligible } from '../../utils/snapPreferenceLearning';

const OBJECT_ALIGN_LABELS: Record<ObjectAlignAction, string> = {
  left: '靠左對齊',
  centerX: '水平置中對齊',
  right: '靠右對齊',
  top: '靠上對齊',
  centerY: '垂直置中對齊',
  bottom: '靠下對齊',
  distributeH: '水平均分',
  distributeV: '垂直均分',
};

const TEXT_ALIGN_OPTIONS: Array<{ id: TextAlignMode; label: string }> = [
  { id: 'left', label: '靠左' },
  { id: 'center', label: '置中' },
  { id: 'right', label: '靠右' },
];

function AlignActionIcon({ action, className = 'w-4 h-4' }: { action: ObjectAlignAction; className?: string }) {
  switch (action) {
    case 'left':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="3" x2="4" y2="21" />
          <rect x="8" y="5.5" width="12" height="4.5" rx="1" />
          <rect x="8" y="14" width="8" height="4.5" rx="1" />
        </svg>
      );
    case 'centerX':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="12" y1="3" x2="12" y2="21" />
          <rect x="5" y="5.5" width="14" height="4.5" rx="1" fill="white" />
          <rect x="7.5" y="14" width="9" height="4.5" rx="1" fill="white" />
        </svg>
      );
    case 'right':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="20" y1="3" x2="20" y2="21" />
          <rect x="4" y="5.5" width="12" height="4.5" rx="1" />
          <rect x="8" y="14" width="8" height="4.5" rx="1" />
        </svg>
      );
    case 'top':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="3" y1="4" x2="21" y2="4" />
          <rect x="5.5" y="8" width="4.5" height="12" rx="1" />
          <rect x="14" y="8" width="4.5" height="8" rx="1" />
        </svg>
      );
    case 'centerY':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="3" y1="12" x2="21" y2="12" />
          <rect x="5.5" y="5" width="4.5" height="14" rx="1" fill="white" />
          <rect x="14" y="7.5" width="4.5" height="9" rx="1" fill="white" />
        </svg>
      );
    case 'bottom':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="3" y1="20" x2="21" y2="20" />
          <rect x="5.5" y="4" width="4.5" height="12" rx="1" />
          <rect x="14" y="8" width="4.5" height="8" rx="1" />
        </svg>
      );
    case 'distributeH':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="4" x2="4" y2="20" />
          <line x1="20" y1="4" x2="20" y2="20" />
          <rect x="9.5" y="6.5" width="5" height="11" rx="1" />
        </svg>
      );
    case 'distributeV':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="4" x2="20" y2="4" />
          <line x1="4" y1="20" x2="20" y2="20" />
          <rect x="6.5" y="9.5" width="11" height="5" rx="1" />
        </svg>
      );
  }
}

function TextAlignIcon({ mode, className = 'w-3.5 h-3.5' }: { mode: TextAlignMode; className?: string }) {
  if (mode === 'left') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <line x1="4" y1="6" x2="20" y2="6" />
        <line x1="4" y1="12" x2="14" y2="12" />
        <line x1="4" y1="18" x2="18" y2="18" />
      </svg>
    );
  }
  if (mode === 'right') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <line x1="4" y1="6" x2="20" y2="6" />
        <line x1="10" y1="12" x2="20" y2="12" />
        <line x1="6" y1="18" x2="20" y2="18" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="7" y1="12" x2="17" y2="12" />
      <line x1="5" y1="18" x2="19" y2="18" />
    </svg>
  );
}

const OTHER_COLOR_SWATCHES = ELEMENT_COLOR_PRESETS.filter((p) => p.role === 'OTHER');
const BLOCK_FONT_SIZE_OPTIONS = [10, 12.5, 16, 20];

function isDrawingTool(tool: DrawTool): boolean {
  return (
    tool === 'LINE' ||
    tool === 'CURVE' ||
    tool === 'FREEHAND' ||
    tool === 'POLYGON' ||
    tool === 'RECT' ||
    tool === 'CIRCLE' ||
    tool === 'FILL' ||
    tool === 'TEXT'
  );
}

interface FloatingActionBarProps {
  containerSize: { width: number; height: number };
}

/**
 * 浮動功能列（依工作區自動切換「物件屬性區［繪圖區］」與「圖塊屬性區［貼圖區］」）：
 * - 主膠囊列：群組、複製、鎖定、刪除、左右鏡像、上下反轉、三向角度旋轉 (R)、快速變色、管段變更長度、詳細屬性
 * - 繪圖區 (DRAW)：物件屬性區（顏色、線寬、實線/虛線、文字/字級、管長）
 * - 貼圖區 (STAMP)：圖塊屬性區（名稱、編號、規格、顏色［改圖塊內物件顏色］、分類、M數/個體）
 */
export function FloatingActionBar({ containerSize }: FloatingActionBarProps) {
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const elements = useEditorStore((s) => s.elements);
  const connections = useEditorStore((s) => s.connections);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const zoom = useEditorStore((s) => s.zoom);
  const canvasAngle = useEditorStore((s) => s.canvasAngle);
  const activeTool = useEditorStore((s) => s.activeTool);
  const floatDetailsOpen = useEditorStore((s) => s.floatDetailsOpen);

  const toggleGroupSelected = useEditorStore((s) => s.toggleGroupSelected);
  const ungroupCustomBlock = useEditorStore((s) => s.ungroupCustomBlock);
  const areSelectedInSingleGroup = useEditorStore((s) => s.areSelectedInSingleGroup);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const toggleLockSelected = useEditorStore((s) => s.toggleLockSelected);
  const toggleRotationLockSelected = useEditorStore((s) => s.toggleRotationLockSelected);
  const toggleStretchUnlockSelected = useEditorStore((s) => s.toggleStretchUnlockSelected);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const mirrorSelected = useEditorStore((s) => s.mirrorSelected);
  const triAxisLock = useEditorStore((s) => s.triAxisLock);
  const toggleTriAxisLock = useEditorStore((s) => s.toggleTriAxisLock);
  const resizePipeElementWithTopology = useEditorStore((s) => s.resizePipeElementWithTopology);
  const togglePipeFixedEnd = useEditorStore((s) => s.togglePipeFixedEnd);
  const toggleFloatDetails = useEditorStore((s) => s.toggleFloatDetails);
  const setFloatDetailsOpen = useEditorStore((s) => s.setFloatDetailsOpen);
  const updateSelectedProps = useEditorStore((s) => s.updateSelectedProps);
  const updateElementById = useEditorStore((s) => s.updateElementById);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const resizeSelectedDrawLine = useEditorStore((s) => s.resizeSelectedDrawLine);
  const resizeSelectedDrawCurve = useEditorStore((s) => s.resizeSelectedDrawCurve);
  const setSelectedColor = useEditorStore((s) => s.setSelectedColor);
  const setSelectedExcludeFromBom = useEditorStore((s) => s.setSelectedExcludeFromBom);
  const updateSelectedFrameField = useEditorStore((s) => s.updateSelectedFrameField);
  const toggleSelectedLabelVisibility = useEditorStore((s) => s.toggleSelectedLabelVisibility);
  const alignSelectedElements = useEditorStore((s) => s.alignSelectedElements);
  const lastSnapChainSession = useEditorStore((s) => s.lastSnapChainSession);
  const cycleLastSnapChainCandidate = useEditorStore((s) => s.cycleLastSnapChainCandidate);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const specSuffixCatalog = useLibraryStore((s) => s.specSuffixCatalog);
  const recordSpecSuffixMapping = useLibraryStore((s) => s.recordSpecSuffixMapping);
  const showToast = useUiStore((s) => s.showToast);
  const isCanvasDraggingElement = useUiStore((s) => s.isCanvasDraggingElement);
  const defaultDimUnit = useEditorStore((s) => s.defaultDimUnit);
  const setDefaultDimUnit = useEditorStore((s) => s.setDefaultDimUnit);
  const defaultStrokeDashArray = useEditorStore((s) => s.strokeDashArray);

  const [dodgeSide, setDodgeSide] = useState<FloatingBarSide | null>(null);
  const [isHoldingDraw, setIsHoldingDraw] = useState(false);
  const [drawerSize, setDrawerSize] = useState<{ width: number; height: number }>({
    width: 320,
    height: 280,
  });
  const [manualDrawerPos, setManualDrawerPos] = useState<Point | null>(null);
  const [isDraggingDrawer, setIsDraggingDrawer] = useState(false);
  const [stampAttrTab, setStampAttrTab] = useState<'material' | 'object' | 'text'>('material');
  const [secondaryBarOpen, setSecondaryBarOpen] = useState(false);
  const [alignMenuOpen, setAlignMenuOpen] = useState(false);
  const [measuredBarSize, setMeasuredBarSize] = useState<{ width: number; height: number }>({
    width: 240,
    height: 46,
  });
  const [lineUnit, setLineUnit] = useState<'m' | 'cm' | 'mm'>(defaultDimUnit);

  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0) {
        setMeasuredBarSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [secondaryBarOpen, alignMenuOpen, selectedIds.length, lastSnapChainSession]);

  useEffect(() => {
    setLineUnit(defaultDimUnit);
  }, [defaultDimUnit]);
  const [lineAnchor, setLineAnchor] = useState<LineResizeAnchor>('start');
  const [lineLengthDraft, setLineLengthDraft] = useState('');
  const [lineAngleDraft, setLineAngleDraft] = useState('');
  const [curveChordDraft, setCurveChordDraft] = useState('');
  const [curveBendDraft, setCurveBendDraft] = useState('');
  const [polygonSidesDraft, setPolygonSidesDraft] = useState('');
  const [polygonSideDraft, setPolygonSideDraft] = useState('');
  const [rectWDraft, setRectWDraft] = useState('');
  const [rectHDraft, setRectHDraft] = useState('');
  const [circleRDraft, setCircleRDraft] = useState('');
  const [pipeLenDraft, setPipeLenDraft] = useState('');
  const [textSizeDraft, setTextSizeDraft] = useState('');
  const [customStrokeWidthDraft, setCustomStrokeWidthDraft] = useState('');
  const [blockFontSizeDraft, setBlockFontSizeDraft] = useState('');
  const [pipeLabelLenDraft, setPipeLabelLenDraft] = useState('');
  const [fillSpacingDraft, setFillSpacingDraft] = useState('');
  const [dashLenDraft, setDashLenDraft] = useState('');
  const [dashGapDraft, setDashGapDraft] = useState('');
  const [customTextDraft, setCustomTextDraft] = useState('');
  const [partCodeSuffixPart1Draft, setPartCodeSuffixPart1Draft] = useState('');
  const [partCodeSuffixPart2Draft, setPartCodeSuffixPart2Draft] = useState('');
  const [specPart1Draft, setSpecPart1Draft] = useState('');
  const [specPart2Draft, setSpecPart2Draft] = useState('');
  const [specCustomInputSegment, setSpecCustomInputSegment] = useState<1 | 2 | null>(null);
  const SPEC_CUSTOM_OPTION_VALUE = '__CUSTOM__';

  const barRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerHeaderRef = useRef<HTMLDivElement | null>(null);
  const drawerContentRef = useRef<HTMLDivElement | null>(null);
  const drawerPreferredSideRef = useRef<FloatingBarSide | null>(null);
  const drawerDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startLeft: number;
    startTop: number;
  } | null>(null);
  const cursorRef = useRef<Point | null>(null);
  const dodgeSideRef = useRef<FloatingBarSide | null>(null);
  const holdingDrawRef = useRef(false);
  const colorPickerPushedRef = useRef(false);
  const labelColorPickerPushedRef = useRef(false);
  const elementColorCommit = useCommittedColorPicker();
  const labelColorCommit = useCommittedColorPicker();
  const lineLengthFocusedRef = useRef(false);
  const lineAngleFocusedRef = useRef(false);
  const curveChordFocusedRef = useRef(false);
  const curveBendFocusedRef = useRef(false);
  const polygonSidesFocusedRef = useRef(false);
  const polygonSideFocusedRef = useRef(false);
  const rectWFocusedRef = useRef(false);
  const rectHFocusedRef = useRef(false);
  const circleRFocusedRef = useRef(false);
  const pipeLenFocusedRef = useRef(false);
  const textSizeFocusedRef = useRef(false);
  const customStrokeWidthFocusedRef = useRef(false);
  const blockFontSizeFocusedRef = useRef(false);
  const pipeLabelLenFocusedRef = useRef(false);
  const pipeLabelLenHistoryPushedRef = useRef(false);
  const fillSpacingFocusedRef = useRef(false);
  const fillOpacityPushedRef = useRef(false);
  const dashLenFocusedRef = useRef(false);
  const dashGapFocusedRef = useRef(false);
  const customTextFocusedRef = useRef(false);
  const customTextHistoryPushedRef = useRef(false);
  const partCodeSuffixFocusedRef = useRef(false);
  const suffixGroupRef = useRef<HTMLDivElement | null>(null);
  const suffixPart1Ref = useRef<HTMLInputElement | null>(null);
  const suffixPart2Ref = useRef<HTMLInputElement | null>(null);
  const skipSuffixSelectOnFocusRef = useRef(false);
  const specFocusedRef = useRef(false);
  const specGroupRef = useRef<HTMLDivElement | null>(null);
  const specPart1Ref = useRef<HTMLInputElement | null>(null);
  const specPart2Ref = useRef<HTMLInputElement | null>(null);
  const skipSpecSelectOnFocusRef = useRef(false);
  const specHistoryPushedOnFocusRef = useRef(false);
  const specInitialValueRef = useRef('');
  const specInitialSuffixRef = useRef('');
  dodgeSideRef.current = dodgeSide;

  const selectedKey = selectedIds.join(',');
  useEffect(() => {
    lineLengthFocusedRef.current = false;
    lineAngleFocusedRef.current = false;
    curveChordFocusedRef.current = false;
    curveBendFocusedRef.current = false;
    polygonSidesFocusedRef.current = false;
    polygonSideFocusedRef.current = false;
    rectWFocusedRef.current = false;
    rectHFocusedRef.current = false;
    circleRFocusedRef.current = false;
    pipeLenFocusedRef.current = false;
    textSizeFocusedRef.current = false;
    customStrokeWidthFocusedRef.current = false;
    blockFontSizeFocusedRef.current = false;
    pipeLabelLenFocusedRef.current = false;
    fillSpacingFocusedRef.current = false;
    fillOpacityPushedRef.current = false;
    dashLenFocusedRef.current = false;
    dashGapFocusedRef.current = false;
    customTextFocusedRef.current = false;
    partCodeSuffixFocusedRef.current = false;
    skipSuffixSelectOnFocusRef.current = false;
    specFocusedRef.current = false;
    skipSpecSelectOnFocusRef.current = false;
    specHistoryPushedOnFocusRef.current = false;
    specInitialValueRef.current = '';
    specInitialSuffixRef.current = '';
    setSpecCustomInputSegment(null);
    setSecondaryBarOpen(false);
    setAlignMenuOpen(false);
    setManualDrawerPos(null);
    setIsDraggingDrawer(false);
    drawerDragRef.current = null;
    drawerPreferredSideRef.current = null;
  }, [selectedKey, workspaceMode]);

  useEffect(() => {
    if (!secondaryBarOpen) {
      setAlignMenuOpen(false);
    }
  }, [secondaryBarOpen]);

  useEffect(() => {
    if (!floatDetailsOpen) {
      setManualDrawerPos(null);
      setIsDraggingDrawer(false);
      drawerDragRef.current = null;
      drawerPreferredSideRef.current = null;
      setStampAttrTab('material');
    }
  }, [floatDetailsOpen]);

  const selectedElements = useMemo(() => {
    const set = new Set(selectedIds);
    return elements.filter((el) => set.has(el.id));
  }, [elements, selectedIds]);

  const singleDrawLineEl =
    selectedElements.length === 1 && selectedElements[0].defId === 'draw_line'
      ? selectedElements[0]
      : null;

  const singleCurveEl =
    selectedElements.length === 1 && selectedElements[0].defId === 'draw_curve'
      ? selectedElements[0]
      : null;

  const singlePolygonEl =
    selectedElements.length === 1 &&
    (selectedElements[0].defId === 'draw_polygon' ||
      selectedElements[0].defId === 'draw_rect' ||
      selectedElements[0].defId === 'draw_circle')
      ? selectedElements[0]
      : null;

  const singleTextEl =
    selectedElements.length === 1 && selectedElements[0].defId === 'draw_text'
      ? selectedElements[0]
      : null;

  const leadElementForLength = selectedElements[0] ?? null;

  const drawLineMetrics = useMemo(
    () => (singleDrawLineEl ? getDrawLineMetrics(singleDrawLineEl) : null),
    [singleDrawLineEl]
  );

  const drawCurveMetrics = useMemo(
    () => (singleCurveEl ? getDrawCurveMetrics(singleCurveEl) : null),
    [singleCurveEl]
  );

  const polygonDims = useMemo(() => {
    if (!singlePolygonEl) return null;
    const base = getPolygonElementDimensions(singlePolygonEl);
    const elScale = getElementScale(singlePolygonEl);
    return {
      ...base,
      r: base.r * elScale,
      w: base.w * elScale,
      h: base.h * elScale,
    };
  }, [singlePolygonEl]);

  const formatLineLengthValue = (px: number, unit: 'm' | 'cm' | 'mm'): string => {
    return formatMetersInUnit(pxToMeters(px, { scaleCm, scaleM }), unit);
  };

  const lineLengthValueToPx = (val: number, unit: 'm' | 'cm' | 'mm'): number => {
    return metersToPx(unitValueToMeters(val, unit), { scaleCm, scaleM });
  };

  const getPolygonSideDisplayValue = (
    dims: { sides: number; r: number; w: number; h: number },
    unit: 'm' | 'cm' | 'mm'
  ): string => {
    if (dims.sides === 0) return '';
    if (dims.sides === 4) return formatLineLengthValue(dims.w, unit);
    return formatLineLengthValue(getPolygonSideLengthPx(dims.sides, dims.r), unit);
  };

  useEffect(() => {
    if (drawLineMetrics) {
      if (!lineLengthFocusedRef.current) {
        setLineLengthDraft(formatLineLengthValue(drawLineMetrics.lengthPx, lineUnit));
      }
      if (!lineAngleFocusedRef.current) {
        setLineAngleDraft(String(Number(drawLineMetrics.angleDeg.toFixed(1))));
      }
    }
    if (drawCurveMetrics) {
      if (!curveChordFocusedRef.current) {
        setCurveChordDraft(formatLineLengthValue(drawCurveMetrics.chordPx, lineUnit));
      }
      if (!curveBendFocusedRef.current) {
        setCurveBendDraft(formatLineLengthValue(drawCurveMetrics.bendPx, lineUnit));
      }
    }
    if (polygonDims) {
      if (!polygonSidesFocusedRef.current) {
        setPolygonSidesDraft(String(polygonDims.sides));
      }
      if (!polygonSideFocusedRef.current) {
        setPolygonSideDraft(getPolygonSideDisplayValue(polygonDims, lineUnit));
      }
      if (!rectWFocusedRef.current) {
        setRectWDraft(formatLineLengthValue(polygonDims.w, lineUnit));
      }
      if (!rectHFocusedRef.current) {
        setRectHDraft(formatLineLengthValue(polygonDims.h, lineUnit));
      }
      if (!circleRFocusedRef.current) {
        setCircleRDraft(formatLineLengthValue(polygonDims.r, lineUnit));
      }
    }
    if (singleTextEl && !textSizeFocusedRef.current) {
      setTextSizeDraft(String(singleTextEl.fontSize || 14));
    }
    if (leadElementForLength) {
      if (!pipeLenFocusedRef.current) {
        setPipeLenDraft(formatMetersInUnit(leadElementForLength.lengthM || 1, lineUnit));
      }
      if (!blockFontSizeFocusedRef.current) {
        setBlockFontSizeDraft(String(leadElementForLength.fontSize ?? 12.5));
      }
      if (!pipeLabelLenFocusedRef.current) {
        const declaredLen =
          leadElementForLength.pipeLabelLength !== undefined
            ? leadElementForLength.pipeLabelLength
            : extractPipeLengthTokenFromLabel(leadElementForLength.customText) || '';
        setPipeLabelLenDraft(declaredLen);
      }
      if (!fillSpacingFocusedRef.current) {
        setFillSpacingDraft(
          String(clampFillSpacing(leadElementForLength.fillSpacing ?? FILL_SPACING_DEFAULT))
        );
      }
      const activePattern = sanitizeStrokeDashArray(leadElementForLength.strokeDashArray);
      const { dashLen, dashGap } = parseDashLengthGap(activePattern);
      if (!dashLenFocusedRef.current) {
        setDashLenDraft(String(dashLen));
      }
      if (!dashGapFocusedRef.current) {
        setDashGapDraft(String(dashGap));
      }
      if (!customTextFocusedRef.current) {
        const leadDef = getDefById(leadElementForLength.defId, customBlocks);
        const isAutoLabelEligible =
          workspaceMode === 'STAMP' &&
          Boolean(leadDef && !leadDef.isDrawShape && !leadDef.isFrame) &&
          !['spec_leader', 'gps_of_dp', 'compass_north', 'building_line', 'ditch_line'].includes(
            leadElementForLength.defId
          );
        if (isAutoLabelEligible && !leadElementForLength.isLabelManuallyEdited) {
          const expectedAutoLabel = computeAutoLabelTextForElement(leadElementForLength, leadDef, {
            blockMetadata,
            blockGroups,
            customCategories,
          });
          setCustomTextDraft(expectedAutoLabel);
          if ((leadElementForLength.customText || '') !== expectedAutoLabel) {
            updateElementById(leadElementForLength.id, { customText: expectedAutoLabel });
          }
        } else {
          setCustomTextDraft(leadElementForLength.customText || '');
        }
      }
    }
  }, [
    singleDrawLineEl?.id,
    drawLineMetrics?.lengthPx,
    drawLineMetrics?.angleDeg,
    singleCurveEl?.id,
    drawCurveMetrics?.chordPx,
    drawCurveMetrics?.bendPx,
    singlePolygonEl?.id,
    polygonDims?.sides,
    polygonDims?.r,
    polygonDims?.w,
    polygonDims?.h,
    singleTextEl?.id,
    singleTextEl?.fontSize,
    leadElementForLength?.id,
    leadElementForLength?.defId,
    leadElementForLength?.lengthM,
    leadElementForLength?.strokeWidth,
    leadElementForLength?.strokeDashArray,
    leadElementForLength?.fontSize,
    leadElementForLength?.pipeLabelLength,
    leadElementForLength?.customText,
    leadElementForLength?.diameter,
    leadElementForLength?.blockCategory,
    leadElementForLength?.material,
    leadElementForLength?.isLabelManuallyEdited,
    leadElementForLength?.fillSpacing,
    customBlocks,
    blockMetadata,
    blockGroups,
    customCategories,
    workspaceMode,
    lineUnit,
    scaleCm,
    scaleM,
  ]);

  const uniformStrokeWidth = useMemo(() => {
    const strokeables = selectedElements.filter((el) => {
      const def = getDefById(el.defId, customBlocks);
      return Boolean(
        def && !def.isFrame && el.defId !== 'draw_text' && el.defId !== 'draw_fill_region'
      );
    });
    if (strokeables.length === 0) return null;
    const widths = strokeables.map((el) => {
      if (el.strokeWidth !== undefined) return el.strokeWidth;
      if (workspaceMode === 'DRAW') {
        return ['draw_polygon', 'draw_rect', 'draw_circle'].includes(el.defId) ? 2.0 : 2.2;
      }
      return null;
    });
    const first = widths[0];
    if (first === null) return null;
    return widths.every((w) => w !== null && Math.abs(w - first) < 0.05) ? first : null;
  }, [selectedElements, customBlocks, workspaceMode]);

  const hasExplicitStrokeWidth = useMemo(
    () => selectedElements.some((el) => el.strokeWidth !== undefined),
    [selectedElements]
  );

  useEffect(() => {
    if (customStrokeWidthFocusedRef.current) return;
    if (uniformStrokeWidth !== null) {
      setCustomStrokeWidthDraft(String(uniformStrokeWidth));
    } else {
      setCustomStrokeWidthDraft('');
    }
  }, [uniformStrokeWidth, selectedKey, workspaceMode]);

  const selectionColorSummary = useMemo(() => {
    const colors: string[] = [];
    let hasRestorableOverride = false;
    let canColor = false;
    const scaleCtx = { scaleCm, scaleM };

    for (const el of selectedElements) {
      const def = getDefById(el.defId, customBlocks);
      if (!def || def.isFrame) continue;
      canColor = true;
      if (!def.isDrawShape && el.strokeColor) {
        hasRestorableOverride = true;
      }
      const svg = getBlockSvgContent(def, el, false, scaleCtx);
      colors.push(...extractVisibleSvgColors(svg));
    }

    const role = getColorRoleFromColors(colors);
    const uniformHex = getUniformHexFromColors(colors);
    return {
      canColor,
      role,
      meta: getColorRoleMeta(role),
      uniformHex,
      hasRestorableOverride,
    };
  }, [selectedElements, scaleCm, scaleM, customBlocks]);

  const selectionBox = useMemo<ScreenBox | null>(() => {
    if (selectedElements.length === 0) return null;
    const bounds = getUnionBounds(selectedElements, { scaleCm, scaleM }, customBlocks, blockMetadata);
    if (!bounds) return null;

    const vp = { panX, panY, zoom, canvasAngle };
    const corners = [
      worldToContainerPoint(bounds.minX, bounds.minY, vp),
      worldToContainerPoint(bounds.maxX, bounds.minY, vp),
      worldToContainerPoint(bounds.maxX, bounds.maxY, vp),
      worldToContainerPoint(bounds.minX, bounds.maxY, vp),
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
    return { minX, maxX, minY, maxY };
  }, [selectedElements, scaleCm, scaleM, customBlocks, panX, panY, zoom, canvasAngle]);

  const latestCalcRef = useRef({
    selectionBox,
    containerSize,
    activeTool,
    panelOpen: floatDetailsOpen,
  });
  latestCalcRef.current = {
    selectionBox,
    containerSize,
    activeTool,
    panelOpen: floatDetailsOpen,
  };

  // 僅於「按住畫線／繪圖期間」讓浮動功能列即時跳開閃避游標；其餘所有狀況維持原位不跳動
  useEffect(() => {
    const container = document.getElementById('canvas-container');
    if (!container) return;

    const evaluateDrawDodge = () => {
      const { selectionBox: box, containerSize: cSize, panelOpen } = latestCalcRef.current;
      if (!holdingDrawRef.current || !box || panelOpen) return;

      const barEl = barRef.current;
      const barSize = {
        width: barEl?.offsetWidth || 316,
        height: barEl?.offsetHeight || 44,
      };
      const next = chooseFloatingBarPlacement({
        selectionBox: box,
        containerSize: cSize,
        barSize,
        cursor: cursorRef.current,
        currentSide: dodgeSideRef.current ?? 'top',
        allowLiveDodge: true,
        forcePickBest: false,
      });
      if (next.side !== dodgeSideRef.current) {
        dodgeSideRef.current = next.side;
        setDodgeSide(next.side);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (barRef.current && barRef.current.contains(e.target as Node)) return;
      if (drawerRef.current && drawerRef.current.contains(e.target as Node)) return;
      const tool = latestCalcRef.current.activeTool;
      // 僅在按住左鍵畫線（直線／手繪／矩形／圓形）期間啟用浮動列閃避
      const shouldDodge = e.button === 0 && isDrawingTool(tool) && tool !== 'TEXT';
      if (!shouldDodge) return;

      const rect = container.getBoundingClientRect();
      cursorRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      holdingDrawRef.current = true;
      setIsHoldingDraw(true);
      evaluateDrawDodge();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!holdingDrawRef.current) return;
      const rect = container.getBoundingClientRect();
      cursorRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      evaluateDrawDodge();
    };

    const onPointerUp = () => {
      if (!holdingDrawRef.current) return;
      holdingDrawRef.current = false;
      dodgeSideRef.current = null;
      setIsHoldingDraw(false);
      setDodgeSide(null);
    };

    container.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });

    return () => {
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  // 實時量測展開屬性面板的自然寬高（不受 maxHeight 捲動區影響），供智慧避讓計算精準位置
  useEffect(() => {
    if (!floatDetailsOpen || selectedElements.length === 0) return;
    const drawerEl = drawerRef.current;
    if (!drawerEl) return;

    const measure = () => {
      const w = drawerEl.offsetWidth || (containerSize.width < 640 ? 304 : 360);
      const headerH = drawerHeaderRef.current?.offsetHeight ?? 34;
      const contentH = drawerContentRef.current?.offsetHeight ?? 0;
      const h = contentH > 0 ? headerH + contentH + 22 : drawerEl.offsetHeight || 280;
      setDrawerSize((prev) =>
        Math.abs(prev.width - w) > 2 || Math.abs(prev.height - h) > 2 ? { width: w, height: h } : prev,
      );
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(drawerEl);
    if (drawerContentRef.current) ro.observe(drawerContentRef.current);
    return () => ro.disconnect();
  }, [floatDetailsOpen, selectedElements.length, selectedKey, workspaceMode, containerSize.width, stampAttrTab]);

  // 屬性面板標題列拖移（相容滑鼠與 iPhone / Android 觸控）
  useEffect(() => {
    if (!isDraggingDrawer) return;

    const onMove = (e: PointerEvent) => {
      const drag = drawerDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      const nextRaw: Point = {
        x: drag.startLeft + (e.clientX - drag.startClientX),
        y: drag.startTop + (e.clientY - drag.startClientY),
      };
      const el = drawerRef.current;
      const liveSize = {
        width: el?.offsetWidth || drawerSize.width,
        height: el?.offsetHeight || drawerSize.height,
      };
      setManualDrawerPos(clampFloatingDrawerPos(nextRaw, liveSize, containerSize));
    };

    const onEnd = (e?: PointerEvent) => {
      const drag = drawerDragRef.current;
      if (e && drag && e.pointerId !== drag.pointerId) return;
      drawerDragRef.current = null;
      setIsDraggingDrawer(false);
    };

    const onBlur = () => onEnd();

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', onBlur);
    };
  }, [isDraggingDrawer, containerSize, drawerSize.width, drawerSize.height]);

  const positionStyle = useMemo(() => {
    if (selectedElements.length === 0) return null;

    // 僅按住畫線期間套用閃避游標的方位；其他狀況完全維持原本固定的正上方位置
    if (isHoldingDraw && dodgeSide && selectionBox && !floatDetailsOpen) {
      const placed = chooseFloatingBarPlacement({
        selectionBox,
        containerSize,
        barSize: {
          width: barRef.current?.offsetWidth || 240,
          height: barRef.current?.offsetHeight || (secondaryBarOpen ? 94 : 44),
        },
        cursor: cursorRef.current,
        currentSide: dodgeSide,
        allowLiveDodge: false,
        forcePickBest: false,
      });
      const cx = Math.round(placed.centerX);
      const tp = Math.round(placed.top);
      return {
        left: `${cx}px`,
        top: `${tp}px`,
        centerX: cx,
        topNum: tp,
        secondaryPlacement: 'above' as const,
      };
    }

    const cw = containerSize.width || 800;
    const ch = containerSize.height || 600;
    const bounds = getUnionBounds(selectedElements, { scaleCm, scaleM }, customBlocks, blockMetadata);
    if (!bounds) {
      return {
        left: '50%',
        top: '10px',
        centerX: cw / 2,
        topNum: 10,
        secondaryPlacement: 'below' as const,
      };
    }

    const topCenter = worldToContainerPoint((bounds.minX + bounds.maxX) / 2, bounds.minY, {
      panX,
      panY,
      zoom,
      canvasAngle,
    });
    const bottomCenter = worldToContainerPoint((bounds.minX + bounds.maxX) / 2, bounds.maxY, {
      panX,
      panY,
      zoom,
      canvasAngle,
    });
    const rightCenter = worldToContainerPoint(bounds.maxX, (bounds.minY + bounds.maxY) / 2, {
      panX,
      panY,
      zoom,
      canvasAngle,
    });
    const leftCenter = worldToContainerPoint(bounds.minX, (bounds.minY + bounds.maxY) / 2, {
      panX,
      panY,
      zoom,
      canvasAngle,
    });

    const hasCyclePill =
      workspaceMode === 'STAMP' &&
      Boolean(
        lastSnapChainSession &&
          selectedIds.length === 1 &&
          lastSnapChainSession.placedElId === selectedIds[0] &&
          lastSnapChainSession.candidates.length > 1
      );
    const estH = 46 + (hasCyclePill ? 36 : 0) + (secondaryBarOpen ? 92 : 0);
    const barW = barRef.current?.offsetWidth || measuredBarSize.width || 240;
    const barH = Math.max(barRef.current?.offsetHeight || 0, measuredBarSize.height || 0, estH);
    const gap = 14;

    const halfBarW = Math.min(cw / 2 - 8, barW / 2 + 8);
    let finalX = Math.max(halfBarW, Math.min(cw - halfBarW, topCenter.x));
    const aboveTop = topCenter.y - barH - gap;
    const belowTop = bottomCenter.y + gap;
    const secondaryPlacement: 'above' | 'below' = aboveTop >= 8 ? 'above' : 'below';

    let rawTop = aboveTop;
    if (aboveTop < 8) {
      if (belowTop + barH <= ch - 8) {
        rawTop = belowTop;
      } else if (rightCenter.x + gap + barW <= cw - 8) {
        finalX = Math.max(halfBarW, Math.min(cw - halfBarW, rightCenter.x + gap + barW / 2));
        rawTop = rightCenter.y - barH / 2;
      } else if (leftCenter.x - gap - barW >= 8) {
        finalX = Math.max(halfBarW, Math.min(cw - halfBarW, leftCenter.x - gap - barW / 2));
        rawTop = leftCenter.y - barH / 2;
      }
    }

    const maxTop = Math.max(8, ch - barH - 8);
    const clampedY = Math.max(8, Math.min(maxTop, rawTop));

    return {
      left: `${finalX.toFixed(0)}px`,
      top: `${clampedY.toFixed(0)}px`,
      centerX: finalX,
      topNum: clampedY,
      secondaryPlacement,
    };
  }, [
    selectedElements,
    scaleCm,
    scaleM,
    customBlocks,
    blockMetadata,
    panX,
    panY,
    zoom,
    canvasAngle,
    containerSize,
    isHoldingDraw,
    dodgeSide,
    selectionBox,
    floatDetailsOpen,
    secondaryBarOpen,
    measuredBarSize.width,
    measuredBarSize.height,
    workspaceMode,
    lastSnapChainSession,
    selectedIds,
  ]);

  const capsuleBox = useMemo<ScreenBox | null>(() => {
    if (!positionStyle) return null;
    const barW = barRef.current?.offsetWidth || 240;
    const barH = barRef.current?.offsetHeight || (secondaryBarOpen ? 94 : 44);
    return {
      minX: positionStyle.centerX - barW / 2,
      maxX: positionStyle.centerX + barW / 2,
      minY: positionStyle.topNum,
      maxY: positionStyle.topNum + barH,
    };
  }, [positionStyle, secondaryBarOpen]);

  const drawerRenderLayout = useMemo(() => {
    if (!floatDetailsOpen || selectedElements.length === 0) return null;
    const maxAllowedH = Math.max(180, (containerSize.height || 600) - 20);
    if (manualDrawerPos) {
      const clamped = clampFloatingDrawerPos(manualDrawerPos, drawerSize, containerSize);
      return {
        left: Math.round(clamped.x),
        top: Math.round(clamped.y),
        maxHeight: maxAllowedH,
      };
    }
    if (!selectionBox) {
      const cw = containerSize.width || 800;
      const dw = Math.min(drawerSize.width, cw - 20);
      return {
        left: Math.round((cw - dw) / 2),
        top: 64,
        maxHeight: maxAllowedH,
      };
    }
    const placed = chooseFloatingDrawerPlacement({
      selectionBox,
      capsuleBox,
      containerSize,
      drawerSize,
      preferredSide: drawerPreferredSideRef.current,
    });
    drawerPreferredSideRef.current = placed.side;
    return {
      left: placed.left,
      top: placed.top,
      maxHeight: placed.maxHeight,
    };
  }, [
    floatDetailsOpen,
    selectedElements.length,
    manualDrawerPos,
    selectionBox,
    capsuleBox,
    containerSize,
    drawerSize,
  ]);

  if (selectedElements.length === 0 || !positionStyle || isCanvasDraggingElement) return null;

  const isMulti = selectedElements.length >= 2;
  const singleEl = selectedElements.length === 1 ? selectedElements[0] : null;
  const singleDef = singleEl ? getDefById(singleEl.defId, customBlocks) : undefined;
  const allLocked = selectedElements.every((el) => el.locked);
  const allRotationLocked = selectedElements.every((el) => Boolean(el.rotationLocked));
  const allStretchUnlocked = selectedElements.every((el) => Boolean(el.stretchUnlocked));
  const hasStretchableSelected = selectedElements.some((el) => {
    if (el.defId === 'draw_line' || el.defId === 'draw_curve') return true;
    return isBlockResizablePipe(getDefById(el.defId, customBlocks), blockMetadata);
  });
  const isSingleGroup = isMulti && areSelectedInSingleGroup();
  const canUngroupCustomBlock = Boolean(singleEl && singleDef?.isCustom && !singleEl.locked);
  const showGroupBtn = isMulti || canUngroupCustomBlock;
  const isGroupedVisual = isSingleGroup || canUngroupCustomBlock;

  // 判斷目前選取是否為「單一自訂圖塊展開後的整組物件」
  const firstEl = selectedElements[0];
  const isSingleCustomBlockGroup =
    isSingleGroup &&
    Boolean(firstEl.sourceBlockId) &&
    selectedElements.every((el) => el.sourceBlockId === firstEl.sourceBlockId);

  // 對應到右側圖塊庫的來源 ID（用於同步預設屬性／識別圖塊群）
  const backingDefId = singleEl
    ? singleEl.sourceBlockId || (!singleDef?.isDrawShape && !singleDef?.isFrame ? singleEl.defId : null)
    : isSingleCustomBlockGroup
      ? firstEl.sourceBlockId || null
      : null;

  const ownerLibraryGroup = backingDefId
    ? blockGroups.find((g) => g.memberIds.includes(backingDefId)) || null
    : null;

  const backingDef = backingDefId ? getDefById(backingDefId, customBlocks) : singleDef;

  // 代表物件（單選或單一自訂圖塊群組的屬性基準）
  const leadEl = singleEl || firstEl;
  const materialState = resolveElementMaterialState(leadEl, backingDef, {
    customBlocks,
    blockMetadata,
    blockGroups,
    customCategories,
  });

  const effectiveBlockName = materialState.hasMaterialAttrs
    ? materialState.name
    : leadEl.blockName ??
      leadEl.sourceBlockName ??
      ownerLibraryGroup?.name ??
      backingDef?.name ??
      '';
  const effectivePartCodePrefix = materialState.partCodePrefix;
  const effectivePartCodeSuffix = materialState.partCodeSuffix;
  const effectiveFullPartCode = materialState.fullPartCode;
  const effectiveCategory = materialState.hasMaterialAttrs
    ? materialState.category
    : leadEl.blockCategory ??
      (backingDef?.category && backingDef.category !== '_DRAW_' ? backingDef.category : '');
  const effectiveSpec = materialState.spec;
  const effectiveMeasureMode: BlockMeasureMode = materialState.hasMaterialAttrs
    ? materialState.measureMode
    : leadEl.measureMode ||
      backingDef?.measureMode ||
      (singleDef?.isScalablePipe ? 'METER' : 'UNIT');

  const rememberedSpecEntries = getCatalogEntriesForPrefix(
    specSuffixCatalog,
    effectivePartCodePrefix
  );
  const rememberedSpecQuickPicks = (() => {
    const seen = new Set<string>();
    const list: Array<{ spec: string; suffix: string }> = [];
    for (const entry of rememberedSpecEntries) {
      const k = normalizeSpecKey(entry.spec);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      list.push({ spec: entry.spec, suffix: entry.suffix });
    }
    return list;
  })();

  const isLeadPipeBlock = Boolean(
    backingDef &&
      !backingDef.isDrawShape &&
      !backingDef.isFrame &&
      (effectiveMeasureMode === 'METER' ||
        backingDef.isScalablePipe ||
        isBlockResizablePipe(backingDef, blockMetadata))
  );

  const resolvedAutoCategoryLabel =
    resolveCategoryLabelForAutoText(effectiveCategory, customCategories) ||
    resolveBlockAutoLabelCategory(leadEl, backingDef, {
      blockMetadata,
      blockGroups,
      customCategories,
    });
  const resolvedPipeMaterial = isLeadPipeBlock
    ? resolvedAutoCategoryLabel ||
      resolvePipeMaterialCode(leadEl, backingDef, { blockMetadata, blockGroups })
    : '';
  const resolvedPipeSpec = effectiveSpec || leadEl.diameter || '';
  const pipeLabelPrefix = isLeadPipeBlock
    ? formatPipeLabelPrefix(resolvedPipeMaterial, resolvedPipeSpec)
    : '';

  const getCurrentPipeLenToken = (): string => {
    if (leadEl.pipeLabelLength !== undefined && leadEl.pipeLabelLength.trim() !== '') {
      return normalizePipeLengthNumber(leadEl.pipeLabelLength);
    }
    return extractPipeLengthTokenFromLabel(leadEl.customText) || '';
  };

  const autoComposedLabelForLead = formatBlockAutoLabelText({
    category: resolvedAutoCategoryLabel,
    diameter: resolvedPipeSpec,
    pipeLabelLength: isLeadPipeBlock ? getCurrentPipeLenToken() : '',
  });

  const isMultiBatch = isMulti && !isSingleCustomBlockGroup;

  // 多選時僅於所有已選圖塊具相同物料前3碼時，才開放批次調整後6碼（避免不同零件誤混料號）
  const multiPrefixInfo = (() => {
    if (!isMultiBatch) {
      return {
        canBatchEditSuffix: true,
        sharedPrefix: effectivePartCodePrefix,
      };
    }
    const prefixSet = new Set<string>();
    for (const el of selectedElements) {
      const def = getDefById(el.defId, customBlocks);
      const st = resolveElementMaterialState(el, def, {
        customBlocks,
        blockMetadata,
        blockGroups,
        customCategories,
      });
      prefixSet.add(st.partCodePrefix);
    }
    if (prefixSet.size === 1) {
      const only = Array.from(prefixSet)[0] || '';
      return {
        canBatchEditSuffix: only !== '',
        sharedPrefix: only,
      };
    }
    return {
      canBatchEditSuffix: false,
      sharedPrefix: '',
    };
  })();

  const activePartCodePrefix = isMultiBatch
    ? multiPrefixInfo.sharedPrefix
    : effectivePartCodePrefix;
  const canEditSuffixInPanel = multiPrefixInfo.canBatchEditSuffix;

  const batchLabelSummary = (() => {
    const allVisible =
      selectedElements.length > 0 && selectedElements.every((el) => el.showLabel === true);
    const allHorizontal =
      selectedElements.length > 0 &&
      selectedElements.every((el) => el.labelOrientation === 'horizontal');
    const explicitColors = selectedElements
      .map((el) => (el.labelColor || '').trim().toLowerCase())
      .filter(Boolean);
    const hasExplicitLabelColor = explicitColors.length > 0;
    const allExplicitSame =
      explicitColors.length === selectedElements.length && new Set(explicitColors).size === 1;
    const uniformLabelColor = allExplicitSame ? explicitColors[0] : null;
    const activeDisplayHex = uniformLabelColor || getElementLabelColor(leadEl).toLowerCase();
    return {
      allVisible,
      allHorizontal,
      hasExplicitLabelColor,
      uniformLabelColor,
      activeDisplayHex,
    };
  })();

  const applyLabelColor = (hex: string | undefined, toast?: string) => {
    if (allLocked) return;
    updateSelectedProps({ labelColor: hex }, true);
    if (toast) showToast(toast);
  };

  const handleToggleLabelOrientation = () => {
    if (allLocked) return;
    const nextOrientation: 'parallel' | 'horizontal' = batchLabelSummary.allHorizontal
      ? 'parallel'
      : 'horizontal';
    updateSelectedProps({ labelOrientation: nextOrientation }, true);
    showToast(nextOrientation === 'horizontal' ? '標註文字已切換為水平方向' : '標註文字已切換為沿線平行');
  };

  const [effectiveSpecPart1, effectiveSpecPart2] = parseSpecDiameterParts(effectiveSpec);
  const displayedSpecPart1 = specFocusedRef.current ? specPart1Draft : effectiveSpecPart1;
  const displayedSpecPart2 = specFocusedRef.current ? specPart2Draft : effectiveSpecPart2;
  const hasSpecValue = Boolean(displayedSpecPart1.trim() || displayedSpecPart2.trim());
  const isDisplayedSpecOrderValid = isValidSpecDiameterOrder(
    displayedSpecPart1,
    displayedSpecPart2
  );

  const handleStage2SpecChange = (
    nextRawSpec: string,
    options: {
      pushToHistory?: boolean;
      forceAutoFillSuffix?: boolean;
      recordMemory?: boolean;
      suffixOverride?: string;
    } = {}
  ) => {
    const {
      pushToHistory = false,
      forceAutoFillSuffix = false,
      recordMemory = false,
      suffixOverride,
    } = options;

    const syncAutoLabelsForMulti = (nextSpec: string) => {
      if (workspaceMode !== 'STAMP') return;
      for (const el of selectedElements) {
        if (el.locked || el.isLabelManuallyEdited) continue;
        const elDef = getDefById(el.defId, customBlocks);
        const autoText = computeAutoLabelTextForElement(
          { ...el, diameter: nextSpec },
          elDef,
          { blockMetadata, blockGroups, customCategories }
        );
        updateElementById(el.id, { customText: autoText });
      }
    };

    // 多選且圖塊前 3 碼不一致：僅批次套用「規格」，絕不混寫料號也不覆蓋各管段標示長度
    if (isMultiBatch && !canEditSuffixInPanel) {
      updateSelectedProps({ diameter: nextRawSpec }, pushToHistory);
      syncAutoLabelsForMulti(nextRawSpec);
      return;
    }

    const prefixForLookup = activePartCodePrefix;
    const isClearingSpec = !nextRawSpec.trim();
    const matchedSuffix = isClearingSpec
      ? null
      : lookupSuffixBySpec(specSuffixCatalog, prefixForLookup, nextRawSpec);
    const derivedSuffix = isClearingSpec ? '' : derivePartCodeSuffixFromSpec(nextRawSpec);
    const autoSuffix = matchedSuffix || derivedSuffix;
    const curSuffixMatchesCatalog =
      Boolean(effectivePartCodeSuffix) &&
      lookupSpecBySuffix(specSuffixCatalog, prefixForLookup, effectivePartCodeSuffix) !==
        null;
    const shouldAutoFillSuffix =
      suffixOverride !== undefined ||
      isClearingSpec ||
      (Boolean(autoSuffix) &&
        (forceAutoFillSuffix || !effectivePartCodeSuffix || curSuffixMatchesCatalog));
    const nextSuffix =
      suffixOverride !== undefined
        ? suffixOverride
        : isClearingSpec
          ? ''
          : shouldAutoFillSuffix && autoSuffix
            ? autoSuffix
            : effectivePartCodeSuffix;

    const curLenToken = !isMultiBatch && isLeadPipeBlock ? getCurrentPipeLenToken() : '';
    const shouldRecomposeSingle =
      workspaceMode === 'STAMP' &&
      !isMultiBatch &&
      Boolean(singleEl && !singleEl.isLabelManuallyEdited);
    const recomposedLabel = shouldRecomposeSingle
      ? formatBlockAutoLabelText({
          category: resolvedAutoCategoryLabel,
          diameter: nextRawSpec,
          pipeLabelLength: isLeadPipeBlock ? curLenToken : '',
        })
      : undefined;

    updateSelectedProps(
      {
        diameter: nextRawSpec,
        partCodePrefix: prefixForLookup,
        partCodeSuffix: nextSuffix,
        partCode: combinePartCode(prefixForLookup, nextSuffix),
        ...(recomposedLabel !== undefined
          ? {
              customText: recomposedLabel,
              ...(isLeadPipeBlock ? { pipeLabelLength: curLenToken } : {}),
            }
          : {}),
      },
      pushToHistory
    );
    if (isMultiBatch) {
      syncAutoLabelsForMulti(nextRawSpec);
    }
    if (shouldAutoFillSuffix || !partCodeSuffixFocusedRef.current) {
      const [nextPart1, nextPart2] = splitPartCodeSuffixParts(nextSuffix);
      partCodeSuffixFocusedRef.current = false;
      setPartCodeSuffixPart1Draft(nextPart1);
      setPartCodeSuffixPart2Draft(nextPart2);
    }
    if (
      recordMemory &&
      prefixForLookup &&
      nextRawSpec.trim() &&
      isValidPartCodeSuffix(nextSuffix)
    ) {
      recordSpecSuffixMapping(prefixForLookup, nextRawSpec.trim(), nextSuffix);
    }
  };

  const handleMaterialPanelSpecSelect = (segment: 1 | 2, nextVal: string) => {
    if (allLocked) return;
    if (nextVal === SPEC_CUSTOM_OPTION_VALUE) {
      setSpecCustomInputSegment(segment);
      requestAnimationFrame(() => {
        const targetInput = segment === 1 ? specPart1Ref.current : specPart2Ref.current;
        targetInput?.focus();
        targetInput?.select();
      });
      return;
    }
    setSpecCustomInputSegment(null);
    handleFirstLayerSpecSelect(segment, nextVal);
  };

  const handleFirstLayerSpecSelect = (segment: 1 | 2, nextToken: string) => {
    if (allLocked) return;
    const clean = sanitizeSpecDiameterPartInput(nextToken);
    const nextP1 = segment === 1 ? clean : displayedSpecPart1;
    let nextP2 = segment === 2 ? clean : displayedSpecPart2;
    if (segment === 1 && nextP2 && !isValidSpecDiameterOrder(nextP1, nextP2)) {
      nextP2 = '';
    }
    if (!isValidSpecDiameterOrder(nextP1, nextP2)) {
      showToast('支口徑須小於主口徑（角度 45、90 除外）');
      return;
    }
    specFocusedRef.current = false;
    specHistoryPushedOnFocusRef.current = false;
    setSpecCustomInputSegment(null);
    setSpecPart1Draft(nextP1);
    setSpecPart2Draft(nextP2);
    const composed = composeSpecFromDiameterParts(nextP1, nextP2);
    handleStage2SpecChange(composed, {
      pushToHistory: true,
      forceAutoFillSuffix: true,
      recordMemory: false,
    });
  };

  const handleClearSpec = () => {
    if (allLocked) return;
    specFocusedRef.current = false;
    specHistoryPushedOnFocusRef.current = false;
    setSpecCustomInputSegment(null);
    setSpecPart1Draft('');
    setSpecPart2Draft('');
    handleStage2SpecChange('', {
      pushToHistory: true,
      forceAutoFillSuffix: true,
      recordMemory: false,
    });
  };

  const handleSpecInputFocus = (
    segment: 1 | 2,
    e: ReactFocusEvent<HTMLInputElement>
  ) => {
    if (!specFocusedRef.current) {
      specFocusedRef.current = true;
      specHistoryPushedOnFocusRef.current = false;
      specInitialValueRef.current = effectiveSpec;
      specInitialSuffixRef.current = effectivePartCodeSuffix;
      setSpecPart1Draft(effectiveSpecPart1);
      setSpecPart2Draft(effectiveSpecPart2);
    }
    setSpecCustomInputSegment(segment);
    if (skipSpecSelectOnFocusRef.current) {
      skipSpecSelectOnFocusRef.current = false;
    } else {
      e.currentTarget.select();
    }
  };

  const handleSpecSegmentChange = (segment: 1 | 2, rawValue: string) => {
    const clean = sanitizeSpecDiameterPartInput(rawValue);
    const curP1 = specFocusedRef.current ? specPart1Draft : effectiveSpecPart1;
    const curP2 = specFocusedRef.current ? specPart2Draft : effectiveSpecPart2;
    const nextP1 = segment === 1 ? clean : curP1;
    const nextP2 = segment === 2 ? clean : curP2;
    specFocusedRef.current = true;
    setSpecPart1Draft(nextP1);
    setSpecPart2Draft(nextP2);

    if (isValidSpecDiameterOrder(nextP1, nextP2)) {
      const composed = composeSpecFromDiameterParts(nextP1, nextP2);
      const shouldPush = !specHistoryPushedOnFocusRef.current;
      if (shouldPush) {
        specHistoryPushedOnFocusRef.current = true;
      }
      handleStage2SpecChange(composed, {
        pushToHistory: shouldPush,
        forceAutoFillSuffix: true,
        recordMemory: false,
      });
    }
  };

  const commitSpecDraft = (part1: string, part2: string) => {
    specFocusedRef.current = false;
    specHistoryPushedOnFocusRef.current = false;
    setSpecCustomInputSegment(null);
    if (!isValidSpecDiameterOrder(part1, part2)) {
      showToast('支口徑須小於主口徑（角度 45、90 除外）');
      setSpecPart1Draft(effectiveSpecPart1);
      setSpecPart2Draft(effectiveSpecPart2);
      return false;
    }
    const composed = composeSpecFromDiameterParts(part1, part2);
    if (composed !== effectiveSpec) {
      handleStage2SpecChange(composed, {
        pushToHistory: false,
        forceAutoFillSuffix: true,
        recordMemory: true,
      });
    } else {
      commitSpecSuffixMemory(composed, effectivePartCodeSuffix);
    }
    return true;
  };

  const handleSpecGroupBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && specGroupRef.current?.contains(nextTarget)) return;
    if (!specFocusedRef.current) {
      setSpecCustomInputSegment(null);
      return;
    }
    commitSpecDraft(specPart1Draft, specPart2Draft);
  };

  const handleSpecSegmentKeyDown = (
    segment: 1 | 2,
    e: ReactKeyboardEvent<HTMLInputElement>
  ) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commitSpecDraft(displayedSpecPart1, displayedSpecPart2);
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      const initialVal = specInitialValueRef.current;
      const initialSuffix = specInitialSuffixRef.current;
      const [initP1, initP2] = parseSpecDiameterParts(initialVal);
      specFocusedRef.current = false;
      specHistoryPushedOnFocusRef.current = false;
      setSpecCustomInputSegment(null);
      setSpecPart1Draft(initP1);
      setSpecPart2Draft(initP2);
      if (initialVal !== effectiveSpec || initialSuffix !== effectivePartCodeSuffix) {
        handleStage2SpecChange(initialVal, {
          pushToHistory: false,
          forceAutoFillSuffix: false,
          recordMemory: false,
          suffixOverride: initialSuffix,
        });
      }
      e.currentTarget.blur();
      return;
    }
    if (
      segment === 1 &&
      (e.key === 'x' || e.key === 'X' || e.key === '*') &&
      displayedSpecPart1.trim().length > 0
    ) {
      e.preventDefault();
      specPart2Ref.current?.focus();
      return;
    }
    if (segment === 2 && e.key === 'Backspace' && displayedSpecPart2.length === 0) {
      e.preventDefault();
      const prevInput = specPart1Ref.current;
      if (prevInput) {
        skipSpecSelectOnFocusRef.current = true;
        prevInput.focus();
        const endPos = displayedSpecPart1.length;
        prevInput.setSelectionRange(endPos, endPos);
      }
      return;
    }
    if (
      segment === 2 &&
      e.key === 'ArrowLeft' &&
      e.currentTarget.selectionStart === 0 &&
      e.currentTarget.selectionEnd === 0
    ) {
      e.preventDefault();
      const prevInput = specPart1Ref.current;
      if (prevInput) {
        skipSpecSelectOnFocusRef.current = true;
        prevInput.focus();
        const endPos = displayedSpecPart1.length;
        prevInput.setSelectionRange(endPos, endPos);
      }
      return;
    }
    if (
      segment === 1 &&
      e.key === 'ArrowRight' &&
      e.currentTarget.selectionStart === displayedSpecPart1.length &&
      e.currentTarget.selectionEnd === displayedSpecPart1.length
    ) {
      e.preventDefault();
      const nextInput = specPart2Ref.current;
      if (nextInput) {
        skipSpecSelectOnFocusRef.current = true;
        nextInput.focus();
        nextInput.setSelectionRange(0, 0);
      }
    }
  };

  const handleApplyRememberedSpec = (spec: string) => {
    if (allLocked) return;
    const [p1, p2] = parseSpecDiameterParts(spec);
    specFocusedRef.current = false;
    specHistoryPushedOnFocusRef.current = false;
    setSpecCustomInputSegment(null);
    setSpecPart1Draft(p1);
    setSpecPart2Draft(p2);
    handleStage2SpecChange(spec, {
      pushToHistory: true,
      forceAutoFillSuffix: true,
      recordMemory: true,
    });
  };

  const handleStage2SuffixChange = (rawSuffix: string) => {
    const cleanSuffix = normalizePartCodeSegment(rawSuffix);
    const prefixForLookup = activePartCodePrefix;
    const matchedSpec = lookupSpecBySuffix(
      specSuffixCatalog,
      prefixForLookup,
      cleanSuffix
    );
    const curSpecMatchesCatalog =
      Boolean(effectiveSpec) &&
      lookupSuffixBySpec(specSuffixCatalog, prefixForLookup, effectiveSpec) !== null;
    const shouldAutoFillSpec =
      Boolean(matchedSpec) && (!effectiveSpec || curSpecMatchesCatalog);
    const nextSpec = shouldAutoFillSpec && matchedSpec ? matchedSpec : effectiveSpec;

    const curLenToken = !isMultiBatch && isLeadPipeBlock ? getCurrentPipeLenToken() : '';
    const shouldRecomposeSingle =
      workspaceMode === 'STAMP' &&
      !isMultiBatch &&
      nextSpec !== effectiveSpec &&
      Boolean(singleEl && !singleEl.isLabelManuallyEdited);
    const recomposedLabel = shouldRecomposeSingle
      ? formatBlockAutoLabelText({
          category: resolvedAutoCategoryLabel,
          diameter: nextSpec,
          pipeLabelLength: isLeadPipeBlock ? curLenToken : '',
        })
      : undefined;

    updateSelectedProps({
      partCodePrefix: prefixForLookup,
      partCodeSuffix: cleanSuffix,
      partCode: combinePartCode(prefixForLookup, cleanSuffix),
      ...(nextSpec !== effectiveSpec ? { diameter: nextSpec } : {}),
      ...(recomposedLabel !== undefined
        ? {
            customText: recomposedLabel,
            ...(isLeadPipeBlock ? { pipeLabelLength: curLenToken } : {}),
          }
        : {}),
    });
    if (workspaceMode === 'STAMP' && isMultiBatch && nextSpec !== effectiveSpec) {
      for (const el of selectedElements) {
        if (el.locked || el.isLabelManuallyEdited) continue;
        const elDef = getDefById(el.defId, customBlocks);
        const autoText = computeAutoLabelTextForElement(
          { ...el, diameter: nextSpec },
          elDef,
          { blockMetadata, blockGroups, customCategories }
        );
        updateElementById(el.id, { customText: autoText });
      }
    }

    if (nextSpec !== effectiveSpec) {
      const [nextP1, nextP2] = parseSpecDiameterParts(nextSpec);
      specFocusedRef.current = false;
      specHistoryPushedOnFocusRef.current = false;
      setSpecCustomInputSegment(null);
      setSpecPart1Draft(nextP1);
      setSpecPart2Draft(nextP2);
    }

    return { nextSpec, cleanSuffix };
  };

  const commitSpecSuffixMemory = (specOverride?: string, suffixOverride?: string) => {
    const specToSave = (specOverride ?? effectiveSpec).trim();
    const suffixToSave = suffixOverride ?? effectivePartCodeSuffix;
    if (activePartCodePrefix && specToSave && isValidPartCodeSuffix(suffixToSave)) {
      recordSpecSuffixMapping(activePartCodePrefix, specToSave, suffixToSave);
    }
  };

  const [effectiveSuffixPart1, effectiveSuffixPart2] = splitPartCodeSuffixParts(
    effectivePartCodeSuffix
  );
  const displayedSuffixPart1 = partCodeSuffixFocusedRef.current
    ? partCodeSuffixPart1Draft
    : effectiveSuffixPart1;
  const displayedSuffixPart2 = partCodeSuffixFocusedRef.current
    ? partCodeSuffixPart2Draft
    : effectiveSuffixPart2;

  const commitSuffixDraft = (
    part1: string,
    part2: string,
    options?: { allowPartialSilence?: boolean; releaseFocus?: boolean }
  ) => {
    const clean = mergePartCodeSuffixParts(part1, part2);
    if (options?.releaseFocus) {
      partCodeSuffixFocusedRef.current = false;
    }
    if (clean && !isValidPartCodeSuffix(clean)) {
      if (!options?.allowPartialSilence) {
        showToast('格式錯誤：物料編號-後6碼須為各 3 碼共 6 碼數字（例：000-025）');
        setPartCodeSuffixPart1Draft(effectiveSuffixPart1);
        setPartCodeSuffixPart2Draft(effectiveSuffixPart2);
      }
      return false;
    }
    if (clean !== effectivePartCodeSuffix) {
      pushHistory();
      const { nextSpec, cleanSuffix } = handleStage2SuffixChange(clean);
      commitSpecSuffixMemory(nextSpec, cleanSuffix);
    } else {
      commitSpecSuffixMemory(effectiveSpec, clean);
    }
    return true;
  };

  const applySuffixSegmentRaw = (segment: 1 | 2, rawValue: string, isPaste = false) => {
    const curParts: [string, string] = partCodeSuffixFocusedRef.current
      ? [partCodeSuffixPart1Draft, partCodeSuffixPart2Draft]
      : [effectiveSuffixPart1, effectiveSuffixPart2];
    partCodeSuffixFocusedRef.current = true;
    const resolved = resolvePartCodeSuffixSegmentInput(segment, rawValue, curParts, isPaste);
    setPartCodeSuffixPart1Draft(resolved.parts[0]);
    setPartCodeSuffixPart2Draft(resolved.parts[1]);

    if (resolved.shouldFocusSecond) {
      const target = suffixPart2Ref.current;
      if (target) {
        const pastedIntoSecond = resolved.parts[1] !== curParts[1];
        if (pastedIntoSecond) {
          skipSuffixSelectOnFocusRef.current = true;
        }
        target.focus();
        if (pastedIntoSecond) {
          const endPos = resolved.parts[1].length;
          requestAnimationFrame(() => {
            suffixPart2Ref.current?.setSelectionRange(endPos, endPos);
          });
        }
      }
    }

    if (isValidPartCodeSuffix(resolved.combined)) {
      commitSuffixDraft(resolved.parts[0], resolved.parts[1], {
        allowPartialSilence: true,
        releaseFocus: false,
      });
    }
  };

  const handleSuffixInputFocus = (e: ReactFocusEvent<HTMLInputElement>) => {
    if (!partCodeSuffixFocusedRef.current) {
      partCodeSuffixFocusedRef.current = true;
      setPartCodeSuffixPart1Draft(effectiveSuffixPart1);
      setPartCodeSuffixPart2Draft(effectiveSuffixPart2);
    }
    if (skipSuffixSelectOnFocusRef.current) {
      skipSuffixSelectOnFocusRef.current = false;
    } else {
      e.currentTarget.select();
    }
  };

  const handleSuffixGroupBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    if (!partCodeSuffixFocusedRef.current) return;
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && suffixGroupRef.current?.contains(nextTarget)) return;
    commitSuffixDraft(partCodeSuffixPart1Draft, partCodeSuffixPart2Draft, {
      releaseFocus: true,
    });
  };

  const handleSuffixSegmentPaste = (
    segment: 1 | 2,
    e: ReactClipboardEvent<HTMLInputElement>
  ) => {
    const pastedText = e.clipboardData.getData('text');
    const pastedDigits = pastedText.replace(/\D/g, '');
    if (pastedDigits.length > 3 && (segment === 1 || !displayedSuffixPart1)) {
      e.preventDefault();
      applySuffixSegmentRaw(segment, pastedDigits, true);
    }
  };

  const handleSuffixSegmentKeyDown = (
    segment: 1 | 2,
    e: ReactKeyboardEvent<HTMLInputElement>
  ) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commitSuffixDraft(displayedSuffixPart1, displayedSuffixPart2, {
        releaseFocus: true,
      });
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      partCodeSuffixFocusedRef.current = false;
      setPartCodeSuffixPart1Draft(effectiveSuffixPart1);
      setPartCodeSuffixPart2Draft(effectiveSuffixPart2);
      e.currentTarget.blur();
      return;
    }
    if (segment === 2 && e.key === 'Backspace' && displayedSuffixPart2.length === 0) {
      e.preventDefault();
      const prevInput = suffixPart1Ref.current;
      if (prevInput) {
        skipSuffixSelectOnFocusRef.current = true;
        prevInput.focus();
        const endPos = displayedSuffixPart1.length;
        prevInput.setSelectionRange(endPos, endPos);
      }
      return;
    }
    if (
      segment === 2 &&
      e.key === 'ArrowLeft' &&
      e.currentTarget.selectionStart === 0 &&
      e.currentTarget.selectionEnd === 0
    ) {
      e.preventDefault();
      const prevInput = suffixPart1Ref.current;
      if (prevInput) {
        skipSuffixSelectOnFocusRef.current = true;
        prevInput.focus();
        const endPos = displayedSuffixPart1.length;
        prevInput.setSelectionRange(endPos, endPos);
      }
      return;
    }
    if (
      segment === 1 &&
      e.key === 'ArrowRight' &&
      e.currentTarget.selectionStart === displayedSuffixPart1.length &&
      e.currentTarget.selectionEnd === displayedSuffixPart1.length
    ) {
      e.preventDefault();
      const nextInput = suffixPart2Ref.current;
      if (nextInput) {
        skipSuffixSelectOnFocusRef.current = true;
        nextInput.focus();
        nextInput.setSelectionRange(0, 0);
      }
    }
  };

  const hasStrokeDrawShape = selectedElements.some((el) => {
    if (el.defId === 'draw_text' || el.defId === 'draw_fill_region') return false;
    const def = getDefById(el.defId, customBlocks);
    if (!def || def.isFrame) return false;
    if (workspaceMode === 'DRAW') return true;
    return ['draw_line', 'draw_curve', 'draw_freehand', 'draw_polygon', 'draw_rect', 'draw_circle'].includes(
      el.defId
    );
  });
  const isSingleDrawText = singleEl?.defId === 'draw_text';
  const selectedDrawTexts = selectedElements.filter((el) => el.defId === 'draw_text');
  const hasDrawTextSelected = selectedDrawTexts.length > 0;
  const allDrawText = selectedElements.length > 0 && selectedDrawTexts.length === selectedElements.length;
  const leadDrawTextEl = selectedDrawTexts[0] ?? null;
  const uniformTextAlign: TextAlignMode | null = (() => {
    if (selectedDrawTexts.length === 0) return null;
    const first = normalizeTextAlign(selectedDrawTexts[0].textAlign);
    return selectedDrawTexts.every((el) => normalizeTextAlign(el.textAlign) === first)
      ? first
      : null;
  })();
  const alignableUnitCount = countAlignableUnits(elements, selectedIds, customBlocks);
  const canAlignMulti = alignableUnitCount >= 2;
  const canDistributeMulti = alignableUnitCount >= 3;
  const showAlignControl = canAlignMulti || hasDrawTextSelected;

  const handleAlignObjects = (action: ObjectAlignAction) => {
    if (!canAlignMulti) return;
    if ((action === 'distributeH' || action === 'distributeV') && !canDistributeMulti) {
      showToast('等距均分需選取 3 個以上未鎖定物件');
      return;
    }
    const moved = alignSelectedElements(action, customBlocks, blockMetadata);
    if (moved > 0) {
      showToast(`已執行${OBJECT_ALIGN_LABELS[action]}`);
    } else {
      showToast('選取物件已對齊');
    }
  };

  const handleApplyTextAlign = (nextAlign: TextAlignMode) => {
    if (allLocked) return;
    const editableTexts = selectedDrawTexts.filter((el) => !el.locked);
    if (editableTexts.length === 0) return;
    if (editableTexts.length === selectedElements.length) {
      updateSelectedProps({ textAlign: nextAlign }, true);
    } else {
      pushHistory();
      for (const el of editableTexts) {
        updateElementById(el.id, { textAlign: nextAlign });
      }
    }
    const label = nextAlign === 'left' ? '靠左' : nextAlign === 'right' ? '靠右' : '置中';
    showToast(`文字已設為${label}對齊`);
  };

  const hasFillRegion = selectedElements.some((el) => el.defId === 'draw_fill_region');
  const allFillRegions =
    selectedElements.length > 0 && selectedElements.every((el) => el.defId === 'draw_fill_region');
  const leadFillEl = selectedElements.find((el) => el.defId === 'draw_fill_region') ?? null;
  const leadFillPattern = normalizeFillPattern(leadFillEl?.fillPattern);
  const leadFillSpacing = clampFillSpacing(leadFillEl?.fillSpacing ?? FILL_SPACING_DEFAULT);
  const leadFillOpacity = clampFillOpacity(leadFillEl?.fillOpacity ?? FILL_OPACITY_DEFAULT);
  const leadFillColor = leadFillEl?.strokeColor || '#dc2626';

  const handleApplyFillPattern = (nextPattern: 'solid' | 'diagonal' | 'crosshatch') => {
    if (allLocked) return;
    updateSelectedProps(
      {
        fillPattern: nextPattern,
        ...(nextPattern !== 'solid' && leadFillEl?.fillSpacing === undefined
          ? { fillSpacing: FILL_SPACING_DEFAULT }
          : {}),
      },
      true
    );
  };

  const handleApplyFillSpacingPreset = (spacing: number) => {
    if (allLocked) return;
    const clamped = clampFillSpacing(spacing);
    fillSpacingFocusedRef.current = false;
    updateSelectedProps({ fillSpacing: clamped }, true);
    setFillSpacingDraft(String(clamped));
  };

  const handleFillSpacingDraftChange = (raw: string) => {
    setFillSpacingDraft(raw);
  };

  const commitFillSpacingDraft = () => {
    if (allLocked || !leadFillEl) return;
    const parsed = parseFloat(fillSpacingDraft);
    if (!Number.isFinite(parsed) || parsed < FILL_SPACING_MIN) {
      setFillSpacingDraft(String(leadFillSpacing));
      return;
    }
    const clamped = clampFillSpacing(parsed);
    setFillSpacingDraft(String(clamped));
    if (Math.abs(clamped - leadFillSpacing) > 0.01) {
      updateSelectedProps({ fillSpacing: clamped }, true);
    }
  };

  const handleFillOpacitySlide = (percentVal: number) => {
    if (allLocked) return;
    const nextOpacity = clampFillOpacity(percentVal / 100);
    if (!fillOpacityPushedRef.current) {
      pushHistory();
      fillOpacityPushedRef.current = true;
    }
    updateSelectedProps({ fillOpacity: nextOpacity }, false);
  };

  const applyColorChoice = (hex: string | undefined, toastText?: string) => {
    setSelectedColor(hex, true);
    if (toastText) showToast(toastText);
  };

  const renderColorControls = (compact = false) => {
    const activeHex = selectionColorSummary.uniformHex?.toLowerCase() || '';
    const isRedActive = selectionColorSummary.role === 'NEW';
    const isBlueActive = selectionColorSummary.role === 'EXISTING';

    if (workspaceMode === 'DRAW') {
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {ELEMENT_COLOR_PRESETS.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                disabled={allLocked}
                onClick={() => applyColorChoice(sw.hex)}
                data-tooltip={sw.title}
                data-tooltip-pos="top"
                aria-label={sw.title}
                style={{ backgroundColor: sw.hex }}
                className={`w-5 h-5 rounded-full transition disabled:opacity-35 ${
                  activeHex === sw.hex
                    ? 'ring-2 ring-offset-1 ring-slate-800 scale-110'
                    : 'border border-black/15 opacity-90 hover:opacity-100 hover:scale-105'
                }`}
              />
            ))}
            <label
              data-tooltip="自訂顏色"
              data-tooltip-pos="top"
              className="relative w-5 h-5 rounded-full border border-slate-300 cursor-pointer overflow-hidden flex items-center justify-center shrink-0"
              style={{
                background:
                  'conic-gradient(#dc2626, #d97706, #16a34a, #0ea5e9, #1d4ed8, #7c3aed, #dc2626)',
              }}
            >
              <input
                type="color"
                disabled={allLocked}
                value={selectionColorSummary.uniformHex || ELEMENT_COLOR_NEW}
                onPointerDown={() => {
                  colorPickerPushedRef.current = false;
                }}
                onFocus={() => {
                  colorPickerPushedRef.current = false;
                }}
                onBlur={() => {
                  colorPickerPushedRef.current = false;
                  elementColorCommit.flushCommit();
                }}
                onChange={(e) => {
                  const nextHex = e.target.value;
                  const record = !colorPickerPushedRef.current;
                  colorPickerPushedRef.current = true;
                  setSelectedColor(nextHex, record);
                  elementColorCommit.scheduleCommit(nextHex);
                }}
                aria-label="自訂顏色"
                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
              />
            </label>
            {selectionColorSummary.hasRestorableOverride && (
              <button
                type="button"
                disabled={allLocked}
                onClick={() => applyColorChoice(undefined, '已恢復圖塊原色')}
                className="ml-auto px-1.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-600 hover:bg-slate-100 disabled:opacity-35 flex items-center gap-0.5"
              >
                <RotateCcw className="w-3 h-3" />
                <span>原色</span>
              </button>
            )}
          </div>
          <FavoriteColorQueue
            compact
            disabled={allLocked}
            activeColor={selectionColorSummary.uniformHex}
            onSelect={(hex) => applyColorChoice(hex)}
          />
        </div>
      );
    }

    return (
      <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={allLocked}
            onClick={() => applyColorChoice(ELEMENT_COLOR_NEW)}
            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-35 ${
              isRedActive
                ? 'border-red-500 bg-red-50 text-red-700 ring-1 ring-red-400'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626] shrink-0" />
            <span>紅</span>
          </button>

          <button
            type="button"
            disabled={allLocked}
            onClick={() => applyColorChoice(ELEMENT_COLOR_EXISTING)}
            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-35 ${
              isBlueActive
                ? 'border-blue-500 bg-blue-50 text-blue-700 ring-1 ring-blue-400'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#1d4ed8] shrink-0" />
            <span>藍</span>
          </button>

          {selectionColorSummary.hasRestorableOverride && (
            <button
              type="button"
              disabled={allLocked}
              onClick={() => applyColorChoice(undefined, '已恢復圖塊原色')}
              className="px-1.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-600 hover:bg-slate-100 disabled:opacity-35 flex items-center gap-0.5"
            >
              <RotateCcw className="w-3 h-3" />
              <span>原色</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-slate-400 font-medium">其他</span>
          {OTHER_COLOR_SWATCHES.map((sw) => (
            <button
              key={sw.hex}
              type="button"
              disabled={allLocked}
              onClick={() => applyColorChoice(sw.hex)}
              data-tooltip={sw.title}
              data-tooltip-pos="top"
              aria-label={sw.title}
              style={{ backgroundColor: sw.hex }}
              className={`w-5 h-5 rounded-full transition disabled:opacity-35 ${
                activeHex === sw.hex
                  ? 'ring-2 ring-offset-1 ring-slate-800 scale-110'
                  : 'border border-black/15 opacity-90 hover:opacity-100 hover:scale-105'
              }`}
            />
          ))}
          <label
            data-tooltip="自訂其他顏色"
            data-tooltip-pos="top"
            className="relative w-5 h-5 rounded-full border border-slate-300 cursor-pointer overflow-hidden flex items-center justify-center shrink-0"
            style={{
              background:
                'conic-gradient(#dc2626, #d97706, #16a34a, #0ea5e9, #1d4ed8, #7c3aed, #dc2626)',
            }}
          >
            <input
              type="color"
              disabled={allLocked}
              value={selectionColorSummary.uniformHex || ELEMENT_COLOR_NEW}
              onPointerDown={() => {
                colorPickerPushedRef.current = false;
              }}
              onFocus={() => {
                colorPickerPushedRef.current = false;
              }}
              onBlur={() => {
                colorPickerPushedRef.current = false;
                elementColorCommit.flushCommit();
              }}
              onChange={(e) => {
                const nextHex = e.target.value;
                const record = !colorPickerPushedRef.current;
                colorPickerPushedRef.current = true;
                setSelectedColor(nextHex, record);
                elementColorCommit.scheduleCommit(nextHex);
              }}
              aria-label="自訂其他顏色"
              className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
            />
          </label>
        </div>

        <FavoriteColorQueue
          compact
          disabled={allLocked}
          activeColor={selectionColorSummary.uniformHex}
          onSelect={(hex) => applyColorChoice(hex)}
        />
      </div>
    );
  };

  const stampBomBadge = (() => {
    if (materialState.countsInBom) {
      return {
        text: '新設零件・計入 BOM',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    }
    if (materialState.excludeFromBom) {
      return {
        text: '不計入 BOM',
        cls: 'bg-slate-100 text-slate-600 border-slate-200',
      };
    }
    return {
      text: '既設・不計 BOM',
      cls: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  })();

  const handleLineLengthDraftChange = (raw: string) => {
    setLineLengthDraft(raw);
  };

  const commitLineLengthDraft = () => {
    if (!drawLineMetrics || allLocked) return;
    const val = parseFloat(lineLengthDraft);
    if (!Number.isFinite(val) || val <= 0) {
      setLineLengthDraft(formatLineLengthValue(drawLineMetrics.lengthPx, lineUnit));
      return;
    }
    const nextPx = lineLengthValueToPx(val, lineUnit);
    if (Math.abs(nextPx - drawLineMetrics.lengthPx) < 0.05) return;
    resizeSelectedDrawLine({ lengthPx: nextPx, anchor: lineAnchor }, true);
  };

  const stepLineLength = (dir: -1 | 1) => {
    if (!drawLineMetrics || allLocked) return;
    const curVal =
      lineUnit === 'cm'
        ? drawLineMetrics.lengthPx / PX_PER_CM
        : lineUnit === 'mm'
          ? (drawLineMetrics.lengthPx / PX_PER_CM) * 10
          : pxToMeters(drawLineMetrics.lengthPx, { scaleCm, scaleM });
    const step = lineUnit === 'mm' ? 1 : 0.1;
    const minVal = lineUnit === 'mm' ? 0.5 : 0.05;
    const decimals = lineUnit === 'mm' ? 10 : 100;
    const nextVal = Math.max(minVal, Math.round((curVal + dir * step) * decimals) / decimals);
    lineLengthFocusedRef.current = false;
    resizeSelectedDrawLine(
      { lengthPx: lineLengthValueToPx(nextVal, lineUnit), anchor: lineAnchor },
      true
    );
    setLineLengthDraft(
      lineUnit === 'mm' ? nextVal.toFixed(1) : nextVal.toFixed(2)
    );
  };

  const selectLineUnit = (nextUnit: 'm' | 'cm' | 'mm') => {
    lineLengthFocusedRef.current = false;
    curveChordFocusedRef.current = false;
    curveBendFocusedRef.current = false;
    polygonSideFocusedRef.current = false;
    rectWFocusedRef.current = false;
    rectHFocusedRef.current = false;
    circleRFocusedRef.current = false;
    pipeLenFocusedRef.current = false;
    setLineUnit(nextUnit);
    setDefaultDimUnit(nextUnit);
    if (leadElementForLength) {
      setPipeLenDraft(formatMetersInUnit(leadElementForLength.lengthM || 1, nextUnit));
    }
    if (drawLineMetrics) {
      setLineLengthDraft(formatLineLengthValue(drawLineMetrics.lengthPx, nextUnit));
    }
    if (drawCurveMetrics) {
      setCurveChordDraft(formatLineLengthValue(drawCurveMetrics.chordPx, nextUnit));
      setCurveBendDraft(formatLineLengthValue(drawCurveMetrics.bendPx, nextUnit));
    }
    if (polygonDims) {
      setPolygonSideDraft(getPolygonSideDisplayValue(polygonDims, nextUnit));
      setRectWDraft(formatLineLengthValue(polygonDims.w, nextUnit));
      setRectHDraft(formatLineLengthValue(polygonDims.h, nextUnit));
      setCircleRDraft(formatLineLengthValue(polygonDims.r, nextUnit));
    }
  };

  const cycleLineUnit = () => {
    const next: 'm' | 'cm' | 'mm' =
      lineUnit === 'm' ? 'cm' : lineUnit === 'cm' ? 'mm' : 'm';
    selectLineUnit(next);
  };

  const handleLineAngleDraftChange = (raw: string) => {
    setLineAngleDraft(raw);
  };

  const commitLineAngleDraft = () => {
    if (!drawLineMetrics || allLocked) return;
    const deg = parseFloat(lineAngleDraft);
    if (!Number.isFinite(deg)) {
      setLineAngleDraft(String(Number(drawLineMetrics.angleDeg.toFixed(1))));
      return;
    }
    if (Math.abs(deg - drawLineMetrics.angleDeg) < 0.05) return;
    resizeSelectedDrawLine({ angleDeg: deg, anchor: lineAnchor }, true);
  };

  const applyQuickLineAngle = (deg: number) => {
    if (!drawLineMetrics || allLocked) return;
    lineAngleFocusedRef.current = false;
    resizeSelectedDrawLine({ angleDeg: deg, anchor: lineAnchor }, true);
    setLineAngleDraft(String(deg));
  };

  const handleCurveChordChange = (raw: string) => {
    setCurveChordDraft(raw);
  };

  const commitCurveChordDraft = () => {
    if (!drawCurveMetrics || allLocked) return;
    const val = parseFloat(curveChordDraft);
    if (!Number.isFinite(val) || val <= 0) {
      setCurveChordDraft(formatLineLengthValue(drawCurveMetrics.chordPx, lineUnit));
      return;
    }
    const nextPx = lineLengthValueToPx(val, lineUnit);
    if (Math.abs(nextPx - drawCurveMetrics.chordPx) < 0.05) return;
    resizeSelectedDrawCurve({ chordPx: nextPx, anchor: lineAnchor }, true);
  };

  const handleCurveBendChange = (raw: string) => {
    setCurveBendDraft(raw);
  };

  const commitCurveBendDraft = () => {
    if (!drawCurveMetrics || allLocked) return;
    const val = parseFloat(curveBendDraft);
    if (!Number.isFinite(val)) {
      setCurveBendDraft(formatLineLengthValue(drawCurveMetrics.bendPx, lineUnit));
      return;
    }
    const nextPx = lineLengthValueToPx(val, lineUnit);
    if (Math.abs(nextPx - drawCurveMetrics.bendPx) < 0.05) return;
    resizeSelectedDrawCurve({ bendPx: nextPx, anchor: lineAnchor }, true);
  };

  const handlePolygonSidesChange = (raw: string) => {
    setPolygonSidesDraft(raw);
  };

  const commitPolygonSidesDraft = () => {
    if (!singlePolygonEl || !polygonDims || allLocked) return;
    const val = parseInt(polygonSidesDraft, 10);
    if (!Number.isFinite(val) || (val !== 0 && val < MIN_POLYGON_SIDES)) {
      setPolygonSidesDraft(String(polygonDims.sides));
      return;
    }
    const clamped = val === 0 ? 0 : Math.min(MAX_POLYGON_SIDES, val);
    setPolygonSidesDraft(String(clamped));
    if (clamped === polygonDims.sides) return;
    updateSelectedProps(computePolygonSidesPatch(singlePolygonEl, clamped), true);
  };

  const handlePolygonSideChange = (raw: string) => {
    setPolygonSideDraft(raw);
  };

  const commitPolygonSideDraft = () => {
    if (!singlePolygonEl || !polygonDims || allLocked) return;
    const val = parseFloat(polygonSideDraft);
    if (!Number.isFinite(val) || val <= 0) {
      setPolygonSideDraft(getPolygonSideDisplayValue(polygonDims, lineUnit));
      return;
    }
    const sidePx = lineLengthValueToPx(val, lineUnit);
    const curSidePx =
      polygonDims.sides === 4
        ? polygonDims.w
        : getPolygonSideLengthPx(polygonDims.sides, polygonDims.r);
    if (Math.abs(sidePx - curSidePx) < 0.05) return;
    const patch = computePolygonSideLengthPatch(singlePolygonEl, sidePx);
    if (!patch) return;
    updateSelectedProps({ ...patch, scale: 1 }, true);
  };

  const applyPolygonSidesPreset = (sides: number) => {
    if (!singlePolygonEl || allLocked) return;
    polygonSidesFocusedRef.current = false;
    polygonSideFocusedRef.current = false;
    updateSelectedProps(computePolygonSidesPatch(singlePolygonEl, sides), true);
    setPolygonSidesDraft(String(sides));
  };

  const handleRectDimChange = (axis: 'w' | 'h', raw: string) => {
    if (axis === 'w') setRectWDraft(raw);
    else setRectHDraft(raw);
  };

  const commitRectDimDraft = (axis: 'w' | 'h') => {
    if (!polygonDims || allLocked) return;
    const raw = axis === 'w' ? rectWDraft : rectHDraft;
    const val = parseFloat(raw);
    const curPx = axis === 'w' ? polygonDims.w : polygonDims.h;
    if (!Number.isFinite(val) || val <= 0) {
      if (axis === 'w') setRectWDraft(formatLineLengthValue(polygonDims.w, lineUnit));
      else setRectHDraft(formatLineLengthValue(polygonDims.h, lineUnit));
      return;
    }
    const px = Math.min(50000, Math.max(8, lineLengthValueToPx(val, lineUnit)));
    if (Math.abs(px - curPx) < 0.05) return;
    const nextW = axis === 'w' ? px : polygonDims.w;
    const nextH = axis === 'h' ? px : polygonDims.h;
    const isCircleOrEllipse = polygonDims.sides === 0;
    const nextR = isCircleOrEllipse
      ? Math.max(6, Math.max(nextW, nextH) / 2)
      : Math.max(6, Math.hypot(nextW / 2, nextH / 2));
    updateSelectedProps({ w: nextW, h: nextH, r: nextR, scale: 1 }, true);
  };

  const handleCircleRChange = (raw: string) => {
    setCircleRDraft(raw);
  };

  const commitCircleRDraft = () => {
    if (!polygonDims || allLocked) return;
    const val = parseFloat(circleRDraft);
    if (!Number.isFinite(val) || val <= 0) {
      setCircleRDraft(formatLineLengthValue(polygonDims.r, lineUnit));
      return;
    }
    const px = Math.min(25000, Math.max(6, lineLengthValueToPx(val, lineUnit)));
    if (Math.abs(px - polygonDims.r) < 0.05) return;
    updateSelectedProps(
      polygonDims.sides === 0
        ? { r: px, w: undefined, h: undefined, scale: 1 }
        : { r: px, scale: 1 },
      true
    );
  };

  const handleCustomStrokeWidthChange = (raw: string) => {
    setCustomStrokeWidthDraft(raw);
  };

  const commitCustomStrokeWidthDraft = () => {
    if (allLocked) return;
    const val = parseFloat(customStrokeWidthDraft);
    if (!Number.isFinite(val) || val <= 0) {
      setCustomStrokeWidthDraft(uniformStrokeWidth !== null ? String(uniformStrokeWidth) : '');
      return;
    }
    const clamped = Math.min(50, Math.max(0.1, Number(val.toFixed(2))));
    setCustomStrokeWidthDraft(String(clamped));
    if (uniformStrokeWidth !== null && Math.abs(clamped - uniformStrokeWidth) < 0.01) {
      return;
    }
    updateSelectedProps({ strokeWidth: clamped }, true);
  };

  const handleBlockFontSizeChange = (raw: string) => {
    setBlockFontSizeDraft(raw);
  };

  const commitBlockFontSizeDraft = () => {
    if (allLocked) return;
    const val = parseFloat(blockFontSizeDraft);
    const curSize = leadEl.fontSize ?? 12.5;
    if (!Number.isFinite(val) || val <= 0) {
      setBlockFontSizeDraft(String(curSize));
      return;
    }
    const clamped = Math.min(120, Math.max(1, Number(val.toFixed(1))));
    setBlockFontSizeDraft(String(clamped));
    if (Math.abs(clamped - curSize) < 0.05) return;
    updateSelectedProps({ fontSize: clamped }, true);
  };

  const handlePipeLabelLenChange = (raw: string) => {
    setPipeLabelLenDraft(raw);
    if (!singleEl || !isLeadPipeBlock || allLocked) return;
    const shouldRecord = !pipeLabelLenHistoryPushedRef.current;
    if (shouldRecord) {
      pipeLabelLenHistoryPushedRef.current = true;
    }
    const normalizedLen = normalizePipeLengthNumber(raw);
    const recomposed = formatBlockAutoLabelText({
      category: resolvedAutoCategoryLabel,
      diameter: resolvedPipeSpec,
      pipeLabelLength: normalizedLen,
    });
    const shouldPromoteNew =
      singleEl.installStatus !== 'EXISTING' &&
      Boolean(normalizedLen) &&
      Boolean(
        effectiveBlockName &&
          effectiveCategory &&
          activePartCodePrefix &&
          effectiveMeasureMode &&
          resolvedPipeSpec.trim() &&
          isValidPartCodeSuffix(effectivePartCodeSuffix)
      );
    updateSelectedProps(
      {
        pipeLabelLength: normalizedLen,
        customText: recomposed,
        isLabelManuallyEdited: false,
        ...(normalizedLen && singleEl.showLabel === false ? { showLabel: true } : {}),
        ...(shouldPromoteNew
          ? { installStatus: 'NEW', strokeColor: '#dc2626', textColor: undefined }
          : {}),
      },
      shouldRecord
    );
  };

  const commitPipeLabelLenDraft = () => {
    pipeLabelLenHistoryPushedRef.current = false;
    if (!singleEl || !isLeadPipeBlock || allLocked) return;
    const normalizedLen = normalizePipeLengthNumber(pipeLabelLenDraft);
    setPipeLabelLenDraft(normalizedLen);
    const prevToken = getCurrentPipeLenToken();
    const recomposed = formatBlockAutoLabelText({
      category: resolvedAutoCategoryLabel,
      diameter: resolvedPipeSpec,
      pipeLabelLength: normalizedLen,
    });
    const shouldPromoteNew =
      singleEl.installStatus !== 'EXISTING' &&
      Boolean(normalizedLen) &&
      Boolean(
        effectiveBlockName &&
          effectiveCategory &&
          activePartCodePrefix &&
          effectiveMeasureMode &&
          resolvedPipeSpec.trim() &&
          isValidPartCodeSuffix(effectivePartCodeSuffix)
      );
    if (
      normalizedLen === prevToken &&
      (singleEl.customText || '') === recomposed &&
      !singleEl.isLabelManuallyEdited &&
      (!shouldPromoteNew || singleEl.installStatus === 'NEW')
    ) {
      return;
    }
    updateSelectedProps(
      {
        pipeLabelLength: normalizedLen,
        customText: recomposed,
        isLabelManuallyEdited: false,
        ...(normalizedLen && singleEl.showLabel === false ? { showLabel: true } : {}),
        ...(shouldPromoteNew
          ? { installStatus: 'NEW', strokeColor: '#dc2626', textColor: undefined }
          : {}),
      },
      false
    );
  };

  const singleResizablePipeInfo = (() => {
    if (!singleEl || !singleDef) return null;
    const anchorInfo = resolvePipeAnchorWithCoincidence(
      singleEl,
      elements,
      connections,
      customBlocks,
      blockMetadata,
      { scaleCm, scaleM }
    );
    if (!anchorInfo) return null;
    return {
      el: singleEl,
      def: singleDef,
      ...anchorInfo,
    };
  })();

  const handlePipeLenChange = (raw: string) => {
    setPipeLenDraft(raw);
  };

  const commitPipeLenDraft = () => {
    if (!singleResizablePipeInfo || allLocked) return;
    const val = parseFloat(pipeLenDraft);
    const currentM = singleResizablePipeInfo.el.lengthM || 1;
    if (!Number.isFinite(val) || val <= 0) {
      setPipeLenDraft(formatMetersInUnit(currentM, lineUnit));
      return;
    }
    const rawM = unitValueToMeters(val, lineUnit);
    const clampedM = Math.min(
      MAX_PIPE_LENGTH_M,
      Math.max(MIN_PIPE_LENGTH_M, Math.round(rawM * 1000) / 1000)
    );
    setPipeLenDraft(formatMetersInUnit(clampedM, lineUnit));
    if (Math.abs(clampedM - currentM) < 0.0005) return;
    const res = resizePipeElementWithTopology(
      singleResizablePipeInfo.el.id,
      clampedM,
      { recordHistory: true },
      customBlocks,
      blockMetadata
    );
    if (!res.ok && res.reason === 'CLOSED_LOOP') {
      showToast('偵測到封閉迴路，無法自動推移下游管線，請先拆開迴路其中一個接點');
      setPipeLenDraft(formatMetersInUnit(currentM, lineUnit));
    }
  };

  const handleTextSizeChange = (raw: string) => {
    setTextSizeDraft(raw);
  };

  const commitTextSizeDraft = () => {
    if (!singleTextEl || allLocked) return;
    const val = parseInt(textSizeDraft, 10);
    const curSize = singleTextEl.fontSize || 14;
    if (!Number.isFinite(val) || val <= 0) {
      setTextSizeDraft(String(curSize));
      return;
    }
    const clamped = Math.max(8, Math.min(72, val));
    setTextSizeDraft(String(clamped));
    if (clamped === curSize) return;
    updateSelectedProps({ fontSize: clamped }, true);
  };

  const canQuickEditPipeLength =
    workspaceMode === 'STAMP' &&
    !drawLineMetrics &&
    !drawCurveMetrics &&
    !singlePolygonEl &&
    !singleTextEl &&
    Boolean(singleResizablePipeInfo);

  const lineReadoutText = (() => {
    if (!drawLineMetrics) return '';
    const mVal = pxToMeters(drawLineMetrics.lengthPx, { scaleCm, scaleM }).toFixed(2);
    const cmVal = (drawLineMetrics.lengthPx / PX_PER_CM).toFixed(2);
    const mmVal = ((drawLineMetrics.lengthPx / PX_PER_CM) * 10).toFixed(1);
    if (lineUnit === 'm') return `= ${cmVal} cm · ${mmVal} mm`;
    if (lineUnit === 'cm') return `= ${mVal} m · ${mmVal} mm`;
    return `= ${cmVal} cm · ${mVal} m`;
  })();

  const curveArcReadoutText = (() => {
    if (!drawCurveMetrics) return '';
    const mVal = pxToMeters(drawCurveMetrics.arcLengthPx, { scaleCm, scaleM }).toFixed(2);
    const cmVal = (drawCurveMetrics.arcLengthPx / PX_PER_CM).toFixed(2);
    return `弧長 ${mVal} m (${cmVal} cm)`;
  })();

  const polygonReadoutText = (() => {
    if (!polygonDims) return '';
    if (polygonDims.sides === 0) {
      if (polygonDims.isEllipse) {
        return `${formatLineLengthValue(polygonDims.w, lineUnit)} × ${formatLineLengthValue(polygonDims.h, lineUnit)} ${lineUnit}`;
      }
      return `直徑 ${formatLineLengthValue(polygonDims.r * 2, lineUnit)} ${lineUnit}`;
    }
    if (polygonDims.sides === 4) {
      return `${formatLineLengthValue(polygonDims.w, lineUnit)} × ${formatLineLengthValue(polygonDims.h, lineUnit)} ${lineUnit}`;
    }
    const sidePx = getPolygonSideLengthPx(polygonDims.sides, polygonDims.r);
    return `單邊長 ${formatLineLengthValue(sidePx, lineUnit)} ${lineUnit}`;
  })();

  const drawerTitle =
    singleEl && singleDef?.isFrame
      ? '圖框屬性'
      : workspaceMode === 'DRAW'
        ? '物件屬性'
        : '圖塊屬性';

  const handleDrawerDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button')) return;
    if (!drawerRenderLayout) return;
    e.stopPropagation();
    e.preventDefault();
    drawerDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft: drawerRenderLayout.left,
      startTop: drawerRenderLayout.top,
    };
    setIsDraggingDrawer(true);
  };

  return (
    <>
      <div
        id="floating-prop-bar"
        ref={barRef}
        className={`no-print absolute z-30 flex ${
          positionStyle.secondaryPlacement === 'below' ? 'flex-col-reverse' : 'flex-col'
        } items-center gap-1.5 max-w-[95vw] transition-[left,top] duration-150 ease-out ${
          isHoldingDraw ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
        style={{
          left: positionStyle.left,
          top: positionStyle.top,
          transform: 'translateX(-50%)',
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
      {/* 對齊展開小面板（點擊第二層「對齊」鍵展開：多選 6 向對齊＋等距均分 ／ 文字靠左・置中・靠右） */}
      {secondaryBarOpen && alignMenuOpen && showAlignControl && (
        <div
          id="floating-align-popover"
          className="flex flex-col items-stretch bg-white/98 backdrop-blur-md border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/12 px-2 py-1.5 gap-1.5 max-w-[95vw]"
        >
          {canAlignMulti && (
            <div className="flex flex-wrap items-center justify-center gap-0.5">
              {(['left', 'centerX', 'right'] as ObjectAlignAction[]).map((action) => (
                <button
                  key={action}
                  type="button"
                  disabled={allLocked}
                  onClick={() => handleAlignObjects(action)}
                  data-tooltip={OBJECT_ALIGN_LABELS[action]}
                  data-tooltip-pos="top"
                  aria-label={OBJECT_ALIGN_LABELS[action]}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 hover:bg-blue-50 hover:text-blue-700 active:scale-95 disabled:opacity-35 transition"
                >
                  <AlignActionIcon action={action} className="w-[18px] h-[18px]" />
                </button>
              ))}
              <div className="w-px h-4 bg-slate-200 mx-0.5 shrink-0" />
              {(['top', 'centerY', 'bottom'] as ObjectAlignAction[]).map((action) => (
                <button
                  key={action}
                  type="button"
                  disabled={allLocked}
                  onClick={() => handleAlignObjects(action)}
                  data-tooltip={OBJECT_ALIGN_LABELS[action]}
                  data-tooltip-pos="top"
                  aria-label={OBJECT_ALIGN_LABELS[action]}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 hover:bg-blue-50 hover:text-blue-700 active:scale-95 disabled:opacity-35 transition"
                >
                  <AlignActionIcon action={action} className="w-[18px] h-[18px]" />
                </button>
              ))}
              <div className="w-px h-4 bg-slate-200 mx-0.5 shrink-0" />
              {(['distributeH', 'distributeV'] as ObjectAlignAction[]).map((action) => (
                <button
                  key={action}
                  type="button"
                  disabled={allLocked || !canDistributeMulti}
                  onClick={() => handleAlignObjects(action)}
                  data-tooltip={
                    canDistributeMulti
                      ? OBJECT_ALIGN_LABELS[action]
                      : `${OBJECT_ALIGN_LABELS[action]}（需選取 3 個以上物件）`
                  }
                  data-tooltip-pos="top"
                  aria-label={OBJECT_ALIGN_LABELS[action]}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 active:scale-95 disabled:opacity-30 transition"
                >
                  <AlignActionIcon action={action} className="w-[18px] h-[18px]" />
                </button>
              ))}
            </div>
          )}

          {canAlignMulti && hasDrawTextSelected && (
            <div className="h-px bg-slate-200/80 w-full" />
          )}

          {hasDrawTextSelected && (
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[10.5px] font-semibold text-slate-500 shrink-0">文字對齊</span>
              <div
                role="group"
                aria-label="文字段落對齊"
                className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50/90 p-0.5 gap-0.5"
              >
                {TEXT_ALIGN_OPTIONS.map((opt) => {
                  const active = uniformTextAlign === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={allLocked}
                      onClick={() => handleApplyTextAlign(opt.id)}
                      data-tooltip={`文字${opt.label}對齊`}
                      data-tooltip-pos="top"
                      aria-label={`文字${opt.label}對齊`}
                      aria-pressed={active}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-35 ${
                        active
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      <TextAlignIcon mode={opt.id} className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 第二層（次要操作列）：收納群組、鎖定、刪除、對齊、三向鎖定、快速尺寸與屬性面板入口 */}
      {secondaryBarOpen && (
      <div className="flex flex-wrap items-center justify-center bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl shadow-lg px-1.5 py-1 gap-1 max-w-[95vw] [&>*]:shrink-0">
        {/* 多選或自訂圖塊時自動顯示：鎖定群組 / 解除群組（拆解自訂圖塊） */}
        {showGroupBtn && (
          <button
            type="button"
            onClick={() => {
              if (canUngroupCustomBlock && singleEl) {
                const count = ungroupCustomBlock(singleEl.id, customBlocks, blockMetadata);
                if (count > 0) {
                  showToast(`已解除圖塊群組（拆解為 ${count} 個獨立物件）`);
                } else {
                  showToast('此圖塊無法再拆解');
                }
                return;
              }
              const res = toggleGroupSelected();
              if (res === 'grouped') showToast('已鎖定群組');
              if (res === 'ungrouped') showToast('已解除群組');
            }}
            data-tooltip={
              canUngroupCustomBlock
                ? '解除圖塊群組 (Ctrl+G)'
                : isSingleGroup
                  ? '解除群組 (Ctrl+G)'
                  : '鎖定群組 (Ctrl+G)'
            }
            data-tooltip-pos="top"
            aria-label="群組切換"
            className={`w-[34px] h-[34px] rounded-lg flex items-center justify-center transition ${
              isGroupedVisual
                ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <rect x="3" y="3" width="7" height="7" rx="1.5" fill={isGroupedVisual ? 'currentColor' : 'none'} />
              <rect x="14" y="14" width="7" height="7" rx="1.5" fill={isGroupedVisual ? 'currentColor' : 'none'} />
              <path d="M10 6.5h4.5a3 3 0 0 1 3 3V14M14 17.5H9.5a3 3 0 0 1-3-3V10" />
            </svg>
          </button>
        )}

        {/* 鎖定 / 解鎖（鎖定時鎖頭必須封閉且實心反黑） */}
        <button
          type="button"
          onClick={() => {
            const locked = toggleLockSelected();
            showToast(locked ? '已鎖定物件位置' : '已解鎖物件');
          }}
          data-tooltip={allLocked ? '解鎖位置' : '鎖定位置'}
          data-tooltip-pos="top"
          aria-label={allLocked ? '解鎖位置' : '鎖定位置'}
          aria-pressed={allLocked}
          className={`w-[34px] h-[34px] rounded-lg flex items-center justify-center transition ${
            allLocked
              ? 'bg-slate-950 text-white shadow-xs hover:bg-slate-800'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          {allLocked ? (
            /* 鎖定狀態：鎖頭完全封閉且實心反黑 */
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
              <path
                d="M7 11V7a5 5 0 0 1 10 0v4"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <rect x="4" y="10.5" width="16" height="11" rx="2.5" fill="currentColor" />
              <circle cx="12" cy="15.5" r="1.4" fill="#020617" />
              <path d="M12 16.5v2" stroke="#020617" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          ) : (
            /* 未鎖定狀態：開啟線框鎖頭 */
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 7.4-2" strokeLinecap="round" />
            </svg>
          )}
        </button>

        {/* 刪除 */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => {
            deleteSelected();
            showToast('已刪除選取物件');
          }}
          data-tooltip="刪除 (Del)"
          data-tooltip-pos="top"
          aria-label="刪除"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35 transition"
        >
          <Trash2 className="w-5 h-5" />
        </button>

        {/* 對齊展開鍵（多選 ≥2 物件可 6 向對齊／均分；選取文字可切換靠左／置中／靠右） */}
        {showAlignControl && (
          <button
            type="button"
            disabled={allLocked}
            onClick={() => setAlignMenuOpen((prev) => !prev)}
            data-tooltip={
              canAlignMulti && hasDrawTextSelected
                ? '對齊與文字對齊（靠左／置中／靠右／上下／均分）'
                : canAlignMulti
                  ? '物件對齊與均分（6 向對齊／水平垂直均分）'
                  : '文字對齊（靠左／置中／靠右）'
            }
            data-tooltip-pos="top"
            aria-label="對齊功能"
            aria-expanded={alignMenuOpen}
            className={`relative w-[34px] h-[34px] rounded-lg flex items-center justify-center transition disabled:opacity-35 ${
              alignMenuOpen
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {canAlignMulti ? (
              <AlignActionIcon action="left" className="w-[19px] h-[19px]" />
            ) : (
              <TextAlignIcon mode={uniformTextAlign ?? 'center'} className="w-[18px] h-[18px]" />
            )}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute right-[3px] bottom-[3px] w-0 h-0 border-l-[4px] border-l-transparent border-b-[4px] ${
                alignMenuOpen ? 'border-b-white/85' : 'border-b-slate-400'
              }`}
            />
          </button>
        )}

        {/* 三向角度鎖定開關（僅貼圖區使用，繪圖區不使用三向鎖定） */}
        {workspaceMode === 'STAMP' && (
          <button
            type="button"
            onClick={() => {
              toggleTriAxisLock();
              showToast(
                triAxisLock
                  ? '已關閉三向角度鎖定（旋轉改為自由 ±15°）'
                  : '已開啟三向角度鎖定（0° / 45° / 90° / 180° / 225° / 270° 循環）'
              );
            }}
            data-tooltip={
              triAxisLock
                ? '三向角度鎖定：已開啟（─ │ ╱ 循環，點擊改為自由 ±15°）'
                : '三向角度鎖定：已關閉（自由 ±15°，點擊恢復三向鎖定）'
            }
            data-tooltip-pos="top"
            aria-label={triAxisLock ? '三向角度鎖定已開啟' : '三向角度鎖定已關閉'}
            aria-pressed={triAxisLock}
            className={`w-[34px] h-[34px] rounded-lg border flex items-center justify-center transition shrink-0 ${
              triAxisLock
                ? 'border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100'
                : 'border-transparent text-slate-500 hover:bg-slate-100'
            }`}
          >
            {triAxisLock ? (
              <svg
                className="w-[18px] h-[18px]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              >
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="12" y1="4" x2="12" y2="20" />
                <line x1="6" y1="18" x2="18" y2="6" />
              </svg>
            ) : (
              <svg
                className="w-[18px] h-[18px]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              >
                <circle cx="12" cy="12" r="8" strokeDasharray="3 3" />
                <line x1="12" y1="12" x2="18" y2="7" />
                <circle cx="12" cy="12" r="1.5" fill="currentColor" />
              </svg>
            )}
          </button>
        )}

        <div className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" />

        {/* 繪圖區尺寸輸入框已移至第一層（貼圖區仍於此保留填色樣式與管長） */}

        {allFillRegions && leadFillEl && (
          <div
            role="group"
            aria-label="快速切換填充樣式"
            className="flex items-center h-[34px] rounded-lg border border-slate-200 bg-slate-50/90 p-0.5 gap-0.5 shrink-0"
          >
            {FILL_PATTERN_OPTIONS.map((opt) => {
              const active = leadFillPattern === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={allLocked}
                  onClick={() => handleApplyFillPattern(opt.id)}
                  data-tooltip={`填充樣式：${opt.label}`}
                  data-tooltip-pos="top"
                  aria-label={`切換為${opt.label}`}
                  aria-pressed={active}
                  className={`w-7 h-7 rounded-md flex items-center justify-center transition disabled:opacity-40 ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  <FillPatternIcon
                    pattern={opt.id}
                    color={active ? '#ffffff' : leadFillColor}
                    className="w-4 h-4"
                  />
                </button>
              );
            })}
          </div>
        )}

        {canQuickEditPipeLength && singleResizablePipeInfo && (
          <div className="flex items-center gap-1 shrink-0">
            <div
              data-tooltip={`變更管長 (${getDimensionUnitLabel(lineUnit)}) — 固定 ${singleResizablePipeInfo.fixedEndIndex === 0 ? 'A 端' : 'B 端'}、連動推移下游（最小 1mm）`}
              data-tooltip-pos="top"
              className={`flex items-center h-[34px] rounded-lg border px-1 gap-0.5 shrink-0 transition ${
                allLocked
                  ? 'border-slate-200 bg-slate-100/70 opacity-45'
                  : 'border-slate-200 bg-slate-50/90 hover:border-slate-300 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/20'
              }`}
            >
              <input
                type="number"
                inputMode="decimal"
                step={getStepForUnit(lineUnit)}
                min={getMinLengthForUnit(lineUnit)}
                max={metersToUnitValue(MAX_PIPE_LENGTH_M, lineUnit)}
                disabled={allLocked}
                value={pipeLenDraft}
                onFocus={(e) => {
                  pipeLenFocusedRef.current = true;
                  e.currentTarget.select();
                }}
                onBlur={() => {
                  if (!pipeLenFocusedRef.current) return;
                  pipeLenFocusedRef.current = false;
                  commitPipeLenDraft();
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    pipeLenFocusedRef.current = false;
                    commitPipeLenDraft();
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    pipeLenFocusedRef.current = false;
                    setPipeLenDraft(formatMetersInUnit(leadEl.lengthM || 1, lineUnit));
                    e.currentTarget.blur();
                  }
                }}
                onChange={(e) => handlePipeLenChange(e.target.value)}
                aria-label={`變更管長（${getDimensionUnitLabel(lineUnit)}）`}
                className="w-[46px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button
                type="button"
                disabled={allLocked}
                onClick={cycleLineUnit}
                data-tooltip="點擊切換預設單位（mm / cm / M）"
                data-tooltip-pos="top"
                aria-label={`目前單位 ${getDimensionUnitLabel(lineUnit)}，點擊切換單位`}
                className="px-1 py-0.5 rounded text-[10px] font-mono font-bold text-blue-600 hover:bg-blue-100/80 disabled:opacity-40 transition"
              >
                {getDimensionUnitLabel(lineUnit)}
              </button>
            </div>
            {singleResizablePipeInfo.canToggleAnchor && (
              <button
                type="button"
                disabled={allLocked}
                onClick={() => {
                  togglePipeFixedEnd(singleResizablePipeInfo.el.id);
                  const nextLabel = singleResizablePipeInfo.fixedEndIndex === 0 ? 'B 端' : 'A 端';
                  showToast(`已切換固定端為 ${nextLabel}（另一端將連動推移下游）`);
                }}
                data-tooltip={`目前固定 ${singleResizablePipeInfo.fixedEndIndex === 0 ? 'A 端' : 'B 端'}（點擊切換固定端 A ⇄ B）`}
                data-tooltip-pos="top"
                aria-label="切換管段固定端"
                className="h-[34px] px-1.5 rounded-lg border border-slate-200 bg-slate-50/90 hover:bg-blue-50 hover:border-blue-300 text-[10px] font-mono font-bold text-slate-700 hover:text-blue-700 flex items-center gap-0.5 disabled:opacity-35 transition shrink-0"
              >
                <span>{singleResizablePipeInfo.fixedEndIndex === 0 ? '定A' : '定B'}</span>
                <ArrowLeftRight className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {/* 按需展開屬性區（繪圖區：物件屬性區；貼圖區：進階屬性面板） */}
        <button
          type="button"
          onClick={toggleFloatDetails}
          data-tooltip={
            workspaceMode === 'DRAW'
              ? '物件屬性區'
              : materialState.showIncompleteHint
                ? `進階屬性面板（屬性未完成：缺 ${materialState.missingFields.join('、')}）`
                : '進階屬性面板'
          }
          data-tooltip-pos="top"
          aria-label={workspaceMode === 'DRAW' ? '物件屬性區' : '進階屬性面板'}
          className={`relative w-[34px] h-[34px] rounded-lg flex items-center justify-center transition ${
            floatDetailsOpen
              ? 'bg-blue-600 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <SlidersHorizontal className="w-5 h-5" />
          {workspaceMode === 'STAMP' && materialState.showIncompleteHint && !floatDetailsOpen && (
            <span
              className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white"
              aria-hidden="true"
            />
          )}
        </button>
      </div>
      )}

      {/* 同組圖塊多出口循環切換按鈕（剛點擊自動吸附且存在 2 個以上合法出口時顯示） */}
      {workspaceMode === 'STAMP' &&
        lastSnapChainSession &&
        selectedIds.length === 1 &&
        lastSnapChainSession.placedElId === selectedIds[0] &&
        lastSnapChainSession.candidates.length > 1 && (
          <button
            type="button"
            onClick={() => {
              const ok = cycleLastSnapChainCandidate(customBlocks, blockMetadata);
              if (ok) {
                const learned = learnSnapCorrectionIfEligible({ silentToast: true });
                const nextIdx =
                  (lastSnapChainSession.activeIndex + 1) % lastSnapChainSession.candidates.length;
                showToast(
                  learned
                    ? `已換接下一個點位 (${nextIdx + 1}/${lastSnapChainSession.candidates.length})，已記憶此對接姿態`
                    : `已換接下一個點位 (${nextIdx + 1}/${lastSnapChainSession.candidates.length})`
                );
              }
            }}
            data-tooltip="切換吸附至另一個合法公母出口"
            data-tooltip-pos="top"
            className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-600 text-white text-xs font-semibold shadow-md hover:bg-blue-700 active:scale-95 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>
              換接下一個點位 ({lastSnapChainSession.activeIndex + 1}/
              {lastSnapChainSession.candidates.length})
            </span>
          </button>
        )}

      {/* 第一層（主操作列）：僅保留 5 個核心按鈕（複製、水平翻轉、垂直翻轉、逆時針旋轉、順時針旋轉）+ 展開第二層切換鍵 */}
      <div className="flex flex-wrap items-center justify-center bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl shadow-lg px-1.5 py-1 gap-1 max-w-[95vw] [&>*]:shrink-0">
        {/* 1. 複製 */}
        <button
          type="button"
          onClick={() => {
            duplicateSelected();
            showToast('已複製物件');
          }}
          data-tooltip="複製 (Ctrl+D)"
          data-tooltip-pos="top"
          aria-label="複製"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 transition"
        >
          <Copy className="w-5 h-5" />
        </button>

        {/* 2. 水平翻轉（左右翻轉；已接合時以接合點為軸心） */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => {
            mirrorSelected('X', customBlocks, blockMetadata);
            learnSnapCorrectionIfEligible({ force: true });
          }}
          data-tooltip="水平翻轉（已接合時固定接合點）"
          data-tooltip-pos="top"
          aria-label="水平翻轉"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="2.5 2" />
            <polygon points="9,6 4,18 9,18" fill="currentColor" />
            <polygon points="15,6 20,18 15,18" fill="none" />
          </svg>
        </button>

        {/* 3. 垂直翻轉（上下翻轉；已接合時以接合點為軸心） */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => {
            mirrorSelected('Y', customBlocks, blockMetadata);
            learnSnapCorrectionIfEligible({ force: true });
          }}
          data-tooltip="垂直翻轉（已接合時固定接合點）"
          data-tooltip-pos="top"
          aria-label="垂直翻轉"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <line x1="3" y1="12" x2="21" y2="12" strokeDasharray="2.5 2" />
            <polygon points="6,9 18,4 18,9" fill="currentColor" />
            <polygon points="6,15 18,20 18,15" fill="none" />
          </svg>
        </button>

        {/* 4. 旋轉鎖定開關（點擊僅切換可旋轉 / 鎖定旋轉狀態，預設解鎖可旋轉） */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => {
            const locked = toggleRotationLockSelected();
            showToast(
              locked
                ? '已鎖定旋轉（隱藏旋轉控點，避免誤觸）'
                : '已解鎖旋轉（可拖曳畫布旋轉控制柄）'
            );
          }}
          data-tooltip={
            allRotationLocked
              ? '旋轉已鎖定（點擊解鎖旋轉）'
              : '旋轉已解鎖（點擊鎖定旋轉）'
          }
          data-tooltip-pos="top"
          aria-label={allRotationLocked ? '旋轉已鎖定，點擊解鎖' : '旋轉已解鎖，點擊鎖定'}
          aria-pressed={!allRotationLocked}
          className={`relative w-[34px] h-[34px] rounded-lg border flex items-center justify-center transition disabled:opacity-35 shrink-0 ${
            allRotationLocked
              ? 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700'
              : 'border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100'
          }`}
        >
          <RotateCw className="w-[18px] h-[18px]" />
          {allRotationLocked && (
            <span
              className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-slate-950 text-white border border-white flex items-center justify-center"
              aria-hidden="true"
            >
              <svg className="w-2 h-2" viewBox="0 0 24 24" fill="currentColor">
                <path d="M17 10h-1V7a4 4 0 0 0-8 0v3H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2Zm-7-3a2 2 0 1 1 4 0v3h-4V7Z" />
              </svg>
            </span>
          )}
        </button>

        {/* 5. 拉伸鎖定開關（點擊僅切換可拉伸 / 鎖定拉伸狀態，預設鎖定禁止拉伸） */}
        <button
          type="button"
          disabled={allLocked}
          aria-disabled={allLocked || !hasStretchableSelected}
          onClick={() => {
            if (!hasStretchableSelected) {
              showToast('此圖塊為固定尺寸，不支援拉伸');
              return;
            }
            const unlocked = toggleStretchUnlockSelected();
            showToast(
              unlocked
                ? '已解鎖拉伸（可單指拖曳兩端藍色控點）'
                : '已鎖定拉伸（單指拖曳僅整體移動）'
            );
          }}
          data-tooltip={
            !hasStretchableSelected
              ? '此圖塊為固定尺寸，不支援拉伸'
              : allStretchUnlocked
                ? '拉伸已解鎖（點擊鎖定拉伸）'
                : '拉伸已鎖定（點擊解鎖端點拉伸）'
          }
          data-tooltip-pos="top"
          aria-label={
            !hasStretchableSelected
              ? '固定尺寸不支援拉伸'
              : allStretchUnlocked
                ? '拉伸已解鎖，點擊鎖定'
                : '拉伸已鎖定，點擊解鎖'
          }
          aria-pressed={hasStretchableSelected && allStretchUnlocked}
          className={`relative w-[34px] h-[34px] rounded-lg border flex items-center justify-center transition disabled:opacity-35 shrink-0 ${
            !hasStretchableSelected
              ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
              : allStretchUnlocked
                ? 'border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100'
                : 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700'
          }`}
        >
          <ArrowLeftRight className="w-[18px] h-[18px]" />
          {hasStretchableSelected && !allStretchUnlocked && (
            <span
              className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-slate-950 text-white border border-white flex items-center justify-center"
              aria-hidden="true"
            >
              <svg className="w-2 h-2" viewBox="0 0 24 24" fill="currentColor">
                <path d="M17 10h-1V7a4 4 0 0 0-8 0v3H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2Zm-7-3a2 2 0 1 1 4 0v3h-4V7Z" />
              </svg>
            </span>
          )}
        </button>

        {/* 6. 規格快速選擇：單選管線為（Ø [主口徑] - [M數] M），其餘為（Ø [主口徑] x [支口徑]） */}
        {materialState.hasMaterialAttrs && (
          <div
            className="flex items-center gap-0.5 px-1 h-[34px] rounded-lg border border-slate-200 bg-slate-50/80"
            title={
              !isMultiBatch && singleEl && isLeadPipeBlock
                ? '快速選擇管徑與輸入管線標示長度（M 數，與文字屬性即時同步）'
                : '快速選擇規格（主口徑 × 支口徑）'
            }
          >
            <span className="text-[11px] font-mono font-bold text-slate-500 pl-0.5 select-none">
              Ø
            </span>
            <select
              disabled={allLocked}
              aria-label="浮動列快速選擇規格-主口徑"
              value={displayedSpecPart1}
              onChange={(e) => handleFirstLayerSpecSelect(1, e.target.value)}
              className={`h-[26px] min-w-[46px] max-w-[62px] px-1 rounded border bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400 ${
                !displayedSpecPart1.trim() ? 'border-amber-400 text-slate-500' : 'border-slate-300 text-slate-800'
              }`}
            >
              <option value="">主口徑</option>
              {displayedSpecPart1 &&
                !(COMMON_SPEC_PRESETS as readonly string[]).includes(displayedSpecPart1) && (
                  <option value={displayedSpecPart1}>{displayedSpecPart1}</option>
                )}
              {COMMON_SPEC_PRESETS.map((token) => (
                <option key={`fl-p1-${token}`} value={token}>
                  {token}
                </option>
              ))}
            </select>
            {!isMultiBatch && singleEl && isLeadPipeBlock ? (
              <>
                <span className="text-[11px] font-mono font-bold text-slate-400 select-none">
                  -
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={allLocked}
                  value={pipeLabelLenDraft}
                  placeholder="M數"
                  onFocus={(e) => {
                    pipeLabelLenFocusedRef.current = true;
                    pipeLabelLenHistoryPushedRef.current = false;
                    e.currentTarget.select();
                  }}
                  onBlur={() => {
                    if (!pipeLabelLenFocusedRef.current) return;
                    pipeLabelLenFocusedRef.current = false;
                    commitPipeLabelLenDraft();
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      pipeLabelLenFocusedRef.current = false;
                      commitPipeLabelLenDraft();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      pipeLabelLenFocusedRef.current = false;
                      pipeLabelLenHistoryPushedRef.current = false;
                      setPipeLabelLenDraft(getCurrentPipeLenToken());
                      e.currentTarget.blur();
                    }
                  }}
                  onChange={(e) => handlePipeLabelLenChange(e.target.value)}
                  aria-label="浮動列管線標示長度（M數）"
                  className={`h-[26px] w-[46px] px-1 rounded border bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400 ${
                    !normalizePipeLengthNumber(pipeLabelLenDraft)
                      ? 'border-amber-400 text-slate-800'
                      : 'border-slate-300 text-slate-800'
                  }`}
                />
                <span className="text-[10px] font-mono font-bold text-blue-700 pr-0.5 select-none">
                  M
                </span>
              </>
            ) : (
              <>
                <span className="text-[10px] font-mono font-bold text-slate-400 select-none">
                  x
                </span>
                <select
                  disabled={allLocked}
                  aria-label="浮動列快速選擇規格-支口徑"
                  value={displayedSpecPart2}
                  onChange={(e) => handleFirstLayerSpecSelect(2, e.target.value)}
                  className="h-[26px] min-w-[42px] max-w-[56px] px-1 rounded border border-slate-300 bg-white text-[11px] font-mono font-semibold text-slate-800 text-center focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">無</option>
                  {displayedSpecPart2 &&
                    !(COMMON_SPEC_PRESETS as readonly string[]).includes(displayedSpecPart2) && (
                      <option value={displayedSpecPart2}>{displayedSpecPart2}</option>
                    )}
                  {COMMON_SPEC_PRESETS.map((token) => (
                    <option
                      key={`fl-p2-${token}`}
                      value={token}
                      disabled={isSpecQuickPickTokenDisabled(
                        token,
                        [displayedSpecPart1, displayedSpecPart2],
                        2
                      )}
                    >
                      {token}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        )}

        {/* 繪圖區：第一層直接顯示快速尺寸輸入（移除標註顯示/隱藏鈕）；貼圖區維持標註顯示/隱藏鈕 */}
        {workspaceMode === 'DRAW' ? (
          <>
        {/* 快速變更尺寸輸入框（直線／管線 M 數／矩形／圓形／文字） */}
        {drawLineMetrics && (
          <div
            data-tooltip={`快速修改直線尺寸（目前 ${lineLengthDraft} ${lineUnit} ${lineReadoutText}）`}
            data-tooltip-pos="top"
            className={`flex items-center h-[34px] rounded-lg border px-1 gap-0.5 shrink-0 transition ${
              allLocked
                ? 'border-slate-200 bg-slate-100/70 opacity-45'
                : 'border-slate-200 bg-slate-50/90 hover:border-slate-300 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/20'
            }`}
          >
            <input
              type="number"
              inputMode="decimal"
              step={lineUnit === 'mm' ? 1 : 0.1}
              min={lineUnit === 'mm' ? 0.5 : 0.01}
              disabled={allLocked}
              value={lineLengthDraft}
              onFocus={(e) => {
                lineLengthFocusedRef.current = true;
                e.currentTarget.select();
              }}
              onBlur={() => {
                if (!lineLengthFocusedRef.current) return;
                lineLengthFocusedRef.current = false;
                commitLineLengthDraft();
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  lineLengthFocusedRef.current = false;
                  commitLineLengthDraft();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  lineLengthFocusedRef.current = false;
                  setLineLengthDraft(formatLineLengthValue(drawLineMetrics.lengthPx, lineUnit));
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => handleLineLengthDraftChange(e.target.value)}
              aria-label="直線長度尺寸"
              className="w-[46px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              disabled={allLocked}
              onClick={cycleLineUnit}
              data-tooltip="點擊切換單位（m / cm / mm）"
              data-tooltip-pos="top"
              aria-label={`目前單位 ${lineUnit}，點擊切換單位`}
              className="px-1 py-0.5 rounded text-[10px] font-mono font-bold text-blue-600 hover:bg-blue-100/80 disabled:opacity-40 transition"
            >
              {lineUnit}
            </button>
          </div>
        )}

        {drawCurveMetrics && (
          <div
            data-tooltip={`快速修改曲線弦長與彎度（${curveArcReadoutText}）`}
            data-tooltip-pos="top"
            className={`flex items-center h-[34px] rounded-lg border px-1 gap-0.5 shrink-0 transition ${
              allLocked
                ? 'border-slate-200 bg-slate-100/70 opacity-45'
                : 'border-slate-200 bg-slate-50/90 hover:border-slate-300 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/20'
            }`}
          >
            <input
              type="number"
              inputMode="decimal"
              step={lineUnit === 'mm' ? 1 : 0.1}
              min={lineUnit === 'mm' ? 1 : 0.05}
              disabled={allLocked}
              value={curveChordDraft}
              onFocus={(e) => {
                curveChordFocusedRef.current = true;
                e.currentTarget.select();
              }}
              onBlur={() => {
                if (!curveChordFocusedRef.current) return;
                curveChordFocusedRef.current = false;
                commitCurveChordDraft();
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  curveChordFocusedRef.current = false;
                  commitCurveChordDraft();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  curveChordFocusedRef.current = false;
                  setCurveChordDraft(formatLineLengthValue(drawCurveMetrics.chordPx, lineUnit));
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => handleCurveChordChange(e.target.value)}
              aria-label="曲線弦長"
              className="w-[40px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span className="text-[10px] text-amber-600 font-semibold" title="彎度高">⌒</span>
            <input
              type="number"
              inputMode="decimal"
              step={lineUnit === 'mm' ? 1 : 0.1}
              disabled={allLocked}
              value={curveBendDraft}
              onFocus={(e) => {
                curveBendFocusedRef.current = true;
                e.currentTarget.select();
              }}
              onBlur={() => {
                if (!curveBendFocusedRef.current) return;
                curveBendFocusedRef.current = false;
                commitCurveBendDraft();
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  curveBendFocusedRef.current = false;
                  commitCurveBendDraft();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  curveBendFocusedRef.current = false;
                  setCurveBendDraft(formatLineLengthValue(drawCurveMetrics.bendPx, lineUnit));
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => handleCurveBendChange(e.target.value)}
              aria-label="曲線彎度"
              className="w-[40px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              disabled={allLocked}
              onClick={cycleLineUnit}
              data-tooltip="點擊切換單位（m / cm / mm）"
              data-tooltip-pos="top"
              aria-label={`目前單位 ${lineUnit}，點擊切換單位`}
              className="px-1 py-0.5 rounded text-[10px] font-mono font-bold text-blue-600 hover:bg-blue-100/80 disabled:opacity-40 transition"
            >
              {lineUnit}
            </button>
          </div>
        )}

        {singlePolygonEl && polygonDims && (
          <div
            data-tooltip={`多邊形產生器：輸入邊數（0＝圓形，3～64＝多邊形）與尺寸（目前：${getPolygonShapeLabel(polygonDims.sides)}）`}
            data-tooltip-pos="top"
            className={`flex items-center h-[34px] rounded-lg border px-1 gap-0.5 shrink-0 transition ${
              allLocked
                ? 'border-slate-200 bg-slate-100/70 opacity-45'
                : 'border-slate-200 bg-slate-50/90 hover:border-slate-300 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/20'
            }`}
          >
            {/* 一鍵切換圓形 (0) / 三角形 (3) */}
            <button
              type="button"
              disabled={allLocked}
              onClick={() => applyPolygonSidesPreset(polygonDims.sides === 0 ? 3 : 0)}
              data-tooltip={polygonDims.sides === 0 ? '目前：圓形（點擊切換回三角形）' : '一鍵切換為圓形'}
              data-tooltip-pos="top"
              aria-label={polygonDims.sides === 0 ? '切換為三角形' : '切換為圓形'}
              className={`w-[22px] h-[22px] rounded text-[11px] font-bold flex items-center justify-center transition disabled:opacity-40 ${
                polygonDims.sides === 0
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-blue-100/80 hover:text-blue-700'
              }`}
            >
              ○
            </button>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_POLYGON_SIDES}
              step={1}
              disabled={allLocked}
              value={polygonSidesDraft}
              onFocus={(e) => {
                polygonSidesFocusedRef.current = true;
                e.currentTarget.select();
              }}
              onBlur={() => {
                if (!polygonSidesFocusedRef.current) return;
                polygonSidesFocusedRef.current = false;
                commitPolygonSidesDraft();
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  polygonSidesFocusedRef.current = false;
                  commitPolygonSidesDraft();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  polygonSidesFocusedRef.current = false;
                  setPolygonSidesDraft(String(polygonDims.sides));
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => handlePolygonSidesChange(e.target.value)}
              aria-label="多邊形邊數"
              className="w-[26px] bg-transparent text-xs font-mono font-bold text-indigo-700 text-center focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span className="text-[10px] text-slate-400 font-semibold pr-0.5">邊</span>
            <div className="w-px h-4 bg-slate-200 mx-0.5" />
            {polygonDims.sides === 4 || (polygonDims.sides === 0 && polygonDims.isEllipse) ? (
              <>
                <input
                  type="number"
                  inputMode="decimal"
                  step={lineUnit === 'mm' ? 1 : 0.1}
                  min={lineUnit === 'mm' ? 1 : 0.1}
                  disabled={allLocked}
                  value={rectWDraft}
                  onFocus={(e) => {
                    rectWFocusedRef.current = true;
                    e.currentTarget.select();
                  }}
                  onBlur={() => {
                    if (!rectWFocusedRef.current) return;
                    rectWFocusedRef.current = false;
                    commitRectDimDraft('w');
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      rectWFocusedRef.current = false;
                      commitRectDimDraft('w');
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      rectWFocusedRef.current = false;
                      setRectWDraft(formatLineLengthValue(polygonDims.w, lineUnit));
                      e.currentTarget.blur();
                    }
                  }}
                  onChange={(e) => handleRectDimChange('w', e.target.value)}
                  aria-label="四邊形寬度"
                  className="w-[38px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="text-[10px] text-slate-400 font-semibold">×</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step={lineUnit === 'mm' ? 1 : 0.1}
                  min={lineUnit === 'mm' ? 1 : 0.1}
                  disabled={allLocked}
                  value={rectHDraft}
                  onFocus={(e) => {
                    rectHFocusedRef.current = true;
                    e.currentTarget.select();
                  }}
                  onBlur={() => {
                    if (!rectHFocusedRef.current) return;
                    rectHFocusedRef.current = false;
                    commitRectDimDraft('h');
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      rectHFocusedRef.current = false;
                      commitRectDimDraft('h');
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      rectHFocusedRef.current = false;
                      setRectHDraft(formatLineLengthValue(polygonDims.h, lineUnit));
                      e.currentTarget.blur();
                    }
                  }}
                  onChange={(e) => handleRectDimChange('h', e.target.value)}
                  aria-label="四邊形高度"
                  className="w-[38px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </>
            ) : (
              <>
                <span className="text-[10px] text-slate-400 font-mono font-semibold pl-0.5">r</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step={lineUnit === 'mm' ? 1 : 0.1}
                  min={lineUnit === 'mm' ? 1 : 0.1}
                  disabled={allLocked}
                  value={circleRDraft}
                  onFocus={(e) => {
                    circleRFocusedRef.current = true;
                    e.currentTarget.select();
                  }}
                  onBlur={() => {
                    if (!circleRFocusedRef.current) return;
                    circleRFocusedRef.current = false;
                    commitCircleRDraft();
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      circleRFocusedRef.current = false;
                      commitCircleRDraft();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      circleRFocusedRef.current = false;
                      setCircleRDraft(formatLineLengthValue(polygonDims.r, lineUnit));
                      e.currentTarget.blur();
                    }
                  }}
                  onChange={(e) => handleCircleRChange(e.target.value)}
                  aria-label="圖形半徑"
                  className="w-[42px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </>
            )}
            <button
              type="button"
              disabled={allLocked}
              onClick={cycleLineUnit}
              data-tooltip="點擊切換單位（m / cm / mm）"
              data-tooltip-pos="top"
              aria-label={`目前單位 ${lineUnit}，點擊切換單位`}
              className="px-1 py-0.5 rounded text-[10px] font-mono font-bold text-blue-600 hover:bg-blue-100/80 disabled:opacity-40 transition"
            >
              {lineUnit}
            </button>
          </div>
        )}

        {singleTextEl && (
          <div
            data-tooltip="快速修改文字字級 (px)"
            data-tooltip-pos="top"
            className={`flex items-center h-[34px] rounded-lg border px-1 gap-0.5 shrink-0 transition ${
              allLocked
                ? 'border-slate-200 bg-slate-100/70 opacity-45'
                : 'border-slate-200 bg-slate-50/90 hover:border-slate-300 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/20'
            }`}
          >
            <input
              type="number"
              inputMode="numeric"
              step={1}
              min={8}
              max={72}
              disabled={allLocked}
              value={textSizeDraft}
              onFocus={(e) => {
                textSizeFocusedRef.current = true;
                e.currentTarget.select();
              }}
              onBlur={() => {
                if (!textSizeFocusedRef.current) return;
                textSizeFocusedRef.current = false;
                commitTextSizeDraft();
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  textSizeFocusedRef.current = false;
                  commitTextSizeDraft();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  textSizeFocusedRef.current = false;
                  setTextSizeDraft(String(singleTextEl.fontSize || 14));
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => handleTextSizeChange(e.target.value)}
              aria-label="文字大小"
              className="w-[36px] bg-transparent text-xs font-mono font-semibold text-slate-800 text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span className="px-0.5 text-[10px] font-mono font-semibold text-slate-500">px</span>
          </div>
        )}
          </>
        ) : (
          <button
          type="button"
          disabled={allLocked}
          onClick={() => {
            if (!isMultiBatch && singleEl) {
              toggleSelectedLabelVisibility();
            } else {
              updateSelectedProps({ showLabel: !batchLabelSummary.allVisible }, true);
            }
          }}
          data-tooltip={batchLabelSummary.allVisible ? '隱藏標註文字' : '顯示標註文字'}
          data-tooltip-pos="top"
          aria-label={batchLabelSummary.allVisible ? '隱藏標註文字' : '顯示標註文字'}
          aria-pressed={batchLabelSummary.allVisible}
          className={`w-[34px] h-[34px] rounded-lg border flex items-center justify-center transition disabled:opacity-35 shrink-0 ${
            batchLabelSummary.allVisible
              ? 'border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
          }`}
        >
          {batchLabelSummary.allVisible ? (
            <Eye className="w-[18px] h-[18px]" />
          ) : (
            <EyeOff className="w-[18px] h-[18px]" />
          )}
        </button>
        )}

        <div className="w-px h-5 bg-slate-200 mx-0.5" />

        {/* 展開 / 收合第二層次要操作列 */}
        <button
          type="button"
          onClick={() => setSecondaryBarOpen((prev) => !prev)}
          data-tooltip={secondaryBarOpen ? '收合更多操作' : '展開更多操作（鎖定、刪除、尺寸、屬性）'}
          data-tooltip-pos="top"
          aria-label={secondaryBarOpen ? '收合更多操作' : '展開更多操作'}
          aria-expanded={secondaryBarOpen}
          className={`relative w-[34px] h-[34px] rounded-lg flex items-center justify-center transition ${
            secondaryBarOpen
              ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          {workspaceMode === 'STAMP' &&
            materialState.showIncompleteHint &&
            !floatDetailsOpen &&
            !secondaryBarOpen && (
              <span
                className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white"
                aria-hidden="true"
              />
            )}
        </button>
      </div>
      </div>

      {/* 獨立智慧避讓的詳細屬性面板：自動避開選取物件與膠囊列，並支援拖移標題列任意擺放 */}
      {floatDetailsOpen && drawerRenderLayout && (
        <div
          id="floating-prop-drawer"
          ref={drawerRef}
          style={{
            left: `${drawerRenderLayout.left}px`,
            top: `${drawerRenderLayout.top}px`,
            maxHeight: `${drawerRenderLayout.maxHeight}px`,
          }}
          className={`no-print absolute z-30 flex flex-col overflow-hidden bg-white/98 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl text-xs w-[304px] sm:w-[360px] max-w-[92vw] pointer-events-auto ${
            isDraggingDrawer
              ? 'shadow-2xl ring-2 ring-blue-500/25'
              : 'transition-[left,top] duration-150 ease-out'
          }`}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          {/* 可拖移標題列（滑鼠／手指皆可自由拖移，點擊關閉即收合面板） */}
          <div
            ref={drawerHeaderRef}
            onPointerDown={handleDrawerDragStart}
            title="按住拖移面板位置"
            className="shrink-0 flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50/95 border-b border-slate-200/80 select-none touch-none cursor-grab active:cursor-grabbing"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <svg
                className="w-3.5 h-3.5 text-slate-400 shrink-0"
                viewBox="0 0 16 16"
                fill="currentColor"
                aria-hidden="true"
              >
                <circle cx="4" cy="5.5" r="1.2" />
                <circle cx="8" cy="5.5" r="1.2" />
                <circle cx="12" cy="5.5" r="1.2" />
                <circle cx="4" cy="10.5" r="1.2" />
                <circle cx="8" cy="10.5" r="1.2" />
                <circle cx="12" cy="10.5" r="1.2" />
              </svg>
              <span className="font-bold text-slate-700 text-[11px] truncate">{drawerTitle}</span>
              <span className="text-[10px] text-slate-400 hidden sm:inline">可拖移</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {manualDrawerPos && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setManualDrawerPos(null);
                    drawerPreferredSideRef.current = null;
                  }}
                  className="px-1.5 py-0.5 rounded-md text-[10px] font-medium text-blue-600 hover:bg-blue-50 transition"
                >
                  自動避讓
                </button>
              )}
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setFloatDetailsOpen(false)}
                aria-label="關閉屬性面板"
                className="w-6 h-6 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 屬性內容捲動區 */}
          <div className="overflow-y-auto overscroll-contain min-h-0 p-2.5 pt-2">
            <div ref={drawerContentRef} className="space-y-2">
          {singleEl && singleDef?.isFrame ? (
            /* 欣中 A4 竣工圖框表頭欄位 */
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-blue-800 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200 text-[11px]">
                  {singleDef.name}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  placeholder="區別 (如 711區)"
                  value={singleEl.frameData?.zone || ''}
                  onChange={(e) => updateSelectedFrameField('zone', e.target.value)}
                  className="w-20 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  placeholder="施工日期"
                  value={singleEl.frameData?.date || ''}
                  onChange={(e) => updateSelectedFrameField('date', e.target.value)}
                  className="w-24 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  placeholder="挖路許可證號"
                  value={singleEl.frameData?.permitNo || ''}
                  onChange={(e) => updateSelectedFrameField('permitNo', e.target.value)}
                  className="w-28 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  placeholder="派工編號"
                  value={singleEl.frameData?.dispatchNo || ''}
                  onChange={(e) => updateSelectedFrameField('dispatchNo', e.target.value)}
                  className="w-28 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  placeholder="工程編號"
                  value={singleEl.frameData?.jobNo || ''}
                  onChange={(e) => updateSelectedFrameField('jobNo', e.target.value)}
                  className="w-28 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  placeholder="工程位置"
                  value={singleEl.frameData?.address || ''}
                  onChange={(e) => updateSelectedFrameField('address', e.target.value)}
                  className="w-36 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  placeholder="承裝商"
                  value={singleEl.frameData?.contractor || ''}
                  onChange={(e) => updateSelectedFrameField('contractor', e.target.value)}
                  className="w-20 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                />
                {singleDef.id === 'frame_sinchung_ext' && (
                  <input
                    type="text"
                    placeholder="備註"
                    value={singleEl.frameData?.note || ''}
                    onChange={(e) => updateSelectedFrameField('note', e.target.value)}
                    className="w-40 px-1.5 py-1 rounded border border-slate-300 bg-white text-xs"
                  />
                )}
              </div>
            </div>
          ) : workspaceMode === 'DRAW' ? (
            /* ==================== 繪圖區：物件屬性區 ==================== */
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-bold text-slate-800 text-[11px] shrink-0">物件屬性</span>
                  <span className="font-semibold text-blue-800 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200 text-[10px] truncate">
                    {singlePolygonEl && polygonDims
                      ? polygonDims.sides === 0 && polygonDims.isEllipse
                        ? '橢圓形'
                        : getPolygonShapeLabel(polygonDims.sides)
                      : singleDef
                        ? singleDef.name
                        : `已選取 ${selectedElements.length} 件`}
                  </span>
                </div>
                {allFillRegions && (
                  <span className="px-1.5 py-0.5 rounded-md border text-[10px] font-semibold shrink-0 bg-slate-100 text-slate-600 border-slate-200">
                    填色面
                  </span>
                )}
              </div>

              {/* 封閉區域填色面：填充樣式（純色 / 45°斜線 / 交叉網格）、排線間距與透明度 */}
              {hasFillRegion && leadFillEl && (
                <div className="bg-slate-50/80 rounded-xl p-2 border border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">填充樣式</span>
                    {leadFillPattern !== 'solid' && (
                      <span className="text-[10px] font-mono text-slate-400">
                        細線 {FILL_HATCH_STROKE_WIDTH.toFixed(1)}px
                      </span>
                    )}
                  </div>

                  {/* 三選一按鈕：純色 / 45°斜線 / 交叉網格 */}
                  <div className="grid grid-cols-3 gap-1" role="group" aria-label="填充樣式切換">
                    {FILL_PATTERN_OPTIONS.map((opt) => {
                      const active = leadFillPattern === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={allLocked}
                          onClick={() => handleApplyFillPattern(opt.id)}
                          aria-pressed={active}
                          className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg border text-[11px] font-semibold transition disabled:opacity-40 ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <FillPatternIcon
                            pattern={opt.id}
                            color={active ? '#ffffff' : leadFillColor}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 排線間距（僅在 45°斜線 或 交叉網格 時顯示） */}
                  {leadFillPattern !== 'solid' && (
                    <div className="pt-1.5 border-t border-slate-200/70 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold text-slate-500 shrink-0">排線間距</span>
                        <div className="flex items-center gap-1 flex-1">
                          {FILL_SPACING_PRESETS.map((preset) => {
                            const active = Math.abs(leadFillSpacing - preset.spacing) < 0.5;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={allLocked}
                                onClick={() => handleApplyFillSpacingPreset(preset.spacing)}
                                aria-pressed={active}
                                className={`flex-1 py-0.5 rounded-md border text-[10px] font-semibold transition disabled:opacity-40 ${
                                  active
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <input
                            type="number"
                            inputMode="decimal"
                            min={FILL_SPACING_MIN}
                            max={FILL_SPACING_MAX}
                            step={1}
                            disabled={allLocked}
                            value={fillSpacingDraft}
                            onFocus={(e) => {
                              fillSpacingFocusedRef.current = true;
                              e.currentTarget.select();
                            }}
                            onBlur={() => {
                              if (!fillSpacingFocusedRef.current) return;
                              fillSpacingFocusedRef.current = false;
                              commitFillSpacingDraft();
                            }}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                fillSpacingFocusedRef.current = false;
                                commitFillSpacingDraft();
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                fillSpacingFocusedRef.current = false;
                                setFillSpacingDraft(String(leadFillSpacing));
                                e.currentTarget.blur();
                              }
                            }}
                            onChange={(e) => handleFillSpacingDraftChange(e.target.value)}
                            aria-label="排線間距 (px)"
                            className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500 disabled:opacity-45"
                          />
                          <span className="text-[10px] font-mono text-slate-400">px</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 透明度滑桿（整段拖曳合併為單一筆 Undo 歷史） */}
                  <div className="pt-1.5 border-t border-slate-200/70 flex items-center gap-2">
                    <span className="text-[10px] font-semibold text-slate-500 shrink-0">透明度</span>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      step={5}
                      disabled={allLocked}
                      value={Math.round(leadFillOpacity * 100)}
                      aria-label="調整填色透明度"
                      onPointerDown={() => {
                        fillOpacityPushedRef.current = false;
                      }}
                      onPointerUp={() => {
                        fillOpacityPushedRef.current = false;
                      }}
                      onPointerCancel={() => {
                        fillOpacityPushedRef.current = false;
                      }}
                      onBlur={() => {
                        fillOpacityPushedRef.current = false;
                      }}
                      onChange={(e) => handleFillOpacitySlide(Number(e.target.value))}
                      className="flex-1 accent-blue-600 h-1.5 disabled:opacity-40"
                    />
                    <span className="w-9 text-right text-[11px] font-mono font-semibold text-slate-700 shrink-0">
                      {Math.round(leadFillOpacity * 100)}%
                    </span>
                  </div>
                </div>
              )}

              {/* 三向直線尺寸（長度 / 單位 / 伸縮基準 / 角度） */}
              {drawLineMetrics && (
                <div className="bg-slate-50/80 rounded-xl p-2 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">直線尺寸</span>
                    <span className="text-[10px] font-mono text-slate-400 truncate">
                      {lineReadoutText}
                    </span>
                  </div>

                  {/* 長度與單位 */}
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500 shrink-0">長度</span>
                    <button
                      type="button"
                      disabled={allLocked}
                      onClick={() => stepLineLength(-1)}
                      aria-label="減少長度"
                      className="w-6 h-6 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-35 font-bold text-xs flex items-center justify-center shrink-0"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={lineUnit === 'mm' ? 1 : 0.1}
                      min={lineUnit === 'mm' ? 0.5 : 0.01}
                      disabled={allLocked}
                      value={lineLengthDraft}
                      onFocus={(e) => {
                        lineLengthFocusedRef.current = true;
                        e.currentTarget.select();
                      }}
                      onBlur={() => {
                        if (!lineLengthFocusedRef.current) return;
                        lineLengthFocusedRef.current = false;
                        commitLineLengthDraft();
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          lineLengthFocusedRef.current = false;
                          commitLineLengthDraft();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          lineLengthFocusedRef.current = false;
                          setLineLengthDraft(formatLineLengthValue(drawLineMetrics.lengthPx, lineUnit));
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => handleLineLengthDraftChange(e.target.value)}
                      aria-label="輸入直線長度"
                      className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      disabled={allLocked}
                      onClick={() => stepLineLength(1)}
                      aria-label="增加長度"
                      className="w-6 h-6 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-35 font-bold text-xs flex items-center justify-center shrink-0"
                    >
                      ＋
                    </button>
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 ml-auto shrink-0">
                      {(['m', 'cm', 'mm'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          disabled={allLocked}
                          onClick={() => selectLineUnit(u)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold transition ${
                            lineUnit === u
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 伸縮基準點 */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-500 shrink-0">基準</span>
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 gap-0.5 flex-1">
                      {(
                        [
                          { id: 'start', label: '固定起點' },
                          { id: 'center', label: '置中伸縮' },
                          { id: 'end', label: '固定終點' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={allLocked}
                          onClick={() => setLineAnchor(opt.id)}
                          className={`flex-1 py-0.5 rounded text-[10px] font-semibold transition ${
                            lineAnchor === opt.id
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'text-slate-600 hover:bg-slate-100 border border-transparent'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 角度調整與快選 */}
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500 shrink-0">角度</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={5}
                      disabled={allLocked}
                      value={lineAngleDraft}
                      onFocus={(e) => {
                        lineAngleFocusedRef.current = true;
                        e.currentTarget.select();
                      }}
                      onBlur={() => {
                        if (!lineAngleFocusedRef.current) return;
                        lineAngleFocusedRef.current = false;
                        commitLineAngleDraft();
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          lineAngleFocusedRef.current = false;
                          commitLineAngleDraft();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          lineAngleFocusedRef.current = false;
                          setLineAngleDraft(String(Number(drawLineMetrics.angleDeg.toFixed(1))));
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => handleLineAngleDraftChange(e.target.value)}
                      aria-label="直線角度"
                      className="w-14 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-center focus:outline-none focus:border-blue-500"
                    />
                    <span className="text-[10px] text-slate-400">°</span>
                    <div className="flex items-center gap-0.5 ml-auto">
                      {[
                        { deg: 0, label: '─ 0°' },
                        { deg: -90, label: '│ 90°' },
                        { deg: -45, label: '╱ -45°' },
                        { deg: 45, label: '╲ 45°' },
                      ].map((q) => (
                        <button
                          key={q.deg}
                          type="button"
                          disabled={allLocked}
                          onClick={() => applyQuickLineAngle(q.deg)}
                          className="px-1 py-0.5 rounded border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-[10px] font-mono text-slate-700 disabled:opacity-35 transition"
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* 曲線尺寸（弦長 / 彎度 / 伸縮基準 / 即時弧長） */}
              {drawCurveMetrics && (
                <div className="bg-slate-50/80 rounded-xl p-2 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">曲線尺寸</span>
                    <span className="text-[10px] font-mono text-slate-500 truncate">
                      {curveArcReadoutText}
                    </span>
                  </div>

                  {/* 弦長與單位 */}
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500 shrink-0">弦長</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={lineUnit === 'mm' ? 1 : 0.1}
                      min={lineUnit === 'mm' ? 1 : 0.05}
                      disabled={allLocked}
                      value={curveChordDraft}
                      onFocus={(e) => {
                        curveChordFocusedRef.current = true;
                        e.currentTarget.select();
                      }}
                      onBlur={() => {
                        if (!curveChordFocusedRef.current) return;
                        curveChordFocusedRef.current = false;
                        commitCurveChordDraft();
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          curveChordFocusedRef.current = false;
                          commitCurveChordDraft();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          curveChordFocusedRef.current = false;
                          setCurveChordDraft(formatLineLengthValue(drawCurveMetrics.chordPx, lineUnit));
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => handleCurveChordChange(e.target.value)}
                      aria-label="輸入曲線弦長"
                      className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                    />
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 ml-auto shrink-0">
                      {(['m', 'cm', 'mm'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          disabled={allLocked}
                          onClick={() => selectLineUnit(u)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold transition ${
                            lineUnit === u
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 彎度高調整與快捷按鈕 */}
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-500 shrink-0">彎度</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={lineUnit === 'mm' ? 1 : 0.1}
                      disabled={allLocked}
                      value={curveBendDraft}
                      onFocus={(e) => {
                        curveBendFocusedRef.current = true;
                        e.currentTarget.select();
                      }}
                      onBlur={() => {
                        if (!curveBendFocusedRef.current) return;
                        curveBendFocusedRef.current = false;
                        commitCurveBendDraft();
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          curveBendFocusedRef.current = false;
                          commitCurveBendDraft();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          curveBendFocusedRef.current = false;
                          setCurveBendDraft(formatLineLengthValue(drawCurveMetrics.bendPx, lineUnit));
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => handleCurveBendChange(e.target.value)}
                      aria-label="輸入曲線彎度"
                      className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                    />
                    <span className="text-[10px] text-slate-400 font-mono">{lineUnit}</span>
                    <div className="flex items-center gap-1 ml-auto">
                      <button
                        type="button"
                        disabled={allLocked}
                        onClick={() => {
                          curveBendFocusedRef.current = false;
                          resizeSelectedDrawCurve({ bendPx: -drawCurveMetrics.bendPx, anchor: lineAnchor }, true);
                        }}
                        className="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 text-[10px] font-semibold text-slate-700 disabled:opacity-35 transition"
                      >
                        反向彎曲
                      </button>
                      <button
                        type="button"
                        disabled={allLocked}
                        onClick={() => {
                          curveBendFocusedRef.current = false;
                          resizeSelectedDrawCurve({ bendPx: 0, anchor: lineAnchor }, true);
                        }}
                        className="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-[10px] font-semibold text-slate-700 disabled:opacity-35 transition"
                      >
                        拉直
                      </button>
                    </div>
                  </div>

                  {/* 伸縮基準點 */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-500 shrink-0">基準</span>
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 gap-0.5 flex-1">
                      {(
                        [
                          { id: 'start', label: '固定起點' },
                          { id: 'center', label: '置中伸縮' },
                          { id: 'end', label: '固定終點' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={allLocked}
                          onClick={() => setLineAnchor(opt.id)}
                          className={`flex-1 py-0.5 rounded text-[10px] font-semibold transition ${
                            lineAnchor === opt.id
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'text-slate-600 hover:bg-slate-100 border border-transparent'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* 輸入型多邊產生器（邊數輸入 / 常用快選 / 圓形切換 / 尺寸調整） */}
              {singlePolygonEl && polygonDims && (
                <div className="bg-slate-50/80 rounded-xl p-2 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">多邊產生器</span>
                    <span className="text-[10px] font-mono text-slate-500 truncate">
                      {polygonReadoutText}
                    </span>
                  </div>

                  {/* 邊數與單邊長雙向輸入（0＝圓形，3～64＝多邊形） */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-500 shrink-0">邊數</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={MAX_POLYGON_SIDES}
                      step={1}
                      disabled={allLocked}
                      value={polygonSidesDraft}
                      onFocus={(e) => {
                        polygonSidesFocusedRef.current = true;
                        e.currentTarget.select();
                      }}
                      onBlur={() => {
                        if (!polygonSidesFocusedRef.current) return;
                        polygonSidesFocusedRef.current = false;
                        commitPolygonSidesDraft();
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          polygonSidesFocusedRef.current = false;
                          commitPolygonSidesDraft();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          polygonSidesFocusedRef.current = false;
                          setPolygonSidesDraft(String(polygonDims.sides));
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => handlePolygonSidesChange(e.target.value)}
                      aria-label="輸入多邊形邊數"
                      className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-bold text-indigo-700 text-center focus:outline-none focus:border-blue-500"
                    />
                    <span className="text-[10px] text-slate-500 shrink-0 ml-1">單邊長</span>
                    {(() => {
                      const isNonSquareRect =
                        polygonDims.sides === 4 &&
                        Math.abs(polygonDims.w - polygonDims.h) > 0.5;
                      const disableSideInput = allLocked || polygonDims.sides === 0 || isNonSquareRect;
                      return (
                        <input
                          type="number"
                          inputMode="decimal"
                          step={lineUnit === 'mm' ? 1 : 0.1}
                          min={lineUnit === 'mm' ? 0.1 : 0.01}
                          disabled={disableSideInput}
                          value={polygonDims.sides === 0 || isNonSquareRect ? '' : polygonSideDraft}
                          placeholder={polygonDims.sides === 0 || isNonSquareRect ? '—' : '邊長'}
                          onFocus={(e) => {
                            polygonSideFocusedRef.current = true;
                            e.currentTarget.select();
                          }}
                          onBlur={() => {
                            if (!polygonSideFocusedRef.current) return;
                            polygonSideFocusedRef.current = false;
                            commitPolygonSideDraft();
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              polygonSideFocusedRef.current = false;
                              commitPolygonSideDraft();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              polygonSideFocusedRef.current = false;
                              setPolygonSideDraft(getPolygonSideDisplayValue(polygonDims, lineUnit));
                              e.currentTarget.blur();
                            }
                          }}
                          onChange={(e) => handlePolygonSideChange(e.target.value)}
                          aria-label="輸入正多邊形單邊長"
                          className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      );
                    })()}
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">{lineUnit}</span>
                  </div>

                  {/* 常用形狀快選（0＝圓形，3～64＝多邊形） */}
                  <div className="flex items-center gap-0.5 flex-wrap">
                    {[
                      { sides: 0, label: '○圓' },
                      { sides: 3, label: '3△' },
                      { sides: 4, label: '4□' },
                      { sides: 5, label: '5' },
                      { sides: 6, label: '6' },
                      { sides: 8, label: '8' },
                    ].map((preset) => {
                      const active = polygonDims.sides === preset.sides;
                      return (
                        <button
                          key={preset.sides}
                          type="button"
                          disabled={allLocked}
                          onClick={() => applyPolygonSidesPreset(preset.sides)}
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold transition disabled:opacity-35 ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* 尺寸調整：4 邊與橢圓支援寬 × 高獨立調整，正圓同時提供半徑與寬×高轉橢圓，其餘邊數調半徑 */}
                  <div className="flex items-center gap-1">
                    {polygonDims.sides === 4 || (polygonDims.sides === 0 && polygonDims.isEllipse) ? (
                      <>
                        <span className="text-[10px] text-slate-500 shrink-0">寬×高</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step={lineUnit === 'mm' ? 1 : 0.1}
                          min={lineUnit === 'mm' ? 1 : 0.1}
                          disabled={allLocked}
                          value={rectWDraft}
                          onFocus={(e) => {
                            rectWFocusedRef.current = true;
                            e.currentTarget.select();
                          }}
                          onBlur={() => {
                            if (!rectWFocusedRef.current) return;
                            rectWFocusedRef.current = false;
                            commitRectDimDraft('w');
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              rectWFocusedRef.current = false;
                              commitRectDimDraft('w');
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              rectWFocusedRef.current = false;
                              setRectWDraft(formatLineLengthValue(polygonDims.w, lineUnit));
                              e.currentTarget.blur();
                            }
                          }}
                          onChange={(e) => handleRectDimChange('w', e.target.value)}
                          aria-label={polygonDims.sides === 0 ? '輸入橢圓寬度' : '輸入四邊形寬度'}
                          className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                        />
                        <span className="text-[10px] text-slate-400">×</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step={lineUnit === 'mm' ? 1 : 0.1}
                          min={lineUnit === 'mm' ? 1 : 0.1}
                          disabled={allLocked}
                          value={rectHDraft}
                          onFocus={(e) => {
                            rectHFocusedRef.current = true;
                            e.currentTarget.select();
                          }}
                          onBlur={() => {
                            if (!rectHFocusedRef.current) return;
                            rectHFocusedRef.current = false;
                            commitRectDimDraft('h');
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              rectHFocusedRef.current = false;
                              commitRectDimDraft('h');
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              rectHFocusedRef.current = false;
                              setRectHDraft(formatLineLengthValue(polygonDims.h, lineUnit));
                              e.currentTarget.blur();
                            }
                          }}
                          onChange={(e) => handleRectDimChange('h', e.target.value)}
                          aria-label={polygonDims.sides === 0 ? '輸入橢圓高度' : '輸入四邊形高度'}
                          className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          disabled={allLocked}
                          onClick={() => {
                            rectHFocusedRef.current = false;
                            if (polygonDims.sides === 0) {
                              const nextR = Math.max(6, polygonDims.w / 2);
                              updateSelectedProps(
                                { r: nextR, w: undefined, h: undefined, scale: 1 },
                                true
                              );
                            } else {
                              const s = polygonDims.w;
                              updateSelectedProps(
                                { w: s, h: s, r: Math.max(6, Math.hypot(s / 2, s / 2)), scale: 1 },
                                true
                              );
                            }
                          }}
                          className="px-1.5 py-0.5 rounded border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-[10px] font-semibold text-slate-700 disabled:opacity-35 transition"
                        >
                          {polygonDims.sides === 0 ? '正圓' : '正方'}
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-[10px] text-slate-500 shrink-0">半徑</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step={lineUnit === 'mm' ? 1 : 0.1}
                          min={lineUnit === 'mm' ? 1 : 0.1}
                          disabled={allLocked}
                          value={circleRDraft}
                          onFocus={(e) => {
                            circleRFocusedRef.current = true;
                            e.currentTarget.select();
                          }}
                          onBlur={() => {
                            if (!circleRFocusedRef.current) return;
                            circleRFocusedRef.current = false;
                            commitCircleRDraft();
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              circleRFocusedRef.current = false;
                              commitCircleRDraft();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              circleRFocusedRef.current = false;
                              setCircleRDraft(formatLineLengthValue(polygonDims.r, lineUnit));
                              e.currentTarget.blur();
                            }
                          }}
                          onChange={(e) => handleCircleRChange(e.target.value)}
                          aria-label="輸入圖形半徑"
                          className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                        />
                      </>
                    )}
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 ml-auto shrink-0">
                      {(['m', 'cm', 'mm'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          disabled={allLocked}
                          onClick={() => selectLineUnit(u)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold transition ${
                            lineUnit === u
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                  {polygonDims.sides === 0 && !polygonDims.isEllipse && (
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-500 shrink-0">寬×高</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        step={lineUnit === 'mm' ? 1 : 0.1}
                        min={lineUnit === 'mm' ? 1 : 0.1}
                        disabled={allLocked}
                        value={rectWDraft}
                        onFocus={(e) => {
                          rectWFocusedRef.current = true;
                          e.currentTarget.select();
                        }}
                        onBlur={() => {
                          if (!rectWFocusedRef.current) return;
                          rectWFocusedRef.current = false;
                          commitRectDimDraft('w');
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            rectWFocusedRef.current = false;
                            commitRectDimDraft('w');
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            rectWFocusedRef.current = false;
                            setRectWDraft(formatLineLengthValue(polygonDims.w, lineUnit));
                            e.currentTarget.blur();
                          }
                        }}
                        onChange={(e) => handleRectDimChange('w', e.target.value)}
                        aria-label="輸入正圓或橢圓寬度"
                        className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                      />
                      <span className="text-[10px] text-slate-400">×</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        step={lineUnit === 'mm' ? 1 : 0.1}
                        min={lineUnit === 'mm' ? 1 : 0.1}
                        disabled={allLocked}
                        value={rectHDraft}
                        onFocus={(e) => {
                          rectHFocusedRef.current = true;
                          e.currentTarget.select();
                        }}
                        onBlur={() => {
                          if (!rectHFocusedRef.current) return;
                          rectHFocusedRef.current = false;
                          commitRectDimDraft('h');
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            rectHFocusedRef.current = false;
                            commitRectDimDraft('h');
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            rectHFocusedRef.current = false;
                            setRectHDraft(formatLineLengthValue(polygonDims.h, lineUnit));
                            e.currentTarget.blur();
                          }
                        }}
                        onChange={(e) => handleRectDimChange('h', e.target.value)}
                        aria-label="輸入正圓或橢圓高度"
                        className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
                      />
                      <span className="text-[10px] text-slate-400 ml-1">調不同即轉橢圓</span>
                    </div>
                  )}
                </div>
              )}

              {/* 物件顏色 */}
              {selectionColorSummary.canColor && (
                <div className="bg-slate-50/80 rounded-xl p-2 border border-slate-200/80">
                  <div className="text-[10px] font-semibold text-slate-500 mb-1.5">物件顏色</div>
                  {renderColorControls(true)}
                </div>
              )}

              {/* 線寬與線型（繪圖線段／矩形／圓形／手繪） */}
              {hasStrokeDrawShape && (
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/80 px-2 py-1.5 rounded-xl border border-slate-200/80">
                  <span className="text-[10px] font-semibold text-slate-500">線寬</span>
                  {STROKE_WIDTH_OPTIONS.map((wOpt) => {
                    const active =
                      uniformStrokeWidth !== null && Math.abs(uniformStrokeWidth - wOpt) < 0.05;
                    return (
                      <button
                        key={wOpt}
                        type="button"
                        disabled={allLocked}
                        onClick={() => {
                          customStrokeWidthFocusedRef.current = false;
                          updateSelectedProps({ strokeWidth: wOpt }, true);
                          setCustomStrokeWidthDraft(String(wOpt));
                        }}
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold border transition ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {wOpt.toFixed(1)}
                      </button>
                    );
                  })}
                  <div className="flex items-center gap-0.5">
                    <input
                      type="number"
                      inputMode="decimal"
                      step={0.1}
                      min={0.1}
                      disabled={allLocked}
                      value={customStrokeWidthDraft}
                      placeholder={uniformStrokeWidth === null && isMulti ? '混合' : '自訂'}
                      onFocus={(e) => {
                        customStrokeWidthFocusedRef.current = true;
                        e.currentTarget.select();
                      }}
                      onBlur={() => {
                        if (!customStrokeWidthFocusedRef.current) return;
                        customStrokeWidthFocusedRef.current = false;
                        commitCustomStrokeWidthDraft();
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          customStrokeWidthFocusedRef.current = false;
                          commitCustomStrokeWidthDraft();
                          e.currentTarget.blur();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          customStrokeWidthFocusedRef.current = false;
                          setCustomStrokeWidthDraft(
                            uniformStrokeWidth !== null ? String(uniformStrokeWidth) : ''
                          );
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => handleCustomStrokeWidthChange(e.target.value)}
                      aria-label="自訂線寬"
                      className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500 disabled:opacity-45"
                    />
                    <span className="text-[10px] text-slate-400 font-mono">px</span>
                  </div>
                  <div className="w-px h-4 bg-slate-200 mx-0.5" />
                  <button
                    type="button"
                    disabled={allLocked}
                    onClick={() => {
                      const nextDash = !leadEl.strokeDash;
                      updateSelectedProps(
                        {
                          strokeDash: nextDash,
                          ...(nextDash
                            ? {
                                strokeDashArray:
                                  leadEl.strokeDashArray || defaultStrokeDashArray,
                              }
                            : {}),
                        },
                        true
                      );
                    }}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition ${
                      leadEl.strokeDash
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-300'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {leadEl.strokeDash ? '虛線' : '實線'}
                  </button>
                  {leadEl.strokeDash && (() => {
                    const activePattern = sanitizeStrokeDashArray(leadEl.strokeDashArray);
                    const { dashLen, dashGap } = parseDashLengthGap(activePattern);
                    const commitDashLen = () => {
                      const v = parseFloat(dashLenDraft);
                      if (!Number.isFinite(v) || v < 1) {
                        setDashLenDraft(String(dashLen));
                        return;
                      }
                      const nextPattern = formatDashLengthGap(v, dashGap);
                      if (nextPattern !== activePattern) {
                        updateSelectedProps({ strokeDashArray: nextPattern }, true);
                      }
                    };
                    const commitDashGap = () => {
                      const v = parseFloat(dashGapDraft);
                      if (!Number.isFinite(v) || v < 1) {
                        setDashGapDraft(String(dashGap));
                        return;
                      }
                      const nextPattern = formatDashLengthGap(dashLen, v);
                      if (nextPattern !== activePattern) {
                        updateSelectedProps({ strokeDashArray: nextPattern }, true);
                      }
                    };
                    return (
                      <div className="w-full pt-1.5 mt-1 border-t border-slate-200/70 space-y-1.5">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-[10px] font-semibold text-slate-500">虛線樣式</span>
                          {DASH_PATTERN_PRESETS.map((preset) => {
                            const isMatch = activePattern === preset.pattern;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={allLocked}
                                onClick={() =>
                                  updateSelectedProps({ strokeDashArray: preset.pattern }, true)
                                }
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border transition ${
                                  isMatch
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-600">
                          <label className="flex items-center gap-1">
                            <span>實段</span>
                            <input
                              type="number"
                              min={1}
                              max={36}
                              step={1}
                              disabled={allLocked}
                              value={dashLenDraft}
                              onFocus={(e) => {
                                dashLenFocusedRef.current = true;
                                e.currentTarget.select();
                              }}
                              onBlur={() => {
                                if (!dashLenFocusedRef.current) return;
                                dashLenFocusedRef.current = false;
                                commitDashLen();
                              }}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  dashLenFocusedRef.current = false;
                                  commitDashLen();
                                  e.currentTarget.blur();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  dashLenFocusedRef.current = false;
                                  setDashLenDraft(String(dashLen));
                                  e.currentTarget.blur();
                                }
                              }}
                              onChange={(e) => setDashLenDraft(e.target.value)}
                              className="w-11 px-1 py-0.5 rounded border border-slate-300 bg-white font-mono text-center text-[11px]"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span>間距</span>
                            <input
                              type="number"
                              min={1}
                              max={36}
                              step={1}
                              disabled={allLocked}
                              value={dashGapDraft}
                              onFocus={(e) => {
                                dashGapFocusedRef.current = true;
                                e.currentTarget.select();
                              }}
                              onBlur={() => {
                                if (!dashGapFocusedRef.current) return;
                                dashGapFocusedRef.current = false;
                                commitDashGap();
                              }}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  dashGapFocusedRef.current = false;
                                  commitDashGap();
                                  e.currentTarget.blur();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  dashGapFocusedRef.current = false;
                                  setDashGapDraft(String(dashGap));
                                  e.currentTarget.blur();
                                }
                              }}
                              onChange={(e) => setDashGapDraft(e.target.value)}
                              className="w-11 px-1 py-0.5 rounded border border-slate-300 bg-white font-mono text-center text-[11px]"
                            />
                          </label>
                          <span className="ml-auto font-mono text-[10px] text-slate-400">
                            {activePattern}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* 獨立文字物件：字型、粗細、字級與文字對齊（支援單選與多選純文字批次套用） */}
              {allDrawText && leadDrawTextEl && (
                <div className="bg-slate-50/80 rounded-xl p-2 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-slate-500 shrink-0">字型</span>
                    <select
                      disabled={allLocked}
                      value={leadDrawTextEl.fontFamily || 'sans'}
                      onChange={(e) =>
                        updateSelectedProps({ fontFamily: e.target.value }, true)
                      }
                      style={{ fontFamily: resolveTextFontFamily(leadDrawTextEl.fontFamily) }}
                      aria-label="文字字型"
                      className="flex-1 min-w-0 px-1.5 py-1 rounded-md border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:opacity-45"
                    >
                      {TEXT_FONT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id} style={{ fontFamily: opt.family }}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isSingleDrawText && singleEl ? (
                      <>
                        <span className="text-[10px] font-semibold text-slate-500 shrink-0">字級</span>
                        <input
                          type="number"
                          min={8}
                          max={72}
                          step={1}
                          disabled={allLocked}
                          value={textSizeDraft}
                          onFocus={(e) => {
                            textSizeFocusedRef.current = true;
                            e.currentTarget.select();
                          }}
                          onBlur={() => {
                            if (!textSizeFocusedRef.current) return;
                            textSizeFocusedRef.current = false;
                            commitTextSizeDraft();
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              textSizeFocusedRef.current = false;
                              commitTextSizeDraft();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              textSizeFocusedRef.current = false;
                              setTextSizeDraft(String(singleEl.fontSize || 14));
                              e.currentTarget.blur();
                            }
                          }}
                          onChange={(e) => handleTextSizeChange(e.target.value)}
                          aria-label="文字字級"
                          className="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-center focus:outline-none focus:border-blue-500 disabled:opacity-45"
                        />
                        <span className="text-[10px] text-slate-400">px</span>
                      </>
                    ) : (
                      <span className="text-[10px] font-semibold text-slate-500 shrink-0">字重</span>
                    )}

                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 ml-auto shrink-0 gap-0.5">
                      {TEXT_FONT_WEIGHT_OPTIONS.map((opt) => {
                        const active = (leadDrawTextEl.fontWeight || 600) === opt.weight;
                        return (
                          <button
                            key={opt.weight}
                            type="button"
                            disabled={allLocked}
                            onClick={() => updateSelectedProps({ fontWeight: opt.weight }, true)}
                            style={{ fontWeight: opt.weight }}
                            className={`px-1.5 py-0.5 rounded text-[10px] transition disabled:opacity-35 ${
                              active
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-slate-500 shrink-0">對齊</span>
                    <div
                      role="group"
                      aria-label="文字對齊"
                      className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 ml-auto shrink-0 gap-0.5"
                    >
                      {TEXT_ALIGN_OPTIONS.map((opt) => {
                        const active = uniformTextAlign === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={allLocked}
                            onClick={() => handleApplyTextAlign(opt.id)}
                            aria-label={`文字${opt.label}對齊`}
                            aria-pressed={active}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 transition disabled:opacity-35 ${
                              active
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <TextAlignIcon mode={opt.id} className="w-3 h-3" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

            </div>
          ) : (
            /* ==================== 貼圖區：三分頁進階屬性面板（物料屬性 / 物件屬性 / 文字屬性） ==================== */
            <div className="space-y-2.5">
              {/* 三等分分頁標籤列 */}
              <div
                role="tablist"
                aria-label="圖塊屬性分頁"
                className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 border border-slate-200/80"
              >
                {(
                  [
                    { id: 'material', label: '物料屬性' },
                    { id: 'object', label: '物件屬性' },
                    { id: 'text', label: '文字屬性' },
                  ] as const
                ).map((tab) => {
                  const active = stampAttrTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStampAttrTab(tab.id)}
                      className={`py-1.5 px-1 rounded-lg text-[11px] transition text-center whitespace-nowrap ${
                        active
                          ? 'bg-white text-blue-700 font-bold shadow-2xs border border-slate-200/90'
                          : 'text-slate-600 hover:text-slate-900 font-semibold border border-transparent'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* 多選模式提示條（僅顯示可一起調整的屬性） */}
              {isMultiBatch && (
                <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-50/75 border border-blue-200/70 text-[10.5px] text-blue-800">
                  <span className="font-bold">已選取 {selectedElements.length} 個圖塊</span>
                  <span className="text-blue-600/90">僅顯示可批次調整屬性</span>
                </div>
              )}

              {/* ==================== 第一頁：物料屬性 ==================== */}
              {stampAttrTab === 'material' && (
                <div className="space-y-2">
                  {!isMultiBatch && (
                    <div className="flex items-center justify-between gap-1.5 pb-1 border-b border-slate-100">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-slate-800 text-[11px] shrink-0">
                          物料屬性
                        </span>
                        <button
                          type="button"
                          disabled={allLocked}
                          onClick={() => setSelectedExcludeFromBom(!materialState.excludeFromBom)}
                          title={
                            materialState.excludeFromBom
                              ? '恢復計入 BOM 並將圖塊切回新設紅'
                              : '轉為不計入 BOM 零件（保留規格與後6碼，並將圖塊轉為既設藍）'
                          }
                          className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold transition shrink-0 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                            materialState.excludeFromBom
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                          }`}
                        >
                          {materialState.excludeFromBom ? '恢復計入 BOM' : '轉為不計 BOM'}
                        </button>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap ${stampBomBadge.cls}`}
                      >
                        {materialState.countsInBom && (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        )}
                        <span>{stampBomBadge.text}</span>
                      </span>
                    </div>
                  )}

                  {/* 補齊「規格」與「物料編號-後6碼」（含規格↔後6碼雙向自動記憶） */}
                  <div
                    className={`rounded-xl p-2.5 border space-y-2 transition ${
                      !isMultiBatch && materialState.countsInBom
                        ? 'border-emerald-200/90 bg-emerald-50/30'
                        : 'border-slate-200/90 bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold text-slate-700 flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-blue-600" />
                        <span>{canEditSuffixInPanel ? '規格與後 6 碼' : '規格（批次調整）'}</span>
                      </span>
                      {!isMultiBatch && materialState.isCompletePart && effectiveFullPartCode ? (
                        <span
                          className={`text-[10px] font-mono font-bold bg-white/90 px-1.5 py-0.5 rounded border ${
                            materialState.countsInBom
                              ? 'text-emerald-700 border-emerald-200'
                              : 'text-slate-600 border-slate-200'
                          }`}
                        >
                          {effectiveFullPartCode}
                        </span>
                      ) : !isMultiBatch ? (
                        <span className="text-[10px] font-medium text-slate-500 truncate">
                          補齊 {materialState.missingFields.join('、')} 即轉新設
                        </span>
                      ) : null}
                    </div>

                    {/* 5. 規格（Ø [主口徑下拉快選] x [支口徑下拉快選] + 自訂輸入 + 清除按鈕） */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-semibold text-slate-600">
                          規格
                          {!(!isMultiBatch && singleEl && isLeadPipeBlock) && (
                            <span className="text-slate-400 font-normal">
                              （主口徑 &gt; 支口徑，角度 45／90 除外）
                            </span>
                          )}
                        </label>
                      </div>
                      <div
                        ref={specGroupRef}
                        onBlur={handleSpecGroupBlur}
                        className="flex items-center gap-1"
                      >
                        <span
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-100 text-xs font-mono font-bold text-slate-600 shrink-0"
                          title="管徑符號 Ø"
                        >
                          Ø
                        </span>
                        {specCustomInputSegment === 1 ? (
                          <input
                            ref={specPart1Ref}
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            disabled={allLocked}
                            aria-label="規格-主口徑（自訂）"
                            value={displayedSpecPart1}
                            placeholder="輸入主口徑"
                            onFocus={(e) => handleSpecInputFocus(1, e)}
                            onChange={(e) => handleSpecSegmentChange(1, e.target.value)}
                            onKeyDown={(e) => handleSpecSegmentKeyDown(1, e)}
                            className={`flex-1 min-w-0 px-2 py-1 rounded-lg border bg-white text-xs font-mono text-center focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400 ${
                              !isDisplayedSpecOrderValid
                                ? 'border-red-400'
                                : !displayedSpecPart1.trim()
                                  ? 'border-amber-400'
                                  : 'border-blue-400'
                            }`}
                          />
                        ) : (
                          <select
                            disabled={allLocked}
                            aria-label="規格-主口徑"
                            value={displayedSpecPart1}
                            onChange={(e) => handleMaterialPanelSpecSelect(1, e.target.value)}
                            className={`flex-1 min-w-0 px-2 py-1 rounded-lg border bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400 ${
                              !isDisplayedSpecOrderValid
                                ? 'border-red-400 text-slate-800'
                                : !displayedSpecPart1.trim()
                                  ? 'border-amber-400 text-slate-500'
                                  : 'border-slate-300 text-slate-800'
                            }`}
                          >
                            <option value="">主口徑</option>
                            {displayedSpecPart1 &&
                              !(COMMON_SPEC_PRESETS as readonly string[]).includes(
                                displayedSpecPart1
                              ) && (
                                <option value={displayedSpecPart1}>{displayedSpecPart1}</option>
                              )}
                            {COMMON_SPEC_PRESETS.map((token) => (
                              <option key={`mat-p1-${token}`} value={token}>
                                {token}
                              </option>
                            ))}
                            <option value={SPEC_CUSTOM_OPTION_VALUE}>自訂…</option>
                          </select>
                        )}
                        {!(!isMultiBatch && singleEl && isLeadPipeBlock) && (
                          <>
                            <span className="text-slate-400 font-mono font-bold shrink-0">x</span>
                            {specCustomInputSegment === 2 ? (
                              <input
                                ref={specPart2Ref}
                                type="text"
                                inputMode="numeric"
                                autoComplete="off"
                                disabled={allLocked}
                                aria-label="規格-支口徑（自訂）"
                                value={displayedSpecPart2}
                                placeholder="輸入支口徑"
                                onFocus={(e) => handleSpecInputFocus(2, e)}
                                onChange={(e) => handleSpecSegmentChange(2, e.target.value)}
                                onKeyDown={(e) => handleSpecSegmentKeyDown(2, e)}
                                className={`flex-1 min-w-0 px-2 py-1 rounded-lg border bg-white text-xs font-mono text-center focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400 ${
                                  !isDisplayedSpecOrderValid ? 'border-red-400' : 'border-blue-400'
                                }`}
                              />
                            ) : (
                              <select
                                disabled={allLocked}
                                aria-label="規格-支口徑（選填）"
                                value={displayedSpecPart2}
                                onChange={(e) => handleMaterialPanelSpecSelect(2, e.target.value)}
                                className={`flex-1 min-w-0 px-2 py-1 rounded-lg border bg-white text-xs font-mono font-semibold text-center focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400 ${
                                  !isDisplayedSpecOrderValid
                                    ? 'border-red-400 text-slate-800'
                                    : !displayedSpecPart2.trim()
                                      ? 'border-slate-300 text-slate-500'
                                      : 'border-slate-300 text-slate-800'
                                }`}
                              >
                                <option value="">無</option>
                                {displayedSpecPart2 &&
                                  !(COMMON_SPEC_PRESETS as readonly string[]).includes(
                                    displayedSpecPart2
                                  ) && (
                                    <option value={displayedSpecPart2}>{displayedSpecPart2}</option>
                                  )}
                                {COMMON_SPEC_PRESETS.map((token) => (
                                  <option
                                    key={`mat-p2-${token}`}
                                    value={token}
                                    disabled={isSpecQuickPickTokenDisabled(
                                      token,
                                      [displayedSpecPart1, displayedSpecPart2],
                                      2
                                    )}
                                  >
                                    {token}
                                  </option>
                                ))}
                                <option value={SPEC_CUSTOM_OPTION_VALUE}>自訂…</option>
                              </select>
                            )}
                          </>
                        )}
                        {hasSpecValue && !allLocked && (
                          <button
                            type="button"
                            aria-label="清除規格"
                            title={
                              !isMultiBatch && singleEl && isLeadPipeBlock
                                ? '清除規格'
                                : '清除兩個規格框'
                            }
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleClearSpec}
                            className="w-6 h-6 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 active:scale-90 transition shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {!isDisplayedSpecOrderValid && (
                        <p className="text-[10px] text-red-600 font-medium">
                          支口徑須小於主口徑（角度 45、90 除外）
                        </p>
                      )}
                      {rememberedSpecQuickPicks.length > 0 && (
                        <div className="pt-1 border-t border-slate-200/70 space-y-1">
                          <div className="text-[9px] font-medium text-indigo-500">
                            已記憶快選（點擊整組帶入規格與後 6 碼）
                          </div>
                          <div className="flex flex-wrap gap-1 max-h-14 overflow-y-auto no-scrollbar">
                            {rememberedSpecQuickPicks.map((item) => {
                              const isActive =
                                normalizeSpecKey(effectiveSpec) === normalizeSpecKey(item.spec);
                              return (
                                <button
                                  key={`mem-${item.spec}`}
                                  type="button"
                                  disabled={allLocked}
                                  onClick={() => handleApplyRememberedSpec(item.spec)}
                                  data-tooltip={`已記憶：${item.spec} ↔ ${item.suffix}`}
                                  data-tooltip-pos="top"
                                  className={`px-1.5 py-0.5 rounded-full border text-[10px] font-mono font-semibold transition active:scale-95 disabled:opacity-40 ${
                                    isActive
                                      ? 'border-indigo-500 bg-indigo-600 text-white'
                                      : 'border-indigo-200 bg-indigo-50/90 text-indigo-800 hover:bg-indigo-100'
                                  }`}
                                >
                                  <span>{item.spec}</span>
                                  <span
                                    className={`ml-1 text-[9px] ${
                                      isActive ? 'text-indigo-100' : 'text-indigo-500'
                                    }`}
                                  >
                                    ·{item.suffix}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 6. 物料編號-後6碼（拆分為兩組 3 碼輸入框，與規格雙向聯動記憶；多選僅於同前3碼時開放） */}
                    {canEditSuffixInPanel ? (
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          物料編號-後6碼{' '}
                          <span className="text-slate-400 font-normal">（各 3 碼數字，輸入可反查已記憶規格）</span>
                        </label>
                        <div
                          ref={suffixGroupRef}
                          onBlur={handleSuffixGroupBlur}
                          className="flex items-center gap-1"
                        >
                          <span
                            className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-100 text-xs font-mono font-bold text-slate-600 shrink-0"
                            title="物料編號-前3碼"
                          >
                            {activePartCodePrefix || '前3碼'}
                          </span>
                          <span className="text-slate-400 font-mono font-bold shrink-0">-</span>
                          <input
                            ref={suffixPart1Ref}
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            disabled={allLocked}
                            aria-label="物料編號-中3碼"
                            value={displayedSuffixPart1}
                            placeholder="000"
                            onFocus={handleSuffixInputFocus}
                            onChange={(e) => applySuffixSegmentRaw(1, e.target.value)}
                            onPaste={(e) => handleSuffixSegmentPaste(1, e)}
                            onKeyDown={(e) => handleSuffixSegmentKeyDown(1, e)}
                            className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono text-center tracking-wider focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                          />
                          <span className="text-slate-400 font-mono font-bold shrink-0">-</span>
                          <input
                            ref={suffixPart2Ref}
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            disabled={allLocked}
                            aria-label="物料編號-末3碼"
                            value={displayedSuffixPart2}
                            placeholder="025"
                            onFocus={handleSuffixInputFocus}
                            onChange={(e) => applySuffixSegmentRaw(2, e.target.value)}
                            onPaste={(e) => handleSuffixSegmentPaste(2, e)}
                            onKeyDown={(e) => handleSuffixSegmentKeyDown(2, e)}
                            className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono text-center tracking-wider focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                          />
                        </div>
                      </div>
                    ) : (
                      <p className="text-[10px] text-slate-500 leading-relaxed pt-0.5">
                        所選圖塊具不同物料前 3 碼，此處僅批次調整「規格」，避免誤混寫不同零件料號。
                      </p>
                    )}
                  </div>

                  {/* 階段 1：基礎物料屬性（唯讀檢視；僅單選顯示，不可於貼圖區直接修改） */}
                  {!isMultiBatch && (
                    <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold text-slate-600">
                          基礎物料屬性（唯讀）
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {ownerLibraryGroup && (
                            <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 text-[9px] font-semibold border border-indigo-200">
                              圖塊群
                            </span>
                          )}
                          <span className="text-[9.5px] text-slate-400">於右側圖塊欄修改</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5">
                        <div className="col-span-3">
                          <div className="text-[10px] font-semibold text-slate-400 mb-0.5">名稱</div>
                          <div className="px-2 py-1 rounded-lg bg-slate-100/90 border border-slate-200/80 text-xs font-medium text-slate-700 truncate select-text">
                            {effectiveBlockName ? (
                              effectiveBlockName
                            ) : (
                              <span className="text-slate-400 italic font-normal">未設定</span>
                            )}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <div className="text-[10px] font-semibold text-slate-400 mb-0.5">
                            物料編號-前3碼
                          </div>
                          <div className="px-2 py-1 rounded-lg bg-slate-100/90 border border-slate-200/80 text-xs font-mono font-semibold text-slate-700 truncate select-text">
                            {effectivePartCodePrefix ? (
                              effectivePartCodePrefix
                            ) : (
                              <span className="text-slate-400 italic font-sans font-normal">未設定</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5">
                        <div className="col-span-3">
                          <div className="text-[10px] font-semibold text-slate-400 mb-0.5">分類</div>
                          <div className="px-2 py-1 rounded-lg bg-slate-100/90 border border-slate-200/80 text-xs font-medium text-slate-700 truncate select-text">
                            {materialState.categoryLabel || effectiveCategory ? (
                              materialState.categoryLabel || effectiveCategory
                            ) : (
                              <span className="text-slate-400 italic font-normal">未設定</span>
                            )}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <div className="text-[10px] font-semibold text-slate-400 mb-0.5">單位</div>
                          <div className="px-2 py-1 rounded-lg bg-slate-100/90 border border-slate-200/80 text-xs font-semibold text-slate-700 truncate select-text">
                            {effectiveMeasureMode === 'METER' ? 'M' : '只'}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ==================== 第二頁：物件屬性 ==================== */}
              {stampAttrTab === 'object' && (
                <div className="space-y-2">
                  {/* 線粗（線寬）快捷 + 自訂數值 */}
                  <div className="bg-slate-50/85 rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] font-semibold text-slate-500">線粗</div>
                    <div className="flex flex-wrap items-center gap-1">
                      {STROKE_WIDTH_OPTIONS.map((wOpt) => {
                        const active =
                          uniformStrokeWidth !== null && Math.abs(uniformStrokeWidth - wOpt) < 0.05;
                        return (
                          <button
                            key={wOpt}
                            type="button"
                            disabled={allLocked}
                            onClick={() => {
                              customStrokeWidthFocusedRef.current = false;
                              updateSelectedProps({ strokeWidth: wOpt }, true);
                              setCustomStrokeWidthDraft(String(wOpt));
                            }}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-mono font-semibold border transition disabled:opacity-35 ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {wOpt.toFixed(1)}
                          </button>
                        );
                      })}
                      <input
                        type="number"
                        inputMode="decimal"
                        step={0.1}
                        min={0.1}
                        disabled={allLocked}
                        value={customStrokeWidthDraft}
                        placeholder={uniformStrokeWidth === null && isMulti ? '混合' : '預設'}
                        onFocus={(e) => {
                          customStrokeWidthFocusedRef.current = true;
                          e.currentTarget.select();
                        }}
                        onBlur={() => {
                          if (!customStrokeWidthFocusedRef.current) return;
                          customStrokeWidthFocusedRef.current = false;
                          commitCustomStrokeWidthDraft();
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            customStrokeWidthFocusedRef.current = false;
                            commitCustomStrokeWidthDraft();
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            customStrokeWidthFocusedRef.current = false;
                            setCustomStrokeWidthDraft(
                              uniformStrokeWidth !== null ? String(uniformStrokeWidth) : ''
                            );
                            e.currentTarget.blur();
                          }
                        }}
                        onChange={(e) => handleCustomStrokeWidthChange(e.target.value)}
                        aria-label="圖塊線粗數值"
                        className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500 disabled:opacity-45"
                      />
                      {hasExplicitStrokeWidth && (
                        <button
                          type="button"
                          disabled={allLocked}
                          onClick={() => {
                            customStrokeWidthFocusedRef.current = false;
                            updateSelectedProps({ strokeWidth: undefined }, true);
                            setCustomStrokeWidthDraft('');
                          }}
                          title="還原圖塊原始線粗"
                          className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-35"
                        >
                          還原
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 線條顏色 */}
                  {selectionColorSummary.canColor && (
                    <div className="bg-slate-50/85 rounded-xl p-2.5 border border-slate-200/80">
                      <div className="text-[10px] font-semibold text-slate-500 mb-1.5">線條顏色</div>
                      {renderColorControls(true)}
                    </div>
                  )}

                  {/* 管長（跟隨預設單位 mm / cm / M，最小 1mm） */}
                  {!isMultiBatch && singleResizablePipeInfo && (() => {
                    const curM = singleResizablePipeInfo.el.lengthM || 1;
                    const unitLabel = getDimensionUnitLabel(lineUnit);
                    const altReadout =
                      lineUnit === 'mm'
                        ? `= ${formatMetersWithUnit(curM, 'cm')} · ${formatMetersWithUnit(curM, 'm')}`
                        : lineUnit === 'cm'
                          ? `= ${formatMetersWithUnit(curM, 'mm')} · ${formatMetersWithUnit(curM, 'm')}`
                          : `= ${formatMetersWithUnit(curM, 'cm')} · ${formatMetersWithUnit(curM, 'mm')}`;
                    return (
                      <div className="space-y-1.5 bg-slate-50/85 px-2.5 py-2 rounded-xl border border-slate-200/80">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-600">
                            管長({unitLabel})
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step={getStepForUnit(lineUnit)}
                            min={getMinLengthForUnit(lineUnit)}
                            max={metersToUnitValue(MAX_PIPE_LENGTH_M, lineUnit)}
                            disabled={allLocked}
                            value={pipeLenDraft}
                            onFocus={(e) => {
                              pipeLenFocusedRef.current = true;
                              e.currentTarget.select();
                            }}
                            onBlur={() => {
                              if (!pipeLenFocusedRef.current) return;
                              pipeLenFocusedRef.current = false;
                              commitPipeLenDraft();
                            }}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                pipeLenFocusedRef.current = false;
                                commitPipeLenDraft();
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                pipeLenFocusedRef.current = false;
                                setPipeLenDraft(formatMetersInUnit(curM, lineUnit));
                                e.currentTarget.blur();
                              }
                            }}
                            onChange={(e) => handlePipeLenChange(e.target.value)}
                            aria-label={`管長（${unitLabel}）`}
                            className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-center"
                          />
                          <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5 ml-auto">
                            {(['m', 'cm', 'mm'] as const).map((u) => (
                              <button
                                key={u}
                                type="button"
                                disabled={allLocked}
                                onClick={() => selectLineUnit(u)}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold transition ${
                                  lineUnit === u
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-500 hover:bg-slate-100'
                                }`}
                              >
                                {getDimensionUnitLabel(u)}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">{altReadout}</div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* ==================== 第三頁：文字屬性 ==================== */}
              {stampAttrTab === 'text' && (
                <div className="space-y-2">
                  {/* 單選管線：整併「管線標示長度（BOM 計量依據）」與「顯示／平行」控制為單一卡片，消除重複文字 */}
                  {!isMultiBatch && singleEl && isLeadPipeBlock ? (
                    <div className="rounded-xl bg-blue-50/60 border border-blue-200/80 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-bold text-blue-800">
                          管線標示長度（BOM 計量依據）
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={allLocked}
                            onClick={() => toggleSelectedLabelVisibility()}
                            className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border flex items-center justify-center gap-1 shrink-0 transition disabled:opacity-35 ${
                              batchLabelSummary.allVisible
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70'
                                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {batchLabelSummary.allVisible ? (
                              <>
                                <Eye className="w-3 h-3" /> 顯示
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3 h-3" /> 隱藏
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={allLocked}
                            onClick={handleToggleLabelOrientation}
                            data-tooltip={
                              batchLabelSummary.allHorizontal
                                ? '目前為水平文字（點擊切換回沿線平行）'
                                : '目前為沿線平行（點擊切換為水平 0°）'
                            }
                            data-tooltip-pos="top"
                            className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition disabled:opacity-35 ${
                              batchLabelSummary.allHorizontal
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-300 hover:bg-indigo-100/80'
                                : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100/80'
                            }`}
                          >
                            {batchLabelSummary.allHorizontal ? '水平' : '平行'}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {pipeLabelPrefix && (
                          <span
                            className="px-2 py-1 rounded-lg border border-blue-200/90 bg-white text-xs font-mono font-bold text-slate-700 shrink-0"
                            title="由圖塊既有屬性自動抓取之分類與口徑前綴"
                          >
                            {`${pipeLabelPrefix}-`}
                          </span>
                        )}
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={allLocked}
                          value={pipeLabelLenDraft}
                          placeholder="未填（BOM 0M）"
                          onFocus={(e) => {
                            pipeLabelLenFocusedRef.current = true;
                            pipeLabelLenHistoryPushedRef.current = false;
                            e.currentTarget.select();
                          }}
                          onBlur={() => {
                            if (!pipeLabelLenFocusedRef.current) return;
                            pipeLabelLenFocusedRef.current = false;
                            commitPipeLabelLenDraft();
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              pipeLabelLenFocusedRef.current = false;
                              commitPipeLabelLenDraft();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              pipeLabelLenFocusedRef.current = false;
                              pipeLabelLenHistoryPushedRef.current = false;
                              setPipeLabelLenDraft(getCurrentPipeLenToken());
                              e.currentTarget.blur();
                            }
                          }}
                          onChange={(e) => handlePipeLabelLenChange(e.target.value)}
                          aria-label="管線標示長度數值"
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-blue-300 bg-white text-xs font-mono font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/25"
                        />
                        <span className="text-[10px] font-mono font-bold text-blue-700 shrink-0">M</span>
                      </div>
                      {!resolvedPipeSpec.trim() && (
                        <p className="text-[10px] text-amber-700">
                          提示：尚未填入規格尺寸，請至「物料屬性」頁選取規格（如 Ø25）以自動組合完整標示。
                        </p>
                      )}
                    </div>
                  ) : (
                    /* 非管線單選或多選批次：保留標註文字內容 ＋ 顯示／隱藏 ＋ 平行／水平切換 */
                    <div className="bg-slate-50/85 rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-semibold text-slate-500">
                          {!isMultiBatch && singleEl ? '標註文字與方向' : '批次標註顯示與方向'}
                        </span>
                        {!isMultiBatch &&
                          singleEl &&
                          workspaceMode === 'STAMP' &&
                          singleEl.isLabelManuallyEdited && (
                            <button
                              type="button"
                              disabled={allLocked}
                              onClick={() => {
                                customTextFocusedRef.current = false;
                                customTextHistoryPushedRef.current = false;
                                setCustomTextDraft(autoComposedLabelForLead);
                                updateSelectedProps(
                                  {
                                    customText: autoComposedLabelForLead,
                                    isLabelManuallyEdited: false,
                                  },
                                  true
                                );
                              }}
                              className="text-[10px] font-semibold text-blue-600 hover:text-blue-700 transition"
                              title="恢復自動組合預設標註文字"
                            >
                              恢復自動
                            </button>
                          )}
                      </div>
                      <div className="flex items-center gap-1">
                        {!isMultiBatch && singleEl && (
                          <input
                            type="text"
                            value={customTextDraft}
                            placeholder="自動 / 自訂"
                            onFocus={(e) => {
                              customTextFocusedRef.current = true;
                              customTextHistoryPushedRef.current = false;
                              e.currentTarget.select();
                            }}
                            onBlur={() => {
                              if (!customTextFocusedRef.current) return;
                              customTextFocusedRef.current = false;
                              customTextHistoryPushedRef.current = false;
                              if (workspaceMode === 'STAMP' && customTextDraft.trim() === '') {
                                setCustomTextDraft(autoComposedLabelForLead);
                                updateSelectedProps(
                                  {
                                    customText: autoComposedLabelForLead,
                                    isLabelManuallyEdited: false,
                                  },
                                  false
                                );
                              }
                            }}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                customTextFocusedRef.current = false;
                                customTextHistoryPushedRef.current = false;
                                if (workspaceMode === 'STAMP' && customTextDraft.trim() === '') {
                                  setCustomTextDraft(autoComposedLabelForLead);
                                  updateSelectedProps(
                                    {
                                      customText: autoComposedLabelForLead,
                                      isLabelManuallyEdited: false,
                                    },
                                    false
                                  );
                                }
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                customTextFocusedRef.current = false;
                                customTextHistoryPushedRef.current = false;
                                setCustomTextDraft(
                                  singleEl.customText ||
                                    (workspaceMode === 'STAMP' ? autoComposedLabelForLead : '')
                                );
                                e.currentTarget.blur();
                              }
                            }}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setCustomTextDraft(nextVal);
                              if (allLocked) return;
                              const shouldRecord = !customTextHistoryPushedRef.current;
                              if (shouldRecord) {
                                customTextHistoryPushedRef.current = true;
                              }
                              const trimmed = nextVal.trim();
                              if (trimmed === '') {
                                updateSelectedProps(
                                  {
                                    customText: '',
                                    isLabelManuallyEdited: false,
                                  },
                                  shouldRecord
                                );
                                return;
                              }
                              const isManual =
                                workspaceMode === 'STAMP'
                                  ? trimmed !== autoComposedLabelForLead
                                  : true;
                              updateSelectedProps(
                                {
                                  customText: nextVal,
                                  isLabelManuallyEdited: isManual,
                                  ...(singleEl.showLabel === false ? { showLabel: true } : {}),
                                },
                                shouldRecord
                              );
                            }}
                            className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-blue-500"
                          />
                        )}

                        <button
                          type="button"
                          disabled={allLocked}
                          onClick={() => {
                            if (!isMultiBatch && singleEl) {
                              toggleSelectedLabelVisibility();
                            } else {
                              updateSelectedProps({ showLabel: !batchLabelSummary.allVisible }, true);
                            }
                          }}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border flex items-center justify-center gap-1 shrink-0 transition disabled:opacity-35 ${
                            isMultiBatch ? 'flex-1' : ''
                          } ${
                            batchLabelSummary.allVisible
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70'
                              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {batchLabelSummary.allVisible ? (
                            <>
                              <Eye className="w-3 h-3" /> 顯示
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-3 h-3" /> 隱藏
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={allLocked}
                          onClick={handleToggleLabelOrientation}
                          data-tooltip={
                            batchLabelSummary.allHorizontal
                              ? '目前為水平文字（點擊切換回沿線平行）'
                              : '目前為沿線平行（點擊切換為水平 0°）'
                          }
                          data-tooltip-pos="top"
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border shrink-0 transition disabled:opacity-35 ${
                            isMultiBatch ? 'flex-1' : ''
                          } ${
                            batchLabelSummary.allHorizontal
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-300 hover:bg-indigo-100/80'
                              : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100/80'
                          }`}
                        >
                          {batchLabelSummary.allHorizontal ? '水平' : '平行'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 文字大小（字級）快捷 + 自訂數值 */}
                  <div className="bg-slate-50/85 rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] font-semibold text-slate-500">字級</div>
                    <div className="flex flex-wrap items-center gap-1">
                      {BLOCK_FONT_SIZE_OPTIONS.map((fsOpt) => {
                        const active = Math.abs((leadEl.fontSize ?? 12.5) - fsOpt) < 0.05;
                        return (
                          <button
                            key={fsOpt}
                            type="button"
                            disabled={allLocked}
                            onClick={() => {
                              blockFontSizeFocusedRef.current = false;
                              updateSelectedProps({ fontSize: fsOpt }, true);
                              setBlockFontSizeDraft(String(fsOpt));
                            }}
                            className={`px-2 py-1 rounded-md text-[10.5px] font-mono font-semibold border transition disabled:opacity-35 ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {fsOpt}
                          </button>
                        );
                      })}
                      <input
                        type="number"
                        inputMode="decimal"
                        step={0.5}
                        min={1}
                        disabled={allLocked}
                        value={blockFontSizeDraft}
                        placeholder="12.5"
                        onFocus={(e) => {
                          blockFontSizeFocusedRef.current = true;
                          e.currentTarget.select();
                        }}
                        onBlur={() => {
                          if (!blockFontSizeFocusedRef.current) return;
                          blockFontSizeFocusedRef.current = false;
                          commitBlockFontSizeDraft();
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            blockFontSizeFocusedRef.current = false;
                            commitBlockFontSizeDraft();
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            blockFontSizeFocusedRef.current = false;
                            setBlockFontSizeDraft(String(leadEl.fontSize ?? 12.5));
                            e.currentTarget.blur();
                          }
                        }}
                        onChange={(e) => handleBlockFontSizeChange(e.target.value)}
                        aria-label="圖塊文字大小"
                        className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500 disabled:opacity-45"
                      />
                      <span className="text-[10px] text-slate-400 font-mono">px</span>
                      {selectedElements.some((el) => el.fontSize !== undefined) && (
                        <button
                          type="button"
                          disabled={allLocked}
                          onClick={() => {
                            blockFontSizeFocusedRef.current = false;
                            updateSelectedProps({ fontSize: undefined }, true);
                            setBlockFontSizeDraft('12.5');
                          }}
                          title="還原預設字級 (12.5px)"
                          className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-35"
                        >
                          還原
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 文字顏色（獨立於線條顏色，未指定時自動跟隨線色） */}
                  <div className="bg-slate-50/85 rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-slate-500">文字顏色</span>
                      <span className="text-[9.5px] text-slate-400">
                        {batchLabelSummary.hasExplicitLabelColor ? '已獨立上色' : '目前跟隨線色'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={allLocked}
                        onClick={() => applyLabelColor(ELEMENT_COLOR_NEW)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-35 ${
                          batchLabelSummary.uniformLabelColor === ELEMENT_COLOR_NEW
                            ? 'border-red-500 bg-red-50 text-red-700 ring-1 ring-red-400'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626] shrink-0" />
                        <span>紅</span>
                      </button>

                      <button
                        type="button"
                        disabled={allLocked}
                        onClick={() => applyLabelColor(ELEMENT_COLOR_EXISTING)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-35 ${
                          batchLabelSummary.uniformLabelColor === ELEMENT_COLOR_EXISTING
                            ? 'border-blue-500 bg-blue-50 text-blue-700 ring-1 ring-blue-400'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-[#1d4ed8] shrink-0" />
                        <span>藍</span>
                      </button>

                      {OTHER_COLOR_SWATCHES.map((sw) => (
                        <button
                          key={sw.hex}
                          type="button"
                          disabled={allLocked}
                          onClick={() => applyLabelColor(sw.hex)}
                          data-tooltip={sw.title}
                          data-tooltip-pos="top"
                          aria-label={`文字顏色：${sw.title}`}
                          style={{ backgroundColor: sw.hex }}
                          className={`w-5 h-5 rounded-full transition disabled:opacity-35 ${
                            batchLabelSummary.uniformLabelColor === sw.hex
                              ? 'ring-2 ring-offset-1 ring-slate-800 scale-110'
                              : 'border border-black/15 opacity-90 hover:opacity-100 hover:scale-105'
                          }`}
                        />
                      ))}

                      <label
                        data-tooltip="自訂文字顏色"
                        data-tooltip-pos="top"
                        className="relative w-5 h-5 rounded-full border border-slate-300 cursor-pointer overflow-hidden flex items-center justify-center shrink-0"
                        style={{
                          background:
                            'conic-gradient(#dc2626, #d97706, #16a34a, #0ea5e9, #1d4ed8, #7c3aed, #dc2626)',
                        }}
                      >
                        <input
                          type="color"
                          disabled={allLocked}
                          value={batchLabelSummary.activeDisplayHex || ELEMENT_COLOR_NEW}
                          onPointerDown={() => {
                            labelColorPickerPushedRef.current = false;
                          }}
                          onFocus={() => {
                            labelColorPickerPushedRef.current = false;
                          }}
                          onBlur={() => {
                            labelColorPickerPushedRef.current = false;
                            labelColorCommit.flushCommit();
                          }}
                          onChange={(e) => {
                            const nextHex = e.target.value;
                            const record = !labelColorPickerPushedRef.current;
                            labelColorPickerPushedRef.current = true;
                            updateSelectedProps({ labelColor: nextHex }, record);
                            labelColorCommit.scheduleCommit(nextHex);
                          }}
                          aria-label="自訂文字顏色"
                          className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                        />
                      </label>

                      {batchLabelSummary.hasExplicitLabelColor && (
                        <button
                          type="button"
                          disabled={allLocked}
                          onClick={() => applyLabelColor(undefined, '文字顏色已改回跟隨線條顏色')}
                          className="px-1.5 py-1 rounded-lg border border-slate-200 bg-white text-[10px] text-slate-600 hover:bg-slate-100 disabled:opacity-35 flex items-center gap-0.5"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>同線色</span>
                        </button>
                      )}
                    </div>
                    <FavoriteColorQueue
                      compact
                      disabled={allLocked}
                      activeColor={batchLabelSummary.uniformLabelColor}
                      onSelect={(hex) => applyLabelColor(hex)}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ELEMENT_COLOR_PRESETS,
  ELEMENT_COLOR_NEW,
  ERASER_MAX_SIZE,
  ERASER_MIN_SIZE,
  ERASER_SIZE_PRESETS,
  FILL_PATTERN_OPTIONS,
  FILL_SPACING_PRESETS,
  PX_PER_CM,
  PX_PER_MM,
  resolveTextFontFamily,
  TEXT_DEFAULT_COLOR,
  type DimensionUnit,
} from '../../constants/canvas';
import { getBlockSvgContent, getDefById } from '../../data/blocks';
import { buildFillContoursPathD, getFillPatternLabel } from '../../engine/regionFiller';
import { FillPatternIcon } from '../common/FillPatternIcon';
import {
  areElementGuidesAllValidSixWay,
  buildLiveGeometricConnections,
  collectDownstreamElementsBFS,
  findTransformPivotForElement,
  getElementConnectionWorldPoints,
  isBlockResizablePipe,
  resolveInitialBlockAngle,
  resolveInitialBlockLengthM,
  resolveNearestSixWayAngleForElement,
  snapDragRotationAngle,
} from '../../engine/connectionTopology';
import {
  computeCurvePatchFromWorldPoints,
  computeQuadBezierLength,
  ctrlPointFromCurveMid,
  evalQuadBezier,
  getDrawCurveMetrics,
  getElementLabelColor,
  getElementLabelText,
  getElementScale,
  getElementTransformAttr,
  getElementWorldBounds,
  getFreehandLocalBox,
  getFreehandStrokeHalfWidth,
  getUnionBounds,
  localToWorld,
  normalizeReadableLineAngle,
} from '../../engine/geometry';
import { applyStrokeWidthScaleCompensation } from '../../engine/elementColor';
import {
  areSelectedElementsScalableNonRed,
  clampElementScale,
  OBJECT_WHEEL_ZOOM_STEP,
} from '../../engine/elementScale';
import { applyCutTouchScreenOffset, resolveCutCursorSnap } from '../../engine/cutCursorSnap';
import {
  buildLeaderObstacles,
  computeLeaderHandleTouchRadiusWorld,
  computeLeaderLabelLayout,
  computeLeaderLabelTouchRect,
  computeLeaderTextGrabOffset,
  computeLinearLabelGrabOffset,
  computeLinearLabelHitBox,
  computeLinearLabelLayout,
  isNonLinearLeaderElement,
  isWorldPointInLeaderLabelTouchBox,
  isWorldPointInLinearLabelTouchBox,
  type LeaderObstacle,
  type LinearLabelGrabOffset,
  projectPointerOntoLinearLabel,
  updateLeaderElbowFromPointer,
  updateLeaderTextFromPointer,
} from '../../engine/labelLayout';
import {
  type AttachedLabelHandleKind,
  reconcileLabelMoveElId,
  resolveAttachedLabelPointerDown,
  resolveTouchSelectionRollbackOnPinch,
  resolveTwoFingerPinchTargetMode,
  shouldAllowEmptySpaceObjectDrag,
  shouldUndoSingleFingerHistoryOnPinch,
  type TouchSelectionRollbackSnapshot,
} from '../../engine/labelMoveMode';
import { computeCutIntersections } from '../../engine/lineCutter';
import {
  buildMarqueeRect,
  selectElementsByLasso,
  selectElementsByMarquee,
  type MarqueeRect,
} from '../../engine/marquee';
import { resolveStampElementRenderStrokeColor } from '../../engine/materialCatalog';
import {
  createMultiFingerTapState,
  disqualifyMultiFingerTap,
  onMultiTouchCancel,
  onMultiTouchEnd,
  onMultiTouchMove,
  onMultiTouchStart,
  shouldActivatePinchTransform,
  type TouchSample,
} from '../../engine/multiTouchGesture';
import {
  findClosestEndpointSnapPair,
  findNearbyAndSnapNode,
  findNearestNodeOnElement,
  getElementNodes,
} from '../../engine/nodes';
import {
  computeDragIntersections,
  type DragIntersectionPoint,
} from '../../engine/dragIntersections';
import {
  computeOrthoLockedDelta,
  formatOrthoDragBadgeText,
  getSelectionBoundsCenter,
  isPointInsideSelectionBounds,
  type OrthoLockAxis,
} from '../../engine/orthoDrag';
import {
  computeQuadDragRect,
  getPolygonLocalBox,
  getPolygonLocalVertices,
  getPolygonShapeLabel,
  getPolygonSideLengthPx,
} from '../../engine/polygon';
import {
  escXml,
  formatMetersWithUnit,
  formatPxWithUnit,
  MIN_PIPE_LENGTH_M,
  pxToMeters,
} from '../../engine/scale';
import { findGridSnapPoint, resolveConstrainedGridPoint } from '../../engine/gridSnap';
import { getToolCursor } from '../../engine/toolCursors';
import {
  clientToWorldPoint,
  computePinchViewport,
  getViewportSvgTransform,
  worldToContainerPoint,
} from '../../engine/viewport';
import { measureDrawTextBox } from '../../engine/textMetrics';
import {
  buildTextEditElementPatch,
  isWithinLongPressMoveThreshold,
  resolveInitialEditableText,
  TEXT_LONG_PRESS_MS,
} from '../../engine/textQuickEdit';
import {
  applyMultiTouchObjectTransform,
  getTwoFingerAngleDeg,
  shortestAngleDeltaDeg,
} from '../../engine/pinchObjectTransform';
import { bakeElementGeometry } from '../../engine/transformBake';
import { getActiveDeviceProfile, useDeviceStore } from '../../store/useDeviceStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { BlockAttributesConfig } from '../../types/block';
import type { CanvasElement, Point, SnapNode, TextAlignMode, WorldBounds } from '../../types/element';
import type { DraftShape } from '../../types/interaction';
import type { BlockConnectionEdge } from '../../types/project';
import { getActiveLibraryDragDefId } from '../library/LibraryBlockCard';
import {
  learnSnapCorrectionIfEligible,
  trackRecentSnapConnectionForElement,
} from '../../utils/snapPreferenceLearning';

export interface CanvasViewportHandle {
  resetViewToFit: () => void;
  zoomByCenter: (factor: number) => void;
  getSvgElement: () => SVGSVGElement | null;
  getContainerRect: () => DOMRect | null;
}

interface CanvasViewportProps {
  onCursorWorldChange: (pt: Point) => void;
  onImportFiles: (files: File[]) => void;
  onLibraryDragHover: (clientX: number, clientY: number) => boolean;
  onLibraryDragDrop: (clientX: number, clientY: number) => boolean;
  onLibraryDragEnd: () => void;
  children?: React.ReactNode;
}

type InteractionMode =
  | null
  | 'PAN'
  | 'PINCH'
  | 'PINCH_SETTLE'
  | 'MARQUEE'
  | 'DRAG_EL'
  | 'DRAG_GROUP'
  | 'RESIZE_PIPE'
  | 'RESIZE_LINE'
  | 'RESIZE_CURVE'
  | 'ROTATE_EL'
  | 'ENDPOINT_PENDING'
  | 'DRAG_LINEAR_LABEL'
  | 'DRAG_LEADER_ELBOW'
  | 'DRAG_LEADER_TEXT'
  | 'TAP_EXIT_LABEL_MOVE'
  | 'DRAW_LINE'
  | 'DRAW_CURVE_END'
  | 'DRAW_CURVE_CTRL'
  | 'DRAW_FREEHAND'
  | 'DRAW_POLYGON'
  | 'DRAW_RECT'
  | 'DRAW_CIRCLE'
  | 'TAP_TEXT'
  | 'TAP_FILL'
  | 'ERASE_STROKE'
  | 'CUT_MOVE'
  | 'MEASURE_TEMP';

interface PointerInteractionRef {
  mode: InteractionMode;
  startClient: Point;
  startWorld: Point;
  startPan: Point;
  panButton: number;
  dragMoved: boolean;
  historyPushed: boolean;
  origPositions: Map<string, Point>;
  anchorOffset: Point | null;
  resizeElId: string | null;
  resizeSide: 1 | 2;
  resizeCurveHandle: '1' | '2' | 'ctrl';
  endpointPendingKind: 'PIPE' | 'LINE' | 'CURVE';
  endpointAxisUnit: Point;
  rotatePivotWorld: Point;
  rotateStartPointerAngleDeg: number;
  rotateStartElAngleDeg: number;
  rotateLastAppliedAngleDeg: number;
  curveP1: Point;
  curveP2: Point;
  curveCtrl: Point;
  curveStage2Pressed: boolean;
  tapTextElId: string | null;
  lastEraserWorld: Point | null;
  erasedInStroke: boolean;
  overLibrary: boolean;
  startedFromEmptySpace: boolean;
  labelGrabOffset: LinearLabelGrabOffset;
  leaderTextGrabOffset: Point;
  leaderObstaclesCache: LeaderObstacle[];
  leaderOwnerBoundsCache: WorldBounds | undefined;
  pendingEnterLabelMoveElId: string | null;
  relativeStartScreen: Point;
  dragPointerType: string;
  lastDragWorld: Point;
  lastDragScreen: Point;
  dragStartCenter: Point;
  pendingShiftDeselectId: string | null;
  loopWarned?: boolean;
  pipeMovedDownstreamIds?: string[];
}

interface OrthoDragOverlayState {
  axis: OrthoLockAxis;
  anchorWorld: Point;
  cursorScreen: Point;
  distanceText: string;
}

interface InlineTextEditState {
  /** null 表示新建文字；有值表示原地編輯既有 draw_text */
  elId: string | null;
  worldPt: Point;
  value: string;
  color: string;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number;
  textAlign?: TextAlignMode;
}

interface FloatingTextEditState {
  elId: string;
  value: string;
  initialText: string;
  origCustomText: string;
  origShowLabel: boolean;
  origPipeLabelLength: string | undefined;
  origSelectedIds: string[];
  title: string;
}

function buildLabelSvgInnerHtml(text: string, x: number, fontSize: number): string {
  if (!text.includes('\n')) return escXml(text);
  const lines = text.split('\n');
  const lineH = fontSize * 1.25;
  return lines
    .map(
      (line, i) =>
        `<tspan x="${x}" dy="${i === 0 ? '0' : lineH.toFixed(1)}">${escXml(line || ' ')}</tspan>`
    )
    .join('');
}

function NodeMarker({
  node,
  color,
  strong,
  sizeScale = 1,
}: {
  node: SnapNode;
  color: string;
  strong?: boolean;
  sizeScale?: number;
}) {
  // 自製接續點：拖曳對接命中時顯示醒目綠色高亮圓圈提示
  if (node.kind === 'connection') {
    if (strong) {
      return (
        <g className="pointer-events-none">
          <circle cx={node.x} cy={node.y} r={9.5 * sizeScale} fill="#10b981" fillOpacity={0.22} />
          <circle cx={node.x} cy={node.y} r={6.2 * sizeScale} fill="none" stroke="#10b981" strokeWidth={1.8 * sizeScale} />
          <circle cx={node.x} cy={node.y} r={2.8 * sizeScale} fill="#10b981" stroke="#ffffff" strokeWidth={1.1 * sizeScale} />
        </g>
      );
    }
    return (
      <g className="pointer-events-none">
        <circle cx={node.x} cy={node.y} r={4.2 * sizeScale} fill={color} fillOpacity={0.18} />
        <circle cx={node.x} cy={node.y} r={2.4 * sizeScale} fill="#ffffff" stroke={color} strokeWidth={1.2 * sizeScale} />
      </g>
    );
  }

  // 與端點手把保持一致的精緻比例（可隨全域端點大小設定等比例縮放）
  const r = (strong ? 2.4 : 1.85) * sizeScale;
  const sw = (strong ? 0.95 : 0.75) * sizeScale;
  if (node.kind === 'midpoint') {
    const s = (strong ? 3.2 : 2.5) * sizeScale;
    const pts = `${node.x},${node.y - s} ${node.x - s * 0.9},${node.y + s * 0.72} ${node.x + s * 0.9},${node.y + s * 0.72}`;
    return (
      <g className="pointer-events-none">
        {strong && <circle cx={node.x} cy={node.y} r={5.5 * sizeScale} fill={color} fillOpacity={0.22} />}
        <polygon points={pts} fill="#ffffff" stroke={color} strokeWidth={sw} />
      </g>
    );
  }
  return (
    <g className="pointer-events-none">
      {strong && <circle cx={node.x} cy={node.y} r={5.5 * sizeScale} fill={color} fillOpacity={0.22} />}
      <circle cx={node.x} cy={node.y} r={r} fill="#ffffff" stroke={color} strokeWidth={sw} />
    </g>
  );
}

function GridSnapMarker({
  pt,
  zoom,
  strong,
  sizeScale = 1,
}: {
  pt: Point;
  zoom: number;
  strong?: boolean;
  sizeScale?: number;
}) {
  const s = (1 / Math.sqrt(Math.max(0.25, zoom))) * sizeScale;
  const arm = (strong ? 6.5 : 5.0) * s;
  const r = (strong ? 3.2 : 2.5) * s;
  const sw = (strong ? 1.6 : 1.25) * s;
  return (
    <g className="pointer-events-none">
      {strong && <circle cx={pt.x} cy={pt.y} r={8 * s} fill="#0284c7" fillOpacity={0.18} />}
      <line x1={pt.x - arm} y1={pt.y} x2={pt.x + arm} y2={pt.y} stroke="#0284c7" strokeWidth={sw} />
      <line x1={pt.x} y1={pt.y - arm} x2={pt.x} y2={pt.y + arm} stroke="#0284c7" strokeWidth={sw} />
      <circle cx={pt.x} cy={pt.y} r={r} fill="#ffffff" stroke="#0284c7" strokeWidth={sw} />
    </g>
  );
}

export const CanvasViewport = forwardRef<CanvasViewportHandle, CanvasViewportProps>(function CanvasViewport(
  {
    onCursorWorldChange,
    onImportFiles,
    onLibraryDragHover,
    onLibraryDragDrop,
    onLibraryDragEnd,
    children,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const elements = useEditorStore((s) => s.elements);
  const connections = useEditorStore((s) => s.connections);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const transformPreview = useEditorStore((s) => s.transformPreview);
  const renderVersion = useEditorStore((s) => s.renderVersion);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const zoom = useEditorStore((s) => s.zoom);
  const canvasAngle = useEditorStore((s) => s.canvasAngle);
  const showGrid = useEditorStore((s) => s.showGrid);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const endpointSizeScale = useEditorStore((s) => s.endpointSizeScale);
  const gridStyle = useEditorStore((s) => s.gridStyle);
  const gridSpacingCm = useEditorStore((s) => s.gridSpacingCm);
  const gridOpacity = useEditorStore((s) => s.gridOpacity);
  const activeTool = useEditorStore((s) => s.activeTool);
  const drawColor = useEditorStore((s) => s.drawColor);
  const setDrawColor = useEditorStore((s) => s.setDrawColor);
  const defaultFillPattern = useEditorStore((s) => s.defaultFillPattern);
  const setDefaultFillPattern = useEditorStore((s) => s.setDefaultFillPattern);
  const defaultFillSpacing = useEditorStore((s) => s.defaultFillSpacing);
  const setDefaultFillSpacing = useEditorStore((s) => s.setDefaultFillSpacing);
  const defaultFillOpacity = useEditorStore((s) => s.defaultFillOpacity);
  const defaultDimUnit = useEditorStore((s) => s.defaultDimUnit);
  const eraserSize = useEditorStore((s) => s.eraserSize);
  const setEraserSize = useEditorStore((s) => s.setEraserSize);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const showToast = useUiStore((s) => s.showToast);
  const drawToolbarOpen = useUiStore((s) => s.drawToolbarOpen);
  const isCanvasDraggingElement = useUiStore((s) => s.isCanvasDraggingElement);
  const deviceSnap = useDeviceStore((s) => s.profile.snap);

  // 即時互動疊層狀態（懸停節點、懸停物件／端點醒目提示、鄰近靜止/移動節點、吸附目標、網格吸附點、框選矩形、繪圖草稿、HUD）
  const [hoverNode, setHoverNode] = useState<SnapNode | null>(null);
  const [hoveredElId, setHoveredElId] = useState<string | null>(null);
  const [hoveredHandleKey, setHoveredHandleKey] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [nearbyNodes, setNearbyNodes] = useState<SnapNode[]>([]);
  const [movingSnapNodes, setMovingSnapNodes] = useState<SnapNode[]>([]);
  const [activeSnapNode, setActiveSnapNode] = useState<SnapNode | null>(null);
  const [gridSnapPoint, setGridSnapPoint] = useState<(Point & { strong?: boolean }) | null>(null);
  const [lassoPoints, setLassoPoints] = useState<Point[] | null>(null);
  const lassoPointsRef = useRef<Point[]>([]);
  const lassoTotalScreenDistRef = useRef(0);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const marqueeRectRef = useRef<MarqueeRect | null>(null);
  const [draftShape, setDraftShape] = useState<DraftShape | null>(null);
  const [hudText, setHudText] = useState<string | null>(null);
  const [inlineTextEdit, setInlineTextEdit] = useState<InlineTextEditState | null>(null);
  const [eraserCursor, setEraserCursor] = useState<Point | null>(null);
  const eraserCursorRef = useRef<Point | null>(null);
  const [isErasingActive, setIsErasingActive] = useState(false);
  const [isAdjustingEraserSize, setIsAdjustingEraserSize] = useState(false);
  const [cutCursor, setCutCursor] = useState<Point | null>(null);
  const cutCursorRef = useRef<Point | null>(null);
  const [cutStartWorld, setCutStartWorld] = useState<Point | null>(null);
  const cutStartWorldRef = useRef<Point | null>(null);
  const [isDraggingCutCursor, setIsDraggingCutCursor] = useState(false);
  const [isShiftDown, setIsShiftDown] = useState(false);
  const isShiftDownRef = useRef(false);
  const [orthoDragGuide, setOrthoDragGuide] = useState<OrthoDragOverlayState | null>(null);
  const [, setDragIntersections] = useState<DragIntersectionPoint[]>([]);
  const [polyDrawHud, setPolyDrawHud] = useState<{
    text: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [measureDraft, setMeasureDraft] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [activeIntersectionSnap, setActiveIntersectionSnap] = useState<Point | null>(null);

  const updatePolygonDraftAndHud = (
    startWorld: Point,
    endPt: Point,
    shiftHeld: boolean,
    clientX: number,
    clientY: number
  ) => {
    const st = useEditorStore.getState();
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const polySides = st.defaultPolygonSides;
    const dimUnit = st.defaultDimUnit;

    if (polySides === 0) {
      if (shiftHeld) {
        const rx = Math.max(2, Math.abs(endPt.x - startWorld.x));
        const ry = Math.max(2, Math.abs(endPt.y - startWorld.y));
        const r = Math.max(rx, ry);
        const wM = pxToMeters(rx * 2, sc);
        const hM = pxToMeters(ry * 2, sc);
        const dimText = `${formatMetersWithUnit(wM, dimUnit)} × ${formatMetersWithUnit(hM, dimUnit)}`;
        setDraftShape({
          type: 'POLYGON',
          cx: startWorld.x,
          cy: startWorld.y,
          r,
          sides: 0,
          rx,
          ry,
        });
        setHudText(`橢圓 · ${dimText}`);
        setPolyDrawHud({ text: dimText, clientX, clientY });
      } else {
        const r = Math.hypot(endPt.x - startWorld.x, endPt.y - startWorld.y);
        const dM = pxToMeters(r * 2, sc);
        const dimText = `Ø ${formatMetersWithUnit(dM, dimUnit)}`;
        setDraftShape({
          type: 'POLYGON',
          cx: startWorld.x,
          cy: startWorld.y,
          r,
          sides: 0,
        });
        setHudText(`正圓 · ${dimText}`);
        setPolyDrawHud({ text: dimText, clientX, clientY });
      }
      return;
    }

    if (polySides === 4) {
      const q = computeQuadDragRect(startWorld.x, startWorld.y, endPt.x, endPt.y, shiftHeld);
      setDraftShape({
        type: 'POLYGON',
        cx: q.cx,
        cy: q.cy,
        r: Math.hypot(q.w / 2, q.h / 2),
        sides: 4,
        w: q.w,
        h: q.h,
        shiftRect: shiftHeld,
      });
      if (shiftHeld) {
        const wM = pxToMeters(q.w, sc);
        const hM = pxToMeters(q.h, sc);
        const dimText = `${formatMetersWithUnit(wM, dimUnit)} × ${formatMetersWithUnit(hM, dimUnit)}`;
        setHudText(`長方形 · ${dimText}`);
        setPolyDrawHud({ text: dimText, clientX, clientY });
      } else {
        const sideM = pxToMeters(q.w, sc);
        const dimText = `邊長 ${formatMetersWithUnit(sideM, dimUnit)}`;
        setHudText(`正方形 · ${dimText}`);
        setPolyDrawHud({ text: dimText, clientX, clientY });
      }
      return;
    }

    const r = Math.hypot(endPt.x - startWorld.x, endPt.y - startWorld.y);
    const sidePx = getPolygonSideLengthPx(polySides, r);
    const sideM = pxToMeters(sidePx, sc);
    const dimText = `邊長 ${formatMetersWithUnit(sideM, dimUnit)}`;
    setDraftShape({
      type: 'POLYGON',
      cx: startWorld.x,
      cy: startWorld.y,
      r,
      sides: polySides,
    });
    setHudText(`${getPolygonShapeLabel(polySides)} · ${dimText}`);
    setPolyDrawHud({ text: dimText, clientX, clientY });
  };

  const inlineTextInputRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineTextEditRef = useRef<InlineTextEditState | null>(null);
  const inlineTextComposingRef = useRef(false);
  const inlineTextDoneRef = useRef(false);
  const justOpenedTextAtRef = useRef(0);
  inlineTextEditRef.current = inlineTextEdit;

  useEffect(() => {
    if (!showGrid) setGridSnapPoint(null);
  }, [showGrid]);

  useLayoutEffect(() => {
    if (!inlineTextEdit) return;
    inlineTextDoneRef.current = false;
    inlineTextComposingRef.current = false;
    const input = inlineTextInputRef.current;
    if (input) {
      input.focus({ preventScroll: true });
      if (inlineTextEdit.elId) {
        input.select();
      }
    }
  }, [inlineTextEdit?.elId, inlineTextEdit?.worldPt.x, inlineTextEdit?.worldPt.y]);

  const commitInlineTextEdit = (overrideValue?: string, preserveTouches = false) => {
    const edit = inlineTextEditRef.current;
    if (!edit || inlineTextDoneRef.current) return;
    inlineTextDoneRef.current = true;
    inlineTextComposingRef.current = false;

    const trimmed = (overrideValue ?? edit.value).trim();
    const st = useEditorStore.getState();
    const cBlocks = useLibraryStore.getState().customBlocks;

    if (!preserveTouches) {
      activeTouchesRef.current.clear();
      pinchRef.current = null;
    }
    setInlineTextEdit(null);

    if (edit.elId) {
      const target = st.elements.find((item) => item.id === edit.elId);
      if (target && !target.locked && trimmed !== '' && trimmed !== (target.customText || '')) {
        st.pushHistory();
        st.updateElementById(target.id, { customText: trimmed, showLabel: true });
      }
      if (target && st.activeTool === 'TEXT') {
        st.setSelectedIds([target.id], false);
        st.setFloatDetailsOpen(false);
        st.setActiveTool('SELECT');
      }
      return;
    }

    // 新建文字：有輸入內容才落地，自動選取該文字、維持抽屜關閉並切回選取工具
    if (trimmed !== '') {
      st.createAndAddElement(
        'draw_text',
        edit.worldPt.x,
        edit.worldPt.y,
        cBlocks,
        {
          customText: trimmed,
          strokeColor: edit.color,
          fontSize: edit.fontSize,
          fontFamily: edit.fontFamily || 'sans',
          fontWeight: edit.fontWeight || 600,
          showLabel: true,
        },
        true,
        true
      );
      st.setFloatDetailsOpen(false);
      st.setActiveTool('SELECT');
    }
  };

  const cancelInlineTextEdit = () => {
    const edit = inlineTextEditRef.current;
    if (!edit || inlineTextDoneRef.current) return;
    inlineTextDoneRef.current = true;
    inlineTextComposingRef.current = false;
    activeTouchesRef.current.clear();
    pinchRef.current = null;
    setInlineTextEdit(null);
    if (!edit.elId) {
      useEditorStore.getState().setActiveTool('SELECT');
    }
  };

  const [floatingTextEdit, setFloatingTextEdit] = useState<FloatingTextEditState | null>(null);
  const floatingTextEditRef = useRef<FloatingTextEditState | null>(null);
  floatingTextEditRef.current = floatingTextEdit;
  const floatingTextDoneRef = useRef(false);
  const floatingTextComposingRef = useRef(false);
  const floatingTextInputRef = useRef<HTMLTextAreaElement | null>(null);
  const justOpenedFloatingTextAtRef = useRef<number>(0);
  const textLongPressRef = useRef<{
    timerId: ReturnType<typeof setTimeout> | null;
    elId: string;
    pointerId: number;
    startClient: { x: number; y: number };
    fired: boolean;
  } | null>(null);

  const clearTextLongPress = useCallback(() => {
    const lp = textLongPressRef.current;
    if (lp?.timerId) {
      clearTimeout(lp.timerId);
    }
    textLongPressRef.current = null;
  }, []);

  useEffect(() => () => clearTextLongPress(), [clearTextLongPress]);

  useLayoutEffect(() => {
    if (!floatingTextEdit) return;
    floatingTextDoneRef.current = false;
    floatingTextComposingRef.current = false;
    const input = floatingTextInputRef.current;
    if (input) {
      input.focus({ preventScroll: true });
      try {
        input.setSelectionRange(0, input.value.length);
      } catch {
        input.select();
      }
    }
  }, [floatingTextEdit?.elId]);

  const openFloatingTextEditForElement = (elId: string) => {
    const st = useEditorStore.getState();
    const target = st.elements.find((item) => item.id === elId);
    if (!target) return;
    if (target.locked) {
      showToast('此文字已鎖定，請先解鎖再修改');
      return;
    }
    const cBlocks = useLibraryStore.getState().customBlocks;
    const def = getDefById(target.defId, cBlocks);
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const initialText = resolveInitialEditableText(target, def, sc);

    // 取消任何進行中的拖曳／框選準備，避免長按放開後誤觸發移動或取消選取
    const inter = interactionRef.current;
    inter.mode = null;
    inter.dragMoved = false;
    inter.historyPushed = false;
    inter.origPositions.clear();
    inter.pendingShiftDeselectId = null;
    inter.startedFromEmptySpace = false;
    inter.anchorOffset = null;
    inter.resizeElId = null;
    setLassoPoints(null);
    lassoPointsRef.current = [];
    setMarqueeRect(null);
    marqueeRectRef.current = null;
    if (useUiStore.getState().isCanvasDraggingElement) {
      useUiStore.getState().setCanvasDraggingElement(false);
    }

    st.setFloatDetailsOpen(false);
    floatingTextDoneRef.current = false;
    floatingTextComposingRef.current = false;
    justOpenedFloatingTextAtRef.current = Date.now();
    setFloatingTextEdit({
      elId: target.id,
      value: initialText,
      initialText,
      origCustomText: target.customText || '',
      origShowLabel: target.showLabel,
      origPipeLabelLength: target.pipeLabelLength,
      origSelectedIds: [...st.selectedIds],
      title: target.defId === 'draw_text' ? '編輯文字' : '編輯標註文字',
    });
  };

  const handleFloatingTextChange = (nextVal: string) => {
    const edit = floatingTextEditRef.current;
    if (!edit || floatingTextDoneRef.current) return;
    setFloatingTextEdit((prev) => (prev ? { ...prev, value: nextVal } : null));
    if (nextVal.trim() === '') return;

    const st = useEditorStore.getState();
    const target = st.elements.find((item) => item.id === edit.elId);
    if (!target || target.locked) return;
    const cBlocks = useLibraryStore.getState().customBlocks;
    const bMeta = useLibraryStore.getState().blockMetadata;
    const def = getDefById(target.defId, cBlocks);
    const patch = buildTextEditElementPatch(target, def, nextVal, bMeta);
    st.updateElementById(target.id, patch);
  };

  const commitFloatingTextEdit = (overrideValue?: string, preserveTouches = false) => {
    const edit = floatingTextEditRef.current;
    if (!edit || floatingTextDoneRef.current) return;
    floatingTextDoneRef.current = true;
    floatingTextComposingRef.current = false;

    const raw = overrideValue ?? edit.value;
    const trimmed = raw.trim();
    const st = useEditorStore.getState();
    const cBlocks = useLibraryStore.getState().customBlocks;
    const bMeta = useLibraryStore.getState().blockMetadata;

    if (!preserveTouches) {
      activeTouchesRef.current.clear();
      pinchRef.current = null;
    }
    setFloatingTextEdit(null);

    const target = st.elements.find((item) => item.id === edit.elId);
    if (!target || target.locked) return;

    const restoreOrigProps: Partial<CanvasElement> = {
      customText: edit.origCustomText,
      showLabel: edit.origShowLabel,
      pipeLabelLength: edit.origPipeLabelLength,
    };

    // 若清空文字或未實際變更，還原編輯前狀態（避免誤刪文字物件或產生空快照）
    if (trimmed === '' || trimmed === edit.initialText.trim()) {
      st.updateElementById(target.id, restoreOrigProps);
      return;
    }

    // 先還原為編輯前文字與選取狀態，再寫入單筆歷史快照，最後套用最終修改
    st.updateElementById(target.id, restoreOrigProps);
    if (
      edit.origSelectedIds.length !== st.selectedIds.length ||
      edit.origSelectedIds.some((id, idx) => st.selectedIds[idx] !== id)
    ) {
      st.setSelectedIds(edit.origSelectedIds, false);
    }
    st.pushHistory();

    const def = getDefById(target.defId, cBlocks);
    const finalPatch = buildTextEditElementPatch(target, def, trimmed, bMeta);
    st.updateElementById(target.id, finalPatch);
  };

  const cancelFloatingTextEdit = () => {
    const edit = floatingTextEditRef.current;
    if (!edit || floatingTextDoneRef.current) return;
    floatingTextDoneRef.current = true;
    floatingTextComposingRef.current = false;
    activeTouchesRef.current.clear();
    pinchRef.current = null;
    setFloatingTextEdit(null);

    const st = useEditorStore.getState();
    const target = st.elements.find((item) => item.id === edit.elId);
    if (target && !target.locked) {
      st.updateElementById(target.id, {
        customText: edit.origCustomText,
        showLabel: edit.origShowLabel,
        pipeLabelLength: edit.origPipeLabelLength,
      });
    }
  };

  const [labelMoveElId, setLabelMoveElId] = useState<string | null>(null);
  const labelMoveElIdRef = useRef<string | null>(null);
  labelMoveElIdRef.current = labelMoveElId;
  const applyLabelMoveElId = useCallback((nextId: string | null) => {
    labelMoveElIdRef.current = nextId;
    setLabelMoveElId((prev) => (prev === nextId ? prev : nextId));
  }, []);
  const touchSelectionRollbackRef = useRef<TouchSelectionRollbackSnapshot | null>(null);

  useEffect(() => {
    const reconciled = reconcileLabelMoveElId(labelMoveElId, {
      selectedIds,
      elements,
      activeTool,
      workspaceMode,
    });
    if (reconciled !== labelMoveElId) {
      applyLabelMoveElId(reconciled);
    }
  }, [labelMoveElId, selectedIds, elements, activeTool, workspaceMode, applyLabelMoveElId]);

  /** 穿透附屬標註文字層，查詢同螢幕座標下方是否有實際物件本體 `[data-el-id]`（不擋物件選取） */
  const findUnderlyingBodyElementId = (clientX: number, clientY: number): string | null => {
    if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
      return null;
    }
    const svg = svgRef.current;
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const node of stack) {
      if (svg && !svg.contains(node)) continue;
      const bodyMatch = (node as HTMLElement | SVGElement).closest?.('[data-el-id]');
      const foundId = bodyMatch?.getAttribute('data-el-id');
      if (foundId) return foundId;
    }
    return null;
  };

  const interactionRef = useRef<PointerInteractionRef>({
    mode: null,
    startClient: { x: 0, y: 0 },
    startWorld: { x: 0, y: 0 },
    startPan: { x: 0, y: 0 },
    panButton: 0,
    dragMoved: false,
    historyPushed: false,
    origPositions: new Map(),
    anchorOffset: null,
    resizeElId: null,
    resizeSide: 2,
    resizeCurveHandle: 'ctrl',
    endpointPendingKind: 'PIPE',
    endpointAxisUnit: { x: 1, y: 0 },
    rotatePivotWorld: { x: 0, y: 0 },
    rotateStartPointerAngleDeg: 0,
    rotateStartElAngleDeg: 0,
    rotateLastAppliedAngleDeg: 0,
    curveP1: { x: 0, y: 0 },
    curveP2: { x: 0, y: 0 },
    curveCtrl: { x: 0, y: 0 },
    curveStage2Pressed: false,
    tapTextElId: null,
    lastEraserWorld: null,
    erasedInStroke: false,
    overLibrary: false,
    startedFromEmptySpace: false,
    labelGrabOffset: { alongPx: 0, normalPx: 0 },
    leaderTextGrabOffset: { x: 0, y: 0 },
    leaderObstaclesCache: [],
    leaderOwnerBoundsCache: undefined,
    pendingEnterLabelMoveElId: null,
    relativeStartScreen: { x: 0, y: 0 },
    dragPointerType: '',
    lastDragWorld: { x: 0, y: 0 },
    lastDragScreen: { x: 0, y: 0 },
    dragStartCenter: { x: 0, y: 0 },
    pendingShiftDeselectId: null,
  });

  // 監聽 Shift 鍵（選取預覽中心十字虛線＋滑鼠拖曳期間即時切換單軸正交鎖定與碰撞交點更新）
  useEffect(() => {
    const isTypingFocus = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      const tag = el?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
    };

    const applyOrthoStateForActiveDrag = (shiftHeld: boolean) => {
      const inter = interactionRef.current;
      if (
        (inter.mode !== 'DRAG_EL' && inter.mode !== 'DRAG_GROUP') ||
        !inter.dragMoved ||
        inter.overLibrary ||
        inter.dragPointerType === 'touch' ||
        inter.origPositions.size === 0
      ) {
        if (!shiftHeld) setOrthoDragGuide(null);
        return;
      }

      const st = useEditorStore.getState();
      const libSt = useLibraryStore.getState();
      const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
      const rawDx = inter.lastDragWorld.x - inter.startWorld.x;
      const rawDy = inter.lastDragWorld.y - inter.startWorld.y;

      if (shiftHeld) {
        const ortho = computeOrthoLockedDelta(rawDx, rawDy);
        setNearbyNodes([]);
        setMovingSnapNodes([]);
        setActiveSnapNode(null);
        setGridSnapPoint(null);
        setHudText(null);
        setOrthoDragGuide({
          axis: ortho.axis,
          anchorWorld: inter.dragStartCenter,
          cursorScreen: inter.lastDragScreen,
          distanceText: formatOrthoDragBadgeText(
            ortho.axis,
            ortho.distancePx,
            sc,
            st.defaultDimUnit
          ),
        });
        const movedElements: CanvasElement[] = [];
        const nextElements = st.elements.map((el) => {
          const orig = inter.origPositions.get(el.id);
          if (!orig) return el;
          const moved = { ...el, x: orig.x + ortho.dx, y: orig.y + ortho.dy };
          movedElements.push(moved);
          return moved;
        });
        st.replaceElements(nextElements);
        setDragIntersections(
          computeDragIntersections(
            movedElements,
            nextElements,
            sc,
            st.zoom,
            libSt.customBlocks,
            libSt.blockMetadata
          )
        );
      } else {
        setOrthoDragGuide(null);
        const movedElements: CanvasElement[] = [];
        const nextElements = st.elements.map((el) => {
          const orig = inter.origPositions.get(el.id);
          if (!orig) return el;
          const moved = { ...el, x: orig.x + rawDx, y: orig.y + rawDy };
          movedElements.push(moved);
          return moved;
        });
        st.replaceElements(nextElements);
        setDragIntersections(
          computeDragIntersections(
            movedElements,
            nextElements,
            sc,
            st.zoom,
            libSt.customBlocks,
            libSt.blockMetadata
          )
        );
      }
    };

    const updatePolygonPreviewForShift = (shiftHeld: boolean) => {
      const inter = interactionRef.current;
      if (inter.mode !== 'DRAW_POLYGON' || !inter.dragMoved) {
        return;
      }
      updatePolygonDraftAndHud(
        inter.startWorld,
        inter.lastDragWorld,
        shiftHeld,
        inter.lastDragScreen.x,
        inter.lastDragScreen.y
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Shift') return;
      if (isTypingFocus(e.target)) return;
      isShiftDownRef.current = true;
      setIsShiftDown(true);
      if (!e.repeat) {
        applyOrthoStateForActiveDrag(true);
        updatePolygonPreviewForShift(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Shift') return;
      isShiftDownRef.current = false;
      setIsShiftDown(false);
      applyOrthoStateForActiveDrag(false);
      updatePolygonPreviewForShift(false);
      if (interactionRef.current.mode === 'MEASURE_TEMP') {
        interactionRef.current.mode = null;
        setMeasureDraft(null);
        setActiveSnapNode(null);
        setActiveIntersectionSnap(null);
        setGridSnapPoint(null);
        setNearbyNodes([]);
      }
    };
    const onBlur = () => {
      isShiftDownRef.current = false;
      setIsShiftDown(false);
      setOrthoDragGuide(null);
      setDragIntersections([]);
      if (interactionRef.current.mode === 'MEASURE_TEMP') {
        interactionRef.current.mode = null;
        setMeasureDraft(null);
        setActiveSnapNode(null);
        setActiveIntersectionSnap(null);
        setGridSnapPoint(null);
        setNearbyNodes([]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const inter = interactionRef.current;
    if (
      activeTool !== 'CURVE' &&
      (inter.mode === 'DRAW_CURVE_END' || inter.mode === 'DRAW_CURVE_CTRL')
    ) {
      inter.mode = null;
      inter.curveStage2Pressed = false;
      setDraftShape(null);
    setPolyDrawHud(null);
    setMeasureDraft(null);
    setActiveIntersectionSnap(null);
      setNearbyNodes([]);
      setActiveSnapNode(null);
      setGridSnapPoint(null);
      setHudText(null);
    }
    if (activeTool !== 'TEXT' && inlineTextEditRef.current && !inlineTextEditRef.current.elId) {
      inlineTextDoneRef.current = true;
      inlineTextComposingRef.current = false;
      setInlineTextEdit(null);
    }
    if (activeTool === 'ERASER' && workspaceMode === 'DRAW') {
      setHoveredElId(null);
      setHoveredHandleKey(null);
      setHoverNode(null);
      setGridSnapPoint(null);
      const c = containerRef.current;
      if (c) {
        setEraserCursor((prev) => {
          const next = prev ?? { x: c.clientWidth / 2, y: c.clientHeight / 2 };
          eraserCursorRef.current = next;
          return next;
        });
      }
    } else {
      if (inter.mode === 'ERASE_STROKE') {
        inter.mode = null;
        inter.lastEraserWorld = null;
        inter.erasedInStroke = false;
      }
      eraserCursorRef.current = null;
      setEraserCursor(null);
      setIsErasingActive(false);
      setIsAdjustingEraserSize(false);
    }

    if (activeTool === 'CUT' && workspaceMode === 'DRAW') {
      setHoveredElId(null);
      setHoveredHandleKey(null);
      setHoverNode(null);
      setGridSnapPoint(null);
      cutCursorRef.current = null;
      cutStartWorldRef.current = null;
      setCutCursor(null);
      setCutStartWorld(null);
      setIsDraggingCutCursor(false);
    } else {
      if (inter.mode === 'CUT_MOVE') {
        inter.mode = null;
      }
      cutCursorRef.current = null;
      cutStartWorldRef.current = null;
      setCutCursor(null);
      setCutStartWorld(null);
      setIsDraggingCutCursor(false);
    }
  }, [activeTool, workspaceMode]);

  /** 依目前裝置模式與輸入類型計算切割工具螢幕座標（僅 mobile + touch 套用 screenY - 45 防指腹遮擋；desktop／滑鼠為 0px 偏移） */
  const getCutOffsetScreen = (
    clientX: number,
    clientY: number,
    pointerType: string,
    rect: DOMRect
  ): Point =>
    applyCutTouchScreenOffset(
      { x: clientX - rect.left, y: clientY - rect.top },
      {
        deviceMode: getActiveDeviceProfile().mode,
        pointerType,
        rectWidth: rect.width,
        rectHeight: rect.height,
      }
    );

  const resolveCutCursorSnapAtScreen = (overrideRawScreen?: Point) => {
    const svg = svgRef.current;
    const rawScreen = overrideRawScreen ?? cutCursorRef.current ?? cutCursor;
    if (!svg || !rawScreen) return null;
    const rect = svg.getBoundingClientRect();
    const st = useEditorStore.getState();
    const lib = useLibraryStore.getState();
    const vp = {
      panX: st.panX,
      panY: st.panY,
      zoom: st.zoom,
      canvasAngle: st.canvasAngle,
    };
    const liveSnap = getActiveDeviceProfile().snap;
    const rawWorld = clientToWorldPoint(rect.left + rawScreen.x, rect.top + rawScreen.y, rect, vp);
    const snap = resolveCutCursorSnap(rawWorld, st.elements, {
      zoom: st.zoom,
      snapEnabled: st.snapEnabled,
      scaleCtx: { scaleCm: st.scaleCm, scaleM: st.scaleM },
      gridCfg: {
        showGrid: st.showGrid,
        gridStyle: st.gridStyle,
        gridSpacingCm: st.gridSpacingCm,
        zoom: st.zoom,
        snapRadiusPx: liveSnap.gridSnapRadiusPx,
      },
      customBlocks: lib.customBlocks,
      blockMetadata: lib.blockMetadata,
      snapProfile: liveSnap,
    });
    const snappedScreen = snap.snapped ? worldToContainerPoint(snap.point.x, snap.point.y, vp) : rawScreen;
    return {
      rawScreen,
      rawWorld,
      snappedWorld: snap.point,
      snappedScreen,
      ...snap,
    };
  };

  /** 即時計算切割游標吸附狀態（保持原始 cutCursor 與吸附後 snappedScreen／snappedWorld 嚴格分離，避免微滑黏滯） */
  const cutSnapState = useMemo(() => {
    if (workspaceMode !== 'DRAW' || activeTool !== 'CUT' || !cutCursor) {
      return null;
    }
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const vp = { panX, panY, zoom, canvasAngle };
    const rawWorld = clientToWorldPoint(rect.left + cutCursor.x, rect.top + cutCursor.y, rect, vp);
    const snap = resolveCutCursorSnap(rawWorld, elements, {
      zoom,
      snapEnabled,
      scaleCtx: { scaleCm, scaleM },
      gridCfg: {
        showGrid,
        gridStyle,
        gridSpacingCm,
        zoom,
        snapRadiusPx: deviceSnap.gridSnapRadiusPx,
      },
      customBlocks,
      blockMetadata,
      snapProfile: deviceSnap,
    });
    const snappedScreen = snap.snapped ? worldToContainerPoint(snap.point.x, snap.point.y, vp) : cutCursor;
    return {
      rawScreen: cutCursor,
      rawWorld,
      snappedWorld: snap.point,
      snappedScreen,
      ...snap,
    };
  }, [
    workspaceMode,
    activeTool,
    cutCursor,
    elements,
    panX,
    panY,
    zoom,
    canvasAngle,
    snapEnabled,
    scaleCm,
    scaleM,
    showGrid,
    gridStyle,
    gridSpacingCm,
    customBlocks,
    blockMetadata,
    deviceSnap,
  ]);

  const cutPreview = useMemo(() => {
    if (workspaceMode !== 'DRAW' || activeTool !== 'CUT' || !cutStartWorld || !cutSnapState) {
      return null;
    }
    const endWorld = cutSnapState.snappedWorld;
    const intersections = computeCutIntersections(elements, cutStartWorld, endWorld);
    return {
      startWorld: cutStartWorld,
      endWorld,
      intersections,
    };
  }, [workspaceMode, activeTool, cutStartWorld, cutSnapState, elements]);

  // 雙指觸控縮放追蹤狀態（2指外撥放大、2指往內縮小）與多指輕點復原／重做狀態機
  const activeTouchesRef = useRef<Map<number, Point>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startAngleDeg: number;
    startZoom: number;
    startMid: Point;
    startTouches: [Point, Point];
    anchorWorld: Point;
    activated: boolean;
    targetMode: 'VIEWPORT' | 'OBJECT';
    baseElements: CanvasElement[] | null;
    baseSelectedIds: string[];
    baseConnections: BlockConnectionEdge[];
    movedDownstreamIds: string[];
    historyPushed: boolean;
    objectChanged: boolean;
  } | null>(null);
  const multiTouchTapRef = useRef(createMultiFingerTapState());
  const blankDoubleTapRef = useRef<{
    time: number;
    x: number;
    y: number;
    pointerType: string;
  } | null>(null);

  const triggerZoomExtents = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const ed = useEditorStore.getState();
    if (ed.workspaceMode !== 'DRAW' && ed.workspaceMode !== 'STAMP') return;
    const lib = useLibraryStore.getState();
    const ui = useUiStore.getState();
    const isMobile = useDeviceStore.getState().mode === 'mobile';
    const insets = {
      top: 12,
      left: !isMobile && ui.drawToolbarOpen && ed.workspaceMode === 'DRAW' ? 56 : 12,
      right: 12,
      bottom: isMobile ? 48 : 32,
    };
    ed.zoomExtents(rect.width, rect.height, insets, lib.customBlocks, lib.blockMetadata);
    const nextZoom = useEditorStore.getState().zoom;
    setHudText(`全圖置中 ${Math.round(nextZoom * 100)}%`);
    window.setTimeout(() => {
      setHudText((prev) => (prev?.startsWith('全圖置中') ? null : prev));
    }, 1200);
  }, []);

  const registerBlankDoubleTap = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const ed = useEditorStore.getState();
      if (ed.workspaceMode !== 'DRAW' && ed.workspaceMode !== 'STAMP') {
        blankDoubleTapRef.current = null;
        return;
      }
      if (ed.workspaceMode === 'DRAW' && ed.activeTool !== 'SELECT') {
        blankDoubleTapRef.current = null;
        return;
      }
      if (!e.isPrimary) {
        blankDoubleTapRef.current = null;
        return;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) {
        blankDoubleTapRef.current = null;
        return;
      }
      if (
        e.pointerType === 'touch' &&
        (activeTouchesRef.current.size > 0 || multiTouchTapRef.current.maxTouchCount > 1)
      ) {
        blankDoubleTapRef.current = null;
        return;
      }

      const now = performance.now();
      const prev = blankDoubleTapRef.current;
      if (
        prev &&
        prev.pointerType === e.pointerType &&
        now - prev.time <= 300 &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 20
      ) {
        blankDoubleTapRef.current = null;
        triggerZoomExtents();
        return;
      }

      blankDoubleTapRef.current = {
        time: now,
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType,
      };
    },
    [triggerZoomExtents]
  );

  // 全域兜底清理殘留觸控點與拖曳狀態：防止 iOS 彈出鍵盤／切換焦點吞掉 pointerup
  useEffect(() => {
    const onGlobalPointerEnd = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      if (!activeTouchesRef.current.has(e.pointerId)) return;
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size === 0) {
        pinchRef.current = null;
        const inter = interactionRef.current;
        if (inter.mode === 'PINCH' || inter.mode === 'PINCH_SETTLE') {
          inter.mode = null;
          setHudText(null);
        }
      }
    };
    const onWindowBlur = () => {
      activeTouchesRef.current.clear();
      pinchRef.current = null;
      onMultiTouchCancel(multiTouchTapRef.current);
      if (useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(false);
      }
      const inter = interactionRef.current;
      if (inter.mode === 'PINCH' || inter.mode === 'PINCH_SETTLE') {
        inter.mode = null;
        setHudText(null);
      }
    };
    window.addEventListener('pointerup', onGlobalPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onGlobalPointerEnd, { passive: true });
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerEnd);
      window.removeEventListener('pointercancel', onGlobalPointerEnd);
      window.removeEventListener('blur', onWindowBlur);
      if (useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(false);
      }
    };
  }, []);

  // 繪圖區滾輪中鍵快按 2 下切換回選取模式偵測狀態（僅滑鼠中鍵）
  const middleClickRef = useRef<{
    lastTime: number;
    lastPt: Point;
  }>({
    lastTime: 0,
    lastPt: { x: 0, y: 0 },
  });

  const scaleCtx = useMemo(() => ({ scaleCm, scaleM }), [scaleCm, scaleM]);

  useImperativeHandle(ref, () => ({
    resetViewToFit: () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      useEditorStore.getState().resetView(rect.width, rect.height);
    },
    zoomByCenter: (factor: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      useEditorStore.getState().setZoomAt(factor, rect.width / 2, rect.height / 2);
    },
    getSvgElement: () => svgRef.current,
    getContainerRect: () => containerRef.current?.getBoundingClientRect() ?? null,
  }));

  const lastWheelScaleTickAtRef = useRef(0);
  const wheelScaleTimerRef = useRef<number | null>(null);
  const [wheelScaleHud, setWheelScaleHud] = useState<{
    percent: number;
    clientX: number;
    clientY: number;
  } | null>(null);

  useEffect(() => {
    if (selectedIds.length === 0) {
      setWheelScaleHud(null);
      if (wheelScaleTimerRef.current !== null) {
        window.clearTimeout(wheelScaleTimerRef.current);
        wheelScaleTimerRef.current = null;
      }
    }
  }, [selectedIds.length]);

  // 滾輪縮放（選取工具下有選取物件時優先處理物件縮放，無選取時縮放畫布）、iOS 系統手勢阻擋，以及多指輕點復原
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = useEditorStore.getState();

      if (st.workspaceMode !== 'OUTPUT' && st.activeTool === 'SELECT' && st.selectedIds.length > 0) {
        e.stopPropagation();
        const selectedEls = st.elements.filter((el) => st.selectedIds.includes(el.id));
        const libSt = useLibraryStore.getState();
        const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };

        // 貼圖區紅・新設或不可縮放群組鎖定（繪圖區純幾何不受限）
        if (!areSelectedElementsScalableNonRed(selectedEls, sc, libSt.customBlocks, st.workspaceMode === 'DRAW')) {
          return;
        }
        if (e.deltaY === 0) return;

        const now = Date.now();
        if (now - lastWheelScaleTickAtRef.current < 50) {
          return;
        }
        lastWheelScaleTickAtRef.current = now;

        const step = e.shiftKey ? 1 : OBJECT_WHEEL_ZOOM_STEP;
        const currentPercent = Math.round(getElementScale(selectedEls[0]) * 100);
        const nextPercent = Math.max(
          10,
          Math.min(1000, currentPercent + (e.deltaY < 0 ? step : -step))
        );

        if (!st.pendingScaleSnapshot) {
          st.beginWheelScaleSnapshot();
        }
        const res = st.scaleSelectedElements(
          'percent',
          nextPercent,
          libSt.customBlocks,
          libSt.blockMetadata,
          false
        );

        setWheelScaleHud({
          percent: res.leadScalePercent,
          clientX: e.clientX,
          clientY: e.clientY,
        });
        if (wheelScaleTimerRef.current !== null) {
          window.clearTimeout(wheelScaleTimerRef.current);
        }
        wheelScaleTimerRef.current = window.setTimeout(() => {
          wheelScaleTimerRef.current = null;
          const curLib = useLibraryStore.getState();
          useEditorStore.getState().commitWheelScaleSnapshot(curLib.customBlocks, curLib.blockMetadata);
          setWheelScaleHud(null);
        }, 800);
        return;
      }

      if (e.shiftKey) {
        st.adjustCanvasAngle(e.deltaY > 0 ? 5 : -5);
        return;
      }

      const rect = svg.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      st.setZoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
    };
    const preventNativeGesture = (e: Event) => {
      e.preventDefault();
    };
    const toTouchSamples = (list: TouchList): TouchSample[] => {
      const samples: TouchSample[] = [];
      for (let i = 0; i < list.length; i += 1) {
        const t = list.item(i);
        if (t) samples.push({ id: t.identifier, x: t.clientX, y: t.clientY });
      }
      return samples;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
      }
      onMultiTouchStart(
        multiTouchTapRef.current,
        toTouchSamples(e.touches),
        toTouchSamples(e.changedTouches),
        Date.now()
      );
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
      }
      onMultiTouchMove(multiTouchTapRef.current, toTouchSamples(e.touches), Date.now());
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length >= 1 || multiTouchTapRef.current.maxTouchCount >= 2) {
        e.preventDefault();
      }
      const action = onMultiTouchEnd(
        multiTouchTapRef.current,
        toTouchSamples(e.touches),
        toTouchSamples(e.changedTouches),
        Date.now()
      );
      if (action === 'UNDO') {
        if (useEditorStore.getState().undo()) {
          useUiStore.getState().showToast('↶ 雙指輕點：已復原 (Undo)');
        }
      } else if (action === 'REDO') {
        if (useEditorStore.getState().redo()) {
          useUiStore.getState().showToast('↷ 三指輕點：已重做 (Redo)');
        }
      }
    };
    const onTouchCancel = () => {
      onMultiTouchCancel(multiTouchTapRef.current);
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('gesturestart', preventNativeGesture, { passive: false });
    svg.addEventListener('gesturechange', preventNativeGesture, { passive: false });
    svg.addEventListener('touchstart', onTouchStart, { passive: false });
    svg.addEventListener('touchmove', onTouchMove, { passive: false });
    svg.addEventListener('touchend', onTouchEnd, { passive: false });
    svg.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('gesturestart', preventNativeGesture);
      svg.removeEventListener('gesturechange', preventNativeGesture);
      svg.removeEventListener('touchstart', onTouchStart);
      svg.removeEventListener('touchmove', onTouchMove);
      svg.removeEventListener('touchend', onTouchEnd);
      svg.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);

  /** 繪圖區滑鼠滾輪中鍵快按 2 下即自動恢復為「選取」工具 */
  const registerMiddleClickToSelect = (clientX: number, clientY: number) => {
    const st = useEditorStore.getState();
    if (st.workspaceMode !== 'DRAW') return;
    const mc = middleClickRef.current;
    const now = Date.now();
    const dist = Math.hypot(clientX - mc.lastPt.x, clientY - mc.lastPt.y);

    if (mc.lastTime > 0 && now - mc.lastTime <= 420 && dist <= 20) {
      mc.lastTime = 0;
      if (st.activeTool !== 'SELECT') {
        st.setActiveTool('SELECT');
        showToast('↖ 滾輪快按 2 下：已恢復為選取狀態');
      }
      return;
    }

    mc.lastTime = now;
    mc.lastPt = { x: clientX, y: clientY };
  };

  const getWorldFromClient = (clientX: number, clientY: number): Point => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const st = useEditorStore.getState();
    return clientToWorldPoint(clientX, clientY, svg.getBoundingClientRect(), {
      panX: st.panX,
      panY: st.panY,
      zoom: st.zoom,
      canvasAngle: st.canvasAngle,
    });
  };

  const buildLibraryDropPreviewEl = (
    defId: string,
    pt: Point,
    sc: { scaleCm: number; scaleM: number },
    cBlocks: ReturnType<typeof useLibraryStore.getState>['customBlocks'],
    bMeta: Record<string, BlockAttributesConfig>,
    extra?: Partial<CanvasElement>
  ): CanvasElement | null => {
    const def = getDefById(defId, cBlocks);
    if (!def) return null;
    const defaultLenM = resolveInitialBlockLengthM(def, sc, bMeta, extra?.lengthM);
    const defaultAngle = resolveInitialBlockAngle(def, bMeta, extra?.angle);
    return {
      id: '__drop_preview__',
      defId,
      x: pt.x,
      y: pt.y,
      angle: defaultAngle,
      flipX: false,
      flipY: false,
      locked: false,
      groupId: null,
      material: def.material || '',
      diameter: def.diameter || '',
      lengthM: defaultLenM,
      omitDraw: Boolean(def.defaultOmit),
      customText: '',
      showLabel: false,
      labelAngle: 0,
    };
  };

  const handleDragOver = (e: React.DragEvent<SVGSVGElement>) => {
    e.preventDefault();
    const defId = getActiveLibraryDragDefId();
    if (!defId) return;

    const st = useEditorStore.getState();
    const libState = useLibraryStore.getState();
    const cBlocks = libState.customBlocks;
    const bMeta = libState.blockMetadata;
    const pt = getWorldFromClient(e.clientX, e.clientY);
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };

    const defaultExtra = libState.getBlockEffectiveDefaults(defId);
    const previewEl = buildLibraryDropPreviewEl(defId, pt, sc, cBlocks, bMeta, defaultExtra);
    if (!previewEl) return;

    const liveConns = buildLiveGeometricConnections(st.elements, cBlocks, bMeta, sc);
    const occupiedCpKeys = new Set<string>();
    for (const edge of liveConns) {
      occupiedCpKeys.add(`${edge.fromElId}::${edge.fromCpId}`);
      occupiedCpKeys.add(`${edge.toElId}::${edge.toCpId}`);
    }

    const liveSnap = getActiveDeviceProfile().snap;
    const pairRes = findClosestEndpointSnapPair(
      [previewEl],
      st.elements,
      st.zoom,
      st.snapEnabled,
      sc,
      cBlocks,
      bMeta,
      {
        snapRadiusPx: liveSnap.objectPairSnapRadiusPx,
        showRadiusPx: liveSnap.nearbyShowRadiusPx,
        midpointTiePenaltyPx: liveSnap.midpointTiePenaltyPx,
        occupiedCpKeys,
        enforceSixWayGuides: st.workspaceMode === 'STAMP',
      }
    );
    setNearbyNodes([]);
    setMovingSnapNodes([]);
    setActiveSnapNode(pairRes.targetNode);
    if (pairRes.targetNode && pairRes.sourceNode) {
      setHudText(
        pairRes.targetNode.onLine
          ? pairRes.sourceNode.onLine
            ? '🧲 放開以將線段吸附於母點'
            : '🧲 放開以將母點停佇於線段上'
          : '🧲 放開以接續點完全重合對接'
      );
    } else {
      setHudText(null);
    }
  };

  const handleDragLeave = (e: React.DragEvent<SVGSVGElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setNearbyNodes([]);
    setMovingSnapNodes([]);
    setActiveSnapNode(null);
    setHudText(null);
  };

  const handleDrop = (e: React.DragEvent<SVGSVGElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(Array.from(e.dataTransfer.files));
      return;
    }
    const defId = e.dataTransfer.getData('text/plain') || getActiveLibraryDragDefId() || '';
    const libState = useLibraryStore.getState();
    const cBlocks = libState.customBlocks;
    const bMeta = libState.blockMetadata;
    const def = defId ? getDefById(defId, cBlocks) : undefined;
    if (!defId || !def) {
      setActiveSnapNode(null);
      setNearbyNodes([]);
      setMovingSnapNodes([]);
      setHudText(null);
      return;
    }

    const st = useEditorStore.getState();
    const pt = getWorldFromClient(e.clientX, e.clientY);
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const liveSnap = getActiveDeviceProfile().snap;
    const gridCfg = {
      showGrid: st.showGrid,
      gridStyle: st.gridStyle,
      gridSpacingCm: st.gridSpacingCm,
      zoom: st.zoom,
      snapRadiusPx: liveSnap.gridSnapRadiusPx,
    };

    // 以新置入圖塊自身的自製接續點（connectionPoints）與畫布既有圖塊接續點進行點對點重合對接（不自動改角度／翻轉）
    const defaultExtra = libState.getBlockEffectiveDefaults(defId);
    const previewEl = buildLibraryDropPreviewEl(defId, pt, sc, cBlocks, bMeta, defaultExtra)!;

    const liveConns = buildLiveGeometricConnections(st.elements, cBlocks, bMeta, sc);
    const occupiedCpKeys = new Set<string>();
    for (const edge of liveConns) {
      occupiedCpKeys.add(`${edge.fromElId}::${edge.fromCpId}`);
      occupiedCpKeys.add(`${edge.toElId}::${edge.toCpId}`);
    }

    const pairRes = findClosestEndpointSnapPair(
      [previewEl],
      st.elements,
      st.zoom,
      st.snapEnabled,
      sc,
      cBlocks,
      bMeta,
      {
        snapRadiusPx: liveSnap.objectPairSnapRadiusPx,
        showRadiusPx: liveSnap.nearbyShowRadiusPx,
        midpointTiePenaltyPx: liveSnap.midpointTiePenaltyPx,
        occupiedCpKeys,
        enforceSixWayGuides: st.workspaceMode === 'STAMP',
      }
    );

    let finalPos: Point = pt;
    if (pairRes.targetNode && pairRes.sourceNode) {
      finalPos = { x: pt.x + pairRes.dx, y: pt.y + pairRes.dy };
    } else if (gridCfg.showGrid) {
      let bestGridDx = 0;
      let bestGridDy = 0;
      let bestGridDist = Infinity;
      for (const mNode of pairRes.movingNodes) {
        const g = findGridSnapPoint(mNode, gridCfg);
        if (g && g.dist < bestGridDist) {
          bestGridDist = g.dist;
          bestGridDx = g.x - mNode.x;
          bestGridDy = g.y - mNode.y;
        }
      }
      if (bestGridDist < Infinity) {
        finalPos = { x: pt.x + bestGridDx, y: pt.y + bestGridDy };
      } else {
        const gCenter = findGridSnapPoint(pt, gridCfg);
        if (gCenter) finalPos = { x: gCenter.x, y: gCenter.y };
      }
    }

    const added = st.createAndAddElement(
      defId,
      finalPos.x,
      finalPos.y,
      cBlocks,
      defaultExtra,
      true,
      true,
      bMeta
    );
    const connRes = st.reconcileElementConnections([added.id], cBlocks, bMeta);
    if (connRes.addedCount > 0) {
      trackRecentSnapConnectionForElement(added.id);
      showToast(`✓ 「${def.name}」已對接並建立 ${connRes.addedCount} 處接續關聯`);
    } else {
      st.setRecentSnapContext(null);
    }
    setActiveSnapNode(null);
    setNearbyNodes([]);
    setMovingSnapNodes([]);
    setGridSnapPoint(null);
    setHudText(null);
  };

  const beginPinchFromTouches = () => {
    const svg = svgRef.current;
    if (!svg || activeTouchesRef.current.size < 2) return;
    const pts = Array.from(activeTouchesRef.current.values());
    const p1 = pts[0];
    const p2 = pts[1];
    const dist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y));
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const rect = svg.getBoundingClientRect();
    const st = useEditorStore.getState();
    const anchorWorld = clientToWorldPoint(midX, midY, rect, {
      panX: st.panX,
      panY: st.panY,
      zoom: st.zoom,
      canvasAngle: st.canvasAngle,
    });
    const resolvedPinchTarget = resolveTwoFingerPinchTargetMode(
      st.workspaceMode,
      st.selectedIds,
      labelMoveElIdRef.current
    );
    const isObjectMode = (resolvedPinchTarget as 'VIEWPORT' | 'OBJECT') === 'OBJECT';
    const libState = useLibraryStore.getState();
    const baseConnections = isObjectMode
      ? buildLiveGeometricConnections(
          st.elements,
          libState.customBlocks,
          libState.blockMetadata,
          { scaleCm: st.scaleCm, scaleM: st.scaleM },
          2.5
        )
      : [];
    pinchRef.current = {
      startDist: dist,
      startAngleDeg: getTwoFingerAngleDeg(p1, p2),
      startZoom: st.zoom,
      startMid: { x: midX, y: midY },
      startTouches: [
        { x: p1.x, y: p1.y },
        { x: p2.x, y: p2.y },
      ],
      anchorWorld,
      activated: false,
      targetMode: isObjectMode ? 'OBJECT' : 'VIEWPORT',
      baseElements: isObjectMode ? st.elements : null,
      baseSelectedIds: isObjectMode ? [...st.selectedIds] : [],
      baseConnections,
      movedDownstreamIds: [],
      historyPushed: false,
      objectChanged: false,
    };
  };

  const finalizePinchObjectGesture = () => {
    const pinch = pinchRef.current;
    if (!pinch || pinch.targetMode !== 'OBJECT' || !pinch.objectChanged) return;
    const st = useEditorStore.getState();
    const libState = useLibraryStore.getState();
    const cBlocks = libState.customBlocks;
    const bMeta = libState.blockMetadata;
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const affectedIds = Array.from(
      new Set([...pinch.baseSelectedIds, ...pinch.movedDownstreamIds])
    );
    const idSet = new Set(affectedIds);
    const baked = st.elements.map((el) =>
      idSet.has(el.id) && !el.locked ? bakeElementGeometry(el, sc, cBlocks, bMeta) : el
    );
    st.replaceElements(baked);
    const connRes = st.reconcileElementConnections(affectedIds, cBlocks, bMeta);
    if (st.workspaceMode === 'STAMP' && pinch.baseSelectedIds.length === 1) {
      const targetId = pinch.baseSelectedIds[0];
      if (connRes.addedCount > 0) {
        trackRecentSnapConnectionForElement(targetId);
      }
      learnSnapCorrectionIfEligible({ placedElId: targetId, force: true });
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const st = useEditorStore.getState();
    const libState = useLibraryStore.getState();
    const cBlocks = libState.customBlocks;
    const bMeta = libState.blockMetadata;
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const worldPt = getWorldFromClient(e.clientX, e.clientY);
    const target = e.target as Element | null;
    const inter = interactionRef.current;

    // 追蹤多指觸控：第 2 指落下時立即進入「雙指捏合縮放（第 102 項：永遠縮放畫布視角）」並安全回滾先前單指動作
    if (e.pointerType === 'touch') {
      // 全新單指主觸控落下時，若目前不在雙指捏合中，先清空任何被系統鍵盤／焦點切換吞掉 pointerup 的殘留孤兒觸控點
      if (e.isPrimary && inter.mode !== 'PINCH' && inter.mode !== 'PINCH_SETTLE') {
        activeTouchesRef.current.clear();
        touchSelectionRollbackRef.current = {
          timestampMs: Date.now(),
          prevSelectedIds: [...st.selectedIds],
          prevLabelMoveElId: labelMoveElIdRef.current,
          mutatedSelection: false,
        };
      }
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (activeTouchesRef.current.size >= 2) {
        clearTextLongPress();
        if (useUiStore.getState().isCanvasDraggingElement) {
          useUiStore.getState().setCanvasDraggingElement(false);
        }
        if (inlineTextEditRef.current) {
          commitInlineTextEdit(undefined, true);
        }
        if (floatingTextEditRef.current) {
          commitFloatingTextEdit(undefined, true);
        }
        if (shouldUndoSingleFingerHistoryOnPinch(inter.mode, inter.historyPushed)) {
          st.undo();
        }
        if ((inter.mode === 'DRAG_EL' || inter.mode === 'DRAG_GROUP') && inter.overLibrary) {
          onLibraryDragEnd();
        }
        const rollback = resolveTouchSelectionRollbackOnPinch(
          touchSelectionRollbackRef.current,
          Date.now()
        );
        touchSelectionRollbackRef.current = null;
        if (rollback) {
          st.setSelectedIds(rollback.selectedIds, false);
          applyLabelMoveElId(rollback.labelMoveElId);
        }
        inter.mode = 'PINCH';
        inter.dragMoved = false;
        inter.historyPushed = false;
        inter.curveStage2Pressed = false;
        inter.tapTextElId = null;
        inter.lastEraserWorld = null;
        inter.erasedInStroke = false;
        inter.overLibrary = false;
        inter.startedFromEmptySpace = false;
        inter.anchorOffset = null;
        inter.resizeElId = null;
        inter.pendingEnterLabelMoveElId = null;
        inter.leaderObstaclesCache = [];
        inter.leaderOwnerBoundsCache = undefined;
        setIsErasingActive(false);
        cutStartWorldRef.current = null;
        cutCursorRef.current = null;
        setCutStartWorld(null);
        setCutCursor(null);
        setIsDraggingCutCursor(false);
        lassoPointsRef.current = [];
        lassoTotalScreenDistRef.current = 0;
        setLassoPoints(null);
        marqueeRectRef.current = null;
        setMarqueeRect(null);
        setDraftShape(null);
        setPolyDrawHud(null);
        setMeasureDraft(null);
        setActiveIntersectionSnap(null);
        setNearbyNodes([]);
        setMovingSnapNodes([]);
        setActiveSnapNode(null);
        setGridSnapPoint(null);
        beginPinchFromTouches();
        return;
      }
      if (inter.mode === 'PINCH' || inter.mode === 'PINCH_SETTLE') {
        return;
      }
    }

    // 中鍵、Alt+左鍵 或 平移工具
    if (e.button === 1 || (e.button === 0 && (e.altKey || st.activeTool === 'PAN'))) {
      clearTextLongPress();
      if (e.button === 1) e.preventDefault();
      if (inter.mode === 'DRAW_CURVE_CTRL' || inter.mode === 'DRAW_CURVE_END') {
        inter.curveStage2Pressed = false;
        setDraftShape(null);
        setPolyDrawHud(null);
        setMeasureDraft(null);
        setActiveIntersectionSnap(null);
        setHudText(null);
      }
      inter.mode = 'PAN';
      inter.panButton = e.button;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.startPan = { x: st.panX, y: st.panY };
      inter.dragMoved = false;
      setIsPanning(true);
      svg.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    // 若原地文字輸入框或長按浮動文字編輯框開啟中，點擊畫布他處即自動完成輸入並關閉輸入框（保留觸控點供雙指縮放立即接管）
    if (inlineTextEditRef.current) {
      commitInlineTextEdit(undefined, e.pointerType === 'touch');
      return;
    }
    if (floatingTextEditRef.current) {
      commitFloatingTextEdit(undefined, e.pointerType === 'touch');
      return;
    }

    // 偵測畫布文字長按（500ms 且移動 < 8px）：獨立文字可直接長按編輯；附屬標註文字依第 106／160 項須已選取該物件才啟用
    clearTextLongPress();
    if ((st.activeTool === 'SELECT' || st.activeTool === 'TEXT') && !(e.ctrlKey || e.metaKey)) {
      const textHitNode = target?.closest?.('[data-text-edit-el-id], [data-text-edit-hit]');
      const attachedEditElId = textHitNode?.getAttribute('data-text-edit-el-id') || null;
      const standaloneTextElId = !attachedEditElId
        ? textHitNode?.closest?.('[data-el-id]')?.getAttribute('data-el-id') || null
        : null;
      const textElId =
        standaloneTextElId ||
        (attachedEditElId && st.selectedIds.includes(attachedEditElId) ? attachedEditElId : null);
      if (textElId) {
        const pointerId = e.pointerId;
        const startClient = { x: e.clientX, y: e.clientY };
        const timerId = setTimeout(() => {
          const lp = textLongPressRef.current;
          if (!lp || lp.pointerId !== pointerId || lp.fired) return;
          lp.fired = true;
          textLongPressRef.current = null;
          openFloatingTextEditForElement(textElId);
        }, TEXT_LONG_PRESS_MS);
        textLongPressRef.current = {
          timerId,
          elId: textElId,
          pointerId,
          startClient,
          fired: false,
        };
      }
    }

    // 曲線繪製第 2 階段（已定起終點，點擊或拖曳決定彎度並於放開時完成）
    if (inter.mode === 'DRAW_CURVE_CTRL') {
      const liveSnap = getActiveDeviceProfile().snap;
      const gridCfg = {
        showGrid: st.showGrid,
        gridStyle: st.gridStyle,
        gridSpacingCm: st.gridSpacingCm,
        zoom: st.zoom,
        snapRadiusPx: liveSnap.gridSnapRadiusPx,
      };
      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        new Set(),
        bMeta,
        { snapRadiusPx: liveSnap.nodeSnapRadiusPx, showRadiusPx: liveSnap.nearbyShowRadiusPx }
      );
      const gridSnap = snapRes.snap ? null : findGridSnapPoint(worldPt, gridCfg);
      const targetMid = snapRes.snap || gridSnap || worldPt;
      const ctrl = ctrlPointFromCurveMid(inter.curveP1, inter.curveP2, targetMid);
      inter.curveCtrl = ctrl;
      inter.curveStage2Pressed = true;
      setDraftShape({
        type: 'CURVE',
        x1: inter.curveP1.x,
        y1: inter.curveP1.y,
        x2: inter.curveP2.x,
        y2: inter.curveP2.y,
        cx: ctrl.x,
        cy: ctrl.y,
        stage: 'CTRL',
      });
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);
      setGridSnapPoint(gridSnap ? { x: gridSnap.x, y: gridSnap.y, strong: true } : null);
      svg.setPointerCapture(e.pointerId);
      return;
    }

    // 相對位移「小紅點範圍橡皮擦」：於畫布任意處按住滑動，紅點依相對位移量 (Δx, Δy) 移動，絕不跳至手指下方
    if (st.activeTool === 'ERASER') {
      const rect = svg.getBoundingClientRect();
      const curScreen = eraserCursorRef.current ?? { x: rect.width / 2, y: rect.height / 2 };
      eraserCursorRef.current = curScreen;
      setEraserCursor(curScreen);
      const curWorld = getWorldFromClient(rect.left + curScreen.x, rect.top + curScreen.y);
      setIsErasingActive(true);
      inter.mode = 'ERASE_STROKE';
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.relativeStartScreen = { x: curScreen.x, y: curScreen.y };
      inter.startWorld = curWorld;
      inter.lastEraserWorld = curWorld;
      inter.dragMoved = false;
      inter.historyPushed = false;
      inter.erasedInStroke = false;

      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    // 拉線切割工具（一氣呵成模式）：按下第一點即套用觸控向上偏移（mobile+touch）與磁吸捕捉鎖定起點，拖曳預覽、放開自動切割
    if (st.activeTool === 'CUT') {
      const rect = svg.getBoundingClientRect();
      const startScreen = getCutOffsetScreen(e.clientX, e.clientY, e.pointerType, rect);
      cutCursorRef.current = startScreen;
      setCutCursor(startScreen);
      const resolved = resolveCutCursorSnapAtScreen(startScreen);
      const startWorld =
        resolved?.snappedWorld ??
        getWorldFromClient(rect.left + startScreen.x, rect.top + startScreen.y);
      cutStartWorldRef.current = startWorld;
      setCutStartWorld(startWorld);
      setIsDraggingCutCursor(true);
      inter.mode = 'CUT_MOVE';
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.relativeStartScreen = { x: startScreen.x, y: startScreen.y };
      inter.dragMoved = false;
      onCursorWorldChange(startWorld);
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    // 封閉區域填色工具：先進入 TAP_FILL，於單指放開（pointerUp 且未拖曳／未雙指縮放）時偵測並填入目前選定樣式與顏色
    if (st.activeTool === 'FILL') {
      inter.mode = 'TAP_FILL';
      inter.startWorld = worldPt;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.dragMoved = false;
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    // 文字標註工具：先進入 TAP_TEXT，於單指放開（pointerUp 且未拖曳／未雙指縮放）時才彈出原地輸入框，完整相容雙指捏合縮放
    // 若點中既有 draw_text 則記錄 ID 改為原地修改；點空白處或非文字物件則新建文字
    if (st.activeTool === 'TEXT') {
      const elNode = target?.closest?.('[data-el-id]');
      const hitId = elNode?.getAttribute('data-el-id') ?? null;
      const hitEl = hitId ? st.elements.find((item) => item.id === hitId) : undefined;
      const liveSnap = getActiveDeviceProfile().snap;
      const gSnap = findGridSnapPoint(worldPt, {
        showGrid: st.showGrid,
        gridStyle: st.gridStyle,
        gridSpacingCm: st.gridSpacingCm,
        zoom: st.zoom,
        snapRadiusPx: liveSnap.gridSnapRadiusPx,
      });
      inter.mode = 'TAP_TEXT';
      inter.tapTextElId = hitEl && hitEl.defId === 'draw_text' ? hitEl.id : null;
      inter.startWorld = gSnap || worldPt;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.dragMoved = false;
      svg.setPointerCapture(e.pointerId);
      return;
    }

    // 基礎繪圖工具：三向直線 / 曲線 / 手繪 / 多邊形(預設三角形) / 矩形 / 圓形
    if (['LINE', 'CURVE', 'FREEHAND', 'POLYGON', 'RECT', 'CIRCLE'].includes(st.activeTool)) {
      const liveSnap = getActiveDeviceProfile().snap;
      const gridCfg = {
        showGrid: st.showGrid,
        gridStyle: st.gridStyle,
        gridSpacingCm: st.gridSpacingCm,
        zoom: st.zoom,
        snapRadiusPx: liveSnap.gridSnapRadiusPx,
      };
      let start: Point;
      let snapNearby: SnapNode[] = [];
      let snapNodeRes: SnapNode | null = null;
      let snapInterPt: Point | null = null;
      let snapGridPt: { x: number; y: number; strong: boolean } | null = null;

      if (st.activeTool === 'LINE') {
        const threeRes = resolveCutCursorSnap(worldPt, st.elements, {
          zoom: st.zoom,
          snapEnabled: st.snapEnabled,
          scaleCtx: sc,
          gridCfg,
          customBlocks: cBlocks,
          blockMetadata: bMeta,
          snapProfile: liveSnap,
          skipNearest: true,
        });
        start = threeRes.point;
        snapNearby = threeRes.nearbyNodes;
        snapNodeRes = threeRes.snapNode;
        if (threeRes.kind === 'intersection') snapInterPt = threeRes.point;
        if (threeRes.kind === 'grid') snapGridPt = { x: threeRes.point.x, y: threeRes.point.y, strong: true };
      } else {
        const snapRes = findNearbyAndSnapNode(
          worldPt,
          st.elements,
          st.zoom,
          st.snapEnabled,
          sc,
          cBlocks,
          new Set(),
          bMeta,
          { snapRadiusPx: liveSnap.nodeSnapRadiusPx, showRadiusPx: liveSnap.nearbyShowRadiusPx }
        );
        const gridSnap = snapRes.snap ? null : findGridSnapPoint(worldPt, gridCfg);
        start = snapRes.snap || gridSnap || worldPt;
        snapNearby = snapRes.nearby;
        snapNodeRes = snapRes.snap;
        snapGridPt = gridSnap ? { x: gridSnap.x, y: gridSnap.y, strong: true } : null;
      }

      inter.startWorld = start;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.dragMoved = false;
      inter.historyPushed = false;

      if (st.activeTool === 'LINE') {
        inter.mode = 'DRAW_LINE';
        setDraftShape({ type: 'LINE', x1: start.x, y1: start.y, x2: start.x, y2: start.y });
      } else if (st.activeTool === 'CURVE') {
        inter.mode = 'DRAW_CURVE_END';
        inter.curveP1 = start;
        inter.curveP2 = start;
        inter.curveCtrl = start;
        inter.curveStage2Pressed = false;
        setDraftShape({
          type: 'CURVE',
          x1: start.x,
          y1: start.y,
          x2: start.x,
          y2: start.y,
          cx: start.x,
          cy: start.y,
          stage: 'END',
        });
      } else if (st.activeTool === 'FREEHAND') {
        inter.mode = 'DRAW_FREEHAND';
        setDraftShape({ type: 'FREEHAND', points: [start] });
      } else if (st.activeTool === 'POLYGON') {
        inter.mode = 'DRAW_POLYGON';
        setDraftShape({
          type: 'POLYGON',
          cx: start.x,
          cy: start.y,
          r: 0,
          sides: st.defaultPolygonSides,
        });
      } else if (st.activeTool === 'RECT') {
        inter.mode = 'DRAW_RECT';
        setDraftShape({ type: 'RECT', x1: start.x, y1: start.y, x2: start.x, y2: start.y });
      } else if (st.activeTool === 'CIRCLE') {
        inter.mode = 'DRAW_CIRCLE';
        setDraftShape({ type: 'CIRCLE', x1: start.x, y1: start.y, x2: start.x, y2: start.y });
      }
      setNearbyNodes(snapNearby);
      setActiveSnapNode(snapNodeRes);
      setActiveIntersectionSnap(snapInterPt);
      setGridSnapPoint(snapGridPt);
      svg.setPointerCapture(e.pointerId);
      return;
    }

    // 框選／套索專用工具（MARQUEE）：無論起點在空白處或壓到既有線條／填色區上，皆直接拉出框選或套索
    if (st.activeTool === 'MARQUEE') {
      e.preventDefault();
      inter.mode = 'MARQUEE';
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.startWorld = worldPt;
      inter.dragMoved = false;
      inter.startedFromEmptySpace = false;
      lassoPointsRef.current = [worldPt];
      lassoTotalScreenDistRef.current = 0;
      setLassoPoints(null);
      marqueeRectRef.current = null;
      setMarqueeRect(null);
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    // 0-Shift. 選取工具下按住 Shift 鍵並按下滑鼠左鍵：
    // - 狀態 A（selectedIds.length === 0）：進入「點拉臨時測量工具」（三層級吸附、無痕清除）
    // - 狀態 B（selectedIds.length > 0）：無條件直接進入正交拖曳移動（DRAG_EL / DRAG_GROUP）
    const shiftHeldOnDown = e.shiftKey || isShiftDownRef.current;
    if (shiftHeldOnDown && e.pointerType !== 'touch' && st.selectedIds.length === 0 && st.activeTool === 'SELECT' && st.workspaceMode !== 'OUTPUT') {
      e.preventDefault();
      const liveSnap = getActiveDeviceProfile().snap;
      const gridCfg = {
        showGrid: st.showGrid,
        gridStyle: st.gridStyle,
        gridSpacingCm: st.gridSpacingCm,
        zoom: st.zoom,
        snapRadiusPx: liveSnap.gridSnapRadiusPx,
      };
      const threeRes = resolveCutCursorSnap(worldPt, st.elements, {
        zoom: st.zoom,
        snapEnabled: st.snapEnabled,
        scaleCtx: sc,
        gridCfg,
        customBlocks: cBlocks,
        blockMetadata: bMeta,
        snapProfile: liveSnap,
        skipNearest: true,
      });
      inter.mode = 'MEASURE_TEMP';
      inter.startWorld = threeRes.point;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.dragMoved = false;
      setMeasureDraft({
        x1: threeRes.point.x,
        y1: threeRes.point.y,
        x2: threeRes.point.x,
        y2: threeRes.point.y,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      setNearbyNodes(threeRes.nearbyNodes);
      setActiveSnapNode(threeRes.snapNode);
      setActiveIntersectionSnap(threeRes.kind === 'intersection' ? threeRes.point : null);
      setGridSnapPoint(threeRes.kind === 'grid' ? { x: threeRes.point.x, y: threeRes.point.y, strong: true } : null);
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    if (shiftHeldOnDown && e.pointerType !== 'touch' && st.selectedIds.length > 0) {
      e.preventDefault();
      const selectedEls = st.elements.filter((el) => st.selectedIds.includes(el.id));
      const movable = selectedEls.filter((el) => !el.locked);
      if (movable.length === 0) return;
      const rect = svg.getBoundingClientRect();
      inter.mode = movable.length >= 2 ? 'DRAG_GROUP' : 'DRAG_EL';
      inter.startWorld = worldPt;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.dragPointerType = e.pointerType;
      inter.lastDragWorld = worldPt;
      inter.lastDragScreen = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      inter.dragStartCenter = getSelectionBoundsCenter(movable, sc, cBlocks, bMeta) || worldPt;
      inter.pendingShiftDeselectId = null;
      inter.dragMoved = false;
      inter.historyPushed = false;
      inter.overLibrary = false;
      inter.startedFromEmptySpace = false;
      inter.origPositions = new Map(movable.map((el) => [el.id, { x: el.x, y: el.y }]));
      inter.anchorOffset = null;
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    inter.pendingEnterLabelMoveElId = null;

    const findHandleInHitStack = (selector: string): Element | null => {
      const direct = target?.closest?.(selector) ?? null;
      if (direct) return direct;
      if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
        return null;
      }
      const stack = document.elementsFromPoint(e.clientX, e.clientY);
      for (const node of stack) {
        if (!svg.contains(node)) continue;
        const found = (node as HTMLElement | SVGElement).closest?.(selector) ?? null;
        if (found) return found;
      }
      return null;
    };

    const initEndpointRotateState = (targetEl: CanvasElement) => {
      const pivotInfo = findTransformPivotForElement(
        targetEl,
        st.connections,
        cBlocks,
        bMeta,
        sc
      );
      const pivotWorld = { x: pivotInfo.worldPt.x, y: pivotInfo.worldPt.y };
      const startPtrAngle =
        (Math.atan2(worldPt.y - pivotWorld.y, worldPt.x - pivotWorld.x) * 180) / Math.PI;
      const startElAngle = targetEl.angle || 0;
      inter.rotatePivotWorld = pivotWorld;
      inter.rotateStartPointerAngleDeg = startPtrAngle;
      inter.rotateStartElAngleDeg = startElAngle;
      inter.rotateLastAppliedAngleDeg = startElAngle;
    };

    // P1. 端點拉伸／旋轉手把永遠最高優先（確保 >= 44px 文字觸控熱區絕不阻擋端點拉伸與旋轉）
    const blockRotateNode =
      st.selectedIds.length === 1 ? findHandleInHitStack('[data-block-rotate-endpoint]') : null;
    if (blockRotateNode && st.selectedIds.length === 1) {
      const targetEl = st.elements.find((item) => item.id === st.selectedIds[0]);
      if (targetEl && !targetEl.locked && !targetEl.rotationLocked) {
        applyLabelMoveElId(null);
        initEndpointRotateState(targetEl);
        inter.mode = 'ROTATE_EL';
        inter.dragMoved = false;
        inter.historyPushed = false;
        try {
          svg.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        return;
      }
    }

    // A. 可伸縮管線端點手把（藍藍雙端皆支援拉伸；若未鎖定旋轉則依初期拖曳方向自動分流拉伸／旋轉）
    const pipeHandle =
      st.selectedIds.length === 1 ? findHandleInHitStack('[data-pipe-resize-side]') : null;
    if (pipeHandle && st.selectedIds.length === 1) {
      const targetEl = st.elements.find((item) => item.id === st.selectedIds[0]);
      if (targetEl && !targetEl.locked) {
        const def = getDefById(targetEl.defId, cBlocks);
        const isResizable = isBlockResizablePipe(def, bMeta);
        const canRotate = !targetEl.rotationLocked;
        // 第28項：伸縮鎖鎖定時不可拉伸；可伸縮管段也須解鎖才可改長度，鎖定時拖端點只旋轉。
        const canStretch = Boolean(targetEl.stretchUnlocked) && isResizable;
        if (canRotate || canStretch) {
          applyLabelMoveElId(null);
          const side: 1 | 2 = pipeHandle.getAttribute('data-pipe-resize-side') === '1' ? 1 : 2;
          inter.resizeElId = targetEl.id;
          inter.resizeSide = side;
          inter.dragMoved = false;
          inter.historyPushed = false;
          inter.loopWarned = false;
          if (canRotate && !canStretch) {
            initEndpointRotateState(targetEl);
            inter.mode = 'ROTATE_EL';
          } else if (!canRotate && canStretch) {
            inter.mode = 'RESIZE_PIPE';
          } else {
            initEndpointRotateState(targetEl);
            const cps = def ? getElementConnectionWorldPoints(targetEl, def, sc, bMeta) : [];
            let axisUnit: Point = { x: 1, y: 0 };
            if (cps.length >= 2) {
              const fixedPt = side === 1 ? cps[1] : cps[0];
              const movingPt = side === 1 ? cps[0] : cps[1];
              const len = Math.hypot(movingPt.x - fixedPt.x, movingPt.y - fixedPt.y);
              if (len > 1e-3) {
                axisUnit = { x: (movingPt.x - fixedPt.x) / len, y: (movingPt.y - fixedPt.y) / len };
              }
            }
            inter.endpointPendingKind = 'PIPE';
            inter.endpointAxisUnit = axisUnit;
            inter.startClient = { x: e.clientX, y: e.clientY };
            inter.startWorld = worldPt;
            inter.mode = 'ENDPOINT_PENDING';
          }
          svg.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    // B. 獨立直線端點手把（依 rotationLocked / stretchUnlocked 決定旋轉、拉伸或方向分流）
    const lineHandle =
      st.selectedIds.length === 1 ? findHandleInHitStack('[data-line-resize-side]') : null;
    if (lineHandle && st.selectedIds.length === 1) {
      const targetEl = st.elements.find((item) => item.id === st.selectedIds[0]);
      if (targetEl && !targetEl.locked) {
        const canRotate = !targetEl.rotationLocked;
        const canStretch = Boolean(targetEl.stretchUnlocked);
        if (canRotate || canStretch) {
          applyLabelMoveElId(null);
          const side: 1 | 2 = lineHandle.getAttribute('data-line-resize-side') === '1' ? 1 : 2;
          inter.resizeElId = targetEl.id;
          inter.resizeSide = side;
          inter.dragMoved = false;
          inter.historyPushed = false;
          if (canRotate && !canStretch) {
            initEndpointRotateState(targetEl);
            inter.mode = 'ROTATE_EL';
          } else if (!canRotate && canStretch) {
            inter.mode = 'RESIZE_LINE';
          } else {
            initEndpointRotateState(targetEl);
            const p1 = localToWorld(targetEl, targetEl.x1 ?? -40, targetEl.y1 ?? 0);
            const p2 = localToWorld(targetEl, targetEl.x2 ?? 40, targetEl.y2 ?? 0);
            const fixedPt = side === 1 ? p2 : p1;
            const movingPt = side === 1 ? p1 : p2;
            const len = Math.hypot(movingPt.x - fixedPt.x, movingPt.y - fixedPt.y);
            inter.endpointPendingKind = 'LINE';
            inter.endpointAxisUnit =
              len > 1e-3
                ? { x: (movingPt.x - fixedPt.x) / len, y: (movingPt.y - fixedPt.y) / len }
                : { x: 1, y: 0 };
            inter.startClient = { x: e.clientX, y: e.clientY };
            inter.startWorld = worldPt;
            inter.mode = 'ENDPOINT_PENDING';
          }
          svg.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    // B2. 曲線端點與彎曲中點手把
    const curveHandle =
      st.selectedIds.length === 1 ? findHandleInHitStack('[data-curve-handle]') : null;
    if (curveHandle && st.selectedIds.length === 1) {
      const targetEl = st.elements.find((item) => item.id === st.selectedIds[0]);
      if (targetEl && !targetEl.locked) {
        const rawHandle = curveHandle.getAttribute('data-curve-handle');
        const handleKind: '1' | '2' | 'ctrl' =
          rawHandle === '1' ? '1' : rawHandle === '2' ? '2' : 'ctrl';
        const canRotate = !targetEl.rotationLocked && handleKind !== 'ctrl';
        const canStretch = Boolean(targetEl.stretchUnlocked);
        if (canRotate || canStretch) {
          applyLabelMoveElId(null);
          inter.resizeElId = targetEl.id;
          inter.resizeCurveHandle = handleKind;
          inter.dragMoved = false;
          inter.historyPushed = false;
          if (canRotate && !canStretch) {
            initEndpointRotateState(targetEl);
            inter.mode = 'ROTATE_EL';
          } else if (!canRotate && canStretch) {
            inter.mode = 'RESIZE_CURVE';
          } else {
            initEndpointRotateState(targetEl);
            const { p1, p2 } = getDrawCurveMetrics(targetEl);
            const fixedPt = handleKind === '1' ? p2 : p1;
            const movingPt = handleKind === '1' ? p1 : p2;
            const len = Math.hypot(movingPt.x - fixedPt.x, movingPt.y - fixedPt.y);
            inter.endpointPendingKind = 'CURVE';
            inter.endpointAxisUnit =
              len > 1e-3
                ? { x: (movingPt.x - fixedPt.x) / len, y: (movingPt.y - fixedPt.y) / len }
                : { x: 1, y: 0 };
            inter.startClient = { x: e.clientX, y: e.clientY };
            inter.startWorld = worldPt;
            inter.mode = 'ENDPOINT_PENDING';
          }
          svg.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    const startLabelDragInteraction = (
      el: CanvasElement,
      dragMode: 'DRAG_LINEAR_LABEL' | 'DRAG_LEADER_TEXT' | 'DRAG_LEADER_ELBOW'
    ) => {
      const def = getDefById(el.defId, cBlocks);
      inter.mode = dragMode;
      inter.resizeElId = el.id;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.startWorld = worldPt;
      inter.dragMoved = false;
      inter.historyPushed = false;
      inter.pendingEnterLabelMoveElId = null;
      if (dragMode === 'DRAG_LINEAR_LABEL') {
        inter.labelGrabOffset = computeLinearLabelGrabOffset(worldPt, el, def, sc, bMeta);
      } else {
        const ownerBounds = getElementWorldBounds(el, sc, cBlocks, bMeta);
        inter.leaderOwnerBoundsCache = ownerBounds;
        if (dragMode === 'DRAG_LEADER_TEXT') {
          const resolvedLabel = getElementLabelText(el, def, sc, {
            blockMetadata: bMeta,
            blockGroups: libState.blockGroups,
            customCategories: libState.customCategories,
          });
          inter.leaderObstaclesCache = buildLeaderObstacles(st.elements, el.id, sc, cBlocks, bMeta);
          inter.leaderTextGrabOffset = computeLeaderTextGrabOffset(
            worldPt,
            el,
            resolvedLabel,
            ownerBounds
          );
        } else {
          inter.leaderObstaclesCache = [];
        }
      }
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    // P2. 已進入「移文字狀態」（labelMoveElId === selectedIds[0]）時，其 >= 44px 文字觸控區優先於其他重疊圖元（端點手把已於 P1 優先放行）
    if (st.selectedIds.length === 1 && labelMoveElIdRef.current === st.selectedIds[0]) {
      const activeEl = st.elements.find((item) => item.id === st.selectedIds[0]);
      if (activeEl && !activeEl.locked && activeEl.showLabel === true) {
        const activeDef = getDefById(activeEl.defId, cBlocks);
        const activeText = getElementLabelText(activeEl, activeDef, sc, {
          blockMetadata: bMeta,
          blockGroups: libState.blockGroups,
          customCategories: libState.customCategories,
        });
        if (activeText) {
          if (isNonLinearLeaderElement(activeEl, activeDef, bMeta)) {
            const ownerBounds = getElementWorldBounds(activeEl, sc, cBlocks, bMeta);
            const ld = computeLeaderLabelLayout(activeEl, activeText, { blockBounds: ownerBounds });
            const handleR = computeLeaderHandleTouchRadiusWorld(st.zoom);
            if (Math.hypot(worldPt.x - ld.elbowWorld.x, worldPt.y - ld.elbowWorld.y) <= handleR) {
              startLabelDragInteraction(activeEl, 'DRAG_LEADER_ELBOW');
              return;
            }
            if (isWorldPointInLeaderLabelTouchBox(worldPt, ld, st.zoom, true)) {
              startLabelDragInteraction(activeEl, 'DRAG_LEADER_TEXT');
              return;
            }
          } else {
            const lin = computeLinearLabelLayout(activeEl, activeDef, sc, bMeta);
            if (isWorldPointInLinearLabelTouchBox(worldPt, activeText, lin, st.zoom, true)) {
              startLabelDragInteraction(activeEl, 'DRAG_LINEAR_LABEL');
              return;
            }
          }
        }
      }
    }

    // P3. 第 160 項（選項 A）＋ 第 106 項：附屬標註文字命中分流
    let fallthroughBodyElId: string | null = null;
    const attachedLabelNode = target?.closest?.('[data-attached-label-el-id]');
    if (attachedLabelNode && !(e.ctrlKey || e.metaKey)) {
      const labelOwnerId = attachedLabelNode.getAttribute('data-attached-label-el-id') || '';
      const rawKind = attachedLabelNode.getAttribute('data-attached-label-kind');
      const handleKind: AttachedLabelHandleKind =
        rawKind === 'leader-elbow'
          ? 'leader-elbow'
          : rawKind === 'leader-text'
            ? 'leader-text'
            : 'linear';
      const ownerEl = st.elements.find((item) => item.id === labelOwnerId);
      const underlyingBodyElId = findUnderlyingBodyElementId(e.clientX, e.clientY);
      const decision = resolveAttachedLabelPointerDown({
        labelOwnerId,
        selectedIds: st.selectedIds,
        isOwnerLocked: Boolean(ownerEl?.locked),
        labelMoveElId: labelMoveElIdRef.current,
        handleKind,
        underlyingBodyElId,
      });

      if (decision.kind === 'DRAG_LABEL' || decision.kind === 'ENTER_AND_DRAG_LABEL') {
        if (ownerEl) {
          if (labelMoveElIdRef.current !== decision.nextLabelMoveElId) {
            if (e.pointerType === 'touch' && touchSelectionRollbackRef.current) {
              touchSelectionRollbackRef.current.mutatedSelection = true;
            }
            applyLabelMoveElId(decision.nextLabelMoveElId);
          }
          startLabelDragInteraction(ownerEl, decision.dragMode);
          return;
        }
      } else if (decision.kind === 'ARM_BODY_DRAG_OR_TAP_ENTER_LABEL_MOVE') {
        inter.pendingEnterLabelMoveElId = decision.ownerId;
        fallthroughBodyElId = decision.ownerId;
      } else if (decision.kind === 'PASS_TO_BODY') {
        if (labelMoveElIdRef.current !== null) {
          if (e.pointerType === 'touch' && touchSelectionRollbackRef.current) {
            touchSelectionRollbackRef.current.mutatedSelection = true;
          }
          applyLabelMoveElId(null);
        }
        fallthroughBodyElId = decision.targetBodyElId;
      } else {
        // IGNORE_UNSELECTED_LABEL（第 106 項：未選物件只點文字不啟動選取、不移動任何物件）
        clearTextLongPress();
        if (labelMoveElIdRef.current !== null) {
          if (e.pointerType === 'touch' && touchSelectionRollbackRef.current) {
            touchSelectionRollbackRef.current.mutatedSelection = true;
          }
          applyLabelMoveElId(null);
        }
        return;
      }
    }

    // C. 優先判定：游標命中「目前已選取的物件本體／多選群組熱區／選取外框包圍盒內」
    const selectedEls = st.elements.filter((el) => st.selectedIds.includes(el.id));
    const elNode = target?.closest?.('[data-el-id]');
    const hitElId = fallthroughBodyElId ?? (elNode ? elNode.getAttribute('data-el-id') : null);

    // C-Ctrl. 滑鼠按住 Ctrl（Mac 為 Cmd）+ 左鍵：逐一加選或再次點擊取消選取（支援穿透多選熱區並保護點擊空白不誤清既有選取）
    const ctrlMultiSelect = (e.ctrlKey || e.metaKey) && e.pointerType !== 'touch';
    if (ctrlMultiSelect) {
      e.preventDefault();
      let ctrlHitId = hitElId;
      if (!ctrlHitId) {
        ctrlHitId = findUnderlyingBodyElementId(e.clientX, e.clientY);
      }
      if (ctrlHitId) {
        blankDoubleTapRef.current = null;
        applyLabelMoveElId(null);
        st.toggleSelectElement(ctrlHitId);
        st.setFloatDetailsOpen(false);
      }
      return;
    }

    const hitSelectedDom = Boolean(hitElId && st.selectedIds.includes(hitElId));
    const groupZone = target?.closest?.('[data-group-drag-zone]');
    const hitSelectedArea =
      selectedEls.length > 0 &&
      (Boolean(groupZone && st.selectedIds.length >= 2) ||
        hitSelectedDom ||
        (labelMoveElIdRef.current === null &&
          (shiftHeldOnDown || !hitElId) &&
          isPointInsideSelectionBounds(worldPt, selectedEls, sc, st.zoom, cBlocks, bMeta)));

    if (hitSelectedArea) {
      const movable = selectedEls.filter((el) => !el.locked);
      if (movable.length === 0) return;
      if (labelMoveElIdRef.current !== null) {
        if (e.pointerType === 'touch' && touchSelectionRollbackRef.current) {
          touchSelectionRollbackRef.current.mutatedSelection = true;
        }
        applyLabelMoveElId(null);
      }
      const rect = svg.getBoundingClientRect();
      inter.mode = movable.length >= 2 ? 'DRAG_GROUP' : 'DRAG_EL';
      inter.startWorld = worldPt;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.dragPointerType = e.pointerType;
      inter.lastDragWorld = worldPt;
      inter.lastDragScreen = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      inter.dragStartCenter = getSelectionBoundsCenter(movable, sc, cBlocks, bMeta) || worldPt;
      inter.pendingShiftDeselectId = null;
      inter.dragMoved = false;
      inter.historyPushed = false;
      inter.overLibrary = false;
      inter.startedFromEmptySpace = false;
      inter.origPositions = new Map(movable.map((el) => [el.id, { x: el.x, y: el.y }]));

      // 偵測是否按住某個節點作為吸附基準
      let bestAnchor: SnapNode | null = null;
      let bestD = 22 / Math.max(0.25, st.zoom);
      for (const el of movable) {
        const nn = findNearestNodeOnElement(el, worldPt, sc, cBlocks);
        if (nn && nn.dist < bestD) {
          bestD = nn.dist;
          bestAnchor = nn;
        }
      }
      inter.anchorOffset = bestAnchor ? { x: bestAnchor.x - worldPt.x, y: bestAnchor.y - worldPt.y } : null;
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    // D. 點選未選取的其他物件本體（退出原移文字狀態並切換選取）
    if (hitElId) {
      if (e.pointerType === 'touch' && touchSelectionRollbackRef.current) {
        touchSelectionRollbackRef.current.mutatedSelection = true;
      }
      applyLabelMoveElId(null);
      st.setSelectedIds([hitElId], true);
      st.setFloatDetailsOpen(false);

      const freshSt = useEditorStore.getState();
      const movable = freshSt.elements.filter((el) => freshSt.selectedIds.includes(el.id) && !el.locked);
      if (movable.length > 0) {
        const rect = svg.getBoundingClientRect();
        inter.mode = movable.length >= 2 ? 'DRAG_GROUP' : 'DRAG_EL';
        inter.startWorld = worldPt;
        inter.startClient = { x: e.clientX, y: e.clientY };
        inter.dragPointerType = e.pointerType;
        inter.lastDragWorld = worldPt;
        inter.lastDragScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        inter.dragStartCenter = getSelectionBoundsCenter(movable, sc, cBlocks, bMeta) || worldPt;
        inter.pendingShiftDeselectId = null;
        inter.dragMoved = false;
        inter.historyPushed = false;
        inter.overLibrary = false;
        inter.startedFromEmptySpace = false;
        inter.origPositions = new Map(movable.map((el) => [el.id, { x: el.x, y: el.y }]));

        let bestAnchor: SnapNode | null = null;
        let bestD = 22 / Math.max(0.25, freshSt.zoom);
        for (const el of movable) {
          const nn = findNearestNodeOnElement(el, worldPt, sc, cBlocks);
          if (nn && nn.dist < bestD) {
            bestD = nn.dist;
            bestAnchor = nn;
          }
        }
        inter.anchorOffset = bestAnchor ? { x: bestAnchor.x - worldPt.x, y: bestAnchor.y - worldPt.y } : null;
        try {
          svg.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      return;
    }

    // 按住 Shift 鍵時徹底禁用框選（無論點在物件上或空白畫布上，絕不觸發 MARQUEE）
    if (shiftHeldOnDown) {
      e.preventDefault();
      return;
    }

    // E-LabelMove. 處於移文字狀態時點按空白處：禁止空白拖曳移動整個物件（防手指微偏帶動物件），放開即退出移文字狀態與選取
    if (!shouldAllowEmptySpaceObjectDrag(st.selectedIds, labelMoveElIdRef.current) && labelMoveElIdRef.current !== null) {
      inter.mode = 'TAP_EXIT_LABEL_MOVE';
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.startWorld = worldPt;
      inter.dragMoved = false;
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }

    // E. 已有選取物件且未處於移文字狀態、未按 Shift：於空白畫布拖曳可直接移動選取物件（純點擊不拖曳則取消選取）
    if (shouldAllowEmptySpaceObjectDrag(st.selectedIds, labelMoveElIdRef.current)) {
      const movable = st.elements.filter((el) => st.selectedIds.includes(el.id) && !el.locked);
      if (movable.length > 0) {
        const rect = svg.getBoundingClientRect();
        inter.mode = movable.length >= 2 ? 'DRAG_GROUP' : 'DRAG_EL';
        inter.startWorld = worldPt;
        inter.startClient = { x: e.clientX, y: e.clientY };
        inter.dragPointerType = e.pointerType;
        inter.lastDragWorld = worldPt;
        inter.lastDragScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        inter.dragStartCenter = getSelectionBoundsCenter(movable, sc, cBlocks, bMeta) || worldPt;
        inter.pendingShiftDeselectId = null;
        inter.dragMoved = false;
        inter.historyPushed = false;
        inter.overLibrary = false;
        inter.startedFromEmptySpace = true;
        inter.origPositions = new Map(movable.map((el) => [el.id, { x: el.x, y: el.y }]));
        inter.anchorOffset = null;
        try {
          svg.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        return;
      }
    }

    // F. 未按 Shift 且於空白畫布區域按下左鍵：
    // - 繪圖區 SELECT（箭頭）工具僅負責點選／移動物件，不在空白處拉出選框（框選／套索改由專用 MARQUEE 鍵負責）
    // - 貼圖區（無左側繪圖欄）維持空白處拖曳即可依 selectMode 框選或套索
    if (st.workspaceMode === 'DRAW') {
      if (st.selectedIds.length > 0) {
        if (e.pointerType === 'touch' && touchSelectionRollbackRef.current) {
          touchSelectionRollbackRef.current.mutatedSelection = true;
        }
        applyLabelMoveElId(null);
        st.clearSelection();
      }
      registerBlankDoubleTap(e);
      return;
    }
    // 注意：不在 pointerdown 提前 clearSelection()，避免雙指 Undo / 三指 Redo 第一指落下時誤清選取狀態
    e.preventDefault();
    inter.mode = 'MARQUEE';
    inter.startClient = { x: e.clientX, y: e.clientY };
    inter.startWorld = worldPt;
    inter.dragMoved = false;
    inter.startedFromEmptySpace = false;
    lassoPointsRef.current = [worldPt];
    lassoTotalScreenDistRef.current = 0;
    setLassoPoints(null);
    marqueeRectRef.current = null;
    setMarqueeRect(null);
    svg.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useEditorStore.getState();
    const inter = interactionRef.current;

    if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    const activeLongPress = textLongPressRef.current;
    if (
      activeLongPress &&
      activeLongPress.pointerId === e.pointerId &&
      !isWithinLongPressMoveThreshold(activeLongPress.startClient, {
        x: e.clientX,
        y: e.clientY,
      })
    ) {
      clearTextLongPress();
    }

    // 0. 雙指手勢：貼圖區已選取物件時執行「縮放＋旋轉」；未選取物件或非貼圖區時執行「畫布縮放＋平移」（8px 啟動死區避開 2/3 指輕點復原重做）
    if (inter.mode === 'PINCH') {
      const svg = svgRef.current;
      const pinch = pinchRef.current;
      if (svg && pinch && activeTouchesRef.current.size >= 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        const p1 = pts[0];
        const p2 = pts[1];
        const curDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const curMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const maxFingerMovePx = Math.max(
          Math.hypot(p1.x - pinch.startTouches[0].x, p1.y - pinch.startTouches[0].y),
          Math.hypot(p2.x - pinch.startTouches[1].x, p2.y - pinch.startTouches[1].y)
        );
        if (!pinch.activated) {
          if (
            !shouldActivatePinchTransform(
              pinch.startDist,
              curDist,
              pinch.startMid,
              curMid,
              maxFingerMovePx
            )
          ) {
            return;
          }
          pinch.activated = true;
          disqualifyMultiFingerTap(multiTouchTapRef.current);
        }

        if (pinch.targetMode === 'OBJECT' && pinch.baseElements) {
          if (!useUiStore.getState().isCanvasDraggingElement) {
            useUiStore.getState().setCanvasDraggingElement(true);
          }
          const libState = useLibraryStore.getState();
          const cBlocks = libState.customBlocks;
          const bMeta = libState.blockMetadata;
          const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
          const scaleFactor = curDist / Math.max(8, pinch.startDist);
          const deltaAngleDeg = shortestAngleDeltaDeg(
            pinch.startAngleDeg,
            getTwoFingerAngleDeg(p1, p2)
          );
          const res = applyMultiTouchObjectTransform({
            baseElements: pinch.baseElements,
            selectedIds: pinch.baseSelectedIds,
            scaleFactor,
            deltaAngleDeg,
            triAxisLock: st.workspaceMode === 'STAMP' ? st.triAxisLock : false,
            scaleCtx: sc,
            customBlocks: cBlocks,
            blockMetadata: bMeta,
            baseConnections: pinch.baseConnections,
            enforceSixWayGuides: st.workspaceMode === 'STAMP',
          });
          if (res.changed) {
            if (!pinch.historyPushed) {
              st.pushHistory();
              pinch.historyPushed = true;
            }
            pinch.objectChanged = true;
            pinch.movedDownstreamIds = res.movedDownstreamIds;
            st.replaceElements(res.elements);
            const parts: string[] = [];
            if (res.scaled && res.scalePercent !== null) {
              parts.push(`縮放 ${res.scalePercent}%`);
            }
            if (res.rotated && res.angleDeg !== null) {
              parts.push(`角度 ${res.angleDeg}°`);
            }
            if (parts.length > 0) {
              setHudText(parts.join(' · '));
            }
          } else if (!pinch.objectChanged) {
            setHudText('物件已鎖定（縮放／旋轉）');
          }
          return;
        }

        const rect = svg.getBoundingClientRect();
        const curLocalX = curMid.x - rect.left;
        const curLocalY = curMid.y - rect.top;
        const next = computePinchViewport(
          pinch.startZoom,
          st.canvasAngle,
          pinch.anchorWorld,
          pinch.startDist,
          curDist,
          curLocalX,
          curLocalY
        );
        st.setViewport(next.zoom, next.panX, next.panY);
        setHudText(`縮放 ${Math.round(next.zoom * 100)}%`);
      }
      return;
    }

    if (inter.mode === 'PINCH_SETTLE') {
      return;
    }

    const libState = useLibraryStore.getState();
    const cBlocks = libState.customBlocks;
    const bMeta = libState.blockMetadata;
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const activeProfile = getActiveDeviceProfile();
    const liveSnap = activeProfile.snap;
    const nodeSnapOpts = {
      snapRadiusPx: liveSnap.nodeSnapRadiusPx,
      showRadiusPx: liveSnap.nearbyShowRadiusPx,
    };
    const pairSnapOpts = {
      snapRadiusPx: Math.max(28, liveSnap.objectPairSnapRadiusPx),
      showRadiusPx: liveSnap.nearbyShowRadiusPx,
      midpointTiePenaltyPx: liveSnap.midpointTiePenaltyPx,
    };
    const gridCfg = {
      showGrid: st.showGrid,
      gridStyle: st.gridStyle,
      gridSpacingCm: st.gridSpacingCm,
      zoom: st.zoom,
      snapRadiusPx: liveSnap.gridSnapRadiusPx,
    };
    const worldPt = getWorldFromClient(e.clientX, e.clientY);

    // 1. 游標未按住時：橡皮擦維持紅點原地不動；拉線切割於桌面滑鼠懸停時即時預覽十字準心與磁吸目標（0px 偏移）
    if (!inter.mode) {
      if (st.activeTool === 'ERASER' && st.workspaceMode === 'DRAW') {
        if (hoveredHandleKey !== null) setHoveredHandleKey(null);
        if (hoveredElId !== null) setHoveredElId(null);
        if (hoverNode) setHoverNode(null);
        if (gridSnapPoint) setGridSnapPoint(null);
        onCursorWorldChange(worldPt);
        return;
      }

      if (st.activeTool === 'CUT' && st.workspaceMode === 'DRAW') {
        if (hoveredHandleKey !== null) setHoveredHandleKey(null);
        if (hoveredElId !== null) setHoveredElId(null);
        if (hoverNode) setHoverNode(null);
        if (gridSnapPoint) setGridSnapPoint(null);
        if (e.pointerType !== 'touch') {
          const svg = svgRef.current;
          if (svg) {
            const rect = svg.getBoundingClientRect();
            const hoverScreen = getCutOffsetScreen(e.clientX, e.clientY, e.pointerType, rect);
            cutCursorRef.current = hoverScreen;
            setCutCursor(hoverScreen);
            const resolved = resolveCutCursorSnapAtScreen(hoverScreen);
            onCursorWorldChange(resolved ? resolved.snappedWorld : worldPt);
            return;
          }
        }
        onCursorWorldChange(worldPt);
        return;
      }

      const target = e.target as Element | null;
      const curveHandle = target?.closest?.('[data-curve-handle]');
      const lineHandle = target?.closest?.('[data-line-resize-side]');
      const pipeHandle = target?.closest?.('[data-pipe-resize-side]');
      if (curveHandle) {
        const side = curveHandle.getAttribute('data-curve-handle') || '';
        const nextKey = `curve-${side}`;
        if (hoveredHandleKey !== nextKey) setHoveredHandleKey(nextKey);
        if (hoveredElId !== null) setHoveredElId(null);
        if (hoverNode) setHoverNode(null);
        if (gridSnapPoint) setGridSnapPoint(null);
        onCursorWorldChange(worldPt);
        return;
      }
      if (lineHandle) {
        const side = lineHandle.getAttribute('data-line-resize-side') || '';
        const nextKey = `line-${side}`;
        if (hoveredHandleKey !== nextKey) setHoveredHandleKey(nextKey);
        if (hoveredElId !== null) setHoveredElId(null);
        if (hoverNode) setHoverNode(null);
        if (gridSnapPoint) setGridSnapPoint(null);
        onCursorWorldChange(worldPt);
        return;
      }
      if (pipeHandle) {
        const side = pipeHandle.getAttribute('data-pipe-resize-side') || '';
        const nextKey = `pipe-${side}`;
        if (hoveredHandleKey !== nextKey) setHoveredHandleKey(nextKey);
        if (hoveredElId !== null) setHoveredElId(null);
        if (hoverNode) setHoverNode(null);
        if (gridSnapPoint) setGridSnapPoint(null);
        onCursorWorldChange(worldPt);
        return;
      }
      const linearLabelHandle = target?.closest?.('[data-linear-label-drag]');
      if (linearLabelHandle) {
        const elId = linearLabelHandle.getAttribute('data-linear-label-drag') || '';
        const nextKey = `linear-label-${elId}`;
        if (hoveredHandleKey !== nextKey) setHoveredHandleKey(nextKey);
        if (hoveredElId !== null) setHoveredElId(null);
        if (hoverNode) setHoverNode(null);
        if (gridSnapPoint) setGridSnapPoint(null);
        onCursorWorldChange(worldPt);
        return;
      }
      const leaderHandle = target?.closest?.('[data-leader-handle]');
      if (leaderHandle) {
        const kind = leaderHandle.getAttribute('data-leader-handle') || 'text';
        const elId = leaderHandle.getAttribute('data-leader-el-id') || '';
        const nextKey = `leader-${kind}-${elId}`;
        if (hoveredHandleKey !== nextKey) setHoveredHandleKey(nextKey);
        if (hoveredElId !== null) setHoveredElId(null);
        if (hoverNode) setHoverNode(null);
        if (gridSnapPoint) setGridSnapPoint(null);
        onCursorWorldChange(worldPt);
        return;
      }
      if (hoveredHandleKey !== null) setHoveredHandleKey(null);

      if (
        st.workspaceMode !== 'OUTPUT' &&
        e.pointerType !== 'touch' &&
        (st.activeTool === 'LINE' ||
          (st.activeTool === 'SELECT' && (e.shiftKey || isShiftDownRef.current) && st.selectedIds.length === 0))
      ) {
        if (hoveredElId !== null) setHoveredElId(null);
        const threeRes = resolveCutCursorSnap(worldPt, st.elements, {
          zoom: st.zoom,
          snapEnabled: st.snapEnabled,
          scaleCtx: sc,
          gridCfg,
          customBlocks: cBlocks,
          blockMetadata: bMeta,
          snapProfile: liveSnap,
          skipNearest: true,
        });
        setHoverNode(threeRes.snapNode);
        setActiveIntersectionSnap(threeRes.kind === 'intersection' ? threeRes.point : null);
        setGridSnapPoint(
          threeRes.kind === 'grid' ? { x: threeRes.point.x, y: threeRes.point.y, strong: false } : null
        );
        onCursorWorldChange(threeRes.point);
        return;
      }

      if (activeIntersectionSnap) setActiveIntersectionSnap(null);

      const elNode = target?.closest?.('[data-el-id]');
      if (elNode) {
        const elId = elNode.getAttribute('data-el-id');
        if (hoveredElId !== elId) setHoveredElId(elId);
        const el = st.elements.find((item) => item.id === elId);
        const elDef = el ? getDefById(el.defId, cBlocks) : undefined;
        // 平時畫布上圖塊保持純淨不顯示接續點，僅手繪基礎幾何物件顯示懸停節點
        if (el && elDef?.isDrawShape) {
          const nearest = findNearestNodeOnElement(el, worldPt, sc, cBlocks, bMeta);
          if (nearest) {
            setHoverNode({ x: nearest.x, y: nearest.y, kind: nearest.kind, elId: nearest.elId });
            setGridSnapPoint(null);
            onCursorWorldChange(worldPt);
            return;
          }
        }
      } else if (hoveredElId !== null) {
        setHoveredElId(null);
      }
      if (hoverNode) setHoverNode(null);
      const gSnap = findGridSnapPoint(worldPt, gridCfg);
      if (gSnap) {
        setGridSnapPoint({ x: gSnap.x, y: gSnap.y, strong: false });
        onCursorWorldChange({ x: gSnap.x, y: gSnap.y });
      } else {
        if (gridSnapPoint) setGridSnapPoint(null);
        onCursorWorldChange(worldPt);
      }
      return;
    }

    onCursorWorldChange(worldPt);

    // 1z. Shift 點拉臨時測量工具拖曳（三層級精準吸附：物件端點 ＞ 兩物件交點 ＞ 網格交點）
    if (inter.mode === 'MEASURE_TEMP') {
      if (!(e.shiftKey || isShiftDownRef.current)) {
        inter.mode = null;
        setMeasureDraft(null);
        setActiveSnapNode(null);
        setActiveIntersectionSnap(null);
        setGridSnapPoint(null);
        setNearbyNodes([]);
        return;
      }
      if (!inter.dragMoved && Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) > 3) {
        inter.dragMoved = true;
      }
      const threeRes = resolveCutCursorSnap(worldPt, st.elements, {
        zoom: st.zoom,
        snapEnabled: st.snapEnabled,
        scaleCtx: sc,
        gridCfg,
        customBlocks: cBlocks,
        blockMetadata: bMeta,
        snapProfile: liveSnap,
        skipNearest: true,
      });
      setMeasureDraft({
        x1: inter.startWorld.x,
        y1: inter.startWorld.y,
        x2: threeRes.point.x,
        y2: threeRes.point.y,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      setNearbyNodes(threeRes.nearbyNodes);
      setActiveSnapNode(threeRes.snapNode);
      setActiveIntersectionSnap(threeRes.kind === 'intersection' ? threeRes.point : null);
      setGridSnapPoint(
        threeRes.kind === 'grid' ? { x: threeRes.point.x, y: threeRes.point.y, strong: true } : null
      );
      return;
    }

    // 1a. 相對位移小紅點橡皮擦拖曳：依指標相對位移 (Δx, Δy) 移動紅點游標，掃掠碰觸線段／多邊形／非圖框圖塊即時擦除
    if (inter.mode === 'ERASE_STROKE') {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const dx = e.clientX - inter.startClient.x;
      const dy = e.clientY - inter.startClient.y;
      if (Math.hypot(dx, dy) > 2) {
        inter.dragMoved = true;
      }
      const nextScreen: Point = {
        x: Math.max(8, Math.min(rect.width - 8, inter.relativeStartScreen.x + dx)),
        y: Math.max(8, Math.min(rect.height - 8, inter.relativeStartScreen.y + dy)),
      };
      eraserCursorRef.current = nextScreen;
      setEraserCursor(nextScreen);
      const curEraserWorld = getWorldFromClient(rect.left + nextScreen.x, rect.top + nextScreen.y);
      onCursorWorldChange(curEraserWorld);
      if (inter.dragMoved) {
        const worldRadius = st.eraserSize / 2 / Math.max(0.05, st.zoom);
        const fromPt = inter.lastEraserWorld || inter.startWorld;
        const didErase = st.eraseDrawAtCapsule(
          fromPt,
          curEraserWorld,
          worldRadius,
          !inter.historyPushed,
          cBlocks,
          bMeta
        );
        if (didErase) {
          inter.historyPushed = true;
          inter.erasedInStroke = true;
        }
        inter.lastEraserWorld = curEraserWorld;
      }
      return;
    }

    // 1a2. 拉線切割工具拖曳終點：與起點套用完全相同的觸控向上偏移（mobile+touch 為 screenY - 45，desktop／滑鼠為 0px）並即時磁吸預覽
    if (inter.mode === 'CUT_MOVE') {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const dx = e.clientX - inter.startClient.x;
      const dy = e.clientY - inter.startClient.y;
      if (Math.hypot(dx, dy) > 4) {
        inter.dragMoved = true;
      }
      const nextScreen = getCutOffsetScreen(e.clientX, e.clientY, e.pointerType, rect);
      cutCursorRef.current = nextScreen;
      setCutCursor(nextScreen);
      const resolved = resolveCutCursorSnapAtScreen(nextScreen);
      onCursorWorldChange(
        resolved ? resolved.snappedWorld : getWorldFromClient(rect.left + nextScreen.x, rect.top + nextScreen.y)
      );
      return;
    }

    // 1b. 文字／填色工具點擊偵測：若拖曳超過 10px 則視為滑動，不觸發點擊動作
    if (inter.mode === 'TAP_TEXT' || inter.mode === 'TAP_FILL') {
      if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) > 10) {
        inter.dragMoved = true;
      }
      return;
    }

    // 2. 平移畫布
    if (inter.mode === 'PAN') {
      const dx = e.clientX - inter.startClient.x;
      const dy = e.clientY - inter.startClient.y;
      if (Math.hypot(dx, dy) > 2) inter.dragMoved = true;
      st.setPan(inter.startPan.x + dx, inter.startPan.y + dy);
      return;
    }

    // 3. 框選（RECT 雙向矩形）或不規則套索（LASSO）
    if (inter.mode === 'MARQUEE') {
      e.preventDefault();
      if (st.activeTool !== 'MARQUEE' && (e.shiftKey || isShiftDownRef.current)) {
        inter.mode = null;
        lassoPointsRef.current = [];
        lassoTotalScreenDistRef.current = 0;
        setLassoPoints(null);
        marqueeRectRef.current = null;
        setMarqueeRect(null);
        setHudText(null);
        return;
      }
      const straightScreenDist = Math.hypot(
        e.clientX - inter.startClient.x,
        e.clientY - inter.startClient.y
      );
      if (st.selectMode === 'RECT') {
        if (straightScreenDist >= 8) {
          inter.dragMoved = true;
          const rect = buildMarqueeRect(inter.startWorld, worldPt);
          marqueeRectRef.current = rect;
          setMarqueeRect(rect);
          setHudText(
            rect.mode === 'WINDOW'
              ? '藍框窗選（左→右：完全包覆才選取）'
              : '綠框交錯（右→左：碰到即選取）'
          );
        }
        return;
      }
      const pts = lassoPointsRef.current;
      const lastPt = pts.length > 0 ? pts[pts.length - 1] : inter.startWorld;
      const segScreenDist = Math.hypot(worldPt.x - lastPt.x, worldPt.y - lastPt.y) * st.zoom;
      if (segScreenDist >= 5) {
        pts.push(worldPt);
        lassoTotalScreenDistRef.current += segScreenDist;
      }
      if (lassoTotalScreenDistRef.current >= 8 || straightScreenDist >= 8) {
        inter.dragMoved = true;
        setLassoPoints([...pts, worldPt]);
        setHudText('不規則套索框選（繞過無關管線，放開即選取）');
      }
      return;
    }

    // 4. 拖曳單一物件或群組（含滑鼠按住 Shift 正交鎖定、自製接續點對接 & 拖入右側圖塊區讓位插入）
    if (inter.mode === 'DRAG_EL' || inter.mode === 'DRAG_GROUP') {
      if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) > 3) {
        inter.dragMoved = true;
      }
      if (!inter.dragMoved) return;
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }

      const rect = svgRef.current?.getBoundingClientRect();
      inter.lastDragWorld = worldPt;
      inter.lastDragScreen = rect
        ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
        : inter.lastDragScreen;

      // 在「繪圖區」與「貼圖區」皆開放將畫布物件拖入右側圖塊庫存成新圖塊（常用類別會由圖塊區拒絕拖入）
      const isOverLib =
        (st.workspaceMode === 'DRAW' || st.workspaceMode === 'STAMP') &&
        onLibraryDragHover(e.clientX, e.clientY);
      inter.overLibrary = isOverLib;
      if (isOverLib) {
        setHudText('放開以永久加入右側圖塊庫');
        setOrthoDragGuide(null);
        setDragIntersections([]);
        setNearbyNodes([]);
        setMovingSnapNodes([]);
        setActiveSnapNode(null);
        return;
      }

      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }

      let dx = worldPt.x - inter.startWorld.x;
      let dy = worldPt.y - inter.startWorld.y;

      // 滑鼠拖曳物件時按住 Shift 鍵：純淨正交軸向鎖定（單軸虛線通過物件外框中心點，並同步偵測碰撞交點）
      if (e.pointerType !== 'touch' && (e.shiftKey || isShiftDownRef.current)) {
        const ortho = computeOrthoLockedDelta(dx, dy);
        setNearbyNodes([]);
        setMovingSnapNodes([]);
        setActiveSnapNode(null);
        setGridSnapPoint(null);
        setHudText(null);
        setOrthoDragGuide({
          axis: ortho.axis,
          anchorWorld: inter.dragStartCenter,
          cursorScreen: inter.lastDragScreen,
          distanceText: formatOrthoDragBadgeText(
            ortho.axis,
            ortho.distancePx,
            sc,
            st.defaultDimUnit
          ),
        });
        const movedElements: CanvasElement[] = [];
        const nextElements = st.elements.map((el) => {
          const orig = inter.origPositions.get(el.id);
          if (!orig) return el;
          const moved = { ...el, x: orig.x + ortho.dx, y: orig.y + ortho.dy };
          movedElements.push(moved);
          return moved;
        });
        st.replaceElements(nextElements);
        setDragIntersections(
          computeDragIntersections(movedElements, nextElements, sc, st.zoom, cBlocks, bMeta)
        );
        return;
      }

      if (orthoDragGuide) {
        setOrthoDragGuide(null);
      }

      // 單物件或框選群組移動時：掃描自製接續點（或手繪端點/中點）進行最近兩點完全重合吸附
      const tentativeMoving: CanvasElement[] = [];
      for (const el of st.elements) {
        const orig = inter.origPositions.get(el.id);
        if (!orig) continue;
        tentativeMoving.push({ ...el, x: orig.x + dx, y: orig.y + dy });
      }

      const movingIdSet = new Set(tentativeMoving.map((el) => el.id));
      const stationaryEls = st.elements.filter((el) => !movingIdSet.has(el.id));
      const stationaryConns = buildLiveGeometricConnections(
        stationaryEls,
        cBlocks,
        bMeta,
        sc
      );
      const occupiedCpKeys = new Set<string>();
      for (const edge of stationaryConns) {
        occupiedCpKeys.add(`${edge.fromElId}::${edge.fromCpId}`);
        occupiedCpKeys.add(`${edge.toElId}::${edge.toCpId}`);
      }

      const pairRes = findClosestEndpointSnapPair(
        tentativeMoving,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        bMeta,
        {
          ...pairSnapOpts,
          occupiedCpKeys,
          enforceSixWayGuides: st.workspaceMode === 'STAMP',
        }
      );
      setNearbyNodes([]);
      setMovingSnapNodes([]);
      setActiveSnapNode(pairRes.targetNode);

      if (pairRes.targetNode && pairRes.sourceNode) {
        dx += pairRes.dx;
        dy += pairRes.dy;
        setGridSnapPoint(null);
        if (pairRes.targetNode.onLine) {
          setHudText(
            pairRes.sourceNode.onLine
              ? '🧲 線段已吸附於母點（可沿線滑動對位）'
              : '🧲 母點已吸附於線段（可沿線移動佇點）'
          );
        } else if (pairRes.targetNode.kind === 'connection' || pairRes.sourceNode.kind === 'connection') {
          setHudText('🧲 接續點完全重合對接');
        } else {
          const srcLabel = pairRes.sourceNode.kind === 'midpoint' ? '中點' : '端點';
          const dstLabel = pairRes.targetNode.kind === 'midpoint' ? '中點' : '端點';
          setHudText(`🧲 ${srcLabel} ↔ ${dstLabel} 吸附結合`);
        }
      } else if (gridCfg.showGrid) {
        // 次優先（開啟網格時）：取移動物件上最接近網格交點的端點對齊網格
        let bestG: { x: number; y: number; dist: number; srcX: number; srcY: number } | null = null;
        for (const mNode of pairRes.movingNodes) {
          const g = findGridSnapPoint(mNode, gridCfg);
          if (g && (!bestG || g.dist < bestG.dist)) {
            bestG = { x: g.x, y: g.y, dist: g.dist, srcX: mNode.x, srcY: mNode.y };
          }
        }
        if (bestG) {
          dx += bestG.x - bestG.srcX;
          dy += bestG.y - bestG.srcY;
          setGridSnapPoint({ x: bestG.x, y: bestG.y, strong: true });
          setHudText('⊞ 端點已吸附網格點');
        } else {
          setGridSnapPoint(null);
          setHudText(null);
        }
      } else {
        setGridSnapPoint(null);
        setHudText(null);
      }

      const movedElements: CanvasElement[] = [];
      const nextElements = st.elements.map((el) => {
        const orig = inter.origPositions.get(el.id);
        if (!orig) return el;
        const moved = { ...el, x: orig.x + dx, y: orig.y + dy };
        movedElements.push(moved);
        return moved;
      });
      st.replaceElements(nextElements);
      setDragIntersections(
        computeDragIntersections(movedElements, nextElements, sc, st.zoom, cBlocks, bMeta)
      );
      return;
    }

    // 5. 三向畫線草稿（三層級精準吸附：物件端點 ＞ 兩物件交點 ＞ 三向／背景網格交點）
    if (inter.mode === 'DRAW_LINE') {
      if (!inter.dragMoved) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) <= 6) {
          return;
        }
        inter.dragMoved = true;
      }
      const threeRes = resolveCutCursorSnap(worldPt, st.elements, {
        zoom: st.zoom,
        snapEnabled: st.snapEnabled,
        scaleCtx: sc,
        gridCfg,
        customBlocks: cBlocks,
        blockMetadata: bMeta,
        snapProfile: liveSnap,
        skipNearest: true,
      });
      setNearbyNodes(threeRes.nearbyNodes);

      let targetEnd: Point;
      let angleInfo = '';
      if (threeRes.snapNode) {
        targetEnd = { x: threeRes.snapNode.x, y: threeRes.snapNode.y };
        setActiveSnapNode(threeRes.snapNode);
        setActiveIntersectionSnap(null);
        setGridSnapPoint(null);
        angleInfo = threeRes.snapNode.kind === 'midpoint' ? ' · 吸附中點' : ' · 吸附端點';
      } else if (threeRes.kind === 'intersection') {
        targetEnd = threeRes.point;
        setActiveSnapNode(null);
        setActiveIntersectionSnap(threeRes.point);
        setGridSnapPoint(null);
        angleInfo = ' · 吸附交點';
      } else {
        setActiveSnapNode(null);
        setActiveIntersectionSnap(null);
        const resolved = resolveConstrainedGridPoint(
          inter.startWorld,
          worldPt,
          st.workspaceMode === 'STAMP' ? st.triAxisLock : false,
          gridCfg
        );
        targetEnd = { x: resolved.x, y: resolved.y };
        if (resolved.gridSnap) {
          setGridSnapPoint({ x: resolved.gridSnap.x, y: resolved.gridSnap.y, strong: true });
          angleInfo = ` · ${Math.round(resolved.angleDeg)}° · 吸附網格點`;
        } else {
          setGridSnapPoint(null);
          angleInfo = ` · ${Math.round(resolved.angleDeg)}°`;
        }
      }

      const lenM = pxToMeters(
        Math.hypot(targetEnd.x - inter.startWorld.x, targetEnd.y - inter.startWorld.y),
        sc
      );
      setDraftShape({
        type: 'LINE',
        x1: inter.startWorld.x,
        y1: inter.startWorld.y,
        x2: targetEnd.x,
        y2: targetEnd.y,
      });
      setHudText(`長度 ${formatMetersWithUnit(lenM, st.defaultDimUnit)}${angleInfo}`);
      return;
    }

    // 5b. 繪製曲線第 1 階段：拖曳決定曲線終點（吸附物件節點或三向／網格點）
    if (inter.mode === 'DRAW_CURVE_END') {
      if (!inter.dragMoved) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) <= 6) {
          return;
        }
        inter.dragMoved = true;
      }
      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        new Set(),
        bMeta,
        nodeSnapOpts
      );
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);

      let targetEnd: Point;
      let snapInfo = '';
      if (snapRes.snap) {
        targetEnd = { x: snapRes.snap.x, y: snapRes.snap.y };
        setGridSnapPoint(null);
        snapInfo = snapRes.snap.kind === 'midpoint' ? ' · 吸附中點' : ' · 吸附端點';
      } else {
        const resolved = resolveConstrainedGridPoint(
          inter.curveP1,
          worldPt,
          st.workspaceMode === 'STAMP' ? st.triAxisLock : false,
          gridCfg
        );
        targetEnd = { x: resolved.x, y: resolved.y };
        if (resolved.gridSnap) {
          setGridSnapPoint({ x: resolved.gridSnap.x, y: resolved.gridSnap.y, strong: true });
          snapInfo = ` · ${Math.round(resolved.angleDeg)}° · 吸附網格點`;
        } else {
          setGridSnapPoint(null);
          snapInfo = ` · ${Math.round(resolved.angleDeg)}°`;
        }
      }

      const chordMid = {
        x: (inter.curveP1.x + targetEnd.x) / 2,
        y: (inter.curveP1.y + targetEnd.y) / 2,
      };
      inter.curveP2 = targetEnd;
      inter.curveCtrl = chordMid;
      const chordM = pxToMeters(
        Math.hypot(targetEnd.x - inter.curveP1.x, targetEnd.y - inter.curveP1.y),
        sc
      );
      setDraftShape({
        type: 'CURVE',
        x1: inter.curveP1.x,
        y1: inter.curveP1.y,
        x2: targetEnd.x,
        y2: targetEnd.y,
        cx: chordMid.x,
        cy: chordMid.y,
        stage: 'END',
      });
      setHudText(`曲線弦長 ${formatMetersWithUnit(chordM, st.defaultDimUnit)}${snapInfo}`);
      return;
    }

    // 5c. 繪製曲線第 2 階段：移動游標或拖曳手指即時拉出曲線彎度（曲線精準經過指標位置）
    if (inter.mode === 'DRAW_CURVE_CTRL') {
      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        new Set(),
        bMeta,
        nodeSnapOpts
      );
      const gridSnap = snapRes.snap ? null : findGridSnapPoint(worldPt, gridCfg);
      const targetMid = snapRes.snap || gridSnap || worldPt;
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);
      setGridSnapPoint(gridSnap ? { x: gridSnap.x, y: gridSnap.y, strong: true } : null);

      const ctrl = ctrlPointFromCurveMid(inter.curveP1, inter.curveP2, targetMid);
      inter.curveCtrl = ctrl;
      const arcM = pxToMeters(
        computeQuadBezierLength(inter.curveP1, ctrl, inter.curveP2, 24),
        sc
      );
      const chordMidX = (inter.curveP1.x + inter.curveP2.x) / 2;
      const chordMidY = (inter.curveP1.y + inter.curveP2.y) / 2;
      const bendM = pxToMeters(Math.hypot(targetMid.x - chordMidX, targetMid.y - chordMidY), sc);
      setDraftShape({
        type: 'CURVE',
        x1: inter.curveP1.x,
        y1: inter.curveP1.y,
        x2: inter.curveP2.x,
        y2: inter.curveP2.y,
        cx: ctrl.x,
        cy: ctrl.y,
        stage: 'CTRL',
      });
      setHudText(
        `弧長 ${formatMetersWithUnit(arcM, st.defaultDimUnit)} · 彎度 ${formatMetersWithUnit(bendM, st.defaultDimUnit)}（點擊完成）`
      );
      return;
    }

    // 6. 手繪 / 矩形 / 圓形草稿
    if (inter.mode === 'DRAW_FREEHAND') {
      if (!inter.dragMoved) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) <= 5) {
          return;
        }
        inter.dragMoved = true;
      }
      setDraftShape((prev) => {
        if (!prev || prev.type !== 'FREEHAND') return prev;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(worldPt.x - last.x, worldPt.y - last.y) < 3) return prev;
        return { type: 'FREEHAND', points: [...prev.points, worldPt] };
      });
      return;
    }

    if (inter.mode === 'DRAW_POLYGON') {
      if (!inter.dragMoved) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) <= 6) {
          return;
        }
        inter.dragMoved = true;
      }
      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        new Set(),
        bMeta,
        nodeSnapOpts
      );
      const gSnap = snapRes.snap ? null : findGridSnapPoint(worldPt, gridCfg);
      const endPt = snapRes.snap || gSnap || worldPt;
      inter.lastDragWorld = endPt;
      inter.lastDragScreen = { x: e.clientX, y: e.clientY };
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);
      setGridSnapPoint(gSnap ? { x: gSnap.x, y: gSnap.y, strong: true } : null);
      updatePolygonDraftAndHud(
        inter.startWorld,
        endPt,
        e.shiftKey || isShiftDownRef.current,
        e.clientX,
        e.clientY
      );
      return;
    }

    if (inter.mode === 'DRAW_RECT') {
      if (!inter.dragMoved) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) <= 6) {
          return;
        }
        inter.dragMoved = true;
      }
      const gSnap = findGridSnapPoint(worldPt, gridCfg);
      const endPt = gSnap || worldPt;
      setGridSnapPoint(gSnap ? { x: gSnap.x, y: gSnap.y, strong: true } : null);
      setDraftShape({
        type: 'RECT',
        x1: inter.startWorld.x,
        y1: inter.startWorld.y,
        x2: endPt.x,
        y2: endPt.y,
      });
      return;
    }

    if (inter.mode === 'DRAW_CIRCLE') {
      if (!inter.dragMoved) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) <= 6) {
          return;
        }
        inter.dragMoved = true;
      }
      const gSnap = findGridSnapPoint(worldPt, gridCfg);
      const endPt = gSnap || worldPt;
      setGridSnapPoint(gSnap ? { x: gSnap.x, y: gSnap.y, strong: true } : null);
      setDraftShape({
        type: 'CIRCLE',
        x1: inter.startWorld.x,
        y1: inter.startWorld.y,
        x2: endPt.x,
        y2: endPt.y,
      });
      return;
    }

    // 6.5. 當旋轉與拉伸同時解鎖時，依初期拖曳方向（>= 6px）鎖定該次手勢為「拉伸」或「旋轉」
    if (inter.mode === 'ENDPOINT_PENDING') {
      if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) < 6) {
        return;
      }
      const dx = worldPt.x - inter.startWorld.x;
      const dy = worldPt.y - inter.startWorld.y;
      const axial = Math.abs(dx * inter.endpointAxisUnit.x + dy * inter.endpointAxisUnit.y);
      const perp = Math.abs(-dx * inter.endpointAxisUnit.y + dy * inter.endpointAxisUnit.x);
      if (axial >= perp) {
        inter.mode =
          inter.endpointPendingKind === 'PIPE'
            ? 'RESIZE_PIPE'
            : inter.endpointPendingKind === 'LINE'
              ? 'RESIZE_LINE'
              : 'RESIZE_CURVE';
      } else {
        inter.mode = 'ROTATE_EL';
      }
    }

    // 7. 拉伸獨立直線端點（維持三向角度約束 + 節點／網格點磁性吸附）
    if (inter.mode === 'RESIZE_LINE' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el) return;
      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }

      const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
      const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
      const fixed = inter.resizeSide === 1 ? p2 : p1;

      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        new Set([el.id]),
        bMeta,
        nodeSnapOpts
      );
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);

      let moved: Point;
      if (snapRes.snap) {
        moved = { x: snapRes.snap.x, y: snapRes.snap.y };
        setGridSnapPoint(null);
      } else {
        const resolved = resolveConstrainedGridPoint(
          fixed,
          worldPt,
          st.workspaceMode === 'STAMP' ? st.triAxisLock : false,
          gridCfg
        );
        moved = { x: resolved.x, y: resolved.y };
        setGridSnapPoint(
          resolved.gridSnap ? { x: resolved.gridSnap.x, y: resolved.gridSnap.y, strong: true } : null
        );
      }

      const nextP1 = inter.resizeSide === 1 ? moved : fixed;
      const nextP2 = inter.resizeSide === 1 ? fixed : moved;
      const cx = (nextP1.x + nextP2.x) / 2;
      const cy = (nextP1.y + nextP2.y) / 2;
      const lenM = pxToMeters(Math.hypot(nextP2.x - nextP1.x, nextP2.y - nextP1.y), sc);

      st.updateElementById(el.id, {
        x: cx,
        y: cy,
        angle: 0,
        flipX: false,
        flipY: false,
        x1: nextP1.x - cx,
        y1: nextP1.y - cy,
        x2: nextP2.x - cx,
        y2: nextP2.y - cy,
      });
      setHudText(`線長 ${formatMetersWithUnit(lenM, st.defaultDimUnit)}`);
      return;
    }

    // 7b. 編輯曲線端點（1 / 2）或曲線中點彎度控制點（ctrl）
    if (inter.mode === 'RESIZE_CURVE' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el) return;
      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }

      const metrics = getDrawCurveMetrics(el);
      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        new Set([el.id]),
        bMeta,
        nodeSnapOpts
      );
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);

      let moved: Point;
      if (snapRes.snap) {
        moved = { x: snapRes.snap.x, y: snapRes.snap.y };
        setGridSnapPoint(null);
      } else {
        const gSnap = findGridSnapPoint(worldPt, gridCfg);
        moved = gSnap ? { x: gSnap.x, y: gSnap.y } : worldPt;
        setGridSnapPoint(gSnap ? { x: gSnap.x, y: gSnap.y, strong: true } : null);
      }

      if (inter.resizeCurveHandle === 'ctrl') {
        const nextCtrl = ctrlPointFromCurveMid(metrics.p1, metrics.p2, moved);
        const patch = computeCurvePatchFromWorldPoints(metrics.p1, metrics.p2, nextCtrl, sc);
        st.updateElementById(el.id, patch);
        const arcM = pxToMeters(
          computeQuadBezierLength(metrics.p1, nextCtrl, metrics.p2, 24),
          sc
        );
        const chordMidX = (metrics.p1.x + metrics.p2.x) / 2;
        const chordMidY = (metrics.p1.y + metrics.p2.y) / 2;
        const bendM = pxToMeters(Math.hypot(moved.x - chordMidX, moved.y - chordMidY), sc);
        setHudText(
          `弧長 ${formatMetersWithUnit(arcM, st.defaultDimUnit)} · 彎度 ${formatMetersWithUnit(bendM, st.defaultDimUnit)}`
        );
      } else {
        const nextP1 = inter.resizeCurveHandle === '1' ? moved : metrics.p1;
        const nextP2 = inter.resizeCurveHandle === '2' ? moved : metrics.p2;
        const patch = computeCurvePatchFromWorldPoints(nextP1, nextP2, metrics.ctrl, sc);
        st.updateElementById(el.id, patch);
        const chordM = pxToMeters(Math.hypot(nextP2.x - nextP1.x, nextP2.y - nextP1.y), sc);
        const arcM = pxToMeters(
          computeQuadBezierLength(nextP1, metrics.ctrl, nextP2, 24),
          sc
        );
        setHudText(
          `弦長 ${formatMetersWithUnit(chordM, st.defaultDimUnit)} · 弧長 ${formatMetersWithUnit(arcM, st.defaultDimUnit)}`
        );
      }
      return;
    }

    // 8. 拉伸可伸縮管段圖塊（僅 isResizablePipe === true 啟用：鎖定另一端、沿管軸 0.5cm 步進伸縮並連動推移整串下游圖塊）
    if (inter.mode === 'RESIZE_PIPE' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el) return;
      const def = getDefById(el.defId, cBlocks);
      if (!isBlockResizablePipe(def, bMeta) || !el.stretchUnlocked) return;

      const worldCps = getElementConnectionWorldPoints(el, def, sc, bMeta);
      if (worldCps.length < 2) return;

      const forcedFixedEnd: 0 | 1 = inter.resizeSide === 1 ? 1 : 0;
      const fixedPt = worldCps[forcedFixedEnd];
      const movingPtOld = worldCps[forcedFixedEnd === 0 ? 1 : 0];
      const curLenPx = Math.hypot(movingPtOld.x - fixedPt.x, movingPtOld.y - fixedPt.y);
      if (curLenPx < 1e-3) return;
      const ux = (movingPtOld.x - fixedPt.x) / curLenPx;
      const uy = (movingPtOld.y - fixedPt.y) / curLenPx;

      // 排除與活動端同步推移中的下游連通物件，避免拖曳把手時反覆回吸到正隨行移動的相連管件
      const liveConns = buildLiveGeometricConnections(
        st.elements,
        cBlocks,
        bMeta,
        sc,
        2.5
      );
      const { downstreamIds: movingDownstreamIds } = collectDownstreamElementsBFS(
        el.id,
        movingPtOld.id,
        liveConns
      );
      const excludeSnapIds = new Set<string>([el.id, ...movingDownstreamIds]);
      const stationaryEls = st.elements.filter((item) => !excludeSnapIds.has(item.id));
      const stationaryConns = buildLiveGeometricConnections(
        stationaryEls,
        cBlocks,
        bMeta,
        sc,
        2.5
      );
      const occupiedCpKeys = new Set<string>();
      for (const edge of stationaryConns) {
        occupiedCpKeys.add(`${edge.fromElId}::${edge.fromCpId}`);
        occupiedCpKeys.add(`${edge.toElId}::${edge.toCpId}`);
      }

      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        excludeSnapIds,
        bMeta,
        {
          ...nodeSnapOpts,
          snapRadiusPx: Math.max(28, nodeSnapOpts.snapRadiusPx),
          sourceGender: movingPtOld.gender,
          sourceGuideAngle: movingPtOld.guideAngle,
          sourceAllGuidesValidSixWay: areElementGuidesAllValidSixWay(worldCps),
          occupiedCpKeys,
          enforceSixWayGuides: st.workspaceMode === 'STAMP',
        }
      );
      setNearbyNodes([]);
      setActiveSnapNode(snapRes.snap);

      const targetPt = snapRes.snap ? { x: snapRes.snap.x, y: snapRes.snap.y } : worldPt;
      const rawProj = (targetPt.x - fixedPt.x) * ux + (targetPt.y - fixedPt.y) * uy;
      const stepPx = 0.5 * PX_PER_CM;
      const minStepPx = Math.min(stepPx, PX_PER_MM);
      const clampedPx = snapRes.snap
        ? Math.max(minStepPx, rawProj)
        : rawProj < stepPx
          ? Math.max(minStepPx, Math.round(rawProj / PX_PER_MM) * PX_PER_MM)
          : Math.round(rawProj / stepPx) * stepPx;
      const newLenM = Math.max(
        MIN_PIPE_LENGTH_M,
        Number(pxToMeters(clampedPx, sc).toFixed(snapRes.snap ? 4 : 3))
      );

      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }

      const res = st.resizePipeElementWithTopology(
        el.id,
        newLenM,
        { forcedFixedEnd, recordHistory: false },
        cBlocks,
        bMeta
      );

      if (!res.ok && res.reason === 'CLOSED_LOOP') {
        if (!inter.loopWarned) {
          inter.loopWarned = true;
          showToast('偵測到封閉迴路，無法自動推移下游管線，請先拆開迴路其中一個接點');
        }
        setHudText('⚠ 封閉迴路衝突');
        return;
      }

      inter.pipeMovedDownstreamIds = res.movedDownstreamIds;
      const lenLabel = formatMetersWithUnit(newLenM, st.defaultDimUnit);
      setHudText(
        res.movedDownstreamIds.length > 0
          ? `管長 ${lenLabel}（連動推移 ${res.movedDownstreamIds.length} 件）`
          : `管長 ${lenLabel}`
      );
      return;
    }

    if (inter.mode === 'ROTATE_EL') {
      const pivot = inter.rotatePivotWorld;
      const curPtrAngle =
        (Math.atan2(worldPt.y - pivot.y, worldPt.x - pivot.x) * 180) / Math.PI;
      let deltaPtr = curPtrAngle - inter.rotateStartPointerAngleDeg;
      while (deltaPtr > 180) deltaPtr -= 360;
      while (deltaPtr <= -180) deltaPtr += 360;

      const rawTargetAngle = inter.rotateStartElAngleDeg + deltaPtr;
      const rotTargetEl =
        st.workspaceMode === 'STAMP' && st.selectedIds.length === 1
          ? st.elements.find((item) => item.id === st.selectedIds[0])
          : undefined;
      const useTriAxis = st.workspaceMode === 'STAMP' && st.triAxisLock;
      const snappedTarget = rotTargetEl
        ? resolveNearestSixWayAngleForElement(rotTargetEl, rawTargetAngle, cBlocks, bMeta, sc)
        : snapDragRotationAngle(rawTargetAngle, useTriAxis);
      let stepDelta = snappedTarget - inter.rotateLastAppliedAngleDeg;
      while (stepDelta > 180) stepDelta -= 360;
      while (stepDelta <= -180) stepDelta += 360;

      if (!inter.dragMoved && Math.abs(deltaPtr) >= 1) {
        inter.dragMoved = true;
      }
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }

      if (Math.abs(stepDelta) >= 0.01) {
        if (!inter.historyPushed) {
          st.pushHistory();
          inter.historyPushed = true;
        }
        inter.dragMoved = true;
        st.rotateSelected(stepDelta, cBlocks, bMeta, false);
        inter.rotateLastAppliedAngleDeg = snappedTarget;
      }

      setHudText(
        useTriAxis ? `三向吸附 ${snappedTarget}°` : `旋轉 ${snappedTarget}°`
      );
      return;
    }

    // 9. 線型圖塊標示文字沿線平行滑動微調（投影鎖定於線段平行軸線，跨過中心線自動切換上下側）
    if (inter.mode === 'DRAG_LINEAR_LABEL' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el || el.locked) return;
      const def = getDefById(el.defId, cBlocks);
      if (!inter.dragMoved && Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) < 2) {
        return;
      }
      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }
      const next = projectPointerOntoLinearLabel(
        worldPt,
        el,
        def,
        sc,
        bMeta,
        inter.labelGrabOffset
      );
      st.updateElementById(el.id, {
        labelPosRatio: next.labelPosRatio,
        labelSide: next.labelSide,
        labelNormalOffsetPx: next.labelNormalOffsetPx,
      });
      setHudText(
        next.labelNormalOffsetPx === 0
          ? `沿線位置 ${Math.round(next.labelPosRatio * 100)}% · ${next.labelSide === -1 ? '上側貼齊' : '下側貼齊'}`
          : `沿線位置 ${Math.round(next.labelPosRatio * 100)}% · 線外偏移 ${next.labelNormalOffsetPx > 0 ? '+' : ''}${Math.round(next.labelNormalOffsetPx)}px`
      );
      return;
    }

    if (inter.mode === 'TAP_EXIT_LABEL_MOVE') {
      if (
        !inter.dragMoved &&
        Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) > 6
      ) {
        inter.dragMoved = true;
      }
      return;
    }

    // 10. 非線性圖塊兩段式引線：拖曳「中間折點」控制點
    if (inter.mode === 'DRAG_LEADER_ELBOW' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el || el.locked) return;
      if (
        !inter.dragMoved &&
        Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) < 2
      ) {
        return;
      }
      const def = getDefById(el.defId, cBlocks);
      const labelText = getElementLabelText(el, def, sc, {
        blockMetadata: bMeta,
        blockGroups: libState.blockGroups,
        customCategories: libState.customCategories,
      });
      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }
      const next = updateLeaderElbowFromPointer(worldPt, el, labelText);
      st.updateElementById(el.id, next);
      setHudText(
        `引線折點 (${Math.round(next.labelLeaderElbow.x)}, ${Math.round(next.labelLeaderElbow.y)})`
      );
      return;
    }

    // 11. 非線性圖塊兩段式引線：拖曳「文字位置」（第 160 項只移文字＋第 95 項引線自動跟隨避開障礙物）
    if (inter.mode === 'DRAG_LEADER_TEXT' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el || el.locked) return;
      if (
        !inter.dragMoved &&
        Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) < 2
      ) {
        return;
      }
      const def = getDefById(el.defId, cBlocks);
      const labelText = getElementLabelText(el, def, sc, {
        blockMetadata: bMeta,
        blockGroups: libState.blockGroups,
        customCategories: libState.customCategories,
      });
      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;
      if (!useUiStore.getState().isCanvasDraggingElement) {
        useUiStore.getState().setCanvasDraggingElement(true);
      }
      const next = updateLeaderTextFromPointer(worldPt, el, labelText, {
        grabOffset: inter.leaderTextGrabOffset,
        ownerBounds: inter.leaderOwnerBoundsCache,
        obstacles: inter.leaderObstaclesCache,
      });
      st.updateElementById(el.id, next);
      setHudText(
        next.labelLeaderText.x >= next.labelLeaderElbow.x
          ? '引線水平方向：向右延伸 →'
          : '引線水平方向：← 向左延伸'
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    clearTextLongPress();
    const svg = svgRef.current;
    const inter = interactionRef.current;
    if (useUiStore.getState().isCanvasDraggingElement) {
      useUiStore.getState().setCanvasDraggingElement(false);
    }

    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
    }

    if (inter.mode === 'PINCH' || inter.mode === 'PINCH_SETTLE') {
      try {
        svg?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (activeTouchesRef.current.size >= 2) {
        beginPinchFromTouches();
        inter.mode = 'PINCH';
      } else if (activeTouchesRef.current.size === 1) {
        finalizePinchObjectGesture();
        pinchRef.current = null;
        inter.mode = 'PINCH_SETTLE';
        setHudText(null);
      } else {
        finalizePinchObjectGesture();
        pinchRef.current = null;
        inter.mode = null;
        setHudText(null);
      }
      return;
    }

    if (!inter.mode) {
      // iOS Safari / Chrome 需在同步 pointerup 手勢內 focus() 才能立即彈出鍵盤
      if (inlineTextEditRef.current && Date.now() - justOpenedTextAtRef.current < 350) {
        inlineTextInputRef.current?.focus({ preventScroll: true });
      }
      if (floatingTextEditRef.current && Date.now() - justOpenedFloatingTextAtRef.current < 1500) {
        const input = floatingTextInputRef.current;
        if (input) {
          input.focus({ preventScroll: true });
          try {
            input.setSelectionRange(0, input.value.length);
          } catch {
            input.select();
          }
        }
      }
      return;
    }

    try {
      svg?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const st = useEditorStore.getState();
    const libState = useLibraryStore.getState();
    const cBlocks = libState.customBlocks;
    const bMeta = libState.blockMetadata;
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };

    // 0. 平移結束：僅保留滑鼠滾輪中鍵快按 2 下恢復選取模式（單指觸控連點不切換選取狀態）
    if (inter.mode === 'PAN') {
      setIsPanning(false);
      if (inter.dragMoved) {
        middleClickRef.current.lastTime = 0;
      } else if (inter.panButton === 1) {
        registerMiddleClickToSelect(e.clientX, e.clientY);
      }
    }

    // 0a. 封閉區域填色工具單指點擊放開（未拖曳、未雙指縮放）：偵測封閉區域並套用目前樣式與顏色
    if (inter.mode === 'TAP_FILL' && !inter.dragMoved) {
      const res = st.fillRegionAtPoint(inter.startWorld);
      if (!res.ok) {
        showToast('找不到封閉區域，請確認線條已圍成封閉輪廓');
      } else {
        if (res.elementId) {
          st.setSelectedIds([res.elementId], false);
          st.setFloatDetailsOpen(false);
          st.setActiveTool('SELECT');
        }
        const patLabel = getFillPatternLabel(st.defaultFillPattern);
        showToast(
          res.action === 'updated'
            ? `已更新區域填充樣式（${patLabel}）`
            : `已填入封閉區域（${patLabel}）`
        );
      }
    }

    // 0b. 文字工具單指點擊放開（未拖曳、未雙指縮放）：點中既有文字則原地修改，點空白處或他物則新建文字
    if (inter.mode === 'TAP_TEXT' && !inter.dragMoved) {
      const existingText = inter.tapTextElId
        ? st.elements.find((item) => item.id === inter.tapTextElId && item.defId === 'draw_text')
        : undefined;
      if (existingText) {
        if (existingText.locked) {
          showToast('此文字已鎖定，請先解鎖再修改');
        } else {
          st.clearSelection();
          st.setFloatDetailsOpen(false);
          inlineTextDoneRef.current = false;
          justOpenedTextAtRef.current = Date.now();
          setInlineTextEdit({
            elId: existingText.id,
            worldPt: { x: existingText.x, y: existingText.y },
            value: existingText.customText || '',
            color: existingText.strokeColor || TEXT_DEFAULT_COLOR,
            fontSize: existingText.fontSize || 14,
            fontFamily: existingText.fontFamily || 'sans',
            fontWeight: existingText.fontWeight || 600,
            textAlign: existingText.textAlign,
          });
        }
      } else {
        st.clearSelection();
        st.setFloatDetailsOpen(false);
        inlineTextDoneRef.current = false;
        justOpenedTextAtRef.current = Date.now();
        setInlineTextEdit({
          elId: null,
          worldPt: inter.startWorld,
          value: '',
          color: st.defaultTextColor || TEXT_DEFAULT_COLOR,
          fontSize: st.defaultTextSize || 14,
          fontFamily: st.defaultTextFont || 'sans',
          fontWeight: st.defaultTextWeight || 600,
        });
      }
    }

    if (inter.mode === 'TAP_EXIT_LABEL_MOVE') {
      if (!inter.dragMoved) {
        applyLabelMoveElId(null);
        st.clearSelection();
        registerBlankDoubleTap(e);
      } else {
        blankDoubleTapRef.current = null;
      }
    }

    // A. 拖曳物件放開在右側圖塊區：復原位置並永久寫入右側圖塊庫
    if ((inter.mode === 'DRAG_EL' || inter.mode === 'DRAG_GROUP') && inter.overLibrary) {
      if (inter.historyPushed) {
        // 還原元件到起拖前原位（避免原圖面物件跑掉）
        st.replaceElements(
          st.elements.map((el) => {
            const orig = inter.origPositions.get(el.id);
            return orig ? { ...el, x: orig.x, y: orig.y } : el;
          })
        );
      }
      onLibraryDragDrop(e.clientX, e.clientY);
      onLibraryDragEnd();
    } else if (inter.mode === 'DRAG_EL' || inter.mode === 'DRAG_GROUP') {
      onLibraryDragEnd();
      // 從空白處點一下未拖曳放開 → 取消選取並判定空白處雙擊全圖置中；或按住 Shift 點擊已選取物件但未拖曳 → 取消該物件選取
      if (inter.startedFromEmptySpace && !inter.dragMoved) {
        applyLabelMoveElId(null);
        st.clearSelection();
        registerBlankDoubleTap(e);
      } else if (!inter.dragMoved && inter.pendingShiftDeselectId) {
        blankDoubleTapRef.current = null;
        applyLabelMoveElId(null);
        st.setSelectedIds(
          st.selectedIds.filter((id) => id !== inter.pendingShiftDeselectId),
          false
        );
      } else if (!inter.dragMoved && inter.pendingEnterLabelMoveElId) {
        blankDoubleTapRef.current = null;
        applyLabelMoveElId(inter.pendingEnterLabelMoveElId);
      } else if (inter.dragMoved && inter.origPositions.size > 0) {
        blankDoubleTapRef.current = null;
        const movedIds = Array.from(inter.origPositions.keys());
        const connRes = st.reconcileElementConnections(movedIds, cBlocks, bMeta);
        if (st.workspaceMode === 'STAMP' && movedIds.length === 1) {
          const movedId = movedIds[0];
          const curCtx = useEditorStore.getState().recentSnapContext;
          if (connRes.addedCount > 0) {
            trackRecentSnapConnectionForElement(movedId);
            learnSnapCorrectionIfEligible({ placedElId: movedId, force: true });
          } else if (curCtx && curCtx.placedElId === movedId) {
            learnSnapCorrectionIfEligible({ placedElId: movedId });
          }
        }
      } else {
        blankDoubleTapRef.current = null;
      }
    } else if (inter.mode === 'RESIZE_PIPE' && inter.resizeElId && inter.dragMoved) {
      blankDoubleTapRef.current = null;
      const affectedIds = [inter.resizeElId, ...(inter.pipeMovedDownstreamIds || [])];
      inter.pipeMovedDownstreamIds = undefined;
      st.reconcileElementConnections(affectedIds, cBlocks, bMeta);
    } else if (inter.mode === 'ROTATE_EL') {
      blankDoubleTapRef.current = null;
      if (inter.dragMoved) {
        const curSel = useEditorStore.getState().selectedIds;
        if (st.workspaceMode === 'STAMP' && curSel.length === 1) {
          const rotId = curSel[0];
          const curCtx = useEditorStore.getState().recentSnapContext;
          if (!curCtx || curCtx.placedElId !== rotId) {
            trackRecentSnapConnectionForElement(rotId);
          }
          learnSnapCorrectionIfEligible({ placedElId: rotId, force: true });
        } else {
          learnSnapCorrectionIfEligible({ force: true });
        }
      }
    }

    // B. 框選（矩形雙向框選）或不規則套索框選結束（位移 < 8px 短按空白處則取消選取並支援雙擊置中 Zoom Extents）
    if (inter.mode === 'MARQUEE') {
      const rect = marqueeRectRef.current;
      const pts = lassoPointsRef.current;
      let didSelectDrag = false;
      if (rect && inter.dragMoved) {
        didSelectDrag = true;
        blankDoubleTapRef.current = null;
        const hits = selectElementsByMarquee(st.elements, rect, sc, cBlocks);
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          st.setSelectedIds(Array.from(new Set([...st.selectedIds, ...hits])), true);
        } else {
          st.setSelectedIds(hits, true);
        }
      } else if (!rect && inter.dragMoved && pts.length >= 3) {
        didSelectDrag = true;
        blankDoubleTapRef.current = null;
        const hits = selectElementsByLasso(st.elements, pts, sc, cBlocks, bMeta);
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          st.setSelectedIds(Array.from(new Set([...st.selectedIds, ...hits])), true);
        } else {
          st.setSelectedIds(hits, true);
        }
      } else {
        st.clearSelection();
        if (!inter.dragMoved) {
          registerBlankDoubleTap(e);
        }
      }
      if (didSelectDrag && st.workspaceMode === 'DRAW' && st.activeTool === 'MARQUEE') {
        st.setActiveTool('SELECT');
      }
      lassoPointsRef.current = [];
      lassoTotalScreenDistRef.current = 0;
      setLassoPoints(null);
      marqueeRectRef.current = null;
      setMarqueeRect(null);
    }

    // C. 完成繪製直線（獨立物件）
    if (inter.mode === 'DRAW_LINE') {
      const dist =
        draftShape?.type === 'LINE'
          ? Math.hypot(draftShape.x2 - draftShape.x1, draftShape.y2 - draftShape.y1)
          : 0;
      if (inter.dragMoved && draftShape?.type === 'LINE' && dist >= 6) {
        const cx = (draftShape.x1 + draftShape.x2) / 2;
        const cy = (draftShape.y1 + draftShape.y2) / 2;
        st.createAndAddElement('draw_line', cx, cy, cBlocks, {
          x1: draftShape.x1 - cx,
          y1: draftShape.y1 - cy,
          x2: draftShape.x2 - cx,
          y2: draftShape.y2 - cy,
          lengthM: Math.max(0.01, Number(pxToMeters(dist, sc).toFixed(2))),
          strokeColor: st.drawColor,
          strokeWidth: st.strokeWidth,
          strokeDash: st.strokeDash,
          strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
        });
        st.setActiveTool('SELECT');
      }
    }

    // C2. 繪製曲線第 1 階段完成：若已拖出有效長度，進入第 2 階段（設定彎度）
    if (inter.mode === 'DRAW_CURVE_END') {
      const dist = Math.hypot(
        inter.curveP2.x - inter.curveP1.x,
        inter.curveP2.y - inter.curveP1.y
      );
      if (inter.dragMoved && dist >= 6) {
        const chordMid = {
          x: (inter.curveP1.x + inter.curveP2.x) / 2,
          y: (inter.curveP1.y + inter.curveP2.y) / 2,
        };
        inter.curveCtrl = chordMid;
        inter.mode = 'DRAW_CURVE_CTRL';
        inter.curveStage2Pressed = false;
        setDraftShape({
          type: 'CURVE',
          x1: inter.curveP1.x,
          y1: inter.curveP1.y,
          x2: inter.curveP2.x,
          y2: inter.curveP2.y,
          cx: chordMid.x,
          cy: chordMid.y,
          stage: 'CTRL',
        });
        setNearbyNodes([]);
        setActiveSnapNode(null);
        setGridSnapPoint(null);
        setHudText('移動或拖曳調整曲線彎度，點擊放開完成');
        return;
      }
    }

    // C3. 繪製曲線第 2 階段完成：落地新增 draw_curve 物件
    if (inter.mode === 'DRAW_CURVE_CTRL') {
      if (!inter.curveStage2Pressed) return;
      const patch = computeCurvePatchFromWorldPoints(
        inter.curveP1,
        inter.curveP2,
        inter.curveCtrl,
        sc
      );
      st.createAndAddElement('draw_curve', patch.x ?? 0, patch.y ?? 0, cBlocks, {
        ...patch,
        strokeColor: st.drawColor,
        strokeWidth: st.strokeWidth,
        strokeDash: st.strokeDash,
        strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
      });
      inter.curveStage2Pressed = false;
      st.setActiveTool('SELECT');
    }

    // D. 完成手繪線條
    if (inter.mode === 'DRAW_FREEHAND') {
      if (inter.dragMoved && draftShape?.type === 'FREEHAND' && draftShape.points.length >= 2) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of draftShape.points) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        st.createAndAddElement('draw_freehand', cx, cy, cBlocks, {
          points: draftShape.points.map((p) => ({ x: p.x - cx, y: p.y - cy })),
          strokeColor: st.drawColor,
          strokeWidth: st.strokeWidth,
          strokeDash: st.strokeDash,
          strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
        });
        st.setActiveTool('SELECT');
      }
    }

    // D2. 完成多邊形（依預設邊數產生三角形／正方形／長方形／多邊形／正圓／橢圓）
    if (inter.mode === 'DRAW_POLYGON') {
      if (inter.dragMoved && draftShape?.type === 'POLYGON') {
        const resolvedSides = draftShape.sides === 0 ? 0 : draftShape.sides || 3;
        if (
          resolvedSides === 0 &&
          typeof draftShape.rx === 'number' &&
          typeof draftShape.ry === 'number'
        ) {
          if (draftShape.rx >= 6 && draftShape.ry >= 6) {
            st.createAndAddElement('draw_polygon', draftShape.cx, draftShape.cy, cBlocks, {
              sides: 0,
              r: Math.max(draftShape.rx, draftShape.ry),
              w: draftShape.rx * 2,
              h: draftShape.ry * 2,
              strokeColor: st.drawColor,
              strokeWidth: st.strokeWidth,
              strokeDash: st.strokeDash,
              strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
            });
            st.setActiveTool('SELECT');
          }
        } else if (
          resolvedSides === 4 &&
          typeof draftShape.w === 'number' &&
          typeof draftShape.h === 'number'
        ) {
          if (draftShape.w >= 8 && draftShape.h >= 8) {
            st.createAndAddElement('draw_polygon', draftShape.cx, draftShape.cy, cBlocks, {
              sides: 4,
              w: draftShape.w,
              h: draftShape.h,
              r: Math.hypot(draftShape.w / 2, draftShape.h / 2),
              strokeColor: st.drawColor,
              strokeWidth: st.strokeWidth,
              strokeDash: st.strokeDash,
              strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
            });
            st.setActiveTool('SELECT');
          }
        } else if (draftShape.r >= 6) {
          st.createAndAddElement('draw_polygon', draftShape.cx, draftShape.cy, cBlocks, {
            sides: resolvedSides,
            r: draftShape.r,
            strokeColor: st.drawColor,
            strokeWidth: st.strokeWidth,
            strokeDash: st.strokeDash,
            strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
          });
          st.setActiveTool('SELECT');
        }
      }
    }

    // E. 完成矩形
    if (inter.mode === 'DRAW_RECT') {
      const w = draftShape?.type === 'RECT' ? Math.abs(draftShape.x2 - draftShape.x1) : 0;
      const h = draftShape?.type === 'RECT' ? Math.abs(draftShape.y2 - draftShape.y1) : 0;
      if (inter.dragMoved && draftShape?.type === 'RECT' && w >= 8 && h >= 8) {
        st.createAndAddElement(
          'draw_rect',
          (draftShape.x1 + draftShape.x2) / 2,
          (draftShape.y1 + draftShape.y2) / 2,
          cBlocks,
          {
            w,
            h,
            strokeColor: st.drawColor,
            strokeWidth: st.strokeWidth,
            strokeDash: st.strokeDash,
            strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
          }
        );
        st.setActiveTool('SELECT');
      }
    }

    // F. 完成圓形
    if (inter.mode === 'DRAW_CIRCLE') {
      const r =
        draftShape?.type === 'CIRCLE'
          ? Math.hypot(draftShape.x2 - draftShape.x1, draftShape.y2 - draftShape.y1)
          : 0;
      if (inter.dragMoved && draftShape?.type === 'CIRCLE' && r >= 6) {
        st.createAndAddElement('draw_circle', draftShape.x1, draftShape.y1, cBlocks, {
          r,
          strokeColor: st.drawColor,
          strokeWidth: st.strokeWidth,
          strokeDash: st.strokeDash,
          strokeDashArray: st.strokeDash ? st.strokeDashArray : undefined,
        });
        st.setActiveTool('SELECT');
      }
    }

    // G. 完成相對位移小紅點橡皮擦筆畫（未滑動之輕點直接擦除目前小紅點所在範圍）
    if (inter.mode === 'ERASE_STROKE') {
      if (!inter.dragMoved) {
        const worldRadius = st.eraserSize / 2 / Math.max(0.05, st.zoom);
        st.eraseDrawAtCapsule(
          inter.startWorld,
          inter.startWorld,
          worldRadius,
          !inter.historyPushed,
          cBlocks,
          bMeta
        );
      }
      setIsErasingActive(false);
    }

    // H. 拉線切割工具（一氣呵成模式）：放開終點瞬間自動於所有交點執行切割並寫入復原歷史；距離過短或無交點自動取消
    if (inter.mode === 'CUT_MOVE') {
      const startPt = cutStartWorldRef.current;
      const rect = svg?.getBoundingClientRect();
      const endScreen = rect
        ? getCutOffsetScreen(e.clientX, e.clientY, e.pointerType, rect)
        : cutCursorRef.current;
      const resolved = endScreen ? resolveCutCursorSnapAtScreen(endScreen) : null;
      const endPt = resolved?.snappedWorld;

      if (startPt && endPt) {
        const screenDist = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y) * st.zoom;
        if (inter.dragMoved || screenDist >= 4) {
          const res = useEditorStore.getState().cutDrawElementsByLine(startPt, endPt);
          if (res.changed) {
            const showKeys = getActiveDeviceProfile().layout.showKeyboardHints;
            showToast(
              showKeys
                ? `✂ 已於 ${res.cutCount} 處交點切開 ${res.splitElementCount} 個物件（Ctrl+Z 可復原）`
                : `✂ 已於 ${res.cutCount} 處交點切開 ${res.splitElementCount} 個物件（2 指輕點可復原）`
            );
          }
        } else if (resolved?.snapped && (resolved.kind === 'intersection' || resolved.kind === 'nearest')) {
          const tolWorld = Math.max(4, 10 / Math.max(0.25, st.zoom));
          const res = useEditorStore.getState().cutDrawElementsAtPoint(resolved.snappedWorld, tolWorld);
          if (res.changed) {
            const showKeys = getActiveDeviceProfile().layout.showKeyboardHints;
            const kindLabel = resolved.kind === 'intersection' ? '交點處' : '線上位置';
            showToast(
              showKeys
                ? `✂ 已於${kindLabel}切斷 ${res.splitElementCount} 個物件（Ctrl+Z 可復原）`
                : `✂ 已於${kindLabel}切斷 ${res.splitElementCount} 個物件（2 指輕點可復原）`
            );
          }
        }
      }

      cutStartWorldRef.current = null;
      setCutStartWorld(null);
      setIsDraggingCutCursor(false);
      if (e.pointerType === 'touch') {
        cutCursorRef.current = null;
        setCutCursor(null);
      } else if (endScreen) {
        cutCursorRef.current = endScreen;
        setCutCursor(endScreen);
      }
    }

    // 清理互動暫存狀態
    inter.mode = null;
    inter.dragPointerType = '';
    inter.pendingShiftDeselectId = null;
    inter.pendingEnterLabelMoveElId = null;
    inter.leaderObstaclesCache = [];
    inter.leaderOwnerBoundsCache = undefined;
    inter.curveStage2Pressed = false;
    inter.tapTextElId = null;
    inter.lastEraserWorld = null;
    inter.erasedInStroke = false;
    inter.overLibrary = false;
    inter.startedFromEmptySpace = false;
    inter.anchorOffset = null;
    inter.resizeElId = null;
    setIsErasingActive(false);
    setIsDraggingCutCursor(false);
    setOrthoDragGuide(null);
    setDragIntersections([]);
    lassoPointsRef.current = [];
    lassoTotalScreenDistRef.current = 0;
    setLassoPoints(null);
    marqueeRectRef.current = null;
    setMarqueeRect(null);
    setDraftShape(null);
    setPolyDrawHud(null);
    setMeasureDraft(null);
    setActiveIntersectionSnap(null);
    setNearbyNodes([]);
    setMovingSnapNodes([]);
    setActiveSnapNode(null);
    setGridSnapPoint(null);
    setHudText(null);
  };

  const handlePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    clearTextLongPress();
    const svg = svgRef.current;
    const inter = interactionRef.current;
    if (useUiStore.getState().isCanvasDraggingElement) {
      useUiStore.getState().setCanvasDraggingElement(false);
    }
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
    }
    try {
      svg?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (inter.mode === 'PINCH' || inter.mode === 'PINCH_SETTLE') {
      if (activeTouchesRef.current.size >= 2) {
        beginPinchFromTouches();
        inter.mode = 'PINCH';
      } else if (activeTouchesRef.current.size === 1) {
        finalizePinchObjectGesture();
        pinchRef.current = null;
        inter.mode = 'PINCH_SETTLE';
        setHudText(null);
      } else {
        finalizePinchObjectGesture();
        pinchRef.current = null;
        inter.mode = null;
        setHudText(null);
      }
      return;
    }
    if (!inter.mode) return;
    if (inter.overLibrary) {
      onLibraryDragEnd();
    }
    inter.mode = null;
    inter.dragPointerType = '';
    inter.pendingShiftDeselectId = null;
    inter.pendingEnterLabelMoveElId = null;
    inter.leaderObstaclesCache = [];
    inter.leaderOwnerBoundsCache = undefined;
    inter.curveStage2Pressed = false;
    inter.tapTextElId = null;
    inter.lastEraserWorld = null;
    inter.erasedInStroke = false;
    inter.overLibrary = false;
    inter.startedFromEmptySpace = false;
    inter.anchorOffset = null;
    inter.resizeElId = null;
    cutStartWorldRef.current = null;
    cutCursorRef.current = null;
    setCutStartWorld(null);
    setCutCursor(null);
    setIsPanning(false);
    setIsErasingActive(false);
    setIsDraggingCutCursor(false);
    setOrthoDragGuide(null);
    setDragIntersections([]);
    lassoPointsRef.current = [];
    lassoTotalScreenDistRef.current = 0;
    setLassoPoints(null);
    marqueeRectRef.current = null;
    setMarqueeRect(null);
    setDraftShape(null);
    setPolyDrawHud(null);
    setMeasureDraft(null);
    setActiveIntersectionSnap(null);
    setNearbyNodes([]);
    setMovingSnapNodes([]);
    setActiveSnapNode(null);
    setGridSnapPoint(null);
    setHudText(null);
  };

  // 圖框在最底層、填色區域（draw_fill_region）在管線與文字之下、其餘管線與標註元件在最上層
  const { frameElements, fillRegionElements, contentElements } = useMemo(() => {
    const frames: CanvasElement[] = [];
    const fills: CanvasElement[] = [];
    const contents: CanvasElement[] = [];
    for (const el of elements) {
      const def = getDefById(el.defId, customBlocks);
      if (def?.isFrame) frames.push(el);
      else if (el.defId === 'draw_fill_region') fills.push(el);
      else contents.push(el);
    }
    return { frameElements: frames, fillRegionElements: fills, contentElements: contents };
  }, [elements, customBlocks]);

  const gridStepPx = Math.max(6, gridSpacingCm * PX_PER_CM);
  const isoW = gridStepPx * Math.sqrt(3);
  const isoH = gridStepPx;
  const gridStrokeW = Math.min(1.4, Math.max(0.55, 0.75 / Math.sqrt(Math.max(0.25, zoom))));

  const selectedElements = useMemo(() => {
    const selSet = new Set(selectedIds);
    return elements.filter((el) => selSet.has(el.id));
  }, [elements, selectedIds]);

  // 選取狀態按住 Shift（未拖曳，或放開左鍵定位完成後 Shift 仍按住）：即時顯示通過選取外框幾何中心的十字細虛線
  const shiftCrosshairCenter = useMemo(() => {
    if (!isShiftDown || isCanvasDraggingElement || orthoDragGuide) return null;
    if (workspaceMode === 'OUTPUT' || selectedElements.length === 0) return null;
    return getSelectionBoundsCenter(selectedElements, scaleCtx, customBlocks, blockMetadata);
  }, [
    isShiftDown,
    isCanvasDraggingElement,
    orthoDragGuide,
    workspaceMode,
    selectedElements,
    scaleCtx,
    customBlocks,
    blockMetadata,
  ]);

  const multiUnionBounds = useMemo(() => {
    if (selectedElements.length < 2) return null;
    return getUnionBounds(selectedElements, scaleCtx, customBlocks);
  }, [selectedElements, scaleCtx, customBlocks]);

  const selectedBoxOverlays = useMemo(() => {
    const vp = { panX, panY, zoom, canvasAngle };
    const list: Array<{
      id: string;
      left: number;
      top: number;
      width: number;
      height: number;
      angle: number;
      locked: boolean;
    }> = [];
    for (const el of selectedElements) {
      if (inlineTextEdit?.elId && el.id === inlineTextEdit.elId) continue;
      const def = getDefById(el.defId, customBlocks);
      if (!def || el.defId === 'draw_line' || el.defId === 'draw_curve' || isBlockResizablePipe(def, blockMetadata)) continue;
      const elScale = getElementScale(el);
      const pad = def.isFrame ? 6 : 10;
      if (el.defId === 'draw_polygon') {
        const box = getPolygonLocalBox(el);
        const hw = Math.max(6, ((box.maxX - box.minX) * elScale) / 2);
        const hh = Math.max(6, ((box.maxY - box.minY) * elScale) / 2);
        const w = (hw + pad) * 2 * zoom;
        const h = (hh + pad) * 2 * zoom;
        const worldCenter = localToWorld(
          el,
          (box.minX + box.maxX) / 2,
          (box.minY + box.maxY) / 2
        );
        const center = worldToContainerPoint(worldCenter.x, worldCenter.y, vp);
        list.push({
          id: el.id,
          left: center.x - w / 2,
          top: center.y - h / 2,
          width: w,
          height: h,
          angle: (el.angle || 0) + canvasAngle,
          locked: Boolean(el.locked),
        });
        continue;
      }
      if (el.defId === 'draw_freehand') {
        const box = getFreehandLocalBox(el);
        if (box) {
          const halfStroke = getFreehandStrokeHalfWidth(el);
          const w = Math.max(6, ((box.maxX - box.minX + halfStroke * 2) * elScale) * zoom + 2);
          const h = Math.max(6, ((box.maxY - box.minY + halfStroke * 2) * elScale) * zoom + 2);
          const worldCenter = localToWorld(
            el,
            (box.minX + box.maxX) / 2,
            (box.minY + box.maxY) / 2
          );
          const center = worldToContainerPoint(worldCenter.x, worldCenter.y, vp);
          list.push({
            id: el.id,
            left: center.x - w / 2,
            top: center.y - h / 2,
            width: w,
            height: h,
            angle: (el.angle || 0) + canvasAngle,
            locked: Boolean(el.locked),
          });
          continue;
        }
      }
      const drawTextMetrics =
        el.defId === 'draw_text' ? measureDrawTextBox(el.customText, el.fontSize) : null;
      const hw =
        (def.isFrame
          ? 360
          : el.defId === 'draw_rect'
            ? Math.max(8, el.w || 60) / 2
            : el.defId === 'draw_circle'
              ? Math.max(6, el.r || 24)
              : drawTextMetrics
                ? drawTextMetrics.width / 2
                : def.isCustom && def.customBounds
                  ? def.customBounds.width / 2
                  : el.defId === 'building_line' || el.defId === 'ditch_line'
                    ? 110
                    : 28) * elScale;
      const hh =
        (def.isFrame
          ? 520
          : el.defId === 'draw_rect'
            ? Math.max(8, el.h || 40) / 2
            : el.defId === 'draw_circle'
              ? Math.max(6, el.r || 24)
              : drawTextMetrics
                ? drawTextMetrics.height / 2
                : def.isCustom && def.customBounds
                  ? def.customBounds.height / 2
                  : el.defId === 'valve_box_small'
                    ? 32
                    : 24) * elScale;
      const w = (hw + pad) * 2 * zoom;
      const h = (hh + pad) * 2 * zoom;
      const center = worldToContainerPoint(el.x, el.y, vp);
      list.push({
        id: el.id,
        left: center.x - w / 2,
        top: center.y - h / 2,
        width: w,
        height: h,
        angle: (el.angle || 0) + canvasAngle,
        locked: Boolean(el.locked),
      });
    }
    return list;
  }, [selectedElements, customBlocks, blockMetadata, panX, panY, zoom, canvasAngle, inlineTextEdit?.elId]);

  const inlineTextOverlay = useMemo(() => {
    if (!inlineTextEdit) return null;
    const pt = worldToContainerPoint(inlineTextEdit.worldPt.x, inlineTextEdit.worldPt.y, {
      panX,
      panY,
      zoom,
      canvasAngle,
    });
    const rect = containerRef.current?.getBoundingClientRect();
    const cw = rect?.width || 800;
    const ch = rect?.height || 600;
    return {
      left: Math.max(80, Math.min(cw - 80, pt.x)),
      top: Math.max(28, Math.min(ch - 28, pt.y)),
    };
  }, [inlineTextEdit?.worldPt.x, inlineTextEdit?.worldPt.y, panX, panY, zoom, canvasAngle]);

  const multiUnionOverlay = useMemo(() => {
    if (!multiUnionBounds) return null;
    const minX = multiUnionBounds.minX - 8;
    const minY = multiUnionBounds.minY - 8;
    const maxX = multiUnionBounds.maxX + 8;
    const maxY = multiUnionBounds.maxY + 8;
    const w = (maxX - minX) * zoom;
    const h = (maxY - minY) * zoom;
    const center = worldToContainerPoint((minX + maxX) / 2, (minY + maxY) / 2, {
      panX,
      panY,
      zoom,
      canvasAngle,
    });
    return {
      left: center.x - w / 2,
      top: center.y - h / 2,
      width: w,
      height: h,
    };
  }, [multiUnionBounds, panX, panY, zoom, canvasAngle]);

  const vpTransform = getViewportSvgTransform({ panX, panY, zoom, canvasAngle });

  const toolCursor = useMemo(() => {
    if (workspaceMode !== 'OUTPUT' && activeTool === 'SELECT' && isShiftDown && selectedIds.length === 0) {
      return 'crosshair';
    }
    return getToolCursor(activeTool, isPanning);
  }, [activeTool, isPanning, workspaceMode, isShiftDown, selectedIds.length]);

  const renderLineDimTag = (p1: Point, p2: Point) => {
    const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (distPx < 8) return null;
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const angleDeg = normalizeReadableLineAngle((Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI);
    const label = formatPxWithUnit(distPx, defaultDimUnit, scaleCtx);
    const boxW = Math.max(56, label.length * 7.2 + 16);
    return (
      <g
        className="pointer-events-none"
        transform={`translate(${mx.toFixed(1)}, ${my.toFixed(1)}) rotate(${angleDeg.toFixed(2)})`}
      >
        <rect x={-boxW / 2} y={-24} width={boxW} height={18} rx={6} fill="#64748b" fillOpacity={0.22} />
        <text x={0} y={-11.5} textAnchor="middle" fontSize={11} fontWeight={600} fill="#334155">
          {label}
        </text>
      </g>
    );
  };

  return (
    <section
      id="canvas-container"
      ref={containerRef}
      style={{ WebkitTouchCallout: 'none' }}
      className={`flex-1 relative overflow-hidden min-w-0 touch-none select-none transition-colors duration-150 ${
        workspaceMode === 'STAMP' ? 'bg-[#eceff4]' : 'bg-white'
      }`}
    >
      <svg
        id="main-svg"
        ref={svgRef}
        style={{
          cursor: toolCursor,
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          userSelect: 'none',
        }}
        className="w-full h-full block touch-none select-none"
        xmlns="http://www.w3.org/2000/svg"
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onMouseDown={(e) => {
          if (e.button === 1 || (e.button === 0 && (e.shiftKey || e.ctrlKey || e.metaKey))) {
            e.preventDefault();
          }
        }}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={(e) => {
          if (e.pointerType === 'touch') {
            activeTouchesRef.current.delete(e.pointerId);
            if (activeTouchesRef.current.size === 0) {
              pinchRef.current = null;
              const inter = interactionRef.current;
              if (inter.mode === 'PINCH' || inter.mode === 'PINCH_SETTLE') {
                inter.mode = null;
                setHudText(null);
              }
            }
          }
        }}
        onPointerLeave={() => {
          if (!interactionRef.current.mode) {
            setHoverNode(null);
            setHoveredElId(null);
            setHoveredHandleKey(null);
            setGridSnapPoint(null);
            cutCursorRef.current = null;
            setCutCursor(null);
          }
        }}
      >
        <defs>
          {/* 多格式可調間距輔助格線（三向 / 方格 / 直線 / 橫線 / 45°斜線 / 30°等角 / 點陣） */}
          <pattern
            id="canvas-grid-pattern"
            width={gridStyle === 'ISO_30' ? isoW : gridStepPx}
            height={gridStyle === 'ISO_30' ? isoH : gridStepPx}
            patternUnits="userSpaceOnUse"
          >
            {gridStyle === 'TRI_AXIS' && (
              <path
                d={`M ${gridStepPx} 0 L 0 0 0 ${gridStepPx} M 0 ${gridStepPx} L ${gridStepPx} 0`}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={gridStrokeW}
                strokeOpacity={gridOpacity}
              />
            )}
            {gridStyle === 'SQUARE' && (
              <path
                d={`M ${gridStepPx} 0 L 0 0 0 ${gridStepPx}`}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={gridStrokeW}
                strokeOpacity={gridOpacity}
              />
            )}
            {gridStyle === 'VERTICAL' && (
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={gridStepPx}
                stroke="#94a3b8"
                strokeWidth={gridStrokeW}
                strokeOpacity={gridOpacity}
              />
            )}
            {gridStyle === 'HORIZONTAL' && (
              <line
                x1={0}
                y1={0}
                x2={gridStepPx}
                y2={0}
                stroke="#94a3b8"
                strokeWidth={gridStrokeW}
                strokeOpacity={gridOpacity}
              />
            )}
            {gridStyle === 'DIAGONAL_45' && (
              <line
                x1={0}
                y1={gridStepPx}
                x2={gridStepPx}
                y2={0}
                stroke="#94a3b8"
                strokeWidth={gridStrokeW}
                strokeOpacity={gridOpacity}
              />
            )}
            {gridStyle === 'ISO_30' && (
              <path
                d={`M 0 ${isoH / 2} L ${isoW / 2} 0 L ${isoW} ${isoH / 2} L ${isoW / 2} ${isoH} Z M ${isoW / 2} 0 L ${isoW / 2} ${isoH}`}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={gridStrokeW}
                strokeOpacity={gridOpacity}
              />
            )}
            {gridStyle === 'DOTS' && (
              <circle
                cx={gridStepPx / 2}
                cy={gridStepPx / 2}
                r={Math.max(1.1, gridStrokeW * 1.45)}
                fill="#64748b"
                fillOpacity={gridOpacity}
              />
            )}
          </pattern>
        </defs>

        {/* 不透明底色層：防止 iOS WebKit 在透明 SVG 上局部重繪時殘留軌跡 */}
        <rect
          width="100%"
          height="100%"
          fill={workspaceMode === 'STAMP' ? '#eceff4' : '#ffffff'}
        />

        <g id="viewport-group" transform={vpTransform}>

          {/* 底層圖框元件 */}
          <g id="layer-frames">
            {frameElements.map((el) => {
              const def = getDefById(el.defId, customBlocks);
              if (!def) return null;
              const isSelected = selectedIds.includes(el.id);
              const isHovered = hoveredElId === el.id && !isSelected;
              const svgMarkup = getBlockSvgContent(def, el, false, scaleCtx);
              return (
                <g key={el.id} data-el-id={el.id} className="canvas-el">
                  <g
                    key={`svg-${el.id}-${renderVersion}`}
                    transform={getElementTransformAttr(el)}
                    style={
                      isHovered
                        ? {
                            filter: 'drop-shadow(0 0 3px rgba(37, 99, 235, 0.7))',
                          }
                        : undefined
                    }
                    dangerouslySetInnerHTML={{ __html: svgMarkup }}
                  />
                  {isSelected && (
                    <SingleElementOverlay
                      el={el}
                      isSingleSelected={selectedIds.length === 1}
                      hoveredHandleKey={hoveredHandleKey}
                      scaleCtx={scaleCtx}
                      customBlocks={customBlocks}
                      blockMetadata={blockMetadata}
                      connections={connections}
                      endpointSizeScale={endpointSizeScale}
                      zoom={zoom}
                    />
                  )}
                </g>
              );
            })}
          </g>

          {/* 輔助格線層（疊於紙張與底圖框之上、管線元件之下；列印時自動隱藏） */}
          {showGrid && (
            <rect
              className="no-print pointer-events-none"
              x={-50000}
              y={-50000}
              width={100000}
              height={100000}
              fill="url(#canvas-grid-pattern)"
            />
          )}

          {/* 封閉區域填色面底層（一律位於所有管線、線條與文字標註之下） */}
          <g id="layer-fill-regions">
            {fillRegionElements.map((el) => {
              const def = getDefById(el.defId, customBlocks);
              if (!def) return null;
              const isSelected = selectedIds.includes(el.id);
              const isHovered = hoveredElId === el.id && !isSelected && activeTool === 'SELECT';
              const svgMarkup = getBlockSvgContent(def, el, false, scaleCtx, blockMetadata);
              return (
                <g key={el.id} data-el-id={el.id} className="canvas-el">
                  <g
                    key={`svg-${el.id}-${renderVersion}`}
                    transform={getElementTransformAttr(el)}
                    style={
                      isHovered
                        ? {
                            filter: 'drop-shadow(0 0 2.5px rgba(37, 99, 235, 0.55))',
                          }
                        : undefined
                    }
                    dangerouslySetInnerHTML={{ __html: svgMarkup }}
                  />
                  {isSelected && (
                    <SingleElementOverlay
                      el={el}
                      isSingleSelected={selectedIds.length === 1}
                      hoveredHandleKey={hoveredHandleKey}
                      scaleCtx={scaleCtx}
                      customBlocks={customBlocks}
                      blockMetadata={blockMetadata}
                      connections={connections}
                      endpointSizeScale={endpointSizeScale}
                      zoom={zoom}
                    />
                  )}
                </g>
              );
            })}
          </g>

          {/* 管線、管件與標註元件層 */}
          <g id="layer-elements">
            {contentElements.map((el) => {
              const def = getDefById(el.defId, customBlocks);
              if (!def) return null;
              const isSelected = selectedIds.includes(el.id);
              const isHovered = hoveredElId === el.id && !isSelected;
              const isInlineEditing = inlineTextEdit?.elId === el.id;
              const resolvedStrokeColor =
                workspaceMode === 'STAMP'
                  ? resolveStampElementRenderStrokeColor(el, def, {
                      customBlocks,
                      blockMetadata,
                      blockGroups,
                      customCategories,
                    })
                  : el.strokeColor;
              const renderEl =
                resolvedStrokeColor !== el.strokeColor
                  ? { ...el, strokeColor: resolvedStrokeColor }
                  : el;
              const svgMarkup = getBlockSvgContent(def, renderEl, false, scaleCtx, blockMetadata);
              const labelText =
                el.showLabel === true
                  ? getElementLabelText(el, def, scaleCtx, {
                      blockMetadata,
                      blockGroups,
                      customCategories,
                    })
                  : '';
              const labelColor = labelText ? getElementLabelColor(el) : ELEMENT_COLOR_NEW;
              const isNonLinearLeader = Boolean(
                labelText && isNonLinearLeaderElement(el, def, blockMetadata)
              );
              const isSingleUnlocked = isSelected && selectedIds.length === 1 && !el.locked;
              const isLabelMoveActive = isSingleUnlocked && labelMoveElId === el.id;
              const linearLayout =
                labelText && !isNonLinearLeader
                  ? computeLinearLabelLayout(el, def, scaleCtx, blockMetadata)
                  : null;
              const leaderLayout =
                labelText && isNonLinearLeader
                  ? computeLeaderLabelLayout(el, labelText, {
                      blockBounds: getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata),
                    })
                  : null;

              return (
                <g key={el.id} className="canvas-el">
                  <g
                    key={`svg-${el.id}-${renderVersion}`}
                    data-el-id={el.id}
                    transform={getElementTransformAttr(el)}
                    style={
                      isInlineEditing
                        ? { opacity: 0 }
                        : isHovered
                          ? {
                              filter: 'drop-shadow(0 0 3.5px rgba(37, 99, 235, 0.8))',
                            }
                          : undefined
                    }
                    dangerouslySetInnerHTML={{ __html: svgMarkup }}
                  />
                  {labelText && linearLayout && (() => {
                    const { frameW, frameH, hitW, hitH } = computeLinearLabelHitBox(
                      labelText,
                      linearLayout,
                      { zoom, enforceMinTouch: true }
                    );
                    const isLabelHovered = hoveredHandleKey === `linear-label-${el.id}`;
                    const gripOffsetY =
                      linearLayout.localCenterY +
                      (linearLayout.labelSide === 1 ? frameH / 2 + 4.5 : -frameH / 2 - 4.5);
                    return (
                      <g
                        data-label-move-active={isLabelMoveActive ? 'true' : undefined}
                        transform={`translate(${linearLayout.x.toFixed(1)}, ${linearLayout.y.toFixed(1)}) rotate(${linearLayout.angleDeg.toFixed(2)})`}
                      >
                        {isSingleUnlocked && (
                          <>
                            <rect
                              x={-hitW / 2}
                              y={linearLayout.localCenterY - hitH / 2}
                              width={hitW}
                              height={hitH}
                              rx={6}
                              fill="transparent"
                              data-attached-label-el-id={el.id}
                              data-attached-label-kind="linear"
                              data-linear-label-drag={el.id}
                              data-text-edit-el-id={el.id}
                              onContextMenu={(e) => e.preventDefault()}
                              style={{
                                WebkitTouchCallout: 'none',
                                WebkitUserSelect: 'none',
                                userSelect: 'none',
                              }}
                              className={
                                isLabelMoveActive
                                  ? 'no-print cursor-move'
                                  : 'no-print cursor-pointer'
                              }
                            />
                            <rect
                              x={-frameW / 2}
                              y={linearLayout.localCenterY - frameH / 2}
                              width={frameW}
                              height={frameH}
                              rx={5}
                              fill={
                                isLabelMoveActive
                                  ? 'rgba(14, 165, 233, 0.14)'
                                  : isLabelHovered
                                    ? 'rgba(37, 99, 235, 0.1)'
                                    : 'rgba(37, 99, 235, 0.03)'
                              }
                              stroke={isLabelMoveActive ? '#0284c7' : '#2563eb'}
                              strokeWidth={isLabelMoveActive ? 1.6 : isLabelHovered ? 1.1 : 0.85}
                              strokeDasharray={isLabelMoveActive ? undefined : '3 2'}
                              strokeOpacity={
                                isLabelMoveActive ? 0.95 : isLabelHovered ? 0.8 : 0.4
                              }
                              className="no-print pointer-events-none"
                            />
                            {isLabelMoveActive && (
                              <g
                                transform={`translate(0, ${gripOffsetY.toFixed(1)})`}
                                className="no-print pointer-events-none"
                              >
                                <rect
                                  x={-9}
                                  y={-3}
                                  width={18}
                                  height={6}
                                  rx={3}
                                  fill="#0284c7"
                                />
                                <circle cx={-4.5} cy={0} r={1.1} fill="#ffffff" />
                                <circle cx={0} cy={0} r={1.1} fill="#ffffff" />
                                <circle cx={4.5} cy={0} r={1.1} fill="#ffffff" />
                              </g>
                            )}
                          </>
                        )}
                        <text
                          x={0}
                          y={linearLayout.baselineOffsetY}
                          textAnchor="middle"
                          fontSize={linearLayout.fontSize}
                          fill={labelColor}
                          fontWeight={600}
                          data-attached-label-el-id={el.id}
                          data-attached-label-kind="linear"
                          data-linear-label-drag={isSingleUnlocked ? el.id : undefined}
                          data-text-edit-el-id={isSingleUnlocked ? el.id : undefined}
                          onContextMenu={(e) => e.preventDefault()}
                          style={{
                            WebkitTouchCallout: 'none',
                            WebkitUserSelect: 'none',
                            userSelect: 'none',
                          }}
                          className={
                            isLabelMoveActive
                              ? 'cursor-move select-none'
                              : isSingleUnlocked
                                ? 'cursor-pointer select-none'
                                : 'select-none'
                          }
                          dangerouslySetInnerHTML={{
                            __html: buildLabelSvgInnerHtml(labelText, 0, linearLayout.fontSize),
                          }}
                        />
                      </g>
                    );
                  })()}

                  {labelText && leaderLayout && (() => {
                    const polyPts = `${leaderLayout.anchorWorld.x.toFixed(1)},${leaderLayout.anchorWorld.y.toFixed(1)} ${leaderLayout.elbowWorld.x.toFixed(1)},${leaderLayout.elbowWorld.y.toFixed(1)} ${leaderLayout.shelfEndWorld.x.toFixed(1)},${leaderLayout.shelfEndWorld.y.toFixed(1)}`;
                    const hElbow = hoveredHandleKey === `leader-elbow-${el.id}`;
                    const hText = hoveredHandleKey === `leader-text-${el.id}`;
                    const touchRect = computeLeaderLabelTouchRect(leaderLayout, zoom, true);
                    const handleTouchR = computeLeaderHandleTouchRadiusWorld(zoom);
                    return (
                      <g
                        className="el-label-leader"
                        data-label-move-active={isLabelMoveActive ? 'true' : undefined}
                      >
                        <circle
                          cx={leaderLayout.anchorWorld.x}
                          cy={leaderLayout.anchorWorld.y}
                          r={2.2}
                          fill={labelColor}
                          className="pointer-events-none"
                        />
                        <polyline
                          points={polyPts}
                          fill="none"
                          stroke={labelColor}
                          strokeWidth={1.2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="pointer-events-none"
                        />
                        {isSingleUnlocked && (
                          <>
                            <rect
                              x={touchRect.x}
                              y={touchRect.y}
                              width={touchRect.width}
                              height={touchRect.height}
                              rx={6}
                              fill="transparent"
                              data-attached-label-el-id={el.id}
                              data-attached-label-kind="leader-text"
                              data-leader-handle="text"
                              data-leader-el-id={el.id}
                              data-text-edit-el-id={el.id}
                              onContextMenu={(e) => e.preventDefault()}
                              style={{
                                WebkitTouchCallout: 'none',
                                WebkitUserSelect: 'none',
                                userSelect: 'none',
                              }}
                              className={
                                isLabelMoveActive
                                  ? 'no-print cursor-move'
                                  : 'no-print cursor-pointer'
                              }
                            />
                            <rect
                              x={leaderLayout.textHitRect.x}
                              y={leaderLayout.textHitRect.y}
                              width={leaderLayout.textHitRect.width}
                              height={leaderLayout.textHitRect.height}
                              rx={4}
                              fill={
                                isLabelMoveActive
                                  ? 'rgba(14, 165, 233, 0.14)'
                                  : hText
                                    ? 'rgba(37, 99, 235, 0.1)'
                                    : 'rgba(37, 99, 235, 0.03)'
                              }
                              stroke={isLabelMoveActive ? '#0284c7' : '#2563eb'}
                              strokeWidth={isLabelMoveActive ? 1.6 : 0.9}
                              strokeDasharray={isLabelMoveActive ? undefined : '3 2'}
                              strokeOpacity={isLabelMoveActive ? 0.95 : hText ? 0.8 : 0.4}
                              className="no-print pointer-events-none"
                            />
                          </>
                        )}
                        <text
                          x={leaderLayout.textX}
                          y={leaderLayout.textBaselineY}
                          textAnchor={leaderLayout.textAnchor}
                          fontSize={leaderLayout.fontSize}
                          fill={labelColor}
                          fontWeight={600}
                          data-attached-label-el-id={el.id}
                          data-attached-label-kind="leader-text"
                          data-leader-handle={isSingleUnlocked ? 'text' : undefined}
                          data-leader-el-id={isSingleUnlocked ? el.id : undefined}
                          data-text-edit-el-id={isSingleUnlocked ? el.id : undefined}
                          onContextMenu={(e) => e.preventDefault()}
                          style={{
                            WebkitTouchCallout: 'none',
                            WebkitUserSelect: 'none',
                            userSelect: 'none',
                          }}
                          className={
                            isLabelMoveActive
                              ? 'cursor-move select-none'
                              : isSingleUnlocked
                                ? 'cursor-pointer select-none'
                                : 'select-none'
                          }
                          dangerouslySetInnerHTML={{
                            __html: buildLabelSvgInnerHtml(
                              labelText,
                              leaderLayout.textX,
                              leaderLayout.fontSize
                            ),
                          }}
                        />
                        {isLabelMoveActive && (
                          <g className="no-print">
                            {/* 控制點 1：中間折點（橘黃） */}
                            <circle
                              cx={leaderLayout.elbowWorld.x}
                              cy={leaderLayout.elbowWorld.y}
                              r={handleTouchR}
                              fill="transparent"
                              data-attached-label-el-id={el.id}
                              data-attached-label-kind="leader-elbow"
                              data-leader-handle="elbow"
                              data-leader-el-id={el.id}
                              className="cursor-move"
                            />
                            {hElbow && (
                              <circle
                                cx={leaderLayout.elbowWorld.x}
                                cy={leaderLayout.elbowWorld.y}
                                r={8}
                                fill="#f59e0b"
                                fillOpacity={0.26}
                                className="pointer-events-none"
                              />
                            )}
                            <circle
                              cx={leaderLayout.elbowWorld.x}
                              cy={leaderLayout.elbowWorld.y}
                              r={hElbow ? 4.8 : 4.2}
                              fill={hElbow ? '#fef3c7' : '#ffffff'}
                              stroke="#d97706"
                              strokeWidth={hElbow ? 1.8 : 1.5}
                              className="pointer-events-none"
                            />

                            {/* 控制點 2：末端文字移動把手（藍） */}
                            <circle
                              cx={leaderLayout.shelfEndWorld.x}
                              cy={leaderLayout.shelfEndWorld.y}
                              r={handleTouchR}
                              fill="transparent"
                              data-attached-label-el-id={el.id}
                              data-attached-label-kind="leader-text"
                              data-leader-handle="text"
                              data-leader-el-id={el.id}
                              className="cursor-move"
                            />
                            {hText && (
                              <circle
                                cx={leaderLayout.shelfEndWorld.x}
                                cy={leaderLayout.shelfEndWorld.y}
                                r={8}
                                fill="#0284c7"
                                fillOpacity={0.26}
                                className="pointer-events-none"
                              />
                            )}
                            <circle
                              cx={leaderLayout.shelfEndWorld.x}
                              cy={leaderLayout.shelfEndWorld.y}
                              r={hText ? 5.0 : 4.4}
                              fill={hText ? '#e0f2fe' : '#0284c7'}
                              stroke="#ffffff"
                              strokeWidth={1.5}
                              className="pointer-events-none"
                            />
                          </g>
                        )}
                      </g>
                    );
                  })()}

                  {/* 單一物件選取高亮框與端點／連接點手把（貼圖區僅目前選取物件顯示；繪圖區選取或懸停顯示） */}
                  {(isSelected || (workspaceMode === 'DRAW' && isHovered)) && (
                    <SingleElementOverlay
                      el={el}
                      allElements={elements}
                      isSingleSelected={isSelected && selectedIds.length === 1}
                      isDraggingElement={isCanvasDraggingElement}
                      hoveredHandleKey={hoveredHandleKey}
                      scaleCtx={scaleCtx}
                      customBlocks={customBlocks}
                      blockMetadata={blockMetadata}
                      connections={connections}
                      endpointSizeScale={endpointSizeScale}
                      zoom={zoom}
                      workspaceMode={workspaceMode}
                      defaultDimUnit={defaultDimUnit}
                    />
                  )}
                </g>
              );
            })}
          </g>

          {/* 互動輔助疊層（列印時自動隱藏；貼圖區不顯示多餘懸浮黃點，維持畫布純淨） */}
          <g id="layer-overlay" className="no-print">
            {/* 多選群組整組拖曳熱區（僅做透明命中偵測；虛線視覺外框由下方 GPU HTML 疊層繪製） */}
            {multiUnionBounds && (
              <g data-group-drag-zone="true">
                <rect
                  x={multiUnionBounds.minX - 8}
                  y={multiUnionBounds.minY - 8}
                  width={multiUnionBounds.maxX - multiUnionBounds.minX + 16}
                  height={multiUnionBounds.maxY - multiUnionBounds.minY + 16}
                  fill="transparent"
                  stroke="none"
                />
              </g>
            )}

            {/* 縮放 / 位移 / 旋轉 即時半透明幽靈預覽（Ghost Preview） */}
            {transformPreview &&
              selectedIds.length > 0 &&
              (() => {
                const selSet = new Set(selectedIds);
                const previewEls = elements.filter((el) => {
                  if (!selSet.has(el.id) || el.locked) return false;
                  const def = getDefById(el.defId, customBlocks);
                  return Boolean(def && !def.isFrame);
                });
                if (previewEls.length === 0) return null;
                const union = getUnionBounds(previewEls, scaleCtx, customBlocks, blockMetadata);
                if (!union) return null;
                const cx = (union.minX + union.maxX) / 2;
                const cy = (union.minY + union.maxY) / 2;
                const dx = transformPreview.dxPx ?? 0;
                const dy = transformPreview.dyPx ?? 0;
                const rotDeg = transformPreview.rotateDeg ?? 0;
                const canScale = areSelectedElementsScalableNonRed(
                  previewEls,
                  scaleCtx,
                  customBlocks,
                  workspaceMode === 'DRAW'
                );
                const scaleFactor =
                  canScale && transformPreview.scalePercent
                    ? clampElementScale(transformPreview.scalePercent / 100)
                    : 1;

                const hasMove = Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01;
                const hasRot = Math.abs(rotDeg) >= 0.01;
                const ghostTransform = `translate(${(cx + dx).toFixed(2)}, ${(cy + dy).toFixed(2)}) rotate(${rotDeg.toFixed(2)}) scale(${scaleFactor.toFixed(4)}, ${scaleFactor.toFixed(4)}) translate(${(-cx).toFixed(2)}, ${(-cy).toFixed(2)})`;
                const invZoom = 1 / Math.max(0.25, zoom);
                const guideLen = Math.max(
                  36 * invZoom,
                  Math.min(
                    96 * invZoom,
                    Math.hypot(union.maxX - union.minX, union.maxY - union.minY) * 0.45
                  )
                );
                const rotRad = (rotDeg * Math.PI) / 180;

                return (
                  <g className="pointer-events-none no-print" data-transform-ghost="true">
                    {/* 半透明幽靈圖形與虛線外框 */}
                    <g transform={ghostTransform} opacity={0.45}>
                      {previewEls.map((el) => {
                        const def = getDefById(el.defId, customBlocks);
                        if (!def) return null;
                        const rawSvgMarkup = getBlockSvgContent(
                          def,
                          el,
                          false,
                          scaleCtx,
                          blockMetadata
                        );
                        const svgMarkup =
                          !def.isFrame && Math.abs(scaleFactor - 1) >= 1e-6
                            ? applyStrokeWidthScaleCompensation(rawSvgMarkup, scaleFactor)
                            : rawSvgMarkup;
                        return (
                          <g
                            key={`ghost-${el.id}`}
                            transform={getElementTransformAttr(el)}
                            dangerouslySetInnerHTML={{ __html: svgMarkup }}
                          />
                        );
                      })}
                      <rect
                        x={union.minX}
                        y={union.minY}
                        width={Math.max(1, union.maxX - union.minX)}
                        height={Math.max(1, union.maxY - union.minY)}
                        fill="rgba(37, 99, 235, 0.06)"
                        stroke="#2563eb"
                        strokeWidth={1.3 * invZoom}
                        strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                      />
                    </g>

                    {/* 位移引導線（原中心點 → 預覽中心點） */}
                    {hasMove && (
                      <g>
                        <line
                          x1={cx}
                          y1={cy}
                          x2={cx + dx}
                          y2={cy + dy}
                          stroke="#2563eb"
                          strokeWidth={1.3 * invZoom}
                          strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
                        />
                        <circle cx={cx} cy={cy} r={3 * invZoom} fill="#2563eb" />
                        <circle
                          cx={cx + dx}
                          cy={cy + dy}
                          r={3.2 * invZoom}
                          fill="#ffffff"
                          stroke="#2563eb"
                          strokeWidth={1.4 * invZoom}
                        />
                      </g>
                    )}

                    {/* 旋轉軸心與角度參考引導線 */}
                    {hasRot && (
                      <g>
                        <line
                          x1={cx + dx}
                          y1={cy + dy}
                          x2={cx + dx + guideLen}
                          y2={cy + dy}
                          stroke="#94a3b8"
                          strokeWidth={1.1 * invZoom}
                          strokeDasharray={`${3 * invZoom} ${2 * invZoom}`}
                        />
                        <line
                          x1={cx + dx}
                          y1={cy + dy}
                          x2={cx + dx + guideLen * Math.cos(rotRad)}
                          y2={cy + dy + guideLen * Math.sin(rotRad)}
                          stroke="#7c3aed"
                          strokeWidth={1.4 * invZoom}
                          strokeDasharray={`${4 * invZoom} ${2.5 * invZoom}`}
                        />
                        <circle
                          cx={cx + dx}
                          cy={cy + dy}
                          r={3.6 * invZoom}
                          fill="#ffffff"
                          stroke="#7c3aed"
                          strokeWidth={1.5 * invZoom}
                        />
                      </g>
                    )}
                  </g>
                );
              })()}

            {/* 繪圖草稿預覽 */}
            {draftShape?.type === 'LINE' && (
              <g className="pointer-events-none">
                <line
                  x1={draftShape.x1}
                  y1={draftShape.y1}
                  x2={draftShape.x2}
                  y2={draftShape.y2}
                  stroke="#2563eb"
                  strokeWidth={2.4}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                />
                {renderLineDimTag(
                  { x: draftShape.x1, y: draftShape.y1 },
                  { x: draftShape.x2, y: draftShape.y2 }
                )}
              </g>
            )}
            {draftShape?.type === 'CURVE' && (() => {
              const p1 = { x: draftShape.x1, y: draftShape.y1 };
              const p2 = { x: draftShape.x2, y: draftShape.y2 };
              const ctrl = { x: draftShape.cx, y: draftShape.cy };
              const mid = evalQuadBezier(p1, ctrl, p2, 0.5);
              const arcPx = computeQuadBezierLength(p1, ctrl, p2, 24);
              const arcM = pxToMeters(arcPx, scaleCtx);
              return (
                <g className="pointer-events-none">
                  {draftShape.stage === 'CTRL' && (
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="#94a3b8"
                      strokeWidth={1}
                      strokeDasharray="4 3"
                      strokeOpacity={0.7}
                    />
                  )}
                  <path
                    d={`M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth={2.4}
                    strokeDasharray={draftShape.stage === 'END' ? '6 4' : undefined}
                    strokeLinecap="round"
                  />
                  <circle cx={p1.x} cy={p1.y} r={3} fill="#ffffff" stroke="#2563eb" strokeWidth={1.5} />
                  <circle cx={p2.x} cy={p2.y} r={3} fill="#ffffff" stroke="#2563eb" strokeWidth={1.5} />
                  {draftShape.stage === 'CTRL' && (
                    <>
                      <circle cx={mid.x} cy={mid.y} r={6.5} fill="#f59e0b" fillOpacity={0.22} />
                      <circle cx={mid.x} cy={mid.y} r={3.5} fill="#ffffff" stroke="#d97706" strokeWidth={1.6} />
                    </>
                  )}
                  {arcPx >= 8 && (() => {
                    const arcLabel = formatMetersWithUnit(arcM, defaultDimUnit);
                    const boxW = Math.max(60, arcLabel.length * 7.2 + 16);
                    return (
                      <g transform={`translate(${mid.x.toFixed(1)}, ${mid.y.toFixed(1)})`}>
                        <rect x={-boxW / 2} y={-24} width={boxW} height={18} rx={6} fill="#64748b" fillOpacity={0.24} />
                        <text x={0} y={-11.5} textAnchor="middle" fontSize={11} fontWeight={600} fill="#334155">
                          {arcLabel}
                        </text>
                      </g>
                    );
                  })()}
                </g>
              );
            })()}
            {draftShape?.type === 'FREEHAND' && (
              <polyline
                points={draftShape.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                fill="none"
                stroke="#2563eb"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none"
              />
            )}
            {draftShape?.type === 'POLYGON' && draftShape.r >= 2 && (() => {
              const sides = draftShape.sides === 0 ? 0 : draftShape.sides || 3;
              if (sides === 0) {
                if (typeof draftShape.rx === 'number' && typeof draftShape.ry === 'number') {
                  return (
                    <g className="pointer-events-none">
                      <ellipse
                        cx={draftShape.cx}
                        cy={draftShape.cy}
                        rx={draftShape.rx}
                        ry={draftShape.ry}
                        fill="#2563eb"
                        fillOpacity={0.08}
                        stroke="#2563eb"
                        strokeWidth={2}
                        strokeDasharray="5 3"
                      />
                      <circle cx={draftShape.cx} cy={draftShape.cy} r={2.6} fill="#2563eb" />
                    </g>
                  );
                }
                return (
                  <g className="pointer-events-none">
                    <circle
                      cx={draftShape.cx}
                      cy={draftShape.cy}
                      r={draftShape.r}
                      fill="#2563eb"
                      fillOpacity={0.08}
                      stroke="#2563eb"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                    <circle cx={draftShape.cx} cy={draftShape.cy} r={2.6} fill="#2563eb" />
                  </g>
                );
              }
              if (
                sides === 4 &&
                typeof draftShape.w === 'number' &&
                typeof draftShape.h === 'number'
              ) {
                return (
                  <g className="pointer-events-none">
                    <rect
                      x={draftShape.cx - draftShape.w / 2}
                      y={draftShape.cy - draftShape.h / 2}
                      width={draftShape.w}
                      height={draftShape.h}
                      fill="#2563eb"
                      fillOpacity={0.08}
                      stroke="#2563eb"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                    <circle cx={draftShape.cx} cy={draftShape.cy} r={2.6} fill="#2563eb" />
                  </g>
                );
              }
              const verts = getPolygonLocalVertices({
                defId: 'draw_polygon',
                sides,
                r: draftShape.r,
              });
              const pts = verts
                .map((v) => `${(draftShape.cx + v.x).toFixed(1)},${(draftShape.cy + v.y).toFixed(1)}`)
                .join(' ');
              return (
                <g className="pointer-events-none">
                  <circle
                    cx={draftShape.cx}
                    cy={draftShape.cy}
                    r={draftShape.r}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                    strokeOpacity={0.55}
                  />
                  <polygon
                    points={pts}
                    fill="#2563eb"
                    fillOpacity={0.08}
                    stroke="#2563eb"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    strokeLinejoin="round"
                  />
                  <circle cx={draftShape.cx} cy={draftShape.cy} r={2.6} fill="#2563eb" />
                </g>
              );
            })()}
            {draftShape?.type === 'RECT' && (
              <rect
                x={Math.min(draftShape.x1, draftShape.x2)}
                y={Math.min(draftShape.y1, draftShape.y2)}
                width={Math.abs(draftShape.x2 - draftShape.x1)}
                height={Math.abs(draftShape.y2 - draftShape.y1)}
                fill="#2563eb"
                fillOpacity={0.08}
                stroke="#2563eb"
                strokeWidth={1.8}
                strokeDasharray="5 3"
                className="pointer-events-none"
              />
            )}
            {draftShape?.type === 'CIRCLE' && (
              <circle
                cx={draftShape.x1}
                cy={draftShape.y1}
                r={Math.hypot(draftShape.x2 - draftShape.x1, draftShape.y2 - draftShape.y1)}
                fill="#2563eb"
                fillOpacity={0.08}
                stroke="#2563eb"
                strokeWidth={1.8}
                strokeDasharray="5 3"
                className="pointer-events-none"
              />
            )}

            {/* 拉線切割即時虛線輔助線與紅色交點圓點預覽 */}
            {cutPreview && (() => {
              const inv = 1 / Math.sqrt(Math.max(0.25, zoom));
              return (
                <g className="pointer-events-none">
                  <line
                    x1={cutPreview.startWorld.x}
                    y1={cutPreview.startWorld.y}
                    x2={cutPreview.endWorld.x}
                    y2={cutPreview.endWorld.y}
                    stroke="#dc2626"
                    strokeWidth={1.8 * inv}
                    strokeDasharray={`${6 * inv} ${4 * inv}`}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={cutPreview.startWorld.x}
                    cy={cutPreview.startWorld.y}
                    r={4.2 * inv}
                    fill="#dc2626"
                    stroke="#ffffff"
                    strokeWidth={1.5 * inv}
                  />
                  {cutPreview.intersections.map((hit, idx) => (
                    <g key={`cut_hit_${hit.elId}_${idx}`}>
                      <circle
                        cx={hit.x}
                        cy={hit.y}
                        r={9.5 * inv}
                        fill="#dc2626"
                        fillOpacity={0.26}
                      />
                      <circle
                        cx={hit.x}
                        cy={hit.y}
                        r={4.5 * inv}
                        fill="#dc2626"
                        stroke="#ffffff"
                        strokeWidth={1.5 * inv}
                      />
                    </g>
                  ))}
                </g>
              );
            })()}

            {/* 拉線切割工具：鄰近節點輔助亮點與綠色高亮磁吸定位標記 */}
            {workspaceMode === 'DRAW' &&
              activeTool === 'CUT' &&
              cutSnapState &&
              (() => {
                const inv = (1 / Math.max(0.25, zoom)) * endpointSizeScale;
                return (
                  <g className="pointer-events-none" data-cut-snap-overlay="true">
                    {cutSnapState.nearbyNodes.map((n, idx) => (
                      <NodeMarker
                        key={`cut_near_${n.elId}_${n.kind}_${idx}`}
                        node={n}
                        color="#10b981"
                        sizeScale={endpointSizeScale}
                      />
                    ))}
                    {cutSnapState.snapped && cutSnapState.kind === 'grid' && (
                      <GridSnapMarker
                        pt={cutSnapState.point}
                        zoom={zoom}
                        strong
                        sizeScale={endpointSizeScale}
                      />
                    )}
                    {cutSnapState.snapped && cutSnapState.kind !== 'grid' && (
                      <g
                        transform={`translate(${cutSnapState.point.x.toFixed(2)}, ${cutSnapState.point.y.toFixed(2)})`}
                      >
                        <circle
                          cx={0}
                          cy={0}
                          r={8.5 * inv}
                          fill={cutSnapState.kind === 'intersection' ? '#f97316' : '#10b981'}
                          fillOpacity={0.2}
                          stroke={cutSnapState.kind === 'intersection' ? '#ea580c' : '#10b981'}
                          strokeWidth={1.5 * inv}
                        />
                        {cutSnapState.kind === 'intersection' ? (
                          <>
                            <line
                              x1={-4.8 * inv}
                              y1={-4.8 * inv}
                              x2={4.8 * inv}
                              y2={4.8 * inv}
                              stroke="#ea580c"
                              strokeWidth={1.9 * inv}
                              strokeLinecap="round"
                            />
                            <line
                              x1={4.8 * inv}
                              y1={-4.8 * inv}
                              x2={-4.8 * inv}
                              y2={4.8 * inv}
                              stroke="#ea580c"
                              strokeWidth={1.9 * inv}
                              strokeLinecap="round"
                            />
                          </>
                        ) : (
                          <rect
                            x={-4.5 * inv}
                            y={-4.5 * inv}
                            width={9 * inv}
                            height={9 * inv}
                            rx={cutSnapState.kind === 'nearest' || cutSnapState.kind === 'endpoint' ? 4.5 * inv : 2 * inv}
                            fill="none"
                            stroke="#059669"
                            strokeWidth={1.8 * inv}
                          />
                        )}
                      </g>
                    )}
                  </g>
                );
              })()}

            {/* 選取狀態按住 Shift（尚未拖曳，或放開左鍵時 Shift 仍按住）：穿過選取外框幾何中心點的「十字細虛線」 */}
            {shiftCrosshairCenter &&
              (() => {
                const inv = 1 / Math.max(0.15, zoom);
                const span = 200000;
                return (
                  <g
                    className="no-print pointer-events-none"
                    pointerEvents="none"
                    style={{ pointerEvents: 'none' }}
                    data-shift-crosshair="true"
                  >
                    <line
                      x1={shiftCrosshairCenter.x - span}
                      y1={shiftCrosshairCenter.y}
                      x2={shiftCrosshairCenter.x + span}
                      y2={shiftCrosshairCenter.y}
                      pointerEvents="none"
                      stroke="#2563eb"
                      strokeOpacity={0.62}
                      strokeWidth={1.15 * inv}
                      strokeDasharray={`${5 * inv} ${4 * inv}`}
                    />
                    <line
                      x1={shiftCrosshairCenter.x}
                      y1={shiftCrosshairCenter.y - span}
                      x2={shiftCrosshairCenter.x}
                      y2={shiftCrosshairCenter.y + span}
                      pointerEvents="none"
                      stroke="#2563eb"
                      strokeOpacity={0.62}
                      strokeWidth={1.15 * inv}
                      strokeDasharray={`${5 * inv} ${4 * inv}`}
                    />
                    <circle
                      cx={shiftCrosshairCenter.x}
                      cy={shiftCrosshairCenter.y}
                      r={3.2 * inv}
                      pointerEvents="none"
                      fill="#2563eb"
                      fillOpacity={0.85}
                      stroke="#ffffff"
                      strokeWidth={1 * inv}
                    />
                  </g>
                );
              })()}

            {/* 滑鼠拖曳按住 Shift 正交鎖定：依位移主軸只保留通過物件中心點的「單軸細虛線」（放開 Shift 或結束拖曳即移除） */}
            {orthoDragGuide &&
              (() => {
                const inv = 1 / Math.max(0.15, zoom);
                const span = 200000;
                const { axis, anchorWorld } = orthoDragGuide;
                return (
                  <g
                    className="no-print pointer-events-none"
                    pointerEvents="none"
                    style={{ pointerEvents: 'none' }}
                    data-ortho-axis={axis}
                  >
                    <line
                      x1={axis === 'X' ? anchorWorld.x - span : anchorWorld.x}
                      y1={axis === 'Y' ? anchorWorld.y - span : anchorWorld.y}
                      x2={axis === 'X' ? anchorWorld.x + span : anchorWorld.x}
                      y2={axis === 'Y' ? anchorWorld.y + span : anchorWorld.y}
                      pointerEvents="none"
                      stroke="#2563eb"
                      strokeOpacity={0.82}
                      strokeWidth={1.3 * inv}
                      strokeDasharray={`${5 * inv} ${4 * inv}`}
                    />
                    <circle
                      cx={anchorWorld.x}
                      cy={anchorWorld.y}
                      r={3.2 * inv}
                      pointerEvents="none"
                      fill="#2563eb"
                      fillOpacity={0.9}
                      stroke="#ffffff"
                      strokeWidth={1 * inv}
                    />
                  </g>
                );
              })()}

            {/* 矩形雙向框選（左→右：藍框實線完全包覆；右→左：綠框虛線碰到即選） */}
            {marqueeRect &&
              (() => {
                const inv = 1 / Math.max(0.15, zoom);
                const w = Math.max(0.5, marqueeRect.maxX - marqueeRect.minX);
                const h = Math.max(0.5, marqueeRect.maxY - marqueeRect.minY);
                const isWindow = marqueeRect.mode === 'WINDOW';
                return (
                  <rect
                    x={marqueeRect.minX}
                    y={marqueeRect.minY}
                    width={w}
                    height={h}
                    fill={isWindow ? 'rgba(37, 99, 235, 0.12)' : 'rgba(22, 163, 74, 0.12)'}
                    stroke={isWindow ? '#2563eb' : '#16a34a'}
                    strokeWidth={1.6 * inv}
                    strokeDasharray={isWindow ? undefined : `${6 * inv} ${4 * inv}`}
                    className="no-print pointer-events-none"
                    pointerEvents="none"
                  />
                );
              })()}

            {/* 不規則套索框選（Freehand Lasso）：半透明淡藍填充＋藍色虛線軌跡＋自動閉合預覽虛線 */}
            {lassoPoints &&
              lassoPoints.length >= 2 &&
              (() => {
                const inv = 1 / Math.max(0.15, zoom);
                const ptsStr = lassoPoints
                  .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
                  .join(' ');
                const first = lassoPoints[0];
                const last = lassoPoints[lassoPoints.length - 1];
                return (
                  <g className="no-print pointer-events-none" pointerEvents="none">
                    {lassoPoints.length >= 3 && (
                      <polygon
                        points={ptsStr}
                        fill="rgba(37, 99, 235, 0.12)"
                        stroke="none"
                      />
                    )}
                    <polyline
                      points={ptsStr}
                      fill="none"
                      stroke="#2563eb"
                      strokeWidth={1.8 * inv}
                      strokeDasharray={`${6 * inv} ${4 * inv}`}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {lassoPoints.length >= 3 && (
                      <line
                        x1={last.x}
                        y1={last.y}
                        x2={first.x}
                        y2={first.y}
                        stroke="#2563eb"
                        strokeOpacity={0.45}
                        strokeWidth={1.4 * inv}
                        strokeDasharray={`${4 * inv} ${4 * inv}`}
                        strokeLinecap="round"
                      />
                    )}
                  </g>
                );
              })()}

            {/* 懸停最近節點提示（端點圓圈 / 中點三角） */}
            {hoverNode && <NodeMarker node={hoverNode} color="#10b981" sizeScale={endpointSizeScale} />}

            {/* 拖曳時周圍亮起的靜止節點（端點圓圈 / 中點三角） */}
            {nearbyNodes.map((n, idx) => (
              <NodeMarker
                key={`t_${n.elId}_${n.kind}_${idx}`}
                node={n}
                color="#10b981"
                sizeScale={endpointSizeScale}
              />
            ))}

            {/* 框選／移動物件自身靠近他物時亮起的端點與中點 */}
            {movingSnapNodes.map((n, idx) => (
              <NodeMarker
                key={`m_${n.elId}_${n.kind}_${idx}`}
                node={n}
                color="#f59e0b"
                sizeScale={endpointSizeScale}
              />
            ))}

            {/* 網格點磁性吸附標記（僅於開啟網格且進入吸附半徑時顯示） */}
            {showGrid && gridSnapPoint && (
              <GridSnapMarker
                pt={gridSnapPoint}
                zoom={zoom}
                strong={gridSnapPoint.strong}
                sizeScale={endpointSizeScale}
              />
            )}

            {/* 強力磁性吸附命中節點（自製接續點使用醒目綠色高亮圓圈） */}
            {activeSnapNode && (
              <NodeMarker
                node={activeSnapNode}
                color={
                  activeSnapNode.onLine
                    ? '#ea580c'
                    : activeSnapNode.kind === 'connection'
                      ? '#10b981'
                      : '#2563eb'
                }
                strong
                sizeScale={endpointSizeScale}
              />
            )}

            {/* Shift 點拉臨時測量工具高對比虛線與端點標記（放開即清除、無 Undo） */}
            {measureDraft && (() => {
              const inv = 1 / Math.max(0.25, zoom);
              const rEp = 3.6 * inv * endpointSizeScale;
              return (
                <g className="no-print pointer-events-none">
                  <line
                    x1={measureDraft.x1}
                    y1={measureDraft.y1}
                    x2={measureDraft.x2}
                    y2={measureDraft.y2}
                    stroke="#ffffff"
                    strokeWidth={3.8 * inv}
                    strokeOpacity={0.85}
                    strokeLinecap="round"
                  />
                  <line
                    x1={measureDraft.x1}
                    y1={measureDraft.y1}
                    x2={measureDraft.x2}
                    y2={measureDraft.y2}
                    stroke="#ea580c"
                    strokeWidth={2 * inv}
                    strokeDasharray={`${6 * inv} ${4 * inv}`}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={measureDraft.x1}
                    cy={measureDraft.y1}
                    r={rEp}
                    fill="#ffffff"
                    stroke="#ea580c"
                    strokeWidth={1.6 * inv}
                  />
                  <circle
                    cx={measureDraft.x2}
                    cy={measureDraft.y2}
                    r={rEp}
                    fill="#ffffff"
                    stroke="#ea580c"
                    strokeWidth={1.6 * inv}
                  />
                </g>
              );
            })()}
          </g>
        </g>
      </svg>

      {/* 已選取單一物件與多選群組虛線框（獨立 GPU 合成 HTML 圖層，移動時零殘影） */}
      {selectedBoxOverlays.map((box) => (
        <div
          key={box.id}
          aria-hidden="true"
          style={{
            transform: `translate3d(${box.left.toFixed(1)}px, ${box.top.toFixed(1)}px, 0) rotate(${box.angle.toFixed(2)}deg)`,
            width: `${Math.max(0, box.width).toFixed(1)}px`,
            height: `${Math.max(0, box.height).toFixed(1)}px`,
            pointerEvents: 'none',
          }}
          className={`no-print pointer-events-none absolute left-0 top-0 z-10 rounded will-change-transform border-[1.5px] border-dashed ${
            box.locked
              ? 'border-slate-900 bg-slate-900/[0.05]'
              : 'border-blue-600 bg-blue-600/[0.05]'
          }`}
        />
      ))}

      {multiUnionOverlay && (
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(${multiUnionOverlay.left.toFixed(1)}px, ${multiUnionOverlay.top.toFixed(1)}px, 0) rotate(${canvasAngle.toFixed(2)}deg)`,
            width: `${Math.max(0, multiUnionOverlay.width).toFixed(1)}px`,
            height: `${Math.max(0, multiUnionOverlay.height).toFixed(1)}px`,
            pointerEvents: 'none',
          }}
          className="no-print pointer-events-none absolute left-0 top-0 z-10 rounded will-change-transform border-[1.5px] border-dashed border-blue-600 bg-blue-600/[0.04]"
        />
      )}

      {/* 滑鼠拖曳物件按住 Shift 正交鎖定：游標旁精簡浮動即時距離標籤（略微偏移避免遮擋導引線與物件） */}
      {orthoDragGuide &&
        (() => {
          const cw = containerRef.current?.clientWidth || 800;
          const ch = containerRef.current?.clientHeight || 600;
          const left = Math.max(8, Math.min(cw - 120, orthoDragGuide.cursorScreen.x + 18));
          const top = Math.max(8, Math.min(ch - 32, orthoDragGuide.cursorScreen.y - 34));
          return (
            <div
              id="ortho-drag-distance-badge"
              aria-hidden="true"
              style={{
                transform: `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`,
                pointerEvents: 'none',
              }}
              className="no-print pointer-events-none absolute left-0 top-0 z-30 px-2 py-0.5 rounded-md bg-slate-900/90 text-white text-[11px] font-mono font-semibold tracking-tight shadow-md border border-blue-400/50 whitespace-nowrap will-change-transform"
            >
              {orthoDragGuide.distanceText}
            </div>
          );
        })()}

      {/* 滑鼠滾輪縮放非「紅・新設」物件時，於滑鼠游標右下方 +16px 顯示即時整數百分比 HUD（視窗邊緣自動翻轉、最高層級、停止 0.8s 自動隱藏） */}
      {wheelScaleHud &&
        selectedIds.length > 0 &&
        (() => {
          const badgeW = 58;
          const badgeH = 26;
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
          const left =
            wheelScaleHud.clientX + 16 + badgeW > vw - 8
              ? Math.max(8, wheelScaleHud.clientX - badgeW - 12)
              : Math.max(8, wheelScaleHud.clientX + 16);
          const top =
            wheelScaleHud.clientY + 16 + badgeH > vh - 8
              ? Math.max(8, wheelScaleHud.clientY - badgeH - 12)
              : Math.max(8, wheelScaleHud.clientY + 16);
          return (
            <div
              id="wheel-scale-hud-badge"
              aria-hidden="true"
              style={{
                transform: `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`,
                zIndex: 9999,
                pointerEvents: 'none',
              }}
              className="no-print pointer-events-none fixed left-0 top-0 px-2 py-0.5 rounded-full bg-slate-900/80 text-white text-[12px] font-mono font-semibold shadow-sm whitespace-nowrap will-change-transform"
            >
              {wheelScaleHud.percent}%
            </div>
          );
        })()}

      {/* 拖曳繪製圓形／橢圓／三角形／正方形／長方形時，於游標右下方 +16px 顯示即時尺寸 HUD（視窗邊緣自動翻轉、放開或 Esc 消失） */}
      {polyDrawHud &&
        (() => {
          const badgeW = Math.max(96, polyDrawHud.text.length * 8.5 + 24);
          const badgeH = 26;
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
          const left =
            polyDrawHud.clientX + 16 + badgeW > vw - 8
              ? Math.max(8, polyDrawHud.clientX - badgeW - 12)
              : Math.max(8, polyDrawHud.clientX + 16);
          const top =
            polyDrawHud.clientY + 16 + badgeH > vh - 8
              ? Math.max(8, polyDrawHud.clientY - badgeH - 12)
              : Math.max(8, polyDrawHud.clientY + 16);
          return (
            <div
              id="poly-draw-dim-hud-badge"
              aria-hidden="true"
              style={{
                transform: `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`,
                zIndex: 9999,
                pointerEvents: 'none',
              }}
              className="no-print pointer-events-none fixed left-0 top-0 px-2.5 py-0.5 rounded-full bg-slate-900/80 text-white text-[12px] font-mono font-semibold shadow-sm whitespace-nowrap will-change-transform"
            >
              {polyDrawHud.text}
            </div>
          );
        })()}

      {/* Shift 點拉臨時測量工具：於游標右下方 +16px 即時顯示實際距離（依快速尺寸預設單位顯示，放開滑鼠或 Shift 立即消失） */}
      {measureDraft &&
        (() => {
          const distPx = Math.hypot(measureDraft.x2 - measureDraft.x1, measureDraft.y2 - measureDraft.y1);
          const text = formatPxWithUnit(distPx, defaultDimUnit, scaleCtx);
          const badgeW = Math.max(76, text.length * 8.2 + 24);
          const badgeH = 26;
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
          const left =
            measureDraft.clientX + 16 + badgeW > vw - 8
              ? Math.max(8, measureDraft.clientX - badgeW - 12)
              : Math.max(8, measureDraft.clientX + 16);
          const top =
            measureDraft.clientY + 16 + badgeH > vh - 8
              ? Math.max(8, measureDraft.clientY - badgeH - 12)
              : Math.max(8, measureDraft.clientY + 16);
          return (
            <div
              id="shift-measure-hud-badge"
              aria-hidden="true"
              style={{
                transform: `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`,
                zIndex: 9999,
                pointerEvents: 'none',
              }}
              className="no-print pointer-events-none fixed left-0 top-0 px-2.5 py-0.5 rounded-full bg-orange-600/95 text-white text-[12px] font-mono font-semibold shadow-md whitespace-nowrap will-change-transform"
            >
              {text}
            </div>
          );
        })()}

      {/* 相對位移「小紅點範圍橡皮擦」游標（獨立 GPU 合成 HTML 圖層，不跳到手指正下方、零遮擋） */}
      {workspaceMode === 'DRAW' &&
        activeTool === 'ERASER' &&
        (() => {
          const c = containerRef.current;
          const fallbackPt = c ? { x: c.clientWidth / 2, y: c.clientHeight / 2 } : null;
          const centerPt =
            isAdjustingEraserSize && (!eraserCursor || eraserCursor.y < 84)
              ? fallbackPt || eraserCursor
              : eraserCursor || fallbackPt;
          if (!centerPt) return null;
          const r = eraserSize / 2;
          return (
            <div
              id="eraser-circle-overlay"
              aria-hidden="true"
              style={{
                transform: `translate3d(${(centerPt.x - r).toFixed(1)}px, ${(centerPt.y - r).toFixed(1)}px, 0)`,
                width: `${eraserSize}px`,
                height: `${eraserSize}px`,
              }}
              className={`no-print pointer-events-none absolute left-0 top-0 z-20 rounded-full will-change-transform flex items-center justify-center ${
                isErasingActive
                  ? 'border-2 border-solid border-rose-600 bg-rose-500/18 shadow-[0_0_0_1.5px_rgba(255,255,255,0.95)]'
                  : 'border-[1.8px] border-dashed border-rose-500 bg-rose-500/[0.08] shadow-[0_0_0_1.5px_rgba(255,255,255,0.9)]'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-rose-600 ring-2 ring-white shadow-sm" />
            </div>
          );
        })()}

      {/* 封閉區域填色工具上方快速預設列（顏色快選色票＋三款填充樣式圖示按鈕＋排線間距快選） */}
      {workspaceMode === 'DRAW' && activeTool === 'FILL' && (
        <div
          id="fill-region-bar"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="no-print absolute top-2.5 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-2 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-lg shadow-slate-900/10 px-3 py-1.5 text-xs max-w-[95vw]"
        >
          {/* 顏色快選列 */}
          <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label="填色顏色快選">
            <span className="hidden sm:inline text-[11px] font-semibold text-slate-500">顏色</span>
            <div className="flex items-center gap-1">
              {ELEMENT_COLOR_PRESETS.map((sw) => {
                const isSelected = drawColor.toLowerCase() === sw.hex.toLowerCase();
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => setDrawColor(sw.hex)}
                    data-tooltip={`填色：${sw.label}`}
                    aria-label={`填色：${sw.label}`}
                    aria-pressed={isSelected}
                    style={{ backgroundColor: sw.hex }}
                    className={`w-4.5 h-4.5 rounded-full transition shrink-0 ${
                      isSelected
                        ? 'ring-2 ring-offset-1 ring-slate-800 scale-110'
                        : 'border border-black/15 opacity-85 hover:opacity-100 hover:scale-105'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <span className="w-px h-5 bg-slate-200 shrink-0" />

          {/* 填充樣式三個圖示按鈕（純色 / 45°斜線 / 交叉網格） */}
          <div className="flex items-center gap-1 shrink-0" role="group" aria-label="填充樣式">
            <span className="hidden sm:inline text-[11px] font-semibold text-slate-500 mr-0.5">
              填充樣式
            </span>
            <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-xl">
              {FILL_PATTERN_OPTIONS.map((opt) => {
                const active = defaultFillPattern === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDefaultFillPattern(opt.id)}
                    data-tooltip={opt.title}
                    aria-label={opt.label}
                    aria-pressed={active}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition ${
                      active
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    <FillPatternIcon
                      pattern={opt.id}
                      color={active ? '#ffffff' : drawColor}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 排線間距快選（僅 45°斜線 或 交叉網格 時顯示） */}
          {defaultFillPattern !== 'solid' && (
            <>
              <span className="w-px h-5 bg-slate-200 shrink-0 hidden md:inline-block" />
              <div className="flex items-center gap-1 shrink-0" role="group" aria-label="排線間距快選">
                <span className="hidden md:inline text-[11px] font-semibold text-slate-500">間距</span>
                <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg">
                  {FILL_SPACING_PRESETS.map((preset) => {
                    const active = Math.abs(defaultFillSpacing - preset.spacing) < 0.5;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDefaultFillSpacing(preset.spacing)}
                        data-tooltip={`排線間距：${preset.label} (${preset.spacing}px)`}
                        aria-label={`排線間距 ${preset.label}`}
                        aria-pressed={active}
                        className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold transition ${
                          active
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:bg-white hover:text-slate-900'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <span className="hidden lg:inline text-[10px] font-mono text-slate-400 shrink-0">
            透明度 {Math.round(defaultFillOpacity * 100)}%
          </span>
        </div>
      )}

      {/* 橡皮擦範圍大小與相對位移提示列（選取橡皮擦時自動浮出，切換他工具自動隱藏） */}
      {workspaceMode === 'DRAW' && activeTool === 'ERASER' && (
        <div
          id="eraser-size-bar"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="no-print absolute top-2.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-lg shadow-slate-900/10 px-2.5 py-1.5 text-xs max-w-[94vw]"
        >
          <span className="flex items-center gap-1.5 shrink-0 font-semibold text-slate-700">
            <span className="w-5 h-5 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center">
              <span className="w-2 h-2 rounded-full bg-rose-600" />
            </span>
            <span className="hidden sm:inline text-[11px]">滑動畫布任意處移紅點</span>
          </span>

          <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg shrink-0">
            {ERASER_SIZE_PRESETS.map((preset) => {
              const isPresetActive = Math.abs(eraserSize - preset.size) <= 2;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setEraserSize(preset.size)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition ${
                    isPresetActive
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <input
            type="range"
            min={ERASER_MIN_SIZE}
            max={ERASER_MAX_SIZE}
            step={2}
            value={eraserSize}
            aria-label="調整橡皮擦圓圈大小"
            onPointerDown={() => setIsAdjustingEraserSize(true)}
            onPointerUp={() => setIsAdjustingEraserSize(false)}
            onPointerCancel={() => setIsAdjustingEraserSize(false)}
            onBlur={() => setIsAdjustingEraserSize(false)}
            onChange={(e) => setEraserSize(Number(e.target.value))}
            className="w-20 sm:w-28 accent-rose-600 h-1.5"
          />

          <span className="w-9 text-right font-mono font-bold text-[11px] text-slate-700 shrink-0">
            {eraserSize}px
          </span>
        </div>
      )}

      {/* 拉線切割工具十字紅點游標（mobile+touch 自動上移 45px 防指腹遮擋；desktop 緊跟滑鼠 0px 偏移；吸附時亮起綠色定位框） */}
      {workspaceMode === 'DRAW' &&
        activeTool === 'CUT' &&
        cutCursor &&
        (() => {
          const pt = cutSnapState?.snappedScreen || cutCursor;
          const isSnapped = Boolean(cutSnapState?.snapped);
          return (
            <div
              id="cut-cursor-overlay"
              data-cut-snapped={isSnapped ? cutSnapState?.kind || 'true' : 'false'}
              aria-hidden="true"
              style={{
                transform: `translate3d(${(pt.x - 16).toFixed(1)}px, ${(pt.y - 16).toFixed(1)}px, 0)`,
              }}
              className={`no-print pointer-events-none absolute left-0 top-0 z-20 w-8 h-8 flex items-center justify-center will-change-transform ${
                isDraggingCutCursor ? 'scale-105' : ''
              }`}
            >
              {isSnapped && (
                <span
                  className={`absolute w-6 h-6 border-2 border-emerald-500 bg-emerald-400/18 shadow-[0_0_0_1.5px_rgba(255,255,255,0.95),0_0_10px_rgba(16,185,129,0.55)] ${
                    cutSnapState?.kind === 'nearest' ? 'rounded-full' : 'rounded-md'
                  }`}
                />
              )}
              <span
                className={`absolute w-7 h-[1.5px] shadow-[0_0_2px_#fff] ${
                  isSnapped ? 'bg-emerald-600/90' : 'bg-rose-600/85'
                }`}
              />
              <span
                className={`absolute h-7 w-[1.5px] shadow-[0_0_2px_#fff] ${
                  isSnapped ? 'bg-emerald-600/90' : 'bg-rose-600/85'
                }`}
              />
              <span
                className={`w-2.5 h-2.5 rounded-full ring-2 ring-white shadow-sm ${
                  isSnapped ? 'bg-emerald-500' : 'bg-rose-600'
                }`}
              />
            </div>
          );
        })()}

      {/* 拉線切割工具極簡狀態膠囊（單筆按住拖曳、放開即切，零確認按鈕干擾） */}
      {workspaceMode === 'DRAW' && activeTool === 'CUT' && (
        <div
          id="cut-tool-bar"
          className={`no-print pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-white/95 backdrop-blur-md border rounded-2xl shadow-lg shadow-slate-900/10 px-3 py-1.5 text-xs max-w-[94vw] transition-colors ${
            cutSnapState?.snapped ? 'border-emerald-300/95' : 'border-rose-200/90'
          }`}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              cutSnapState?.snapped ? 'bg-emerald-500' : 'bg-rose-600 animate-pulse'
            }`}
          />
          {cutSnapState?.snapped && (
            <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold text-[11px] shrink-0">
              磁吸：{cutSnapState.label}
            </span>
          )}
          {!cutStartWorld ? (
            <span className="font-semibold text-slate-700 truncate">
              按住起點拖曳，放開即自動切割
            </span>
          ) : (
            <span className="font-semibold text-slate-700 truncate">
              放開即自動切割
              <span className="ml-1.5 font-mono text-rose-600 font-bold">
                ({cutPreview?.intersections.length ?? 0} 處交點)
              </span>
            </span>
          )}
        </div>
      )}

      {/* 浮動功能列（由父層傳入渲染，避免版面跳動；原地或長按輸入文字期間暫時隱藏避免干擾） */}
      {!inlineTextEdit && !floatingTextEdit && children}

      {/* 畫布原地文字輸入框（點畫布新增或快點 2 下既有文字即出現；完整支援中文輸入法與 iPhone 鍵盤） */}
      {inlineTextOverlay && inlineTextEdit && (
        <div
          className="no-print absolute z-40 flex items-center gap-1 rounded-lg border-[1.5px] border-blue-500 bg-white/95 backdrop-blur-xs shadow-lg shadow-blue-900/10 px-1.5 py-0.5"
          style={{
            left: `${inlineTextOverlay.left.toFixed(1)}px`,
            top: `${inlineTextOverlay.top.toFixed(1)}px`,
            transform: 'translate(-50%, -50%)',
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {(() => {
            const inlineLines = inlineTextEdit.value.split('\n');
            const longestLineLen = Math.max(...inlineLines.map((l) => l.length), 1);
            const inlineRows = Math.min(6, Math.max(1, inlineLines.length));
            return (
              <textarea
                ref={inlineTextInputRef}
                rows={inlineRows}
                value={inlineTextEdit.value}
                placeholder="輸入文字（Enter 換行）…"
                aria-label="畫布文字輸入"
                style={{
                  color: inlineTextEdit.color,
                  fontFamily: resolveTextFontFamily(inlineTextEdit.fontFamily),
                  fontWeight: inlineTextEdit.fontWeight || 600,
                  textAlign: inlineTextEdit.textAlign || 'center',
                  fontSize: `${Math.max(16, Math.min(28, Math.round(inlineTextEdit.fontSize * zoom)))}px`,
                  width: `${Math.max(112, Math.min(280, (longestLineLen + 3) * 15))}px`,
                }}
                onCompositionStart={() => {
                  inlineTextComposingRef.current = true;
                }}
                onCompositionEnd={() => {
                  inlineTextComposingRef.current = false;
                }}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setInlineTextEdit((prev) => (prev ? { ...prev, value: nextVal } : null));
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (
                    inlineTextComposingRef.current ||
                    e.nativeEvent.isComposing ||
                    e.keyCode === 229
                  ) {
                    return;
                  }
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    commitInlineTextEdit(e.currentTarget.value);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelInlineTextEdit();
                  }
                }}
                onBlur={(e) => {
                  commitInlineTextEdit(e.currentTarget.value);
                }}
                className="bg-transparent leading-snug resize-none focus:outline-none placeholder:text-slate-400 placeholder:font-normal"
              />
            );
          })()}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              commitInlineTextEdit();
            }}
            aria-label="完成文字輸入"
            title="完成 (Ctrl+Enter 或點擊框外)"
            className="w-6 h-6 rounded-md bg-blue-600 text-white hover:bg-blue-700 flex items-center justify-center text-xs font-bold shrink-0 transition"
          >
            ✓
          </button>
        </div>
      )}

      {/* 長按文字快速編輯浮動框（固定於畫布可視安全區中上方，避開手機虛擬鍵盤與底部圖塊列） */}
      {floatingTextEdit && (
        <div
          role="dialog"
          aria-label={floatingTextEdit.title}
          className="no-print absolute top-3 left-1/2 -translate-x-1/2 z-50 w-[min(calc(100%-24px),400px)] rounded-2xl border border-blue-500/80 bg-white/95 backdrop-blur-md shadow-xl shadow-slate-900/15 p-3"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-700 tracking-wide">
              {floatingTextEdit.title}
            </span>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                commitFloatingTextEdit();
              }}
              className="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 active:scale-95 transition shrink-0"
            >
              完成
            </button>
          </div>
          <textarea
            ref={floatingTextInputRef}
            value={floatingTextEdit.value}
            rows={Math.min(6, Math.max(2, floatingTextEdit.value.split('\n').length))}
            placeholder="輸入文字（Enter 換行）…"
            aria-label={floatingTextEdit.title}
            style={{ fontSize: '16px' }}
            onCompositionStart={() => {
              floatingTextComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              floatingTextComposingRef.current = false;
            }}
            onChange={(e) => {
              handleFloatingTextChange(e.target.value);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (
                floatingTextComposingRef.current ||
                e.nativeEvent.isComposing ||
                e.keyCode === 229
              ) {
                return;
              }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                commitFloatingTextEdit(e.currentTarget.value);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelFloatingTextEdit();
              }
            }}
            onBlur={(e) => {
              commitFloatingTextEdit(e.currentTarget.value);
            }}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-slate-900 font-semibold leading-snug resize-none focus:outline-none focus:border-blue-500 focus:bg-white placeholder:text-slate-400 placeholder:font-normal"
          />
        </div>
      )}

      {/* 左下角即時互動 HUD（繪圖欄展開時自動右移避讓） */}
      {hudText && (
        <div
          className={`no-print absolute bottom-3 px-2.5 py-1 rounded-lg bg-slate-900/85 text-white text-xs font-mono shadow-md pointer-events-none z-20 transition-[left] duration-200 ${
            workspaceMode === 'DRAW' && drawToolbarOpen ? 'left-14' : 'left-3'
          }`}
        >
          {hudText}
        </div>
      )}
    </section>
  );
});

interface SingleOverlayProps {
  el: CanvasElement;
  allElements?: CanvasElement[];
  isSingleSelected: boolean;
  isDraggingElement?: boolean;
  hoveredHandleKey: string | null;
  scaleCtx: { scaleCm: number; scaleM: number };
  customBlocks: ReturnType<typeof useLibraryStore.getState>['customBlocks'];
  blockMetadata: Record<string, BlockAttributesConfig>;
  connections: BlockConnectionEdge[];
  endpointSizeScale?: number;
  zoom?: number;
  workspaceMode?: string;
  defaultDimUnit?: DimensionUnit;
}

function getEndpointVisualMetrics(lineWidth: number, endpointScale = 1, zoom = 1) {
  // 端點視覺半徑放大 2 倍（2x），透明觸控感應半徑至少達螢幕 48px 直徑（>= 視覺直徑 2.8 倍）
  const safeW = Math.max(1.2, lineWidth);
  const scale = Math.max(1.0, Math.min(2.5, endpointScale));
  const strokeWidth = Math.max(1.0, Number((safeW * 0.45 * scale).toFixed(2)));
  const radius = Math.max(1.6, Number(((safeW - (safeW * 0.36) / 2) * scale * 2).toFixed(2)));
  const hitRadius = Math.max(24 / Math.max(0.4, zoom), Number((radius * 2.8).toFixed(2)));
  return { radius, strokeWidth, hitRadius };
}

function getPipeLineWidth(defId: string, strokeWidth?: number): number {
  if (strokeWidth && strokeWidth > 0) return strokeWidth;
  if (defId.startsWith('cip_')) return 2.6;
  if (defId.includes('main')) return 2.4;
  if (defId.startsWith('gip_')) return 2.1;
  return 2.2;
}

function SingleElementOverlay({
  el,
  allElements,
  isSingleSelected,
  isDraggingElement = false,
  hoveredHandleKey,
  scaleCtx,
  customBlocks,
  blockMetadata,
  connections,
  endpointSizeScale = 1.5,
  zoom = 1,
  workspaceMode,
  defaultDimUnit = 'mm',
}: SingleOverlayProps) {
  const def = getDefById(el.defId, customBlocks);
  if (!def) return null;
  const canRotateEndpoint = !el.rotationLocked;
  const canStretchEndpoint = Boolean(el.stretchUnlocked);
  const showInteractiveEndpoints =
    isSingleSelected && !isDraggingElement && !el.locked && (canRotateEndpoint || canStretchEndpoint);

  // 封閉區域填色面：僅顯示細虛線選取輪廓，不額外添加永久邊框線
  if (el.defId === 'draw_fill_region') {
    const d = buildFillContoursPathD(el.fillContours);
    return (
      <g className="no-print pointer-events-none" transform={getElementTransformAttr(el)}>
        <path
          d={d}
          fill="none"
          stroke={el.locked ? '#0f172a' : '#2563eb'}
          strokeWidth={1.5}
          strokeDasharray="5 3"
          vectorEffect="non-scaling-stroke"
        />
      </g>
    );
  }

  // 獨立直線：僅顯示高亮與端點伸縮／旋轉手把
  if (el.defId === 'draw_line') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const lineW = el.strokeWidth || 2.2;
    const ep = getEndpointVisualMetrics(lineW, endpointSizeScale, zoom);
    const h1 = hoveredHandleKey === 'line-1';
    const h2 = hoveredHandleKey === 'line-2';
    return (
      <g className="no-print">
        <line
          x1={p1.x}
          y1={p1.y}
          x2={p2.x}
          y2={p2.y}
          stroke={el.locked ? '#0f172a' : '#2563eb'}
          strokeWidth={Math.max(3.6, lineW * 2)}
          strokeOpacity={0.22}
          strokeLinecap="round"
          className="pointer-events-none"
        />
        {showInteractiveEndpoints && (
          <>
            <circle
              cx={p1.x}
              cy={p1.y}
              r={ep.hitRadius}
              fill="transparent"
              data-line-resize-side="1"
            />
            {h1 && (
              <circle
                cx={p1.x}
                cy={p1.y}
                r={ep.radius + 4}
                fill="#2563eb"
                fillOpacity={0.26}
                className="pointer-events-none"
              />
            )}
            <circle
              cx={p1.x}
              cy={p1.y}
              r={h1 ? ep.radius + 1.1 : ep.radius}
              fill={h1 ? '#dbeafe' : '#ffffff'}
              stroke="#2563eb"
              strokeWidth={h1 ? ep.strokeWidth * 1.35 : ep.strokeWidth}
              className="pointer-events-none"
            />
            <circle
              cx={p2.x}
              cy={p2.y}
              r={ep.hitRadius}
              fill="transparent"
              data-line-resize-side="2"
            />
            {h2 && (
              <circle
                cx={p2.x}
                cy={p2.y}
                r={ep.radius + 4}
                fill="#2563eb"
                fillOpacity={0.26}
                className="pointer-events-none"
              />
            )}
            <circle
              cx={p2.x}
              cy={p2.y}
              r={h2 ? ep.radius + 1.1 : ep.radius}
              fill={h2 ? '#dbeafe' : '#ffffff'}
              stroke="#2563eb"
              strokeWidth={h2 ? ep.strokeWidth * 1.35 : ep.strokeWidth}
              className="pointer-events-none"
            />
          </>
        )}
      </g>
    );
  }

  // 獨立曲線：顯示柔和路徑高亮、虛線輔助弦線與 3 個拖曳手把（起點、終點、橘黃曲線中點彎度控制點；懸停醒目發光，不變更鼠標圖樣）
  if (el.defId === 'draw_curve') {
    const { p1, p2, ctrl, mid } = getDrawCurveMetrics(el);
    const lineW = el.strokeWidth || 2.2;
    const ep = getEndpointVisualMetrics(lineW, endpointSizeScale, zoom);
    const midR = Math.max(ep.radius + 0.6, 2.8);
    const h1 = hoveredHandleKey === 'curve-1';
    const h2 = hoveredHandleKey === 'curve-2';
    const hc = hoveredHandleKey === 'curve-ctrl';
    const dPath = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    return (
      <g className="no-print">
        <path
          d={dPath}
          fill="none"
          stroke={el.locked ? '#0f172a' : '#2563eb'}
          strokeWidth={Math.max(3.8, lineW * 2.1)}
          strokeOpacity={0.22}
          strokeLinecap="round"
          className="pointer-events-none"
        />
        {showInteractiveEndpoints && (
          <>
            <line
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke="#94a3b8"
              strokeWidth={0.9}
              strokeDasharray="4 3"
              strokeOpacity={0.55}
              className="pointer-events-none"
            />
            {/* 起點手把 */}
            <circle
              cx={p1.x}
              cy={p1.y}
              r={ep.hitRadius}
              fill="transparent"
              data-curve-handle="1"
            />
            {h1 && (
              <circle
                cx={p1.x}
                cy={p1.y}
                r={ep.radius + 4}
                fill="#2563eb"
                fillOpacity={0.26}
                className="pointer-events-none"
              />
            )}
            <circle
              cx={p1.x}
              cy={p1.y}
              r={h1 ? ep.radius + 1.1 : ep.radius}
              fill={h1 ? '#dbeafe' : '#ffffff'}
              stroke="#2563eb"
              strokeWidth={h1 ? ep.strokeWidth * 1.35 : ep.strokeWidth}
              className="pointer-events-none"
            />

            {/* 終點手把 */}
            <circle
              cx={p2.x}
              cy={p2.y}
              r={ep.hitRadius}
              fill="transparent"
              data-curve-handle="2"
            />
            {h2 && (
              <circle
                cx={p2.x}
                cy={p2.y}
                r={ep.radius + 4}
                fill="#2563eb"
                fillOpacity={0.26}
                className="pointer-events-none"
              />
            )}
            <circle
              cx={p2.x}
              cy={p2.y}
              r={h2 ? ep.radius + 1.1 : ep.radius}
              fill={h2 ? '#dbeafe' : '#ffffff'}
              stroke="#2563eb"
              strokeWidth={h2 ? ep.strokeWidth * 1.35 : ep.strokeWidth}
              className="pointer-events-none"
            />

            {/* 曲線中點彎度控制手把（僅於解鎖拉伸時顯示，拖曳即可即時調彎） */}
            {canStretchEndpoint && (
              <>
                <circle
                  cx={mid.x}
                  cy={mid.y}
                  r={Math.max(ep.hitRadius + 2, 11)}
                  fill="transparent"
                  data-curve-handle="ctrl"
                />
                {hc && (
                  <circle
                    cx={mid.x}
                    cy={mid.y}
                    r={midR + 4.5}
                    fill="#f59e0b"
                    fillOpacity={0.28}
                    className="pointer-events-none"
                  />
                )}
                <circle
                  cx={mid.x}
                  cy={mid.y}
                  r={hc ? midR + 1.2 : midR}
                  fill={hc ? '#fef3c7' : '#ffffff'}
                  stroke="#d97706"
                  strokeWidth={hc ? ep.strokeWidth * 1.45 : Math.max(1.1, ep.strokeWidth * 1.15)}
                  className="pointer-events-none"
                />
              </>
            )}
          </>
        )}
      </g>
    );
  }

  // 可伸縮管段圖塊（isResizablePipe === true 且具備 2 個接續點）：
  // 靜止選取時統一顯示「藍藍 2 點」（雙端全功能實心藍點 ●），移除無作用的空心白點，雙端皆可獨立拖曳拉伸與磁吸
  if (isBlockResizablePipe(def, blockMetadata)) {
    const worldCps = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
    if (worldCps.length < 2) return null;
    const p1 = worldCps[0];
    const p2 = worldCps[1];
    const lineW = getPipeLineWidth(el.defId, el.strokeWidth);
    const ep = getEndpointVisualMetrics(lineW, endpointSizeScale, zoom);
    const h1 = hoveredHandleKey === 'pipe-1';
    const h2 = hoveredHandleKey === 'pipe-2';
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const showPipeHandles = isSingleSelected && !isDraggingElement && !el.locked;
    return (
      <g className="no-print">
        <line
          x1={p1.x}
          y1={p1.y}
          x2={p2.x}
          y2={p2.y}
          stroke={el.locked ? '#0f172a' : '#2563eb'}
          strokeWidth={Math.max(4, lineW * 2.1)}
          strokeOpacity={0.2}
          strokeLinecap="round"
          className="pointer-events-none"
        />
        {isSingleSelected && workspaceMode !== 'STAMP' && (() => {
          const lenLabel = formatMetersWithUnit(Number(el.lengthM || 1), defaultDimUnit);
          const boxW = Math.max(52, lenLabel.length * 6.8 + 14);
          return (
            <g
              transform={`translate(${midX.toFixed(1)}, ${midY.toFixed(1)})`}
              className="pointer-events-none"
            >
              <rect x={-boxW / 2} y={-22} width={boxW} height={16} rx={5} fill="#64748b" fillOpacity={0.22} />
              <text x={0} y={-11} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="#334155">
                {lenLabel}
              </text>
            </g>
          );
        })()}
        {showPipeHandles && (
          <>
            <circle
              cx={p1.x}
              cy={p1.y}
              r={ep.hitRadius}
              fill="transparent"
              data-pipe-resize-side="1"
            />
            {h1 && (
              <circle
                cx={p1.x}
                cy={p1.y}
                r={ep.radius + 4}
                fill="#2563eb"
                fillOpacity={0.26}
                className="pointer-events-none"
              />
            )}
            <circle
              cx={p1.x}
              cy={p1.y}
              r={h1 ? ep.radius + 1.4 : ep.radius + 0.8}
              fill={h1 ? '#1d4ed8' : '#2563eb'}
              stroke="#ffffff"
              strokeWidth={h1 ? ep.strokeWidth * 1.35 : Math.max(1.1, ep.strokeWidth)}
              className="pointer-events-none"
            />
            <circle
              cx={p2.x}
              cy={p2.y}
              r={ep.hitRadius}
              fill="transparent"
              data-pipe-resize-side="2"
            />
            {h2 && (
              <circle
                cx={p2.x}
                cy={p2.y}
                r={ep.radius + 4}
                fill="#2563eb"
                fillOpacity={0.26}
                className="pointer-events-none"
              />
            )}
            <circle
              cx={p2.x}
              cy={p2.y}
              r={h2 ? ep.radius + 1.4 : ep.radius + 0.8}
              fill={h2 ? '#1d4ed8' : '#2563eb'}
              stroke="#ffffff"
              strokeWidth={h2 ? ep.strokeWidth * 1.35 : Math.max(1.1, ep.strokeWidth)}
              className="pointer-events-none"
            />
          </>
        )}
      </g>
    );
  }

  // 靜止選取狀態（!isDraggingElement）：透過即時幾何距離（< 1px）只顯示「已吸附連接」的接續點，隱藏所有未吸附點
  // 拖曳移動狀態（isDraggingElement）：隱藏所有端點與接續點，僅由外層 activeSnapNode 顯示即將對接的那一組點位
  const effectiveConns = allElements
    ? buildLiveGeometricConnections(
        allElements,
        customBlocks,
        blockMetadata,
        scaleCtx,
        1.0
      )
    : connections;
  const connectedCpIds = new Set<string>();
  for (const edge of effectiveConns) {
    if (edge.fromElId === el.id) connectedCpIds.add(edge.fromCpId);
    if (edge.toElId === el.id) connectedCpIds.add(edge.toCpId);
  }

  const snapNodes = getElementNodes(el, scaleCtx, customBlocks, blockMetadata);
  const hasConnectionPoints = snapNodes.some((n) => n.kind === 'connection');
  const hasConnectedPoints = snapNodes.some(
    (n) => n.kind === 'connection' && Boolean(n.cpId && connectedCpIds.has(n.cpId))
  );
  const visibleNodes = snapNodes.filter((n) => {
    if (isDraggingElement) return false;
    if (n.kind === 'connection') {
      // 狀態 A（有已吸附點）：只顯示已吸附連接的點；狀態 B（完全斷開／獨立物件）：顯示所有對外空閒可吸附接續點
      return hasConnectedPoints ? Boolean(n.cpId && connectedCpIds.has(n.cpId)) : true;
    }
    if (n.kind === 'endpoint') return !hasConnectionPoints;
    return false;
  });

  const canRotateBlockNode =
    isSingleSelected && !isDraggingElement && !el.locked && canRotateEndpoint && !def.isFrame;
  let interactiveNodes = visibleNodes;
  if (!hasConnectionPoints && interactiveNodes.length === 0 && canRotateBlockNode) {
    const b = getUnionBounds([el], scaleCtx, customBlocks, blockMetadata);
    if (b) {
      const midY = (b.minY + b.maxY) / 2;
      interactiveNodes = [
        { x: b.minX, y: midY, kind: 'endpoint' as const, elId: el.id },
        { x: b.maxX, y: midY, kind: 'endpoint' as const, elId: el.id },
      ];
    }
  }
  if (interactiveNodes.length === 0) return null;
  const ep = getEndpointVisualMetrics(el.strokeWidth || 2, endpointSizeScale, zoom);
  return (
    <g className="no-print">
      {interactiveNodes.map((n, idx) => {
        const isConn = n.kind === 'connection';
        const isMale = isConn && n.gender === 'male';
        const isFemale = isConn && n.gender === 'female';
        return (
          <g key={`${n.kind}-${n.cpId || idx}`}>
            {canRotateBlockNode && (
              <circle
                cx={n.x}
                cy={n.y}
                r={ep.hitRadius}
                fill="transparent"
                data-block-rotate-endpoint="true"
              />
            )}
            {isFemale && (
              <circle
                cx={n.x}
                cy={n.y}
                r={ep.radius + 2.4}
                fill="none"
                stroke="#ea580c"
                strokeWidth={Math.max(1, ep.strokeWidth * 0.85)}
                className="pointer-events-none"
              />
            )}
            <circle
              cx={n.x}
              cy={n.y}
              r={isConn ? ep.radius + 0.6 : ep.radius}
              fill={
                isMale
                  ? '#2563eb'
                  : isFemale
                    ? '#fff7ed'
                    : isConn
                      ? '#ecfdf5'
                      : '#ffffff'
              }
              stroke={
                isMale
                  ? '#ffffff'
                  : isFemale
                    ? '#ea580c'
                    : isConn
                      ? '#10b981'
                      : '#2563eb'
              }
              strokeWidth={Math.max(1.1, ep.strokeWidth)}
              className="pointer-events-none"
            />
          </g>
        );
      })}
    </g>
  );
}

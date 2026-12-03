import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { PX_PER_CM } from '../../constants/canvas';
import { getBlockSvgContent, getDefById } from '../../data/blocks';
import { extractElementsFromCustomBlock } from '../../engine/customBlockBuilder';
import {
  getElementLabelColor,
  getElementLabelPose,
  getElementLabelText,
  getElementTransformAttr,
  getUnionBounds,
  localToWorld,
  normalizeReadableLineAngle,
} from '../../engine/geometry';
import { buildMarqueeRect, selectElementsByMarquee, type MarqueeRect } from '../../engine/marquee';
import {
  findClosestEndpointSnapPair,
  findNearbyAndSnapNode,
  findNearestNodeOnElement,
} from '../../engine/nodes';
import { escXml, getPipeHalfPx, pxToMeters } from '../../engine/scale';
import { findGridSnapPoint, resolveConstrainedGridPoint } from '../../engine/gridSnap';
import { getToolCursor } from '../../engine/toolCursors';
import {
  clientToWorldPoint,
  computePinchViewport,
  getViewportSvgTransform,
  worldToContainerPoint,
} from '../../engine/viewport';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { CanvasElement, Point, SnapNode } from '../../types/element';
import type { DraftShape } from '../../types/interaction';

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
  | 'DRAW_LINE'
  | 'DRAW_FREEHAND'
  | 'DRAW_RECT'
  | 'DRAW_CIRCLE';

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
  overLibrary: boolean;
  startedFromEmptySpace: boolean;
}

function NodeMarker({ node, color, strong }: { node: SnapNode; color: string; strong?: boolean }) {
  // 與端點手把保持一致的精緻比例（外徑約為 2.2px 標準線粗的 2 倍）
  const r = strong ? 2.4 : 1.85;
  const sw = strong ? 0.95 : 0.75;
  if (node.kind === 'midpoint') {
    const s = strong ? 3.2 : 2.5;
    const pts = `${node.x},${node.y - s} ${node.x - s * 0.9},${node.y + s * 0.72} ${node.x + s * 0.9},${node.y + s * 0.72}`;
    return (
      <g className="pointer-events-none">
        {strong && <circle cx={node.x} cy={node.y} r={5.5} fill={color} fillOpacity={0.22} />}
        <polygon points={pts} fill="#ffffff" stroke={color} strokeWidth={sw} />
      </g>
    );
  }
  return (
    <g className="pointer-events-none">
      {strong && <circle cx={node.x} cy={node.y} r={5.5} fill={color} fillOpacity={0.22} />}
      <circle cx={node.x} cy={node.y} r={r} fill="#ffffff" stroke={color} strokeWidth={sw} />
    </g>
  );
}

function GridSnapMarker({ pt, zoom, strong }: { pt: Point; zoom: number; strong?: boolean }) {
  const s = 1 / Math.sqrt(Math.max(0.25, zoom));
  const arm = (strong ? 8.5 : 6.5) * s;
  const r = (strong ? 4.2 : 3.2) * s;
  const sw = (strong ? 2 : 1.5) * s;
  return (
    <g className="pointer-events-none">
      {strong && <circle cx={pt.x} cy={pt.y} r={10 * s} fill="#0284c7" fillOpacity={0.18} />}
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
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const zoom = useEditorStore((s) => s.zoom);
  const canvasAngle = useEditorStore((s) => s.canvasAngle);
  const showGrid = useEditorStore((s) => s.showGrid);
  const gridStyle = useEditorStore((s) => s.gridStyle);
  const gridSpacingCm = useEditorStore((s) => s.gridSpacingCm);
  const gridOpacity = useEditorStore((s) => s.gridOpacity);
  const activeTool = useEditorStore((s) => s.activeTool);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const showToast = useUiStore((s) => s.showToast);
  const drawToolbarOpen = useUiStore((s) => s.drawToolbarOpen);

  // 即時互動疊層狀態（懸停節點、懸停物件／端點醒目提示、鄰近靜止/移動節點、吸附目標、網格吸附點、框選矩形、繪圖草稿、HUD）
  const [hoverNode, setHoverNode] = useState<SnapNode | null>(null);
  const [hoveredElId, setHoveredElId] = useState<string | null>(null);
  const [hoveredHandleKey, setHoveredHandleKey] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [nearbyNodes, setNearbyNodes] = useState<SnapNode[]>([]);
  const [movingSnapNodes, setMovingSnapNodes] = useState<SnapNode[]>([]);
  const [activeSnapNode, setActiveSnapNode] = useState<SnapNode | null>(null);
  const [gridSnapPoint, setGridSnapPoint] = useState<(Point & { strong?: boolean }) | null>(null);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const [draftShape, setDraftShape] = useState<DraftShape | null>(null);
  const [hudText, setHudText] = useState<string | null>(null);

  useEffect(() => {
    if (!showGrid) setGridSnapPoint(null);
  }, [showGrid]);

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
    overLibrary: false,
    startedFromEmptySpace: false,
  });

  // 雙指觸控縮放追蹤狀態（2指外撥放大、2指往內縮小）
  const activeTouchesRef = useRef<Map<number, Point>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    anchorWorld: Point;
  } | null>(null);

  // 左鍵快點 2 下 Undo / 3 下 Redo 偵測狀態
  const multiClickRef = useRef<{
    count: number;
    lastTime: number;
    lastPt: Point;
    timer: ReturnType<typeof setTimeout> | null;
  }>({
    count: 0,
    lastTime: 0,
    lastPt: { x: 0, y: 0 },
    timer: null,
  });

  // 繪圖區手指／繪圖工具快點 2 下螢幕切換回選取模式偵測狀態
  const drawExitTapRef = useRef<{
    lastTime: number;
    lastPt: Point;
  }>({
    lastTime: 0,
    lastPt: { x: 0, y: 0 },
  });

  // 繪圖區滾輪中鍵快按 2 下切換回選取模式偵測狀態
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

  // 滾輪事件（以游標中心無限縮放，Shift+滾輪旋轉畫布）與 iOS 雙指系統縮放阻擋
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = useEditorStore.getState();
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
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('gesturestart', preventNativeGesture, { passive: false });
    svg.addEventListener('gesturechange', preventNativeGesture, { passive: false });
    return () => {
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('gesturestart', preventNativeGesture);
      svg.removeEventListener('gesturechange', preventNativeGesture);
    };
  }, []);

  // 清除多擊計時器
  useEffect(() => {
    return () => {
      if (multiClickRef.current.timer) clearTimeout(multiClickRef.current.timer);
    };
  }, []);

  const registerLeftClickForUndoRedo = (clientX: number, clientY: number) => {
    const mc = multiClickRef.current;
    const now = Date.now();
    const dist = Math.hypot(clientX - mc.lastPt.x, clientY - mc.lastPt.y);

    if (now - mc.lastTime <= 380 && dist <= 16) {
      mc.count += 1;
    } else {
      mc.count = 1;
    }
    mc.lastTime = now;
    mc.lastPt = { x: clientX, y: clientY };

    if (mc.timer) {
      clearTimeout(mc.timer);
      mc.timer = null;
    }

    if (mc.count === 2) {
      mc.timer = setTimeout(() => {
        if (mc.count === 2) {
          const ok = useEditorStore.getState().undo();
          if (ok) showToast('↶ 左鍵快點 2 下：已回上一步 (Undo)');
          mc.count = 0;
        }
      }, 240);
    } else if (mc.count >= 3) {
      mc.count = 0;
      const ok = useEditorStore.getState().redo();
      if (ok) showToast('↷ 左鍵快點 3 下：已復原 (Redo)');
    }
  };

  /** 繪圖區畫線／繪圖狀態下，快點 2 下螢幕即自動恢復為「選取」工具 */
  const registerDrawToolDoubleTap = (clientX: number, clientY: number) => {
    const st = useEditorStore.getState();
    if (st.workspaceMode !== 'DRAW' || st.activeTool === 'SELECT') return;
    const tap = drawExitTapRef.current;
    const now = Date.now();
    const dist = Math.hypot(clientX - tap.lastPt.x, clientY - tap.lastPt.y);

    if (tap.lastTime > 0 && now - tap.lastTime <= 420 && dist <= 28) {
      tap.lastTime = 0;
      multiClickRef.current.count = 0;
      if (multiClickRef.current.timer) {
        clearTimeout(multiClickRef.current.timer);
        multiClickRef.current.timer = null;
      }
      st.setActiveTool('SELECT');
      showToast('↖ 快點 2 下：已恢復為選取狀態');
      return;
    }

    tap.lastTime = now;
    tap.lastPt = { x: clientX, y: clientY };
  };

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

  const handleDrop = (e: React.DragEvent<SVGSVGElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(Array.from(e.dataTransfer.files));
      return;
    }
    const defId = e.dataTransfer.getData('text/plain');
    const cBlocks = useLibraryStore.getState().customBlocks;
    const def = defId ? getDefById(defId, cBlocks) : undefined;
    if (!defId || !def) return;

    const st = useEditorStore.getState();
    const pt = getWorldFromClient(e.clientX, e.clientY);
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const gridCfg = {
      showGrid: st.showGrid,
      gridStyle: st.gridStyle,
      gridSpacingCm: st.gridSpacingCm,
      zoom: st.zoom,
    };

    // 以新置入圖塊自身的端點（ports）與既設物件端點進行「最近兩點」吸附結合
    const previewEl: CanvasElement = {
      id: '__drop_preview__',
      defId,
      x: pt.x,
      y: pt.y,
      angle: def.defaultAngle || 0,
      flipX: false,
      flipY: false,
      locked: false,
      groupId: null,
      material: def.material || '',
      diameter: def.diameter || '',
      lengthM: def.defaultLengthM || 1,
      omitDraw: Boolean(def.defaultOmit),
      customText: '',
      showLabel: false,
      labelAngle: 0,
    };
    const previewMoving = def.isCustom
      ? (() => {
          const { elements: extracted } = extractElementsFromCustomBlock(
            previewEl,
            def,
            900000,
            cBlocks
          );
          return extracted.length > 0 ? extracted : [previewEl];
        })()
      : [previewEl];

    const pairRes = findClosestEndpointSnapPair(
      previewMoving,
      st.elements,
      st.zoom,
      st.snapEnabled,
      sc,
      cBlocks
    );

    let finalPos: Point = pt;
    if (pairRes.targetNode) {
      finalPos = { x: pt.x + pairRes.dx, y: pt.y + pairRes.dy };
    } else if (gridCfg.showGrid) {
      // 次優先：將新圖塊最接近網格的端點（或中心）對齊網格交點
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

    const defaultExtra = useLibraryStore.getState().getBlockEffectiveDefaults(defId);
    st.createAndAddElement(defId, finalPos.x, finalPos.y, cBlocks, defaultExtra, true, false);
    setActiveSnapNode(null);
    setNearbyNodes([]);
    setGridSnapPoint(null);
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
    pinchRef.current = {
      startDist: dist,
      startZoom: st.zoom,
      anchorWorld,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const st = useEditorStore.getState();
    const cBlocks = useLibraryStore.getState().customBlocks;
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const worldPt = getWorldFromClient(e.clientX, e.clientY);
    const target = e.target as Element | null;
    const inter = interactionRef.current;

    // 追蹤多指觸控：第 2 指落下時立即進入「雙指捏合縮放（外撥放大／往內縮小）」並安全取消先前單指動作
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (activeTouchesRef.current.size >= 2) {
        if (inter.mode === 'DRAG_EL' || inter.mode === 'DRAG_GROUP') {
          if (inter.historyPushed) {
            st.undo();
          }
          if (inter.overLibrary) {
            onLibraryDragEnd();
          }
        }
        inter.mode = 'PINCH';
        inter.dragMoved = false;
        inter.historyPushed = false;
        inter.overLibrary = false;
        inter.startedFromEmptySpace = false;
        inter.anchorOffset = null;
        inter.resizeElId = null;
        setMarquee(null);
        setDraftShape(null);
        setNearbyNodes([]);
        setMovingSnapNodes([]);
        setActiveSnapNode(null);
        setGridSnapPoint(null);
        beginPinchFromTouches();
        setHudText(`縮放 ${Math.round(st.zoom * 100)}%`);
        return;
      }
      if (inter.mode === 'PINCH' || inter.mode === 'PINCH_SETTLE') {
        return;
      }
    }

    // 中鍵、Alt+左鍵 或 平移工具
    if (e.button === 1 || (e.button === 0 && (e.altKey || st.activeTool === 'PAN'))) {
      if (e.button === 1) e.preventDefault();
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

    // 橡皮擦工具（點中物件則刪除；點空白處快點 2 下切換回選取模式）
    if (st.activeTool === 'ERASER') {
      const elNode = target?.closest?.('[data-el-id]');
      if (elNode) {
        drawExitTapRef.current.lastTime = 0;
        const id = elNode.getAttribute('data-el-id');
        if (id) st.deleteElementById(id);
      } else {
        registerDrawToolDoubleTap(e.clientX, e.clientY);
      }
      return;
    }

    // 文字標註工具
    if (st.activeTool === 'TEXT') {
      const gSnap = findGridSnapPoint(worldPt, {
        showGrid: st.showGrid,
        gridStyle: st.gridStyle,
        gridSpacingCm: st.gridSpacingCm,
        zoom: st.zoom,
      });
      const textPt = gSnap || worldPt;
      st.createAndAddElement('draw_text', textPt.x, textPt.y, cBlocks, {
        customText: '新標註文字',
        strokeColor: st.drawColor,
      });
      st.setFloatDetailsOpen(true);
      st.setActiveTool('SELECT');
      return;
    }

    // 基礎繪圖工具：三向直線 / 手繪 / 矩形 / 圓形
    if (['LINE', 'FREEHAND', 'RECT', 'CIRCLE'].includes(st.activeTool)) {
      const gridCfg = {
        showGrid: st.showGrid,
        gridStyle: st.gridStyle,
        gridSpacingCm: st.gridSpacingCm,
        zoom: st.zoom,
      };
      const snapRes = findNearbyAndSnapNode(worldPt, st.elements, st.zoom, st.snapEnabled, sc, cBlocks);
      const gridSnap = snapRes.snap ? null : findGridSnapPoint(worldPt, gridCfg);
      const start = snapRes.snap || gridSnap || worldPt;
      inter.startWorld = start;
      inter.startClient = { x: e.clientX, y: e.clientY };
      inter.dragMoved = false;
      inter.historyPushed = false;

      if (st.activeTool === 'LINE') {
        inter.mode = 'DRAW_LINE';
        setDraftShape({ type: 'LINE', x1: start.x, y1: start.y, x2: start.x, y2: start.y });
      } else if (st.activeTool === 'FREEHAND') {
        inter.mode = 'DRAW_FREEHAND';
        setDraftShape({ type: 'FREEHAND', points: [start] });
      } else if (st.activeTool === 'RECT') {
        inter.mode = 'DRAW_RECT';
        setDraftShape({ type: 'RECT', x1: start.x, y1: start.y, x2: start.x, y2: start.y });
      } else if (st.activeTool === 'CIRCLE') {
        inter.mode = 'DRAW_CIRCLE';
        setDraftShape({ type: 'CIRCLE', x1: start.x, y1: start.y, x2: start.x, y2: start.y });
      }
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);
      setGridSnapPoint(gridSnap ? { x: gridSnap.x, y: gridSnap.y, strong: true } : null);
      svg.setPointerCapture(e.pointerId);
      return;
    }

    // A. 可伸縮管線端點手把
    const pipeHandle = target?.closest?.('[data-pipe-resize-side]');
    if (pipeHandle && st.selectedIds.length === 1) {
      inter.mode = 'RESIZE_PIPE';
      inter.resizeElId = st.selectedIds[0];
      inter.resizeSide = pipeHandle.getAttribute('data-pipe-resize-side') === '1' ? 1 : 2;
      inter.dragMoved = false;
      inter.historyPushed = false;
      svg.setPointerCapture(e.pointerId);
      return;
    }

    // B. 獨立直線端點手把
    const lineHandle = target?.closest?.('[data-line-resize-side]');
    if (lineHandle && st.selectedIds.length === 1) {
      inter.mode = 'RESIZE_LINE';
      inter.resizeElId = st.selectedIds[0];
      inter.resizeSide = lineHandle.getAttribute('data-line-resize-side') === '1' ? 1 : 2;
      inter.dragMoved = false;
      inter.historyPushed = false;
      svg.setPointerCapture(e.pointerId);
      return;
    }

    // C. 多選群組外框熱區拖曳
    const groupZone = target?.closest?.('[data-group-drag-zone]');
    if (groupZone && st.selectedIds.length >= 2) {
      const movable = st.elements.filter((el) => st.selectedIds.includes(el.id) && !el.locked);
      if (movable.length === 0) return;
      inter.mode = 'DRAG_GROUP';
      inter.startWorld = worldPt;
      inter.startClient = { x: e.clientX, y: e.clientY };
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
      svg.setPointerCapture(e.pointerId);
      return;
    }

    // D. 點選單一物件（自動展開同群組）
    const elNode = target?.closest?.('[data-el-id]');
    if (elNode) {
      const elId = elNode.getAttribute('data-el-id')!;
      if (e.shiftKey) {
        if (st.selectedIds.includes(elId)) {
          st.setSelectedIds(
            st.selectedIds.filter((id) => id !== elId),
            false
          );
        } else {
          st.setSelectedIds([...st.selectedIds, elId], true);
        }
      } else if (!st.selectedIds.includes(elId)) {
        st.setSelectedIds([elId], true);
        st.setFloatDetailsOpen(false);
      }

      const freshSt = useEditorStore.getState();
      const movable = freshSt.elements.filter((el) => freshSt.selectedIds.includes(el.id) && !el.locked);
      if (movable.length > 0) {
        inter.mode = movable.length >= 2 ? 'DRAG_GROUP' : 'DRAG_EL';
        inter.startWorld = worldPt;
        inter.startClient = { x: e.clientX, y: e.clientY };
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
        svg.setPointerCapture(e.pointerId);
      }
      return;
    }

    // E. 已有選取物件時：無論鼠標在畫布何處，按住左鍵拖曳即可直接移動選取物件（純點擊不拖曳則取消選取）
    if (!e.shiftKey && st.selectedIds.length > 0) {
      const movable = st.elements.filter((el) => st.selectedIds.includes(el.id) && !el.locked);
      if (movable.length > 0) {
        inter.mode = movable.length >= 2 ? 'DRAG_GROUP' : 'DRAG_EL';
        inter.startWorld = worldPt;
        inter.startClient = { x: e.clientX, y: e.clientY };
        inter.dragMoved = false;
        inter.historyPushed = false;
        inter.overLibrary = false;
        inter.startedFromEmptySpace = true;
        inter.origPositions = new Map(movable.map((el) => [el.id, { x: el.x, y: el.y }]));
        inter.anchorOffset = null;
        svg.setPointerCapture(e.pointerId);
        return;
      }
    }

    // F. 無選取物件（或按住 Shift）時在空白處左鍵：準備 AutoCAD 雙向框選（純點擊則計入左鍵 2/3 下 Undo/Redo）
    if (!e.shiftKey) {
      st.clearSelection();
    }
    inter.mode = 'MARQUEE';
    inter.startClient = { x: e.clientX, y: e.clientY };
    inter.startWorld = worldPt;
    inter.dragMoved = false;
    inter.startedFromEmptySpace = false;
    svg.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useEditorStore.getState();
    const inter = interactionRef.current;

    if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // 0. 雙指手勢縮放（2 指外撥放大、2 指往內縮小，並同步跟隨雙指中點平移）
    if (inter.mode === 'PINCH') {
      const svg = svgRef.current;
      const pinch = pinchRef.current;
      if (svg && pinch && activeTouchesRef.current.size >= 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        const p1 = pts[0];
        const p2 = pts[1];
        const curDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const rect = svg.getBoundingClientRect();
        const curLocalX = (p1.x + p2.x) / 2 - rect.left;
        const curLocalY = (p1.y + p2.y) / 2 - rect.top;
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

    const cBlocks = useLibraryStore.getState().customBlocks;
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };
    const gridCfg = {
      showGrid: st.showGrid,
      gridStyle: st.gridStyle,
      gridSpacingCm: st.gridSpacingCm,
      zoom: st.zoom,
    };
    const worldPt = getWorldFromClient(e.clientX, e.clientY);

    // 1. 游標未按住時：優先顯示端點手把／物件醒目提示與最近節點，其次在開啟網格時顯示磁性吸附的網格點
    if (!inter.mode) {
      const target = e.target as Element | null;
      const lineHandle = target?.closest?.('[data-line-resize-side]');
      const pipeHandle = target?.closest?.('[data-pipe-resize-side]');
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
      if (hoveredHandleKey !== null) setHoveredHandleKey(null);

      const elNode = target?.closest?.('[data-el-id]');
      if (elNode) {
        const elId = elNode.getAttribute('data-el-id');
        if (hoveredElId !== elId) setHoveredElId(elId);
        const el = st.elements.find((item) => item.id === elId);
        if (el) {
          const nearest = findNearestNodeOnElement(el, worldPt, sc, cBlocks);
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

    // 2. 平移畫布
    if (inter.mode === 'PAN') {
      const dx = e.clientX - inter.startClient.x;
      const dy = e.clientY - inter.startClient.y;
      if (Math.hypot(dx, dy) > 2) inter.dragMoved = true;
      st.setPan(inter.startPan.x + dx, inter.startPan.y + dy);
      return;
    }

    // 3. AutoCAD 雙向框選
    if (inter.mode === 'MARQUEE') {
      if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) > 4) {
        inter.dragMoved = true;
        const rect = buildMarqueeRect(inter.startWorld, worldPt);
        setMarquee(rect);
        setHudText(rect.mode === 'WINDOW' ? '藍框窗選（完全包覆）' : '綠框交錯框選（碰觸即選）');
      }
      return;
    }

    // 4. 拖曳單一物件或群組（含節點即時亮起磁性吸附 & 拖入右側圖塊區讓位插入）
    if (inter.mode === 'DRAG_EL' || inter.mode === 'DRAG_GROUP') {
      if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) > 3) {
        inter.dragMoved = true;
      }
      if (!inter.dragMoved) return;

      // 僅在「繪圖區」開放將畫布物件拖入右側圖塊庫存成永久圖塊或表格
      const isOverLib = st.workspaceMode === 'DRAW' && onLibraryDragHover(e.clientX, e.clientY);
      inter.overLibrary = isOverLib;
      if (isOverLib) {
        setHudText('放開以永久加入右側圖塊庫');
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

      // 單物件或框選群組移動時：掃描框內任一物件的所有端點與中點，與靜止物件最近兩點吸附結合
      const tentativeMoving: CanvasElement[] = [];
      for (const el of st.elements) {
        const orig = inter.origPositions.get(el.id);
        if (!orig) continue;
        tentativeMoving.push({ ...el, x: orig.x + dx, y: orig.y + dy });
      }

      const pairRes = findClosestEndpointSnapPair(
        tentativeMoving,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks
      );
      setNearbyNodes(pairRes.nearby);
      setMovingSnapNodes(pairRes.nearbyMoving);
      setActiveSnapNode(pairRes.targetNode);

      if (pairRes.targetNode && pairRes.sourceNode) {
        dx += pairRes.dx;
        dy += pairRes.dy;
        setGridSnapPoint(null);
        const srcLabel = pairRes.sourceNode.kind === 'midpoint' ? '中點' : '端點';
        const dstLabel = pairRes.targetNode.kind === 'midpoint' ? '中點' : '端點';
        setHudText(`🧲 ${srcLabel} ↔ ${dstLabel} 吸附結合`);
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

      st.replaceElements(
        st.elements.map((el) => {
          const orig = inter.origPositions.get(el.id);
          if (!orig) return el;
          return { ...el, x: orig.x + dx, y: orig.y + dy };
        })
      );
      return;
    }

    // 5. 三向畫線草稿（優先吸附物件節點，其次在開啟網格時吸附網格點）
    if (inter.mode === 'DRAW_LINE') {
      if (!inter.dragMoved) {
        if (Math.hypot(e.clientX - inter.startClient.x, e.clientY - inter.startClient.y) <= 6) {
          return;
        }
        inter.dragMoved = true;
      }
      const snapRes = findNearbyAndSnapNode(worldPt, st.elements, st.zoom, st.snapEnabled, sc, cBlocks);
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);

      let targetEnd: Point;
      let angleInfo = '';
      if (snapRes.snap) {
        targetEnd = { x: snapRes.snap.x, y: snapRes.snap.y };
        setGridSnapPoint(null);
        angleInfo = snapRes.snap.kind === 'midpoint' ? ' · 吸附中點' : ' · 吸附端點';
      } else {
        const resolved = resolveConstrainedGridPoint(
          inter.startWorld,
          worldPt,
          st.triAxisLock,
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
      setHudText(`長度 ${lenM.toFixed(2)} m${angleInfo}`);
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

    // 7. 拉伸獨立直線端點（維持三向角度約束 + 節點／網格點磁性吸附）
    if (inter.mode === 'RESIZE_LINE' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el) return;
      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;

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
        new Set([el.id])
      );
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);

      let moved: Point;
      if (snapRes.snap) {
        moved = { x: snapRes.snap.x, y: snapRes.snap.y };
        setGridSnapPoint(null);
      } else {
        const resolved = resolveConstrainedGridPoint(fixed, worldPt, st.triAxisLock, gridCfg);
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
      setHudText(`線長 ${lenM.toFixed(2)} m`);
      return;
    }

    // 8. 拉伸可伸縮管件長度（維持管件軸向或三向／網格點吸附）
    if (inter.mode === 'RESIZE_PIPE' && inter.resizeElId) {
      const el = st.elements.find((item) => item.id === inter.resizeElId);
      if (!el) return;
      if (!inter.historyPushed) {
        st.pushHistory();
        inter.historyPushed = true;
      }
      inter.dragMoved = true;

      const half = getPipeHalfPx(el, false, sc);
      const p1 = localToWorld(el, -half, 0);
      const p2 = localToWorld(el, half, 0);
      const fixed = inter.resizeSide === 1 ? p2 : p1;

      const snapRes = findNearbyAndSnapNode(
        worldPt,
        st.elements,
        st.zoom,
        st.snapEnabled,
        sc,
        cBlocks,
        new Set([el.id])
      );
      setNearbyNodes(snapRes.nearby);
      setActiveSnapNode(snapRes.snap);

      let moved: Point;
      if (snapRes.snap) {
        moved = { x: snapRes.snap.x, y: snapRes.snap.y };
        setGridSnapPoint(null);
      } else {
        const resolved = resolveConstrainedGridPoint(fixed, worldPt, st.triAxisLock, gridCfg);
        moved = { x: resolved.x, y: resolved.y };
        setGridSnapPoint(
          resolved.gridSnap ? { x: resolved.gridSnap.x, y: resolved.gridSnap.y, strong: true } : null
        );
      }

      const distPx = Math.max(12, Math.hypot(moved.x - fixed.x, moved.y - fixed.y));
      const newLenM = Math.max(0.05, Number(pxToMeters(distPx, sc).toFixed(2)));
      const newAngle = (Math.atan2(moved.y - fixed.y, moved.x - fixed.x) * 180) / Math.PI;
      const finalAngle = inter.resizeSide === 1 ? newAngle + 180 : newAngle;

      st.updateElementById(el.id, {
        x: (fixed.x + moved.x) / 2,
        y: (fixed.y + moved.y) / 2,
        angle: Math.round(finalAngle),
        lengthM: newLenM,
        omitDraw: false,
      });
      setHudText(`管長 ${newLenM.toFixed(2)} m`);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    const inter = interactionRef.current;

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
        pinchRef.current = null;
        inter.mode = 'PINCH_SETTLE';
        setHudText(null);
      } else {
        pinchRef.current = null;
        inter.mode = null;
        setHudText(null);
      }
      return;
    }

    if (!inter.mode) return;

    try {
      svg?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const st = useEditorStore.getState();
    const cBlocks = useLibraryStore.getState().customBlocks;
    const sc = { scaleCm: st.scaleCm, scaleM: st.scaleM };

    // 0. 平移結束：滾輪中鍵快按 2 下或抓手工具手指快點 2 下恢復為選取模式
    if (inter.mode === 'PAN') {
      setIsPanning(false);
      if (inter.dragMoved) {
        middleClickRef.current.lastTime = 0;
        drawExitTapRef.current.lastTime = 0;
      } else if (inter.panButton === 1) {
        registerMiddleClickToSelect(e.clientX, e.clientY);
      } else if (inter.panButton === 0 && st.activeTool === 'PAN') {
        registerDrawToolDoubleTap(e.clientX, e.clientY);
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
      // 從空白處點一下未拖曳放開 → 取消選取
      if (inter.startedFromEmptySpace && !inter.dragMoved) {
        st.clearSelection();
      }
    }

    // B. AutoCAD 雙向框選結束
    if (inter.mode === 'MARQUEE') {
      if (inter.dragMoved && marquee) {
        const hits = selectElementsByMarquee(st.elements, marquee, sc, cBlocks);
        if (e.shiftKey) {
          st.setSelectedIds(Array.from(new Set([...st.selectedIds, ...hits])), true);
        } else {
          st.setSelectedIds(hits, true);
        }
      } else if (!inter.dragMoved && e.button === 0) {
        // 空白處左鍵未拖曳點擊 → 觸發快點 2 下 Undo / 3 下 Redo 偵測
        registerLeftClickForUndoRedo(e.clientX, e.clientY);
      }
    }

    // C. 完成繪製三向直線（獨立物件；未拖曳快點 2 下則恢復為選取模式）
    if (inter.mode === 'DRAW_LINE') {
      const dist =
        draftShape?.type === 'LINE'
          ? Math.hypot(draftShape.x2 - draftShape.x1, draftShape.y2 - draftShape.y1)
          : 0;
      if (inter.dragMoved && draftShape?.type === 'LINE' && dist >= 6) {
        drawExitTapRef.current.lastTime = 0;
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
        });
      } else {
        registerDrawToolDoubleTap(e.clientX, e.clientY);
      }
    }

    // D. 完成手繪線條（未拖曳快點 2 下則恢復為選取模式）
    if (inter.mode === 'DRAW_FREEHAND') {
      if (inter.dragMoved && draftShape?.type === 'FREEHAND' && draftShape.points.length >= 2) {
        drawExitTapRef.current.lastTime = 0;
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
        });
      } else {
        registerDrawToolDoubleTap(e.clientX, e.clientY);
      }
    }

    // E. 完成矩形（未拖曳快點 2 下則恢復為選取模式）
    if (inter.mode === 'DRAW_RECT') {
      const w = draftShape?.type === 'RECT' ? Math.abs(draftShape.x2 - draftShape.x1) : 0;
      const h = draftShape?.type === 'RECT' ? Math.abs(draftShape.y2 - draftShape.y1) : 0;
      if (inter.dragMoved && draftShape?.type === 'RECT' && w >= 8 && h >= 8) {
        drawExitTapRef.current.lastTime = 0;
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
          }
        );
      } else {
        registerDrawToolDoubleTap(e.clientX, e.clientY);
      }
    }

    // F. 完成圓形（未拖曳快點 2 下則恢復為選取模式）
    if (inter.mode === 'DRAW_CIRCLE') {
      const r =
        draftShape?.type === 'CIRCLE'
          ? Math.hypot(draftShape.x2 - draftShape.x1, draftShape.y2 - draftShape.y1)
          : 0;
      if (inter.dragMoved && draftShape?.type === 'CIRCLE' && r >= 6) {
        drawExitTapRef.current.lastTime = 0;
        st.createAndAddElement('draw_circle', draftShape.x1, draftShape.y1, cBlocks, {
          r,
          strokeColor: st.drawColor,
          strokeWidth: st.strokeWidth,
          strokeDash: st.strokeDash,
        });
      } else {
        registerDrawToolDoubleTap(e.clientX, e.clientY);
      }
    }

    // 清理互動暫存狀態
    inter.mode = null;
    inter.overLibrary = false;
    inter.startedFromEmptySpace = false;
    inter.anchorOffset = null;
    inter.resizeElId = null;
    setMarquee(null);
    setDraftShape(null);
    setNearbyNodes([]);
    setMovingSnapNodes([]);
    setActiveSnapNode(null);
    setGridSnapPoint(null);
    setHudText(null);
  };

  const handlePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    const inter = interactionRef.current;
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
        pinchRef.current = null;
        inter.mode = 'PINCH_SETTLE';
        setHudText(null);
      } else {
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
    inter.overLibrary = false;
    inter.startedFromEmptySpace = false;
    inter.anchorOffset = null;
    inter.resizeElId = null;
    setIsPanning(false);
    setMarquee(null);
    setDraftShape(null);
    setNearbyNodes([]);
    setMovingSnapNodes([]);
    setActiveSnapNode(null);
    setGridSnapPoint(null);
    setHudText(null);
  };

  // 圖框排在底層，其餘管件在格線之上，確保 A4 紙張與圖框內皆能清楚看見格線
  const { frameElements, contentElements } = useMemo(() => {
    const frames: CanvasElement[] = [];
    const contents: CanvasElement[] = [];
    for (const el of elements) {
      const def = getDefById(el.defId, customBlocks);
      if (def?.isFrame) frames.push(el);
      else contents.push(el);
    }
    return { frameElements: frames, contentElements: contents };
  }, [elements, customBlocks]);

  const gridStepPx = Math.max(6, gridSpacingCm * PX_PER_CM);
  const isoW = gridStepPx * Math.sqrt(3);
  const isoH = gridStepPx;
  const gridStrokeW = Math.min(1.4, Math.max(0.55, 0.75 / Math.sqrt(Math.max(0.25, zoom))));

  const selectedElements = useMemo(() => {
    const selSet = new Set(selectedIds);
    return elements.filter((el) => selSet.has(el.id));
  }, [elements, selectedIds]);

  const multiUnionBounds = useMemo(() => {
    if (selectedElements.length < 2) return null;
    return getUnionBounds(selectedElements, scaleCtx, customBlocks);
  }, [selectedElements, scaleCtx, customBlocks]);

  // 以獨立 GPU 合成的 HTML 圖層繪製框選框與選取虛線框，徹底避免 iOS Chrome/Safari (WebKit) SVG 虛線重繪殘影
  const marqueeOverlay = useMemo(() => {
    if (!marquee) return null;
    const w = (marquee.maxX - marquee.minX) * zoom;
    const h = (marquee.maxY - marquee.minY) * zoom;
    const center = worldToContainerPoint(
      (marquee.minX + marquee.maxX) / 2,
      (marquee.minY + marquee.maxY) / 2,
      { panX, panY, zoom, canvasAngle }
    );
    return {
      left: center.x - w / 2,
      top: center.y - h / 2,
      width: w,
      height: h,
      mode: marquee.mode,
    };
  }, [marquee, panX, panY, zoom, canvasAngle]);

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
      const def = getDefById(el.defId, customBlocks);
      if (!def || el.defId === 'draw_line' || def.isScalablePipe) continue;
      const pad = def.isFrame ? 6 : 10;
      const hw = def.isFrame
        ? 360
        : el.defId === 'draw_rect'
          ? Math.max(8, el.w || 60) / 2
          : el.defId === 'draw_circle'
            ? Math.max(6, el.r || 24)
            : el.defId === 'draw_text'
              ? Math.max(20, ((el.customText?.length || 4) * (el.fontSize || 14) * 0.7) / 2)
              : def.isCustom && def.customBounds
                ? def.customBounds.width / 2
                : el.defId === 'building_line' || el.defId === 'ditch_line'
                  ? 110
                  : 28;
      const hh = def.isFrame
        ? 520
        : el.defId === 'draw_rect'
          ? Math.max(8, el.h || 40) / 2
          : el.defId === 'draw_circle'
            ? Math.max(6, el.r || 24)
            : el.defId === 'draw_text'
              ? ((el.fontSize || 14) * 1.4) / 2
              : def.isCustom && def.customBounds
                ? def.customBounds.height / 2
                : el.defId === 'valve_box_small'
                  ? 32
                  : 24;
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
  }, [selectedElements, customBlocks, panX, panY, zoom, canvasAngle]);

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

  const toolCursor = useMemo(
    () => getToolCursor(activeTool, isPanning),
    [activeTool, isPanning]
  );

  const renderLineDimTag = (p1: Point, p2: Point) => {
    const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (distPx < 8) return null;
    const lenM = pxToMeters(distPx, scaleCtx);
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const angleDeg = normalizeReadableLineAngle((Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI);
    const label = `${lenM.toFixed(2)} m`;
    return (
      <g
        className="pointer-events-none"
        transform={`translate(${mx.toFixed(1)}, ${my.toFixed(1)}) rotate(${angleDeg.toFixed(2)})`}
      >
        <rect x={-28} y={-24} width={56} height={18} rx={6} fill="#64748b" fillOpacity={0.22} />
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
        style={{ cursor: toolCursor }}
        className="w-full h-full block touch-none"
        xmlns="http://www.w3.org/2000/svg"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => {
          if (!interactionRef.current.mode) {
            setHoverNode(null);
            setHoveredElId(null);
            setHoveredHandleKey(null);
            setGridSnapPoint(null);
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
                    transform={getElementTransformAttr(el)}
                    style={
                      isHovered
                        ? {
                            filter:
                              activeTool === 'ERASER'
                                ? 'drop-shadow(0 0 3px rgba(220, 38, 38, 0.85))'
                                : 'drop-shadow(0 0 3px rgba(37, 99, 235, 0.7))',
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

          {/* 管線、管件與標註元件層 */}
          <g id="layer-elements">
            {contentElements.map((el) => {
              const def = getDefById(el.defId, customBlocks);
              if (!def) return null;
              const isSelected = selectedIds.includes(el.id);
              const isHovered = hoveredElId === el.id && !isSelected;
              const svgMarkup = getBlockSvgContent(def, el, false, scaleCtx);
              const labelText = el.showLabel === true ? getElementLabelText(el, def, scaleCtx) : '';
              const labelPose = labelText ? getElementLabelPose(el, def) : null;
              const labelColor = labelText ? getElementLabelColor(el) : '#dc2626';

              return (
                <g key={el.id} data-el-id={el.id} className="canvas-el">
                  <g
                    transform={getElementTransformAttr(el)}
                    style={
                      isHovered
                        ? {
                            filter:
                              activeTool === 'ERASER'
                                ? 'drop-shadow(0 0 3.5px rgba(220, 38, 38, 0.9))'
                                : 'drop-shadow(0 0 3.5px rgba(37, 99, 235, 0.8))',
                          }
                        : undefined
                    }
                    dangerouslySetInnerHTML={{ __html: svgMarkup }}
                  />
                  {labelText && labelPose && (
                    <g
                      transform={`translate(${labelPose.x.toFixed(1)}, ${labelPose.y.toFixed(1)}) rotate(${labelPose.angleDeg.toFixed(2)})`}
                    >
                      <text
                        x={0}
                        y={labelPose.offsetY}
                        textAnchor="middle"
                        fontSize={12.5}
                        fill={labelColor}
                        fontWeight={600}
                        dangerouslySetInnerHTML={{ __html: escXml(labelText) }}
                      />
                    </g>
                  )}

                  {/* 單一物件選取高亮框與端點手把 */}
                  {isSelected && (
                    <SingleElementOverlay
                      el={el}
                      isSingleSelected={selectedIds.length === 1}
                      hoveredHandleKey={hoveredHandleKey}
                      scaleCtx={scaleCtx}
                      customBlocks={customBlocks}
                    />
                  )}
                </g>
              );
            })}
          </g>

          {/* 互動輔助疊層（列印時自動隱藏） */}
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

            {/* 懸停最近節點提示（端點圓圈 / 中點三角） */}
            {hoverNode && <NodeMarker node={hoverNode} color="#10b981" />}

            {/* 拖曳時周圍亮起的靜止節點（端點圓圈 / 中點三角） */}
            {nearbyNodes.map((n, idx) => (
              <NodeMarker key={`t_${n.elId}_${n.kind}_${idx}`} node={n} color="#10b981" />
            ))}

            {/* 框選／移動物件自身靠近他物時亮起的端點與中點 */}
            {movingSnapNodes.map((n, idx) => (
              <NodeMarker key={`m_${n.elId}_${n.kind}_${idx}`} node={n} color="#f59e0b" />
            ))}

            {/* 網格點磁性吸附標記（僅於開啟網格且進入吸附半徑時顯示） */}
            {showGrid && gridSnapPoint && (
              <GridSnapMarker
                pt={gridSnapPoint}
                zoom={zoom}
                strong={gridSnapPoint.strong}
              />
            )}

            {/* 強力磁性吸附命中節點 */}
            {activeSnapNode && <NodeMarker node={activeSnapNode} color="#2563eb" strong />}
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
          }}
          className="no-print pointer-events-none absolute left-0 top-0 z-10 rounded will-change-transform border-[1.5px] border-dashed border-blue-600 bg-blue-600/[0.04]"
        />
      )}

      {/* AutoCAD 雙向框選框（獨立 GPU 合成 HTML 圖層，徹底杜絕 iPhone Chrome / WebKit SVG 虛線殘影） */}
      {marqueeOverlay && (
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(${marqueeOverlay.left.toFixed(1)}px, ${marqueeOverlay.top.toFixed(1)}px, 0) rotate(${canvasAngle.toFixed(2)}deg)`,
            width: `${Math.max(0, marqueeOverlay.width).toFixed(1)}px`,
            height: `${Math.max(0, marqueeOverlay.height).toFixed(1)}px`,
          }}
          className={`no-print pointer-events-none absolute left-0 top-0 z-20 will-change-transform ${
            marqueeOverlay.mode === 'WINDOW'
              ? 'border-[1.5px] border-solid border-blue-600 bg-blue-600/12'
              : 'border-[1.5px] border-dashed border-green-600 bg-green-600/12'
          }`}
        />
      )}

      {/* 浮動功能列（由父層傳入渲染，避免版面跳動） */}
      {children}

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
  isSingleSelected: boolean;
  hoveredHandleKey: string | null;
  scaleCtx: { scaleCm: number; scaleM: number };
  customBlocks: ReturnType<typeof useLibraryStore.getState>['customBlocks'];
}

function getEndpointVisualMetrics(lineWidth: number) {
  // 視覺端點外徑精準為線粗的 2 倍（outerDiameter = 2 * lineWidth → outerRadius = lineWidth）
  const safeW = Math.max(1.2, lineWidth);
  const strokeWidth = Math.max(0.6, Number((safeW * 0.36).toFixed(2)));
  const radius = Math.max(0.8, Number((safeW - strokeWidth / 2).toFixed(2)));
  const hitRadius = Math.max(9, safeW * 3);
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
  isSingleSelected,
  hoveredHandleKey,
  scaleCtx,
  customBlocks,
}: SingleOverlayProps) {
  const def = getDefById(el.defId, customBlocks);
  if (!def) return null;

  // 獨立直線：僅顯示高亮與端點伸縮手把（懸停端點時醒目發光提示，不變更鼠標圖樣）
  if (el.defId === 'draw_line') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const lineW = el.strokeWidth || 2.2;
    const ep = getEndpointVisualMetrics(lineW);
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
        {isSingleSelected && !el.locked && (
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

  // 可伸縮管線：顯示兩端伸縮手把（懸停端點時醒目發光提示，不變更鼠標圖樣）
  if (def.isScalablePipe) {
    const half = getPipeHalfPx(el, false, scaleCtx);
    const p1 = localToWorld(el, -half, 0);
    const p2 = localToWorld(el, half, 0);
    const lineW = getPipeLineWidth(el.defId, el.strokeWidth);
    const ep = getEndpointVisualMetrics(lineW);
    const h1 = hoveredHandleKey === 'pipe-1';
    const h2 = hoveredHandleKey === 'pipe-2';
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
        {isSingleSelected && !el.locked && (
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

  // 一般圖塊與圖框之外圍虛線選取框已移至 GPU 合成 HTML 疊層（selectedBoxOverlays），避免 iOS WebKit SVG 虛線殘影
  return null;
}

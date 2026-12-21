import {
  Check,
  Crosshair,
  GitCommitHorizontal,
  Hand,
  Minus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Tag,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { getBlockSvgContent, getDefById } from '../../data/blocks';
import {
  BlockBasicAttributesForm,
  BlockObjectAttributesForm,
  BlockTextAttributesForm,
  type BlockAttributesModalTarget,
} from './BlockAttributesModal';
import {
  extractBlockEditorGeometryPoints,
  type BlockGeometrySnapPoint,
} from '../../engine/blockGeometryExtractor';
import {
  buildTriAxisGuideLines,
  formatTriAxisDistanceMm,
  nudgePointAlongDelta,
  projectPointToTriAxis,
  TRI_AXIS_NUDGE_DIRECTIONS,
} from '../../engine/connectionPointTriAxis';
import {
  ensureConnectionPointGuides,
  getGuideDirectionOption,
  getNextGuideAngle,
  GUIDE_DIRECTION_OPTIONS,
  guideAngleToUnitVector,
  isAllowedGuideAngle,
  snapVectorToNearestGuideAngle,
  transformGuideAngle,
} from '../../engine/connectionGuide';
import {
  classifyBlockConnectionGenders,
  ensureConnectionPointGenders,
} from '../../engine/connectionPolarity';
import {
  getOrderedLibraryCategories,
  resolveEffectiveBlockDef,
  useLibraryStore,
} from '../../store/useLibraryStore';
import type {
  ConnectionGender,
  ConnectionPoint,
  GuideDirectionAngle,
  LibraryCategoryId,
} from '../../types/block';
import type { Point } from '../../types/element';
import { isImeComposingEvent } from '../../utils/inputGuards';

type EditorToolMode = 'PICK' | 'MIDPOINT_2PT' | 'TRI_AXIS' | 'POLARITY' | 'GUIDE' | 'PAN';

function TriAxisIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      {/* 水平軸 0° / 180° */}
      <line x1="1.5" y1="8" x2="14.5" y2="8" />
      {/* 垂直軸 90° / 270° */}
      <line x1="8" y1="1.5" x2="8" y2="14.5" />
      {/* 斜向軸 45°（右上） / 225°（左下）— 嚴格排除 135°/315° */}
      <line x1="3.1" y1="12.9" x2="12.9" y2="3.1" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

interface BlockConnectionEditorModalProps {
  defId: string | null;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

const VIEWPORT_W = 560;
const VIEWPORT_H = 400;

function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((deg % 360) + 360) % 360;
  const rounded = Number(wrapped.toFixed(2));
  return rounded === 360 ? 0 : rounded;
}

function rotatePoint(pt: Point, deg: number): Point {
  if (!deg) return { x: pt.x, y: pt.y };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: Number((pt.x * cos - pt.y * sin).toFixed(4)),
    y: Number((pt.x * sin + pt.y * cos).toFixed(4)),
  };
}

function createCpId(existing: ConnectionPoint[]): string {
  let idx = existing.length + 1;
  while (existing.some((c) => c.id === `cp_${idx}`)) {
    idx += 1;
  }
  return `cp_${idx}`;
}

export function BlockConnectionEditorModal({
  defId,
  onClose,
  onSaved,
}: BlockConnectionEditorModalProps) {
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const deletedBuiltinCategoryIds = useLibraryStore((s) => s.deletedBuiltinCategoryIds);
  const categoryListOrder = useLibraryStore((s) => s.categoryListOrder);
  const updateBlockMetadata = useLibraryStore((s) => s.updateBlockMetadata);
  const deleteBlock = useLibraryStore((s) => s.deleteBlock);

  const orderedCategories = useMemo(
    () =>
      getOrderedLibraryCategories(
        customCategories,
        deletedBuiltinCategoryIds,
        categoryListOrder
      ),
    [customCategories, deletedBuiltinCategoryIds, categoryListOrder]
  );

  const resolvedBlock = useMemo(() => {
    if (!defId) return null;
    const base = getDefById(defId, customBlocks);
    if (!base) return null;
    return resolveEffectiveBlockDef(base, blockMetadata, blockGroups);
  }, [defId, customBlocks, blockMetadata, blockGroups]);

  const basicAttributesTarget = useMemo<BlockAttributesModalTarget | null>(
    () => (resolvedBlock ? { kind: 'block', defId: resolvedBlock.id } : null),
    [resolvedBlock?.id]
  );

  const svgMarkup = useMemo(() => {
    if (!resolvedBlock) return '';
    return getBlockSvgContent(resolvedBlock, null, false, { scaleCm: 1, scaleM: 1 });
  }, [resolvedBlock]);

  // 僅在接續點編輯視窗開啟時臨時提取幾何端點與中點（關閉後徹底消失）
  const geomSnapPoints = useMemo<BlockGeometrySnapPoint[]>(() => {
    if (!resolvedBlock) return [];
    return extractBlockEditorGeometryPoints(resolvedBlock, { scaleCm: 1, scaleM: 1 });
  }, [resolvedBlock]);

  const [activeTab, setActiveTab] = useState<'attributes' | 'object' | 'text' | 'connections'>('attributes');
  const [blockNameInput, setBlockNameInput] = useState('');
  const [blockCategoryInput, setBlockCategoryInput] = useState<Exclude<LibraryCategoryId, 'FAVORITES'>>('PE');
  const [points, setPoints] = useState<ConnectionPoint[]>([]);
  const [isResizablePipe, setIsResizablePipe] = useState(false);
  const [blockAngle, setBlockAngle] = useState(0);
  const [angleDraft, setAngleDraft] = useState('0');
  const [toolMode, setToolMode] = useState<EditorToolMode>('PICK');
  const [midpointFirstPt, setMidpointFirstPt] = useState<Point | null>(null);
  const [triAxisRefPt, setTriAxisRefPt] = useState<Point | null>(null);
  const [triAxisDistanceInput, setTriAxisDistanceInput] = useState('');
  const [cursorLocal, setCursorLocal] = useState<Point | null>(null);
  const [cursorScreen, setCursorScreen] = useState<Point | null>(null);
  const [snappedGeom, setSnappedGeom] = useState<BlockGeometrySnapPoint | null>(null);
  const [hoveredCpId, setHoveredCpId] = useState<string | null>(null);
  const [hoveredRefCpId, setHoveredRefCpId] = useState<string | null>(null);
  const [selectedCpId, setSelectedCpId] = useState<string | null>(null);
  const [connectionSaveState, setConnectionSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const loadedBlockIdRef = useRef<string | null>(null);
  const lastAutoSavedSnapshotRef = useRef<string>('');
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resolvedBlockRef = useRef(resolvedBlock);
  resolvedBlockRef.current = resolvedBlock;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const isResizablePipeRef = useRef(isResizablePipe);
  isResizablePipeRef.current = isResizablePipe;
  const blockAngleRef = useRef(blockAngle);
  blockAngleRef.current = blockAngle;
  const blockNameInputRef = useRef(blockNameInput);
  blockNameInputRef.current = blockNameInput;
  const blockCategoryInputRef = useRef(blockCategoryInput);
  blockCategoryInputRef.current = blockCategoryInput;

  const flushConnectionAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const block = resolvedBlockRef.current;
    if (!block || loadedBlockIdRef.current !== block.id) return;
    const curPoints = pointsRef.current;
    const curPipe = isResizablePipeRef.current;
    if (curPipe && curPoints.length !== 2) return;

    const trimmedName = blockNameInputRef.current.trim() || block.name;
    const snapshot = {
      name: trimmedName,
      category: blockCategoryInputRef.current,
      connectionPoints: curPoints,
      isResizablePipe: curPipe,
      defaultAngle: blockAngleRef.current,
    };
    const serialized = JSON.stringify(snapshot);
    if (serialized === lastAutoSavedSnapshotRef.current) return;

    lastAutoSavedSnapshotRef.current = serialized;
    updateBlockMetadata(block.id, {
      ...snapshot,
      ...(curPipe ? { measureMode: 'METER' as const } : {}),
    });
    setConnectionSaveState('saved');
  }, [updateBlockMetadata]);

  const handleClose = useCallback(() => {
    if (activeTabRef.current === 'connections') {
      flushConnectionAutoSave();
    }
    onClose();
  }, [flushConnectionAutoSave, onClose]);

  const handleSwitchTab = useCallback(
    (nextTab: 'attributes' | 'object' | 'text' | 'connections') => {
      if (activeTabRef.current === 'connections' && nextTab !== 'connections') {
        flushConnectionAutoSave();
      }
      if (nextTab === 'connections' && resolvedBlockRef.current) {
        const blk = resolvedBlockRef.current;
        const syncedName = blk.name || '';
        const cat = blk.category;
        const syncedCategory =
          cat && cat !== '_DRAW_' && cat !== 'FAVORITES'
            ? (cat as Exclude<LibraryCategoryId, 'FAVORITES'>)
            : blockCategoryInputRef.current;
        setBlockNameInput(syncedName);
        setBlockCategoryInput(syncedCategory);
        blockNameInputRef.current = syncedName;
        blockCategoryInputRef.current = syncedCategory;
        lastAutoSavedSnapshotRef.current = JSON.stringify({
          name: syncedName.trim() || blk.name,
          category: syncedCategory,
          connectionPoints: pointsRef.current,
          isResizablePipe: isResizablePipeRef.current,
          defaultAngle: blockAngleRef.current,
        });
        setConnectionSaveState('idle');
      }
      setActiveTab(nextTab);
    },
    [flushConnectionAutoSave]
  );

  useEffect(() => {
    if (defId) {
      setActiveTab('attributes');
    }
  }, [defId]);

  const applyBlockAngle = useCallback((nextRawDeg: number) => {
    const normalized = normalizeAngleDeg(nextRawDeg);
    setBlockAngle(normalized);
    setAngleDraft(String(normalized));
    setMidpointFirstPt(null);
    setTriAxisRefPt(null);
    setTriAxisDistanceInput('');
    setSnappedGeom(null);
    setCursorLocal(null);
    setHoveredRefCpId(null);
    lastTriAxisCursorRef.current = null;
  }, []);

  const commitAngleDraft = useCallback(() => {
    const parsed = Number(angleDraft.trim());
    if (!Number.isFinite(parsed)) {
      setAngleDraft(String(blockAngle));
      return;
    }
    applyBlockAngle(parsed);
  }, [angleDraft, blockAngle, applyBlockAngle]);

  const viewGeomSnapPoints = useMemo<BlockGeometrySnapPoint[]>(() => {
    if (!blockAngle) return geomSnapPoints;
    return geomSnapPoints.map((gp) => ({
      ...gp,
      ...rotatePoint(gp, blockAngle),
    }));
  }, [geomSnapPoints, blockAngle]);

  const viewPoints = useMemo<ConnectionPoint[]>(() => {
    if (!blockAngle) return points;
    return points.map((cp) => ({
      ...cp,
      ...rotatePoint(cp, blockAngle),
    }));
  }, [points, blockAngle]);

  // 視口控制（支援滾輪局部縮放與拖曳平移）
  const [viewCenter, setViewCenter] = useState<Point>({ x: 0, y: 0 });
  const [viewZoom, setViewZoom] = useState(3.2);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [touchPickActive, setTouchPickActive] = useState(false);

  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const contentGroupRef = useRef<SVGGElement | null>(null);
  const lastTriAxisCursorRef = useRef<Point | null>(null);
  const touchPickRef = useRef<{ pointerId: number } | null>(null);
  const panStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCenter: Point;
  } | null>(null);
  const initialFitRef = useRef<{ center: Point; zoom: number }>({
    center: { x: 0, y: 0 },
    zoom: 3.2,
  });

  // 僅於開啟或切換不同圖塊時初始化既有的 connectionPoints 與 isResizablePipe，避免自動回存重繪打斷操作狀態
  useEffect(() => {
    if (!resolvedBlock) {
      loadedBlockIdRef.current = null;
      lastAutoSavedSnapshotRef.current = '';
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      return;
    }
    if (loadedBlockIdRef.current === resolvedBlock.id) return;
    loadedBlockIdRef.current = resolvedBlock.id;

    const rawPoints = Array.isArray(resolvedBlock.connectionPoints)
      ? resolvedBlock.connectionPoints.map((p) => ({ ...p }))
      : [];
    const { points: genderedPoints } = ensureConnectionPointGenders(rawPoints, {
      id: resolvedBlock.id,
      name: resolvedBlock.name,
      category: resolvedBlock.category,
      isResizablePipe: Boolean(resolvedBlock.isResizablePipe),
    });
    const { points: initialPoints } = ensureConnectionPointGuides(genderedPoints, {
      isResizablePipe: Boolean(resolvedBlock.isResizablePipe),
    });
    const initialAngle = normalizeAngleDeg(resolvedBlock.defaultAngle || 0);
    const initialCat =
      (resolvedBlock.category as Exclude<LibraryCategoryId, 'FAVORITES'>) || 'PE';
    const initialResizable = Boolean(resolvedBlock.isResizablePipe);

    setBlockNameInput(resolvedBlock.name);
    setBlockCategoryInput(initialCat);
    setPoints(initialPoints);
    setSelectedCpId(initialPoints[0]?.id ?? null);
    setIsResizablePipe(initialResizable);
    setBlockAngle(initialAngle);
    setAngleDraft(String(initialAngle));
    setToolMode('PICK');
    setMidpointFirstPt(null);
    setTriAxisRefPt(null);
    setTriAxisDistanceInput('');
    setHoveredCpId(null);
    setHoveredRefCpId(null);
    setCursorScreen(null);
    lastTriAxisCursorRef.current = null;
    setSnappedGeom(null);
    setConnectionSaveState('idle');

    pointsRef.current = initialPoints;
    isResizablePipeRef.current = initialResizable;
    blockAngleRef.current = initialAngle;
    blockNameInputRef.current = resolvedBlock.name;
    blockCategoryInputRef.current = initialCat;
    lastAutoSavedSnapshotRef.current = JSON.stringify({
      name: resolvedBlock.name.trim() || resolvedBlock.name,
      category: initialCat,
      connectionPoints: initialPoints,
      isResizablePipe: initialResizable,
      defaultAngle: initialAngle,
    });
  }, [resolvedBlock]);

  // 吸附設定頁籤任一變更於 200ms 防抖後即時自動回存
  useEffect(() => {
    if (!resolvedBlock || loadedBlockIdRef.current !== resolvedBlock.id) return;
    if (activeTab !== 'connections') return;
    if (
      points !== pointsRef.current ||
      blockNameInput !== blockNameInputRef.current ||
      blockCategoryInput !== blockCategoryInputRef.current
    ) {
      return;
    }
    if (isResizablePipe && points.length !== 2) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      return;
    }

    const trimmedName = blockNameInput.trim() || resolvedBlock.name;
    const serialized = JSON.stringify({
      name: trimmedName,
      category: blockCategoryInput,
      connectionPoints: points,
      isResizablePipe,
      defaultAngle: blockAngle,
    });
    if (serialized === lastAutoSavedSnapshotRef.current) return;

    setConnectionSaveState('saving');
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      flushConnectionAutoSave();
    }, 200);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    resolvedBlock,
    activeTab,
    points,
    isResizablePipe,
    blockAngle,
    blockNameInput,
    blockCategoryInput,
    flushConnectionAutoSave,
  ]);

  // 計算圖塊 SVG 包圍盒並自動置中縮放至最佳編輯倍率
  useLayoutEffect(() => {
    if (!resolvedBlock) return;
    const g = contentGroupRef.current;
    if (!g) return;
    try {
      const bb = g.getBBox();
      if (bb.width > 0 && bb.height > 0) {
        const cx = bb.x + bb.width / 2;
        const cy = bb.y + bb.height / 2;
        const padW = Math.max(bb.width / 0.75, 16);
        const padH = Math.max(bb.height / 0.75, 16);
        const fitZoom = Math.min(VIEWPORT_W / padW, VIEWPORT_H / padH, 16);
        const clampedZoom = Math.max(0.8, Number(fitZoom.toFixed(2)));
        initialFitRef.current = { center: { x: cx, y: cy }, zoom: clampedZoom };
        setViewCenter({ x: cx, y: cy });
        setViewZoom(clampedZoom);
      }
    } catch {
      initialFitRef.current = { center: { x: 0, y: 0 }, zoom: 3.2 };
      setViewCenter({ x: 0, y: 0 });
      setViewZoom(3.2);
    }
  }, [resolvedBlock?.id, svgMarkup, blockAngle]);

  const viewBoxParams = useMemo(() => {
    const w = VIEWPORT_W / viewZoom;
    const h = VIEWPORT_H / viewZoom;
    return {
      minX: viewCenter.x - w / 2,
      minY: viewCenter.y - h / 2,
      width: w,
      height: h,
    };
  }, [viewCenter, viewZoom]);

  const togglePointGender = useCallback((cpId: string) => {
    setPoints((prev) =>
      prev.map((p) => {
        if (p.id !== cpId) return p;
        const nextGender: ConnectionGender = p.gender === 'male' ? 'female' : 'male';
        return { ...p, gender: nextGender };
      })
    );
    setSelectedCpId(cpId);
  }, []);

  const setPointGuideAngle = useCallback((cpId: string, nextGuide: GuideDirectionAngle) => {
    setPoints((prev) =>
      prev.map((p) => (p.id === cpId ? { ...p, guideAngle: nextGuide } : p))
    );
    setSelectedCpId(cpId);
  }, []);

  const cyclePointGuideAngle = useCallback((cpId: string) => {
    setPoints((prev) =>
      prev.map((p) => {
        if (p.id !== cpId) return p;
        const nextGuide = getNextGuideAngle(p.guideAngle);
        return { ...p, guideAngle: nextGuide };
      })
    );
    setSelectedCpId(cpId);
  }, []);

  const focusPointInCanvas = useCallback(
    (pt: Point, alwaysCenter = false) => {
      const w = viewBoxParams.width;
      const h = viewBoxParams.height;
      // 預留上方標籤空間，略微將視角中心上移 6% 讓點位與上方膠囊同時置中
      const targetCenterY = pt.y - h * 0.06;
      if (alwaysCenter) {
        setViewCenter({ x: pt.x, y: targetCenterY });
        return;
      }
      const marginX = w * 0.2;
      const marginTop = h * 0.28;
      const marginBottom = h * 0.18;
      setViewCenter((prev) => {
        const minX = prev.x - w / 2 + marginX;
        const maxX = prev.x + w / 2 - marginX;
        const minY = prev.y - h / 2 + marginTop;
        const maxY = prev.y + h / 2 - marginBottom;
        let nextX = prev.x;
        let nextY = prev.y;
        if (pt.x < minX) nextX -= minX - pt.x;
        else if (pt.x > maxX) nextX += pt.x - maxX;
        if (pt.y < minY) nextY -= minY - pt.y;
        else if (pt.y > maxY) nextY += pt.y - maxY;
        if (nextX === prev.x && nextY === prev.y) return prev;
        return { x: nextX, y: nextY };
      });
    },
    [viewBoxParams.width, viewBoxParams.height]
  );

  const selectPointAndFocus = useCallback(
    (cp: ConnectionPoint) => {
      setSelectedCpId(cp.id);
      const viewPt = rotatePoint({ x: cp.x, y: cp.y }, blockAngle);
      focusPointInCanvas(viewPt, true);
    },
    [focusPointInCanvas, blockAngle]
  );

  const nudgeSelectedPoint = useCallback(
    (dx: number, dy: number) => {
      let movedViewPt: Point | null = null;
      setPoints((prev) => {
        if (prev.length === 0) return prev;
        const targetId =
          selectedCpId && prev.some((p) => p.id === selectedCpId)
            ? selectedCpId
            : prev[0].id;
        if (selectedCpId !== targetId) {
          setSelectedCpId(targetId);
        }
        return prev.map((cp) => {
          if (cp.id !== targetId) return cp;
          const viewCp = rotatePoint({ x: cp.x, y: cp.y }, blockAngle);
          const movedView = nudgePointAlongDelta(viewCp, dx, dy, 1);
          movedViewPt = movedView;
          const movedLocal = rotatePoint(movedView, -blockAngle);
          return {
            ...cp,
            x: Number(movedLocal.x.toFixed(2)),
            y: Number(movedLocal.y.toFixed(2)),
          };
        });
      });
      if (movedViewPt) {
        focusPointInCanvas(movedViewPt, false);
      }
    },
    [selectedCpId, focusPointInCanvas, blockAngle]
  );

  const addConnectionPoint = useCallback(
    (viewPt: Point) => {
      const localPt = rotatePoint(viewPt, -blockAngle);
      const rx = Number(localPt.x.toFixed(2));
      const ry = Number(localPt.y.toFixed(2));
      const dup = points.find((p) => Math.hypot(p.x - rx, p.y - ry) < 0.6);
      if (dup) {
        setSelectedCpId(dup.id);
        return;
      }
      const newId = createCpId(points);
      const defaults = classifyBlockConnectionGenders(
        {
          id: resolvedBlock?.id,
          name: resolvedBlock?.name,
          category: resolvedBlock?.category,
          isResizablePipe,
        },
        points.length + 1
      );
      const defaultGender: ConnectionGender = defaults[points.length] ?? 'female';
      setPoints((prev) => {
        const nextList: ConnectionPoint[] = [...prev, { id: newId, x: rx, y: ry, gender: defaultGender }];
        return ensureConnectionPointGuides(nextList, { isResizablePipe }).points;
      });
      setSelectedCpId(newId);
    },
    [points, resolvedBlock, isResizablePipe, blockAngle]
  );

  const parsedTriAxisDistance = useMemo<number | null>(() => {
    const trimmed = triAxisDistanceInput.trim();
    if (!trimmed) return null;
    const val = Number(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }, [triAxisDistanceInput]);

  const triAxisProjection = useMemo(() => {
    if (toolMode !== 'TRI_AXIS' || !triAxisRefPt) return null;
    const effectiveCursor =
      cursorLocal ??
      (parsedTriAxisDistance !== null
        ? (lastTriAxisCursorRef.current ?? { x: triAxisRefPt.x + 10, y: triAxisRefPt.y })
        : null);
    if (!effectiveCursor) return null;
    return projectPointToTriAxis(triAxisRefPt, effectiveCursor, {
      stepMm: 1,
      overrideDistanceMm: parsedTriAxisDistance,
    });
  }, [toolMode, triAxisRefPt, cursorLocal, parsedTriAxisDistance]);

  const triAxisGuideLines = useMemo(() => {
    if (toolMode !== 'TRI_AXIS' || !triAxisRefPt) return [];
    const span = Math.max(viewBoxParams.width, viewBoxParams.height) * 2.5 + 10000;
    return buildTriAxisGuideLines(triAxisRefPt, span);
  }, [toolMode, triAxisRefPt, viewBoxParams.width, viewBoxParams.height]);

  // 鍵盤支援：Esc 取消當前步驟或關閉、Space 暫時平移、三向選點第二階段鍵入距離 mm + Enter、方向鍵 1mm 微調選中接續點
  useEffect(() => {
    if (!defId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposingEvent(e)) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);

      if (e.code === 'Space' && !e.repeat && !isTyping) {
        setSpacePressed(true);
        return;
      }

      if (e.key === 'Escape') {
        if (isTyping) return;
        e.preventDefault();
        e.stopPropagation();
        if (triAxisRefPt) {
          setTriAxisRefPt(null);
          setTriAxisDistanceInput('');
        } else if (midpointFirstPt) {
          setMidpointFirstPt(null);
        } else {
          handleClose();
        }
        return;
      }

      // 三向選點第二階段：支援直接鍵入距離（mm）＋ Enter 沿當前吸附射線精準建立接續點
      if (!isTyping && toolMode === 'TRI_AXIS' && triAxisRefPt) {
        const hasMod = e.ctrlKey || e.metaKey || e.altKey;
        if (!hasMod && /^[0-9]$/.test(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          setTriAxisDistanceInput((prev) => {
            if (prev.length >= 8) return prev;
            return prev === '0' ? e.key : prev + e.key;
          });
          return;
        }
        if (!hasMod && e.key === '.') {
          e.preventDefault();
          e.stopPropagation();
          setTriAxisDistanceInput((prev) => {
            if (prev.includes('.')) return prev;
            return prev === '' ? '0.' : `${prev}.`;
          });
          return;
        }
        if (e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          setTriAxisDistanceInput((prev) => prev.slice(0, -1));
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (triAxisProjection) {
            addConnectionPoint(triAxisProjection.snappedPoint);
            setTriAxisRefPt(null);
            setTriAxisDistanceInput('');
          }
          return;
        }
      }

      if (
        !isTyping &&
        !triAxisRefPt &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        e.stopPropagation();
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        nudgeSelectedPoint(dx, dy);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    defId,
    midpointFirstPt,
    handleClose,
    nudgeSelectedPoint,
    toolMode,
    triAxisRefPt,
    triAxisProjection,
    addConnectionPoint,
  ]);

  const clientToLocal = useCallback(
    (clientX: number, clientY: number): Point | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      return {
        x: viewBoxParams.minX + nx * viewBoxParams.width,
        y: viewBoxParams.minY + ny * viewBoxParams.height,
      };
    },
    [viewBoxParams]
  );

  const clientToContainerScreen = useCallback((clientX: number, clientY: number): Point | null => {
    const container = canvasContainerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }, []);

  const localToContainerScreen = useCallback(
    (localPt: Point): Point | null => {
      const svg = svgRef.current;
      const container = canvasContainerRef.current;
      if (!svg || !container) return null;
      const svgRect = svg.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      if (svgRect.width <= 0 || svgRect.height <= 0) return null;
      const nx = (localPt.x - viewBoxParams.minX) / viewBoxParams.width;
      const ny = (localPt.y - viewBoxParams.minY) / viewBoxParams.height;
      return {
        x: svgRect.left - containerRect.left + nx * svgRect.width,
        y: svgRect.top - containerRect.top + ny * svgRect.height,
      };
    },
    [viewBoxParams]
  );

  const findNearestSnap = useCallback(
    (
      localPt: Point,
      isTouchPointer = false
    ): { geom: BlockGeometrySnapPoint | null; cpId: string | null } => {
      const svgWidth = svgRef.current?.getBoundingClientRect().width || VIEWPORT_W;
      const localPerCssPx = viewBoxParams.width / Math.max(120, svgWidth);

      const cpHitRadius = (isTouchPointer ? 22 : 11) * localPerCssPx;
      let hitCpId: string | null = null;
      let bestCpDist = cpHitRadius;
      for (const cp of viewPoints) {
        const d = Math.hypot(cp.x - localPt.x, cp.y - localPt.y);
        if (d < bestCpDist) {
          bestCpDist = d;
          hitCpId = cp.id;
        }
      }

      const snapRadius = (isTouchPointer ? 32 : 16) * localPerCssPx;
      const midpointPenalty = (isTouchPointer ? 12 : 3) * localPerCssPx;
      let bestGeom: BlockGeometrySnapPoint | null = null;
      let bestScore = Infinity;
      for (const gp of viewGeomSnapPoints) {
        const d = Math.hypot(gp.x - localPt.x, gp.y - localPt.y);
        if (d >= snapRadius) continue;
        // 端點優先於中點（避免短管段誤吸旁邊中點）
        const score = d + (gp.kind === 'midpoint' ? midpointPenalty : 0);
        if (score < bestScore) {
          bestScore = score;
          bestGeom = gp;
        }
      }

      return { geom: bestGeom, cpId: hitCpId };
    },
    [viewGeomSnapPoints, viewPoints, viewBoxParams.width]
  );

  if (!defId || !resolvedBlock) return null;

  const pipeRuleInvalid = isResizablePipe && points.length !== 2;

  const handleWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const anchor = clientToLocal(e.clientX, e.clientY);
    if (!anchor) return;
    const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    const nextZoom = Math.max(0.4, Math.min(20, Number((viewZoom * factor).toFixed(3))));
    if (nextZoom === viewZoom) return;
    const ratio = viewZoom / nextZoom;
    setViewCenter({
      x: anchor.x + (viewCenter.x - anchor.x) * ratio,
      y: anchor.y + (viewCenter.y - anchor.y) * ratio,
    });
    setViewZoom(nextZoom);
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const shouldPan = e.button === 1 || e.button === 2 || spacePressed || toolMode === 'PAN';
    if (shouldPan) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      panStateRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCenter: { ...viewCenter },
      };
      setIsPanning(true);
      return;
    }

    if (e.button !== 0) return;
    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';

    const updateTouchPreviewAt = (clientX: number, clientY: number) => {
      const targetClientY = clientY - 50;
      const localPt = clientToLocal(clientX, targetClientY);
      if (!localPt) return;
      const screenPt = clientToContainerScreen(clientX, targetClientY);
      if (screenPt) setCursorScreen(screenPt);

      if (toolMode === 'PICK') {
        const { geom, cpId } = findNearestSnap(localPt, true);
        setCursorLocal(geom ? { x: geom.x, y: geom.y } : localPt);
        setSnappedGeom(cpId ? null : geom);
        setHoveredCpId(cpId);
        setHoveredRefCpId(null);
        return;
      }

      if (toolMode === 'MIDPOINT_2PT') {
        const { geom } = findNearestSnap(localPt, true);
        setCursorLocal(geom ? { x: geom.x, y: geom.y } : localPt);
        setSnappedGeom(geom);
        setHoveredCpId(null);
        setHoveredRefCpId(null);
        return;
      }

      if (toolMode === 'TRI_AXIS') {
        if (!triAxisRefPt) {
          const { geom, cpId } = findNearestSnap(localPt, true);
          const hitCp = cpId ? viewPoints.find((p) => p.id === cpId) : null;
          setCursorLocal(
            hitCp
              ? { x: hitCp.x, y: hitCp.y }
              : geom
                ? { x: geom.x, y: geom.y }
                : localPt
          );
          setHoveredRefCpId(cpId);
          setSnappedGeom(cpId ? null : geom);
          setHoveredCpId(null);
        } else {
          lastTriAxisCursorRef.current = localPt;
          const proj = projectPointToTriAxis(triAxisRefPt, localPt, {
            stepMm: 1,
            overrideDistanceMm: parsedTriAxisDistance,
          });
          setCursorLocal(proj.snappedPoint);
          setSnappedGeom(null);
          setHoveredCpId(null);
          setHoveredRefCpId(null);
        }
      }
    };

    // 手機版／觸控統一採用「按住滑動磁吸預覽（準星上移 50px 避開手指）→ 放開才確認選取／建立」
    if (
      isTouch &&
      (toolMode === 'PICK' || toolMode === 'MIDPOINT_2PT' || toolMode === 'TRI_AXIS')
    ) {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      touchPickRef.current = { pointerId: e.pointerId };
      setTouchPickActive(true);
      updateTouchPreviewAt(e.clientX, e.clientY);
      return;
    }

    const localPt = clientToLocal(e.clientX, e.clientY);
    if (!localPt) return;
    const screenPt = clientToContainerScreen(e.clientX, e.clientY);
    setCursorLocal(localPt);
    if (screenPt) setCursorScreen(screenPt);

    const { geom, cpId } = findNearestSnap(localPt, isTouch);

    if (toolMode === 'PICK') {
      // 滑鼠點擊既有接續點 → 直接刪除該點
      if (cpId) {
        setPoints((prev) => {
          const next = prev.filter((p) => p.id !== cpId);
          if (selectedCpId === cpId) {
            setSelectedCpId(next[0]?.id ?? null);
          }
          return next;
        });
        setHoveredCpId(null);
        return;
      }
      const targetPt = geom ? { x: geom.x, y: geom.y } : localPt;
      addConnectionPoint(targetPt);
      return;
    }

    if (toolMode === 'POLARITY') {
      if (cpId) {
        togglePointGender(cpId);
      }
      return;
    }

    if (toolMode === 'GUIDE') {
      if (cpId) {
        cyclePointGuideAngle(cpId);
      }
      return;
    }

    if (toolMode === 'MIDPOINT_2PT') {
      const picked = geom ? { x: geom.x, y: geom.y } : localPt;
      if (!midpointFirstPt) {
        setMidpointFirstPt(picked);
      } else {
        const mid: Point = {
          x: (midpointFirstPt.x + picked.x) / 2,
          y: (midpointFirstPt.y + picked.y) / 2,
        };
        addConnectionPoint(mid);
        setMidpointFirstPt(null);
      }
      return;
    }

    if (toolMode === 'TRI_AXIS') {
      // 第一階段：選取參考點（優先鎖點已設接續點 → 幾何端點／中點 → 任意位置；不刪除既有接續點）
      if (!triAxisRefPt) {
        const hitCp = cpId ? viewPoints.find((p) => p.id === cpId) : null;
        const picked: Point = hitCp
          ? { x: hitCp.x, y: hitCp.y }
          : geom
            ? { x: geom.x, y: geom.y }
            : localPt;
        const refPt: Point = {
          x: Number(picked.x.toFixed(2)),
          y: Number(picked.y.toFixed(2)),
        };
        setTriAxisRefPt(refPt);
        setTriAxisDistanceInput('');
        setSnappedGeom(null);
        setHoveredCpId(null);
        setHoveredRefCpId(null);
        lastTriAxisCursorRef.current = refPt;
        return;
      }

      // 第二階段：沿三向輔助虛線正交投影並建立新接續點，完成後自動重置回第一階段
      const proj = projectPointToTriAxis(triAxisRefPt, localPt, {
        stepMm: 1,
        overrideDistanceMm: parsedTriAxisDistance,
      });
      addConnectionPoint(proj.snappedPoint);
      setTriAxisRefPt(null);
      setTriAxisDistanceInput('');
      lastTriAxisCursorRef.current = null;
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (panStateRef.current) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPx = e.clientX - panStateRef.current.startClientX;
      const dyPx = e.clientY - panStateRef.current.startClientY;
      setViewCenter({
        x: panStateRef.current.startCenter.x - (dxPx / rect.width) * viewBoxParams.width,
        y: panStateRef.current.startCenter.y - (dyPx / rect.height) * viewBoxParams.height,
      });
      return;
    }

    if (touchPickRef.current && touchPickRef.current.pointerId === e.pointerId) {
      e.preventDefault();
      const targetClientY = e.clientY - 50;
      const localPt = clientToLocal(e.clientX, targetClientY);
      if (!localPt) return;
      const screenPt = clientToContainerScreen(e.clientX, targetClientY);
      if (screenPt) setCursorScreen(screenPt);

      if (toolMode === 'PICK') {
        const { geom, cpId } = findNearestSnap(localPt, true);
        setCursorLocal(geom ? { x: geom.x, y: geom.y } : localPt);
        setSnappedGeom(cpId ? null : geom);
        setHoveredCpId(cpId);
        setHoveredRefCpId(null);
      } else if (toolMode === 'MIDPOINT_2PT') {
        const { geom } = findNearestSnap(localPt, true);
        setCursorLocal(geom ? { x: geom.x, y: geom.y } : localPt);
        setSnappedGeom(geom);
        setHoveredCpId(null);
        setHoveredRefCpId(null);
      } else if (toolMode === 'TRI_AXIS') {
        if (!triAxisRefPt) {
          const { geom, cpId } = findNearestSnap(localPt, true);
          const hitCp = cpId ? viewPoints.find((p) => p.id === cpId) : null;
          setCursorLocal(
            hitCp
              ? { x: hitCp.x, y: hitCp.y }
              : geom
                ? { x: geom.x, y: geom.y }
                : localPt
          );
          setHoveredRefCpId(cpId);
          setSnappedGeom(cpId ? null : geom);
          setHoveredCpId(null);
        } else {
          lastTriAxisCursorRef.current = localPt;
          const proj = projectPointToTriAxis(triAxisRefPt, localPt, {
            stepMm: 1,
            overrideDistanceMm: parsedTriAxisDistance,
          });
          setCursorLocal(proj.snappedPoint);
          setSnappedGeom(null);
          setHoveredCpId(null);
          setHoveredRefCpId(null);
        }
      }
      return;
    }

    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const localPt = clientToLocal(e.clientX, e.clientY);
    if (!localPt) return;
    setCursorLocal(localPt);
    const screenPt = clientToContainerScreen(e.clientX, e.clientY);
    if (screenPt) setCursorScreen(screenPt);

    if (toolMode === 'TRI_AXIS') {
      if (triAxisRefPt) {
        lastTriAxisCursorRef.current = localPt;
        setSnappedGeom(null);
        setHoveredCpId(null);
        setHoveredRefCpId(null);
      } else {
        const { geom, cpId } = findNearestSnap(localPt, isTouch);
        setHoveredRefCpId(cpId);
        setSnappedGeom(cpId ? null : geom);
        setHoveredCpId(null);
      }
      return;
    }

    const { geom, cpId } = findNearestSnap(localPt, isTouch);
    setSnappedGeom(geom);
    setHoveredCpId(toolMode === 'PICK' ? cpId : null);
    setHoveredRefCpId(null);
  };

  const handlePointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (panStateRef.current && panStateRef.current.pointerId === e.pointerId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      panStateRef.current = null;
      setIsPanning(false);
      return;
    }

    if (touchPickRef.current && touchPickRef.current.pointerId === e.pointerId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      touchPickRef.current = null;
      setTouchPickActive(false);

      const targetClientY = e.clientY - 50;
      const localPt = clientToLocal(e.clientX, targetClientY);
      if (localPt) {
        if (toolMode === 'PICK') {
          const { geom, cpId } = findNearestSnap(localPt, true);
          if (cpId) {
            setPoints((prev) => {
              const next = prev.filter((p) => p.id !== cpId);
              if (selectedCpId === cpId) {
                setSelectedCpId(next[0]?.id ?? null);
              }
              return next;
            });
          } else {
            const targetPt = geom ? { x: geom.x, y: geom.y } : localPt;
            addConnectionPoint(targetPt);
          }
        } else if (toolMode === 'MIDPOINT_2PT') {
          const { geom } = findNearestSnap(localPt, true);
          const picked = geom ? { x: geom.x, y: geom.y } : localPt;
          if (!midpointFirstPt) {
            setMidpointFirstPt(picked);
          } else {
            const mid: Point = {
              x: (midpointFirstPt.x + picked.x) / 2,
              y: (midpointFirstPt.y + picked.y) / 2,
            };
            addConnectionPoint(mid);
            setMidpointFirstPt(null);
          }
        } else if (toolMode === 'TRI_AXIS') {
          if (!triAxisRefPt) {
            const { geom, cpId } = findNearestSnap(localPt, true);
            const hitCp = cpId ? viewPoints.find((p) => p.id === cpId) : null;
            const picked: Point = hitCp
              ? { x: hitCp.x, y: hitCp.y }
              : geom
                ? { x: geom.x, y: geom.y }
                : localPt;
            const refPt: Point = {
              x: Number(picked.x.toFixed(2)),
              y: Number(picked.y.toFixed(2)),
            };
            setTriAxisRefPt(refPt);
            setTriAxisDistanceInput('');
            lastTriAxisCursorRef.current = refPt;
          } else {
            const proj = projectPointToTriAxis(triAxisRefPt, localPt, {
              stepMm: 1,
              overrideDistanceMm: parsedTriAxisDistance,
            });
            addConnectionPoint(proj.snappedPoint);
            setTriAxisRefPt(null);
            setTriAxisDistanceInput('');
            lastTriAxisCursorRef.current = null;
          }
        }
      }
      setSnappedGeom(null);
      setHoveredCpId(null);
      setHoveredRefCpId(null);
      setCursorLocal(null);
      setCursorScreen(null);
    }
  };

  const activeTargetPt: Point | null = snappedGeom
    ? { x: snappedGeom.x, y: snappedGeom.y }
    : cursorLocal;

  const midpointPreview: Point | null =
    toolMode === 'MIDPOINT_2PT' && midpointFirstPt && activeTargetPt
      ? {
          x: (midpointFirstPt.x + activeTargetPt.x) / 2,
          y: (midpointFirstPt.y + activeTargetPt.y) / 2,
        }
      : null;

  const hoveredRefCp =
    toolMode === 'TRI_AXIS' && !triAxisRefPt && hoveredRefCpId
      ? (viewPoints.find((p) => p.id === hoveredRefCpId) ?? null)
      : null;

  const invZoom = 1 / Math.max(0.4, viewZoom);
  const geomDotR = 3.2 * invZoom;
  const cpDotR = 5.4 * invZoom;
  const strokeUnit = 1.4 * invZoom;

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[90dvh] sm:max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Crosshair className="w-4 h-4 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-800 truncate">
                圖塊編輯與接續點設定 — {resolvedBlock.name}
              </h3>
              <p className="text-[11px] text-slate-500">
                變更即時自動儲存 · 可修改名稱／分類、設定接續點公母極性，或刪除此圖塊
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="關閉視窗"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 四分頁標籤列（基本屬性 / 物件屬性 / 文字屬性 / 吸附設定） */}
        <div className="px-4 py-2 border-b border-slate-200 bg-white shrink-0">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80">
            <button
              type="button"
              onClick={() => handleSwitchTab('attributes')}
              aria-selected={activeTab === 'attributes'}
              className={`py-1.5 px-1 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                activeTab === 'attributes'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Tag className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>基本屬性</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('object')}
              aria-selected={activeTab === 'object'}
              className={`py-1.5 px-1 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                activeTab === 'object'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>物件屬性</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('text')}
              aria-selected={activeTab === 'text'}
              className={`py-1.5 px-1 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                activeTab === 'text'
                  ? 'bg-white text-amber-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Type className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>文字屬性</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('connections')}
              aria-selected={activeTab === 'connections'}
              className={`py-1.5 px-1 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                activeTab === 'connections'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>吸附設定</span>
            </button>
          </div>
        </div>

        {activeTab === 'attributes' ? (
          <div className="p-4 overflow-y-auto flex-1">
            {basicAttributesTarget && (
              <BlockBasicAttributesForm
                target={basicAttributesTarget}
                onSaved={onSaved}
              />
            )}
          </div>
        ) : activeTab === 'object' ? (
          <div className="p-4 overflow-y-auto flex-1">
            <BlockObjectAttributesForm defId={resolvedBlock.id} onSaved={onSaved} />
          </div>
        ) : activeTab === 'text' ? (
          <div className="p-4 overflow-y-auto flex-1">
            <BlockTextAttributesForm defId={resolvedBlock.id} onSaved={onSaved} />
          </div>
        ) : (
        <>
        {/* 名稱與分類快速編輯列 */}
        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50/60 flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 flex-1 min-w-[160px]">
            <span className="text-[11px] font-semibold text-slate-600 shrink-0">名稱</span>
            <input
              type="text"
              value={blockNameInput}
              onChange={(e) => setBlockNameInput(e.target.value)}
              placeholder="輸入圖塊名稱"
              className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
            />
          </label>
          <label className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-semibold text-slate-600 shrink-0">分類</span>
            <select
              value={blockCategoryInput}
              onChange={(e) =>
                setBlockCategoryInput(e.target.value as Exclude<LibraryCategoryId, 'FAVORITES'>)
              }
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
            >
              {orderedCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Toolbar */}
        <div className="px-4 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setToolMode('PICK');
                setMidpointFirstPt(null);
                setTriAxisRefPt(null);
                setTriAxisDistanceInput('');
                setHoveredRefCpId(null);
              }}
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition border ${
                toolMode === 'PICK'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>單點鎖點（端點／中點）</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolMode('MIDPOINT_2PT');
                setMidpointFirstPt(null);
                setTriAxisRefPt(null);
                setTriAxisDistanceInput('');
                setHoveredCpId(null);
                setHoveredRefCpId(null);
              }}
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition border ${
                toolMode === 'MIDPOINT_2PT'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <GitCommitHorizontal className="w-3.5 h-3.5" />
              <span>兩點取中點（雙線管口）</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolMode('TRI_AXIS');
                setMidpointFirstPt(null);
                setTriAxisRefPt(null);
                setTriAxisDistanceInput('');
                setHoveredCpId(null);
                setHoveredRefCpId(null);
              }}
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition border ${
                toolMode === 'TRI_AXIS'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <TriAxisIcon className="w-3.5 h-3.5" />
              <span>三向選點</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolMode('POLARITY');
                setMidpointFirstPt(null);
                setTriAxisRefPt(null);
                setTriAxisDistanceInput('');
                setHoveredCpId(null);
                setHoveredRefCpId(null);
              }}
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition border ${
                toolMode === 'POLARITY'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
              title="點擊畫布上的接續點快速切換公／母"
            >
              <span className="text-[11px] font-bold">公/母</span>
              <span>切換公／母</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolMode('GUIDE');
                setMidpointFirstPt(null);
                setTriAxisRefPt(null);
                setTriAxisDistanceInput('');
                setHoveredCpId(null);
                setHoveredRefCpId(null);
              }}
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition border ${
                toolMode === 'GUIDE'
                  ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
              title="點擊畫布上的接續點循環切換 6 向導引線方向"
            >
              <span className="text-[11px] font-bold">↗</span>
              <span>導引線</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolMode('PAN');
                setMidpointFirstPt(null);
                setTriAxisRefPt(null);
                setTriAxisDistanceInput('');
                setHoveredCpId(null);
                setHoveredRefCpId(null);
              }}
              className={`px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1 transition border ${
                toolMode === 'PAN'
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              <span>平移</span>
            </button>
            <div className="flex items-center gap-1 pl-1 ml-0.5 border-l border-slate-200">
              <button
                type="button"
                onClick={() => applyBlockAngle(blockAngle - 90)}
                className="px-2 py-1.5 rounded-lg font-medium flex items-center gap-1 transition border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:scale-95"
                title="逆時針旋轉 90°"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>-90°</span>
              </button>
              <label
                className="flex items-center gap-0.5 px-1.5 h-7 rounded-lg border border-slate-200 bg-slate-50/70 text-[11px] font-mono text-slate-700"
                title="輸入任意旋轉角度（度），按 Enter 套用"
              >
                <input
                  type="number"
                  step="any"
                  value={angleDraft}
                  onChange={(e) => setAngleDraft(e.target.value)}
                  onBlur={commitAngleDraft}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitAngleDraft();
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  aria-label="圖塊旋轉角度"
                  className="w-10 bg-transparent text-center font-mono text-[11px] font-semibold text-slate-800 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="text-slate-400 select-none">°</span>
              </label>
              <button
                type="button"
                onClick={() => applyBlockAngle(blockAngle + 90)}
                className="px-2 py-1.5 rounded-lg font-medium flex items-center gap-1 transition border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:scale-95"
                title="順時針旋轉 90°"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>+90°</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewZoom((z) => Math.max(0.4, Number((z / 1.25).toFixed(2))))}
              className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50"
              title="縮小"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-slate-500 w-12 text-center">
              {Math.round(viewZoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setViewZoom((z) => Math.min(20, Number((z * 1.25).toFixed(2))))}
              className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50"
              title="放大"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setViewCenter({ ...initialFitRef.current.center });
                setViewZoom(initialFitRef.current.zoom);
              }}
              className="px-2 h-7 rounded-lg border border-slate-200 flex items-center gap-1 text-[11px] text-slate-600 hover:bg-slate-50"
              title="重置視角"
            >
              <RotateCcw className="w-3 h-3" />
              <span>重置</span>
            </button>
          </div>
        </div>

        {/* Main Workspace + Right Sidebar */}
        <div
          style={{ WebkitOverflowScrolling: 'touch' }}
          className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-y-auto sm:overflow-hidden overscroll-contain pb-4 sm:pb-0"
        >
          {/* Left / Top Column: Interactive SVG Editor Canvas + 6-Way 1mm Nudge Bar */}
          <div className="flex flex-col sm:flex-1 sm:min-w-0 shrink-0 sm:shrink">
            <div
              ref={canvasContainerRef}
              className="relative h-[220px] sm:h-auto sm:flex-1 bg-slate-100/80 sm:min-h-[340px] shrink-0 sm:shrink select-none overflow-hidden"
            >
            <svg
              ref={svgRef}
              viewBox={`${viewBoxParams.minX.toFixed(2)} ${viewBoxParams.minY.toFixed(2)} ${viewBoxParams.width.toFixed(2)} ${viewBoxParams.height.toFixed(2)}`}
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={() => {
                touchPickRef.current = null;
                setTouchPickActive(false);
                panStateRef.current = null;
                setIsPanning(false);
                setCursorLocal(null);
                setCursorScreen(null);
                setSnappedGeom(null);
                setHoveredCpId(null);
                setHoveredRefCpId(null);
              }}
              onPointerLeave={() => {
                if (touchPickRef.current) return;
                setCursorLocal(null);
                setCursorScreen(null);
                setSnappedGeom(null);
                setHoveredCpId(null);
                setHoveredRefCpId(null);
              }}
              onContextMenu={(e) => e.preventDefault()}
              style={{
                touchAction:
                  isPanning ||
                  toolMode === 'PAN' ||
                  toolMode === 'PICK' ||
                  toolMode === 'MIDPOINT_2PT' ||
                  toolMode === 'TRI_AXIS'
                    ? 'none'
                    : 'pan-y',
              }}
              className={`w-full h-full block ${
                isPanning || spacePressed || toolMode === 'PAN'
                  ? 'cursor-grab active:cursor-grabbing'
                  : hoveredCpId || hoveredRefCp
                    ? 'cursor-pointer'
                    : 'cursor-crosshair'
              }`}
            >
              <defs>
                <pattern
                  id="cp-editor-grid"
                  width="10"
                  height="10"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 10 0 L 0 0 0 10"
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth={0.5 * invZoom}
                    strokeOpacity={0.65}
                  />
                </pattern>
              </defs>

              {/* 背景淡格線 */}
              <rect
                x={viewBoxParams.minX - viewBoxParams.width}
                y={viewBoxParams.minY - viewBoxParams.height}
                width={viewBoxParams.width * 3}
                height={viewBoxParams.height * 3}
                fill="url(#cp-editor-grid)"
              />

              {/* 原點十字基準線 */}
              <line
                x1={-10000}
                y1={0}
                x2={10000}
                y2={0}
                stroke="#94a3b8"
                strokeWidth={0.6 * invZoom}
                strokeDasharray={`${3 * invZoom} ${3 * invZoom}`}
                strokeOpacity={0.45}
              />
              <line
                x1={0}
                y1={-10000}
                x2={0}
                y2={10000}
                stroke="#94a3b8"
                strokeWidth={0.6 * invZoom}
                strokeDasharray={`${3 * invZoom} ${3 * invZoom}`}
                strokeOpacity={0.45}
              />

              {/* 圖塊原始向量圖形（套用預設旋轉角度預覽） */}
              <g ref={contentGroupRef}>
                <g
                  transform={blockAngle ? `rotate(${blockAngle})` : undefined}
                  dangerouslySetInnerHTML={{ __html: svgMarkup }}
                />
              </g>

              {/* 若勾選管段且有 2 個接續點：顯示管軸延伸方向預覽 A → B */}
              {isResizablePipe && viewPoints.length === 2 && (
                <g className="pointer-events-none">
                  <line
                    x1={viewPoints[0].x}
                    y1={viewPoints[0].y}
                    x2={viewPoints[1].x}
                    y2={viewPoints[1].y}
                    stroke="#2563eb"
                    strokeWidth={1.8 * invZoom}
                    strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                    strokeOpacity={0.8}
                  />
                </g>
              )}

              {/* 方案 A：臨時顯示圖塊內部所有幾何端點（藍圓）與中點（琥珀方塊） */}
              <g className="pointer-events-none">
                {viewGeomSnapPoints.map((gp, idx) => {
                  const isSnapped =
                    snappedGeom &&
                    Math.abs(snappedGeom.x - gp.x) < 0.01 &&
                    Math.abs(snappedGeom.y - gp.y) < 0.01;
                  if (gp.kind === 'endpoint') {
                    return (
                      <circle
                        key={`g_ep_${idx}`}
                        cx={gp.x}
                        cy={gp.y}
                        r={isSnapped ? geomDotR * 1.6 : geomDotR}
                        fill={isSnapped ? '#2563eb' : '#ffffff'}
                        stroke="#2563eb"
                        strokeWidth={strokeUnit}
                        opacity={isSnapped ? 1 : 0.78}
                      />
                    );
                  }
                  const hs = (isSnapped ? geomDotR * 1.4 : geomDotR * 0.95);
                  return (
                    <rect
                      key={`g_mp_${idx}`}
                      x={gp.x - hs}
                      y={gp.y - hs}
                      width={hs * 2}
                      height={hs * 2}
                      transform={`rotate(45 ${gp.x} ${gp.y})`}
                      fill={isSnapped ? '#d97706' : '#fef3c7'}
                      stroke="#d97706"
                      strokeWidth={strokeUnit}
                      opacity={isSnapped ? 1 : 0.78}
                    />
                  );
                })}
              </g>

              {/* 高亮鎖點光環 */}
              {snappedGeom && !hoveredCpId && !hoveredRefCp && toolMode !== 'PAN' && (
                <g className="pointer-events-none">
                  <circle
                    cx={snappedGeom.x}
                    cy={snappedGeom.y}
                    r={10 * invZoom}
                    fill={snappedGeom.kind === 'endpoint' ? '#2563eb' : '#d97706'}
                    fillOpacity={0.18}
                    stroke={snappedGeom.kind === 'endpoint' ? '#2563eb' : '#d97706'}
                    strokeWidth={1.3 * invZoom}
                  />
                </g>
              )}

              {/* 手機版按住滑動磁吸準星預覽（上移 50px 避開手指遮擋，放開才確認） */}
              {touchPickActive &&
                (toolMode === 'PICK' || toolMode === 'MIDPOINT_2PT' || toolMode === 'TRI_AXIS') &&
                cursorLocal &&
                (() => {
                  const targetX = snappedGeom ? snappedGeom.x : cursorLocal.x;
                  const targetY = snappedGeom ? snappedGeom.y : cursorLocal.y;
                  const crossColor = hoveredCpId
                    ? '#dc2626'
                    : hoveredRefCp
                      ? '#0284c7'
                      : snappedGeom
                        ? snappedGeom.kind === 'endpoint'
                          ? '#2563eb'
                          : '#d97706'
                        : '#059669';
                  const arm = 12 * invZoom;
                  return (
                    <g className="pointer-events-none">
                      <circle
                        cx={targetX}
                        cy={targetY}
                        r={13 * invZoom}
                        fill={crossColor}
                        fillOpacity={0.12}
                        stroke={crossColor}
                        strokeWidth={1.5 * invZoom}
                        strokeDasharray={
                          snappedGeom || hoveredCpId || hoveredRefCp
                            ? undefined
                            : `${3 * invZoom} ${2 * invZoom}`
                        }
                      />
                      <line
                        x1={targetX - arm}
                        y1={targetY}
                        x2={targetX + arm}
                        y2={targetY}
                        stroke={crossColor}
                        strokeWidth={1.4 * invZoom}
                      />
                      <line
                        x1={targetX}
                        y1={targetY - arm}
                        x2={targetX}
                        y2={targetY + arm}
                        stroke={crossColor}
                        strokeWidth={1.4 * invZoom}
                      />
                      <circle
                        cx={targetX}
                        cy={targetY}
                        r={3.2 * invZoom}
                        fill={crossColor}
                        stroke="#ffffff"
                        strokeWidth={1.2 * invZoom}
                      />
                    </g>
                  );
                })()}

              {/* 三向選點第一階段：游標鎖定既有接續點作為參考點的高亮光環 */}
              {hoveredRefCp && (
                <g className="pointer-events-none">
                  <circle
                    cx={hoveredRefCp.x}
                    cy={hoveredRefCp.y}
                    r={14 * invZoom}
                    fill="#0ea5e9"
                    fillOpacity={0.18}
                    stroke="#0284c7"
                    strokeWidth={1.7 * invZoom}
                    strokeDasharray={`${3.5 * invZoom} ${2.5 * invZoom}`}
                  />
                </g>
              )}

              {/* 方案 B：兩點取中點輔助線與中點即時預覽 */}
              {toolMode === 'MIDPOINT_2PT' && midpointFirstPt && (
                <g className="pointer-events-none">
                  <circle
                    cx={midpointFirstPt.x}
                    cy={midpointFirstPt.y}
                    r={5 * invZoom}
                    fill="#2563eb"
                    stroke="#ffffff"
                    strokeWidth={1.4 * invZoom}
                  />
                  <text
                    x={midpointFirstPt.x}
                    y={midpointFirstPt.y - 9 * invZoom}
                    textAnchor="middle"
                    fontSize={10 * invZoom}
                    fontWeight={800}
                    fill="#1d4ed8"
                  >
                    P1
                  </text>
                  {activeTargetPt && (
                    <>
                      <line
                        x1={midpointFirstPt.x}
                        y1={midpointFirstPt.y}
                        x2={activeTargetPt.x}
                        y2={activeTargetPt.y}
                        stroke="#2563eb"
                        strokeWidth={1.4 * invZoom}
                        strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
                      />
                      {midpointPreview && (
                        <>
                          <circle
                            cx={midpointPreview.x}
                            cy={midpointPreview.y}
                            r={9 * invZoom}
                            fill="#10b981"
                            fillOpacity={0.22}
                          />
                          <circle
                            cx={midpointPreview.x}
                            cy={midpointPreview.y}
                            r={4.8 * invZoom}
                            fill="#10b981"
                            stroke="#ffffff"
                            strokeWidth={1.4 * invZoom}
                          />
                        </>
                      )}
                    </>
                  )}
                </g>
              )}

              {/* 三向選點第二階段：嚴格三向輔助虛線（0°/180°、90°/270°、45°/225°）、參考點基準環與預覽接續點 */}
              {toolMode === 'TRI_AXIS' && triAxisRefPt && (
                <g className="pointer-events-none" data-tri-axis-overlay="true">
                  {triAxisGuideLines.map((line) => {
                    const isActive = triAxisProjection?.axis === line.id;
                    return (
                      <line
                        key={line.id}
                        data-tri-axis-line={line.id}
                        x1={line.x1}
                        y1={line.y1}
                        x2={line.x2}
                        y2={line.y2}
                        stroke={isActive ? '#059669' : '#0ea5e9'}
                        strokeWidth={(isActive ? 1.7 : 1.05) * invZoom}
                        strokeDasharray={
                          isActive
                            ? `${6 * invZoom} ${3.5 * invZoom}`
                            : `${5 * invZoom} ${4 * invZoom}`
                        }
                        strokeOpacity={isActive ? 0.92 : 0.48}
                      />
                    );
                  })}

                  {/* 參考點 → 預覽接續點的實際量測線段 */}
                  {triAxisProjection && triAxisProjection.distanceMm > 0 && (
                    <line
                      x1={triAxisRefPt.x}
                      y1={triAxisRefPt.y}
                      x2={triAxisProjection.snappedPoint.x}
                      y2={triAxisProjection.snappedPoint.y}
                      stroke="#10b981"
                      strokeWidth={2 * invZoom}
                      strokeOpacity={0.92}
                    />
                  )}

                  {/* 參考基準標記環 */}
                  <circle
                    cx={triAxisRefPt.x}
                    cy={triAxisRefPt.y}
                    r={11.5 * invZoom}
                    fill="#0ea5e9"
                    fillOpacity={0.14}
                    stroke="#0284c7"
                    strokeWidth={1.6 * invZoom}
                  />
                  <line
                    x1={triAxisRefPt.x - 6 * invZoom}
                    y1={triAxisRefPt.y}
                    x2={triAxisRefPt.x + 6 * invZoom}
                    y2={triAxisRefPt.y}
                    stroke="#0284c7"
                    strokeWidth={1.1 * invZoom}
                  />
                  <line
                    x1={triAxisRefPt.x}
                    y1={triAxisRefPt.y - 6 * invZoom}
                    x2={triAxisRefPt.x}
                    y2={triAxisRefPt.y + 6 * invZoom}
                    stroke="#0284c7"
                    strokeWidth={1.1 * invZoom}
                  />
                  <circle
                    cx={triAxisRefPt.x}
                    cy={triAxisRefPt.y}
                    r={3.8 * invZoom}
                    fill="#0284c7"
                    stroke="#ffffff"
                    strokeWidth={1.3 * invZoom}
                  />

                  {/* 吸附預覽接續點圓圈 */}
                  {triAxisProjection && (
                    <>
                      <circle
                        cx={triAxisProjection.snappedPoint.x}
                        cy={triAxisProjection.snappedPoint.y}
                        r={9.5 * invZoom}
                        fill="#10b981"
                        fillOpacity={0.24}
                        stroke="#059669"
                        strokeWidth={1.3 * invZoom}
                      />
                      <circle
                        cx={triAxisProjection.snappedPoint.x}
                        cy={triAxisProjection.snappedPoint.y}
                        r={cpDotR}
                        fill="#10b981"
                        stroke="#ffffff"
                        strokeWidth={1.6 * invZoom}
                      />
                    </>
                  )}
                </g>
              )}

              {/* 正式已建立的接續點（公：藍實心／母：橘紅空心雙圈＋高對比膠囊標籤） */}
              <g className="pointer-events-none">
                {(() => {
                  const svgWidth = svgRef.current?.getBoundingClientRect().width || VIEWPORT_W;
                  const cssPxUnit = viewBoxParams.width / Math.max(120, svgWidth);
                  return viewPoints.map((cp, index) => {
                    const isHovered = hoveredCpId === cp.id;
                    const isSelected = selectedCpId === cp.id;
                    const isMale = cp.gender === 'male';
                    const genderLabel = isMale ? '公' : '母';
                    const pointLabel = isResizablePipe
                      ? index === 0
                        ? 'A'
                        : index === 1
                          ? 'B'
                          : String(index + 1)
                      : String(index + 1);
                    const baseColor = isMale ? '#2563eb' : '#ea580c';
                    const badgeText = `${pointLabel}·${genderLabel}`;
                    const badgeFontSize = 14 * cssPxUnit;
                    const badgeH = 22 * cssPxUnit;
                    const badgeW = Math.max(44, badgeText.length * 10.5 + 14) * cssPxUnit;
                    const badgeX = cp.x - badgeW / 2;
                    const badgeY = cp.y - (isSelected ? 18 : 16) * cssPxUnit - badgeH;
                    const badgeFill = isHovered ? '#dc2626' : baseColor;

                    const localGuide = isAllowedGuideAngle(cp.guideAngle) ? cp.guideAngle : 0;
                    const viewGuide = transformGuideAngle(localGuide, { angle: blockAngle }).snappedWorldGuide;
                    const guideVec = guideAngleToUnitVector(viewGuide);
                    const guideLen = 30 * invZoom;
                    const guideEndX = cp.x + guideVec.x * guideLen;
                    const guideEndY = cp.y + guideVec.y * guideLen;

                    return (
                      <g key={cp.id}>
                        <line
                          x1={cp.x}
                          y1={cp.y}
                          x2={guideEndX}
                          y2={guideEndY}
                          stroke={baseColor}
                          strokeWidth={(isSelected ? 2.1 : 1.5) * invZoom}
                          strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
                          strokeOpacity={isSelected ? 0.95 : 0.72}
                          strokeLinecap="round"
                        />
                        <circle
                          cx={guideEndX}
                          cy={guideEndY}
                          r={(isSelected ? 2.6 : 2.0) * invZoom}
                          fill={baseColor}
                          fillOpacity={isSelected ? 0.95 : 0.75}
                        />
                        {isSelected && !isHovered && (
                          <circle
                            cx={cp.x}
                            cy={cp.y}
                            r={13.5 * invZoom}
                            fill={baseColor}
                            fillOpacity={0.14}
                            stroke={baseColor}
                            strokeWidth={1.6 * invZoom}
                          />
                        )}
                        <circle
                          cx={cp.x}
                          cy={cp.y}
                          r={(isHovered ? 12 : isSelected ? 10.5 : 9.5) * invZoom}
                          fill={isHovered ? '#ef4444' : baseColor}
                          fillOpacity={isHovered ? 0.28 : isSelected ? 0.26 : 0.18}
                        />
                        {!isMale && !isHovered && (
                          <circle
                            cx={cp.x}
                            cy={cp.y}
                            r={cpDotR + 2.2 * invZoom}
                            fill="none"
                            stroke="#ea580c"
                            strokeWidth={1.4 * invZoom}
                          />
                        )}
                        <circle
                          cx={cp.x}
                          cy={cp.y}
                          r={cpDotR}
                          fill={isHovered ? '#ef4444' : isMale ? '#2563eb' : '#fff7ed'}
                          stroke={isHovered ? '#ffffff' : isMale ? '#ffffff' : '#ea580c'}
                          strokeWidth={1.6 * invZoom}
                        />
                        {isSelected && !isHovered && (
                          <rect
                            x={badgeX - 2.2 * cssPxUnit}
                            y={badgeY - 2.2 * cssPxUnit}
                            width={badgeW + 4.4 * cssPxUnit}
                            height={badgeH + 4.4 * cssPxUnit}
                            rx={(badgeH / 2 + 2.2 * cssPxUnit)}
                            fill="none"
                            stroke="#facc15"
                            strokeWidth={2.4 * cssPxUnit}
                          />
                        )}
                        <rect
                          x={badgeX}
                          y={badgeY}
                          width={badgeW}
                          height={badgeH}
                          rx={badgeH / 2}
                          fill={badgeFill}
                          stroke="#ffffff"
                          strokeWidth={1.6 * cssPxUnit}
                        />
                        <text
                          x={cp.x}
                          y={badgeY + badgeH / 2}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={badgeFontSize}
                          fontWeight={800}
                          fill="#ffffff"
                        >
                          {badgeText}
                        </text>
                      </g>
                    );
                  });
                })()}
              </g>
            </svg>

            {/* 三向選點第二階段：游標右下方 16px 即時浮動距離標籤（mm） */}
            {toolMode === 'TRI_AXIS' &&
              triAxisRefPt &&
              triAxisProjection &&
              (() => {
                const anchor = cursorScreen ?? localToContainerScreen(triAxisRefPt);
                if (!anchor) return null;
                const cw = canvasContainerRef.current?.clientWidth || VIEWPORT_W;
                const ch = canvasContainerRef.current?.clientHeight || VIEWPORT_H;
                const isTyped = triAxisDistanceInput.length > 0;
                const badgeW = isTyped ? 96 : 74;
                const badgeH = 26;
                const rawLeft = anchor.x + 16;
                const rawTop = anchor.y + 16;
                const left =
                  rawLeft + badgeW > cw - 8
                    ? Math.max(8, anchor.x - badgeW - 16)
                    : Math.max(8, rawLeft);
                const top =
                  rawTop + badgeH > ch - 8
                    ? Math.max(8, anchor.y - badgeH - 16)
                    : Math.max(8, rawTop);
                return (
                  <div
                    data-tri-axis-distance-badge="true"
                    aria-hidden="true"
                    style={{
                      transform: `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`,
                    }}
                    className={`pointer-events-none absolute left-0 top-0 z-20 px-2 py-0.5 rounded-md bg-slate-900/90 text-white text-[11px] font-mono font-semibold tracking-tight shadow-md border whitespace-nowrap ${
                      isTyped ? 'border-emerald-400/80' : 'border-sky-400/60'
                    }`}
                  >
                    {isTyped
                      ? `${triAxisDistanceInput} mm ↵`
                      : formatTriAxisDistanceMm(triAxisProjection.distanceMm)}
                  </div>
                );
              })()}

            {/* 左下角精簡操作提示 HUD（僅於主動操作或特定步驟時顯示，避免遮擋管線端點） */}
            {(hoveredCpId ||
              toolMode === 'TRI_AXIS' ||
              toolMode === 'MIDPOINT_2PT' ||
              snappedGeom ||
              toolMode === 'PAN') && (
              <div className="pointer-events-none absolute left-2 bottom-1.5 flex flex-wrap items-center gap-1 text-[10px]">
                <span className="px-2 py-0.5 rounded-md bg-slate-900/78 text-white font-medium shadow-xs">
                  {hoveredCpId
                    ? '放開／點擊刪除此接續點'
                    : toolMode === 'TRI_AXIS'
                      ? triAxisRefPt
                        ? '滑動吸附三向虛線，放開建立'
                        : '按住鎖定參考點'
                      : toolMode === 'MIDPOINT_2PT'
                        ? midpointFirstPt
                          ? '步驟 2/2：鎖定另一側端點 P2'
                          : '步驟 1/2：鎖定第一側端點 P1'
                        : snappedGeom
                          ? `已鎖定${snappedGeom.kind === 'endpoint' ? '端點' : '中點'} (${snappedGeom.x.toFixed(1)}, ${snappedGeom.y.toFixed(1)})`
                          : '拖曳平移視角'}
                </span>
              </div>
            )}
            </div>

            {/* 緊鄰預覽畫布正下方的 6 向 1mm 微調按鈕列（單屏即可一邊按、一邊看上方畫布位移） */}
            {points.length > 0 && (() => {
              const activeIdx = selectedCpId ? points.findIndex((p) => p.id === selectedCpId) : 0;
              const resolvedIdx = activeIdx >= 0 ? activeIdx : 0;
              const activeLabel = isResizablePipe
                ? resolvedIdx === 0
                  ? 'A'
                  : resolvedIdx === 1
                    ? 'B'
                    : `#${resolvedIdx + 1}`
                : `#${resolvedIdx + 1}`;
              return (
                <div className="px-3 py-2 border-t border-blue-100 bg-blue-50/85 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 shrink-0">
                  <div className="flex items-center justify-between sm:justify-start gap-2 text-[11px] font-semibold text-blue-900">
                    <span>1mm 微調（三向軸線）</span>
                    <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white font-bold text-[10px]">
                      目前：{activeLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-6 gap-1.5 sm:w-64">
                    {TRI_AXIS_NUDGE_DIRECTIONS.map((dir) => (
                      <button
                        key={dir.id}
                        type="button"
                        onClick={() => nudgeSelectedPoint(dir.dx, dir.dy)}
                        title={`${dir.label} 微調 1mm`}
                        aria-label={`${dir.label} 微調 1mm`}
                        className="h-9 rounded-lg border border-blue-200 bg-white text-blue-700 hover:bg-blue-600 hover:text-white active:scale-95 font-bold text-sm flex items-center justify-center shadow-2xs transition"
                      >
                        {dir.symbol}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Right Settings Panel */}
          <div className="w-full sm:w-64 border-t sm:border-t-0 sm:border-l border-slate-200 bg-white flex flex-col shrink-0 sm:overflow-hidden">
            {/* 管段屬性勾選 */}
            <div className="p-3 border-b border-slate-200 space-y-2">
              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isResizablePipe}
                  onChange={(e) => setIsResizablePipe(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <div className="text-xs leading-snug">
                  <div className="font-bold text-slate-800">
                    此圖塊為可變更長度的管子（管段）
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    僅勾選此項的管子可在畫布輸入公尺數或拉伸變更長度，並連動推移下游管線。
                  </div>
                </div>
              </label>

              {isResizablePipe && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border ${
                    points.length === 2
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {points.length === 2
                    ? '✓ 已具備一進一出 2 個接續點（A → B 為管軸延伸方向）'
                    : `管段需設定剛好 2 個接續點（目前 ${points.length} 個）`}
                </div>
              )}
            </div>

            {/* 已選接續點的 6 向導引線方向設定（嚴格限定 6 向，不可任意角度） */}
            {points.length > 0 && (() => {
              const activeCp =
                (selectedCpId ? points.find((p) => p.id === selectedCpId) : null) ?? points[0];
              const activeIdx = points.findIndex((p) => p.id === activeCp.id);
              const activeLabel = isResizablePipe
                ? activeIdx === 0
                  ? 'A'
                  : activeIdx === 1
                    ? 'B'
                    : `#${activeIdx + 1}`
                : `#${activeIdx + 1}`;
              const currentLocalGuide = isAllowedGuideAngle(activeCp.guideAngle)
                ? activeCp.guideAngle
                : 0;
              const currentViewGuide = transformGuideAngle(currentLocalGuide, {
                angle: blockAngle,
              }).snappedWorldGuide;

              return (
                <div className="px-3 py-2 border-b border-teal-100 bg-teal-50/70 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-teal-900">
                    <span>導引線方向（限 6 向）</span>
                    <span className="px-1.5 py-0.5 rounded bg-teal-600 text-white text-[10px]">
                      {activeLabel} · {getGuideDirectionOption(currentViewGuide).label}
                    </span>
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {GUIDE_DIRECTION_OPTIONS.map((opt) => {
                      const isActive = currentViewGuide === opt.angle;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const localVec = rotatePoint(
                              { x: opt.ux, y: opt.uy },
                              -blockAngle
                            );
                            const localGuide = snapVectorToNearestGuideAngle(
                              localVec.x,
                              localVec.y
                            );
                            setPointGuideAngle(activeCp.id, localGuide);
                          }}
                          title={`設定導引線方向：${opt.label}`}
                          aria-label={`設定導引線方向：${opt.label}`}
                          className={`h-8 rounded-md border text-sm font-bold flex items-center justify-center transition ${
                            isActive
                              ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                              : 'bg-white text-teal-800 border-teal-200 hover:bg-teal-100'
                          }`}
                        >
                          {opt.symbol}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* 已建立的接續點清單 */}
            <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                已設接續點（{points.length}）
              </span>
              {points.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPoints([]);
                    setMidpointFirstPt(null);
                    setTriAxisRefPt(null);
                    setTriAxisDistanceInput('');
                    setHoveredRefCpId(null);
                    setSelectedCpId(null);
                  }}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>全部清除</span>
                </button>
              )}
            </div>

            <div className="sm:flex-1 sm:overflow-y-auto p-2 space-y-1">
              {points.length === 0 ? (
                <div className="text-[11px] text-slate-400 text-center py-6 px-2 leading-relaxed">
                  尚未設定接續點。
                  <br />
                  請於左側圖形上鎖點新增，或使用「兩點取中點」建立雙線管口中心點。
                </div>
              ) : (
                points.map((cp, index) => {
                  const viewCp = viewPoints[index] ?? cp;
                  const isSelected = selectedCpId === cp.id;
                  const isMale = cp.gender === 'male';
                  const localGuide = isAllowedGuideAngle(cp.guideAngle) ? cp.guideAngle : 0;
                  const viewGuide = transformGuideAngle(localGuide, {
                    angle: blockAngle,
                  }).snappedWorldGuide;
                  const guideOpt = getGuideDirectionOption(viewGuide);
                  return (
                    <div
                      key={cp.id}
                      onClick={() => selectPointAndFocus(cp)}
                      className={`flex items-center justify-between px-2 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                        isSelected
                          ? 'border-blue-500 bg-blue-50/85 ring-1 ring-blue-300'
                          : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                            isMale
                              ? 'bg-blue-600 text-white'
                              : 'bg-orange-50 text-orange-700 border-2 border-orange-500'
                          }`}
                        >
                          {isResizablePipe ? (index === 0 ? 'A' : index === 1 ? 'B' : index + 1) : index + 1}
                        </span>
                        <span
                          className={`font-mono text-[11px] truncate ${
                            isSelected ? 'text-blue-900 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          ({viewCp.x.toFixed(1)}, {viewCp.y.toFixed(1)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            cyclePointGuideAngle(cp.id);
                          }}
                          className="px-1.5 py-0.5 rounded text-[11px] font-bold border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100 transition"
                          title={`導引線：${guideOpt.label}（點擊切換 6 向）`}
                        >
                          {guideOpt.symbol}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePointGender(cp.id);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                            isMale
                              ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                              : 'bg-orange-50 text-orange-700 border-orange-400 hover:bg-orange-100'
                          }`}
                          title="點擊切換公／母極性"
                        >
                          {isMale ? '公' : '母'}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPoints((prev) => {
                              const next = prev.filter((p) => p.id !== cp.id);
                              if (selectedCpId === cp.id) {
                                setSelectedCpId(next[0]?.id ?? null);
                              }
                              return next;
                            });
                          }}
                          className="text-slate-400 hover:text-rose-600 p-0.5 rounded"
                          title="刪除此接續點"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* 圖例說明 */}
            <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/70 text-[10px] text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-white border border-blue-600 inline-block" />
                幾何端點
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rotate-45 bg-amber-100 border border-amber-600 inline-block" />
                線段中點
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />
                公接續點
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-50 border-2 border-orange-600 inline-block" />
                母接續點
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 z-10 shrink-0 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (!window.confirm(`確定要刪除圖塊「${resolvedBlock.name}」嗎？`)) return;
                deleteBlock(resolvedBlock.id);
                onSaved?.(`已刪除圖塊「${resolvedBlock.name}」`);
                onClose();
              }}
              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 text-xs font-semibold hover:bg-rose-100 flex items-center gap-1 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>刪除圖塊</span>
            </button>
            <span
              className={`text-[11px] font-semibold inline-flex items-center gap-1 truncate ${
                pipeRuleInvalid
                  ? 'text-rose-600'
                  : connectionSaveState === 'saving'
                    ? 'text-amber-600'
                    : 'text-emerald-700'
              }`}
            >
              {!pipeRuleInvalid && <Check className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">
                {pipeRuleInvalid
                  ? '可伸縮管段須設滿 2 個接續點才會自動儲存'
                  : connectionSaveState === 'saving'
                    ? '自動儲存中...'
                    : '吸附設定已即時自動儲存'}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {geomSnapPoints.length > 0 && (
              <span className="hidden md:inline text-[11px] text-slate-400">
                已偵測 {geomSnapPoints.length} 個臨時幾何鎖點
              </span>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 transition"
            >
              關閉
            </button>
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  );
}

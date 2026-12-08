import {
  Crosshair,
  GitCommitHorizontal,
  Hand,
  Minus,
  RotateCcw,
  Save,
  Trash2,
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
  extractBlockEditorGeometryPoints,
  type BlockGeometrySnapPoint,
} from '../../engine/blockGeometryExtractor';
import { resolveEffectiveBlockDef, useLibraryStore } from '../../store/useLibraryStore';
import type { ConnectionPoint } from '../../types/block';
import type { Point } from '../../types/element';

type EditorToolMode = 'PICK' | 'MIDPOINT_2PT' | 'PAN';

interface BlockConnectionEditorModalProps {
  defId: string | null;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

const VIEWPORT_W = 560;
const VIEWPORT_H = 400;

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
  const updateBlockMetadata = useLibraryStore((s) => s.updateBlockMetadata);

  const resolvedBlock = useMemo(() => {
    if (!defId) return null;
    const base = getDefById(defId, customBlocks);
    if (!base) return null;
    return resolveEffectiveBlockDef(base, blockMetadata, blockGroups);
  }, [defId, customBlocks, blockMetadata, blockGroups]);

  const svgMarkup = useMemo(() => {
    if (!resolvedBlock) return '';
    return getBlockSvgContent(resolvedBlock, null, false, { scaleCm: 1, scaleM: 1 });
  }, [resolvedBlock]);

  // 僅在接續點編輯視窗開啟時臨時提取幾何端點與中點（關閉後徹底消失）
  const geomSnapPoints = useMemo<BlockGeometrySnapPoint[]>(() => {
    if (!resolvedBlock) return [];
    return extractBlockEditorGeometryPoints(resolvedBlock, { scaleCm: 1, scaleM: 1 });
  }, [resolvedBlock]);

  const [points, setPoints] = useState<ConnectionPoint[]>([]);
  const [isResizablePipe, setIsResizablePipe] = useState(false);
  const [toolMode, setToolMode] = useState<EditorToolMode>('PICK');
  const [midpointFirstPt, setMidpointFirstPt] = useState<Point | null>(null);
  const [cursorLocal, setCursorLocal] = useState<Point | null>(null);
  const [snappedGeom, setSnappedGeom] = useState<BlockGeometrySnapPoint | null>(null);
  const [hoveredCpId, setHoveredCpId] = useState<string | null>(null);
  const [selectedCpId, setSelectedCpId] = useState<string | null>(null);

  // 視口控制（支援滾輪局部縮放與拖曳平移）
  const [viewCenter, setViewCenter] = useState<Point>({ x: 0, y: 0 });
  const [viewZoom, setViewZoom] = useState(3.2);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const contentGroupRef = useRef<SVGGElement | null>(null);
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

  // 每次切換編輯圖塊時載入既有的 connectionPoints 與 isResizablePipe
  useEffect(() => {
    if (!resolvedBlock) return;
    const initialPoints = Array.isArray(resolvedBlock.connectionPoints)
      ? resolvedBlock.connectionPoints.map((p) => ({ ...p }))
      : [];
    setPoints(initialPoints);
    setIsResizablePipe(Boolean(resolvedBlock.isResizablePipe));
    setToolMode('PICK');
    setMidpointFirstPt(null);
    setHoveredCpId(null);
    setSelectedCpId(initialPoints[0]?.id ?? null);
    setSnappedGeom(null);
  }, [resolvedBlock]);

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
        const padW = Math.max(bb.width * 1.65, 36);
        const padH = Math.max(bb.height * 1.65, 36);
        const fitZoom = Math.min(VIEWPORT_W / padW, VIEWPORT_H / padH, 8);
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
  }, [resolvedBlock?.id, svgMarkup]);

  // 鍵盤支援：Esc 取消兩點取中點第一步或關閉、Space 暫時平移、方向鍵 1mm 微調選中接續點
  useEffect(() => {
    if (!defId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);

      if (e.code === 'Space' && !e.repeat && !isTyping) {
        setSpacePressed(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (midpointFirstPt) {
          setMidpointFirstPt(null);
        } else {
          onClose();
        }
      } else if (
        !isTyping &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (!selectedCpId) return;
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        setPoints((prev) =>
          prev.map((cp) =>
            cp.id === selectedCpId
              ? {
                  ...cp,
                  x: Number((cp.x + dx).toFixed(2)),
                  y: Number((cp.y + dy).toFixed(2)),
                }
              : cp
          )
        );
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
  }, [defId, midpointFirstPt, onClose, selectedCpId]);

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

  const findNearestSnap = useCallback(
    (localPt: Point): { geom: BlockGeometrySnapPoint | null; cpId: string | null } => {
      const cpHitRadius = 11 / viewZoom;
      let hitCpId: string | null = null;
      let bestCpDist = cpHitRadius;
      for (const cp of points) {
        const d = Math.hypot(cp.x - localPt.x, cp.y - localPt.y);
        if (d < bestCpDist) {
          bestCpDist = d;
          hitCpId = cp.id;
        }
      }

      const snapRadius = 16 / viewZoom;
      let bestGeom: BlockGeometrySnapPoint | null = null;
      let bestScore = snapRadius;
      for (const gp of geomSnapPoints) {
        const d = Math.hypot(gp.x - localPt.x, gp.y - localPt.y);
        if (d >= snapRadius) continue;
        // 端點優先於中點
        const score = d + (gp.kind === 'midpoint' ? 1.2 / viewZoom : 0);
        if (score < bestScore) {
          bestScore = score;
          bestGeom = gp;
        }
      }

      return { geom: bestGeom, cpId: hitCpId };
    },
    [geomSnapPoints, points, viewZoom]
  );

  if (!defId || !resolvedBlock) return null;

  const pipeRuleInvalid = isResizablePipe && points.length !== 2;

  const addConnectionPoint = (pt: Point) => {
    const rx = Number(pt.x.toFixed(2));
    const ry = Number(pt.y.toFixed(2));
    const dup = points.find((p) => Math.hypot(p.x - rx, p.y - ry) < 0.6);
    if (dup) {
      setSelectedCpId(dup.id);
      return;
    }
    const newId = createCpId(points);
    setPoints((prev) => [...prev, { id: newId, x: rx, y: ry }]);
    setSelectedCpId(newId);
  };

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
    const localPt = clientToLocal(e.clientX, e.clientY);
    if (!localPt) return;
    const { geom, cpId } = findNearestSnap(localPt);

    if (toolMode === 'PICK') {
      // 點擊既有接續點 → 直接刪除該點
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

    const localPt = clientToLocal(e.clientX, e.clientY);
    if (!localPt) return;
    setCursorLocal(localPt);
    const { geom, cpId } = findNearestSnap(localPt);
    setSnappedGeom(geom);
    setHoveredCpId(toolMode === 'PICK' ? cpId : null);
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
    }
  };

  const handleSave = () => {
    if (pipeRuleInvalid) return;
    updateBlockMetadata(resolvedBlock.id, {
      connectionPoints: points,
      isResizablePipe,
      ...(isResizablePipe ? { measureMode: 'METER' } : {}),
    });
    onSaved?.(
      `已儲存「${resolvedBlock.name}」${points.length} 個接續點${isResizablePipe ? '（可伸縮管段）' : ''}`
    );
    onClose();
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

  const invZoom = 1 / Math.max(0.4, viewZoom);
  const geomDotR = 3.2 * invZoom;
  const cpDotR = 5.4 * invZoom;
  const strokeUnit = 1.4 * invZoom;

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Crosshair className="w-4 h-4 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-800 truncate">
                設定接續點 — {resolvedBlock.name}
              </h3>
              <p className="text-[11px] text-slate-500">
                滾輪放大縮小・中鍵／空白鍵拖曳平移・關閉後自動隱藏所有內部幾何點
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-4 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setToolMode('PICK');
                setMidpointFirstPt(null);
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
                setToolMode('PAN');
                setMidpointFirstPt(null);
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
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          {/* Interactive SVG Editor Canvas */}
          <div className="relative flex-1 bg-slate-100/80 min-h-[280px] sm:min-h-[380px] select-none overflow-hidden">
            <svg
              ref={svgRef}
              viewBox={`${viewBoxParams.minX.toFixed(2)} ${viewBoxParams.minY.toFixed(2)} ${viewBoxParams.width.toFixed(2)} ${viewBoxParams.height.toFixed(2)}`}
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => {
                setCursorLocal(null);
                setSnappedGeom(null);
                setHoveredCpId(null);
              }}
              onContextMenu={(e) => e.preventDefault()}
              className={`w-full h-full block ${
                isPanning || spacePressed || toolMode === 'PAN'
                  ? 'cursor-grab active:cursor-grabbing'
                  : hoveredCpId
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

              {/* 圖塊原始向量圖形 */}
              <g
                ref={contentGroupRef}
                dangerouslySetInnerHTML={{ __html: svgMarkup }}
              />

              {/* 若勾選管段且有 2 個接續點：顯示管軸延伸方向預覽 A → B */}
              {isResizablePipe && points.length === 2 && (
                <g className="pointer-events-none">
                  <line
                    x1={points[0].x}
                    y1={points[0].y}
                    x2={points[1].x}
                    y2={points[1].y}
                    stroke="#2563eb"
                    strokeWidth={1.8 * invZoom}
                    strokeDasharray={`${5 * invZoom} ${3 * invZoom}`}
                    strokeOpacity={0.8}
                  />
                </g>
              )}

              {/* 方案 A：臨時顯示圖塊內部所有幾何端點（藍圓）與中點（琥珀方塊） */}
              <g className="pointer-events-none">
                {geomSnapPoints.map((gp, idx) => {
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
              {snappedGeom && !hoveredCpId && toolMode !== 'PAN' && (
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

              {/* 正式已建立的接續點（綠色高亮圓點＋序號；選中點加上藍色外圈高亮環） */}
              <g className="pointer-events-none">
                {points.map((cp, index) => {
                  const isHovered = hoveredCpId === cp.id;
                  const isSelected = selectedCpId === cp.id;
                  return (
                    <g key={cp.id}>
                      {isSelected && !isHovered && (
                        <circle
                          cx={cp.x}
                          cy={cp.y}
                          r={13.5 * invZoom}
                          fill="#2563eb"
                          fillOpacity={0.14}
                          stroke="#2563eb"
                          strokeWidth={1.6 * invZoom}
                        />
                      )}
                      <circle
                        cx={cp.x}
                        cy={cp.y}
                        r={(isHovered ? 12 : isSelected ? 10.5 : 9.5) * invZoom}
                        fill={isHovered ? '#ef4444' : '#10b981'}
                        fillOpacity={isHovered ? 0.28 : isSelected ? 0.3 : 0.22}
                      />
                      <circle
                        cx={cp.x}
                        cy={cp.y}
                        r={cpDotR}
                        fill={isHovered ? '#ef4444' : '#10b981'}
                        stroke="#ffffff"
                        strokeWidth={1.6 * invZoom}
                      />
                      <text
                        x={cp.x}
                        y={cp.y - (isSelected ? 13.5 : 9.5) * invZoom}
                        textAnchor="middle"
                        fontSize={10.5 * invZoom}
                        fontWeight={700}
                        fill={isHovered ? '#dc2626' : isSelected ? '#1d4ed8' : '#047857'}
                      >
                        {isResizablePipe ? (index === 0 ? 'A' : index === 1 ? 'B' : index + 1) : index + 1}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* 左下角即時操作提示 HUD */}
            <div className="pointer-events-none absolute left-2.5 bottom-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="px-2 py-1 rounded-lg bg-slate-900/80 text-white font-medium shadow">
                {hoveredCpId
                  ? '點擊刪除此接續點'
                  : toolMode === 'MIDPOINT_2PT'
                    ? midpointFirstPt
                      ? '步驟 2/2：請鎖點管口另一側端點 P2，自動於正中央建立接續點'
                      : '步驟 1/2：請鎖點管口第一側端點 P1'
                    : snappedGeom
                      ? `已鎖定${snappedGeom.kind === 'endpoint' ? '幾何端點' : '線段中點'} (${snappedGeom.x.toFixed(1)}, ${snappedGeom.y.toFixed(1)})`
                      : toolMode === 'PAN'
                        ? '拖曳平移視角'
                        : '靠近藍點（端點）或橘菱（中點）自動鎖點，點擊建立接續點'}
              </span>
            </div>
          </div>

          {/* Right Settings Panel */}
          <div className="w-full sm:w-64 border-t sm:border-t-0 sm:border-l border-slate-200 bg-white flex flex-col shrink-0">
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
                    setSelectedCpId(null);
                  }}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>全部清除</span>
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1 max-h-44 sm:max-h-none">
              {points.length === 0 ? (
                <div className="text-[11px] text-slate-400 text-center py-6 px-2 leading-relaxed">
                  尚未設定接續點。
                  <br />
                  請於左側圖形上鎖點新增，或使用「兩點取中點」建立雙線管口中心點。
                </div>
              ) : (
                points.map((cp, index) => {
                  const isSelected = selectedCpId === cp.id;
                  return (
                    <div
                      key={cp.id}
                      onClick={() => setSelectedCpId(cp.id)}
                      className={`flex items-center justify-between px-2 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                        isSelected
                          ? 'border-blue-500 bg-blue-50/85 ring-1 ring-blue-300'
                          : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-blue-600' : 'bg-emerald-600'
                          }`}
                        >
                          {isResizablePipe ? (index === 0 ? 'A' : index === 1 ? 'B' : index + 1) : index + 1}
                        </span>
                        <span
                          className={`font-mono text-[11px] truncate ${
                            isSelected ? 'text-blue-900 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          ({cp.x.toFixed(1)}, {cp.y.toFixed(1)})
                        </span>
                      </div>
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
                  );
                })
              )}
            </div>
            {selectedCpId && (
              <div className="px-3 py-1.5 border-t border-blue-100 bg-blue-50/70 text-[10px] text-blue-700 font-medium">
                已選中接續點：可用鍵盤方向鍵 ↑↓←→ 微調 1mm
              </div>
            )}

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
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                正式接續點
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="text-[11px] text-slate-500">
            {geomSnapPoints.length > 0
              ? `已偵測 ${geomSnapPoints.length} 個臨時幾何鎖點（儲存後立即隱藏）`
              : '此圖塊無可解析幾何線段，可直接於畫布點擊定位接續點'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={pipeRuleInvalid}
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-40 flex items-center gap-1.5 shadow-xs"
            >
              <Save className="w-3.5 h-3.5" />
              <span>完成儲存</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

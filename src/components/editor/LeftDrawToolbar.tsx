import { useEffect, useRef, useState, type ComponentType } from 'react';
import {
  ChevronLeft,
  Eraser,
  Hand,
  Minus,
  MousePointer2,
  Pencil,
  Pin,
  PinOff,
  Scissors,
  Settings,
  Type,
} from 'lucide-react';
import { DRAW_COLOR_SWATCHES, STROKE_WIDTH_OPTIONS } from '../../constants/canvas';
import { getPolygonRadiusFromSideLengthPx, MAX_POLYGON_SIDES, MIN_POLYGON_SIDES } from '../../engine/polygon';
import { metersToPx } from '../../engine/scale';
import { clientToWorldPoint } from '../../engine/viewport';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { DrawTool } from '../../types/interaction';
import { DrawDefaultsPanel } from './DrawDefaultsPanel';

function CurveToolIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 18 Q 12 3 20 18" />
      <circle cx="4" cy="18" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="20" cy="18" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="10.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function PolygonToolIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="12,4 20.5,19 3.5,19" />
    </svg>
  );
}

const TOOLS: Array<{ id: DrawTool; tooltip: string; icon: ComponentType<{ className?: string }> }> = [
  { id: 'SELECT', tooltip: '選取 / 移動 / 雙向框選 (V)', icon: MousePointer2 },
  { id: 'PAN', tooltip: '抓手平移畫布 (H)', icon: Hand },
  { id: 'LINE', tooltip: '三向直線 (L)', icon: Minus },
  { id: 'CURVE', tooltip: '繪製曲線 (A)', icon: CurveToolIcon },
  { id: 'FREEHAND', tooltip: '手繪線條 (P)', icon: Pencil },
  { id: 'POLYGON', tooltip: '多邊形 / 圓形產生器（預設三角形）(G)', icon: PolygonToolIcon },
  { id: 'TEXT', tooltip: '文字標註 (T)', icon: Type },
  { id: 'ERASER', tooltip: '相對位移小紅點橡皮擦 (E)', icon: Eraser },
  { id: 'CUT', tooltip: '拉線切割工具（按住拖曳、放開即自動切割）', icon: Scissors },
];

export function LeftDrawToolbar() {
  const {
    activeTool,
    triAxisLock,
    strokeDash,
    strokeDashArray,
    strokeWidth,
    drawColor,
    defaultPolygonSides,
    defaultCircleMode,
    defaultDimUnit,
    scaleCm,
    scaleM,
    panX,
    panY,
    zoom,
    canvasAngle,
    setActiveTool,
    toggleTriAxisLock,
    toggleStrokeDash,
    cycleStrokeWidth,
    setStrokeWidth,
    setDrawColor,
    setDefaultPolygonSides,
    setDefaultCircleMode,
    createAndAddElement,
  } = useEditorStore();
  const customBlocks = useLibraryStore((s) => s.customBlocks);

  const drawToolbarOpen = useUiStore((s) => s.drawToolbarOpen);
  const drawToolbarPinned = useUiStore((s) => s.drawToolbarPinned);
  const setDrawToolbarOpen = useUiStore((s) => s.setDrawToolbarOpen);
  const toggleDrawToolbarPinned = useUiStore((s) => s.toggleDrawToolbarPinned);
  const showToast = useUiStore((s) => s.showToast);
  const enableEdgeHoverExpand = useDeviceStore((s) => s.profile.layout.enableEdgeHoverExpand);
  const useSafeAreaBottom = useDeviceStore((s) => s.profile.layout.useSafeAreaBottom);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [polyQuickOpen, setPolyQuickOpen] = useState(false);
  const [polySideInput, setPolySideInput] = useState('1');
  const [circleRadiusInput, setCircleRadiusInput] = useState('1');
  const [ellipseRxInput, setEllipseRxInput] = useState('1.5');
  const [ellipseRyInput, setEllipseRyInput] = useState('1');
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const edgeSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const asideRef = useRef<HTMLElement>(null);

  const clearLeaveTimer = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!drawToolbarOpen) {
      setSettingsOpen(false);
      setPolyQuickOpen(false);
    }
  }, [drawToolbarOpen]);

  useEffect(() => {
    if (activeTool !== 'POLYGON') {
      setPolyQuickOpen(false);
    }
  }, [activeTool]);

  const unitToMeters = (raw: string, fallbackMeters: number): number => {
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val <= 0) return fallbackMeters;
    if (defaultDimUnit === 'cm') return val / 100;
    if (defaultDimUnit === 'mm') return val / 1000;
    return val;
  };

  const handleSpawnPolygonShape = () => {
    const cont = document.getElementById('canvas-container');
    const rect = cont?.getBoundingClientRect() ?? new DOMRect(0, 0, 800, 600);
    const center = clientToWorldPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      rect,
      { panX, panY, zoom, canvasAngle }
    );
    const sc = { scaleCm, scaleM };
    const commonStyle = {
      strokeColor: drawColor,
      strokeWidth,
      strokeDash,
      strokeDashArray: strokeDash ? strokeDashArray : undefined,
    };

    if (defaultPolygonSides === 0) {
      if (defaultCircleMode === 'ELLIPSE') {
        const rxPx = Math.max(6, metersToPx(unitToMeters(ellipseRxInput, 1.5), sc));
        const ryPx = Math.max(6, metersToPx(unitToMeters(ellipseRyInput, 1), sc));
        createAndAddElement('draw_polygon', center.x, center.y, customBlocks, {
          sides: 0,
          r: Math.max(rxPx, ryPx),
          w: rxPx * 2,
          h: ryPx * 2,
          ...commonStyle,
        });
        return;
      }
      const rPx = Math.max(6, metersToPx(unitToMeters(circleRadiusInput, 1), sc));
      createAndAddElement('draw_polygon', center.x, center.y, customBlocks, {
        sides: 0,
        r: rPx,
        ...commonStyle,
      });
      return;
    }

    const sidePx = Math.max(8, metersToPx(unitToMeters(polySideInput, 1), sc));
    if (defaultPolygonSides === 4) {
      createAndAddElement('draw_polygon', center.x, center.y, customBlocks, {
        sides: 4,
        w: sidePx,
        h: sidePx,
        r: Math.max(6, Math.hypot(sidePx / 2, sidePx / 2)),
        ...commonStyle,
      });
      return;
    }

    const rPx = Math.max(6, getPolygonRadiusFromSideLengthPx(defaultPolygonSides, sidePx));
    createAndAddElement('draw_polygon', center.x, center.y, customBlocks, {
      sides: defaultPolygonSides,
      r: rPx,
      ...commonStyle,
    });
  };

  useEffect(() => {
    return () => clearLeaveTimer();
  }, []);

  // 自動隱藏模式下：當使用者在畫布開始繪圖或點擊空白處時自動平滑收合
  useEffect(() => {
    if (drawToolbarPinned || !drawToolbarOpen || settingsOpen) return;
    const canvasEl = document.getElementById('canvas-container');
    if (!canvasEl) return;
    const onCanvasInteract = () => {
      const ui = useUiStore.getState();
      if (!ui.drawToolbarPinned && ui.drawToolbarOpen) {
        ui.setDrawToolbarOpen(false);
      }
    };
    canvasEl.addEventListener('pointerdown', onCanvasInteract, { passive: true });
    return () => {
      canvasEl.removeEventListener('pointerdown', onCanvasInteract);
    };
  }, [drawToolbarPinned, drawToolbarOpen, settingsOpen]);

  const activeToolMeta = TOOLS.find((t) => t.id === activeTool) || TOOLS[0];

  const handleMouseEnterEdgeOrBar = () => {
    if (!enableEdgeHoverExpand) return;
    clearLeaveTimer();
    if (!drawToolbarOpen) {
      setDrawToolbarOpen(true);
    }
  };

  const handleMouseLeaveBar = () => {
    if (!enableEdgeHoverExpand || drawToolbarPinned || settingsOpen) return;
    clearLeaveTimer();
    leaveTimerRef.current = setTimeout(() => {
      const ui = useUiStore.getState();
      if (!ui.drawToolbarPinned) {
        ui.setDrawToolbarOpen(false);
      }
    }, 240);
  };

  return (
    <>
      {/* 自動隱藏收合狀態：左側極細半透明感應邊條（滑鼠移入、手指右滑或輕觸即平滑滑出） */}
      {!drawToolbarOpen && (
        <div
          id="left-toolbar-edge-sensor"
          role="button"
          tabIndex={0}
          aria-label="展開繪圖工具欄"
          aria-expanded={false}
          data-tooltip={`移入或右滑展開繪圖欄（目前：${activeToolMeta.tooltip}）`}
          data-tooltip-pos="right"
          onMouseEnter={handleMouseEnterEdgeOrBar}
          onClick={(e) => {
            e.stopPropagation();
            setDrawToolbarOpen(true);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => {
            e.stopPropagation();
            const t = e.touches[0];
            if (t) edgeSwipeStartRef.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchMove={(e) => {
            e.stopPropagation();
            const start = edgeSwipeStartRef.current;
            const t = e.touches[0];
            if (!start || !t) return;
            const dx = t.clientX - start.x;
            const dy = Math.abs(t.clientY - start.y);
            if (dx >= 14 && dx > dy) {
              edgeSwipeStartRef.current = null;
              setDrawToolbarOpen(true);
            }
          }}
          onTouchEnd={(e) => {
            e.stopPropagation();
            edgeSwipeStartRef.current = null;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setDrawToolbarOpen(true);
            }
          }}
          className="no-print absolute top-0 bottom-0 left-0 w-4 z-20 flex items-center justify-start cursor-pointer group touch-pan-y"
        >
          {/* 極細半透明視覺邊條，絕不遮擋畫布 */}
          <div className="w-[7px] h-28 rounded-r-full bg-slate-800/18 group-hover:bg-blue-600/45 backdrop-blur-xs border-y border-r border-white/50 shadow-xs flex flex-col items-center justify-center gap-1.5 transition-all duration-150 group-hover:w-[9px]">
            <span
              className="w-1.5 h-1.5 rounded-full shadow-2xs"
              style={{ backgroundColor: drawColor }}
            />
            <span className="w-[2px] h-7 rounded-full bg-white/85" />
          </div>
        </div>
      )}

      {/* 展開狀態：左側浮動覆蓋式繪圖欄（支援自動隱藏與一鍵釘選常駐） */}
      <aside
        ref={asideRef}
        id="left-draw-toolbar"
        aria-hidden={!drawToolbarOpen}
        onMouseEnter={handleMouseEnterEdgeOrBar}
        onMouseLeave={handleMouseLeaveBar}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        className={`absolute top-0 bottom-0 left-0 w-11 bg-white/96 backdrop-blur-md border-r border-slate-200/90 shadow-lg shadow-slate-900/10 flex flex-col items-center py-1.5 gap-1 overflow-y-auto no-scrollbar z-20 no-print transition-transform duration-200 ease-out ${
          useSafeAreaBottom ? 'safe-area-bottom' : ''
        } ${
          drawToolbarOpen ? 'translate-x-0 pointer-events-auto' : '-translate-x-full pointer-events-none'
        }`}
      >
        {/* 頂部角落：圖釘（釘選常駐／自動隱藏切換）＋ 快速收合按鈕 */}
        <button
          type="button"
          onClick={() => {
            const nextPinned = !drawToolbarPinned;
            toggleDrawToolbarPinned();
            showToast(
              nextPinned
                ? '📌 繪圖工具欄已釘選常駐顯示'
                : '繪圖工具欄已切換為自動隱藏模式'
            );
          }}
          data-tooltip={
            drawToolbarPinned
              ? '已釘選常駐（點擊恢復自動隱藏模式）'
              : '釘選工具欄（鎖定常駐不自動收起）'
          }
          data-tooltip-pos="right"
          aria-label={drawToolbarPinned ? '取消釘選（恢復自動隱藏）' : '釘選繪圖工具欄'}
          aria-pressed={drawToolbarPinned}
          className={`w-8 h-7 rounded-lg flex items-center justify-center transition shrink-0 border ${
            drawToolbarPinned
              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
              : 'bg-slate-100/90 text-slate-600 border-transparent hover:bg-blue-50 hover:text-blue-600'
          }`}
        >
          {drawToolbarPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
        </button>

        {!drawToolbarPinned && (
          <button
            type="button"
            onClick={() => setDrawToolbarOpen(false)}
            data-tooltip="收合至左側邊緣"
            data-tooltip-pos="right"
            aria-label="收合繪圖欄"
            className="w-8 h-5 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center transition shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        )}

        <div className="w-6 h-px bg-slate-200 my-0.5 shrink-0" />

        {TOOLS.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                setActiveTool(tool.id);
                if (tool.id === 'POLYGON') {
                  setPolyQuickOpen(true);
                } else {
                  setPolyQuickOpen(false);
                  if (!drawToolbarPinned && !settingsOpen) {
                    setDrawToolbarOpen(false);
                  }
                }
              }}
              data-tooltip={tool.tooltip}
              data-tooltip-pos="right"
              aria-label={tool.tooltip}
              aria-pressed={active}
              className={`w-8 h-8 rounded-xl flex items-center justify-center transition shrink-0 ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })}

      <div className="w-6 h-px bg-slate-200 my-1" />

      {/* 三向角度鎖定 / 自由角度（純圖標） */}
      <button
        type="button"
        onClick={toggleTriAxisLock}
        data-tooltip={triAxisLock ? '三向角度鎖定（─ │ ╱）' : '自由角度繪製'}
        data-tooltip-pos="right"
        aria-label={triAxisLock ? '三向角度鎖定' : '自由角度繪製'}
        aria-pressed={triAxisLock}
        className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
          triAxisLock
            ? 'border-blue-200 bg-blue-50 text-blue-600'
            : 'border-transparent text-slate-500 hover:bg-slate-100'
        }`}
      >
        {triAxisLock ? (
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="12" y1="4" x2="12" y2="20" />
            <line x1="6" y1="18" x2="18" y2="6" />
          </svg>
        ) : (
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="8" strokeDasharray="3 3" />
            <line x1="12" y1="12" x2="18" y2="7" />
            <circle cx="12" cy="12" r="1.5" fill="currentColor" />
          </svg>
        )}
      </button>

      {/* 實線 / 虛線（純圖標） */}
      <button
        type="button"
        onClick={toggleStrokeDash}
        data-tooltip={strokeDash ? '線型：虛線（點擊切換實線）' : '線型：實線（點擊切換虛線）'}
        data-tooltip-pos="right"
        aria-label={strokeDash ? '虛線' : '實線'}
        aria-pressed={strokeDash}
        className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
          strokeDash
            ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
            : 'border-transparent text-slate-600 hover:bg-slate-100'
        }`}
      >
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          {strokeDash ? (
            <>
              <line x1="3" y1="12" x2="7.5" y2="12" />
              <line x1="10.5" y1="12" x2="14.5" y2="12" />
              <line x1="17.5" y1="12" x2="21" y2="12" />
            </>
          ) : (
            <line x1="3" y1="12" x2="21" y2="12" />
          )}
        </svg>
      </button>

      {/* 線寬循環（視覺粗細線條純圖標） */}
      <button
        type="button"
        onClick={cycleStrokeWidth}
        data-tooltip={`線寬 ${strokeWidth.toFixed(1)}px（點擊循環切換）`}
        data-tooltip-pos="right"
        aria-label={`線寬 ${strokeWidth.toFixed(1)}px`}
        className="w-8 h-8 rounded-xl text-slate-700 hover:bg-slate-100 flex items-center justify-center transition"
      >
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
          <line x1="4" y1="12" x2="20" y2="12" strokeWidth={Math.min(5.5, Math.max(1.5, strokeWidth * 1.25))} />
        </svg>
      </button>

      <div className="w-6 h-px bg-slate-200 my-0.5" />

      {/* 快速色票 */}
      <div className="flex flex-col items-center gap-1.5 pt-0.5">
        {DRAW_COLOR_SWATCHES.map((sw) => (
          <button
            key={sw.hex}
            type="button"
            onClick={() => setDrawColor(sw.hex)}
            data-tooltip={sw.title}
            data-tooltip-pos="right"
            aria-label={sw.title}
            style={{ backgroundColor: sw.hex }}
            className={`w-4 h-4 rounded-full transition ${
              drawColor === sw.hex
                ? 'ring-2 ring-offset-2 ring-slate-800 scale-105'
                : 'border border-black/10 opacity-85 hover:opacity-100 hover:scale-105'
            }`}
          />
        ))}
      </div>

      <div className="w-6 h-px bg-slate-200 my-1 shrink-0" />

      {/* 繪圖區預設設定鈕（線條粗細、虛線間距、顏色、字體大小、預設形狀與輔助偏好） */}
      <button
        type="button"
        onClick={() => setSettingsOpen((prev) => !prev)}
        data-tooltip="繪圖區預設設定（虛線間距、粗細、字級、顏色）"
        data-tooltip-pos="right"
        aria-label="繪圖區預設設定"
        aria-pressed={settingsOpen}
        className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
          settingsOpen
            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
            : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-blue-600'
        }`}
      >
        <Settings className="w-4 h-4" />
      </button>
    </aside>

    {polyQuickOpen && drawToolbarOpen && activeTool === 'POLYGON' && (
      <div
        id="polygon-quick-picker"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className="no-print absolute top-[210px] left-12 z-30 w-[264px] bg-white/98 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/15 p-2.5 space-y-2 text-xs"
      >
        {/* 一、單列橫向三幾何快選圖示：圓形 / 三角形 / 四邊形 */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            {[
              {
                id: 'CIRCLE',
                sides: 0,
                label: '圓形',
                active: defaultPolygonSides === 0,
                icon: (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <circle cx="12" cy="12" r="7.5" />
                  </svg>
                ),
              },
              {
                id: 'TRIANGLE',
                sides: 3,
                label: '三角形',
                active: defaultPolygonSides === 3,
                icon: (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round">
                    <polygon points="12,4.5 19.5,18.5 4.5,18.5" />
                  </svg>
                ),
              },
              {
                id: 'QUAD',
                sides: 4,
                label: '四邊形',
                active: defaultPolygonSides === 4,
                icon: (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round">
                    <rect x="5" y="5" width="14" height="14" rx="1" />
                  </svg>
                ),
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                aria-pressed={item.active}
                onClick={() => setDefaultPolygonSides(item.sides)}
                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
                  item.active
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {item.icon}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPolyQuickOpen(false)}
            aria-label="收合多邊形快選列"
            className="px-1.5 py-0.5 rounded-md text-[11px] text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            收合
          </button>
        </div>

        {/* 二、依形狀模式顯示參數：圓形(正圓/橢圓) vs 三角/四邊/多邊形 */}
        {defaultPolygonSides === 0 ? (
          <div className="space-y-1.5 pt-1.5 border-t border-slate-100">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDefaultCircleMode('CIRCLE')}
                className={`flex-1 py-1 rounded-lg border text-[11px] font-semibold transition ${
                  defaultCircleMode === 'CIRCLE'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                正圓
              </button>
              <button
                type="button"
                onClick={() => setDefaultCircleMode('ELLIPSE')}
                className={`flex-1 py-1 rounded-lg border text-[11px] font-semibold transition ${
                  defaultCircleMode === 'ELLIPSE'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                橢圓
              </button>
            </div>

            {defaultCircleMode === 'CIRCLE' ? (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500 shrink-0">半徑</span>
                <input
                  type="number"
                  min={0.01}
                  step={defaultDimUnit === 'mm' ? 10 : 0.1}
                  value={circleRadiusInput}
                  onChange={(e) => setCircleRadiusInput(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') handleSpawnPolygonShape();
                  }}
                  className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-center"
                />
                <span className="text-[10px] text-slate-400">{defaultDimUnit}</span>
                <button
                  type="button"
                  onClick={handleSpawnPolygonShape}
                  className="ml-auto px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
                >
                  產生
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[10px] text-slate-500">長軸X</span>
                <input
                  type="number"
                  min={0.01}
                  step={defaultDimUnit === 'mm' ? 10 : 0.1}
                  value={ellipseRxInput}
                  onChange={(e) => setEllipseRxInput(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') handleSpawnPolygonShape();
                  }}
                  className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-center"
                />
                <span className="text-[10px] text-slate-500">短軸Y</span>
                <input
                  type="number"
                  min={0.01}
                  step={defaultDimUnit === 'mm' ? 10 : 0.1}
                  value={ellipseRyInput}
                  onChange={(e) => setEllipseRyInput(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') handleSpawnPolygonShape();
                  }}
                  className="w-12 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-center"
                />
                <button
                  type="button"
                  onClick={handleSpawnPolygonShape}
                  className="ml-auto px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
                >
                  產生
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1.5 pt-1.5 border-t border-slate-100">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500 shrink-0">邊數</span>
              <input
                type="number"
                min={MIN_POLYGON_SIDES}
                max={MAX_POLYGON_SIDES}
                step={1}
                value={defaultPolygonSides}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  if (Number.isFinite(n)) setDefaultPolygonSides(n);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                className="w-11 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-bold text-center text-indigo-700"
              />
              <span className="text-[11px] text-slate-500 shrink-0">邊長</span>
              <input
                type="number"
                min={0.01}
                step={defaultDimUnit === 'mm' ? 10 : 0.1}
                value={polySideInput}
                onChange={(e) => setPolySideInput(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') handleSpawnPolygonShape();
                }}
                className="w-14 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-center"
              />
              <span className="text-[10px] text-slate-400">{defaultDimUnit}</span>
              <button
                type="button"
                onClick={handleSpawnPolygonShape}
                className="ml-auto px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
              >
                產生
              </button>
            </div>
            {defaultPolygonSides === 4 && (
              <p className="text-[10px] text-slate-500">
                拖曳預設 1:1 正方形，按住 <kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono">Shift</kbd> 畫長方形
              </p>
            )}
          </div>
        )}

        {/* 三、沿用線寬設定（1.5 / 2.2 / 3.0 / 4.2 + 自訂） */}
        <div className="flex items-center gap-1 pt-1.5 border-t border-slate-100">
          <span className="text-[10px] text-slate-500 shrink-0">線寬</span>
          {STROKE_WIDTH_OPTIONS.map((w) => {
            const active = Math.abs(strokeWidth - w) < 0.05;
            return (
              <button
                key={w}
                type="button"
                onClick={() => setStrokeWidth(w)}
                className={`px-1.5 py-0.5 rounded-md border text-[10px] font-mono transition ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600 font-bold'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {w}
              </button>
            );
          })}
          <input
            type="number"
            min={0.5}
            max={30}
            step={0.1}
            value={strokeWidth}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (Number.isFinite(v) && v >= 0.5) setStrokeWidth(Math.min(30, v));
            }}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="自訂線寬"
            className="ml-auto w-11 px-1 py-0.5 rounded-md border border-slate-300 bg-white text-[10px] font-mono text-center"
          />
        </div>
      </div>
    )}

    <DrawDefaultsPanel open={settingsOpen && drawToolbarOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}

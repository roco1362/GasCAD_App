import { useEffect, useRef, useState, type ComponentType } from 'react';
import {
  ChevronLeft,
  Eraser,
  Hand,
  Minus,
  MousePointer2,
  PaintBucket,
  Pencil,
  Pin,
  PinOff,
  Scissors,
  Settings,
  Type,
} from 'lucide-react';
import { DRAW_COLOR_SWATCHES } from '../../constants/canvas';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useUiStore } from '../../store/useUiStore';
import type { DrawTool, SelectDragMode } from '../../types/interaction';
import { DrawDefaultsPanel } from './DrawDefaultsPanel';

function MarqueeRectIcon({ className }: { className?: string }) {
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
      <path d="M5 7a2 2 0 0 1 2-2" />
      <path d="M17 5a2 2 0 0 1 2 2" />
      <path d="M19 17a2 2 0 0 1-2 2" />
      <path d="M7 19a2 2 0 0 1-2-2" />
      <path d="M10.5 5h3" />
      <path d="M10.5 19h3" />
      <path d="M5 10.5v3" />
      <path d="M19 10.5v3" />
    </svg>
  );
}

function LassoIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse cx="12.5" cy="10.5" rx="7.5" ry="5.5" />
      <circle cx="7.5" cy="15.2" r="1.8" />
      <path d="M7.5 17c0 1.8 1.2 2.8 2.4 3.5" />
    </svg>
  );
}

function renderSelectModeIcon(mode: SelectDragMode, className?: string) {
  return mode === 'LASSO' ? (
    <LassoIcon className={className} />
  ) : (
    <MarqueeRectIcon className={className} />
  );
}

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

function renderPolygonShapeIcon(sides: number, className?: string) {
  if (sides === 0) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
        <circle cx="12" cy="12" r="7.5" />
      </svg>
    );
  }
  if (sides === 4) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round">
        <rect x="5" y="5" width="14" height="14" rx="1" />
      </svg>
    );
  }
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

function PolygonToolIcon({ className }: { className?: string }) {
  return renderPolygonShapeIcon(3, className);
}

const TOOLS: Array<{ id: DrawTool; tooltip: string; icon: ComponentType<{ className?: string }> }> = [
  { id: 'SELECT', tooltip: '選取 / 移動 (V) · Ctrl+點擊多選', icon: MousePointer2 },
  { id: 'MARQUEE', tooltip: '框選 / 套索 (M)', icon: MarqueeRectIcon },
  { id: 'PAN', tooltip: '抓手平移畫布 (H)', icon: Hand },
  { id: 'LINE', tooltip: '三向直線 (L)', icon: Minus },
  { id: 'CURVE', tooltip: '繪製曲線 (A)', icon: CurveToolIcon },
  { id: 'FREEHAND', tooltip: '手繪線條 (P)', icon: Pencil },
  { id: 'POLYGON', tooltip: '多邊形 / 圓形產生器（預設三角形）(G)', icon: PolygonToolIcon },
  { id: 'FILL', tooltip: '封閉區域填色工具（純色／45°斜線／交叉網格）(F)', icon: PaintBucket },
  { id: 'TEXT', tooltip: '文字標註 (T)', icon: Type },
  { id: 'ERASER', tooltip: '相對位移小紅點橡皮擦 (E)', icon: Eraser },
  { id: 'CUT', tooltip: '拉線切割工具（按住拖曳、放開即自動切割）', icon: Scissors },
];

export function LeftDrawToolbar() {
  const {
    activeTool,
    selectMode,
    strokeDash,
    strokeWidth,
    drawColor,
    defaultPolygonSides,
    setActiveTool,
    setSelectMode,
    toggleStrokeDash,
    cycleStrokeWidth,
    setDrawColor,
    setDefaultPolygonSides,
  } = useEditorStore();

  const drawToolbarOpen = useUiStore((s) => s.drawToolbarOpen);
  const drawToolbarPinned = useUiStore((s) => s.drawToolbarPinned);
  const libraryPanelOpen = useUiStore((s) => s.libraryPanelOpen);
  const setDrawToolbarOpen = useUiStore((s) => s.setDrawToolbarOpen);
  const toggleDrawToolbarPinned = useUiStore((s) => s.toggleDrawToolbarPinned);
  const showToast = useUiStore((s) => s.showToast);
  const enableEdgeHoverExpand = useDeviceStore((s) => s.profile.layout.enableEdgeHoverExpand);
  const useSafeAreaBottom = useDeviceStore((s) => s.profile.layout.useSafeAreaBottom);
  const isMobileDock = useDeviceStore(
    (s) => s.profile.layout.libraryPlacement === 'bottom-dock'
  );

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectQuickOpen, setSelectQuickOpen] = useState(false);
  const [polyQuickOpen, setPolyQuickOpen] = useState(false);
  const [mobileDockHeightPx, setMobileDockHeightPx] = useState(0);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const edgeSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isMobileDock || !libraryPanelOpen) {
      setMobileDockHeightPx(0);
      return;
    }
    const measure = () => {
      const dockEl = document.getElementById('mobile-library-dock');
      const h = dockEl ? Math.ceil(dockEl.getBoundingClientRect().height) : 116;
      setMobileDockHeightPx(h > 0 ? h : 116);
    };
    measure();
    const rafId = requestAnimationFrame(measure);
    const dockEl = document.getElementById('mobile-library-dock');
    let ro: ResizeObserver | null = null;
    if (dockEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(dockEl);
    }
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isMobileDock, libraryPanelOpen]);

  const clearLeaveTimer = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!drawToolbarOpen) {
      setSettingsOpen(false);
      setSelectQuickOpen(false);
      setPolyQuickOpen(false);
    }
  }, [drawToolbarOpen]);

  useEffect(() => {
    if (activeTool !== 'MARQUEE') {
      setSelectQuickOpen(false);
    }
    if (activeTool !== 'POLYGON') {
      setPolyQuickOpen(false);
    }
  }, [activeTool]);

  useEffect(() => {
    return () => clearLeaveTimer();
  }, []);

  // 點擊畫布時自動關閉浮動子選單（自動隱藏模式下亦同步收合工具欄）
  useEffect(() => {
    if (!drawToolbarOpen && !selectQuickOpen && !polyQuickOpen) return;
    const canvasEl = document.getElementById('canvas-container');
    if (!canvasEl) return;
    const onCanvasInteract = () => {
      setSelectQuickOpen(false);
      setPolyQuickOpen(false);
      const ui = useUiStore.getState();
      if (!ui.drawToolbarPinned && ui.drawToolbarOpen && !settingsOpen) {
        ui.setDrawToolbarOpen(false);
      }
    };
    canvasEl.addEventListener('pointerdown', onCanvasInteract, { passive: true });
    return () => {
      canvasEl.removeEventListener('pointerdown', onCanvasInteract);
    };
  }, [drawToolbarPinned, drawToolbarOpen, settingsOpen, selectQuickOpen, polyQuickOpen]);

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
          style={{ bottom: mobileDockHeightPx }}
          className="no-print absolute top-0 left-0 w-4 z-20 flex items-center justify-start cursor-pointer group touch-pan-y"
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

      {/* 展開狀態：左側浮動覆蓋式繪圖欄（支援自動隱藏與一鍵釘選常駐；手機版自動避開底部圖塊列） */}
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
        style={{ bottom: mobileDockHeightPx }}
        className={`absolute top-0 left-0 w-11 bg-white/96 backdrop-blur-md border-r border-slate-200/90 shadow-lg shadow-slate-900/10 flex flex-col items-center pt-1.5 pb-3 gap-1 overflow-y-auto overscroll-contain touch-pan-y no-scrollbar z-20 no-print transition-transform duration-200 ease-out ${
          useSafeAreaBottom && mobileDockHeightPx === 0 ? 'safe-area-bottom' : ''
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
          const tooltipText =
            tool.id === 'MARQUEE'
              ? selectMode === 'RECT'
                ? '框選（左→右完全包覆 / 右→左碰到即選）(M)'
                : '套索（不規則自由圈選）(M)'
              : tool.tooltip;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                if (tool.id === 'MARQUEE') {
                  const wasMarquee = activeTool === 'MARQUEE';
                  setActiveTool('MARQUEE');
                  setPolyQuickOpen(false);
                  setSelectQuickOpen((prev) => (wasMarquee ? !prev : true));
                  return;
                }
                setSelectQuickOpen(false);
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
              data-tooltip={tooltipText}
              data-tooltip-pos="right"
              aria-label={tooltipText}
              aria-pressed={active}
              className={`relative w-8 h-8 rounded-xl flex items-center justify-center transition shrink-0 ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tool.id === 'MARQUEE' ? (
                renderSelectModeIcon(selectMode, 'w-4 h-4')
              ) : tool.id === 'POLYGON' ? (
                renderPolygonShapeIcon(defaultPolygonSides, 'w-4 h-4')
              ) : (
                <Icon className="w-4 h-4" />
              )}
              {tool.id === 'MARQUEE' && (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute right-[3px] bottom-[3px] w-0 h-0 border-l-[5px] border-l-transparent border-b-[5px] ${
                    active ? 'border-b-white/85' : 'border-b-slate-400'
                  }`}
                />
              )}
            </button>
          );
        })}

      <div className="w-6 h-px bg-slate-200 my-1" />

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

    {selectQuickOpen && drawToolbarOpen && activeTool === 'MARQUEE' && (
      <div
        id="select-mode-quick-picker"
        onMouseEnter={handleMouseEnterEdgeOrBar}
        onMouseLeave={handleMouseLeaveBar}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className={`no-print absolute left-12 z-30 flex items-center gap-1 bg-white/96 backdrop-blur-md border border-slate-200 rounded-full shadow-xl shadow-slate-900/15 px-1.5 py-1 ${
          drawToolbarPinned ? 'top-[78px]' : 'top-[102px]'
        }`}
      >
        {(
          [
            {
              id: 'RECT' as const,
              label: '框選',
              title: '矩形雙向框選（左→右完全包覆 / 右→左碰到即選）',
            },
            {
              id: 'LASSO' as const,
              label: '套索',
              title: '不規則自由套索圈選',
            },
          ] as const
        ).map((item) => {
          const itemActive = selectMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.title}
              aria-label={item.label}
              aria-pressed={itemActive}
              onClick={() => {
                setSelectMode(item.id);
                setActiveTool('MARQUEE');
                setSelectQuickOpen(false);
                if (!drawToolbarPinned && !settingsOpen) {
                  setDrawToolbarOpen(false);
                }
              }}
              className={`h-8 px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold transition whitespace-nowrap ${
                itemActive
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {renderSelectModeIcon(item.id, 'w-4 h-4 shrink-0')}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    )}

    {polyQuickOpen && drawToolbarOpen && activeTool === 'POLYGON' && (
      <div
        id="polygon-quick-picker"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className={`no-print absolute left-12 z-30 flex items-center gap-1 bg-white/98 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/15 p-1.5 ${
          drawToolbarPinned ? 'top-[246px]' : 'top-[270px]'
        }`}
      >
        {[
          {
            id: 'CIRCLE',
            sides: 0,
            label: '圓形（拖曳正圓／按住 Shift 橢圓）',
            active: defaultPolygonSides === 0,
          },
          {
            id: 'TRIANGLE',
            sides: 3,
            label: '正三角形',
            active: defaultPolygonSides === 3,
          },
          {
            id: 'QUAD',
            sides: 4,
            label: '四邊形（拖曳正方形／按住 Shift 長方形）',
            active: defaultPolygonSides === 4,
          },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-pressed={item.active}
            onClick={() => {
              setDefaultPolygonSides(item.sides);
              setActiveTool('POLYGON');
              setPolyQuickOpen(false);
            }}
            className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
              item.active
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {renderPolygonShapeIcon(item.sides, 'w-4 h-4')}
          </button>
        ))}
      </div>
    )}

    <DrawDefaultsPanel
      open={settingsOpen && drawToolbarOpen}
      onClose={() => setSettingsOpen(false)}
      bottomInsetPx={mobileDockHeightPx}
    />
    </>
  );
}

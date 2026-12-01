import {
  Circle,
  Eraser,
  Hand,
  Minus,
  MousePointer2,
  Pencil,
  Square,
  Type,
} from 'lucide-react';
import { DRAW_COLOR_SWATCHES } from '../../constants/canvas';
import { useEditorStore } from '../../store/useEditorStore';
import type { DrawTool } from '../../types/interaction';

const TOOLS: Array<{ id: DrawTool; label: string; title: string; icon: typeof MousePointer2 }> = [
  { id: 'SELECT', label: '選取', title: '選取 / 移動 / AutoCAD 雙向框選 (V)', icon: MousePointer2 },
  { id: 'PAN', label: '平移', title: '抓手平移畫布 (H)', icon: Hand },
  { id: 'LINE', label: '直線', title: '三向直線繪製：僅左右、上下、左下↔右上 (L)', icon: Minus },
  { id: 'FREEHAND', label: '手繪', title: '手繪線條 (P)', icon: Pencil },
  { id: 'RECT', label: '矩形', title: '繪製矩形 (R)', icon: Square },
  { id: 'CIRCLE', label: '圓形', title: '繪製圓形 (C)', icon: Circle },
  { id: 'TEXT', label: '文字', title: '文字標註 (T)', icon: Type },
  { id: 'ERASER', label: '橡皮', title: '點擊刪除物件 (E)', icon: Eraser },
];

const STAMP_TOOL_IDS = new Set<DrawTool>(['SELECT', 'PAN', 'ERASER']);

export function LeftDrawToolbar() {
  const {
    workspaceMode,
    activeTool,
    triAxisLock,
    strokeDash,
    strokeWidth,
    drawColor,
    setActiveTool,
    toggleTriAxisLock,
    toggleStrokeDash,
    cycleStrokeWidth,
    setDrawColor,
  } = useEditorStore();

  const isStampOnly = workspaceMode === 'STAMP';
  const visibleTools = isStampOnly
    ? TOOLS.filter((tool) => STAMP_TOOL_IDS.has(tool.id))
    : TOOLS;

  return (
    <aside
      id="left-draw-toolbar"
      className="w-12 sm:w-14 shrink-0 bg-white border-r border-slate-200 flex flex-col items-center py-2 gap-1 overflow-y-auto no-scrollbar z-20 no-print"
    >
      <span className="text-[9px] font-bold text-slate-400 tracking-wider mb-0.5">
        {isStampOnly ? '貼圖' : '工具'}
      </span>

      {visibleTools.map((tool) => {
        const Icon = tool.icon;
        const active = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            onClick={() => setActiveTool(tool.id)}
            title={tool.title}
            className={`w-10 py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[10px] transition ${
              active
                ? 'font-semibold bg-blue-600 text-white shadow-xs'
                : 'font-medium text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{tool.label}</span>
          </button>
        );
      })}

      {isStampOnly ? (
        <div
          title="貼圖區僅開放從右側圖庫貼上圖塊成圖；若需繪製自訂圖塊或表格，請切換至「繪圖區」"
          className="mt-2 px-1 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[9px] font-semibold text-slate-500 text-center leading-tight"
        >
          右側
          <br />
          貼圖
        </div>
      ) : (
        <>
          <div className="w-8 h-px bg-slate-200 my-1" />

          {/* 三向角度鎖定（僅左右、上下、左下↔右上，排除右下↔左上） */}
          <button
            type="button"
            onClick={toggleTriAxisLock}
            title="切換三向角度鎖定（僅左右、上下、左下↔右上，不含右下↔左上）或自由角度"
            className={`w-10 py-1 rounded-lg border text-[9px] font-bold leading-tight text-center transition ${
              triAxisLock
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
            }`}
          >
            {triAxisLock ? (
              <>
                三向
                <br />
                ─│╱
              </>
            ) : (
              <>
                自由
                <br />
                角度
              </>
            )}
          </button>

          {/* 實線 / 虛線 */}
          <button
            type="button"
            onClick={toggleStrokeDash}
            title="切換實線 / 虛線"
            className={`w-10 py-1 rounded-lg border text-[10px] font-semibold transition ${
              strokeDash
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {strokeDash ? '虛線' : '實線'}
          </button>

          {/* 線寬循環 */}
          <button
            type="button"
            onClick={cycleStrokeWidth}
            title="點擊循環切換線寬"
            className="w-10 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-[10px] font-mono font-semibold hover:bg-slate-100 transition"
          >
            {strokeWidth.toFixed(1)}px
          </button>

          {/* 快速色票 */}
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            {DRAW_COLOR_SWATCHES.map((sw) => (
              <button
                key={sw.hex}
                type="button"
                onClick={() => setDrawColor(sw.hex)}
                title={sw.title}
                style={{ backgroundColor: sw.hex }}
                className={`w-4 h-4 rounded-full transition ${
                  drawColor === sw.hex
                    ? 'ring-2 ring-offset-1 ring-slate-800 scale-110'
                    : 'border border-slate-200 opacity-85 hover:opacity-100'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </aside>
  );
}

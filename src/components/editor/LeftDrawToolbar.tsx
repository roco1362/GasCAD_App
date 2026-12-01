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

const TOOLS: Array<{ id: DrawTool; tooltip: string; icon: typeof MousePointer2 }> = [
  { id: 'SELECT', tooltip: '選取 / 移動 / 雙向框選 (V)', icon: MousePointer2 },
  { id: 'PAN', tooltip: '抓手平移畫布 (H)', icon: Hand },
  { id: 'LINE', tooltip: '三向直線 (L)', icon: Minus },
  { id: 'FREEHAND', tooltip: '手繪線條 (P)', icon: Pencil },
  { id: 'RECT', tooltip: '繪製矩形 (R)', icon: Square },
  { id: 'CIRCLE', tooltip: '繪製圓形 (C)', icon: Circle },
  { id: 'TEXT', tooltip: '文字標註 (T)', icon: Type },
  { id: 'ERASER', tooltip: '橡皮擦刪除 (E)', icon: Eraser },
];

export function LeftDrawToolbar() {
  const {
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

  return (
    <aside
      id="left-draw-toolbar"
      className="w-11 shrink-0 bg-white/95 backdrop-blur-md border-r border-slate-200/90 flex flex-col items-center py-2 gap-1 overflow-y-auto no-scrollbar z-20 no-print"
    >
      {TOOLS.map((tool) => {
        const Icon = tool.icon;
        const active = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            onClick={() => setActiveTool(tool.id)}
            data-tooltip={tool.tooltip}
            data-tooltip-pos="right"
            aria-label={tool.tooltip}
            aria-pressed={active}
            className={`w-8 h-8 rounded-xl flex items-center justify-center transition ${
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
    </aside>
  );
}

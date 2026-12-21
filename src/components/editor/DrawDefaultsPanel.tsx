import { RotateCcw, Settings, X } from 'lucide-react';
import {
  DASH_PATTERN_PRESETS,
  DEFAULT_POLYGON_OPTIONS,
  DIMENSION_UNIT_OPTIONS,
  ELEMENT_COLOR_PRESETS,
  ERASER_MAX_SIZE,
  ERASER_MIN_SIZE,
  formatDashLengthGap,
  parseDashLengthGap,
  resolveTextFontFamily,
  sanitizeStrokeDashArray,
  STROKE_WIDTH_OPTIONS,
  TEXT_COLOR_SWATCHES,
  TEXT_FONT_OPTIONS,
  TEXT_FONT_WEIGHT_OPTIONS,
} from '../../constants/canvas';
import { getPolygonLocalVertices } from '../../engine/polygon';
import { useEditorStore } from '../../store/useEditorStore';
import { useUiStore } from '../../store/useUiStore';
import {
  FavoriteColorQueue,
  useCommittedColorPicker,
} from '../common/FavoriteColorQueue';

interface DrawDefaultsPanelProps {
  open: boolean;
  onClose: () => void;
  bottomInsetPx?: number;
}

/**
 * 繪圖區預設設定浮動面板（緊靠左側繪圖欄展開）：
 * - 內建即時線條／虛線間距／預設形狀／文字樣式預覽
 * - 涵蓋線條與形狀、文字標註、繪圖輔助 3 大分區與一鍵恢復原廠預設
 * - 所有變更自動記憶於 localStorage，新繪製物件立即生效且不影響既有圖面
 */
export function DrawDefaultsPanel({
  open,
  onClose,
  bottomInsetPx = 0,
}: DrawDefaultsPanelProps) {
  const drawColor = useEditorStore((s) => s.drawColor);
  const strokeWidth = useEditorStore((s) => s.strokeWidth);
  const strokeDash = useEditorStore((s) => s.strokeDash);
  const strokeDashArray = useEditorStore((s) => s.strokeDashArray);
  const defaultPolygonSides = useEditorStore((s) => s.defaultPolygonSides);
  const defaultTextColor = useEditorStore((s) => s.defaultTextColor);
  const defaultTextSize = useEditorStore((s) => s.defaultTextSize);
  const defaultTextFont = useEditorStore((s) => s.defaultTextFont);
  const defaultTextWeight = useEditorStore((s) => s.defaultTextWeight);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const eraserSize = useEditorStore((s) => s.eraserSize);
  const defaultDimUnit = useEditorStore((s) => s.defaultDimUnit);

  const setDrawColor = useEditorStore((s) => s.setDrawColor);
  const setStrokeWidth = useEditorStore((s) => s.setStrokeWidth);
  const setStrokeDash = useEditorStore((s) => s.setStrokeDash);
  const setStrokeDashArray = useEditorStore((s) => s.setStrokeDashArray);
  const setDefaultPolygonSides = useEditorStore((s) => s.setDefaultPolygonSides);
  const setDefaultTextColor = useEditorStore((s) => s.setDefaultTextColor);
  const setDefaultTextSize = useEditorStore((s) => s.setDefaultTextSize);
  const setDefaultTextFont = useEditorStore((s) => s.setDefaultTextFont);
  const setDefaultTextWeight = useEditorStore((s) => s.setDefaultTextWeight);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const setEraserSize = useEditorStore((s) => s.setEraserSize);
  const setDefaultDimUnit = useEditorStore((s) => s.setDefaultDimUnit);
  const resetDrawDefaults = useEditorStore((s) => s.resetDrawDefaults);
  const showToast = useUiStore((s) => s.showToast);

  const drawColorCommit = useCommittedColorPicker();
  const textColorCommit = useCommittedColorPicker();

  if (!open) return null;

  const cleanDashPattern = sanitizeStrokeDashArray(strokeDashArray);
  const { dashLen, dashGap } = parseDashLengthGap(cleanDashPattern);
  const previewPolyVerts =
    defaultPolygonSides === 0
      ? []
      : getPolygonLocalVertices({ defId: 'draw_polygon', sides: defaultPolygonSides, r: 10 });
  const previewPolyPts = previewPolyVerts
    .map((p) => `${(14 + p.x).toFixed(1)},${(14 + p.y).toFixed(1)}`)
    .join(' ');

  return (
    <div
      id="draw-defaults-panel"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{ maxHeight: `calc(100% - ${bottomInsetPx + 16}px)` }}
      className="no-print absolute top-2 left-12 right-2 sm:right-auto sm:w-[336px] z-30 flex flex-col overflow-hidden bg-white/98 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/15 text-xs"
    >
      {/* 標題列 */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-slate-50/95 border-b border-slate-200/80">
        <div className="flex items-center gap-1.5 min-w-0">
          <Settings className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span className="font-bold text-slate-800 text-xs truncate">繪圖區預設設定</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              resetDrawDefaults();
              showToast('已恢復繪圖區原廠預設值');
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 transition"
            title="將所有繪圖預設還原為原廠數值"
          >
            <RotateCcw className="w-3 h-3" />
            <span>恢復原廠</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉繪圖預設設定"
            className="w-6 h-6 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 即時視覺預覽區（固定顯示於頂部，調整滑桿與色票立即反應） */}
      <div className="shrink-0 px-3 py-2 bg-slate-50/70 border-b border-slate-200/70 flex items-center gap-2.5">
        <div className="flex-1 min-w-0 bg-white border border-slate-200/90 rounded-xl px-2.5 py-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <svg className="flex-1 h-5 overflow-visible" viewBox="0 0 120 16" fill="none">
              <line
                x1="4"
                y1="8"
                x2="116"
                y2="8"
                stroke={drawColor}
                strokeWidth={Math.min(8, strokeWidth)}
                strokeDasharray={strokeDash ? cleanDashPattern : undefined}
                strokeLinecap="round"
              />
            </svg>
            <svg className="w-7 h-7 shrink-0" viewBox="0 0 28 28" fill="none">
              {defaultPolygonSides === 0 ? (
                <circle
                  cx="14"
                  cy="14"
                  r="10"
                  stroke={drawColor}
                  strokeWidth={Math.min(3.5, Math.max(1.4, strokeWidth * 0.85))}
                  strokeDasharray={strokeDash ? cleanDashPattern : undefined}
                />
              ) : (
                <polygon
                  points={previewPolyPts}
                  stroke={drawColor}
                  strokeWidth={Math.min(3.5, Math.max(1.4, strokeWidth * 0.85))}
                  strokeDasharray={strokeDash ? cleanDashPattern : undefined}
                  strokeLinejoin="round"
                />
              )}
            </svg>
          </div>
          {!strokeDash && (
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] text-slate-400 shrink-0">虛線預覽</span>
              <svg className="flex-1 h-3 overflow-visible" viewBox="0 0 100 10" fill="none">
                <line
                  x1="2"
                  y1="5"
                  x2="98"
                  y2="5"
                  stroke={drawColor}
                  strokeOpacity={0.7}
                  strokeWidth={Math.min(4, Math.max(1.4, strokeWidth * 0.85))}
                  strokeDasharray={cleanDashPattern}
                  strokeLinecap="round"
                />
              </svg>
            </div>
          )}
        </div>

        <div className="w-[104px] shrink-0 bg-white border border-slate-200/90 rounded-xl px-2 py-2 flex flex-col items-center justify-center min-h-[52px]">
          <span
            className="leading-tight truncate max-w-full"
            style={{
              color: defaultTextColor,
              fontFamily: resolveTextFontFamily(defaultTextFont),
              fontWeight: defaultTextWeight,
              fontSize: `${Math.max(11, Math.min(20, defaultTextSize))}px`,
            }}
          >
            既設 PE 50
          </span>
          <span className="text-[9px] font-mono text-slate-400 mt-0.5">{defaultTextSize}px</span>
        </div>
      </div>

      {/* 可捲動設定內容區 */}
      <div className="overflow-y-auto overscroll-contain min-h-0 flex-1 p-3 space-y-3">
        {/* 分區一：線條與幾何形狀 */}
        <section className="space-y-2 bg-slate-50/75 rounded-xl p-2.5 border border-slate-200/75">
          <div className="text-[11px] font-bold text-slate-700">一、線條與幾何形狀</div>

          {/* 1. 預設線條顏色 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>預設線條顏色</span>
              <span className="font-mono">{drawColor}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {ELEMENT_COLOR_PRESETS.map((preset) => {
                const active = drawColor.toLowerCase() === preset.hex.toLowerCase();
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    title={preset.title}
                    aria-label={preset.title}
                    onClick={() => setDrawColor(preset.hex)}
                    style={{ backgroundColor: preset.hex }}
                    className={`w-5 h-5 rounded-full transition ${
                      active
                        ? 'ring-2 ring-offset-1 ring-slate-800 scale-105'
                        : 'border border-black/15 opacity-85 hover:opacity-100'
                    }`}
                  />
                );
              })}
              <label
                title="自訂線條色碼"
                className="ml-auto flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] text-slate-600 cursor-pointer hover:border-blue-400"
              >
                <input
                  type="color"
                  value={drawColor}
                  onChange={(e) => {
                    const nextHex = e.target.value;
                    setDrawColor(nextHex);
                    drawColorCommit.scheduleCommit(nextHex);
                  }}
                  onBlur={() => drawColorCommit.flushCommit()}
                  className="w-3.5 h-3.5 border-0 p-0 bg-transparent cursor-pointer"
                />
                <span>自訂</span>
              </label>
            </div>
            <FavoriteColorQueue
              compact
              showWhenEmpty
              activeColor={drawColor}
              onSelect={(hex) => setDrawColor(hex)}
              className="pt-1"
            />
          </div>

          {/* 2. 預設線條粗細 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>預設線條粗細</span>
              <div className="flex items-center gap-1">
                {STROKE_WIDTH_OPTIONS.map((wOpt) => {
                  const active = Math.abs(strokeWidth - wOpt) < 0.05;
                  return (
                    <button
                      key={wOpt}
                      type="button"
                      onClick={() => setStrokeWidth(wOpt)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border transition ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {wOpt.toFixed(1)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0.5}
                max={8}
                step={0.1}
                value={Math.min(8, strokeWidth)}
                aria-label="預設線條粗細"
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                className="flex-1 accent-blue-600 h-1.5"
              />
              <input
                type="number"
                min={0.5}
                max={12}
                step={0.1}
                value={strokeWidth}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) setStrokeWidth(v);
                }}
                className="w-12 px-1 py-0.5 rounded border border-slate-300 bg-white font-mono text-center text-[11px]"
              />
              <span className="text-[10px] text-slate-400">px</span>
            </div>
          </div>

          {/* 3. 預設線型（實線／虛線） */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500">預設線型</span>
            <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setStrokeDash(false)}
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition ${
                  !strokeDash
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                實線
              </button>
              <button
                type="button"
                onClick={() => setStrokeDash(true)}
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition ${
                  strokeDash
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                虛線
              </button>
            </div>
          </div>

          {/* 4. 虛線樣式與間距 */}
          <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>虛線樣式與間距</span>
              <span className="font-mono text-slate-400">{cleanDashPattern}</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {DASH_PATTERN_PRESETS.map((preset) => {
                const active = cleanDashPattern === preset.pattern;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setStrokeDashArray(preset.pattern)}
                    className={`px-1.5 py-1 rounded-md text-[10px] font-semibold border transition ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span>實段長</span>
                  <span className="font-mono font-semibold text-slate-700">{dashLen}px</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={24}
                  step={1}
                  value={Math.min(24, dashLen)}
                  aria-label="虛線實段長度"
                  onChange={(e) =>
                    setStrokeDashArray(formatDashLengthGap(Number(e.target.value), dashGap))
                  }
                  className="w-full accent-indigo-600 h-1.5"
                />
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span>空白間距</span>
                  <span className="font-mono font-semibold text-slate-700">{dashGap}px</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={24}
                  step={1}
                  value={Math.min(24, dashGap)}
                  aria-label="虛線空白間距"
                  onChange={(e) =>
                    setStrokeDashArray(formatDashLengthGap(dashLen, Number(e.target.value)))
                  }
                  className="w-full accent-indigo-600 h-1.5"
                />
              </div>
            </div>
          </div>

          {/* 5. 多邊形工具預設形狀 */}
          <div className="space-y-1 pt-1 border-t border-slate-200/70">
            <span className="text-[10px] text-slate-500">多邊形工具預設形狀</span>
            <div className="grid grid-cols-4 gap-1">
              {DEFAULT_POLYGON_OPTIONS.map((opt) => {
                const active = defaultPolygonSides === opt.sides;
                return (
                  <button
                    key={opt.sides}
                    type="button"
                    onClick={() => setDefaultPolygonSides(opt.sides)}
                    className={`px-1.5 py-1 rounded-md text-[10px] font-semibold border transition ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 分區二：文字標註預設 */}
        <section className="space-y-2 bg-slate-50/75 rounded-xl p-2.5 border border-slate-200/75">
          <div className="text-[11px] font-bold text-slate-700">二、文字標註預設</div>

          {/* 6. 預設文字顏色 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>預設文字顏色</span>
              <span className="font-mono">{defaultTextColor}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {TEXT_COLOR_SWATCHES.map((sw) => {
                const active = defaultTextColor.toLowerCase() === sw.hex.toLowerCase();
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    aria-label={sw.label}
                    onClick={() => setDefaultTextColor(sw.hex)}
                    style={{ backgroundColor: sw.hex }}
                    className={`w-5 h-5 rounded-full transition ${
                      active
                        ? 'ring-2 ring-offset-1 ring-slate-800 scale-105'
                        : 'border border-black/15 opacity-85 hover:opacity-100'
                    }`}
                  />
                );
              })}
              <label
                title="自訂文字色碼"
                className="ml-auto flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] text-slate-600 cursor-pointer hover:border-blue-400"
              >
                <input
                  type="color"
                  value={defaultTextColor}
                  onChange={(e) => {
                    const nextHex = e.target.value;
                    setDefaultTextColor(nextHex);
                    textColorCommit.scheduleCommit(nextHex);
                  }}
                  onBlur={() => textColorCommit.flushCommit()}
                  className="w-3.5 h-3.5 border-0 p-0 bg-transparent cursor-pointer"
                />
                <span>自訂</span>
              </label>
            </div>
            <FavoriteColorQueue
              compact
              showWhenEmpty
              activeColor={defaultTextColor}
              onSelect={(hex) => setDefaultTextColor(hex)}
              className="pt-1"
            />
          </div>

          {/* 7. 預設字體大小 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>預設字體大小</span>
              <span className="font-mono font-semibold text-slate-700">{defaultTextSize} px</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={10}
                max={48}
                step={1}
                value={Math.min(48, Math.max(10, defaultTextSize))}
                aria-label="預設字體大小"
                onChange={(e) => setDefaultTextSize(Number(e.target.value))}
                className="flex-1 accent-blue-600 h-1.5"
              />
              <input
                type="number"
                min={8}
                max={72}
                step={1}
                value={defaultTextSize}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) setDefaultTextSize(v);
                }}
                className="w-12 px-1 py-0.5 rounded border border-slate-300 bg-white font-mono text-center text-[11px]"
              />
              <span className="text-[10px] text-slate-400">px</span>
            </div>
          </div>

          {/* 8. 預設字型 */}
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-slate-500 shrink-0">預設字型</span>
            <select
              value={defaultTextFont}
              onChange={(e) => setDefaultTextFont(e.target.value)}
              style={{ fontFamily: resolveTextFontFamily(defaultTextFont) }}
              aria-label="預設文字字型"
              className="flex-1 min-w-0 px-2 py-1 rounded-md border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-500"
            >
              {TEXT_FONT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} style={{ fontFamily: opt.family }}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 9. 預設字重 */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500">預設字重</span>
            <div className="flex items-center gap-1">
              {TEXT_FONT_WEIGHT_OPTIONS.map((opt) => {
                const active = defaultTextWeight === opt.weight;
                return (
                  <button
                    key={opt.weight}
                    type="button"
                    onClick={() => setDefaultTextWeight(opt.weight)}
                    style={{ fontWeight: opt.weight }}
                    className={`px-2 py-0.5 rounded-md text-[10px] border transition ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 分區三：繪圖輔助與工具偏好 */}
        <section className="space-y-2 bg-slate-50/75 rounded-xl p-2.5 border border-slate-200/75">
          <div className="text-[11px] font-bold text-slate-700">三、繪圖輔助與工具偏好</div>

          {/* 11. 端點磁性吸附 */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-600">預設端點磁性吸附</span>
            <button
              type="button"
              onClick={toggleSnap}
              aria-pressed={snapEnabled}
              className={`px-2.5 py-0.5 rounded-md text-[10px] font-semibold border transition ${
                snapEnabled
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {snapEnabled ? '開啟' : '關閉'}
            </button>
          </div>

          {/* 12. 橡皮擦預設圓圈大小 */}
          <div className="space-y-0.5 pt-1 border-t border-slate-200/70">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>預設橡皮擦圓圈直徑</span>
              <span className="font-mono font-semibold text-slate-700">{eraserSize} px</span>
            </div>
            <input
              type="range"
              min={ERASER_MIN_SIZE}
              max={ERASER_MAX_SIZE}
              step={2}
              value={eraserSize}
              aria-label="預設橡皮擦圓圈大小"
              onChange={(e) => setEraserSize(Number(e.target.value))}
              className="w-full accent-rose-600 h-1.5"
            />
          </div>

          {/* 13. 快速尺寸預設單位 */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
            <span className="text-[10px] text-slate-600">快速尺寸預設單位</span>
            <div className="flex items-center gap-1">
              {DIMENSION_UNIT_OPTIONS.map((unit) => {
                const active = defaultDimUnit === unit;
                return (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => setDefaultDimUnit(unit)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border transition ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {unit}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* 底部提示 */}
      <div className="shrink-0 px-3 py-1.5 bg-slate-50/90 border-t border-slate-200/70 text-[10px] text-slate-400">
        自動記憶於本機瀏覽器，新繪製物件立即套用（不影響既有線段）
      </div>
    </div>
  );
}

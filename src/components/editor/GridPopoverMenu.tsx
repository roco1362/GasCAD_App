import { ChevronDown, Grid3X3 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GRID_SPACING_PRESETS_CM, GRID_STYLE_OPTIONS, PX_PER_CM } from '../../constants/canvas';
import { pxToMeters } from '../../engine/scale';
import { useEditorStore } from '../../store/useEditorStore';
import type { GridStyle } from '../../types/interaction';

function GridStyleMiniIcon({ style }: { style: GridStyle }) {
  switch (style) {
    case 'TRI_AXIS':
      return (
        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4">
          <path d="M8 2v20M16 2v20M2 8h20M2 16h20" opacity="0.7" />
          <path d="M2 14L14 2M2 22L22 2M10 22L22 10" />
        </svg>
      );
    case 'SQUARE':
      return (
        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M8 2v20M16 2v20M2 8h20M2 16h20" />
        </svg>
      );
    case 'VERTICAL':
      return (
        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M5 2v20M10 2v20M15 2v20M20 2v20" />
        </svg>
      );
    case 'HORIZONTAL':
      return (
        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M2 5h20M2 10h20M2 15h20M2 20h20" />
        </svg>
      );
    case 'DIAGONAL_45':
      return (
        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 10L10 2M2 18L18 2M4 22L22 4M12 22L22 12" />
        </svg>
      );
    case 'ISO_30':
      return (
        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3">
          <path d="M12 2v20M2 8l20 11.5M2 16L22 4.5M2 12l10-6 10 6-10 6z" />
        </svg>
      );
    case 'DOTS':
      return (
        <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
          {[5, 12, 19].map((x) =>
            [5, 12, 19].map((y) => <circle key={`${x}_${y}`} cx={x} cy={y} r="1.4" />)
          )}
        </svg>
      );
  }
}

export function GridPopoverMenu() {
  const showGrid = useEditorStore((s) => s.showGrid);
  const gridStyle = useEditorStore((s) => s.gridStyle);
  const gridSpacingCm = useEditorStore((s) => s.gridSpacingCm);
  const gridOpacity = useEditorStore((s) => s.gridOpacity);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);

  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const setShowGrid = useEditorStore((s) => s.setShowGrid);
  const setGridStyle = useEditorStore((s) => s.setGridStyle);
  const setGridSpacingCm = useEditorStore((s) => s.setGridSpacingCm);
  const setGridOpacity = useEditorStore((s) => s.setGridOpacity);

  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ left: number; top: number }>({ left: 8, top: 48 });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const syncPosition = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 288;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setPopoverPos({ left, top: rect.bottom + 6 });
  };

  useEffect(() => {
    if (!open) return;
    syncPosition();
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onResize = () => syncPosition();
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const currentMeta = GRID_STYLE_OPTIONS.find((o) => o.id === gridStyle) || GRID_STYLE_OPTIONS[0];
  const realMetersPerGrid = pxToMeters(gridSpacingCm * PX_PER_CM, { scaleCm, scaleM });

  return (
    <div className="relative shrink-0" ref={wrapperRef}>
      {/* 分離式純圖標網格按鈕：左側開關格線，右側展開格式與間距設定 */}
      <div
        className={`inline-flex items-stretch rounded-xl border overflow-hidden transition ${
          showGrid
            ? 'border-blue-200 bg-blue-50 text-blue-700'
            : 'border-slate-200/80 bg-white text-slate-600'
        }`}
      >
        <button
          type="button"
          onClick={toggleGrid}
          data-tooltip={
            showGrid
              ? `關閉輔助格線（${currentMeta.label} ${gridSpacingCm}cm）`
              : `開啟輔助格線（${currentMeta.label} ${gridSpacingCm}cm）`
          }
          data-tooltip-pos="bottom"
          aria-label="切換輔助格線"
          aria-pressed={showGrid}
          className={`w-8 h-9 md:w-11 md:h-12 flex items-center justify-center transition ${
            showGrid ? 'hover:bg-blue-100/80' : 'hover:bg-slate-50'
          }`}
        >
          <Grid3X3 className="w-[18px] h-[18px] md:w-6 md:h-6" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (!open) syncPosition();
            setOpen((prev) => !prev);
          }}
          data-tooltip="格線格式、間距與透明度"
          data-tooltip-pos="bottom"
          aria-expanded={open}
          aria-label="展開格線設定"
          className={`w-5 h-9 md:w-7 md:h-12 border-l flex items-center justify-center transition ${
            showGrid
              ? 'border-blue-200 hover:bg-blue-100/80'
              : 'border-slate-200 hover:bg-slate-100'
          } ${open ? (showGrid ? 'bg-blue-100' : 'bg-slate-100 text-slate-700') : ''}`}
        >
          <ChevronDown className={`w-3.5 h-3.5 md:w-4 md:h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ left: popoverPos.left, top: popoverPos.top }}
            className="fixed w-72 bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-50 text-xs"
          >
          {/* 標題與格線總開關 */}
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-slate-100">
            <span className="font-bold text-slate-800">格線格式與間距</span>
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <span className={`text-[11px] font-semibold ${showGrid ? 'text-blue-600' : 'text-slate-400'}`}>
                {showGrid ? '已開啟' : '已關閉'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={showGrid}
                onClick={() => setShowGrid(!showGrid)}
                className={`relative w-9 h-5 rounded-full transition-colors ${
                  showGrid ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                    showGrid ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </label>
          </div>

          {/* 7 種格線格式選擇網格 */}
          <div className="mb-3">
            <div className="text-[11px] font-semibold text-slate-500 mb-1.5">選擇格線格式</div>
            <div className="grid grid-cols-2 gap-1.5">
              {GRID_STYLE_OPTIONS.map((opt) => {
                const active = showGrid && gridStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setGridStyle(opt.id)}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-xl border text-left transition ${
                      active
                        ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div
                      className={`shrink-0 rounded-md p-0.5 ${
                        active ? 'text-blue-600' : 'text-slate-400'
                      }`}
                    >
                      <GridStyleMiniIcon style={opt.id} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold leading-tight truncate">{opt.label}</div>
                      <div className="text-[9.5px] text-slate-400 truncate">{opt.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 格線間距距離設定 */}
          <div className="border-t border-slate-100 pt-2.5 mb-2.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-slate-600">格線間距 (畫布 cm)</span>
              <span className="text-[10.5px] font-mono text-blue-700 font-semibold">
                ＝ 實際 {realMetersPerGrid.toFixed(2)} m
              </span>
            </div>

            {/* 快捷間距按鈕 */}
            <div className="grid grid-cols-4 gap-1 mb-2">
              {GRID_SPACING_PRESETS_CM.map((val) => {
                const isSelected = Math.abs(gridSpacingCm - val) < 0.01;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setGridSpacingCm(val);
                      if (!showGrid) setShowGrid(true);
                    }}
                    className={`py-1 rounded-lg border text-[11px] font-mono font-semibold transition ${
                      isSelected
                        ? 'border-blue-500 bg-blue-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-blue-50'
                    }`}
                  >
                    {val}cm
                  </button>
                );
              })}
            </div>

            {/* 滑桿＋精準數值輸入 */}
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0.2}
                max={10}
                step={0.1}
                value={gridSpacingCm}
                onChange={(e) => {
                  setGridSpacingCm(parseFloat(e.target.value));
                  if (!showGrid) setShowGrid(true);
                }}
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <div className="flex items-center gap-0.5 shrink-0">
                <input
                  type="number"
                  min={0.2}
                  max={10}
                  step={0.1}
                  value={gridSpacingCm}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isNaN(v)) {
                      setGridSpacingCm(v);
                      if (!showGrid) setShowGrid(true);
                    }
                  }}
                  className="w-14 px-1.5 py-0.5 text-[11px] font-mono text-center border border-slate-300 rounded-md bg-white"
                />
                <span className="text-[10px] text-slate-500">cm</span>
              </div>
            </div>
          </div>

          {/* 格線透明度調整 */}
          <div className="border-t border-slate-100 pt-2.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold text-slate-600">格線透明度</span>
              <span className="text-[10.5px] font-mono text-slate-600 font-semibold">
                {Math.round(gridOpacity * 100)}%
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 mb-2">
              {[0.2, 0.4, 0.6, 1.0].map((val) => {
                const isSelected = Math.abs(gridOpacity - val) < 0.02;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setGridOpacity(val)}
                    className={`py-0.5 rounded-lg border text-[10.5px] font-mono font-semibold transition ${
                      isSelected
                        ? 'border-slate-700 bg-slate-800 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {Math.round(val * 100)}%
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={gridOpacity}
                onChange={(e) => setGridOpacity(parseFloat(e.target.value))}
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <div className="flex items-center gap-0.5 shrink-0">
                <input
                  type="number"
                  min={5}
                  max={100}
                  step={5}
                  value={Math.round(gridOpacity * 100)}
                  onChange={(e) => {
                    const pct = parseFloat(e.target.value);
                    if (!Number.isNaN(pct)) setGridOpacity(pct / 100);
                  }}
                  className="w-12 px-1 py-0.5 text-[11px] font-mono text-center border border-slate-300 rounded-md bg-white"
                />
                <span className="text-[10px] text-slate-500">%</span>
              </div>
            </div>
          </div>
          </div>,
          document.body
        )}
    </div>
  );
}

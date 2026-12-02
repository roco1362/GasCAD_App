import { Copy, Eye, EyeOff, RotateCw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PX_PER_CM } from '../../constants/canvas';
import { getDefById } from '../../data/blocks';
import {
  chooseFloatingBarPlacement,
  type FloatingBarSide,
  type ScreenBox,
} from '../../engine/floatingDodge';
import { getUnionBounds } from '../../engine/geometry';
import { getPxPerMeter } from '../../engine/scale';
import { worldToContainerPoint } from '../../engine/viewport';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { Point } from '../../types/element';
import type { DrawTool } from '../../types/interaction';

function isDrawingTool(tool: DrawTool): boolean {
  return (
    tool === 'LINE' ||
    tool === 'FREEHAND' ||
    tool === 'RECT' ||
    tool === 'CIRCLE' ||
    tool === 'TEXT'
  );
}

interface FloatingActionBarProps {
  containerSize: { width: number; height: number };
}

/**
 * 極簡小圖示浮動功能列（Concepts 風格）：
 * - 僅顯示必要小圖示：複製、鎖定/解鎖（鎖定時封閉實心反黑鎖頭）、刪除、左右鏡像、上下反轉
 * - 選取 >= 2 物件時自動顯示「鎖定群組 / 解除群組」
 * - 支援智慧閃避游標：繪圖工具模式下游標逼近會自動滑移至對側，拖曳／畫線途中自動淡出穿透不擋視線
 * - 詳細屬性按需展開
 */
export function FloatingActionBar({ containerSize }: FloatingActionBarProps) {
  const elements = useEditorStore((s) => s.elements);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const zoom = useEditorStore((s) => s.zoom);
  const canvasAngle = useEditorStore((s) => s.canvasAngle);
  const activeTool = useEditorStore((s) => s.activeTool);
  const floatDetailsOpen = useEditorStore((s) => s.floatDetailsOpen);

  const toggleGroupSelected = useEditorStore((s) => s.toggleGroupSelected);
  const ungroupCustomBlock = useEditorStore((s) => s.ungroupCustomBlock);
  const areSelectedInSingleGroup = useEditorStore((s) => s.areSelectedInSingleGroup);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const toggleLockSelected = useEditorStore((s) => s.toggleLockSelected);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const mirrorSelected = useEditorStore((s) => s.mirrorSelected);
  const rotateSelected = useEditorStore((s) => s.rotateSelected);
  const toggleFloatDetails = useEditorStore((s) => s.toggleFloatDetails);
  const updateSelectedProp = useEditorStore((s) => s.updateSelectedProp);
  const updateSelectedFrameField = useEditorStore((s) => s.updateSelectedFrameField);
  const toggleSelectedLabelVisibility = useEditorStore((s) => s.toggleSelectedLabelVisibility);
  const nudgeSelected = useEditorStore((s) => s.nudgeSelected);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const showToast = useUiStore((s) => s.showToast);

  const [dxCm, setDxCm] = useState(0);
  const [dyCm, setDyCm] = useState(0);
  const [dodgeSide, setDodgeSide] = useState<FloatingBarSide | null>(null);
  const [isHoldingDraw, setIsHoldingDraw] = useState(false);

  const barRef = useRef<HTMLDivElement | null>(null);
  const cursorRef = useRef<Point | null>(null);
  const dodgeSideRef = useRef<FloatingBarSide | null>(null);
  const holdingDrawRef = useRef(false);
  dodgeSideRef.current = dodgeSide;

  const selectedElements = useMemo(() => {
    const set = new Set(selectedIds);
    return elements.filter((el) => set.has(el.id));
  }, [elements, selectedIds]);

  const selectionBox = useMemo<ScreenBox | null>(() => {
    if (selectedElements.length === 0) return null;
    const bounds = getUnionBounds(selectedElements, { scaleCm, scaleM }, customBlocks);
    if (!bounds) return null;

    const vp = { panX, panY, zoom, canvasAngle };
    const corners = [
      worldToContainerPoint(bounds.minX, bounds.minY, vp),
      worldToContainerPoint(bounds.maxX, bounds.minY, vp),
      worldToContainerPoint(bounds.maxX, bounds.maxY, vp),
      worldToContainerPoint(bounds.minX, bounds.maxY, vp),
    ];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of corners) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
    }
    return { minX, maxX, minY, maxY };
  }, [selectedElements, scaleCm, scaleM, customBlocks, panX, panY, zoom, canvasAngle]);

  const latestCalcRef = useRef({
    selectionBox,
    containerSize,
    activeTool,
    floatDetailsOpen,
  });
  latestCalcRef.current = {
    selectionBox,
    containerSize,
    activeTool,
    floatDetailsOpen,
  };

  // 僅於「按住畫線／繪圖期間」讓浮動功能列即時跳開閃避游標；其餘所有狀況維持原位不跳動
  useEffect(() => {
    const container = document.getElementById('canvas-container');
    if (!container) return;

    const evaluateDrawDodge = () => {
      const { selectionBox: box, containerSize: cSize, floatDetailsOpen: details } =
        latestCalcRef.current;
      if (!holdingDrawRef.current || !box || details) return;

      const barEl = barRef.current;
      const barSize = {
        width: barEl?.offsetWidth || 280,
        height: barEl?.offsetHeight || 44,
      };
      const next = chooseFloatingBarPlacement({
        selectionBox: box,
        containerSize: cSize,
        barSize,
        cursor: cursorRef.current,
        currentSide: dodgeSideRef.current ?? 'top',
        allowLiveDodge: true,
        forcePickBest: false,
      });
      if (next.side !== dodgeSideRef.current) {
        dodgeSideRef.current = next.side;
        setDodgeSide(next.side);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (barRef.current && barRef.current.contains(e.target as Node)) return;
      const tool = latestCalcRef.current.activeTool;
      // 僅在按住左鍵畫線（直線／手繪／矩形／圓形）期間啟用浮動列閃避
      const shouldDodge = e.button === 0 && isDrawingTool(tool) && tool !== 'TEXT';
      if (!shouldDodge) return;

      const rect = container.getBoundingClientRect();
      cursorRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      holdingDrawRef.current = true;
      setIsHoldingDraw(true);
      evaluateDrawDodge();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!holdingDrawRef.current) return;
      const rect = container.getBoundingClientRect();
      cursorRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      evaluateDrawDodge();
    };

    const onPointerUp = () => {
      if (!holdingDrawRef.current) return;
      holdingDrawRef.current = false;
      dodgeSideRef.current = null;
      setIsHoldingDraw(false);
      setDodgeSide(null);
    };

    container.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });

    return () => {
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const positionStyle = useMemo(() => {
    if (selectedElements.length === 0) return null;

    // 僅按住畫線期間套用閃避游標的方位；其他狀況完全維持原本固定的正上方位置
    if (isHoldingDraw && dodgeSide && selectionBox && !floatDetailsOpen) {
      const placed = chooseFloatingBarPlacement({
        selectionBox,
        containerSize,
        barSize: {
          width: barRef.current?.offsetWidth || 280,
          height: barRef.current?.offsetHeight || 44,
        },
        cursor: cursorRef.current,
        currentSide: dodgeSide,
        allowLiveDodge: false,
        forcePickBest: false,
      });
      return {
        left: `${Math.round(placed.centerX)}px`,
        top: `${Math.round(placed.top)}px`,
      };
    }

    const bounds = getUnionBounds(selectedElements, { scaleCm, scaleM }, customBlocks);
    if (!bounds) return { left: '50%', top: '10px' };

    const topCenter = worldToContainerPoint((bounds.minX + bounds.maxX) / 2, bounds.minY, {
      panX,
      panY,
      zoom,
      canvasAngle,
    });

    const cw = containerSize.width || 800;
    const ch = containerSize.height || 600;
    const halfBarW = Math.min(cw / 2 - 8, (barRef.current?.offsetWidth || 280) / 2 + 8);
    const clampedX = Math.max(halfBarW, Math.min(cw - halfBarW, topCenter.x));
    const clampedY = Math.max(8, Math.min(ch - 56, topCenter.y - 54));

    return { left: `${clampedX.toFixed(0)}px`, top: `${clampedY.toFixed(0)}px` };
  }, [
    selectedElements,
    scaleCm,
    scaleM,
    customBlocks,
    panX,
    panY,
    zoom,
    canvasAngle,
    containerSize,
    isHoldingDraw,
    dodgeSide,
    selectionBox,
    floatDetailsOpen,
  ]);

  if (selectedElements.length === 0 || !positionStyle) return null;

  const isMulti = selectedElements.length >= 2;
  const singleEl = selectedElements.length === 1 ? selectedElements[0] : null;
  const singleDef = singleEl ? getDefById(singleEl.defId, customBlocks) : undefined;
  const allLocked = selectedElements.every((el) => el.locked);
  const isSingleGroup = isMulti && areSelectedInSingleGroup();
  const canUngroupCustomBlock = Boolean(singleEl && singleDef?.isCustom && !singleEl.locked);
  const showGroupBtn = isMulti || canUngroupCustomBlock;
  const isGroupedVisual = isSingleGroup || canUngroupCustomBlock;

  const pxPerM = getPxPerMeter({ scaleCm, scaleM });
  const singleLenCm = singleEl ? ((singleEl.lengthM || 1) * pxPerM) / PX_PER_CM : 0;

  return (
    <div
      id="floating-prop-bar"
      ref={barRef}
      className={`no-print absolute z-30 flex flex-col items-center transition-[left,top] duration-150 ease-out ${
        isHoldingDraw ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        left: positionStyle.left,
        top: positionStyle.top,
        transform: 'translateX(-50%)',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* 主極簡小圖示膠囊列（加大 2/3，兼顧觸控好點與精簡視覺） */}
      <div className="flex items-center bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl shadow-lg px-1.5 py-1 gap-1">
        {/* 多選或自訂圖塊時自動顯示：鎖定群組 / 解除群組（拆解自訂圖塊） */}
        {showGroupBtn && (
          <button
            type="button"
            onClick={() => {
              if (canUngroupCustomBlock && singleEl) {
                const count = ungroupCustomBlock(singleEl.id, customBlocks);
                if (count > 0) {
                  showToast(`已解除圖塊群組（拆解為 ${count} 個獨立物件）`);
                } else {
                  showToast('此圖塊無法再拆解');
                }
                return;
              }
              const res = toggleGroupSelected();
              if (res === 'grouped') showToast('已鎖定群組');
              if (res === 'ungrouped') showToast('已解除群組');
            }}
            data-tooltip={
              canUngroupCustomBlock
                ? '解除圖塊群組 (Ctrl+G)'
                : isSingleGroup
                  ? '解除群組 (Ctrl+G)'
                  : '鎖定群組 (Ctrl+G)'
            }
            data-tooltip-pos="top"
            aria-label="群組切換"
            className={`w-[34px] h-[34px] rounded-lg flex items-center justify-center transition ${
              isGroupedVisual
                ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <rect x="3" y="3" width="7" height="7" rx="1.5" fill={isGroupedVisual ? 'currentColor' : 'none'} />
              <rect x="14" y="14" width="7" height="7" rx="1.5" fill={isGroupedVisual ? 'currentColor' : 'none'} />
              <path d="M10 6.5h4.5a3 3 0 0 1 3 3V14M14 17.5H9.5a3 3 0 0 1-3-3V10" />
            </svg>
          </button>
        )}

        {/* 複製 */}
        <button
          type="button"
          onClick={() => {
            duplicateSelected();
            showToast('已複製物件');
          }}
          data-tooltip="複製 (Ctrl+D)"
          data-tooltip-pos="top"
          aria-label="複製"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 transition"
        >
          <Copy className="w-5 h-5" />
        </button>

        <div className="w-px h-5 bg-slate-200 mx-0.5" />

        {/* 鎖定 / 解鎖（鎖定時鎖頭必須封閉且實心反黑） */}
        <button
          type="button"
          onClick={() => {
            const locked = toggleLockSelected();
            showToast(locked ? '已鎖定物件位置' : '已解鎖物件');
          }}
          data-tooltip={allLocked ? '解鎖位置' : '鎖定位置'}
          data-tooltip-pos="top"
          aria-label={allLocked ? '解鎖位置' : '鎖定位置'}
          aria-pressed={allLocked}
          className={`w-[34px] h-[34px] rounded-lg flex items-center justify-center transition ${
            allLocked
              ? 'bg-slate-950 text-white shadow-xs hover:bg-slate-800'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          {allLocked ? (
            /* 鎖定狀態：鎖頭完全封閉且實心反黑 */
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
              <path
                d="M7 11V7a5 5 0 0 1 10 0v4"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <rect x="4" y="10.5" width="16" height="11" rx="2.5" fill="currentColor" />
              <circle cx="12" cy="15.5" r="1.4" fill="#020617" />
              <path d="M12 16.5v2" stroke="#020617" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          ) : (
            /* 未鎖定狀態：開啟線框鎖頭 */
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 7.4-2" strokeLinecap="round" />
            </svg>
          )}
        </button>

        {/* 刪除 */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => {
            deleteSelected();
            showToast('已刪除選取物件');
          }}
          data-tooltip="刪除 (Del)"
          data-tooltip-pos="top"
          aria-label="刪除"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35 transition"
        >
          <Trash2 className="w-5 h-5" />
        </button>

        <div className="w-px h-5 bg-slate-200 mx-0.5" />

        {/* 左右鏡像反轉 */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => mirrorSelected('X', customBlocks)}
          data-tooltip="左右鏡像"
          data-tooltip-pos="top"
          aria-label="左右鏡像"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="2.5 2" />
            <polygon points="9,6 4,18 9,18" fill="currentColor" />
            <polygon points="15,6 20,18 15,18" fill="none" />
          </svg>
        </button>

        {/* 上下反轉 */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => mirrorSelected('Y', customBlocks)}
          data-tooltip="上下反轉"
          data-tooltip-pos="top"
          aria-label="上下反轉"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <line x1="3" y1="12" x2="21" y2="12" strokeDasharray="2.5 2" />
            <polygon points="6,9 18,4 18,9" fill="currentColor" />
            <polygon points="6,15 18,20 18,15" fill="none" />
          </svg>
        </button>

        {/* 旋轉 45°（按一次旋轉一次） */}
        <button
          type="button"
          disabled={allLocked}
          onClick={() => rotateSelected(45, customBlocks)}
          data-tooltip="旋轉 45°"
          data-tooltip-pos="top"
          aria-label="旋轉 45 度"
          className="w-[34px] h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 transition"
        >
          <RotateCw className="w-5 h-5" />
        </button>

        <div className="w-px h-5 bg-slate-200 mx-0.5" />

        {/* 按需展開詳細屬性（平時收納不佔空間） */}
        <button
          type="button"
          onClick={toggleFloatDetails}
          data-tooltip="詳細屬性"
          data-tooltip-pos="top"
          aria-label="詳細屬性"
          className={`w-[34px] h-[34px] rounded-lg flex items-center justify-center transition ${
            floatDetailsOpen
              ? 'bg-blue-600 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <SlidersHorizontal className="w-5 h-5" />
        </button>
      </div>

      {/* 按需展開的詳細屬性氣泡抽屜 */}
      {floatDetailsOpen && (
        <div className="mt-1.5 bg-white/98 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl p-2.5 text-xs max-w-[92vw] sm:max-w-xl">
          {singleEl && singleDef ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-blue-800 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200 text-[11px]">
                {singleDef.name}
              </span>

              {/* 管材 / 管徑 */}
              {!singleDef.isFrame && !singleDef.isDrawShape && !singleDef.isCustom && (
                <div className="flex items-center gap-1">
                  <select
                    value={singleEl.material || ''}
                    onChange={(e) => updateSelectedProp('material', e.target.value)}
                    className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs font-semibold"
                  >
                    <option value="PE">PE</option>
                    <option value="BPE">BPE</option>
                    <option value="GIP">GIP</option>
                    <option value="VI">VI</option>
                    <option value="CIP">CIP</option>
                    <option value="PVC">PVC</option>
                    <option value="">無</option>
                  </select>
                  <input
                    type="text"
                    value={singleEl.diameter || ''}
                    placeholder="Ø25"
                    onChange={(e) => updateSelectedProp('diameter', e.target.value)}
                    className="w-16 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
              )}

              {/* 直管長度與省略繪製 */}
              {singleDef.isScalablePipe && (
                <div className="flex items-center gap-1 bg-slate-50 px-1.5 py-0.5 rounded-lg border border-slate-200">
                  <span className="text-[11px] text-slate-500">長度(M)</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0.05}
                    max={500}
                    value={singleEl.lengthM}
                    onChange={(e) =>
                      updateSelectedProp('lengthM', Math.max(0.05, parseFloat(e.target.value) || 0.05))
                    }
                    className="w-14 px-1 py-0.5 rounded border border-slate-300 bg-white text-xs font-mono text-center"
                  />
                  <span className="text-[10px] font-mono text-blue-700 font-semibold">
                    {singleEl.omitDraw ? '省略' : `${singleLenCm.toFixed(1)}cm`}
                  </span>
                  <label className="flex items-center gap-1 text-[11px] text-slate-600 ml-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(singleEl.omitDraw)}
                      onChange={(e) => updateSelectedProp('omitDraw', e.target.checked)}
                      className="accent-blue-600"
                    />
                    省略繪製
                  </label>
                </div>
              )}

              {/* 標註文字：方向統一平行於線，預設線段不顯示、可按需開啟 */}
              {!singleDef.isFrame && (
                <div className="flex items-center gap-1 bg-slate-50 px-1.5 py-0.5 rounded-lg border border-slate-200">
                  <span className="text-[11px] text-slate-500">文字</span>
                  <input
                    type="text"
                    value={singleEl.customText || ''}
                    placeholder="自動 / 自訂"
                    onChange={(e) => {
                      updateSelectedProp('customText', e.target.value);
                      if (e.target.value.trim() !== '' && singleEl.showLabel === false) {
                        updateSelectedProp('showLabel', true);
                      }
                    }}
                    className="w-28 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={toggleSelectedLabelVisibility}
                    className={`px-1.5 py-0.5 rounded text-[11px] font-semibold border flex items-center gap-0.5 ${
                      singleEl.showLabel === true
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-slate-300 bg-slate-100 text-slate-500'
                    }`}
                  >
                    {singleEl.showLabel === true ? (
                      <>
                        <Eye className="w-3 h-3" /> 顯示
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3 h-3" /> 隱藏
                      </>
                    )}
                  </button>
                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-blue-50 text-blue-700 font-semibold border border-blue-100">
                    平行於線
                  </span>
                </div>
              )}

              {/* 欣中 A4 竣工圖框表頭欄位 */}
              {singleDef.isFrame && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="區別 (如 711區)"
                    value={singleEl.frameData?.zone || ''}
                    onChange={(e) => updateSelectedFrameField('zone', e.target.value)}
                    className="w-20 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    placeholder="施工日期"
                    value={singleEl.frameData?.date || ''}
                    onChange={(e) => updateSelectedFrameField('date', e.target.value)}
                    className="w-24 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    placeholder="挖路許可證號"
                    value={singleEl.frameData?.permitNo || ''}
                    onChange={(e) => updateSelectedFrameField('permitNo', e.target.value)}
                    className="w-28 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    placeholder="派工編號"
                    value={singleEl.frameData?.dispatchNo || ''}
                    onChange={(e) => updateSelectedFrameField('dispatchNo', e.target.value)}
                    className="w-28 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    placeholder="工程編號"
                    value={singleEl.frameData?.jobNo || ''}
                    onChange={(e) => updateSelectedFrameField('jobNo', e.target.value)}
                    className="w-28 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    placeholder="工程位置"
                    value={singleEl.frameData?.address || ''}
                    onChange={(e) => updateSelectedFrameField('address', e.target.value)}
                    className="w-36 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    placeholder="承裝商"
                    value={singleEl.frameData?.contractor || ''}
                    onChange={(e) => updateSelectedFrameField('contractor', e.target.value)}
                    className="w-20 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                  />
                  {singleDef.id === 'frame_sinchung_ext' && (
                    <input
                      type="text"
                      placeholder="備註"
                      value={singleEl.frameData?.note || ''}
                      onChange={(e) => updateSelectedFrameField('note', e.target.value)}
                      className="w-40 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-xs"
                    />
                  )}
                </div>
              )}
            </div>
          ) : (
            /* 多選精準位移微調 */
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-200 text-[11px]">
                已選取 {selectedElements.length} 件
              </span>
              <span className="text-[11px] text-slate-500">位移(cm) ΔX</span>
              <input
                type="number"
                step={0.5}
                value={dxCm}
                onChange={(e) => setDxCm(parseFloat(e.target.value) || 0)}
                className="w-14 px-1 py-0.5 rounded border border-slate-300 text-[11px] font-mono text-center"
              />
              <span className="text-[11px] text-slate-500">ΔY</span>
              <input
                type="number"
                step={0.5}
                value={dyCm}
                onChange={(e) => setDyCm(parseFloat(e.target.value) || 0)}
                className="w-14 px-1 py-0.5 rounded border border-slate-300 text-[11px] font-mono text-center"
              />
              <button
                type="button"
                onClick={() => {
                  nudgeSelected(dxCm * PX_PER_CM, dyCm * PX_PER_CM, true);
                  setDxCm(0);
                  setDyCm(0);
                }}
                className="px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
              >
                移動
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

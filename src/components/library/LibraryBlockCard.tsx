import { Star } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { getBlockSvgContent } from '../../data/blocks';
import type { BlockDef } from '../../types/block';

export const LIB_REORDER_MIME = 'application/x-giso-lib-reorder';

interface LibraryBlockCardProps {
  def: BlockDef;
  isFavorite: boolean;
  isDragging: boolean;
  onAddToCenter: (defId: string) => void;
  onToggleFavorite: (defId: string) => void;
  onOpenContextDelete: (defId: string, clientX: number, clientY: number) => void;
  onDragStartBlock: (defId: string) => void;
  onDragEndBlock: () => void;
}

/**
 * 1:1 正方形純圖塊卡片：
 * - 不顯示說明文字（僅 tooltip 顯示名稱）
 * - 使用 SVG getBBox() 自動計算精準幾何置中與等比留白
 * - 支援：在圖塊區內上下拖曳排序、拖曳至畫布放置、點擊加到畫布、右鍵長按（或右鍵選單）刪除
 */
export function LibraryBlockCard({
  def,
  isFavorite,
  isDragging,
  onAddToCenter,
  onToggleFavorite,
  onOpenContextDelete,
  onDragStartBlock,
  onDragEndBlock,
}: LibraryBlockCardProps) {
  const groupRef = useRef<SVGGElement>(null);
  const [viewBox, setViewBox] = useState('-42 -42 84 84');
  const rightHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTriggeredRef = useRef(false);

  const svgMarkup = getBlockSvgContent(def, null, true, { scaleCm: 1, scaleM: 1 });

  useLayoutEffect(() => {
    const g = groupRef.current;
    if (!g) return;
    try {
      const bb = g.getBBox();
      if (bb.width > 0 && bb.height > 0) {
        const size = Math.max(bb.width, bb.height, 26);
        const pad = size * 0.24;
        const side = size + pad * 2;
        const cx = bb.x + bb.width / 2;
        const cy = bb.y + bb.height / 2;
        setViewBox(`${(cx - side / 2).toFixed(1)} ${(cy - side / 2).toFixed(1)} ${side.toFixed(1)} ${side.toFixed(1)}`);
      }
    } catch {
      // fallback default viewBox
    }
  }, [svgMarkup, def.id]);

  const clearRightHold = () => {
    if (rightHoldTimerRef.current) {
      clearTimeout(rightHoldTimerRef.current);
      rightHoldTimerRef.current = null;
    }
  };

  return (
    <div
      data-lib-card-id={def.id}
      draggable
      title={`${def.name}（上下拖曳可排序 · 拖至畫布放置 · 右鍵長按可刪除）`}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', def.id);
        e.dataTransfer.setData(LIB_REORDER_MIME, def.id);
        e.dataTransfer.effectAllowed = 'copyMove';
        onDragStartBlock(def.id);
      }}
      onDragEnd={() => onDragEndBlock()}
      onClick={() => onAddToCenter(def.id)}
      onPointerDown={(e) => {
        if (e.button === 2) {
          holdTriggeredRef.current = false;
          const cx = e.clientX;
          const cy = e.clientY;
          clearRightHold();
          rightHoldTimerRef.current = setTimeout(() => {
            holdTriggeredRef.current = true;
            onOpenContextDelete(def.id, cx, cy);
          }, 420);
        }
      }}
      onPointerUp={() => clearRightHold()}
      onPointerLeave={() => clearRightHold()}
      onContextMenu={(e) => {
        e.preventDefault();
        clearRightHold();
        if (!holdTriggeredRef.current) {
          onOpenContextDelete(def.id, e.clientX, e.clientY);
        }
      }}
      className={`lib-card-item lib-card-square group relative rounded-xl border bg-white hover:border-blue-400 hover:shadow-sm cursor-grab active:cursor-grabbing flex items-center justify-center p-1 overflow-hidden shrink-0 ${
        def.isCustom ? 'border-blue-200 bg-blue-50/20' : 'border-slate-200'
      } ${isDragging ? 'opacity-40 scale-95 border-blue-400' : ''}`}
    >
      <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet" className="w-full h-full pointer-events-none">
        <g
          ref={groupRef}
          transform={def.defaultAngle ? `rotate(${def.defaultAngle})` : undefined}
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      </svg>

      {/* 極簡星號收藏鈕（懸停顯示，已收藏常駐細星） */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(def.id);
        }}
        title={isFavorite ? '移出常用' : '加入常用'}
        className={`absolute top-0.5 right-0.5 w-4 h-4 rounded-full flex items-center justify-center transition ${
          isFavorite
            ? 'text-amber-500 opacity-95'
            : 'text-slate-300 opacity-0 group-hover:opacity-100 hover:text-amber-400'
        }`}
      >
        <Star className="w-2.5 h-2.5" fill={isFavorite ? 'currentColor' : 'none'} />
      </button>

      {/* 自訂永久圖塊微標記（純色圓點，不顯示文字） */}
      {def.isCustom && (
        <span
          title="永久自訂圖塊"
          className="absolute bottom-1 left-1 w-1.5 h-1.5 rounded-full bg-blue-500 pointer-events-none"
        />
      )}
    </div>
  );
}

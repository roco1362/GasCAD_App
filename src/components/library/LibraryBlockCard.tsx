import { ChevronLeft, ChevronUp, Crosshair, Star } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { getBlockSvgContent } from '../../data/blocks';
import type { BlockDef } from '../../types/block';

export const LIB_REORDER_MIME = 'application/x-giso-lib-reorder';
export const LIB_GROUP_MEMBER_MIME = 'application/x-giso-lib-group-member';

let activeLibraryDragDefId: string | null = null;
export function getActiveLibraryDragDefId(): string | null {
  return activeLibraryDragDefId;
}

const LEFT_LONG_PRESS_MS = 340;

interface LibraryBlockCardProps {
  def: BlockDef;
  /** 右側主清單的識別鍵（單圖塊為 def.id；圖塊群為 group.id） */
  entryId?: string;
  /** 若為圖塊群則傳入群內圖塊總數（>= 2） */
  groupCount?: number;
  /** 是否正被另一顆拖曳中的圖塊懸停在中央準備合併 */
  isMergeTarget?: boolean;
  /** 該圖塊群的橫向展開列目前是否開啟中 */
  isExpandedGroup?: boolean;
  /** 若渲染在橫向展開列內，傳入所屬群組 ID */
  sourceGroupId?: string;
  /** 若在展開列內且為第 0 格封面，顯示細緻封面標記 */
  isCoverInRow?: boolean;
  /** 橫向展開列內固定 56x56 尺寸 */
  inExpandedRow?: boolean;
  /** 手機版底部橫向滑動 Dock 模式（固定 52x52 正方形純圖示，停用 HTML5 draggable 避免干擾手指橫滑） */
  inBottomDock?: boolean;
  /** 外部容器是否正在橫向捲動（避免捲動結束放開誤觸放置） */
  isScrollingRef?: { current: boolean };
  /** 外部是否已進入長按排序模式（抑制點擊放置） */
  suppressTapRef?: { current: boolean };
  isFavorite: boolean;
  isDragging: boolean;
  onAddToCenter: (defId: string) => void;
  onToggleFavorite: (defId: string) => void;
  onOpenConnectionEditor?: (defId: string) => void;
  onOpenContextMenu: (entryId: string, defId: string, clientX: number, clientY: number) => void;
  onDragStartBlock: (entryId: string, defId: string, sourceGroupId?: string) => void;
  onDragEndBlock: () => void;
  onLongPressGroup?: (groupId: string, cardRect: DOMRect) => void;
}

/**
 * 1:1 正方形純圖塊卡片（同時支援單圖塊、圖塊群封面與展開列成員）：
 * - 不顯示說明文字（僅 tooltip 顯示名稱），以 SVG getBBox() 自動精準幾何置中
 * - 單擊／觸控輕點（位移 < 8px 且未捲動）：立即放上所見畫布中央並選取
 * - 右上角小圖示：開啟「設定接續點」專屬編輯視窗
 * - 長按圖塊群：浮出一列顯示群內全部圖塊
 * - 桌面拖曳：拖至畫布放置、拖至卡片上下縫隙排序、拖至另一張卡片中央合併成圖塊群
 * - 右鍵：開啟管理選單（設定接續點、編輯屬性、加入／移出／解散圖塊群、設為封面、刪除）
 */
export function LibraryBlockCard({
  def,
  entryId,
  groupCount,
  isMergeTarget = false,
  isExpandedGroup = false,
  sourceGroupId,
  isCoverInRow = false,
  inExpandedRow = false,
  inBottomDock = false,
  isScrollingRef,
  suppressTapRef,
  isFavorite,
  isDragging,
  onAddToCenter,
  onToggleFavorite,
  onOpenConnectionEditor,
  onOpenContextMenu,
  onDragStartBlock,
  onDragEndBlock,
  onLongPressGroup,
}: LibraryBlockCardProps) {
  const resolvedEntryId = entryId || def.id;
  const isGroupCard = Boolean(groupCount && groupCount >= 2);
  const isTouchDevice =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  const disableNativeDrag = inBottomDock || isTouchDevice;

  const cardRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const [viewBox, setViewBox] = useState('-42 -42 84 84');

  const rightHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rightHoldTriggeredRef = useRef(false);

  const leftHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leftPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const leftHoldTriggeredRef = useRef(false);

  const tapStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  } | null>(null);
  const placedAtRef = useRef<number>(0);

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
        setViewBox(
          `${(cx - side / 2).toFixed(1)} ${(cy - side / 2).toFixed(1)} ${side.toFixed(1)} ${side.toFixed(1)}`
        );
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

  const clearLeftHold = () => {
    if (leftHoldTimerRef.current) {
      clearTimeout(leftHoldTimerRef.current);
      leftHoldTimerRef.current = null;
    }
    leftPressStartRef.current = null;
  };

  const getScrollParent = (): HTMLElement | null =>
    (cardRef.current?.closest('.toolbar-scroll-rail') as HTMLElement | null) ?? null;

  const tooltip = isGroupCard
    ? `${def.name}（${groupCount}）`
    : inExpandedRow && isCoverInRow
      ? `${def.name}（封面）`
      : def.name;

  return (
    <div
      ref={cardRef}
      data-lib-card-id={inExpandedRow ? undefined : resolvedEntryId}
      data-lib-row-block-id={inExpandedRow ? def.id : undefined}
      draggable={!disableNativeDrag}
      data-tooltip={tooltip}
      data-tooltip-pos={inExpandedRow || inBottomDock ? 'top' : 'left'}
      onDragStart={(e) => {
        if (disableNativeDrag) {
          e.preventDefault();
          return;
        }
        clearLeftHold();
        clearRightHold();
        activeLibraryDragDefId = def.id;
        e.dataTransfer.setData('text/plain', def.id);
        e.dataTransfer.setData(LIB_REORDER_MIME, resolvedEntryId);
        if (sourceGroupId) {
          e.dataTransfer.setData(
            LIB_GROUP_MEMBER_MIME,
            JSON.stringify({ groupId: sourceGroupId, blockId: def.id })
          );
        }
        e.dataTransfer.effectAllowed = 'copyMove';
        onDragStartBlock(resolvedEntryId, def.id, sourceGroupId);
      }}
      onDragEnd={() => {
        activeLibraryDragDefId = null;
        onDragEndBlock();
      }}
      onClick={(e) => {
        // 若剛於觸控 onPointerUp 立即放置過，忽略後續合成 click 避免重複放置
        if (performance.now() - placedAtRef.current < 500) {
          e.stopPropagation();
          return;
        }
        if (leftHoldTriggeredRef.current) {
          e.stopPropagation();
          leftHoldTriggeredRef.current = false;
          return;
        }
        if (suppressTapRef?.current || isScrollingRef?.current || isDragging) {
          e.stopPropagation();
          return;
        }
        onAddToCenter(def.id);
      }}
      onPointerDown={(e) => {
        if (e.button === 2) {
          rightHoldTriggeredRef.current = false;
          const cx = e.clientX;
          const cy = e.clientY;
          clearRightHold();
          rightHoldTimerRef.current = setTimeout(() => {
            rightHoldTriggeredRef.current = true;
            onOpenContextMenu(resolvedEntryId, def.id, cx, cy);
          }, 420);
          return;
        }

        if (e.pointerType === 'touch' || e.pointerType === 'pen') {
          const scroller = getScrollParent();
          tapStartRef.current = {
            pointerId: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            scrollLeft: scroller?.scrollLeft ?? 0,
            scrollTop: scroller?.scrollTop ?? 0,
            moved: false,
          };
        }

        if (e.button === 0 && isGroupCard && onLongPressGroup) {
          leftHoldTriggeredRef.current = false;
          leftPressStartRef.current = { x: e.clientX, y: e.clientY };
          clearLeftHold();
          const holdMs = e.pointerType === 'touch' ? 420 : LEFT_LONG_PRESS_MS;
          leftHoldTimerRef.current = setTimeout(() => {
            if (isScrollingRef?.current || suppressTapRef?.current) return;
            leftHoldTriggeredRef.current = true;
            tapStartRef.current = null;
            const rect = cardRef.current?.getBoundingClientRect();
            if (rect) {
              onLongPressGroup(resolvedEntryId, rect);
            }
          }, holdMs);
        }
      }}
      onPointerMove={(e) => {
        if (tapStartRef.current && tapStartRef.current.pointerId === e.pointerId) {
          if (Math.hypot(e.clientX - tapStartRef.current.x, e.clientY - tapStartRef.current.y) >= 8) {
            tapStartRef.current.moved = true;
          }
        }
        if (!leftPressStartRef.current) return;
        if (
          Math.hypot(e.clientX - leftPressStartRef.current.x, e.clientY - leftPressStartRef.current.y) >= 8
        ) {
          clearLeftHold();
        }
      }}
      onPointerUp={(e) => {
        clearRightHold();
        clearLeftHold();
        const start = tapStartRef.current;
        tapStartRef.current = null;

        if ((e.pointerType === 'touch' || e.pointerType === 'pen') && start && start.pointerId === e.pointerId) {
          const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
          const scroller = getScrollParent();
          const scrollDeltaX = scroller ? Math.abs(scroller.scrollLeft - start.scrollLeft) : 0;
          const scrollDeltaY = scroller ? Math.abs(scroller.scrollTop - start.scrollTop) : 0;
          const wasScrolling = scrollDeltaX >= 4 || scrollDeltaY >= 4 || Boolean(isScrollingRef?.current);

          if (
            !start.moved &&
            dist < 8 &&
            !wasScrolling &&
            !suppressTapRef?.current &&
            !leftHoldTriggeredRef.current &&
            !isDragging
          ) {
            placedAtRef.current = performance.now();
            onAddToCenter(def.id);
          }
        }
      }}
      onPointerCancel={() => {
        tapStartRef.current = null;
        clearRightHold();
        clearLeftHold();
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') {
          clearRightHold();
          clearLeftHold();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        clearRightHold();
        clearLeftHold();
        if (!rightHoldTriggeredRef.current && !inBottomDock) {
          onOpenContextMenu(resolvedEntryId, def.id, e.clientX, e.clientY);
        }
      }}
      className={`lib-card-item group relative rounded-xl border bg-white hover:border-blue-400 hover:shadow-sm ${
        disableNativeDrag ? 'touch-lib-card' : ''
      } ${
        inBottomDock
          ? 'cursor-pointer active:scale-95 transition-transform duration-100'
          : 'cursor-grab active:cursor-grabbing transition-all'
      } flex items-center justify-center p-1 overflow-hidden shrink-0 ${
        inBottomDock ? 'w-[52px] h-[52px]' : inExpandedRow ? 'w-14 h-14' : 'lib-card-square'
      } ${
        isMergeTarget
          ? 'border-indigo-500 ring-2 ring-indigo-400 bg-indigo-50/70 scale-[1.04]'
          : isExpandedGroup
            ? 'border-indigo-500 ring-2 ring-indigo-300 bg-indigo-50/30'
            : isGroupCard
              ? 'border-indigo-300/90 shadow-[2px_2px_0_0_rgba(99,102,241,0.22)]'
              : isCoverInRow
                ? 'border-indigo-300 bg-indigo-50/20'
                : 'border-slate-200'
      } ${
        isDragging
          ? inBottomDock
            ? 'ring-2 ring-blue-500 border-blue-500 bg-blue-50/40 shadow-md scale-105'
            : 'opacity-40 scale-95 border-blue-400'
          : ''
      }`}
    >
      <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet" className="w-full h-full pointer-events-none">
        <g
          ref={groupRef}
          transform={def.defaultAngle ? `rotate(${def.defaultAngle})` : undefined}
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      </svg>

      {/* 圖塊群專屬微提示：右側欄向左展開／手機底部 Dock 向上展開 */}
      {isGroupCard && !isMergeTarget && (
        <span
          aria-hidden="true"
          className={
            inBottomDock
              ? 'pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 text-indigo-400/85 group-hover:text-indigo-600 transition-colors'
              : 'pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-indigo-400/80 group-hover:text-indigo-600 transition-colors'
          }
        >
          {inBottomDock ? (
            <ChevronUp className="w-2.5 h-2.5 stroke-[2.5]" />
          ) : (
            <ChevronLeft className="w-2.5 h-2.5 stroke-[2.5]" />
          )}
        </span>
      )}

      {/* 拖曳重疊準備合併成圖塊群時的覆蓋提示 */}
      {isMergeTarget && (
        <div className="pointer-events-none absolute inset-0 bg-indigo-600/20 backdrop-blur-[1px] flex items-center justify-center">
          <span className="px-1.5 py-0.5 rounded-full bg-indigo-600 text-white text-[9px] font-bold shadow">
            {isGroupCard ? '加入群組' : '合併成群'}
          </span>
        </div>
      )}

      {/* 展開列內第 0 格「封面」標記 */}
      {inExpandedRow && isCoverInRow && (
        <span
          title="此圖塊群的封面代表"
          className="pointer-events-none absolute bottom-0.5 right-0.5 px-1 rounded bg-indigo-600/90 text-white text-[8px] font-bold leading-tight"
        >
          封面
        </span>
      )}

      {/* 左下角極簡狀態微標記：已設接續點數量／管段標記 */}
      {!isMergeTarget && (def.connectionPoints?.length || 0) > 0 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-0.5 left-0.5 px-1 rounded text-[8px] font-bold leading-tight ${
            def.isResizablePipe && def.connectionPoints?.length === 2
              ? 'bg-blue-600/90 text-white'
              : 'bg-emerald-600/85 text-white'
          }`}
        >
          {def.isResizablePipe && def.connectionPoints?.length === 2
            ? '管'
            : def.connectionPoints!.length}
        </span>
      )}

      {/* 左上角星號收藏鈕（懸停顯示，已收藏常駐細星） */}
      {!isMergeTarget && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(def.id);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          data-tooltip={isFavorite ? '移出常用' : '加入常用'}
          data-tooltip-pos="left"
          aria-label={isFavorite ? '移出常用' : '加入常用'}
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full flex items-center justify-center transition ${
            isFavorite
              ? 'text-amber-500 opacity-95'
              : 'text-slate-300 opacity-0 group-hover:opacity-100 hover:text-amber-400'
          }`}
        >
          <Star className="w-2.5 h-2.5" fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
      )}

      {/* 右上角「設定接續點」入口小圖示 */}
      {!isMergeTarget && !def.isFrame && onOpenConnectionEditor && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenConnectionEditor(def.id);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          data-tooltip={
            (def.connectionPoints?.length || 0) > 0
              ? `設定接續點（已設 ${def.connectionPoints!.length} 點${def.isResizablePipe ? '・管段' : ''}）`
              : '設定接續點'
          }
          data-tooltip-pos="left"
          aria-label="設定接續點"
          className={`absolute top-0.5 right-0.5 w-4 h-4 rounded-full flex items-center justify-center transition ${
            (def.connectionPoints?.length || 0) > 0
              ? 'text-emerald-600 bg-emerald-50/90 opacity-90 hover:bg-emerald-100'
              : 'text-slate-400 bg-white/80 opacity-0 group-hover:opacity-100 hover:text-emerald-600 hover:bg-emerald-50'
          }`}
        >
          <Crosshair className="w-2.5 h-2.5" />
        </button>
      )}
    </div>
  );
}

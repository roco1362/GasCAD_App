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
const MOBILE_LONG_PRESS_MS = 500;

interface LibraryBlockCardProps {
  def: BlockDef;
  /** 右側主清單的識別鍵（單圖塊為 def.id；圖塊群為 group.id） */
  entryId?: string;
  /** 鼠標移入時短暫顯示的基礎屬性名稱（預設取 def.name；空白時不顯示） */
  tooltipName?: string;
  /** 若為圖塊群則傳入群內圖塊總數（>= 2） */
  groupCount?: number;
  /** 是否正被另一顆拖曳中的圖塊懸停在中央準備合併 */
  isMergeTarget?: boolean;
  /** 該圖塊群的橫向展開列目前是否開啟中 */
  isExpandedGroup?: boolean;
  /** 若渲染在橫向展開列內，傳入所屬群組 ID */
  sourceGroupId?: string;
  /** 若在展開列內且為第 0 格封面 */
  isCoverInRow?: boolean;
  /** 橫向展開列內固定 56x56 尺寸 */
  inExpandedRow?: boolean;
  /** 手機版底部橫向滑動 Dock 模式（固定 52x52 正方形純圖示，停用 HTML5 draggable 避免干擾手指橫滑） */
  inBottomDock?: boolean;
  /** 外部容器是否正在橫向捲動（避免捲動結束放開誤觸放置） */
  isScrollingRef?: { current: boolean };
  /** 外部是否已進入長按排序模式（抑制點擊放置） */
  suppressTapRef?: { current: boolean };
  isFavorite?: boolean;
  isDragging: boolean;
  onAddToCenter: (defId: string) => void;
  onToggleFavorite?: (defId: string) => void;
  onOpenConnectionEditor?: (defId: string) => void;
  onOpenContextMenu: (entryId: string, defId: string, clientX: number, clientY: number) => void;
  onDragStartBlock: (entryId: string, defId: string, sourceGroupId?: string) => void;
  onDragEndBlock: () => void;
  onLongPressGroup?: (groupId: string, cardRect: DOMRect) => void;
  onLongPressSingle?: (entryId: string, defId: string, cardRect: DOMRect) => void;
}

/**
 * 1:1 純淨圖塊卡片（桌面版與手機版一致）：
 * - 僅保留純白背景與置中放大的圖塊幾何圖形本身；滑鼠移入時短暫浮出基礎屬性名稱並自動淡出
 * - 單擊／觸控輕點（位移 < 8px 且未捲動）：立即放上貼圖區畫布並選取
 * - 長按圖塊群：浮出一列顯示群內全部圖塊
 * - 手機版長按單一圖塊：開啟圖塊編輯／管理視窗
 * - 桌面拖曳：拖至畫布放置、拖至卡片上下縫隙排序、拖至另一張卡片中央合併成圖塊群
 * - 右鍵：開啟管理選單（設定接續點、編輯屬性、加入／移出／解散圖塊群、設為封面、刪除）
 */
export function LibraryBlockCard({
  def,
  entryId,
  tooltipName,
  groupCount,
  isMergeTarget = false,
  isExpandedGroup = false,
  sourceGroupId,
  inExpandedRow = false,
  inBottomDock = false,
  isScrollingRef,
  suppressTapRef,
  isDragging,
  onAddToCenter,
  onOpenContextMenu,
  onDragStartBlock,
  onDragEndBlock,
  onLongPressGroup,
  onLongPressSingle,
}: LibraryBlockCardProps) {
  const resolvedEntryId = entryId || def.id;
  const resolvedTooltipName = (tooltipName !== undefined ? tooltipName : def.name).trim();
  const tooltipPos = inExpandedRow || inBottomDock ? 'top' : 'left';
  const isGroupCard = Boolean(groupCount && groupCount >= 2);
  const isTouchDevice =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  const disableNativeDrag = inBottomDock || isTouchDevice;

  const cardRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const [viewBox, setViewBox] = useState('-30 -30 60 60');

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
        // 讓圖塊幾何自動等比例置中放大，佔滿卡片約 80% 寬高（搭配 6px 內距）
        const size = Math.max(bb.width, bb.height, 14);
        const pad = size * 0.12;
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

  return (
    <div
      ref={cardRef}
      data-lib-card-id={inExpandedRow ? undefined : resolvedEntryId}
      data-lib-row-block-id={inExpandedRow ? def.id : undefined}
      data-tooltip={!isDragging && resolvedTooltipName ? resolvedTooltipName : undefined}
      data-tooltip-pos={!isDragging && resolvedTooltipName ? tooltipPos : undefined}
      draggable={!disableNativeDrag}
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

        if (e.button === 0 && ((isGroupCard && onLongPressGroup) || (!isGroupCard && onLongPressSingle))) {
          leftHoldTriggeredRef.current = false;
          leftPressStartRef.current = { x: e.clientX, y: e.clientY };
          clearLeftHold();
          const scroller = getScrollParent();
          const startScrollLeft = scroller?.scrollLeft ?? 0;
          const startScrollTop = scroller?.scrollTop ?? 0;
          const holdMs = inBottomDock || e.pointerType === 'touch' ? MOBILE_LONG_PRESS_MS : LEFT_LONG_PRESS_MS;
          leftHoldTimerRef.current = setTimeout(() => {
            const curScroller = getScrollParent();
            const scrollDeltaX = curScroller ? Math.abs(curScroller.scrollLeft - startScrollLeft) : 0;
            const scrollDeltaY = curScroller ? Math.abs(curScroller.scrollTop - startScrollTop) : 0;
            if (isScrollingRef?.current || scrollDeltaX >= 4 || scrollDeltaY >= 4) {
              return;
            }
            leftHoldTriggeredRef.current = true;
            if (suppressTapRef) {
              suppressTapRef.current = true;
              setTimeout(() => {
                suppressTapRef.current = false;
              }, 500);
            }
            tapStartRef.current = null;
            const rect = cardRef.current?.getBoundingClientRect();
            if (!rect) return;
            if (isGroupCard && onLongPressGroup) {
              onLongPressGroup(resolvedEntryId, rect);
            } else if (!isGroupCard && onLongPressSingle) {
              onLongPressSingle(resolvedEntryId, def.id, rect);
            }
          }, holdMs);
        }
      }}
      onPointerMove={(e) => {
        if (tapStartRef.current && tapStartRef.current.pointerId === e.pointerId) {
          const scroller = getScrollParent();
          const scrollDeltaX = scroller ? Math.abs(scroller.scrollLeft - tapStartRef.current.scrollLeft) : 0;
          const scrollDeltaY = scroller ? Math.abs(scroller.scrollTop - tapStartRef.current.scrollTop) : 0;
          if (
            Math.hypot(e.clientX - tapStartRef.current.x, e.clientY - tapStartRef.current.y) >= 8 ||
            scrollDeltaX >= 4 ||
            scrollDeltaY >= 4
          ) {
            tapStartRef.current.moved = true;
            clearLeftHold();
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
      className={`lib-card-item group relative rounded-xl hover:shadow-sm ${
        disableNativeDrag ? 'touch-lib-card' : ''
      } ${
        inBottomDock
          ? 'cursor-pointer active:scale-95 transition-transform duration-100'
          : 'cursor-grab active:cursor-grabbing transition-all'
      } flex items-center justify-center p-[6px] overflow-hidden shrink-0 ${
        inBottomDock ? 'w-[52px] h-[52px]' : inExpandedRow ? 'w-14 h-14' : 'lib-card-square'
      } ${
        isMergeTarget
          ? 'border-2 border-indigo-500 ring-2 ring-indigo-400 bg-indigo-50/40 scale-[1.04]'
          : isExpandedGroup
            ? 'border-2 border-indigo-500 ring-2 ring-indigo-300 bg-amber-50/40'
            : isGroupCard
              ? 'border-2 border-amber-400 bg-amber-50/40 hover:border-amber-500'
              : 'border border-slate-200 bg-white hover:border-blue-400'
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
    </div>
  );
}

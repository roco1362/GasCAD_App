import { useCallback, useEffect, useRef, useState } from 'react';
import type { GalleryDragPayload, GalleryDropTarget } from './galleryDragTypes';

const LONG_PRESS_MS = 350;
const AUTO_EXPAND_MS = 550;
const AUTO_SCROLL_EDGE_PX = 96;
const MIN_SCROLL_PX_PER_FRAME = 4.5;
const MAX_EXTRA_SCROLL_PX_PER_FRAME = 18;

interface UseGalleryPointerDragOptions {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  isFolderDescendantOf: (possibleDescendantId: string | null, ancestorId: string) => boolean;
  onLongPressOpenActions: (payload: GalleryDragPayload, point: { x: number; y: number }) => void;
  onClearActions: () => void;
  onAutoExpandSection: (sectionId: string) => void;
  onCommitDrop: (drag: GalleryDragPayload, target: GalleryDropTarget) => void;
}

interface PendingPressState {
  payload: GalleryDragPayload;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  longPressFired: boolean;
  dragging: boolean;
}

function isSameDropTarget(a: GalleryDropTarget | null, b: GalleryDropTarget | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === 'into-folder' && b.type === 'into-folder') {
    return a.folderId === b.folderId && a.sourceKey === b.sourceKey;
  }
  if (a.type === 'reorder-section' && b.type === 'reorder-section') {
    return a.anchorId === b.anchorId && a.edge === b.edge && a.index === b.index;
  }
  if (a.type === 'reorder-folder' && b.type === 'reorder-folder') {
    return (
      a.parentId === b.parentId &&
      a.anchorId === b.anchorId &&
      a.edge === b.edge &&
      a.index === b.index
    );
  }
  if (a.type === 'reorder-project' && b.type === 'reorder-project') {
    return (
      a.parentId === b.parentId &&
      a.anchorId === b.anchorId &&
      a.edge === b.edge &&
      a.index === b.index
    );
  }
  return false;
}

function parseParentAttr(raw: string | null): string | null {
  if (!raw || raw === '__ROOT__') return null;
  return raw;
}

function pointInRect(x: number, y: number, rect: DOMRect, pad = 0): boolean {
  return (
    x >= rect.left - pad &&
    x <= rect.right + pad &&
    y >= rect.top - pad &&
    y <= rect.bottom + pad
  );
}

/**
 * 圖庫統一長按與自由拖曳控制器：
 * - 長按 0.35 秒顯示浮動操作膠囊；長按不放直接拖動即無縫進入自由移動模式
 * - 滑鼠亦支援直接按住拖曳（>10px）
 * - 拖曳靠近捲動區上下邊緣時，透過 requestAnimationFrame 順暢自動往上／往下捲動並即時更新放置位置
 */
export function useGalleryPointerDrag({
  scrollContainerRef,
  isFolderDescendantOf,
  onLongPressOpenActions,
  onClearActions,
  onAutoExpandSection,
  onCommitDrop,
}: UseGalleryPointerDragOptions) {
  const [activeDrag, setActiveDrag] = useState<GalleryDragPayload | null>(null);
  const [dropTarget, setDropTarget] = useState<GalleryDropTarget | null>(null);
  const [autoScrollDir, setAutoScrollDir] = useState<'up' | 'down' | null>(null);

  const ghostRef = useRef<HTMLDivElement | null>(null);
  const pendingRef = useRef<PendingPressState | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoExpandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoExpandTargetIdRef = useRef<string | null>(null);
  const pointerPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dropTargetRef = useRef<GalleryDropTarget | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const autoScrollDirRef = useRef<'up' | 'down' | null>(null);

  // 保持最新回呼參考，避免 window listener 頻繁重綁
  const callbacksRef = useRef({
    isFolderDescendantOf,
    onLongPressOpenActions,
    onClearActions,
    onAutoExpandSection,
    onCommitDrop,
  });
  callbacksRef.current = {
    isFolderDescendantOf,
    onLongPressOpenActions,
    onClearActions,
    onAutoExpandSection,
    onCommitDrop,
  };

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const clearAutoExpandTimer = useCallback(() => {
    if (autoExpandTimerRef.current) {
      clearTimeout(autoExpandTimerRef.current);
      autoExpandTimerRef.current = null;
    }
    autoExpandTargetIdRef.current = null;
  }, []);

  const updateGhostPosition = useCallback((x: number, y: number) => {
    const el = ghostRef.current;
    if (!el) return;
    const w = el.offsetWidth || 168;
    const h = el.offsetHeight || 76;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gapX = 26;
    const gapY = 24;
    const margin = 10;

    // 預設放在游標右下方並保持間距，完全閃開游標尖端與目標視線；貼近邊界時自動翻轉至左側或上方
    let left = x + gapX;
    if (left + w > vw - margin) {
      left = x - w - gapX;
    }
    left = Math.max(margin, Math.min(vw - w - margin, left));

    let top = y + gapY;
    if (top + h > vh - margin) {
      top = y - h - gapY;
    }
    top = Math.max(margin, Math.min(vh - h - margin, top));

    el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }, []);

  const isInvalidFolderTarget = useCallback(
    (drag: GalleryDragPayload, candidateFolderId: string | null): boolean => {
      if (drag.kind === 'project') return false;
      if (!candidateFolderId) return false;
      if (candidateFolderId === drag.id) return true;
      return callbacksRef.current.isFolderDescendantOf(candidateFolderId, drag.id);
    },
    []
  );

  const isPointerOverBreadcrumb = useCallback((x: number, y: number): boolean => {
    const crumbs = document.querySelectorAll<HTMLElement>('[data-drop-crumb]');
    for (const el of crumbs) {
      if (pointInRect(x, y, el.getBoundingClientRect(), 4)) return true;
    }
    return false;
  }, []);

  const evaluateDropTarget = useCallback(
    (drag: GalleryDragPayload, x: number, y: number): GalleryDropTarget | null => {
      // 1. 頂部麵包屑路徑（返回上層／所有圖庫／祖先資料夾）
      const crumbs = document.querySelectorAll<HTMLElement>('[data-drop-crumb]');
      for (const el of crumbs) {
        const rect = el.getBoundingClientRect();
        if (pointInRect(x, y, rect, 4)) {
          const targetId = parseParentAttr(el.getAttribute('data-drop-crumb'));
          if (isInvalidFolderTarget(drag, targetId)) return null;
          const label = el.getAttribute('data-drop-label') || (targetId ? '上層資料夾' : '最外層');
          return {
            type: 'into-folder',
            folderId: targetId,
            label,
            sourceKey: `crumb:${targetId ?? '__ROOT__'}`,
          };
        }
      }

      // 2. 根目錄頂端「移至最外層」區
      const rootZone = document.querySelector<HTMLElement>('[data-drop-root-zone]');
      if (rootZone) {
        const rect = rootZone.getBoundingClientRect();
        if (pointInRect(x, y, rect, 2)) {
          return {
            type: 'into-folder',
            folderId: null,
            label: drag.kind === 'project' ? '最外層' : '最外層大群組',
            sourceKey: 'root-zone',
          };
        }
      }

      // 僅在捲動容器視口範圍內檢查卡片與群組（避免誤觸被頂部 header 遮住的元素）
      const scroller = scrollContainerRef.current;
      if (scroller) {
        const scRect = scroller.getBoundingClientRect();
        if (y < scRect.top - 8 || y > scRect.bottom + 8) {
          return null;
        }
      }

      // 3. 資料夾卡片（支援放開移入 或 左右／上下插入排序）
      const folderCards = document.querySelectorAll<HTMLElement>('[data-folder-card]');
      for (const el of folderCards) {
        const rect = el.getBoundingClientRect();
        const isListLayout = el.getAttribute('data-layout') === 'list';
        if (!pointInRect(x, y, rect, isListLayout ? 0 : 8)) continue;

        const fid = el.getAttribute('data-folder-card') || '';
        const parentId = parseParentAttr(el.getAttribute('data-parent-id'));
        const itemIndex = Number(el.getAttribute('data-item-index') ?? '0');
        const folderName = el.getAttribute('data-folder-name') || '資料夾';

        if (fid === drag.id) return null;

        if (drag.kind === 'project') {
          return {
            type: 'into-folder',
            folderId: fid,
            label: folderName,
            sourceKey: `folder:${fid}`,
          };
        }

        // 拖曳資料夾／大群組時：先確認父層不能是自身子孫
        if (isInvalidFolderTarget(drag, parentId)) return null;

        const ratio = isListLayout
          ? (y - rect.top) / Math.max(rect.height, 1)
          : (x - rect.left) / Math.max(rect.width, 1);
        const edgeThreshold = isListLayout ? 0.28 : 0.25;

        if (ratio < edgeThreshold) {
          return {
            type: 'reorder-folder',
            parentId,
            index: itemIndex,
            anchorId: fid,
            edge: 'before',
          };
        }
        if (ratio > 1 - edgeThreshold) {
          return {
            type: 'reorder-folder',
            parentId,
            index: itemIndex + 1,
            anchorId: fid,
            edge: 'after',
          };
        }
        if (isInvalidFolderTarget(drag, fid)) return null;
        return {
          type: 'into-folder',
          folderId: fid,
          label: folderName,
          sourceKey: `folder:${fid}`,
        };
      }

      // 4. 圖檔卡片（支援拖曳圖檔至左右／上下插入任意位置，包含跨不同展開群組）
      const projectCards = document.querySelectorAll<HTMLElement>('[data-project-card]');
      for (const el of projectCards) {
        const rect = el.getBoundingClientRect();
        const isListLayout = el.getAttribute('data-layout') === 'list';
        if (!pointInRect(x, y, rect, isListLayout ? 0 : 8)) continue;

        const pid = el.getAttribute('data-project-card') || '';
        const parentId = parseParentAttr(el.getAttribute('data-parent-id'));
        const itemIndex = Number(el.getAttribute('data-item-index') ?? '0');

        if (drag.kind === 'project') {
          if (pid === drag.id) return null;
          const ratio = isListLayout
            ? (y - rect.top) / Math.max(rect.height, 1)
            : (x - rect.left) / Math.max(rect.width, 1);
          return {
            type: 'reorder-project',
            parentId,
            index: ratio < 0.5 ? itemIndex : itemIndex + 1,
            anchorId: pid,
            edge: ratio < 0.5 ? 'before' : 'after',
          };
        }

        // 若拖曳的是資料夾並經過某個群組內的圖檔卡片，視為移入該群組
        if (parentId && !isInvalidFolderTarget(drag, parentId)) {
          const sectionEl = document.querySelector<HTMLElement>(
            `[data-section-header="${parentId}"]`
          );
          const label = sectionEl?.getAttribute('data-section-name') || '此群組';
          return {
            type: 'into-folder',
            folderId: parentId,
            label,
            sourceKey: `section:${parentId}`,
          };
        }
        return null;
      }

      // 5. 頂層大群組標題列（支援上下排序群組，或將資料夾／檔案移入該群組）
      const sectionHeaders = document.querySelectorAll<HTMLElement>('[data-section-header]');
      for (const el of sectionHeaders) {
        const rect = el.getBoundingClientRect();
        if (!pointInRect(x, y, rect, 6)) continue;

        const sid = el.getAttribute('data-section-header') || '';
        const sIndex = Number(el.getAttribute('data-section-index') ?? '0');
        const sName = el.getAttribute('data-section-name') || '群組';
        const isExpanded = el.getAttribute('data-section-expanded') === 'true';

        if (drag.kind === 'project') {
          return {
            type: 'into-folder',
            folderId: sid,
            label: sName,
            sourceKey: `section:${sid}`,
            collapsedSectionId: isExpanded ? undefined : sid,
          };
        }

        const relY = (y - rect.top) / Math.max(rect.height, 1);
        if (drag.kind === 'section') {
          if (sid === drag.id) return null;
          if (relY < 0.34) {
            return {
              type: 'reorder-section',
              index: sIndex,
              anchorId: sid,
              edge: 'before',
            };
          }
          if (relY > 0.66) {
            return {
              type: 'reorder-section',
              index: sIndex + 1,
              anchorId: sid,
              edge: 'after',
            };
          }
          if (isInvalidFolderTarget(drag, sid)) return null;
          return {
            type: 'into-folder',
            folderId: sid,
            label: sName,
            sourceKey: `section:${sid}`,
            collapsedSectionId: isExpanded ? undefined : sid,
          };
        }

        // drag.kind === 'folder'（子資料夾拖到大群組標題：最上緣可升為大群組排序，其餘移入該群組）
        if (relY < 0.24) {
          return {
            type: 'reorder-section',
            index: sIndex,
            anchorId: sid,
            edge: 'before',
          };
        }
        if (relY > 0.78 && !isExpanded) {
          return {
            type: 'reorder-section',
            index: sIndex + 1,
            anchorId: sid,
            edge: 'after',
          };
        }
        if (isInvalidFolderTarget(drag, sid)) return null;
        return {
          type: 'into-folder',
          folderId: sid,
          label: sName,
          sourceKey: `section:${sid}`,
          collapsedSectionId: isExpanded ? undefined : sid,
        };
      }

      // 6. 展開群組空白區域（拖進群組空白處即移入該群組）
      const sectionBodies = document.querySelectorAll<HTMLElement>('[data-section-body]');
      for (const el of sectionBodies) {
        const rect = el.getBoundingClientRect();
        if (!pointInRect(x, y, rect, 2)) continue;
        const sid = el.getAttribute('data-section-body') || '';
        const sName = el.getAttribute('data-section-name') || '群組';
        if (isInvalidFolderTarget(drag, sid)) return null;
        return {
          type: 'into-folder',
          folderId: sid,
          label: sName,
          sourceKey: `section:${sid}`,
        };
      }

      return null;
    },
    [isInvalidFolderTarget, scrollContainerRef]
  );

  const syncDropTarget = useCallback(
    (next: GalleryDropTarget | null) => {
      if (isSameDropTarget(dropTargetRef.current, next)) return;
      dropTargetRef.current = next;
      setDropTarget(next);

      // 若懸停在折疊大群組上，停留 550ms 自動展開方便直接放到內部指定位置
      const collapsedId =
        next && next.type === 'into-folder' ? next.collapsedSectionId ?? null : null;
      if (collapsedId && collapsedId !== autoExpandTargetIdRef.current) {
        clearAutoExpandTimer();
        autoExpandTargetIdRef.current = collapsedId;
        autoExpandTimerRef.current = setTimeout(() => {
          callbacksRef.current.onAutoExpandSection(collapsedId);
          autoExpandTimerRef.current = null;
          autoExpandTargetIdRef.current = null;
        }, AUTO_EXPAND_MS);
      } else if (!collapsedId) {
        clearAutoExpandTimer();
      }
    },
    [clearAutoExpandTimer]
  );

  const cancelDrag = useCallback(() => {
    clearLongPressTimer();
    clearAutoExpandTimer();
    pendingRef.current = null;
    dropTargetRef.current = null;
    autoScrollDirRef.current = null;
    setActiveDrag(null);
    setDropTarget(null);
    setAutoScrollDir(null);
  }, [clearAutoExpandTimer, clearLongPressTimer]);

  // 啟用拖曳時的自動上下捲動迴圈（requestAnimationFrame）
  useEffect(() => {
    if (!activeDrag) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(48, Math.max(8, now - lastTs));
      lastTs = now;
      const scale = dt / 16.67;

      const scroller = scrollContainerRef.current;
      const { x, y } = pointerPosRef.current;
      let nextDir: 'up' | 'down' | null = null;

      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        const overCrumb = y < rect.top && isPointerOverBreadcrumb(x, y);

        if (!overCrumb && y < rect.top + AUTO_SCROLL_EDGE_PX && scroller.scrollTop > 0) {
          const depth = Math.max(0, Math.min(1.5, (rect.top + AUTO_SCROLL_EDGE_PX - y) / AUTO_SCROLL_EDGE_PX));
          const delta = (MIN_SCROLL_PX_PER_FRAME + depth * depth * MAX_EXTRA_SCROLL_PX_PER_FRAME) * scale;
          const before = scroller.scrollTop;
          scroller.scrollTop = Math.max(0, before - delta);
          if (scroller.scrollTop !== before) {
            nextDir = 'up';
            syncDropTarget(evaluateDropTarget(activeDrag, x, y));
          }
        } else if (
          y > rect.bottom - AUTO_SCROLL_EDGE_PX &&
          scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1
        ) {
          const depth = Math.max(
            0,
            Math.min(1.5, (y - (rect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX)
          );
          const delta = (MIN_SCROLL_PX_PER_FRAME + depth * depth * MAX_EXTRA_SCROLL_PX_PER_FRAME) * scale;
          const before = scroller.scrollTop;
          scroller.scrollTop = Math.min(scroller.scrollHeight, before + delta);
          if (scroller.scrollTop !== before) {
            nextDir = 'down';
            syncDropTarget(evaluateDropTarget(activeDrag, x, y));
          }
        }
      }

      if (autoScrollDirRef.current !== nextDir) {
        autoScrollDirRef.current = nextDir;
        setAutoScrollDir(nextDir);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      autoScrollDirRef.current = null;
      setAutoScrollDir(null);
    };
  }, [activeDrag, evaluateDropTarget, isPointerOverBreadcrumb, scrollContainerRef, syncDropTarget]);

  // 全域 pointermove / pointerup / touchmove / keydown 監聽
  useEffect(() => {
    const startDragging = (pending: PendingPressState, x: number, y: number) => {
      clearLongPressTimer();
      pending.dragging = true;
      pointerPosRef.current = { x, y };
      callbacksRef.current.onClearActions();
      setActiveDrag(pending.payload);
      requestAnimationFrame(() => updateGhostPosition(x, y));
      syncDropTarget(evaluateDropTarget(pending.payload, x, y));
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const x = e.clientX;
      const y = e.clientY;
      pointerPosRef.current = { x, y };

      if (!pending.dragging) {
        const dist = Math.hypot(x - pending.startX, y - pending.startY);
        if (pending.longPressFired) {
          // 長按成立後只要移動超過 6px，立即從浮動操作轉為自由拖曳移動！
          if (dist > 6) {
            startDragging(pending, x, y);
          }
        } else if (dist > 10) {
          if (pending.pointerType === 'mouse') {
            // 滑鼠直接拖曳同樣順暢進入自由移動模式
            startDragging(pending, x, y);
          } else {
            // 觸控未達長按時間就滑動 → 視為一般捲動頁面，取消長按
            clearLongPressTimer();
            pendingRef.current = null;
          }
        }
        return;
      }

      updateGhostPosition(x, y);
      syncDropTarget(evaluateDropTarget(pending.payload, x, y));
    };

    const onTouchMove = (e: TouchEvent) => {
      const pending = pendingRef.current;
      if (!pending) return;
      if (pending.dragging || pending.longPressFired) {
        e.preventDefault();
      }
    };

    const finishPointer = (e: PointerEvent, commit: boolean) => {
      const pending = pendingRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      clearLongPressTimer();
      clearAutoExpandTimer();

      if (pending.dragging) {
        suppressClickUntilRef.current = Date.now() + 450;
        const target = dropTargetRef.current;
        const dragPayload = pending.payload;
        cancelDrag();
        if (commit && target) {
          callbacksRef.current.onCommitDrop(dragPayload, target);
        }
        return;
      }

      if (pending.longPressFired) {
        suppressClickUntilRef.current = Date.now() + 450;
      }
      pendingRef.current = null;
    };

    const onPointerUp = (e: PointerEvent) => finishPointer(e, true);
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pendingRef.current?.dragging) {
        e.preventDefault();
        suppressClickUntilRef.current = Date.now() + 300;
        cancelDrag();
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    cancelDrag,
    clearAutoExpandTimer,
    clearLongPressTimer,
    evaluateDropTarget,
    syncDropTarget,
    updateGhostPosition,
  ]);

  // 當浮動預覽寬度隨提示文字改變時，重新校準閃避游標的位置
  useEffect(() => {
    if (!activeDrag) return;
    const { x, y } = pointerPosRef.current;
    requestAnimationFrame(() => updateGhostPosition(x, y));
  }, [activeDrag, dropTarget, updateGhostPosition]);

  // 滑鼠滾輪手動捲動時亦同步更新放置目標
  useEffect(() => {
    if (!activeDrag) return;
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    const onScroll = () => {
      const { x, y } = pointerPosRef.current;
      syncDropTarget(evaluateDropTarget(activeDrag, x, y));
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [activeDrag, evaluateDropTarget, scrollContainerRef, syncDropTarget]);

  const beginPointerPress = useCallback(
    (e: React.PointerEvent, payload: GalleryDragPayload) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      clearLongPressTimer();
      clearAutoExpandTimer();

      const pending: PendingPressState = {
        payload,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        longPressFired: false,
        dragging: false,
      };
      pendingRef.current = pending;
      pointerPosRef.current = { x: e.clientX, y: e.clientY };

      longPressTimerRef.current = setTimeout(() => {
        if (pendingRef.current !== pending || pending.dragging) return;
        pending.longPressFired = true;
        suppressClickUntilRef.current = Date.now() + 500;
        callbacksRef.current.onLongPressOpenActions(payload, {
          x: pointerPosRef.current.x,
          y: pointerPosRef.current.y,
        });
      }, LONG_PRESS_MS);
    },
    [clearAutoExpandTimer, clearLongPressTimer]
  );

  const shouldSuppressClick = useCallback(() => {
    return Date.now() < suppressClickUntilRef.current;
  }, []);

  return {
    activeDrag,
    dropTarget,
    autoScrollDir,
    ghostRef,
    beginPointerPress,
    shouldSuppressClick,
    cancelDrag,
  };
}

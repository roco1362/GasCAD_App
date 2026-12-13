import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  Crosshair,
  Download,
  GripVertical,
  Layers,
  LogOut,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Star,
  Trash2,
  Ungroup,
  Upload,
} from 'lucide-react';
import { forwardRef, Fragment, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { LIBRARY_CATEGORIES } from '../../constants/categories';
import { useCloudSyncStore } from '../../store/useCloudSyncStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { getOrderedLibraryCategories, useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { LibraryCategoryId, LibraryDisplayEntry } from '../../types/block';
import {
  BlockAttributesModal,
  type BlockAttributesModalTarget,
} from './BlockAttributesModal';
import { BlockConnectionEditorModal } from './BlockConnectionEditorModal';
import { CategoryManagerModal } from './CategoryManagerModal';
import {
  LIB_GROUP_MEMBER_MIME,
  LIB_REORDER_MIME,
  LibraryBlockCard,
} from './LibraryBlockCard';


export type LibraryCanvasDropResult =
  | { mode: 'insert'; index: number }
  | { mode: 'merge'; targetEntryId: string };

export interface RightLibraryPanelHandle {
  updateDropIndicator: (clientX: number, clientY: number) => boolean;
  commitDrop: (clientX: number, clientY: number) => LibraryCanvasDropResult | null;
  clearDropIndicator: () => void;
}

interface RightLibraryPanelProps {
  onAddBlockToCenter: (defId: string) => void;
  onExportLibrary: () => void;
  onImportLibrary: () => void;
}

type LibraryContextMenuState =
  | {
      kind: 'single';
      entryId: string;
      defId: string;
      name: string;
      x: number;
      y: number;
    }
  | {
      kind: 'group';
      groupId: string;
      coverDefId: string;
      coverName: string;
      count: number;
      cardTop: number;
      x: number;
      y: number;
    }
  | {
      kind: 'group-member';
      groupId: string;
      defId: string;
      name: string;
      isCover: boolean;
      x: number;
      y: number;
    };

/**
 * 響應式圖塊庫面板：
 * - 電腦版（>= 768px）：右側 1/2 精簡窄版垂直清單（74~78px），單欄 1:1 正方形純圖塊
 * - 手機版 / iPhone Chrome（< 768px）：畫布最底層「橫向滑動式 Bottom Dock」，保留 100% 畫布寬度、
 *   上方精簡分類標籤＋收合拉柄，並完全隔離所有觸控與滾輪事件，絕不誤觸底層畫布
 */
export const RightLibraryPanel = forwardRef<RightLibraryPanelHandle, RightLibraryPanelProps>(
  function RightLibraryPanel({ onAddBlockToCenter, onExportLibrary, onImportLibrary }, ref) {
    const panelRef = useRef<HTMLElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const expandedRowRef = useRef<HTMLDivElement>(null);
    const dockSwipeStartRef = useRef<{ x: number; y: number } | null>(null);

    // 依系統純自動偵測之裝置模式分流：iPhone／行動觸控強制底部單列 Dock；電腦版固定右側展開面板（互不干擾）
    const isMobileDock = useDeviceStore(
      (s) => s.profile.layout.libraryPlacement === 'bottom-dock'
    );

    // 明確訂閱所有影響圖塊清單、排序與圖塊群的狀態
    const activeCategory = useLibraryStore((s) => s.activeCategory);
    const favorites = useLibraryStore((s) => s.favorites);
    const customBlocks = useLibraryStore((s) => s.customBlocks);
    const deletedBuiltinIds = useLibraryStore((s) => s.deletedBuiltinIds);
    const categoryOrder = useLibraryStore((s) => s.categoryOrder);
    const categoryListOrder = useLibraryStore((s) => s.categoryListOrder);
    const blockGroups = useLibraryStore((s) => s.blockGroups);
    const customCategories = useLibraryStore((s) => s.customCategories);
    const deletedBuiltinCategoryIds = useLibraryStore((s) => s.deletedBuiltinCategoryIds);
    const blockMetadata = useLibraryStore((s) => s.blockMetadata);

    const setActiveCategory = useLibraryStore((s) => s.setActiveCategory);
    const deleteCategory = useLibraryStore((s) => s.deleteCategory);
    const reorderCategories = useLibraryStore((s) => s.reorderCategories);
    const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
    const reorderBlock = useLibraryStore((s) => s.reorderBlock);
    const deleteBlock = useLibraryStore((s) => s.deleteBlock);
    const mergeIntoGroup = useLibraryStore((s) => s.mergeIntoGroup);
    const removeBlockFromGroup = useLibraryStore((s) => s.removeBlockFromGroup);
    const dissolveGroup = useLibraryStore((s) => s.dissolveGroup);
    const reorderGroupMember = useLibraryStore((s) => s.reorderGroupMember);
    const setGroupCoverBlock = useLibraryStore((s) => s.setGroupCoverBlock);
    const getVisibleEntries = useLibraryStore((s) => s.getVisibleEntries);

    const showToast = useUiStore((s) => s.showToast);
    const openCloudSyncModal = useUiStore((s) => s.openCloudSyncModal);
    const libraryPanelOpen = useUiStore((s) => s.libraryPanelOpen);
    const setLibraryPanelOpen = useUiStore((s) => s.setLibraryPanelOpen);
    const toggleLibraryPanel = useUiStore((s) => s.toggleLibraryPanel);
    const cloudConfig = useCloudSyncStore((s) => s.config);
    const cloudStatus = useCloudSyncStore((s) => s.status);

    // 外部畫布物件拖入時的讓位槽位或合併目標
    const [canvasDropIndex, setCanvasDropIndex] = useState<number | null>(null);
    const [canvasMergeTargetId, setCanvasMergeTargetId] = useState<string | null>(null);
    // 圖塊區內部拖曳排序／合併狀態
    const [draggingState, setDraggingState] = useState<{
      entryId: string;
      defId: string;
      sourceGroupId?: string;
    } | null>(null);
    const [reorderDropIndex, setReorderDropIndex] = useState<number | null>(null);
    const [mergeTargetEntryId, setMergeTargetEntryId] = useState<string | null>(null);

    // 長按展開中的圖塊群（電腦版往左側橫向浮出／手機版往上方浮出）
    const [expandedGroup, setExpandedGroup] = useState<{
      groupId: string;
      top: number;
    } | null>(null);
    const [rowDropIndex, setRowDropIndex] = useState<number | null>(null);

    const [contextMenu, setContextMenu] = useState<LibraryContextMenuState | null>(null);
    const [categoryModalOpen, setCategoryModalOpen] = useState(false);
    const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
    const [catMenuDragState, setCatMenuDragState] = useState<{
      draggedId: string;
      insertIndex: number;
    } | null>(null);
    const categoryMenuContainerRef = useRef<HTMLDivElement | null>(null);
    const categoryMenuRowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const [attrModalTarget, setAttrModalTarget] = useState<BlockAttributesModalTarget | null>(null);
    const [connectionEditorDefId, setConnectionEditorDefId] = useState<string | null>(null);

    // 手機版底部 Dock：類別膠囊列 & 圖塊縮圖列長按左右拖曳排序（支援 iPhone Chrome / Safari）
    const [mobileCatDrag, setMobileCatDrag] = useState<{
      draggedId: string;
      insertIndex: number;
    } | null>(null);
    const mobileCatPillRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const mobileCatLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const mobileCatLongPressTriggeredRef = useRef(false);

    const [mobileBlockDrag, setMobileBlockDrag] = useState<{
      entryId: string;
      defId: string;
      insertIndex: number;
      mode: 'reorder' | 'canvas';
      clientX: number;
      clientY: number;
    } | null>(null);
    const mobileBlockLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const mobileBlockLongPressTriggeredRef = useRef(false);
    const mobileBlockLongPressResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isListScrollingRef = useRef(false);
    const listScrollIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (mobileCatLongPressTimerRef.current) clearTimeout(mobileCatLongPressTimerRef.current);
        if (mobileBlockLongPressTimerRef.current) clearTimeout(mobileBlockLongPressTimerRef.current);
        if (mobileBlockLongPressResetTimerRef.current) {
          clearTimeout(mobileBlockLongPressResetTimerRef.current);
        }
        if (listScrollIdleTimerRef.current) clearTimeout(listScrollIdleTimerRef.current);
      };
    }, []);

    const visibleEntries = useMemo(
      () => getVisibleEntries(),
      [
        getVisibleEntries,
        activeCategory,
        favorites,
        customBlocks,
        deletedBuiltinIds,
        categoryOrder,
        blockGroups,
        blockMetadata,
      ]
    );

    const totalBlockCount = useMemo(
      () =>
        visibleEntries.reduce(
          (sum, e) => sum + (e.kind === 'group' ? e.members.length : 1),
          0
        ),
      [visibleEntries]
    );

    const allowBlockGroups = activeCategory !== 'FAVORITES';

    const visibleBuiltinCategories = useMemo(
      () =>
        LIBRARY_CATEGORIES.filter(
          (cat) => cat.id === 'FAVORITES' || !deletedBuiltinCategoryIds.includes(cat.id)
        ),
      [deletedBuiltinCategoryIds]
    );

    const orderedCategories = useMemo(
      () =>
        getOrderedLibraryCategories(
          customCategories,
          deletedBuiltinCategoryIds,
          categoryListOrder
        ),
      [customCategories, deletedBuiltinCategoryIds, categoryListOrder]
    );

    const activeCategoryLabel = useMemo(() => {
      const builtin = visibleBuiltinCategories.find((c) => c.id === activeCategory);
      if (builtin) return builtin.shortLabel;
      const custom = customCategories.find((c) => c.id === activeCategory);
      return custom ? custom.name : '';
    }, [visibleBuiltinCategories, customCategories, activeCategory]);

    useEffect(() => {
      if (!categoryMenuOpen) return;
      const handleOutsidePointerDown = (e: PointerEvent) => {
        const container = categoryMenuContainerRef.current;
        if (container && !container.contains(e.target as Node)) {
          setCategoryMenuOpen(false);
        }
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setCategoryMenuOpen(false);
        }
      };
      window.addEventListener('pointerdown', handleOutsidePointerDown);
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('pointerdown', handleOutsidePointerDown);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, [categoryMenuOpen]);

    const handleCategoryMenuItemPointerDown = (
      e: React.PointerEvent,
      catId: LibraryCategoryId,
      startIdx: number
    ) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startY = e.clientY;
      const idsSnapshot = orderedCategories.map((c) => c.id);
      let isDragging = false;
      let latestInsertIdx = startIdx;

      const computeInsertIndex = (clientY: number) => {
        let idx = idsSnapshot.length;
        for (let i = 0; i < idsSnapshot.length; i += 1) {
          const el = categoryMenuRowRefs.current[idsSnapshot[i]];
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (clientY < rect.top + rect.height / 2) {
            idx = i;
            break;
          }
        }
        return idx;
      };

      const onMove = (ev: PointerEvent) => {
        if (!isDragging && Math.abs(ev.clientY - startY) > 4) {
          isDragging = true;
        }
        if (!isDragging) return;
        const nextIdx = computeInsertIndex(ev.clientY);
        latestInsertIdx = nextIdx;
        setCatMenuDragState({ draggedId: catId, insertIndex: nextIdx });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setCatMenuDragState(null);

        if (!isDragging) {
          setExpandedGroup(null);
          setActiveCategory(catId);
          setCategoryMenuOpen(false);
          return;
        }

        const fromIdx = idsSnapshot.indexOf(catId);
        if (fromIdx < 0) return;
        const without = idsSnapshot.filter((id) => id !== catId);
        const targetIdx = latestInsertIdx > fromIdx ? latestInsertIdx - 1 : latestInsertIdx;
        const clampedIdx = Math.max(0, Math.min(without.length, targetIdx));
        without.splice(clampedIdx, 0, catId);
        if (without.some((id, idx) => id !== idsSnapshot[idx])) {
          reorderCategories(without);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };

    // 手機版（iPhone Chrome / Safari）：類別膠囊長按 250ms 鎖定橫向捲動並左右拖曳排序
    const handleMobileCategoryTouchStart = (
      catId: string,
      startIdx: number,
      e: React.TouchEvent<HTMLButtonElement>
    ) => {
      if (catId === 'FAVORITES' || e.touches.length !== 1) return;
      const t0 = e.touches[0];
      const startX = t0.clientX;
      const startY = t0.clientY;
      mobileCatLongPressTriggeredRef.current = false;
      if (mobileCatLongPressTimerRef.current) {
        clearTimeout(mobileCatLongPressTimerRef.current);
      }

      const idsSnapshot = orderedCategories.map((c) => c.id);
      let latestInsertIdx = startIdx;

      const computeInsertIndex = (clientX: number) => {
        let idx = idsSnapshot.length;
        for (let i = 0; i < idsSnapshot.length; i += 1) {
          const el = mobileCatPillRefs.current[idsSnapshot[i]];
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (clientX < rect.left + rect.width / 2) {
            idx = i;
            break;
          }
        }
        return idx;
      };

      const onPreMove = (ev: TouchEvent) => {
        const t = ev.touches[0];
        if (!t) return;
        if (Math.hypot(t.clientX - startX, t.clientY - startY) > 8) {
          cleanupPre();
        }
      };
      const onPreEnd = () => cleanupPre();
      const cleanupPre = () => {
        if (mobileCatLongPressTimerRef.current) {
          clearTimeout(mobileCatLongPressTimerRef.current);
          mobileCatLongPressTimerRef.current = null;
        }
        window.removeEventListener('touchmove', onPreMove);
        window.removeEventListener('touchend', onPreEnd);
        window.removeEventListener('touchcancel', onPreEnd);
      };

      window.addEventListener('touchmove', onPreMove, { passive: true });
      window.addEventListener('touchend', onPreEnd, { passive: true });
      window.addEventListener('touchcancel', onPreEnd, { passive: true });

      mobileCatLongPressTimerRef.current = setTimeout(() => {
        cleanupPre();
        mobileCatLongPressTriggeredRef.current = true;
        try {
          navigator.vibrate?.(12);
        } catch {
          // ignore
        }
        setMobileCatDrag({ draggedId: catId, insertIndex: startIdx });

        const onDragMove = (ev: TouchEvent) => {
          if (ev.cancelable) ev.preventDefault();
          const t = ev.touches[0];
          if (!t) return;
          const nextIdx = computeInsertIndex(t.clientX);
          latestInsertIdx = nextIdx;
          setMobileCatDrag({ draggedId: catId, insertIndex: nextIdx });
        };

        const onDragEnd = () => {
          window.removeEventListener('touchmove', onDragMove);
          window.removeEventListener('touchend', onDragEnd);
          window.removeEventListener('touchcancel', onDragEnd);
          setMobileCatDrag(null);

          const fromIdx = idsSnapshot.indexOf(catId);
          if (fromIdx < 0) return;
          const without = idsSnapshot.filter((id) => id !== catId);
          const targetIdx = latestInsertIdx > fromIdx ? latestInsertIdx - 1 : latestInsertIdx;
          const clampedIdx = Math.max(0, Math.min(without.length, targetIdx));
          without.splice(clampedIdx, 0, catId);
          if (without.some((id, idx) => id !== idsSnapshot[idx])) {
            reorderCategories(without);
          }
        };

        window.addEventListener('touchmove', onDragMove, { passive: false });
        window.addEventListener('touchend', onDragEnd, { passive: true });
        window.addEventListener('touchcancel', onDragEnd, { passive: true });
      }, 250);
    };

    // 手機版（iPhone Chrome / Safari）：圖塊縮圖長按 420ms（且位移 < 8px、未捲動）才啟動左右拖曳排序，
    // 未達門檻前不註冊任何阻塞捲動的 touchmove，確保原生 GPU 橫向滑動與輕點立即放置零延遲
    const handleMobileBlockTouchStart = (
      entryId: string,
      defId: string,
      startIdx: number,
      e: React.TouchEvent<HTMLDivElement>
    ) => {
      if (e.touches.length !== 1 || isListScrollingRef.current) return;
      const t0 = e.touches[0];
      const startX = t0.clientX;
      const startY = t0.clientY;
      const startScrollLeft = listRef.current?.scrollLeft ?? 0;

      if (mobileBlockLongPressResetTimerRef.current) {
        clearTimeout(mobileBlockLongPressResetTimerRef.current);
        mobileBlockLongPressResetTimerRef.current = null;
      }
      mobileBlockLongPressTriggeredRef.current = false;
      if (mobileBlockLongPressTimerRef.current) {
        clearTimeout(mobileBlockLongPressTimerRef.current);
      }

      let latestInsertIdx = startIdx;
      let latestMode: 'reorder' | 'canvas' = 'reorder';
      let latestClientY = startY;

      const computeHorizontalBlockIndex = (clientX: number) => {
        const list = listRef.current;
        if (!list) return startIdx;
        const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-mobile-block-id]'));
        for (let i = 0; i < cards.length; i += 1) {
          const rect = cards[i].getBoundingClientRect();
          if (clientX < rect.left + rect.width / 2) {
            return i;
          }
        }
        return cards.length;
      };

      const onPreMove = (ev: TouchEvent) => {
        const t = ev.touches[0];
        if (!t) return;
        const curScrollLeft = listRef.current?.scrollLeft ?? 0;
        if (
          Math.hypot(t.clientX - startX, t.clientY - startY) >= 8 ||
          Math.abs(curScrollLeft - startScrollLeft) >= 4
        ) {
          cleanupPre();
        }
      };
      const onPreEnd = () => cleanupPre();
      const cleanupPre = () => {
        if (mobileBlockLongPressTimerRef.current) {
          clearTimeout(mobileBlockLongPressTimerRef.current);
          mobileBlockLongPressTimerRef.current = null;
        }
        window.removeEventListener('touchmove', onPreMove);
        window.removeEventListener('touchend', onPreEnd);
        window.removeEventListener('touchcancel', onPreEnd);
      };

      window.addEventListener('touchmove', onPreMove, { passive: true });
      window.addEventListener('touchend', onPreEnd, { passive: true });
      window.addEventListener('touchcancel', onPreEnd, { passive: true });

      mobileBlockLongPressTimerRef.current = setTimeout(() => {
        cleanupPre();
        const curScrollLeft = listRef.current?.scrollLeft ?? 0;
        if (isListScrollingRef.current || Math.abs(curScrollLeft - startScrollLeft) >= 4) {
          return;
        }
        mobileBlockLongPressTriggeredRef.current = true;
        try {
          navigator.vibrate?.(15);
        } catch {
          // ignore
        }
        setMobileBlockDrag({
          entryId,
          defId,
          insertIndex: startIdx,
          mode: 'reorder',
          clientX: startX,
          clientY: startY,
        });

        const onDragMove = (ev: TouchEvent) => {
          if (ev.cancelable) ev.preventDefault();
          const t = ev.touches[0];
          if (!t) return;
          latestClientY = t.clientY;
          const listRect = listRef.current?.getBoundingClientRect();
          if (listRect && t.clientY < listRect.top - 14) {
            latestMode = 'canvas';
            setMobileBlockDrag({
              entryId,
              defId,
              insertIndex: latestInsertIdx,
              mode: 'canvas',
              clientX: t.clientX,
              clientY: t.clientY,
            });
          } else {
            latestMode = 'reorder';
            latestInsertIdx = computeHorizontalBlockIndex(t.clientX);
            setMobileBlockDrag({
              entryId,
              defId,
              insertIndex: latestInsertIdx,
              mode: 'reorder',
              clientX: t.clientX,
              clientY: t.clientY,
            });
          }
        };

        const onDragEnd = () => {
          window.removeEventListener('touchmove', onDragMove);
          window.removeEventListener('touchend', onDragEnd);
          window.removeEventListener('touchcancel', onDragEnd);
          setMobileBlockDrag(null);
          mobileBlockLongPressResetTimerRef.current = setTimeout(() => {
            mobileBlockLongPressTriggeredRef.current = false;
            mobileBlockLongPressResetTimerRef.current = null;
          }, 120);

          if (latestMode === 'canvas') {
            const dockTop = panelRef.current?.getBoundingClientRect().top ?? Infinity;
            if (latestClientY < dockTop) {
              setExpandedGroup(null);
              onAddBlockToCenter(defId);
            }
            return;
          }

          if (latestInsertIdx !== startIdx && latestInsertIdx !== startIdx + 1) {
            reorderBlock(entryId, activeCategory, latestInsertIdx);
            showToast('✓ 已更新圖塊排序（永久保存）');
          }
        };

        window.addEventListener('touchmove', onDragMove, { passive: false });
        window.addEventListener('touchend', onDragEnd, { passive: true });
        window.addEventListener('touchcancel', onDragEnd, { passive: true });
      }, 420);
    };

    const existingGroupsInCategory = useMemo(
      () =>
        allowBlockGroups
          ? visibleEntries.filter(
              (e): e is Extract<LibraryDisplayEntry, { kind: 'group' }> => e.kind === 'group'
            )
          : [],
      [allowBlockGroups, visibleEntries]
    );

    const activeExpandedEntry = useMemo(() => {
      if (!expandedGroup) return null;
      const found = visibleEntries.find(
        (e): e is Extract<LibraryDisplayEntry, { kind: 'group' }> =>
          e.kind === 'group' && e.group.id === expandedGroup.groupId
      );
      return found || null;
    }, [expandedGroup, visibleEntries]);

    // 若展開中的群組已解散或切換分類，自動收合展開列
    useEffect(() => {
      if (expandedGroup && !activeExpandedEntry) {
        setExpandedGroup(null);
        setRowDropIndex(null);
      }
    }, [expandedGroup, activeExpandedEntry]);

    // 點擊外部或按 Esc 關閉橫向展開列
    useEffect(() => {
      if (!expandedGroup) return;
      const onPointerDown = (e: PointerEvent) => {
        const target = e.target as Node | null;
        if (expandedRowRef.current && target && expandedRowRef.current.contains(target)) return;
        // 若正在開啟右鍵選單亦暫不立即吞掉點擊
        if (contextMenu) return;
        setExpandedGroup(null);
        setRowDropIndex(null);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setExpandedGroup(null);
          setRowDropIndex(null);
        }
      };
      window.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('keydown', onKeyDown);
      return () => {
        window.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('keydown', onKeyDown);
      };
    }, [expandedGroup, contextMenu]);

    useEffect(() => {
      if (!contextMenu) return;
      const close = () => setContextMenu(null);
      window.addEventListener('click', close);
      return () => window.removeEventListener('click', close);
    }, [contextMenu]);

    useEffect(() => {
      if (libraryPanelOpen) return;
      setExpandedGroup(null);
      setContextMenu(null);
      setCanvasDropIndex(null);
      setCanvasMergeTargetId(null);
      setRowDropIndex(null);
    }, [libraryPanelOpen]);

    /** 判定拖曳懸停在右側清單時：卡片上下 24% 為排序插入，中間 52% 為重疊合併成圖塊群 */
    const computeListDropIntent = (
      clientY: number,
      drag: { entryId: string; defId: string; sourceGroupId?: string } | null
    ): { mode: 'merge'; targetEntryId: string } | { mode: 'reorder'; index: number } => {
      const list = listRef.current;
      if (!list) return { mode: 'reorder', index: visibleEntries.length };
      const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-lib-card-id]'));

      for (let i = 0; i < cards.length; i++) {
        const cardEl = cards[i];
        const cr = cardEl.getBoundingClientRect();
        if (clientY < cr.top) {
          return { mode: 'reorder', index: i };
        }
        if (clientY <= cr.bottom) {
          // 常用區不設圖塊群：一律只做上下排序／讓位插入
          if (!allowBlockGroups) {
            return { mode: 'reorder', index: clientY < cr.top + cr.height / 2 ? i : i + 1 };
          }

          const cardId = cardEl.getAttribute('data-lib-card-id') || '';
          const relY = (clientY - cr.top) / Math.max(cr.height, 1);

          if (relY < 0.24) {
            return { mode: 'reorder', index: i };
          }
          if (relY > 0.76) {
            return { mode: 'reorder', index: i + 1 };
          }

          // 中央 52% 熱區：排除拖到自身或拖回原本所屬同一個圖塊群
          const isSelf =
            drag &&
            (cardId === drag.entryId ||
              (drag.sourceGroupId && cardId === drag.sourceGroupId));
          if (!isSelf && cardId) {
            return { mode: 'merge', targetEntryId: cardId };
          }
          return { mode: 'reorder', index: i };
        }
      }
      return { mode: 'reorder', index: cards.length };
    };

    /** 判定從畫布拖曳物件進入圖塊區（或展開列）時：要插入縫隙還是直接併入目標圖塊群 */
    const computeCanvasDropIntent = (
      clientX: number,
      clientY: number
    ): LibraryCanvasDropResult | null => {
      // 1. 若有展開中的橫向圖塊列且游標正停在上面，直接併入該圖塊群
      if (activeExpandedEntry && expandedRowRef.current) {
        const rr = expandedRowRef.current.getBoundingClientRect();
        if (
          clientX >= rr.left - 6 &&
          clientX <= rr.right + 6 &&
          clientY >= rr.top - 6 &&
          clientY <= rr.bottom + 6
        ) {
          return { mode: 'merge', targetEntryId: activeExpandedEntry.group.id };
        }
      }

      // 2. 否則檢查是否在右側圖塊欄範圍內：中央重疊直接併成群、上下縫隙插入獨立圖塊
      const panel = panelRef.current;
      if (!panel) return null;
      const rect = panel.getBoundingClientRect();
      if (clientX < rect.left - 8 || clientX > rect.right + 8 || clientY < rect.top || clientY > rect.bottom) {
        return null;
      }
      const intent = computeListDropIntent(clientY, null);
      if (intent.mode === 'merge') {
        return { mode: 'merge', targetEntryId: intent.targetEntryId };
      }
      return { mode: 'insert', index: intent.index };
    };

    useImperativeHandle(ref, () => ({
      updateDropIndicator: (clientX, clientY) => {
        const res = computeCanvasDropIntent(clientX, clientY);
        if (!res) {
          setCanvasDropIndex(null);
          setCanvasMergeTargetId(null);
          return false;
        }
        if (res.mode === 'merge') {
          setCanvasDropIndex(null);
          setCanvasMergeTargetId(res.targetEntryId);
        } else {
          setCanvasMergeTargetId(null);
          setCanvasDropIndex(res.index);
        }
        return true;
      },
      commitDrop: (clientX, clientY) => {
        const res = computeCanvasDropIntent(clientX, clientY);
        setCanvasDropIndex(null);
        setCanvasMergeTargetId(null);
        return res;
      },
      clearDropIndicator: () => {
        setCanvasDropIndex(null);
        setCanvasMergeTargetId(null);
      },
    }));

    const effectiveMergeTargetId = canvasMergeTargetId || mergeTargetEntryId;
    const activeDropIndex = effectiveMergeTargetId
      ? null
      : canvasDropIndex !== null
        ? canvasDropIndex
        : reorderDropIndex;
    const isReordering = draggingState !== null && reorderDropIndex !== null && !effectiveMergeTargetId;

    const handleListDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      const isInternal =
        draggingState !== null ||
        e.dataTransfer.types.includes(LIB_REORDER_MIME) ||
        e.dataTransfer.types.includes(LIB_GROUP_MEMBER_MIME);
      if (!isInternal) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';

      const intent = computeListDropIntent(e.clientY, draggingState);
      if (intent.mode === 'merge') {
        setMergeTargetEntryId(intent.targetEntryId);
        setReorderDropIndex(null);
      } else {
        setMergeTargetEntryId(null);
        setReorderDropIndex(intent.index);
      }
    };

    const handleListDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
      const related = e.relatedTarget as Node | null;
      if (listRef.current && related && listRef.current.contains(related)) return;
      setReorderDropIndex(null);
      setMergeTargetEntryId(null);
    };

    const handleListDrop = (e: React.DragEvent<HTMLDivElement>) => {
      const rawMember = e.dataTransfer.getData(LIB_GROUP_MEMBER_MIME);
      const parsedMember: { groupId: string; blockId: string } | null =
        draggingState?.sourceGroupId
          ? { groupId: draggingState.sourceGroupId, blockId: draggingState.defId }
          : rawMember
            ? (() => {
                try {
                  return JSON.parse(rawMember) as { groupId: string; blockId: string };
                } catch {
                  return null;
                }
              })()
            : null;

      const draggedEntryId = draggingState?.entryId || e.dataTransfer.getData(LIB_REORDER_MIME);
      if (!parsedMember && !draggedEntryId) return;

      e.preventDefault();
      e.stopPropagation();

      const intent = computeListDropIntent(e.clientY, draggingState);
      setDraggingState(null);
      setReorderDropIndex(null);
      setMergeTargetEntryId(null);
      setRowDropIndex(null);

      // 情境 A：從橫向展開列拖出單顆成員到右側主清單
      if (parsedMember) {
        if (intent.mode === 'merge') {
          const merged = mergeIntoGroup(parsedMember.blockId, intent.targetEntryId, activeCategory);
          if (merged) showToast('✓ 已併入目標圖塊群');
        } else {
          removeBlockFromGroup(parsedMember.groupId, parsedMember.blockId, intent.index);
          showToast('✓ 已移出圖塊群');
        }
        return;
      }

      // 情境 B：右側主清單內部拖曳（重疊合併 或 上下排序）
      if (intent.mode === 'merge') {
        const merged = mergeIntoGroup(draggedEntryId, intent.targetEntryId, activeCategory);
        if (merged) {
          showToast(`✓ 已結合成圖塊群（共 ${merged.memberIds.length} 個，長按可向左展開）`);
        }
      } else {
        reorderBlock(draggedEntryId, activeCategory, intent.index);
        showToast('✓ 已更新圖塊排序（永久保存）');
      }
    };

    // 展開列內部左右拖曳排序計算
    const computeRowIndexFromClientX = (clientX: number): number => {
      const row = expandedRowRef.current;
      if (!row || !activeExpandedEntry) return 0;
      const items = Array.from(row.querySelectorAll<HTMLElement>('[data-lib-row-block-id]'));
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        if (clientX < r.left + r.width / 2) {
          return i;
        }
      }
      return items.length;
    };

    const handleExpandedRowDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      if (!activeExpandedEntry) return;
      const isFromThisGroup = draggingState?.sourceGroupId === activeExpandedEntry.group.id;
      const isExternalLibCard =
        draggingState !== null &&
        !draggingState.sourceGroupId &&
        draggingState.entryId !== activeExpandedEntry.group.id;
      if (!isFromThisGroup && !isExternalLibCard) return;

      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setRowDropIndex(computeRowIndexFromClientX(e.clientX));
    };

    const handleExpandedRowDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
      const related = e.relatedTarget as Node | null;
      if (expandedRowRef.current && related && expandedRowRef.current.contains(related)) return;
      setRowDropIndex(null);
    };

    const handleExpandedRowDrop = (e: React.DragEvent<HTMLDivElement>) => {
      if (!activeExpandedEntry) return;
      e.preventDefault();
      e.stopPropagation();

      const dropIdx = computeRowIndexFromClientX(e.clientX);
      const drag = draggingState;
      setDraggingState(null);
      setRowDropIndex(null);
      setReorderDropIndex(null);
      setMergeTargetEntryId(null);

      if (!drag) return;

      if (drag.sourceGroupId === activeExpandedEntry.group.id) {
        reorderGroupMember(activeExpandedEntry.group.id, drag.defId, dropIdx);
        showToast(dropIdx === 0 ? '✓ 已更新為此圖塊群封面' : '✓ 已調整群內圖塊順序');
      } else if (drag.entryId !== activeExpandedEntry.group.id) {
        const merged = mergeIntoGroup(drag.entryId, activeExpandedEntry.group.id, activeCategory);
        if (merged) showToast(`✓ 已加入圖塊群（共 ${merged.memberIds.length} 個）`);
      }
    };

    const openExpandedRowForGroup = (groupId: string, cardTop: number) => {
      const clampedTop = Math.max(54, Math.min(window.innerHeight - 86, Math.round(cardTop - 6)));
      setExpandedGroup({ groupId, top: clampedTop });
    };

    const panelWidth = panelRef.current?.offsetWidth || 78;
    const stopDockEvent = (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
    };

    return (
      <>
        {isMobileDock ? (
          <>
            {/* 手機版（iPhone Chrome）收合狀態：畫布最底層置中展開拉柄（不佔畫布寬度，輕觸或上滑展開） */}
            {!libraryPanelOpen && (
              <div
                id="mobile-library-dock-handle"
                onPointerDown={stopDockEvent}
                onPointerMove={stopDockEvent}
                onPointerUp={stopDockEvent}
                onTouchStart={(e) => {
                  e.stopPropagation();
                  const t = e.touches[0];
                  if (t) dockSwipeStartRef.current = { x: t.clientX, y: t.clientY };
                }}
                onTouchMove={(e) => {
                  e.stopPropagation();
                  const start = dockSwipeStartRef.current;
                  const t = e.touches[0];
                  if (!start || !t) return;
                  if (start.y - t.clientY >= 16) {
                    dockSwipeStartRef.current = null;
                    setLibraryPanelOpen(true);
                  }
                }}
                onTouchEnd={(e) => {
                  e.stopPropagation();
                  dockSwipeStartRef.current = null;
                }}
                onWheel={stopDockEvent}
                className="no-print absolute bottom-2 left-1/2 -translate-x-1/2 z-20 safe-area-bottom"
              >
                <button
                  type="button"
                  onClick={() => setLibraryPanelOpen(true)}
                  aria-label="展開底部圖塊欄"
                  aria-expanded={false}
                  className="h-9 px-3.5 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/95 shadow-lg shadow-slate-900/15 text-slate-700 active:scale-95 flex items-center gap-1.5 transition"
                >
                  <span className="w-5 h-1 rounded-full bg-slate-300 mr-0.5" aria-hidden="true" />
                  <Layers className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-800 max-w-[84px] truncate">
                    {activeCategoryLabel || '圖塊'}
                  </span>
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              </div>
            )}

            {/* 手機版（iPhone Chrome）展開狀態：畫布最底層橫向滑動式圖塊欄（Bottom Dock，GPU 原生流暢捲動） */}
            <aside
              id="mobile-library-dock"
              ref={panelRef}
              aria-hidden={!libraryPanelOpen}
              onPointerDown={stopDockEvent}
              onWheel={stopDockEvent}
              className={`no-print absolute left-0 right-0 bottom-0 z-20 bg-white/97 backdrop-blur-md border-t border-slate-200/95 shadow-[0_-6px_22px_rgba(15,23,42,0.12)] safe-area-bottom flex flex-col transition-transform duration-200 ease-out ${
                libraryPanelOpen
                  ? 'translate-y-0 pointer-events-auto'
                  : 'translate-y-full pointer-events-none'
              }`}
            >
              {/* ① 上方：單列橫向滑動正方形純圖示格子（輕點位移 < 8px 立即放置，長按 > 400ms 才啟動排序） */}
              <div
                ref={listRef}
                onScroll={() => {
                  isListScrollingRef.current = true;
                  if (mobileBlockLongPressTimerRef.current) {
                    clearTimeout(mobileBlockLongPressTimerRef.current);
                    mobileBlockLongPressTimerRef.current = null;
                  }
                  if (listScrollIdleTimerRef.current) {
                    clearTimeout(listScrollIdleTimerRef.current);
                  }
                  listScrollIdleTimerRef.current = setTimeout(() => {
                    isListScrollingRef.current = false;
                  }, 140);
                }}
                className={`w-full overflow-x-auto toolbar-scroll-rail ${
                  mobileBlockDrag ? 'touch-none' : 'touch-pan-x'
                } px-2 py-1.5 border-b border-slate-200/80 flex flex-row flex-nowrap items-center gap-1.5 min-h-[64px]`}
              >
                {visibleEntries.length === 0 ? (
                  <div className="w-full text-center text-[11px] text-slate-400 py-2">
                    此分類尚無圖塊
                  </div>
                ) : (
                  visibleEntries.map((entry, idx) => {
                    const coverDef = entry.kind === 'group' ? entry.members[0] : entry.block;
                    const isGroup = entry.kind === 'group';
                    const isDraggedBlock = mobileBlockDrag?.entryId === entry.entryId;
                    const showInsertBefore =
                      mobileBlockDrag?.mode === 'reorder' &&
                      mobileBlockDrag.insertIndex === idx &&
                      mobileBlockDrag.entryId !== entry.entryId;
                    const showInsertAfterLast =
                      mobileBlockDrag?.mode === 'reorder' &&
                      idx === visibleEntries.length - 1 &&
                      mobileBlockDrag.insertIndex === visibleEntries.length &&
                      mobileBlockDrag.entryId !== entry.entryId;
                    return (
                      <Fragment key={entry.entryId}>
                        {showInsertBefore && (
                          <div className="w-1 h-11 bg-blue-500 rounded-full shrink-0" />
                        )}
                        <div
                          data-mobile-block-id={entry.entryId}
                          onTouchStart={(e) =>
                            handleMobileBlockTouchStart(entry.entryId, coverDef.id, idx, e)
                          }
                          className={`shrink-0 touch-lib-card transition-transform duration-100 ${
                            isDraggedBlock
                              ? mobileBlockDrag.mode === 'canvas'
                                ? 'scale-95 ring-2 ring-blue-500 rounded-xl shadow-md'
                                : 'scale-105 ring-2 ring-blue-500 rounded-xl shadow-lg'
                              : ''
                          }`}
                        >
                          <LibraryBlockCard
                            def={coverDef}
                            entryId={entry.entryId}
                            inBottomDock
                            isScrollingRef={isListScrollingRef}
                            suppressTapRef={mobileBlockLongPressTriggeredRef}
                            groupCount={isGroup ? entry.members.length : undefined}
                            isMergeTarget={effectiveMergeTargetId === entry.entryId}
                            isExpandedGroup={isGroup && expandedGroup?.groupId === entry.group.id}
                            isFavorite={favorites.includes(coverDef.id)}
                            isDragging={isDraggedBlock}
                            onAddToCenter={(defId) => {
                              if (mobileBlockLongPressTriggeredRef.current || isListScrollingRef.current) {
                                return;
                              }
                              setExpandedGroup(null);
                              onAddBlockToCenter(defId);
                            }}
                            onToggleFavorite={(id) => toggleFavorite(id)}
                            onOpenConnectionEditor={(id) => {
                              setExpandedGroup(null);
                              setConnectionEditorDefId(id);
                            }}
                            onDragStartBlock={() => {}}
                            onDragEndBlock={() => {}}
                            onLongPressGroup={
                              isGroup
                                ? (groupId, rect) => {
                                    if (mobileBlockLongPressTimerRef.current) {
                                      clearTimeout(mobileBlockLongPressTimerRef.current);
                                      mobileBlockLongPressTimerRef.current = null;
                                    }
                                    openExpandedRowForGroup(groupId, rect.top);
                                  }
                                : undefined
                            }
                            onOpenContextMenu={(entryId, defId, x, y) => {
                              if (isGroup) {
                                setContextMenu({
                                  kind: 'group',
                                  groupId: entry.group.id,
                                  coverDefId: coverDef.id,
                                  coverName: coverDef.name,
                                  count: entry.members.length,
                                  cardTop: y,
                                  x: Math.max(8, Math.min(x, window.innerWidth - 196)),
                                  y: Math.max(54, Math.min(y - 180, window.innerHeight - 240)),
                                });
                              } else {
                                setContextMenu({
                                  kind: 'single',
                                  entryId,
                                  defId,
                                  name: coverDef.name,
                                  x: Math.max(8, Math.min(x, window.innerWidth - 196)),
                                  y: Math.max(54, Math.min(y - 180, window.innerHeight - 220)),
                                });
                              }
                            }}
                          />
                        </div>
                        {showInsertAfterLast && (
                          <div className="w-1 h-11 bg-blue-500 rounded-full shrink-0" />
                        )}
                      </Fragment>
                    );
                  })
                )}
              </div>

              {/* ② 下方：收合拉柄 ＋ 單手橫向滑動分類膠囊列（長按 250ms 左右拖曳排序） ＋ 管理／同步鈕 */}
              <div
                onTouchStart={(e) => {
                  e.stopPropagation();
                  const t = e.touches[0];
                  if (t) dockSwipeStartRef.current = { x: t.clientX, y: t.clientY };
                }}
                onTouchMove={(e) => {
                  e.stopPropagation();
                  if (mobileCatDrag || mobileBlockDrag) return;
                  const start = dockSwipeStartRef.current;
                  const t = e.touches[0];
                  if (!start || !t) return;
                  const dy = t.clientY - start.y;
                  const dx = Math.abs(t.clientX - start.x);
                  if (dy >= 20 && dy > dx) {
                    dockSwipeStartRef.current = null;
                    setLibraryPanelOpen(false);
                  }
                }}
                onTouchEnd={(e) => {
                  e.stopPropagation();
                  dockSwipeStartRef.current = null;
                }}
                className="flex items-center gap-1 px-2 pt-1 pb-1.5 bg-slate-50/90"
              >
                {/* 一鍵收合拉柄按鈕 */}
                <button
                  type="button"
                  onClick={toggleLibraryPanel}
                  aria-label="收合底部圖塊欄"
                  aria-expanded={libraryPanelOpen}
                  className="shrink-0 h-6 px-1.5 rounded-lg bg-slate-200/80 active:bg-slate-300 text-slate-600 flex items-center gap-0.5 transition"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {/* 精簡橫向滑動分類標籤列：☆常用固定置左，其餘類別長按 250ms 鎖定捲動並左右拖曳排序 */}
                <div
                  className={`flex-1 min-w-0 overflow-x-auto toolbar-scroll-rail ${
                    mobileCatDrag ? 'touch-none' : 'touch-pan-x'
                  } flex items-center gap-1 py-0.5`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedGroup(null);
                      setActiveCategory('FAVORITES');
                    }}
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition ${
                      activeCategory === 'FAVORITES'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 active:bg-slate-100'
                    }`}
                  >
                    ☆常用
                  </button>
                  {orderedCategories.map((cat, idx) => {
                    const active = activeCategory === cat.id;
                    const isDragged = mobileCatDrag?.draggedId === cat.id;
                    const showInsertBefore =
                      mobileCatDrag !== null &&
                      mobileCatDrag.insertIndex === idx &&
                      mobileCatDrag.draggedId !== cat.id;
                    const showInsertAfterLast =
                      mobileCatDrag !== null &&
                      idx === orderedCategories.length - 1 &&
                      mobileCatDrag.insertIndex === orderedCategories.length &&
                      mobileCatDrag.draggedId !== cat.id;
                    return (
                      <Fragment key={cat.id}>
                        {showInsertBefore && (
                          <div className="w-0.5 h-5 bg-blue-500 rounded-full shrink-0" />
                        )}
                        <button
                          ref={(el) => {
                            mobileCatPillRefs.current[cat.id] = el;
                          }}
                          type="button"
                          onTouchStart={(e) => handleMobileCategoryTouchStart(cat.id, idx, e)}
                          onClick={() => {
                            if (mobileCatLongPressTriggeredRef.current) {
                              mobileCatLongPressTriggeredRef.current = false;
                              return;
                            }
                            setExpandedGroup(null);
                            setActiveCategory(cat.id as LibraryCategoryId);
                          }}
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition select-none ${
                            isDragged
                              ? 'opacity-50 scale-105 shadow-md ring-2 ring-blue-400 bg-blue-50 text-blue-700 border-blue-400'
                              : active
                                ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                : 'bg-white text-slate-600 border-slate-200 active:bg-slate-100'
                          }`}
                        >
                          {cat.label}
                        </button>
                        {showInsertAfterLast && (
                          <div className="w-0.5 h-5 bg-blue-500 rounded-full shrink-0" />
                        )}
                      </Fragment>
                    );
                  })}
                </div>

                {/* 右側精簡管理與雲端同步鈕 */}
                <div className="shrink-0 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedGroup(null);
                      setCategoryModalOpen(true);
                    }}
                    aria-label="新增或管理類別"
                    className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center active:bg-blue-50"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  </button>
                  <button
                    type="button"
                    onClick={openCloudSyncModal}
                    aria-label="跨裝置雲端同步"
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center ${
                      cloudConfig
                        ? cloudStatus === 'error'
                          ? 'bg-rose-50 border-rose-200 text-rose-600'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-600'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    {cloudStatus === 'syncing' ? (
                      <RefreshCw className="w-3 h-3 animate-spin text-blue-600" />
                    ) : (
                      <Cloud className="w-3 h-3" />
                    )}
                  </button>
                </div>
              </div>
            </aside>
            {mobileBlockDrag?.mode === 'canvas' && (
              <div
                style={{
                  left: mobileBlockDrag.clientX,
                  top: mobileBlockDrag.clientY - 32,
                }}
                className="pointer-events-none fixed -translate-x-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-full bg-blue-600 text-white text-[11px] font-semibold shadow-lg"
              >
                放開置入畫布
              </div>
            )}
          </>
        ) : (
          <>
            {/* 電腦版收合狀態：右上角精簡展開鈕（顯示圖塊圖示與目前分類，不佔繪圖空間） */}
            {!libraryPanelOpen && (
              <button
                type="button"
                onClick={toggleLibraryPanel}
                onPointerDown={(e) => e.stopPropagation()}
                data-tooltip={`展開圖塊區（目前：${activeCategoryLabel || '圖塊'} · ${totalBlockCount} 個）`}
                data-tooltip-pos="left"
                aria-label="展開圖塊區"
                aria-expanded={false}
                className="no-print absolute top-2.5 right-2 z-20 h-9 px-2 rounded-xl bg-white/94 backdrop-blur-md border border-slate-200/90 shadow-md shadow-slate-900/10 text-slate-700 hover:bg-white hover:text-blue-600 hover:border-blue-300 flex items-center gap-1 transition"
              >
                <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                <Layers className="w-4 h-4 text-blue-600" />
                <span className="text-[11px] font-bold text-slate-700 max-w-[48px] truncate">
                  {activeCategoryLabel || '圖塊'}
                </span>
              </button>
            )}

            {/* 電腦版展開狀態：右側浮動覆蓋式圖塊區（滑入／滑出，畫布永遠維持 100% 滿版寬度） */}
            <aside
              id="right-library-panel"
              ref={panelRef}
              aria-hidden={!libraryPanelOpen}
              onPointerDown={(e) => e.stopPropagation()}
              className={`absolute top-0 bottom-0 right-0 w-[74px] sm:w-[78px] bg-white/96 backdrop-blur-md border-l shadow-lg shadow-slate-900/10 flex flex-col min-h-0 z-20 no-print transition-[transform,border-color,background-color] duration-200 ease-out ${
                libraryPanelOpen ? 'translate-x-0 pointer-events-auto' : 'translate-x-full pointer-events-none'
              } ${
                activeDropIndex !== null || effectiveMergeTargetId
                  ? 'border-blue-500 bg-blue-50/60'
                  : 'border-slate-200'
              }`}
            >
              {/* 頂部精簡標題、收合鈕與下拉分類（寬度維持不變、高度加大 1/2，固定於清單上方不隨捲動消失） */}
              <div className="relative z-30 p-1 border-b border-slate-200 bg-slate-50/90 flex flex-col gap-1 shrink-0">
                <div className="flex items-center justify-between gap-0.5">
                  <button
                    type="button"
                    onClick={toggleLibraryPanel}
                    data-tooltip="隱藏圖塊區（加大繪圖空間）"
                    data-tooltip-pos="left"
                    aria-label="隱藏圖塊區"
                    aria-expanded={libraryPanelOpen}
                    className="h-[30px] px-1 rounded-md bg-slate-200/80 hover:bg-blue-100 text-slate-600 hover:text-blue-700 flex items-center gap-0.5 transition shrink-0"
                  >
                    <span className="text-[11px] font-bold">圖塊</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedGroup(null);
                        setCategoryModalOpen(true);
                      }}
                      data-tooltip={`新增或管理類別（目前 ${totalBlockCount} 個圖塊）`}
                      data-tooltip-pos="left"
                      aria-label="新增或管理類別"
                      className="w-5 h-[30px] rounded-md flex items-center justify-center text-slate-500 hover:text-blue-600 hover:bg-blue-100/80 transition"
                    >
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  </div>
                </div>

                {/* 第二排：圖塊分類選擇器（寬度維持不變、高度加大 1/2，向下彈出選單） */}
                <div ref={categoryMenuContainerRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedGroup(null);
                      setCategoryMenuOpen((v) => !v);
                    }}
                    data-tooltip="切換或拖曳排序圖塊分類"
                    data-tooltip-pos="left"
                    aria-label="切換圖塊分類"
                    aria-expanded={categoryMenuOpen}
                    className="w-full h-9 px-1.5 text-[12px] font-semibold border border-slate-300 rounded-md bg-white hover:bg-slate-50 focus:outline-none focus:border-blue-400 flex items-center justify-between gap-0.5 text-slate-700"
                  >
                    <span className="truncate">{activeCategoryLabel || '☆常用'}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-150 ${
                        categoryMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {categoryMenuOpen && (
                    <div className="absolute right-0 top-full mt-1 w-[156px] rounded-xl bg-white border border-slate-200 shadow-xl z-50 py-1 text-[13px] select-none">
                      {/* 置頂固定：☆常用 */}
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedGroup(null);
                          setActiveCategory('FAVORITES');
                          setCategoryMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2.5 text-left font-semibold flex items-center justify-between transition ${
                          activeCategory === 'FAVORITES'
                            ? 'bg-blue-50 text-blue-700'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>☆常用</span>
                      </button>

                      <div className="my-1 border-t border-slate-100" />

                      {/* 中間可拖曳排序類別清單 */}
                      <div className="max-h-[min(18rem,calc(100vh-14rem))] overflow-y-auto flex flex-col">
                        {orderedCategories.map((cat, idx) => {
                          const isActive = activeCategory === cat.id;
                          const isDragged = catMenuDragState?.draggedId === cat.id;
                          const showInsertBefore =
                            catMenuDragState !== null &&
                            catMenuDragState.insertIndex === idx &&
                            catMenuDragState.draggedId !== cat.id;
                          return (
                            <Fragment key={cat.id}>
                              {showInsertBefore && (
                                <div className="h-0.5 bg-blue-500 mx-2 rounded-full my-0.5" />
                              )}
                              <button
                                ref={(el) => {
                                  categoryMenuRowRefs.current[cat.id] = el;
                                }}
                                type="button"
                                onPointerDown={(e) =>
                                  handleCategoryMenuItemPointerDown(e, cat.id, idx)
                                }
                                title="點擊切換類別；按住左鍵上下拖曳可調整順序"
                                className={`w-full px-2.5 py-2.5 text-left font-semibold flex items-center gap-1.5 transition touch-none ${
                                  isDragged
                                    ? 'opacity-45 bg-blue-50 text-blue-700'
                                    : isActive
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0 cursor-grab" />
                                <span className="truncate">{cat.label}</span>
                              </button>
                              {catMenuDragState !== null &&
                                idx === orderedCategories.length - 1 &&
                                catMenuDragState.insertIndex === orderedCategories.length &&
                                catMenuDragState.draggedId !== cat.id && (
                                  <div className="h-0.5 bg-blue-500 mx-2 rounded-full my-0.5" />
                                )}
                            </Fragment>
                          );
                        })}
                      </div>

                      <div className="my-1 border-t border-slate-100" />

                      {/* 置底固定：+ 新增類別... */}
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedGroup(null);
                          setCategoryMenuOpen(false);
                          setCategoryModalOpen(true);
                        }}
                        className="w-full px-3 py-2.5 text-left font-semibold text-blue-600 hover:bg-blue-50 flex items-center gap-1 transition"
                      >
                        <span>＋ 新增類別...</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* 單欄 1:1 正方形純圖塊清單（支援拖入新增、上下排序、重疊合併成圖塊群與長按展開） */}
              <div
                ref={listRef}
                onDragOver={handleListDragOver}
                onDragLeave={handleListDragLeave}
                onDrop={handleListDrop}
                className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1.5 no-scrollbar"
              >
                {visibleEntries.length === 0 && activeDropIndex === null && (
                  <div className="text-[9px] text-slate-400 text-center py-6 leading-relaxed flex flex-col items-center gap-2">
                    <div>
                      無圖塊
                      <br />
                      可拖入新增
                    </div>
                    {activeCategory !== 'FAVORITES' && (
                      <button
                        type="button"
                        onClick={() => {
                          const label = activeCategoryLabel || '此類別';
                          setExpandedGroup(null);
                          deleteCategory(activeCategory);
                          showToast(`已刪除類別「${label}」`);
                        }}
                        data-tooltip={`刪除空的「${activeCategoryLabel}」類別`}
                        data-tooltip-pos="left"
                        aria-label="刪除空類別"
                        className="w-8 h-8 rounded-lg border border-rose-200 bg-rose-50/80 hover:bg-rose-100 text-rose-600 flex items-center justify-center transition"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}
                  </div>
                )}

                {visibleEntries.map((entry, idx) => {
                  const coverDef = entry.kind === 'group' ? entry.members[0] : entry.block;
                  const isGroup = entry.kind === 'group';
                  return (
                    <Fragment key={entry.entryId}>
                      {activeDropIndex === idx && (
                        <div
                          className={
                            isReordering
                              ? 'h-2 rounded-full bg-blue-500/80 shadow-xs transition-all shrink-0 my-0.5'
                              : 'lib-drop-slot'
                          }
                          title={isReordering ? '放開以移動至此順序' : '放開以永久插入至此'}
                        >
                          {!isReordering && '＋'}
                        </div>
                      )}
                      <LibraryBlockCard
                        def={coverDef}
                        entryId={entry.entryId}
                        groupCount={isGroup ? entry.members.length : undefined}
                        isMergeTarget={effectiveMergeTargetId === entry.entryId}
                        isExpandedGroup={isGroup && expandedGroup?.groupId === entry.group.id}
                        isFavorite={favorites.includes(coverDef.id)}
                        isDragging={
                          draggingState?.entryId === entry.entryId && !draggingState.sourceGroupId
                        }
                        onAddToCenter={(defId) => {
                          setExpandedGroup(null);
                          onAddBlockToCenter(defId);
                        }}
                        onToggleFavorite={(id) => toggleFavorite(id)}
                        onOpenConnectionEditor={(id) => {
                          setExpandedGroup(null);
                          setConnectionEditorDefId(id);
                        }}
                        onDragStartBlock={(entryId, defId) => {
                          setExpandedGroup(null);
                          setDraggingState({ entryId, defId });
                        }}
                        onDragEndBlock={() => {
                          setDraggingState(null);
                          setReorderDropIndex(null);
                          setMergeTargetEntryId(null);
                          setRowDropIndex(null);
                        }}
                        onLongPressGroup={
                          isGroup
                            ? (groupId, rect) => openExpandedRowForGroup(groupId, rect.top)
                            : undefined
                        }
                        onOpenContextMenu={(entryId, defId, x, y) => {
                          if (isGroup) {
                            const cardEl = listRef.current?.querySelector<HTMLElement>(
                              `[data-lib-card-id="${entryId}"]`
                            );
                            setContextMenu({
                              kind: 'group',
                              groupId: entry.group.id,
                              coverDefId: coverDef.id,
                              coverName: coverDef.name,
                              count: entry.members.length,
                              cardTop: cardEl ? cardEl.getBoundingClientRect().top : y,
                              x: Math.min(x, window.innerWidth - 188),
                              y: Math.min(y, window.innerHeight - 160),
                            });
                          } else {
                            setContextMenu({
                              kind: 'single',
                              entryId,
                              defId,
                              name: coverDef.name,
                              x: Math.min(x, window.innerWidth - 196),
                              y: Math.min(y, window.innerHeight - 190),
                            });
                          }
                        }}
                      />
                    </Fragment>
                  );
                })}

                {activeDropIndex !== null && activeDropIndex >= visibleEntries.length && (
                  <div
                    className={
                      isReordering
                        ? 'h-2 rounded-full bg-blue-500/80 shadow-xs transition-all shrink-0 my-0.5'
                        : 'lib-drop-slot'
                    }
                  >
                    {!isReordering && '＋'}
                  </div>
                )}
              </div>

              {/* 底部 .gisolib 匯出 / 匯入 / 雲端同步按鈕 */}
              <div className="p-1 border-t border-slate-200 bg-slate-50 flex items-center justify-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onExportLibrary}
                  data-tooltip="匯出圖塊庫 (.gisolib)"
                  data-tooltip-pos="top"
                  aria-label="匯出圖塊庫"
                  className="flex-1 h-6 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center transition"
                >
                  <Download className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={onImportLibrary}
                  data-tooltip="匯入圖塊庫 (.gisolib)"
                  data-tooltip-pos="top"
                  aria-label="匯入圖塊庫"
                  className="flex-1 h-6 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center transition"
                >
                  <Upload className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={openCloudSyncModal}
                  data-tooltip={
                    cloudConfig
                      ? cloudStatus === 'syncing'
                        ? '圖塊庫雲端同步中...'
                        : cloudStatus === 'error'
                          ? '雲端同步異常（點擊查看）'
                          : '跨裝置雲端同步中（點擊設定／立即同步）'
                      : '跨裝置雲端同步（Windows ↔ iPhone）'
                  }
                  data-tooltip-pos="top"
                  aria-label="跨裝置雲端同步"
                  className={`relative flex-1 h-6 rounded-md border flex items-center justify-center transition ${
                    cloudConfig
                      ? cloudStatus === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-600'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-600 hover:bg-emerald-100'
                      : 'bg-white hover:bg-blue-50 border-slate-200 text-slate-600 hover:text-blue-600'
                  }`}
                >
                  {cloudStatus === 'syncing' ? (
                    <RefreshCw className="w-3 h-3 animate-spin text-blue-600" />
                  ) : (
                    <Cloud className="w-3 h-3" />
                  )}
                </button>
              </div>
            </aside>
          </>
        )}

        {/* 長按圖塊群後浮出的「列圖塊」（電腦版往左側浮出；手機版於底部 Dock 正上方居中浮出） */}
        {activeExpandedEntry && expandedGroup && (
          <div
            ref={expandedRowRef}
            data-lib-expanded-row={activeExpandedEntry.group.id}
            style={
              isMobileDock
                ? {
                    bottom: 118,
                    left: '50%',
                    transform: 'translateX(-50%)',
                  }
                : {
                    top: expandedGroup.top,
                    right: panelWidth + 10,
                  }
            }
            onDragOver={handleExpandedRowDragOver}
            onDragLeave={handleExpandedRowDragLeave}
            onDrop={handleExpandedRowDrop}
            onPointerDown={stopDockEvent}
            onWheel={stopDockEvent}
            className={`fixed z-40 no-print flex items-center gap-1.5 p-1.5 rounded-2xl bg-white/96 backdrop-blur-md border shadow-2xl shadow-slate-900/15 max-w-[min(92vw,640px)] overflow-x-auto toolbar-scroll-rail touch-pan-x transition-all ${
              canvasMergeTargetId === activeExpandedEntry.group.id
                ? 'border-indigo-500 ring-2 ring-indigo-400 bg-indigo-50/90'
                : 'border-indigo-200/90'
            }`}
          >
            {activeExpandedEntry.members.map((memberDef, mIdx) => (
              <Fragment key={memberDef.id}>
                {rowDropIndex === mIdx && (
                  <div className="w-1.5 h-12 rounded-full bg-indigo-500 shrink-0 shadow-xs" />
                )}
                <LibraryBlockCard
                  def={memberDef}
                  entryId={memberDef.id}
                  sourceGroupId={activeExpandedEntry.group.id}
                  isCoverInRow={mIdx === 0}
                  inExpandedRow
                  inBottomDock={isMobileDock}
                  isFavorite={favorites.includes(memberDef.id)}
                  isDragging={
                    draggingState?.sourceGroupId === activeExpandedEntry.group.id &&
                    draggingState.defId === memberDef.id
                  }
                  onAddToCenter={(defId) => {
                    onAddBlockToCenter(defId);
                    setExpandedGroup(null);
                    setRowDropIndex(null);
                  }}
                  onToggleFavorite={(id) => toggleFavorite(id)}
                  onOpenConnectionEditor={(id) => {
                    setExpandedGroup(null);
                    setConnectionEditorDefId(id);
                  }}
                  onDragStartBlock={(entryId, defId, srcGroupId) => {
                    setDraggingState({ entryId, defId, sourceGroupId: srcGroupId });
                  }}
                  onDragEndBlock={() => {
                    setDraggingState(null);
                    setRowDropIndex(null);
                    setReorderDropIndex(null);
                    setMergeTargetEntryId(null);
                  }}
                  onOpenContextMenu={(_entryId, defId, x, y) => {
                    setContextMenu({
                      kind: 'group-member',
                      groupId: activeExpandedEntry.group.id,
                      defId,
                      name: memberDef.name,
                      isCover: mIdx === 0,
                      x: Math.min(x, window.innerWidth - 188),
                      y: Math.min(y, window.innerHeight - 150),
                    });
                  }}
                />
              </Fragment>
            ))}

            {rowDropIndex !== null && rowDropIndex >= activeExpandedEntry.members.length && (
              <div className="w-1.5 h-12 rounded-full bg-indigo-500 shrink-0 shadow-xs" />
            )}
          </div>
        )}

        {/* 右鍵管理選單（支援合併成圖塊群、加入既有圖塊群、設為封面、移出群組、解散群組、刪除） */}
        {contextMenu && (
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed z-50 w-48 bg-white/98 backdrop-blur-md border border-slate-200 rounded-xl shadow-xl py-1 text-xs no-print"
          >
            {contextMenu.kind === 'group' && (
              <>
                <div className="px-2.5 py-1 text-[10px] text-slate-400 truncate border-b border-slate-100">
                  圖塊群：{contextMenu.coverName}（{contextMenu.count}）
                </div>
                <button
                  type="button"
                  onClick={() => {
                    openExpandedRowForGroup(contextMenu.groupId, contextMenu.cardTop);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-indigo-700 hover:bg-indigo-50 flex items-center gap-1.5 font-medium"
                >
                  <PanelLeftOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>展開列圖塊（全部 {contextMenu.count} 個）</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttrModalTarget({ kind: 'group', groupId: contextMenu.groupId });
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-blue-700 hover:bg-blue-50 flex items-center gap-1.5 font-medium"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>編輯圖塊群屬性</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConnectionEditorDefId(contextMenu.coverDefId);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-emerald-700 hover:bg-emerald-50 flex items-center gap-1.5 font-medium"
                >
                  <Crosshair className="w-3.5 h-3.5 shrink-0" />
                  <span>設定封面圖塊接續點</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttrModalTarget({ kind: 'block', defId: contextMenu.coverDefId });
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 font-medium"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                  <span>微調封面圖塊屬性</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dissolveGroup(contextMenu.groupId);
                    setExpandedGroup(null);
                    showToast('已解散此圖塊群');
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 font-medium"
                >
                  <Ungroup className="w-3.5 h-3.5 shrink-0" />
                  <span>解散此圖塊群</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    deleteBlock(contextMenu.coverDefId);
                    showToast(`已刪除圖塊「${contextMenu.coverName}」`);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-rose-600 hover:bg-rose-50 flex items-center gap-1.5 font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>刪除封面圖塊</span>
                </button>
              </>
            )}

            {contextMenu.kind === 'single' && (() => {
              const curIdx = visibleEntries.findIndex((e) => e.entryId === contextMenu.entryId);
              const neighborEntry =
                allowBlockGroups && curIdx >= 0
                  ? visibleEntries[curIdx + 1] || visibleEntries[curIdx - 1] || null
                  : null;
              const neighborLabel = neighborEntry
                ? neighborEntry.kind === 'group'
                  ? neighborEntry.members[0].name
                  : neighborEntry.block.name
                : '';

              return (
                <>
                  <div className="px-2.5 py-1 text-[10px] text-slate-400 truncate border-b border-slate-100">
                    {contextMenu.name}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setConnectionEditorDefId(contextMenu.defId);
                      setContextMenu(null);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-emerald-700 hover:bg-emerald-50 flex items-center gap-1.5 font-medium"
                  >
                    <Crosshair className="w-3.5 h-3.5 shrink-0" />
                    <span>設定接續點</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttrModalTarget({ kind: 'block', defId: contextMenu.defId });
                      setContextMenu(null);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-blue-700 hover:bg-blue-50 flex items-center gap-1.5 font-medium"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>編輯圖塊屬性</span>
                  </button>
                  {allowBlockGroups &&
                    existingGroupsInCategory.map((gEntry) => (
                      <button
                        key={gEntry.group.id}
                        type="button"
                        onClick={() => {
                          const merged = mergeIntoGroup(
                            contextMenu.entryId,
                            gEntry.group.id,
                            activeCategory
                          );
                          if (merged) {
                            showToast(`✓ 已加入「${gEntry.members[0].name}」圖塊群`);
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-left text-indigo-700 hover:bg-indigo-50 flex items-center gap-1.5 font-medium truncate"
                      >
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          加入「{gEntry.members[0].name}」群（{gEntry.members.length}）
                        </span>
                      </button>
                    ))}
                  {allowBlockGroups && neighborEntry && neighborEntry.kind === 'single' && (
                    <button
                      type="button"
                      onClick={() => {
                        const merged = mergeIntoGroup(
                          contextMenu.entryId,
                          neighborEntry.entryId,
                          activeCategory
                        );
                        if (merged) {
                          showToast(`✓ 已與「${neighborLabel}」結合成圖塊群`);
                        }
                        setContextMenu(null);
                      }}
                      className="w-full px-2.5 py-1.5 text-left text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 font-medium truncate"
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                      <span className="truncate">與「{neighborLabel}」合成圖塊群</span>
                    </button>
                  )}
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      deleteBlock(contextMenu.defId);
                      showToast(`已刪除圖塊「${contextMenu.name}」`);
                      setContextMenu(null);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-rose-600 hover:bg-rose-50 flex items-center gap-1.5 font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>刪除圖塊</span>
                  </button>
                </>
              );
            })()}

            {contextMenu.kind === 'group-member' && (
              <>
                <div className="px-2.5 py-1 text-[10px] text-slate-400 truncate border-b border-slate-100">
                  {contextMenu.name}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConnectionEditorDefId(contextMenu.defId);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-emerald-700 hover:bg-emerald-50 flex items-center gap-1.5 font-medium"
                >
                  <Crosshair className="w-3.5 h-3.5 shrink-0" />
                  <span>設定接續點</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttrModalTarget({ kind: 'block', defId: contextMenu.defId });
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-blue-700 hover:bg-blue-50 flex items-center gap-1.5 font-medium"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>編輯圖塊屬性</span>
                </button>
                {!contextMenu.isCover && (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupCoverBlock(contextMenu.groupId, contextMenu.defId);
                      showToast(`✓ 已設「${contextMenu.name}」為群組封面`);
                      setContextMenu(null);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-indigo-700 hover:bg-indigo-50 flex items-center gap-1.5 font-medium"
                  >
                    <Star className="w-3.5 h-3.5 shrink-0" />
                    <span>設為群組封面（第一格）</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    removeBlockFromGroup(contextMenu.groupId, contextMenu.defId);
                    showToast(`已將「${contextMenu.name}」移出圖塊群`);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 font-medium"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>移出此圖塊群</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    deleteBlock(contextMenu.defId);
                    showToast(`已刪除圖塊「${contextMenu.name}」`);
                    setContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-rose-600 hover:bg-rose-50 flex items-center gap-1.5 font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>刪除圖塊</span>
                </button>
              </>
            )}
          </div>
        )}

        <CategoryManagerModal
          open={categoryModalOpen}
          onClose={() => setCategoryModalOpen(false)}
        />

        <BlockAttributesModal
          target={attrModalTarget}
          onClose={() => setAttrModalTarget(null)}
          onSaved={(msg) => showToast(msg)}
        />

        <BlockConnectionEditorModal
          defId={connectionEditorDefId}
          onClose={() => setConnectionEditorDefId(null)}
          onSaved={(msg) => showToast(msg)}
        />
      </>
    );
  }
);

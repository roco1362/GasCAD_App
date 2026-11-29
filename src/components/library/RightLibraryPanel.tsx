import { Download, Trash2, Upload } from 'lucide-react';
import { forwardRef, Fragment, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { LIBRARY_CATEGORIES } from '../../constants/categories';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { LibraryCategoryId } from '../../types/block';
import { LIB_REORDER_MIME, LibraryBlockCard } from './LibraryBlockCard';

export interface RightLibraryPanelHandle {
  updateDropIndicator: (clientX: number, clientY: number) => boolean;
  commitDropIndex: (clientX: number, clientY: number) => number | null;
  clearDropIndicator: () => void;
}

interface RightLibraryPanelProps {
  onAddBlockToCenter: (defId: string) => void;
  onExportLibrary: () => void;
  onImportLibrary: () => void;
}

/**
 * 右側 1/2 精簡窄版管件圖塊區（寬度 74~78px）：
 * - 單欄 1:1 正方形純圖塊（不顯示說明文字，自動幾何置中）
 * - 下拉選單切換分類：常用(☆)、PE管、GIP管、CIP管、整壓器、GPS、圖表
 * - 支援在圖塊區內上下拖曳排序（永久記憶排序）
 * - 支援畫布框選物件拖入時平滑上下讓位插入並永久保存
 * - 右鍵長按開啟手動刪除選單
 */
export const RightLibraryPanel = forwardRef<RightLibraryPanelHandle, RightLibraryPanelProps>(
  function RightLibraryPanel({ onAddBlockToCenter, onExportLibrary, onImportLibrary }, ref) {
    const panelRef = useRef<HTMLElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    // 明確訂閱所有影響圖塊清單與順序的狀態，確保新增、排序、刪除與重開載入即時渲染
    const activeCategory = useLibraryStore((s) => s.activeCategory);
    const searchQuery = useLibraryStore((s) => s.searchQuery);
    const favorites = useLibraryStore((s) => s.favorites);
    const customBlocks = useLibraryStore((s) => s.customBlocks);
    const deletedBuiltinIds = useLibraryStore((s) => s.deletedBuiltinIds);
    const categoryOrder = useLibraryStore((s) => s.categoryOrder);
    const setActiveCategory = useLibraryStore((s) => s.setActiveCategory);
    const setSearchQuery = useLibraryStore((s) => s.setSearchQuery);
    const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
    const reorderBlock = useLibraryStore((s) => s.reorderBlock);
    const deleteBlock = useLibraryStore((s) => s.deleteBlock);
    const getVisibleBlocks = useLibraryStore((s) => s.getVisibleBlocks);

    const showToast = useUiStore((s) => s.showToast);

    // 外部畫布物件拖入時的讓位槽位
    const [canvasDropIndex, setCanvasDropIndex] = useState<number | null>(null);
    // 圖塊區內部拖曳排序狀態
    const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null);
    const [reorderDropIndex, setReorderDropIndex] = useState<number | null>(null);

    const [contextMenu, setContextMenu] = useState<{
      defId: string;
      name: string;
      x: number;
      y: number;
    } | null>(null);

    const visibleBlocks = useMemo(
      () => getVisibleBlocks(),
      [getVisibleBlocks, activeCategory, searchQuery, favorites, customBlocks, deletedBuiltinIds, categoryOrder]
    );

    const computeIndexFromClientY = (clientY: number): number => {
      const list = listRef.current;
      if (!list) return visibleBlocks.length;
      const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-lib-card-id]'));
      for (let i = 0; i < cards.length; i++) {
        const cr = cards[i].getBoundingClientRect();
        if (clientY < cr.top + cr.height / 2) {
          return i;
        }
      }
      return cards.length;
    };

    const computeIndexFromClient = (clientX: number, clientY: number): number | null => {
      const panel = panelRef.current;
      if (!panel) return null;
      const rect = panel.getBoundingClientRect();
      if (clientX < rect.left - 8 || clientX > rect.right + 8 || clientY < rect.top || clientY > rect.bottom) {
        return null;
      }
      return computeIndexFromClientY(clientY);
    };

    useImperativeHandle(ref, () => ({
      updateDropIndicator: (clientX, clientY) => {
        const idx = computeIndexFromClient(clientX, clientY);
        setCanvasDropIndex(idx);
        return idx !== null;
      },
      commitDropIndex: (clientX, clientY) => {
        const idx = computeIndexFromClient(clientX, clientY);
        setCanvasDropIndex(null);
        return idx;
      },
      clearDropIndicator: () => setCanvasDropIndex(null),
    }));

    useEffect(() => {
      if (!contextMenu) return;
      const close = () => setContextMenu(null);
      window.addEventListener('click', close);
      return () => window.removeEventListener('click', close);
    }, [contextMenu]);

    const activeDropIndex = canvasDropIndex !== null ? canvasDropIndex : reorderDropIndex;
    const isReordering = draggingBlockId !== null && reorderDropIndex !== null;

    const handleListDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      const isInternal =
        draggingBlockId !== null || e.dataTransfer.types.includes(LIB_REORDER_MIME);
      if (!isInternal) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const idx = computeIndexFromClientY(e.clientY);
      setReorderDropIndex(idx);
    };

    const handleListDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
      const related = e.relatedTarget as Node | null;
      if (listRef.current && related && listRef.current.contains(related)) return;
      setReorderDropIndex(null);
    };

    const handleListDrop = (e: React.DragEvent<HTMLDivElement>) => {
      const draggedId = draggingBlockId || e.dataTransfer.getData(LIB_REORDER_MIME);
      if (!draggedId) return;
      e.preventDefault();
      e.stopPropagation();

      const dropIdx = computeIndexFromClientY(e.clientY);
      setDraggingBlockId(null);
      setReorderDropIndex(null);

      // 若正在搜尋過濾中，映射回完整清單的目標位置
      if (searchQuery.trim() !== '') {
        showToast('請先清空搜尋字詞再拖曳排序圖塊');
        return;
      }

      reorderBlock(draggedId, activeCategory, dropIdx);
      showToast('✓ 已更新圖塊排序（永久保存）');
    };

    return (
      <>
        <aside
          id="right-library-panel"
          ref={panelRef}
          className={`w-[74px] sm:w-[78px] shrink-0 bg-white border-l flex flex-col min-h-0 z-20 relative no-print transition-colors ${
            activeDropIndex !== null ? 'border-blue-500 bg-blue-50/40' : 'border-slate-200'
          }`}
        >
          {/* 頂部精簡標題、下拉分類與搜尋 */}
          <div className="p-1 border-b border-slate-200 bg-slate-50/90 flex flex-col gap-1 shrink-0">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[10px] font-bold text-slate-700 truncate">圖塊</span>
              <span className="text-[9px] px-1 rounded-full bg-slate-200 text-slate-600 font-semibold font-mono">
                {visibleBlocks.length}
              </span>
            </div>
            <select
              value={activeCategory}
              onChange={(e) => setActiveCategory(e.target.value as LibraryCategoryId)}
              title="切換管件圖塊分類"
              className="w-full px-0.5 py-0.5 text-[10px] font-semibold border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-400"
            >
              {LIBRARY_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.shortLabel}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋"
              className="w-full px-1 py-0.5 text-[10px] border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-400"
            />
          </div>

          {/* 單欄 1:1 正方形純圖塊清單（支援拖入讓位新增 & 區內上下拖曳排序） */}
          <div
            ref={listRef}
            onDragOver={handleListDragOver}
            onDragLeave={handleListDragLeave}
            onDrop={handleListDrop}
            className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1.5 no-scrollbar"
          >
            {visibleBlocks.length === 0 && activeDropIndex === null && (
              <div className="text-[9px] text-slate-400 text-center py-6 leading-relaxed">
                無圖塊
                <br />
                可拖入新增
              </div>
            )}

            {visibleBlocks.map((def, idx) => (
              <Fragment key={def.id}>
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
                  def={def}
                  isFavorite={favorites.includes(def.id)}
                  isDragging={draggingBlockId === def.id}
                  onAddToCenter={onAddBlockToCenter}
                  onToggleFavorite={(id) => toggleFavorite(id)}
                  onDragStartBlock={(id) => setDraggingBlockId(id)}
                  onDragEndBlock={() => {
                    setDraggingBlockId(null);
                    setReorderDropIndex(null);
                  }}
                  onOpenContextDelete={(id, x, y) => {
                    const target = visibleBlocks.find((b) => b.id === id);
                    if (!target) return;
                    setContextMenu({
                      defId: id,
                      name: target.name,
                      x: Math.min(x, window.innerWidth - 156),
                      y: Math.min(y, window.innerHeight - 104),
                    });
                  }}
                />
              </Fragment>
            ))}

            {activeDropIndex !== null && activeDropIndex >= visibleBlocks.length && (
              <div
                className={
                  isReordering
                    ? 'h-2 rounded-full bg-blue-500/80 shadow-xs transition-all shrink-0 my-0.5'
                    : 'lib-drop-slot'
                }
                title={isReordering ? '放開以移動至底部' : '放開以永久插入至底部'}
              >
                {!isReordering && '＋'}
              </div>
            )}
          </div>

          {/* 永久圖庫備份 / 還原精簡按鈕 */}
          <div className="p-1 border-t border-slate-200 bg-slate-50/90 flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onExportLibrary}
              title="匯出永久範本圖庫 (.gisolib)"
              className="flex-1 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-700 flex items-center justify-center"
            >
              <Download className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onImportLibrary}
              title="匯入範本圖庫 (.gisolib)"
              className="flex-1 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 flex items-center justify-center"
            >
              <Upload className="w-3 h-3" />
            </button>
          </div>
        </aside>

        {/* 右鍵長按刪除確認浮動選單 */}
        {contextMenu && (
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 bg-white border border-slate-200 rounded-xl shadow-xl py-1 w-36 text-xs no-print"
          >
            <div className="px-3 py-1 text-[10px] font-bold text-slate-400 truncate border-b border-slate-100">
              {contextMenu.name}
            </div>
            <button
              type="button"
              onClick={() => {
                deleteBlock(contextMenu.defId);
                setContextMenu(null);
                showToast(`已移除圖塊：${contextMenu.name}`);
              }}
              className="w-full text-left px-3 py-1.5 text-rose-600 font-semibold hover:bg-rose-50 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>刪除該圖塊</span>
            </button>
            <button
              type="button"
              onClick={() => setContextMenu(null)}
              className="w-full text-left px-3 py-1.5 text-slate-500 hover:bg-slate-50"
            >
              取消
            </button>
          </div>
        )}
      </>
    );
  }
);

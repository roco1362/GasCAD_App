import { Download, Trash2, Upload } from 'lucide-react';
import { forwardRef, Fragment, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { LIBRARY_CATEGORIES } from '../../constants/categories';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { LibraryCategoryId } from '../../types/block';
import { LibraryBlockCard } from './LibraryBlockCard';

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
 * 右側 1/2 精簡窄版管件圖塊區（寬度 76px）：
 * - 單欄 1:1 正方形純圖塊（不顯示說明文字，自動幾何置中）
 * - 下拉選單切換分類：常用(☆)、PE管、GIP管、CIP管、整壓器、GPS、圖表
 * - 支援畫布框選物件拖入時平滑上下讓位插入並永久保存
 * - 右鍵長按開啟手動刪除選單
 */
export const RightLibraryPanel = forwardRef<RightLibraryPanelHandle, RightLibraryPanelProps>(
  function RightLibraryPanel({ onAddBlockToCenter, onExportLibrary, onImportLibrary }, ref) {
    const panelRef = useRef<HTMLElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    const activeCategory = useLibraryStore((s) => s.activeCategory);
    const searchQuery = useLibraryStore((s) => s.searchQuery);
    const favorites = useLibraryStore((s) => s.favorites);
    const setActiveCategory = useLibraryStore((s) => s.setActiveCategory);
    const setSearchQuery = useLibraryStore((s) => s.setSearchQuery);
    const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
    const deleteBlock = useLibraryStore((s) => s.deleteBlock);
    const getVisibleBlocks = useLibraryStore((s) => s.getVisibleBlocks);

    const showToast = useUiStore((s) => s.showToast);

    const [dropIndex, setDropIndex] = useState<number | null>(null);
    const [contextMenu, setContextMenu] = useState<{
      defId: string;
      name: string;
      x: number;
      y: number;
    } | null>(null);

    const visibleBlocks = getVisibleBlocks();

    const computeIndexFromClient = (clientX: number, clientY: number): number | null => {
      const panel = panelRef.current;
      const list = listRef.current;
      if (!panel || !list) return null;
      const rect = panel.getBoundingClientRect();
      if (clientX < rect.left - 8 || clientX > rect.right + 8 || clientY < rect.top || clientY > rect.bottom) {
        return null;
      }
      const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-lib-card-id]'));
      for (let i = 0; i < cards.length; i++) {
        const cr = cards[i].getBoundingClientRect();
        if (clientY < cr.top + cr.height / 2) {
          return i;
        }
      }
      return cards.length;
    };

    useImperativeHandle(ref, () => ({
      updateDropIndicator: (clientX, clientY) => {
        const idx = computeIndexFromClient(clientX, clientY);
        setDropIndex(idx);
        return idx !== null;
      },
      commitDropIndex: (clientX, clientY) => {
        const idx = computeIndexFromClient(clientX, clientY);
        setDropIndex(null);
        return idx;
      },
      clearDropIndicator: () => setDropIndex(null),
    }));

    useEffect(() => {
      if (!contextMenu) return;
      const close = () => setContextMenu(null);
      window.addEventListener('click', close);
      return () => window.removeEventListener('click', close);
    }, [contextMenu]);

    return (
      <>
        <aside
          id="right-library-panel"
          ref={panelRef}
          className={`w-[74px] sm:w-[78px] shrink-0 bg-white border-l flex flex-col min-h-0 z-20 relative no-print transition-colors ${
            dropIndex !== null ? 'border-blue-500 bg-blue-50/40' : 'border-slate-200'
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

          {/* 單欄 1:1 正方形純圖塊清單（支援拖入時平滑讓位） */}
          <div
            ref={listRef}
            className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1.5 no-scrollbar"
          >
            {visibleBlocks.length === 0 && dropIndex === null && (
              <div className="text-[9px] text-slate-400 text-center py-6 leading-relaxed">
                無圖塊
                <br />
                可拖入新增
              </div>
            )}

            {visibleBlocks.map((def, idx) => (
              <Fragment key={def.id}>
                {dropIndex === idx && (
                  <div className="lib-drop-slot" title="放開以插入至此">
                    ＋
                  </div>
                )}
                <LibraryBlockCard
                  def={def}
                  isFavorite={favorites.includes(def.id)}
                  onAddToCenter={onAddBlockToCenter}
                  onToggleFavorite={(id) => toggleFavorite(id)}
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

            {dropIndex !== null && dropIndex >= visibleBlocks.length && (
              <div className="lib-drop-slot" title="放開以插入至底部">
                ＋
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

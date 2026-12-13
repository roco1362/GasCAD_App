import { ClipboardList, Copy, FolderInput, MapPin, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SavedProject } from '../../types/project';
import { getProjectLocation } from '../../utils/projectCardHelpers';
import type { FloatingAnchorPoint } from './galleryDragTypes';

interface ProjectActionMenuProps {
  open: boolean;
  project: SavedProject;
  anchor: FloatingAnchorPoint | null;
  onClose: () => void;
  onEditCaseInfo: (project: SavedProject) => void;
  onDuplicate: (id: string) => void;
  onMove: (projectId: string, anchorRect: DOMRect) => void;
  onDelete: (id: string) => void;
}

const POPOVER_WIDTH = 224;
const POPOVER_ESTIMATED_HEIGHT = 232;

function computePopoverStyle(anchor: FloatingAnchorPoint | null): { left: number; top: number } {
  if (typeof window === 'undefined' || !anchor) {
    return { left: 16, top: 80 };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;

  let left = anchor.x - POPOVER_WIDTH + 24;
  if (left + POPOVER_WIDTH > vw - margin) {
    left = vw - POPOVER_WIDTH - margin;
  }
  if (left < margin) {
    left = margin;
  }

  let top = anchor.y + 10;
  if (top + POPOVER_ESTIMATED_HEIGHT > vh - margin) {
    top = Math.max(margin, anchor.y - POPOVER_ESTIMATED_HEIGHT - 10);
  }

  return { left: Math.round(left), top: Math.round(top) };
}

function isNarrowViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 640;
}

/**
 * 案件卡片統一操作選單（桌機：錨點浮動 Popover；手機窄螢幕：底部抽屜 Bottom Sheet）
 * 透過 Portal 渲染於 body 最頂層，不受縮圖 overflow-hidden 裁切。
 */
export function ProjectActionMenu({
  open,
  project,
  anchor,
  onClose,
  onEditCaseInfo,
  onDuplicate,
  onMove,
  onDelete,
}: ProjectActionMenuProps) {
  const [isMobileSheet, setIsMobileSheet] = useState<boolean>(() => isNarrowViewport());

  useEffect(() => {
    if (!open) return;
    const syncViewport = () => setIsMobileSheet(isNarrowViewport());
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const location = getProjectLocation(project);

  const menuItems = (
    <div className={isMobileSheet ? 'p-2 space-y-1' : 'p-1.5 space-y-0.5'}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
          onEditCaseInfo(project);
        }}
        className={`w-full flex items-center gap-2.5 rounded-xl text-left font-medium text-zinc-800 hover:bg-blue-50 hover:text-blue-700 active:bg-blue-100/70 transition ${
          isMobileSheet ? 'px-3.5 py-3 text-sm' : 'px-3 py-2 text-xs'
        }`}
      >
        <ClipboardList className="w-4 h-4 text-blue-600 shrink-0" />
        <span>編輯檔案基本資料</span>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
          onDuplicate(project.id);
        }}
        className={`w-full flex items-center gap-2.5 rounded-xl text-left font-medium text-zinc-800 hover:bg-zinc-100 active:bg-zinc-200/70 transition ${
          isMobileSheet ? 'px-3.5 py-3 text-sm' : 'px-3 py-2 text-xs'
        }`}
      >
        <Copy className="w-4 h-4 text-zinc-500 shrink-0" />
        <span>複製專案</span>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          onClose();
          onMove(project.id, rect);
        }}
        className={`w-full flex items-center gap-2.5 rounded-xl text-left font-medium text-zinc-800 hover:bg-zinc-100 active:bg-zinc-200/70 transition ${
          isMobileSheet ? 'px-3.5 py-3 text-sm' : 'px-3 py-2 text-xs'
        }`}
      >
        <FolderInput className="w-4 h-4 text-zinc-500 shrink-0" />
        <span>移動至資料夾</span>
      </button>

      <div className="my-1 border-t border-zinc-100" />

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
          onDelete(project.id);
        }}
        className={`w-full flex items-center gap-2.5 rounded-xl text-left font-semibold text-rose-600 hover:bg-rose-50 active:bg-rose-100/70 transition ${
          isMobileSheet ? 'px-3.5 py-3 text-sm' : 'px-3 py-2 text-xs'
        }`}
      >
        <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
        <span>刪除專案</span>
      </button>
    </div>
  );

  // 手機版：底部抽屜 Bottom Sheet
  if (isMobileSheet) {
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${project.name} 操作選單`}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) onClose();
        }}
        onClick={(e) => e.stopPropagation()}
        className="fixed inset-0 z-[75] bg-black/35 backdrop-blur-[2px] flex items-end justify-center no-print"
      >
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-t-3xl bg-white/98 backdrop-blur-md border-t border-black/10 shadow-2xl pb-[max(12px,env(safe-area-inset-bottom))]"
        >
          <div className="flex justify-center pt-2.5 pb-1">
            <span className="w-10 h-1 rounded-full bg-zinc-300" />
          </div>
          <div className="px-4 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-bold text-zinc-900 truncate">{project.name}</div>
              {location && (
                <div className="text-[11px] text-zinc-500 flex items-center gap-1 truncate mt-0.5">
                  <MapPin className="w-3 h-3 shrink-0 text-blue-500" />
                  <span className="truncate">{location}</span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="關閉選單"
              className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-500 hover:text-zinc-800 flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {menuItems}
        </div>
      </div>,
      document.body
    );
  }

  // 桌機版：錨點定位輕量浮動 Popover
  const pos = computePopoverStyle(anchor);
  return createPortal(
    <div
      role="menu"
      aria-label={`${project.name} 操作選單`}
      style={{ left: pos.left, top: pos.top, width: POPOVER_WIDTH }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-[75] rounded-2xl bg-white/98 backdrop-blur-md border border-black/10 shadow-2xl overflow-hidden no-print"
    >
      <div className="px-3 py-2 border-b border-zinc-100 bg-zinc-50/80">
        <div className="text-[11.5px] font-bold text-zinc-800 truncate">{project.name}</div>
        {location && (
          <div className="text-[10.5px] text-zinc-500 flex items-center gap-1 truncate mt-0.5">
            <MapPin className="w-2.5 h-2.5 shrink-0 text-blue-500" />
            <span className="truncate">{location}</span>
          </div>
        )}
      </div>
      {menuItems}
    </div>,
    document.body
  );
}

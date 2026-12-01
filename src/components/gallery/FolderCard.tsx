import { ChevronRight, Folder, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { ProjectFolder, SavedProject } from '../../types/project';
import {
  computeCursorDodgePillStyle,
  type FloatingAnchorPoint,
  type GalleryDragPayload,
} from './galleryDragTypes';

function formatZhDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  } catch {
    return '';
  }
}

interface FolderCardProps {
  folder: ProjectFolder;
  parentId: string | null;
  orderIndex: number;
  viewMode?: 'preview' | 'list';
  previewProjects: SavedProject[];
  customBlocks: CustomBlockRecord[];
  pathHint?: string;
  actionsOpen: boolean;
  actionAnchor?: FloatingAnchorPoint | null;
  isDragging?: boolean;
  isDropInside?: boolean;
  dropEdge?: 'before' | 'after' | null;
  onBeginPointerPress: (e: React.PointerEvent, payload: GalleryDragPayload) => void;
  shouldSuppressClick: () => boolean;
  onOpenActions: (folderId: string, anchor: FloatingAnchorPoint) => void;
  onCloseActions: () => void;
  onOpen: (folderId: string) => void;
  onRename: (folderId: string, newName: string) => void;
  onDelete: (folderId: string) => void;
  onOpenMoveMenu: (folderId: string, anchorRect: DOMRect) => void;
}

/**
 * Concepts App 風格資料夾項目：
 * - 預覽模式：純淨 3 格細縫拼貼縮圖封面
 * - 詳細資料模式：精簡單列，只顯示資料夾名稱
 * - 長按浮動顯示改名／移動／刪除膠囊；長按不放直接拖曳可自由移動至任意位置或資料夾
 */
export function FolderCard({
  folder,
  parentId,
  orderIndex,
  viewMode = 'preview',
  previewProjects,
  customBlocks,
  pathHint,
  actionsOpen,
  actionAnchor = null,
  isDragging = false,
  isDropInside = false,
  dropEdge = null,
  onBeginPointerPress,
  shouldSuppressClick,
  onOpenActions,
  onCloseActions,
  onOpen,
  onRename,
  onDelete,
  onOpenMoveMenu,
}: FolderCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(folder.name);

  const previews = useMemo(
    () =>
      viewMode === 'preview'
        ? previewProjects.slice(0, 3).map((p) => ({
            id: p.id,
            svg: buildProjectThumbnailSvg(p.payload, customBlocks),
          }))
        : [],
    [viewMode, previewProjects, customBlocks]
  );

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== folder.name) {
      onRename(folder.id, trimmed);
    } else {
      setDraftName(folder.name);
    }
    setEditing(false);
  };

  const mainThumb = previews[0];
  const subTopThumb = previews[1];
  const subBottomThumb = previews[2];

  const commonPointerHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (editing) return;
      onBeginPointerPress(e, {
        kind: 'folder',
        id: folder.id,
        name: folder.name,
        previewSvg: viewMode === 'preview' ? mainThumb?.svg : undefined,
      });
    },
    onClick: (e: React.MouseEvent) => {
      if (shouldSuppressClick()) {
        e.stopPropagation();
        return;
      }
      if (actionsOpen) {
        e.stopPropagation();
        onCloseActions();
        return;
      }
      if (!editing) onOpen(folder.id);
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onOpenActions(folder.id, { x: e.clientX, y: e.clientY });
    },
  };

  const pillPos =
    actionsOpen && actionAnchor ? computeCursorDodgePillStyle(actionAnchor, 122, 42) : null;

  const actionPill = actionsOpen ? (
    <div
      style={pillPos ? { left: pillPos.left, top: pillPos.top } : undefined}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={
        pillPos
          ? 'fixed z-50 flex items-center gap-1.5 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl'
          : 'absolute -top-3 right-1.5 z-30 flex items-center gap-1.5 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl'
      }
    >
      <button
        type="button"
        onClick={() => {
          onCloseActions();
          setDraftName(folder.name);
          setEditing(true);
        }}
        data-tooltip="重新命名資料夾"
        data-tooltip-pos="top"
        aria-label="重新命名資料夾"
        className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          onCloseActions();
          onOpenMoveMenu(folder.id, rect);
        }}
        data-tooltip="移動資料夾"
        data-tooltip-pos="top"
        aria-label="移動資料夾"
        className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition"
      >
        <FolderInput className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          onCloseActions();
          onDelete(folder.id);
        }}
        data-tooltip="刪除資料夾"
        data-tooltip-pos="top"
        aria-label="刪除資料夾"
        className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  // ============ 詳細資料模式（一列一列只列出資料夾名稱） ============
  if (viewMode === 'list') {
    return (
      <article
        data-folder-card={folder.id}
        data-parent-id={parentId ?? '__ROOT__'}
        data-item-index={orderIndex}
        data-folder-name={folder.name}
        data-layout="list"
        {...commonPointerHandlers}
        className={`group relative cursor-pointer flex items-center gap-2.5 px-3.5 py-2.5 select-none transition-colors ${
          isDragging
            ? 'opacity-35 bg-zinc-100'
            : isDropInside
              ? 'bg-blue-500/15 ring-2 ring-inset ring-blue-500'
              : actionsOpen
                ? 'bg-zinc-100/90'
                : 'hover:bg-black/[0.035]'
        }`}
      >
        {/* 上下插入位置指示線 */}
        {dropEdge === 'before' && (
          <div className="pointer-events-none absolute -top-[2px] inset-x-2 h-[3px] rounded-full bg-blue-600 shadow-[0_0_6px_rgba(37,99,235,0.65)] z-30">
            <span className="absolute -left-1 -top-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
          </div>
        )}
        {dropEdge === 'after' && (
          <div className="pointer-events-none absolute -bottom-[2px] inset-x-2 h-[3px] rounded-full bg-blue-600 shadow-[0_0_6px_rgba(37,99,235,0.65)] z-30">
            <span className="absolute -left-1 -top-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
          </div>
        )}

        <Folder className="w-4 h-4 text-zinc-600 shrink-0 stroke-[1.8]" />

        <div className="flex-1 min-w-0 flex items-center gap-2">
          {editing ? (
            <input
              autoFocus
              type="text"
              value={draftName}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraftName(folder.name);
                  setEditing(false);
                }
              }}
              className="w-full max-w-xs px-2 py-0.5 text-[13px] font-semibold rounded-md bg-white border border-blue-500 text-zinc-900 focus:outline-none shadow-xs"
            />
          ) : (
            <span
              title={`${folder.name}（長按顯示操作選單或拖曳移動）`}
              className="text-[13.5px] font-semibold text-zinc-900 truncate"
            >
              {folder.name}
            </span>
          )}
          {pathHint && !editing && (
            <span className="text-[11px] text-zinc-500 truncate shrink-0 max-w-[35%]">
              {pathHint}
            </span>
          )}
        </div>

        {isDropInside ? (
          <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold shrink-0">
            放開移入
          </span>
        ) : actionPill ? (
          actionPill
        ) : (
          <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
        )}
      </article>
    );
  }

  // ============ 預覽模式（縮圖卡片） ============
  return (
    <article
      data-folder-card={folder.id}
      data-parent-id={parentId ?? '__ROOT__'}
      data-item-index={orderIndex}
      data-folder-name={folder.name}
      data-layout="preview"
      {...commonPointerHandlers}
      className={`group relative cursor-pointer flex flex-col select-none transition-all duration-150 ${
        isDragging ? 'opacity-30 scale-[0.95]' : ''
      }`}
    >
      {/* 左右插入位置指示線（自訂位置拖曳用） */}
      {dropEdge === 'before' && (
        <div className="pointer-events-none absolute -left-3 top-0 bottom-6 w-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.65)] z-30">
          <span className="absolute -top-1 -left-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
        </div>
      )}
      {dropEdge === 'after' && (
        <div className="pointer-events-none absolute -right-3 top-0 bottom-6 w-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.65)] z-30">
          <span className="absolute -top-1 -left-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
        </div>
      )}

      {/* Concepts 招牌：左大 (62%) + 右上下二小 (38%) 三格細縫拼貼封面（平時完全純淨） */}
      <div
        className={`relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-white/80 transition-all duration-150 ${
          isDropInside
            ? 'ring-2 ring-blue-500 scale-[1.03] shadow-lg'
            : actionsOpen
              ? 'ring-2 ring-zinc-900/25 scale-[0.98] shadow-lg'
              : 'shadow-xs group-hover:shadow-md'
        }`}
      >
        <div className="w-full h-full grid grid-cols-[1.55fr_1fr] gap-[2px] bg-white">
          <div className="w-full h-full bg-[#e3e5e8] overflow-hidden flex items-center justify-center">
            {mainThumb ? (
              <div
                className="w-full h-full pointer-events-none transition-transform duration-200 group-hover:scale-[1.02]"
                dangerouslySetInnerHTML={{ __html: mainThumb.svg }}
              />
            ) : (
              <Folder className="w-9 h-9 text-zinc-400/70 stroke-[1.4]" />
            )}
          </div>

          <div className="w-full h-full grid grid-rows-2 gap-[2px] bg-white">
            <div className="w-full h-full bg-[#e7e9ec] overflow-hidden">
              {subTopThumb && (
                <div
                  className="w-full h-full pointer-events-none"
                  dangerouslySetInnerHTML={{ __html: subTopThumb.svg }}
                />
              )}
            </div>
            <div className="w-full h-full bg-[#e7e9ec] overflow-hidden">
              {subBottomThumb && (
                <div
                  className="w-full h-full pointer-events-none"
                  dangerouslySetInnerHTML={{ __html: subBottomThumb.svg }}
                />
              )}
            </div>
          </div>
        </div>

        {/* 拖曳進入提示覆蓋 */}
        {isDropInside && (
          <div className="absolute inset-0 bg-blue-500/20 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <span className="px-2.5 py-1 rounded-full bg-blue-600 text-white text-[11px] font-bold shadow">
              放開移入
            </span>
          </div>
        )}
      </div>

      {/* 長按（或右鍵）時才浮動出現的操作小圖示列 */}
      {actionPill}

      {/* 無外框底部文字：粗體深黑名稱 + 灰色日期 | 空心資料夾小圖示（改名統一由長按浮動列執行） */}
      <div className="pt-2 px-0.5 flex flex-col gap-0.5">
        {editing ? (
          <input
            autoFocus
            type="text"
            value={draftName}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraftName(folder.name);
                setEditing(false);
              }
            }}
            className="w-full px-1.5 py-0.5 text-[13px] font-semibold rounded-md bg-white border border-blue-500 text-zinc-900 focus:outline-none shadow-xs"
          />
        ) : (
          <h3
            title={`${folder.name}（長按顯示操作選單或拖曳移動）`}
            className="text-[13px] sm:text-sm font-semibold text-zinc-900 truncate"
          >
            {folder.name}
          </h3>
        )}
        <div className="flex items-center gap-1.5 text-[11.5px] text-zinc-600">
          <span className="truncate">{pathHint ? pathHint : formatZhDate(folder.updatedAt)}</span>
          <span className="text-zinc-400">|</span>
          <Folder className="w-3.5 h-3.5 shrink-0 text-zinc-600 stroke-[1.6]" />
        </div>
      </div>
    </article>
  );
}

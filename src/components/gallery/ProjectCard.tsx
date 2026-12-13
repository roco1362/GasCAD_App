import { ClipboardList, Copy, FileText, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { SavedProject } from '../../types/project';
import {
  computeCursorDodgePillStyle,
  type FloatingAnchorPoint,
  type GalleryDragPayload,
} from './galleryDragTypes';

interface ProjectCardProps {
  project: SavedProject;
  parentId: string | null;
  orderIndex: number;
  viewMode?: 'preview' | 'list';
  customBlocks: CustomBlockRecord[];
  pathHint?: string;
  actionsOpen: boolean;
  actionAnchor?: FloatingAnchorPoint | null;
  isDragging?: boolean;
  dropEdge?: 'before' | 'after' | null;
  onBeginPointerPress: (e: React.PointerEvent, payload: GalleryDragPayload) => void;
  shouldSuppressClick: () => boolean;
  onOpenActions: (projectId: string, anchor: FloatingAnchorPoint) => void;
  onCloseActions: () => void;
  onOpen: (project: SavedProject) => void;
  onEditCaseInfo: (project: SavedProject) => void;
  onRename: (id: string, newName: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenMoveMenu: (projectId: string, anchorRect: DOMRect) => void;
}

/**
 * Concepts App 風格圖檔項目：
 * - 預覽模式：純淨白底圓角縮圖 + 檔名
 * - 詳細資料模式：精簡單列，只顯示檔名
 * - 長按浮動出現案件資料／改名／移動／複製／刪除膠囊；長按不放直接拖曳可自由移動至任意位置或資料夾
 */
export function ProjectCard({
  project,
  parentId,
  orderIndex,
  viewMode = 'preview',
  customBlocks,
  pathHint,
  actionsOpen,
  actionAnchor = null,
  isDragging = false,
  dropEdge = null,
  onBeginPointerPress,
  shouldSuppressClick,
  onOpenActions,
  onCloseActions,
  onOpen,
  onEditCaseInfo,
  onRename,
  onDuplicate,
  onDelete,
  onOpenMoveMenu,
}: ProjectCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(project.name);

  const thumbSvg = useMemo(
    () => (viewMode === 'preview' ? buildProjectThumbnailSvg(project.payload, customBlocks) : ''),
    [viewMode, project.payload, customBlocks]
  );

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== project.name) {
      onRename(project.id, trimmed);
    } else {
      setDraftName(project.name);
    }
    setEditing(false);
  };

  const commonPointerHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (editing) return;
      onBeginPointerPress(e, {
        kind: 'project',
        id: project.id,
        name: project.name,
        previewSvg: viewMode === 'preview' ? thumbSvg : undefined,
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
      if (!editing) onOpen(project);
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onOpenActions(project.id, { x: e.clientX, y: e.clientY });
    },
  };

  const pillPos =
    actionsOpen && actionAnchor ? computeCursorDodgePillStyle(actionAnchor, 192, 42) : null;

  const actionPill = actionsOpen ? (
    <div
      style={pillPos ? { left: pillPos.left, top: pillPos.top } : undefined}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={
        pillPos
          ? 'fixed z-50 flex items-center gap-1 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl'
          : 'absolute -top-3 right-1.5 z-30 flex items-center gap-1 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl'
      }
    >
      <button
        type="button"
        onClick={() => {
          onCloseActions();
          onEditCaseInfo(project);
        }}
        data-tooltip="案件基本資料"
        data-tooltip-pos="top"
        aria-label="案件基本資料"
        className="w-8 h-8 rounded-full bg-blue-50 hover:bg-blue-600 hover:text-white text-blue-700 flex items-center justify-center transition"
      >
        <ClipboardList className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          onCloseActions();
          setDraftName(project.name);
          setEditing(true);
        }}
        data-tooltip="重新命名檔案"
        data-tooltip-pos="top"
        aria-label="重新命名檔案"
        className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          onCloseActions();
          onOpenMoveMenu(project.id, rect);
        }}
        data-tooltip="移動至資料夾"
        data-tooltip-pos="top"
        aria-label="移動至資料夾"
        className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition"
      >
        <FolderInput className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          onCloseActions();
          onDuplicate(project.id);
        }}
        data-tooltip="複製檔案"
        data-tooltip-pos="top"
        aria-label="複製檔案"
        className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition"
      >
        <Copy className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          onCloseActions();
          onDelete(project.id);
        }}
        data-tooltip="刪除檔案"
        data-tooltip-pos="top"
        aria-label="刪除檔案"
        className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  // ============ 詳細資料模式（一列一列只列出檔名） ============
  if (viewMode === 'list') {
    return (
      <article
        data-project-card={project.id}
        data-parent-id={parentId ?? '__ROOT__'}
        data-item-index={orderIndex}
        data-layout="list"
        {...commonPointerHandlers}
        className={`group relative cursor-pointer flex items-center gap-2.5 px-3.5 py-2.5 select-none transition-colors ${
          isDragging
            ? 'opacity-35 bg-zinc-100'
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

        <FileText className="w-4 h-4 text-zinc-500 shrink-0 stroke-[1.7]" />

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
                  setDraftName(project.name);
                  setEditing(false);
                }
              }}
              className="w-full max-w-xs px-2 py-0.5 text-[13px] font-medium rounded-md bg-white border border-blue-500 text-zinc-900 focus:outline-none shadow-xs"
            />
          ) : (
            <span
              title={`${project.name}（長按顯示操作選單或拖曳移動）`}
              className="text-[13.5px] font-medium text-zinc-900 truncate"
            >
              {project.name}
            </span>
          )}
          {pathHint && !editing && (
            <span className="text-[11px] text-zinc-500 truncate shrink-0 max-w-[35%]">
              {pathHint}
            </span>
          )}
        </div>

        {actionPill}
      </article>
    );
  }

  // ============ 預覽模式（縮圖卡片） ============
  return (
    <article
      data-project-card={project.id}
      data-parent-id={parentId ?? '__ROOT__'}
      data-item-index={orderIndex}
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

      {/* 純淨白底圓角縮圖（平時完全無按鈕遮擋） */}
      <div
        className={`relative aspect-[4/3] w-full rounded-lg bg-white overflow-hidden transition-all duration-150 ${
          actionsOpen
            ? 'ring-2 ring-zinc-900/25 scale-[0.98] shadow-lg'
            : 'shadow-xs group-hover:shadow-md'
        }`}
      >
        <div
          className="w-full h-full pointer-events-none transition-transform duration-200 group-hover:scale-[1.02]"
          dangerouslySetInnerHTML={{ __html: thumbSvg }}
        />

        {/* 全域搜尋時低調顯示所在資料夾路徑 */}
        {pathHint && (
          <div className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-white/90 text-zinc-700 text-[10px] font-medium max-w-[65%] truncate shadow-xs pointer-events-none">
            {pathHint}
          </div>
        )}
      </div>

      {/* 長按（或右鍵）時才浮動出現的操作小圖示列 */}
      {actionPill}

      {/* 下方極簡僅顯示檔名（改名統一由長按浮動列執行） */}
      <div className="pt-2 px-0.5">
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
                setDraftName(project.name);
                setEditing(false);
              }
            }}
            className="w-full px-1.5 py-0.5 text-[13px] font-semibold rounded-md bg-white border border-blue-500 text-zinc-900 focus:outline-none shadow-xs"
          />
        ) : (
          <h3
            title={`${project.name}（長按顯示操作選單或拖曳移動）`}
            className="text-[13px] sm:text-sm font-semibold text-zinc-900 truncate"
          >
            {project.name}
          </h3>
        )}
      </div>
    </article>
  );
}

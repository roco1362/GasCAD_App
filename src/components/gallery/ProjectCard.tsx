import { Copy, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { SavedProject } from '../../types/project';
import { GALLERY_DRAG_PROJECT_MIME } from './FolderCard';

const LONG_PRESS_MS = 420;

interface ProjectCardProps {
  project: SavedProject;
  customBlocks: CustomBlockRecord[];
  pathHint?: string;
  actionsOpen: boolean;
  onOpenActions: (projectId: string) => void;
  onCloseActions: () => void;
  onOpen: (project: SavedProject) => void;
  onRename: (id: string, newName: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenMoveMenu: (projectId: string, anchorRect: DOMRect) => void;
}

/**
 * Concepts App 風格圖檔卡片：
 * - 平時封面完全純淨無按鈕
 * - 長按（約 0.4 秒）或右鍵才浮動出現改名／移動／複製／刪除小圖示膠囊
 */
export function ProjectCard({
  project,
  customBlocks,
  pathHint,
  actionsOpen,
  onOpenActions,
  onCloseActions,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
  onOpenMoveMenu,
}: ProjectCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(project.name);

  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);

  const clearLongPress = () => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  const thumbSvg = useMemo(
    () => buildProjectThumbnailSvg(project.payload, customBlocks),
    [project.payload, customBlocks]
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

  return (
    <article
      draggable={!editing && !actionsOpen}
      onDragStart={(e) => {
        clearLongPress();
        e.dataTransfer.setData(GALLERY_DRAG_PROJECT_MIME, project.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || editing) return;
        longPressFiredRef.current = false;
        pressStartRef.current = { x: e.clientX, y: e.clientY };
        clearLongPress();
        pressTimerRef.current = setTimeout(() => {
          longPressFiredRef.current = true;
          onOpenActions(project.id);
        }, LONG_PRESS_MS);
      }}
      onPointerMove={(e) => {
        if (!pressStartRef.current) return;
        if (Math.hypot(e.clientX - pressStartRef.current.x, e.clientY - pressStartRef.current.y) > 8) {
          clearLongPress();
        }
      }}
      onPointerUp={() => clearLongPress()}
      onPointerCancel={() => clearLongPress()}
      onPointerLeave={() => clearLongPress()}
      onClick={(e) => {
        if (longPressFiredRef.current) {
          e.stopPropagation();
          longPressFiredRef.current = false;
          return;
        }
        if (actionsOpen) {
          e.stopPropagation();
          onCloseActions();
          return;
        }
        if (!editing) onOpen(project);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        clearLongPress();
        onOpenActions(project.id);
      }}
      className="group relative cursor-pointer flex flex-col select-none"
    >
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
      {actionsOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute -top-3 right-1.5 z-30 flex items-center gap-1 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl"
        >
          <button
            type="button"
            onClick={() => {
              onCloseActions();
              setDraftName(project.name);
              setEditing(true);
            }}
            title="重新命名檔案"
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
            title="移動至資料夾"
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
            title="複製檔案"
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
            title="刪除檔案"
            className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 下方極簡僅顯示檔名（點擊原地改名） */}
      <div
        draggable={false}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!editing) {
            onCloseActions();
            setDraftName(project.name);
            setEditing(true);
          }
        }}
        className="pt-2 px-0.5"
      >
        {editing ? (
          <input
            autoFocus
            type="text"
            value={draftName}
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
            title="點擊修改檔名 · 長按縮圖開啟選單"
            className="text-[13px] sm:text-sm font-semibold text-zinc-900 hover:text-blue-700 truncate cursor-text transition"
          >
            {project.name}
          </h3>
        )}
      </div>
    </article>
  );
}

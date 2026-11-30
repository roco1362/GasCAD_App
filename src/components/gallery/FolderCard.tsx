import { Folder, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { ProjectFolder, SavedProject } from '../../types/project';

export const GALLERY_DRAG_PROJECT_MIME = 'application/x-giso-project-id';
export const GALLERY_DRAG_FOLDER_MIME = 'application/x-giso-folder-id';

const LONG_PRESS_MS = 420;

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
  previewProjects: SavedProject[];
  customBlocks: CustomBlockRecord[];
  pathHint?: string;
  actionsOpen: boolean;
  onOpenActions: (folderId: string) => void;
  onCloseActions: () => void;
  onOpen: (folderId: string) => void;
  onRename: (folderId: string, newName: string) => void;
  onDelete: (folderId: string) => void;
  onDropProject: (projectId: string, targetFolderId: string) => void;
  onDropFolder: (draggedFolderId: string, targetFolderId: string) => void;
  onOpenMoveMenu: (folderId: string, anchorRect: DOMRect) => void;
}

/**
 * Concepts App 風格資料夾卡片：
 * - 平時封面完全純淨無按鈕（左大＋右二小 3 格拼貼）
 * - 長按（約 0.4 秒）或右鍵才浮動顯示改名／移動／刪除小圖示膠囊
 */
export function FolderCard({
  folder,
  previewProjects,
  customBlocks,
  pathHint,
  actionsOpen,
  onOpenActions,
  onCloseActions,
  onOpen,
  onRename,
  onDelete,
  onDropProject,
  onDropFolder,
  onOpenMoveMenu,
}: FolderCardProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(folder.name);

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

  const previews = useMemo(
    () =>
      previewProjects.slice(0, 3).map((p) => ({
        id: p.id,
        svg: buildProjectThumbnailSvg(p.payload, customBlocks),
      })),
    [previewProjects, customBlocks]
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

  return (
    <article
      draggable={!editing && !actionsOpen}
      onDragStart={(e) => {
        clearLongPress();
        e.dataTransfer.setData(GALLERY_DRAG_FOLDER_MIME, folder.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        const types = e.dataTransfer.types;
        if (types.includes(GALLERY_DRAG_PROJECT_MIME) || types.includes(GALLERY_DRAG_FOLDER_MIME)) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          setIsDragOver(true);
        }
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        const projId = e.dataTransfer.getData(GALLERY_DRAG_PROJECT_MIME);
        const draggedFolderId = e.dataTransfer.getData(GALLERY_DRAG_FOLDER_MIME);
        setIsDragOver(false);
        if (projId) {
          e.preventDefault();
          e.stopPropagation();
          onDropProject(projId, folder.id);
        } else if (draggedFolderId) {
          e.preventDefault();
          e.stopPropagation();
          onDropFolder(draggedFolderId, folder.id);
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || editing) return;
        longPressFiredRef.current = false;
        pressStartRef.current = { x: e.clientX, y: e.clientY };
        clearLongPress();
        pressTimerRef.current = setTimeout(() => {
          longPressFiredRef.current = true;
          onOpenActions(folder.id);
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
        if (!editing) onOpen(folder.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        clearLongPress();
        onOpenActions(folder.id);
      }}
      className="group relative cursor-pointer flex flex-col select-none"
    >
      {/* Concepts 招牌：左大 (62%) + 右上下二小 (38%) 三格細縫拼貼封面（平時完全純淨） */}
      <div
        className={`relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-white/80 transition-all duration-150 ${
          isDragOver
            ? 'ring-2 ring-blue-500 scale-[1.02] shadow-lg'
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
        {isDragOver && (
          <div className="absolute inset-0 bg-blue-500/20 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <span className="px-2.5 py-1 rounded-full bg-blue-600 text-white text-[11px] font-bold shadow">
              放開移入
            </span>
          </div>
        )}
      </div>

      {/* 長按（或右鍵）時才浮動出現的操作小圖示列 */}
      {actionsOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute -top-3 right-1.5 z-30 flex items-center gap-1.5 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl"
        >
          <button
            type="button"
            onClick={() => {
              onCloseActions();
              setDraftName(folder.name);
              setEditing(true);
            }}
            title="重新命名資料夾"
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
            title="移動資料夾"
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
            title="刪除資料夾"
            className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 無外框底部文字：粗體深黑名稱 + 灰色日期 | 空心資料夾小圖示 */}
      <div
        draggable={false}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!editing) {
            onCloseActions();
            setDraftName(folder.name);
            setEditing(true);
          }
        }}
        className="pt-2 px-0.5 flex flex-col gap-0.5"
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
                setDraftName(folder.name);
                setEditing(false);
              }
            }}
            className="w-full px-1.5 py-0.5 text-[13px] font-semibold rounded-md bg-white border border-blue-500 text-zinc-900 focus:outline-none shadow-xs"
          />
        ) : (
          <h3
            title="點擊修改資料夾名稱 · 長按封面開啟選單"
            className="text-[13px] sm:text-sm font-semibold text-zinc-900 hover:text-blue-700 truncate cursor-text transition"
          >
            {folder.name}
          </h3>
        )}
        <div
          onClick={(e) => {
            e.stopPropagation();
            if (!editing) onOpen(folder.id);
          }}
          className="flex items-center gap-1.5 text-[11.5px] text-zinc-600 cursor-pointer"
        >
          <span className="truncate">{pathHint ? pathHint : formatZhDate(folder.updatedAt)}</span>
          <span className="text-zinc-400">|</span>
          <Folder className="w-3.5 h-3.5 shrink-0 text-zinc-600 stroke-[1.6]" />
        </div>
      </div>
    </article>
  );
}

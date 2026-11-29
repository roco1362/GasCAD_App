import { Folder, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatShortDate } from '../../engine/geometry';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { ProjectFolder, SavedProject } from '../../types/project';

export const GALLERY_DRAG_PROJECT_MIME = 'application/x-giso-project-id';
export const GALLERY_DRAG_FOLDER_MIME = 'application/x-giso-folder-id';

interface FolderCardProps {
  folder: ProjectFolder;
  subFolderCount: number;
  projectCount: number;
  previewProjects: SavedProject[];
  customBlocks: CustomBlockRecord[];
  pathHint?: string;
  onOpen: (folderId: string) => void;
  onRename: (folderId: string, newName: string) => void;
  onDelete: (folderId: string) => void;
  onDropProject: (projectId: string, targetFolderId: string) => void;
  onDropFolder: (draggedFolderId: string, targetFolderId: string) => void;
  onOpenMoveMenu: (folderId: string, anchorRect: DOMRect) => void;
}

export function FolderCard({
  folder,
  subFolderCount,
  projectCount,
  previewProjects,
  customBlocks,
  pathHint,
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

  const previews = useMemo(
    () =>
      previewProjects.slice(0, 4).map((p) => ({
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

  return (
    <article
      draggable={!editing}
      onDragStart={(e) => {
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
      onClick={() => {
        if (!editing) onOpen(folder.id);
      }}
      className={`group relative rounded-2xl bg-[#2a2d34] border overflow-hidden cursor-pointer transition-all duration-150 flex flex-col ${
        isDragOver
          ? 'border-blue-400 ring-2 ring-blue-500/60 bg-blue-950/40 scale-[1.02]'
          : 'border-zinc-700/80 hover:border-amber-400/70 hover:shadow-xl hover:shadow-black/30'
      }`}
    >
      {/* 資料夾封面縮圖拼貼 */}
      <div className="relative aspect-[4/3] w-full bg-[#1e2025] overflow-hidden border-b border-zinc-700/60 p-2.5 flex items-center justify-center">
        {previews.length > 0 ? (
          <div className="w-full h-full grid grid-cols-2 grid-rows-2 gap-1.5">
            {[0, 1, 2, 3].map((slot) => {
              const item = previews[slot];
              return item ? (
                <div
                  key={item.id}
                  className="rounded-lg overflow-hidden bg-slate-100 border border-zinc-700/50 pointer-events-none"
                  dangerouslySetInnerHTML={{ __html: item.svg }}
                />
              ) : (
                <div
                  key={slot}
                  className="rounded-lg bg-zinc-800/50 border border-zinc-700/30"
                />
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1.5 text-amber-400/80">
            <Folder className="w-12 h-12 stroke-[1.5]" fill="currentColor" fillOpacity={0.18} />
            <span className="text-[10px] text-zinc-500">空資料夾 · 可拖入檔案</span>
          </div>
        )}

        {/* 左上角資料夾小識別徽章（點擊可直接修改資料夾名稱） */}
        <button
          type="button"
          draggable={false}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setDraftName(folder.name);
            setEditing(true);
          }}
          title="點擊修改資料夾名稱"
          className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-zinc-900/85 hover:bg-amber-500/25 border border-zinc-700/80 hover:border-amber-400/80 text-amber-300 text-[10px] font-semibold flex items-center gap-1 transition cursor-text"
        >
          <Folder className="w-3 h-3" fill="currentColor" fillOpacity={0.3} />
          <span>資料夾</span>
        </button>

        {/* 拖曳進入提示覆蓋 */}
        {isDragOver && (
          <div className="absolute inset-0 bg-blue-600/25 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <span className="px-3 py-1 rounded-full bg-blue-600 text-white text-xs font-bold shadow">
              放開移入此資料夾
            </span>
          </div>
        )}

        {/* 右上滑過快捷操作：改名 / 移動 / 刪除 */}
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDraftName(folder.name);
              setEditing(true);
            }}
            title="重新命名資料夾"
            className="w-7 h-7 rounded-lg bg-zinc-900/85 hover:bg-amber-600 text-zinc-100 flex items-center justify-center shadow"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenMoveMenu(folder.id, e.currentTarget.getBoundingClientRect());
            }}
            title="移動資料夾至其他層級"
            className="w-7 h-7 rounded-lg bg-zinc-900/85 hover:bg-blue-600 text-zinc-100 flex items-center justify-center shadow"
          >
            <FolderInput className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(folder.id);
            }}
            title="刪除資料夾（內部檔案會安全移回上一層）"
            className="w-7 h-7 rounded-lg bg-zinc-900/85 hover:bg-rose-600 text-zinc-100 flex items-center justify-center shadow"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 資料夾名稱與數量統計（點擊名稱直接原地改名） */}
      <div
        draggable={false}
        onMouseDown={(e) => e.stopPropagation()}
        className="p-3 flex flex-col gap-1"
        onClick={(e) => {
          e.stopPropagation();
          if (!editing) {
            setDraftName(folder.name);
            setEditing(true);
          }
        }}
      >
        {editing ? (
          <input
            autoFocus
            type="text"
            value={draftName}
            onFocus={(e) => e.currentTarget.select()}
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
            className="w-full px-1.5 py-0.5 text-xs font-semibold rounded bg-zinc-900 border border-blue-500 text-white focus:outline-none"
          />
        ) : (
          <h3
            title="點擊修改資料夾名稱"
            className="text-xs sm:text-[13px] font-semibold text-amber-100 hover:text-amber-300 truncate cursor-text rounded px-1 -mx-1 hover:bg-zinc-700/50 transition"
          >
            {folder.name}
          </h3>
        )}
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span className="truncate">
            {pathHint ? pathHint : formatShortDate(folder.updatedAt)}
          </span>
          <span className="font-mono text-zinc-300 shrink-0 ml-1">
            {subFolderCount > 0 ? `${subFolderCount}夾 · ` : ''}
            {projectCount}檔
          </span>
        </div>
      </div>
    </article>
  );
}

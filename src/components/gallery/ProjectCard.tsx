import { Copy, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { SavedProject } from '../../types/project';
import { GALLERY_DRAG_PROJECT_MIME } from './FolderCard';

interface ProjectCardProps {
  project: SavedProject;
  customBlocks: CustomBlockRecord[];
  pathHint?: string;
  onOpen: (project: SavedProject) => void;
  onRename: (id: string, newName: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenMoveMenu: (projectId: string, anchorRect: DOMRect) => void;
}

/**
 * Concepts App 風格圖檔卡片：
 * - 純淨無厚重外殼的白底圓角縮圖
 * - 下方極簡僅顯示粗體深黑檔名（點擊檔名即可原地改名）
 */
export function ProjectCard({
  project,
  customBlocks,
  pathHint,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
  onOpenMoveMenu,
}: ProjectCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(project.name);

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
      draggable={!editing}
      onDragStart={(e) => {
        e.dataTransfer.setData(GALLERY_DRAG_PROJECT_MIME, project.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => {
        if (!editing) onOpen(project);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDelete(project.id);
      }}
      className="group relative cursor-pointer flex flex-col select-none"
    >
      {/* 純淨白底圓角縮圖 */}
      <div className="relative aspect-[4/3] w-full rounded-lg bg-white overflow-hidden shadow-xs group-hover:shadow-md transition-shadow duration-150">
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

        {/* 右上低調操作圓鈕（常駐微可見，滑過更清晰） */}
        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-75 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDraftName(project.name);
              setEditing(true);
            }}
            title="重新命名檔案"
            className="w-6 h-6 rounded-full bg-white/90 hover:bg-white text-zinc-700 shadow flex items-center justify-center"
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenMoveMenu(project.id, e.currentTarget.getBoundingClientRect());
            }}
            title="移動至資料夾"
            className="w-6 h-6 rounded-full bg-white/90 hover:bg-white text-zinc-700 shadow flex items-center justify-center"
          >
            <FolderInput className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDuplicate(project.id);
            }}
            title="複製檔案"
            className="w-6 h-6 rounded-full bg-white/90 hover:bg-white text-zinc-700 shadow flex items-center justify-center"
          >
            <Copy className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(project.id);
            }}
            title="刪除檔案"
            className="w-6 h-6 rounded-full bg-white/90 hover:bg-rose-500 hover:text-white text-zinc-700 shadow flex items-center justify-center"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 下方極簡僅顯示檔名（無外框、點擊原地改名） */}
      <div
        draggable={false}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!editing) {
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
            title="點擊修改檔名"
            className="text-[13px] sm:text-sm font-semibold text-zinc-900 hover:text-blue-700 truncate cursor-text transition"
          >
            {project.name}
          </h3>
        )}
      </div>
    </article>
  );
}

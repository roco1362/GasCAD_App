import { Copy, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { computePayloadPipeTotal, formatShortDate } from '../../engine/geometry';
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

  const pipeTotal = useMemo(
    () => computePayloadPipeTotal(project.payload, customBlocks),
    [project.payload, customBlocks]
  );

  const elCount = project.payload.elements?.length || 0;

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
      className="group relative rounded-2xl bg-[#2d2f33] border border-zinc-700/80 hover:border-blue-500/80 hover:shadow-xl hover:shadow-black/30 overflow-hidden cursor-pointer transition-all duration-150 flex flex-col"
    >
      {/* 即時向量縮圖預覽區 */}
      <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden border-b border-zinc-700/60">
        <div
          className="w-full h-full pointer-events-none transition-transform duration-200 group-hover:scale-[1.03]"
          dangerouslySetInnerHTML={{ __html: thumbSvg }}
        />

        {/* 全域搜尋時顯示所在資料夾路徑 */}
        {pathHint && (
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-zinc-900/80 text-zinc-200 text-[10px] font-medium max-w-[65%] truncate pointer-events-none">
            📁 {pathHint}
          </div>
        )}

        {/* 右上滑過顯示快捷操作（改名 / 移至資料夾 / 複製 / 刪除） */}
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDraftName(project.name);
              setEditing(true);
            }}
            title="重新命名檔案"
            className="w-7 h-7 rounded-lg bg-zinc-900/85 hover:bg-amber-600 text-zinc-100 flex items-center justify-center shadow"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenMoveMenu(project.id, e.currentTarget.getBoundingClientRect());
            }}
            title="移動至資料夾"
            className="w-7 h-7 rounded-lg bg-zinc-900/85 hover:bg-indigo-600 text-zinc-100 flex items-center justify-center shadow"
          >
            <FolderInput className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDuplicate(project.id);
            }}
            title="複製專案"
            className="w-7 h-7 rounded-lg bg-zinc-900/85 hover:bg-blue-600 text-zinc-100 flex items-center justify-center shadow"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(project.id);
            }}
            title="刪除專案"
            className="w-7 h-7 rounded-lg bg-zinc-900/85 hover:bg-rose-600 text-zinc-100 flex items-center justify-center shadow"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 卡片資訊列：案名、日期與摘要 */}
      <div className="p-3 flex flex-col gap-1">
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
            className="w-full px-1.5 py-0.5 text-xs font-semibold rounded bg-zinc-900 border border-blue-500 text-white focus:outline-none"
          />
        ) : (
          <h3 className="text-xs sm:text-[13px] font-semibold text-zinc-100 truncate" title={project.name}>
            {project.name}
          </h3>
        )}
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span className="font-mono">{formatShortDate(project.updatedAt)}</span>
          <span className="font-mono text-zinc-300">
            {elCount}件 · {pipeTotal.toFixed(1)}m
          </span>
        </div>
      </div>
    </article>
  );
}

import { Copy, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import { computePayloadPipeTotal, formatShortDate } from '../../engine/geometry';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { SavedProject } from '../../types/project';

interface ProjectCardProps {
  project: SavedProject;
  customBlocks: CustomBlockRecord[];
  onOpen: (project: SavedProject) => void;
  onToggleStatus: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

export function ProjectCard({
  project,
  customBlocks,
  onOpen,
  onToggleStatus,
  onDuplicate,
  onDelete,
}: ProjectCardProps) {
  const thumbSvg = useMemo(
    () => buildProjectThumbnailSvg(project.payload, customBlocks),
    [project.payload, customBlocks]
  );

  const pipeTotal = useMemo(
    () => computePayloadPipeTotal(project.payload, customBlocks),
    [project.payload, customBlocks]
  );

  const elCount = project.payload.elements?.length || 0;
  const isDone = project.status === 'DONE';

  return (
    <article
      onClick={() => onOpen(project)}
      className="group relative rounded-2xl bg-[#2d2f33] border border-zinc-700/80 hover:border-blue-500/80 hover:shadow-xl hover:shadow-black/30 overflow-hidden cursor-pointer transition-all duration-150 flex flex-col"
    >
      {/* 即時向量縮圖預覽區 */}
      <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden border-b border-zinc-700/60">
        <div
          className="w-full h-full pointer-events-none transition-transform duration-200 group-hover:scale-[1.03]"
          dangerouslySetInnerHTML={{ __html: thumbSvg }}
        />

        {/* 左上案件狀態切換膠囊 */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleStatus(project.id);
          }}
          title="點擊切換未施作 / 已竣工狀態"
          className={`absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-sm transition ${
            isDone
              ? 'bg-emerald-600/95 text-white hover:bg-emerald-500'
              : 'bg-amber-500/95 text-zinc-950 hover:bg-amber-400'
          }`}
        >
          {isDone ? '✓ 已竣工' : '● 未施作'}
        </button>

        {/* 右上滑過顯示快捷操作（複製 / 刪除） */}
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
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
        <h3 className="text-xs sm:text-[13px] font-semibold text-zinc-100 truncate" title={project.name}>
          {project.name}
        </h3>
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

import { MoreHorizontal, Navigation } from 'lucide-react';
import { useMemo } from 'react';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { SavedProject } from '../../types/project';
import {
  buildGoogleMapsNavUrl,
  formatProjectListSummary,
  getProjectLocation,
} from '../../utils/projectCardHelpers';
import {
  type FloatingAnchorPoint,
  type GalleryDragPayload,
} from './galleryDragTypes';
import { ProjectActionMenu } from './ProjectActionMenu';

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
  onMissingLocationNavigate: (project: SavedProject) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenMoveMenu: (projectId: string, anchorRect: DOMRect) => void;
}

/**
 * 專案圖檔卡片（支援網格檢視與列表檢視）：
 * - 網格檢視：縮圖右下角「...」更多操作按鈕；下方檔名單行截斷＋正右側 Google 地圖導航圖示
 * - 列表檢視：左側小縮圖、中間兩行（檔名＋導航圖示／工程編號與更新時間摘要）、最右側「...」按鈕
 * - 支援點擊「...」、右鍵或長按開啟統一動作選單，並保留長按不放直接拖曳排序／移入資料夾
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
  onMissingLocationNavigate,
  onDuplicate,
  onDelete,
  onOpenMoveMenu,
}: ProjectCardProps) {
  const thumbSvg = useMemo(
    () => buildProjectThumbnailSvg(project.payload, customBlocks),
    [project.payload, customBlocks]
  );

  const projectLocation = useMemo(() => getProjectLocation(project), [project]);
  const googleMapsUrl = useMemo(() => buildGoogleMapsNavUrl(projectLocation), [projectLocation]);
  const listSummary = useMemo(
    () => (viewMode === 'list' ? formatProjectListSummary(project) : ''),
    [viewMode, project]
  );

  const stopInteractivePointer = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleMoreButtonClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (actionsOpen) {
      onCloseActions();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    onOpenActions(project.id, { x: rect.right, y: rect.bottom });
  };

  const commonPointerHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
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
      onOpen(project);
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onOpenActions(project.id, { x: e.clientX, y: e.clientY });
    },
  };

  const navButton = googleMapsUrl ? (
    <a
      href={googleMapsUrl}
      target="_blank"
      rel="noopener noreferrer"
      onPointerDown={stopInteractivePointer}
      onMouseDown={stopInteractivePointer}
      onClick={(e) => e.stopPropagation()}
      data-tooltip={`Google 地圖導航：${projectLocation}`}
      data-tooltip-pos="top"
      aria-label={`開啟 Google 地圖導航至 ${projectLocation}`}
      className="w-6 h-6 sm:w-7 sm:h-7 rounded-full shrink-0 bg-blue-50/95 hover:bg-blue-600 text-blue-600 hover:text-white border border-blue-200/80 flex items-center justify-center transition shadow-2xs"
    >
      <Navigation className="w-3.5 h-3.5" />
    </a>
  ) : (
    <button
      type="button"
      onPointerDown={stopInteractivePointer}
      onMouseDown={stopInteractivePointer}
      onClick={(e) => {
        e.stopPropagation();
        onMissingLocationNavigate(project);
      }}
      data-tooltip="尚未填寫工程位置（點擊補填）"
      data-tooltip-pos="top"
      aria-label="尚未填寫工程位置，點擊補填"
      className="w-6 h-6 sm:w-7 sm:h-7 rounded-full shrink-0 bg-zinc-200/70 hover:bg-zinc-300/85 text-zinc-500 opacity-50 hover:opacity-90 flex items-center justify-center transition"
    >
      <Navigation className="w-3.5 h-3.5" />
    </button>
  );

  const actionMenu = (
    <ProjectActionMenu
      open={actionsOpen}
      project={project}
      anchor={actionAnchor}
      onClose={onCloseActions}
      onEditCaseInfo={onEditCaseInfo}
      onDuplicate={onDuplicate}
      onMove={onOpenMoveMenu}
      onDelete={onDelete}
    />
  );

  // ============ 列表檢視（左側小縮圖 + 中間兩行資訊與導航 + 最右側「...」） ============
  if (viewMode === 'list') {
    return (
      <article
        data-project-card={project.id}
        data-parent-id={parentId ?? '__ROOT__'}
        data-item-index={orderIndex}
        data-layout="list"
        {...commonPointerHandlers}
        className={`group relative cursor-pointer flex items-center gap-3 px-3 py-2.5 select-none transition-colors ${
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

        {/* 左側小型專案預覽縮圖 */}
        <div className="w-14 h-[42px] sm:w-16 sm:h-12 rounded-md bg-white border border-black/10 overflow-hidden shrink-0 shadow-2xs pointer-events-none">
          <div className="w-full h-full" dangerouslySetInnerHTML={{ __html: thumbSvg }} />
        </div>

        {/* 中間兩行資訊區 */}
        <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
          {/* 第一行：案件檔名 ＋ 正右側緊接導航圖示 */}
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              title={project.name}
              className="text-[13.5px] font-semibold text-zinc-900 truncate"
            >
              {project.name}
            </span>
            {navButton}
          </div>

          {/* 第二行：工程編號／圖區摘要與更新時間 */}
          <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-zinc-500">
            {listSummary && <span className="truncate">{listSummary}</span>}
            {pathHint && (
              <span className="px-1.5 py-0.5 rounded-full bg-zinc-100 text-zinc-600 text-[10px] font-medium truncate shrink-0 max-w-[40%]">
                {pathHint}
              </span>
            )}
          </div>
        </div>

        {/* 最右側「...」更多操作按鈕 */}
        <button
          type="button"
          onPointerDown={stopInteractivePointer}
          onMouseDown={stopInteractivePointer}
          onClick={handleMoreButtonClick}
          data-tooltip="更多操作"
          data-tooltip-pos="top"
          aria-label={`${project.name} 更多操作`}
          aria-expanded={actionsOpen}
          aria-haspopup="menu"
          className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center transition ${
            actionsOpen
              ? 'bg-zinc-900 text-white shadow-xs'
              : 'bg-zinc-100/80 hover:bg-zinc-200/90 text-zinc-600 hover:text-zinc-900'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {actionMenu}
      </article>
    );
  }

  // ============ 網格檢視（縮圖卡片：右下角「...」+ 下方檔名右側導航） ============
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

      {/* 白底圓角縮圖框 + 右下角「...」更多操作按鈕 */}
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

        {/* 縮圖內部右下角「...」更多操作按鈕 */}
        <button
          type="button"
          onPointerDown={stopInteractivePointer}
          onMouseDown={stopInteractivePointer}
          onClick={handleMoreButtonClick}
          data-tooltip="更多操作"
          data-tooltip-pos="top"
          aria-label={`${project.name} 更多操作`}
          aria-expanded={actionsOpen}
          aria-haspopup="menu"
          className={`absolute bottom-1.5 right-1.5 z-20 w-7 h-7 rounded-full backdrop-blur-sm border flex items-center justify-center shadow-sm transition ${
            actionsOpen
              ? 'bg-zinc-900/90 border-zinc-900 text-white'
              : 'bg-white/88 hover:bg-white border-black/12 text-zinc-700 hover:text-zinc-950'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      {actionMenu}

      {/* 下方檔名（單行省略）＋ 正右側 Google 地圖導航圖示 */}
      <div className="pt-2 px-0.5 flex items-center gap-1.5 min-w-0">
        <h3
          title={project.name}
          className="flex-1 min-w-0 text-[13px] sm:text-sm font-semibold text-zinc-900 truncate"
        >
          {project.name}
        </h3>
        {navButton}
      </div>
    </article>
  );
}

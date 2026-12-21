import { MoreHorizontal, Navigation } from 'lucide-react';
import { useMemo } from 'react';
import { buildProjectThumbnailSvg } from '../../engine/thumbnail';
import type { CustomBlockRecord } from '../../types/block';
import type { SavedProject } from '../../types/project';
import {
  buildGoogleMapsNavUrl,
  getProjectCardMeta,
  parseProjectCopyBadge,
} from '../../utils/projectCardHelpers';
import {
  type FloatingAnchorPoint,
  type GalleryDragPayload,
} from './galleryDragTypes';
import { ProjectActionMenu } from './ProjectActionMenu';

/**
 * 清單模式共用欄寬對齊定義：
 * - 手機（< md）：純粹顯示「檔名 / 工程位置」＋右側「操作」（導航與 ...），給檔名最大閱讀空間
 * - 平板／桌機（md+）：完整 7 欄（預覽｜圖區｜檔名 / 工程位置｜施工日期｜工程類別｜承裝商｜操作）
 */
export const PROJECT_LIST_GRID_CLASS =
  'grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[56px_76px_minmax(180px,1.8fr)_minmax(118px,1fr)_minmax(136px,1.2fr)_minmax(88px,0.8fr)_76px] items-center gap-x-2.5 md:gap-x-3';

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
  isRecentlyDuplicated?: boolean;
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
 * 專案圖檔卡片（格狀模式與清單模式）：
 * - 格狀模式：純白一體化圓角卡（預覽左上圖區膠囊、右上「...」、下方檔名＋施工日期副標＋右側 Google 地圖導航）
 * - 清單模式：桌機／平板為 7 欄表格對齊列與整列 Hover 高亮；手機版純粹以檔名＋右側操作為主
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
  isRecentlyDuplicated = false,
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

  const meta = useMemo(() => getProjectCardMeta(project), [project]);
  const copyBadge = useMemo(() => parseProjectCopyBadge(project.name), [project.name]);
  const googleMapsUrl = useMemo(() => buildGoogleMapsNavUrl(meta.location), [meta.location]);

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
      data-tooltip={`Google 地圖導航：${meta.location}`}
      data-tooltip-pos="top"
      aria-label={`開啟 Google 地圖導航至 ${meta.location}`}
      className="w-7 h-7 rounded-full shrink-0 bg-blue-50/95 hover:bg-blue-600 text-blue-600 hover:text-white border border-blue-200/80 flex items-center justify-center transition shadow-2xs"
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
      className="w-7 h-7 rounded-full shrink-0 bg-slate-100 hover:bg-slate-200 text-slate-400 hover:text-slate-600 border border-slate-200/70 opacity-65 hover:opacity-100 flex items-center justify-center transition"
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

  // ============ 清單模式（桌機 7 欄表格對齊列；手機純粹顯示檔名＋右側操作） ============
  if (viewMode === 'list') {
    return (
      <article
        data-project-card={project.id}
        data-parent-id={parentId ?? '__ROOT__'}
        data-item-index={orderIndex}
        data-layout="list"
        {...commonPointerHandlers}
        className={`group relative cursor-pointer px-3.5 py-2.5 select-none transition-colors ${PROJECT_LIST_GRID_CLASS} ${
          isDragging
            ? 'opacity-35 bg-slate-100'
            : actionsOpen
              ? 'bg-blue-50/80'
              : isRecentlyDuplicated
                ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500/60'
                : 'hover:bg-blue-50/60'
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

        {/* 欄 1：預覽小縮圖（桌機／平板顯示） */}
        <div className="hidden md:flex items-center">
          <div className="w-12 h-9 rounded-md bg-white border border-slate-200/90 overflow-hidden shadow-2xs pointer-events-none">
            <div className="w-full h-full" dangerouslySetInnerHTML={{ __html: thumbSvg }} />
          </div>
        </div>

        {/* 欄 2：圖區膠囊標籤（桌機／平板顯示） */}
        <div className="hidden md:flex items-center min-w-0">
          {meta.drawingZone ? (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200/90 text-slate-600 text-[11px] font-semibold truncate max-w-full">
              {meta.drawingZone}
            </span>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          )}
        </div>

        {/* 欄 3：檔名 / 工程位置（全裝置顯示；手機版為左側唯一主欄位） */}
        <div className="min-w-0 flex items-center gap-1.5">
          {copyBadge && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-100/95 border border-amber-300/90 text-amber-800 text-[10px] font-bold leading-tight shrink-0">
              {copyBadge}
            </span>
          )}
          <span
            title={project.name}
            className="text-[13.5px] font-bold text-slate-900 truncate"
          >
            {project.name}
          </span>
          {pathHint && (
            <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-medium truncate shrink-0 max-w-[35%]">
              {pathHint}
            </span>
          )}
        </div>

        {/* 欄 4：施工日期（桌機／平板顯示） */}
        <div className="hidden md:block min-w-0 text-xs text-slate-500 truncate">
          {meta.constructionDate || <span className="text-slate-300">—</span>}
        </div>

        {/* 欄 5：工程類別（桌機／平板顯示） */}
        <div className="hidden md:block min-w-0 text-xs text-slate-600 truncate">
          {meta.projectCategory || <span className="text-slate-300">—</span>}
        </div>

        {/* 欄 6：承裝商（桌機／平板顯示） */}
        <div className="hidden md:block min-w-0 text-xs text-slate-600 truncate">
          {meta.contractor || <span className="text-slate-300">—</span>}
        </div>

        {/* 欄 7：操作（右側對齊：藍色導航按鈕 ＋「...」選單按鈕） */}
        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {navButton}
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
            className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center transition ${
              actionsOpen
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-900'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>

        {actionMenu}
      </article>
    );
  }

  // ============ 格狀模式（一體化純白圓角卡：左上圖區膠囊、右上「...」、下方檔名＋施工日期＋導航鈕） ============
  return (
    <article
      data-project-card={project.id}
      data-parent-id={parentId ?? '__ROOT__'}
      data-item-index={orderIndex}
      data-layout="preview"
      {...commonPointerHandlers}
      className={`group relative cursor-pointer flex flex-col rounded-xl bg-white border overflow-hidden select-none transition-all duration-150 ${
        isDragging
          ? 'opacity-30 scale-[0.95] border-slate-200'
          : actionsOpen
            ? 'border-blue-400 ring-2 ring-blue-500/20 shadow-md scale-[0.99]'
            : isRecentlyDuplicated
              ? 'border-blue-500 ring-2 ring-blue-500/40 shadow-lg'
              : 'border-slate-200/85 shadow-xs hover:shadow-md hover:border-blue-300/85 hover:-translate-y-[1px]'
      }`}
    >
      {/* 左右插入位置指示線（自訂位置拖曳用） */}
      {dropEdge === 'before' && (
        <div className="pointer-events-none absolute -left-2.5 top-0 bottom-0 w-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.65)] z-30">
          <span className="absolute top-1 -left-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
        </div>
      )}
      {dropEdge === 'after' && (
        <div className="pointer-events-none absolute -right-2.5 top-0 bottom-0 w-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.65)] z-30">
          <span className="absolute top-1 -left-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
        </div>
      )}

      {/* 上方預覽區：左上圖區／副本膠囊 ＋ 右上「...」按鈕 */}
      <div className="relative aspect-[4/3] w-full bg-slate-50/40 overflow-hidden">
        <div
          className="w-full h-full pointer-events-none transition-transform duration-200 group-hover:scale-[1.02]"
          dangerouslySetInnerHTML={{ __html: thumbSvg }}
        />

        {/* 預覽區左上角：圖區膠囊標籤 ＋ 副本膠囊標籤（各自無資料時自動隱藏） */}
        {(meta.drawingZone || copyBadge) && (
          <div className="absolute top-2 left-2 z-10 flex items-center gap-1 max-w-[70%] pointer-events-none">
            {meta.drawingZone && (
              <span className="px-2 py-0.5 rounded-full bg-slate-100/95 backdrop-blur-xs border border-slate-200/90 text-slate-600 text-[10.5px] font-semibold leading-tight truncate shadow-2xs">
                {meta.drawingZone}
              </span>
            )}
            {copyBadge && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100/95 backdrop-blur-xs border border-amber-300/90 text-amber-800 text-[10.5px] font-bold leading-tight shrink-0 shadow-2xs">
                {copyBadge}
              </span>
            )}
          </div>
        )}

        {/* 全域搜尋時低調顯示所在資料夾路徑（置於左下避免與左上圖區重疊） */}
        {pathHint && (
          <div className="absolute bottom-1.5 left-2 z-10 px-2 py-0.5 rounded-full bg-white/90 border border-slate-200/70 text-slate-600 text-[10px] font-medium max-w-[75%] truncate shadow-2xs pointer-events-none">
            {pathHint}
          </div>
        )}

        {/* 預覽區右上角：「...」更多操作按鈕 */}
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
          className={`absolute top-2 right-2 z-20 w-7 h-7 rounded-lg backdrop-blur-xs border flex items-center justify-center shadow-2xs transition ${
            actionsOpen
              ? 'bg-slate-900 border-slate-900 text-white'
              : 'bg-white/90 hover:bg-white border-slate-200/90 text-slate-600 hover:text-slate-900'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      {actionMenu}

      {/* 下方資訊列：左側「粗體檔名 ＋ 灰色施工日期副標」，右側對齊藍色導航按鈕 */}
      <div className="px-3 py-2.5 border-t border-slate-100 bg-white flex items-center gap-2 min-w-0">
        <div className="flex-1 min-w-0">
          <h3
            title={project.name}
            className="text-[13px] sm:text-[13.5px] font-bold text-slate-900 truncate leading-snug"
          >
            {project.name}
          </h3>
          {meta.constructionDate && (
            <p className="text-[11px] text-slate-500 truncate mt-0.5 leading-tight">
              施工日期：{meta.constructionDate}
            </p>
          )}
        </div>
        {navButton}
      </div>
    </article>
  );
}

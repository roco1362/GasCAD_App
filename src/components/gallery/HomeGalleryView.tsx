import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  FilePlus2,
  FileText,
  FileUp,
  Folder,
  FolderPlus,
  HardDrive,
  Home,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { restoreFullWorkspaceBackup } from '../../services/storage/fullBackup';
import { useCloudSyncStore } from '../../store/useCloudSyncStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { sortFolders, sortProjects, useProjectStore } from '../../store/useProjectStore';
import { useUiStore } from '../../store/useUiStore';
import type { GallerySort, ProjectFolder, SavedProject } from '../../types/project';
import {
  countFrameManualOverrides,
  createBlankCaseInfo,
  deriveCaseInfoFromLegacy,
  normalizeCaseBasicInfo,
  type CaseBasicInfo,
} from '../../types/caseInfo';
import {
  sortProjectsByTableColumn,
  type ProjectTableSort,
  type ProjectTableSortField,
} from '../../utils/projectCardHelpers';
import {
  DRAFT_SECTION_KEY,
  normalizePersistedAccordionKey,
  resolveSmartCreateTargetFolderId,
  toggleAccordionSection,
  type GalleryExpandedSectionKey,
} from '../../utils/galleryAccordion';
import { BrandLogo } from '../common/BrandLogo';
import { CaseBasicInfoModal } from '../modals/CaseBasicInfoModal';
import { FullBackupModal } from '../modals/FullBackupModal';
import { FolderCard } from './FolderCard';
import {
  computeCursorDodgePillStyle,
  type FloatingAnchorPoint,
  type GalleryDragPayload,
  type GalleryDropTarget,
} from './galleryDragTypes';
import { PROJECT_LIST_GRID_CLASS, ProjectCard } from './ProjectCard';
import { useGalleryPointerDrag } from './useGalleryPointerDrag';

const ACCORDION_SECTION_KEY = 'giso_accordion_expanded_key_v2';
const LEGACY_EXPANDED_SECTIONS_KEY = 'giso_expanded_sections_v1';
const LEGACY_DRAFT_SECTION_EXPANDED_KEY = 'giso_draft_section_expanded_v1';
const VIEW_MODE_KEY = 'giso_gallery_view_mode_v1';

type GalleryViewMode = 'preview' | 'list';

function loadAccordionKey(): string | null {
  try {
    return localStorage.getItem(ACCORDION_SECTION_KEY);
  } catch {
    return null;
  }
}

function saveAccordionKey(key: GalleryExpandedSectionKey) {
  try {
    // 以空字串明確記錄「全部收合」，區分於尚未設定過（null）
    localStorage.setItem(ACCORDION_SECTION_KEY, key ?? '');
  } catch {
    // ignore
  }
}

function loadLegacyDraftSectionExpanded(): boolean | null {
  try {
    const raw = localStorage.getItem(LEGACY_DRAFT_SECTION_EXPANDED_KEY);
    if (raw === null) return null;
    return raw !== 'false';
  } catch {
    return null;
  }
}

function loadViewMode(): GalleryViewMode {
  try {
    const raw = localStorage.getItem(VIEW_MODE_KEY);
    return raw === 'list' ? 'list' : 'preview';
  } catch {
    return 'preview';
  }
}

function saveViewMode(mode: GalleryViewMode) {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch {
    // ignore
  }
}

interface HomeGalleryViewProps {
  onOpenProject: (project: SavedProject) => void;
  onCreateBlankProject: (
    targetFolderId?: string | null,
    initialCaseInfo?: Partial<CaseBasicInfo>
  ) => void;
}

interface MoveMenuState {
  kind: 'project' | 'folder';
  id: string;
  x: number;
  y: number;
}

interface DeleteConfirmState {
  kind: 'project' | 'folder';
  id: string;
  name: string;
  subFolderCount?: number;
  projectCount?: number;
}

function loadLegacyExpandedIds(): string[] | null {
  try {
    const raw = localStorage.getItem(LEGACY_EXPANDED_SECTIONS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : null;
  } catch {
    return null;
  }
}

/**
 * Concepts App iOS 風格啟始畫面：
 * - 柔和淺銀灰背景 (#d1d3d6) + 毛玻璃浮動頂部膠囊
 * - 根目錄：上方獨立圖檔 + 下方可折疊大分類群組（單一展開手風琴模式，如 111 >、既有竣工圖檔案 ⌄）
 * - 支援長按浮動操作膠囊、長按直接拖曳調整任意順序／移入任意資料夾，並支援拖曳至上下邊緣自動捲動
 * - 右下角紅色圓形「＋」按鈕展開雙項卡片選單：新增竣工圖、新增資料夾（自動依目前展開群組決定建立位置）
 */
export function HomeGalleryView({ onOpenProject, onCreateBlankProject }: HomeGalleryViewProps) {
  const projects = useProjectStore((s) => s.projects);
  const folders = useProjectStore((s) => s.folders);
  const currentFolderId = useProjectStore((s) => s.currentFolderId);
  const sort = useProjectStore((s) => s.sort);
  const searchQuery = useProjectStore((s) => s.searchQuery);

  const setSort = useProjectStore((s) => s.setSort);
  const setSearchQuery = useProjectStore((s) => s.setSearchQuery);
  const setCurrentFolderId = useProjectStore((s) => s.setCurrentFolderId);
  const createFolder = useProjectStore((s) => s.createFolder);
  const renameFolder = useProjectStore((s) => s.renameFolder);
  const moveFolder = useProjectStore((s) => s.moveFolder);
  const reorderOrMoveFolder = useProjectStore((s) => s.reorderOrMoveFolder);
  const deleteFolder = useProjectStore((s) => s.deleteFolder);
  const updateProjectCaseInfo = useProjectStore((s) => s.updateProjectCaseInfo);
  const moveProjectToFolder = useProjectStore((s) => s.moveProjectToFolder);
  const reorderOrMoveProject = useProjectStore((s) => s.reorderOrMoveProject);
  const duplicateProject = useProjectStore((s) => s.duplicateProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const importGisoFiles = useProjectStore((s) => s.importGisoFiles);
  const isFolderDescendantOf = useProjectStore((s) => s.isFolderDescendantOf);
  const getBreadcrumbPath = useProjectStore((s) => s.getBreadcrumbPath);
  const getFolderPathText = useProjectStore((s) => s.getFolderPathText);
  const getFlattenedFolderTree = useProjectStore((s) => s.getFlattenedFolderTree);
  const getChildFolders = useProjectStore((s) => s.getChildFolders);
  const getFolderStats = useProjectStore((s) => s.getFolderStats);
  const getVisibleProjects = useProjectStore((s) => s.getVisibleProjects);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const showToast = useUiStore((s) => s.showToast);
  const openCloudSyncModal = useUiStore((s) => s.openCloudSyncModal);
  const cloudConfig = useCloudSyncStore((s) => s.config);
  const cloudStatus = useCloudSyncStore((s) => s.status);

  const [isExternalDragOver, setIsExternalDragOver] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [editingCaseProjectId, setEditingCaseProjectId] = useState<string | null>(null);
  const handleMissingLocationNavigate = useCallback(
    (project: SavedProject) => {
      showToast('尚未填寫工程位置，請先於基本資料補填');
      setEditingCaseProjectId(project.id);
    },
    [showToast]
  );
  const [createCaseModal, setCreateCaseModal] = useState<{
    targetFolderId: string | null;
    initialInfo: CaseBasicInfo;
  } | null>(null);
  const openCreateCaseModal = useCallback((targetFolderId: string | null) => {
    setCreateCaseModal({
      targetFolderId,
      initialInfo: createBlankCaseInfo(),
    });
  }, []);
  const editingCaseProject = useMemo(
    () => (editingCaseProjectId ? projects.find((p) => p.id === editingCaseProjectId) ?? null : null),
    [editingCaseProjectId, projects]
  );
  const editingCaseInitialValue = useMemo(() => {
    if (!editingCaseProject) return createBlankCaseInfo(undefined, { useRememberedContractor: false });
    if (editingCaseProject.payload.caseInfo) {
      return normalizeCaseBasicInfo(editingCaseProject.payload.caseInfo, editingCaseProject.name);
    }
    return deriveCaseInfoFromLegacy(
      editingCaseProject.name,
      editingCaseProject.payload.outputConfig?.frameData
    );
  }, [editingCaseProject]);
  const [moveMenu, setMoveMenu] = useState<MoveMenuState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null);
  const [activeAction, setActiveAction] = useState<{
    key: string;
    anchor: FloatingAnchorPoint;
  } | null>(null);
  const activeActionKey = activeAction?.key ?? null;
  const openAction = useCallback((key: string, anchor: FloatingAnchorPoint) => {
    setActiveAction({ key, anchor });
  }, []);
  const closeAction = useCallback(() => setActiveAction(null), []);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionDraftName, setSectionDraftName] = useState('');
  const [expandedSectionKey, setExpandedSectionKey] = useState<GalleryExpandedSectionKey>(() => {
    const saved = loadAccordionKey();
    if (saved !== null) {
      return saved === '' ? null : saved;
    }
    const legacyIds = loadLegacyExpandedIds();
    if (legacyIds && legacyIds.length > 0) {
      return legacyIds[legacyIds.length - 1];
    }
    const legacyDraft = loadLegacyDraftSectionExpanded();
    return legacyDraft === true ? DRAFT_SECTION_KEY : null;
  });
  const accordionInitializedRef = useRef(false);
  const draftSectionExpanded = expandedSectionKey === DRAFT_SECTION_KEY;
  const [tableSort, setTableSort] = useState<ProjectTableSort | null>(null);
  const [viewMode, setViewModeState] = useState<GalleryViewMode>(() => loadViewMode());

  const setViewMode = (mode: GalleryViewMode) => {
    setViewModeState(mode);
    saveViewMode(mode);
  };

  const toggleSectionExpand = useCallback((sectionKey: string) => {
    setExpandedSectionKey((prev) => {
      const next = toggleAccordionSection(prev, sectionKey);
      saveAccordionKey(next);
      return next;
    });
  }, []);

  const toggleDraftSection = useCallback(() => {
    toggleSectionExpand(DRAFT_SECTION_KEY);
  }, [toggleSectionExpand]);

  const toggleTableSort = useCallback((field: ProjectTableSortField) => {
    setTableSort((prev) => {
      if (prev && prev.field === field) {
        return { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
      }
      return { field, dir: field === 'constructionDate' ? 'desc' : 'asc' };
    });
  }, []);

  const applyListSort = useCallback(
    (list: SavedProject[]) =>
      viewMode === 'list' && tableSort ? sortProjectsByTableColumn(list, tableSort) : list,
    [viewMode, tableSort]
  );

  const renderSortIcon = (field: ProjectTableSortField) => {
    if (!tableSort || tableSort.field !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover/th:opacity-100" />;
    }
    return tableSort.dir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600" />
    );
  };

  const renderListTableHeader = () => (
    <div
      className={`${PROJECT_LIST_GRID_CLASS} px-3.5 py-2 bg-slate-50/95 border-b border-slate-200/80 text-[11.5px] font-semibold text-slate-600 select-none`}
    >
      <div className="hidden md:block">預覽</div>

      <button
        type="button"
        onClick={() => toggleTableSort('drawingZone')}
        className={`group/th hidden md:inline-flex items-center gap-1 text-left transition hover:text-blue-700 ${
          tableSort?.field === 'drawingZone' ? 'text-blue-700' : ''
        }`}
      >
        <span>圖區</span>
        {renderSortIcon('drawingZone')}
      </button>

      <button
        type="button"
        onClick={() => toggleTableSort('name')}
        className={`group/th inline-flex items-center gap-1 text-left transition hover:text-blue-700 min-w-0 ${
          tableSort?.field === 'name' ? 'text-blue-700' : ''
        }`}
      >
        <span className="truncate">檔名 / 工程位置</span>
        {renderSortIcon('name')}
      </button>

      <button
        type="button"
        onClick={() => toggleTableSort('constructionDate')}
        className={`group/th hidden md:inline-flex items-center gap-1 text-left transition hover:text-blue-700 ${
          tableSort?.field === 'constructionDate' ? 'text-blue-700' : ''
        }`}
      >
        <span>施工日期</span>
        {renderSortIcon('constructionDate')}
      </button>

      <div className="hidden md:block">工程類別</div>
      <div className="hidden md:block">承裝商</div>
      <div className="text-right">操作</div>
    </div>
  );

  const importInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const headerPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHeaderLongPress = () => {
    if (headerPressTimerRef.current) {
      clearTimeout(headerPressTimerRef.current);
      headerPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!activeActionKey) return;
    const onOutside = () => closeAction();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAction();
    };
    window.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [activeActionKey, closeAction]);

  useEffect(() => {
    if (!fabOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFabOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [fabOpen]);

  const ensureSectionExpanded = useCallback((sectionKey: string) => {
    setExpandedSectionKey((prev) => {
      if (prev === sectionKey) return prev;
      saveAccordionKey(sectionKey);
      return sectionKey;
    });
  }, []);

  const handleCommitGalleryDrop = useCallback(
    (drag: GalleryDragPayload, target: GalleryDropTarget) => {
      if (drag.kind === 'project') {
        if (target.type === 'into-folder') {
          const ok = reorderOrMoveProject(drag.id, target.folderId);
          if (ok) {
            showToast(`已移至「${target.label}」`);
          }
          return;
        }
        if (target.type === 'reorder-project') {
          const ok = reorderOrMoveProject(drag.id, target.parentId, target.index);
          if (ok) {
            setTableSort(null);
            showToast('已調整檔案位置');
          }
          return;
        }
        return;
      }

      // 拖曳資料夾或大群組
      if (target.type === 'into-folder') {
        const ok = reorderOrMoveFolder(drag.id, target.folderId);
        if (ok) {
          showToast(`已移至「${target.label}」`);
          if (target.folderId) ensureSectionExpanded(target.folderId);
        } else {
          showToast('無法將資料夾移入自身或子資料夾內');
        }
        return;
      }
      if (target.type === 'reorder-section') {
        const ok = reorderOrMoveFolder(drag.id, null, target.index);
        if (ok) {
          showToast(drag.kind === 'section' ? '已調整群組順序' : '已移至最外層指定位置');
        }
        return;
      }
      if (target.type === 'reorder-folder') {
        const ok = reorderOrMoveFolder(drag.id, target.parentId, target.index);
        if (ok) {
          showToast('已調整資料夾位置');
          if (target.parentId) ensureSectionExpanded(target.parentId);
        } else {
          showToast('無法將資料夾移入自身或子資料夾內');
        }
      }
    },
    [ensureSectionExpanded, reorderOrMoveFolder, reorderOrMoveProject, showToast]
  );

  const {
    activeDrag,
    dropTarget,
    autoScrollDir,
    ghostRef,
    beginPointerPress,
    shouldSuppressClick,
  } = useGalleryPointerDrag({
    scrollContainerRef,
    isFolderDescendantOf,
    onLongPressOpenActions: (payload, point) => {
      openAction(`${payload.kind}:${payload.id}`, point);
    },
    onClearActions: closeAction,
    onAutoExpandSection: ensureSectionExpanded,
    onCommitDrop: handleCommitGalleryDrop,
  });

  const isSearching = searchQuery.trim() !== '';

  const breadcrumb = useMemo(
    () => getBreadcrumbPath(currentFolderId),
    [getBreadcrumbPath, currentFolderId, folders]
  );

  // 根目錄的頂層資料夾（作為可折疊群組區塊顯示，如 111 >、既有竣工圖檔案 ⌄）
  const rootSections = useMemo(() => {
    const list = folders.filter((f) => f.parentId === null);
    return sortFolders(list, sort, true);
  }, [folders, sort]);

  const validRootFolderIds = useMemo(
    () => new Set(rootSections.map((s) => s.id)),
    [rootSections]
  );

  // 首次載入資料夾完成後，套用單一展開遷移或初次預設展開（僅展開 1 個群組）
  useEffect(() => {
    if (accordionInitializedRef.current) return;
    if (rootSections.length === 0 && projects.length === 0) return;
    accordionInitializedRef.current = true;

    const savedKey = loadAccordionKey();
    const legacyIds = loadLegacyExpandedIds();
    const legacyDraft = loadLegacyDraftSectionExpanded();
    const hasAnyPersisted = savedKey !== null || legacyIds !== null || legacyDraft !== null;

    if (hasAnyPersisted) {
      const normalized = normalizePersistedAccordionKey({
        savedAccordionKey: savedKey,
        legacyExpandedIds: legacyIds,
        legacyDraftExpanded: legacyDraft,
        validRootFolderIds,
      });
      setExpandedSectionKey(normalized);
      saveAccordionKey(normalized);
      return;
    }

    // 全新使用者初次開啟：若有草稿專案則展開草稿區，否則展開最後一個頂層資料夾
    const hasRootProjects = projects.some((p) => (p.folderId ?? null) === null);
    const initialKey: GalleryExpandedSectionKey = hasRootProjects
      ? DRAFT_SECTION_KEY
      : rootSections.length > 0
        ? rootSections[rootSections.length - 1].id
        : null;
    setExpandedSectionKey(initialKey);
    saveAccordionKey(initialKey);
  }, [rootSections, projects, validRootFolderIds]);

  const smartCreateTargetFolderId = useMemo(
    () =>
      resolveSmartCreateTargetFolderId({
        currentFolderId,
        expandedSectionKey,
        validRootFolderIds,
      }),
    [currentFolderId, expandedSectionKey, validRootFolderIds]
  );

  const smartCreateTargetLabel = useMemo(() => {
    if (smartCreateTargetFolderId === null) return '最外層（根目錄）';
    const targetFolder = folders.find((f) => f.id === smartCreateTargetFolderId);
    return targetFolder ? targetFolder.name : '目前資料夾';
  }, [smartCreateTargetFolderId, folders]);

  // 目前視圖的子資料夾與專案
  const visibleFolders = useMemo(
    () => getChildFolders(currentFolderId),
    [getChildFolders, currentFolderId, folders, sort, searchQuery]
  );

  const visibleProjects = useMemo(
    () => getVisibleProjects(),
    [getVisibleProjects, projects, currentFolderId, sort, searchQuery]
  );

  const folderTree = useMemo(
    () => getFlattenedFolderTree(),
    [getFlattenedFolderTree, folders]
  );

  useEffect(() => {
    if (!moveMenu) return;
    const close = () => setMoveMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [moveMenu]);

  const getDirectChildrenOfFolder = (folderId: string) => {
    const subFolders = sortFolders(
      folders.filter((f) => f.parentId === folderId),
      sort,
      false
    );
    const subProjects = sortProjects(
      projects.filter((p) => (p.folderId ?? null) === folderId),
      sort
    );
    return { subFolders, subProjects };
  };

  const handleQuickCreateFolder = (parentId: string | null = currentFolderId) => {
    const created = createFolder(undefined, parentId);
    // 若在根目錄新增頂層群組，自動展開它；若在群組內新增子資料夾，確保母群組展開
    if (parentId === null) {
      ensureSectionExpanded(created.id);
    } else if (currentFolderId === null) {
      ensureSectionExpanded(parentId);
    }
    showToast(`已建立空白資料夾「${created.name}」`);
  };

  const [recentlyDuplicatedId, setRecentlyDuplicatedId] = useState<string | null>(null);
  const duplicateHighlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (duplicateHighlightTimerRef.current !== null) {
        window.clearTimeout(duplicateHighlightTimerRef.current);
      }
    };
  }, []);

  const handleDuplicateProject = useCallback(
    (id: string) => {
      const copy = duplicateProject(id);
      if (!copy) {
        showToast('已建立副本');
        return;
      }
      setRecentlyDuplicatedId(copy.id);
      if (duplicateHighlightTimerRef.current !== null) {
        window.clearTimeout(duplicateHighlightTimerRef.current);
      }
      duplicateHighlightTimerRef.current = window.setTimeout(() => {
        setRecentlyDuplicatedId((prev) => (prev === copy.id ? null : prev));
        duplicateHighlightTimerRef.current = null;
      }, 3000);
      requestAnimationFrame(() => {
        document
          .querySelector(`[data-project-card="${copy.id}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      showToast(`已複製為「${copy.name}」`);
    },
    [duplicateProject, showToast]
  );

  const handleDeleteProject = (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    setDeleteConfirm({
      kind: 'project',
      id: target.id,
      name: target.name,
    });
  };

  const handleDeleteFolder = (folderId: string) => {
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    const stats = getFolderStats(folderId);
    setDeleteConfirm({
      kind: 'folder',
      id: target.id,
      name: target.name,
      subFolderCount: stats.subFolderCount,
      projectCount: stats.projectCount,
    });
  };

  const parentFolderId =
    breadcrumb.length >= 2 ? breadcrumb[breadcrumb.length - 2].id : null;
  const activeFolder: ProjectFolder | null =
    breadcrumb.length > 0 ? breadcrumb[breadcrumb.length - 1] : null;

  const isRootView = currentFolderId === null && !isSearching;

  const isCrumbHighlighted = (targetId: string | null) =>
    dropTarget?.type === 'into-folder' &&
    dropTarget.sourceKey === `crumb:${targetId ?? '__ROOT__'}`;

  const getFolderDropProps = (folderId: string) => {
    const isDragging = activeDrag?.kind === 'folder' && activeDrag.id === folderId;
    const isDropInside =
      dropTarget?.type === 'into-folder' && dropTarget.sourceKey === `folder:${folderId}`;
    const dropEdge =
      dropTarget?.type === 'reorder-folder' && dropTarget.anchorId === folderId
        ? dropTarget.edge
        : null;
    return { isDragging, isDropInside, dropEdge };
  };

  const getProjectDropProps = (projectId: string) => {
    const isDragging = activeDrag?.kind === 'project' && activeDrag.id === projectId;
    const dropEdge =
      dropTarget?.type === 'reorder-project' && dropTarget.anchorId === projectId
        ? dropTarget.edge
        : null;
    return { isDragging, dropEdge };
  };

  const ghostBadgeText = useMemo(() => {
    if (!dropTarget) return '拖曳至目標位置 · 移近上下緣可自動捲動';
    if (dropTarget.type === 'into-folder') return `放開移入「${dropTarget.label}」`;
    return '放開移至此位置';
  }, [dropTarget]);

  return (
    <div
      id="home-gallery-view"
      className={`fixed inset-0 z-40 bg-[#d1d3d6] text-zinc-900 flex flex-col overflow-hidden no-print ${
        activeDrag ? 'select-none cursor-grabbing' : ''
      }`}
    >
      {/* 頂部 Concepts 風格毛玻璃浮動列 */}
      <header className="shrink-0 px-4 sm:px-7 pt-4 pb-2.5 z-20">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          {/* 左側：根目錄顯示圖庫標題；進入資料夾時合併為單一列完整路徑（含返回鍵） */}
          <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
            {currentFolderId && !isSearching ? (
              <nav aria-label="資料夾路徑" className="flex items-center gap-1 min-w-0 whitespace-nowrap">
                <button
                  type="button"
                  data-drop-crumb={parentFolderId ?? '__ROOT__'}
                  data-drop-label={parentFolderId ? getFolderPathText(parentFolderId) : '專案總覽'}
                  onClick={() => setCurrentFolderId(parentFolderId)}
                  title="返回上一層（拖曳至此可移回上層）"
                  aria-label="返回上一層"
                  className={`w-8 h-8 shrink-0 rounded-full bg-white/85 hover:bg-white backdrop-blur-md border shadow-xs flex items-center justify-center text-zinc-800 transition ${
                    isCrumbHighlighted(parentFolderId)
                      ? 'border-blue-500 ring-2 ring-blue-400 bg-blue-600 text-white'
                      : 'border-black/5'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  data-drop-crumb="__ROOT__"
                  data-drop-label="專案總覽"
                  onClick={() => setCurrentFolderId(null)}
                  className={`px-2 py-1 rounded-full text-xs font-medium flex items-center gap-1 shrink-0 transition ${
                    isCrumbHighlighted(null)
                      ? 'bg-blue-600 text-white shadow'
                      : 'text-zinc-700 hover:bg-white/75'
                  }`}
                >
                  <BrandLogo size={18} alt="專案總覽" />
                  <span>專案總覽</span>
                </button>

                {breadcrumb.slice(0, -1).map((f) => (
                  <Fragment key={f.id}>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <button
                      type="button"
                      data-drop-crumb={f.id}
                      data-drop-label={f.name}
                      onClick={() => setCurrentFolderId(f.id)}
                      className={`px-2 py-1 rounded-full text-xs font-medium max-w-[140px] truncate transition ${
                        isCrumbHighlighted(f.id)
                          ? 'bg-blue-600 text-white shadow'
                          : 'text-zinc-700 hover:bg-white/75'
                      }`}
                    >
                      {f.name}
                    </button>
                  </Fragment>
                ))}

                {activeFolder && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <div
                      onPointerDown={(e) => {
                        if (e.button !== 0 || editingSectionId === activeFolder.id) return;
                        const anchor = { x: e.clientX, y: e.clientY };
                        clearHeaderLongPress();
                        headerPressTimerRef.current = setTimeout(() => {
                          openAction(`header:${activeFolder.id}`, anchor);
                        }, 360);
                      }}
                      onPointerUp={() => clearHeaderLongPress()}
                      onPointerCancel={() => clearHeaderLongPress()}
                      onPointerLeave={() => clearHeaderLongPress()}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        clearHeaderLongPress();
                        openAction(`header:${activeFolder.id}`, { x: e.clientX, y: e.clientY });
                      }}
                      className="relative flex items-center gap-1 min-w-0"
                    >
                      {editingSectionId === activeFolder.id ? (
                        <input
                          autoFocus
                          type="text"
                          value={sectionDraftName}
                          onPointerDown={(e) => e.stopPropagation()}
                          onChange={(e) => setSectionDraftName(e.target.value)}
                          onBlur={() => {
                            const t = sectionDraftName.trim();
                            if (t && t !== activeFolder.name) {
                              renameFolder(activeFolder.id, t);
                              showToast(`已更名為「${t}」`);
                            }
                            setEditingSectionId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              setEditingSectionId(null);
                            }
                          }}
                          className="px-2.5 py-0.5 rounded-full bg-white border border-blue-500 text-sm font-bold text-zinc-900 focus:outline-none w-40"
                        />
                      ) : (
                        <span
                          title="長按顯示改名 / 刪除選單"
                          className="px-1.5 py-0.5 text-sm sm:text-[15px] font-bold text-zinc-950 truncate select-none"
                        >
                          {activeFolder.name}
                        </span>
                      )}

                      {activeActionKey === `header:${activeFolder.id}` &&
                        activeAction &&
                        editingSectionId !== activeFolder.id && (() => {
                          const pos = computeCursorDodgePillStyle(activeAction.anchor, 82, 38);
                          return (
                            <div
                              style={{ left: pos.left, top: pos.top }}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              className="fixed flex items-center gap-1 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl z-50"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  closeAction();
                                  setSectionDraftName(activeFolder.name);
                                  setEditingSectionId(activeFolder.id);
                                }}
                                title="重新命名資料夾"
                                className="w-7 h-7 rounded-full bg-zinc-50 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  closeAction();
                                  handleDeleteFolder(activeFolder.id);
                                }}
                                title="刪除目前資料夾"
                                className="w-7 h-7 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })()}
                    </div>
                  </>
                )}
              </nav>
            ) : (
              <div className="flex items-center gap-2.5">
                <BrandLogo size={36} alt="專案總覽" />
                <span className="text-[15.5px] font-bold tracking-tight text-slate-900">
                  專案總覽
                </span>
              </div>
            )}
          </div>

          {/* 右側毛玻璃膠囊工具（排序與搜尋） */}
          <div className="flex items-center gap-1.5 shrink-0">
            {searchOpen || isSearching ? (
              <div className="relative flex items-center bg-white/90 backdrop-blur-md rounded-full border border-black/8 shadow-xs px-3 h-9">
                <Search className="w-3.5 h-3.5 text-zinc-400 mr-1.5 shrink-0" />
                <input
                  autoFocus
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onBlur={() => {
                    if (!searchQuery.trim()) setSearchOpen(false);
                  }}
                  placeholder="搜尋檔名、案號或資料夾..."
                  className="bg-transparent text-xs text-zinc-800 placeholder-zinc-400 focus:outline-none w-36 sm:w-48"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchOpen(false);
                    }}
                    className="text-zinc-400 hover:text-zinc-700 text-xs ml-1"
                  >
                    ✕
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center bg-white/80 backdrop-blur-md rounded-full border border-black/5 shadow-xs p-0.5 h-9">
                <div
                  role="group"
                  aria-label="檢視模式"
                  className="flex items-center rounded-full bg-black/[0.06] p-0.5 mr-1"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    data-tooltip="縮圖預覽模式"
                    data-tooltip-pos="bottom"
                    aria-label="縮圖預覽模式"
                    aria-pressed={viewMode === 'preview'}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
                      viewMode === 'preview'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    data-tooltip="清單模式"
                    data-tooltip-pos="bottom"
                    aria-label="清單模式"
                    aria-pressed={viewMode === 'list'}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
                      viewMode === 'list'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
                <select
                  value={sort}
                  onChange={(e) => {
                    setTableSort(null);
                    setSort(e.target.value as GallerySort);
                  }}
                  data-tooltip="切換排序方式"
                  data-tooltip-pos="bottom"
                  aria-label="排序方式"
                  className="bg-transparent pl-1.5 pr-1 text-xs font-semibold text-zinc-700 focus:outline-none cursor-pointer"
                >
                  <option value="manual">自訂位置</option>
                  <option value="updated_desc">最新修改</option>
                  <option value="name_asc">依名稱</option>
                </select>
                <div className="w-px h-4 bg-zinc-300/80 mx-0.5" />
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  data-tooltip="搜尋檔案"
                  data-tooltip-pos="bottom"
                  aria-label="搜尋檔案"
                  className="w-8 h-8 rounded-full hover:bg-white text-zinc-700 flex items-center justify-center transition"
                >
                  <Search className="w-4 h-4" />
                </button>
                <div className="w-px h-4 bg-zinc-300/80 mx-0.5" />
                <button
                  type="button"
                  onClick={openCloudSyncModal}
                  data-tooltip={
                    cloudConfig
                      ? cloudStatus === 'syncing'
                        ? '正在雲端同步...'
                        : cloudStatus === 'error'
                          ? '雲端同步異常（點擊查看）'
                          : `跨裝置雲端同步中 (${cloudConfig.ownerLogin || 'GitHub'})`
                      : '跨裝置雲端自動同步（Windows ↔ iPhone）'
                  }
                  data-tooltip-pos="bottom"
                  aria-label="跨裝置雲端同步"
                  className={`relative w-8 h-8 rounded-full hover:bg-white flex items-center justify-center transition ${
                    cloudConfig
                      ? cloudStatus === 'error'
                        ? 'text-rose-600'
                        : 'text-emerald-600'
                      : 'text-zinc-700 hover:text-blue-600'
                  }`}
                >
                  {cloudStatus === 'syncing' ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                  ) : (
                    <Cloud className="w-4 h-4 shrink-0" />
                  )}
                  {cloudConfig && cloudStatus !== 'syncing' && (
                    <span
                      className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
                        cloudStatus === 'error' ? 'bg-rose-500' : 'bg-emerald-500'
                      }`}
                    />
                  )}
                </button>
                <div className="w-px h-4 bg-zinc-300/80 mx-0.5" />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  data-tooltip={`匯入 .giso 檔案（至 ${smartCreateTargetLabel}）`}
                  data-tooltip-pos="bottom"
                  aria-label="匯入 .giso 檔案"
                  className="w-8 h-8 rounded-full hover:bg-white text-zinc-700 hover:text-emerald-600 flex items-center justify-center transition"
                >
                  <FileUp className="w-4 h-4 shrink-0" />
                </button>
                <div className="w-px h-4 bg-zinc-300/80 mx-0.5" />
                <button
                  type="button"
                  onClick={() => setBackupModalOpen(true)}
                  data-tooltip="整站資料搬家／備份還原"
                  data-tooltip-pos="bottom"
                  aria-label="整站資料搬家／備份還原"
                  className="w-8 h-8 rounded-full hover:bg-white text-zinc-700 hover:text-blue-600 flex items-center justify-center transition"
                >
                  <HardDrive className="w-4 h-4 shrink-0" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 主捲動內容區（含上下邊緣自動捲動視覺提示） */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {autoScrollDir === 'up' && (
          <div className="pointer-events-none absolute top-0 inset-x-0 h-10 z-20 bg-gradient-to-b from-blue-500/20 to-transparent flex items-start justify-center pt-1">
            <span className="px-2 py-0.5 rounded-full bg-white/90 text-blue-600 text-[10px] font-semibold shadow-xs flex items-center gap-0.5">
              <ChevronUp className="w-3 h-3" />
              向上捲動中
            </span>
          </div>
        )}
        {autoScrollDir === 'down' && (
          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-10 z-20 bg-gradient-to-t from-blue-500/20 to-transparent flex items-end justify-center pb-1">
            <span className="px-2 py-0.5 rounded-full bg-white/90 text-blue-600 text-[10px] font-semibold shadow-xs flex items-center gap-0.5">
              <ChevronDown className="w-3 h-3" />
              向下捲動中
            </span>
          </div>
        )}

        <div
          ref={scrollContainerRef}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setIsExternalDragOver(true);
            }
          }}
          onDragLeave={() => setIsExternalDragOver(false)}
          onDrop={(e) => {
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              e.preventDefault();
              setIsExternalDragOver(false);
              const droppedFiles = Array.from(e.dataTransfer.files);
              const backupFile = droppedFiles.find((f) =>
                f.name.toLowerCase().endsWith('.gisobackup')
              );
              if (backupFile) {
                void backupFile
                  .text()
                  .then((text) => restoreFullWorkspaceBackup(JSON.parse(text)))
                  .then((summary) => {
                    setViewModeState(loadViewMode());
                    showToast(
                      `✓ 已完整還原：${summary.folderCount} 個資料夾、${summary.projectCount} 份圖檔、${summary.customBlockCount} 個自訂圖塊、${summary.customCategoryCount} 個自訂類別`
                    );
                  })
                  .catch((err) => {
                    showToast(err instanceof Error ? err.message : '整站備份檔格式錯誤');
                  });
                return;
              }
              const targetFolder = smartCreateTargetFolderId;
              void importGisoFiles(droppedFiles, targetFolder).then((count) => {
                if (count > 0) {
                  if (currentFolderId === null) {
                    ensureSectionExpanded(targetFolder ?? DRAFT_SECTION_KEY);
                  }
                  showToast(`已匯入 ${count} 份 .giso 檔案至「${smartCreateTargetLabel}」`);
                }
              });
            } else {
              setIsExternalDragOver(false);
            }
          }}
          className={`flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 pt-2 pb-28 no-scrollbar transition-colors ${
            isExternalDragOver ? 'bg-blue-200/50 ring-2 ring-inset ring-blue-500' : ''
          }`}
        >
          <div className="max-w-6xl mx-auto space-y-6">
            {/* ============ 視圖 A：根目錄（上方「進行中 / 草稿專案」+ 下方可折疊群組如「既有竣工圖檔案」） ============ */}
            {isRootView && (
              <>
                {/* 拖曳子資料夾或內部圖檔時，頂端顯示「移至最外層」投放區 */}
                {activeDrag && activeDrag.kind !== 'section' && (
                  <div
                    data-drop-root-zone="true"
                    className={`rounded-xl border-2 border-dashed py-2.5 px-4 text-center text-xs font-semibold transition-all ${
                      dropTarget?.type === 'into-folder' && dropTarget.sourceKey === 'root-zone'
                        ? 'border-blue-600 bg-blue-500/20 text-blue-800 scale-[1.01] shadow-sm'
                        : 'border-zinc-400/70 bg-white/45 text-zinc-600'
                    }`}
                  >
                    {activeDrag.kind === 'project'
                      ? '拖曳至此放開，將檔案移至最外層'
                      : '拖曳至此放開，將資料夾升為最外層大群組'}
                  </div>
                )}

                {/* 頂端分區：進行中 / 草稿專案（可收合，與下方「既有竣工圖檔案」結構對稱） */}
                {visibleProjects.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center">
                      <button
                        type="button"
                        onClick={toggleDraftSection}
                        aria-expanded={draftSectionExpanded}
                        className="inline-flex items-center gap-1.5 text-[15px] font-bold text-slate-800 hover:text-slate-950 transition select-none"
                      >
                        <span>進行中 / 草稿專案</span>
                        {draftSectionExpanded ? (
                          <ChevronDown className="w-4 h-4 text-slate-500" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-500" />
                        )}
                      </button>
                    </div>

                    {draftSectionExpanded && (
                      <div
                        className={
                          viewMode === 'list'
                            ? 'flex flex-col rounded-xl bg-white border border-slate-200/90 divide-y divide-slate-100 shadow-xs overflow-hidden'
                            : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5'
                        }
                      >
                        {viewMode === 'list' && renderListTableHeader()}
                        {applyListSort(visibleProjects).map((proj, projIdx) => {
                          const { isDragging, dropEdge } = getProjectDropProps(proj.id);
                          return (
                            <ProjectCard
                              key={proj.id}
                              project={proj}
                              parentId={null}
                              orderIndex={projIdx}
                              viewMode={viewMode}
                              customBlocks={customBlocks}
                              actionsOpen={activeActionKey === `project:${proj.id}`}
                              actionAnchor={
                                activeActionKey === `project:${proj.id}` ? activeAction?.anchor : null
                              }
                              isDragging={isDragging}
                              isRecentlyDuplicated={recentlyDuplicatedId === proj.id}
                              dropEdge={dropEdge}
                              onBeginPointerPress={beginPointerPress}
                              shouldSuppressClick={shouldSuppressClick}
                              onOpenActions={(pid, anchor) => openAction(`project:${pid}`, anchor)}
                              onCloseActions={closeAction}
                              onOpen={onOpenProject}
                              onEditCaseInfo={(p) => setEditingCaseProjectId(p.id)}
                              onMissingLocationNavigate={handleMissingLocationNavigate}
                              onDuplicate={handleDuplicateProject}
                              onDelete={handleDeleteProject}
                              onOpenMoveMenu={(pid, rect) =>
                                setMoveMenu({
                                  kind: 'project',
                                  id: pid,
                                  x: Math.min(rect.left, window.innerWidth - 230),
                                  y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                })
                              }
                            />
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* 可展開／收合的頂層資料夾群組（如 111 >、112 >、115 ⌄） */}
                <div className="space-y-4">
                  {rootSections.map((section, sectionIdx) => {
                    const isExpanded = expandedSectionKey === section.id;
                    const { subFolders, subProjects } = getDirectChildrenOfFolder(section.id);
                    const isEditingThis = editingSectionId === section.id;
                    const sectionActionsOpen = activeActionKey === `section:${section.id}`;
                    const isSectionDragging =
                      activeDrag?.kind === 'section' && activeDrag.id === section.id;
                    const isOverSection =
                      dropTarget?.type === 'into-folder' &&
                      dropTarget.sourceKey === `section:${section.id}`;
                    const sectionDropEdge =
                      dropTarget?.type === 'reorder-section' &&
                      dropTarget.anchorId === section.id
                        ? dropTarget.edge
                        : null;

                    return (
                      <section
                        key={section.id}
                        className={`relative space-y-3 transition-opacity ${
                          isSectionDragging ? 'opacity-35' : ''
                        }`}
                      >
                        {/* 頂層大群組上下插入指示線 */}
                        {sectionDropEdge === 'before' && (
                          <div className="pointer-events-none absolute -top-2 inset-x-0 h-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.65)] z-30">
                            <span className="absolute -left-1 -top-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
                          </div>
                        )}
                        {sectionDropEdge === 'after' && (
                          <div className="pointer-events-none absolute -bottom-2 inset-x-0 h-1 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.65)] z-30">
                            <span className="absolute -left-1 -top-[3px] w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-white" />
                          </div>
                        )}

                        {/* 粗體群組標題列：平時純淨只留標題與箭頭；長按浮動操作、長按拖曳可調整群組順序 */}
                        <div
                          data-section-header={section.id}
                          data-section-index={sectionIdx}
                          data-section-name={section.name}
                          data-section-expanded={isExpanded ? 'true' : 'false'}
                          onPointerDown={(e) => {
                            if (isEditingThis) return;
                            beginPointerPress(e, {
                              kind: 'section',
                              id: section.id,
                              name: section.name,
                            });
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openAction(`section:${section.id}`, { x: e.clientX, y: e.clientY });
                          }}
                          className={`relative flex items-center justify-between py-1 px-2 -mx-2 rounded-xl select-none transition ${
                            isOverSection
                              ? 'bg-blue-500/20 ring-2 ring-blue-500'
                              : 'hover:bg-black/[0.04]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isEditingThis ? (
                              <input
                                autoFocus
                                type="text"
                                value={sectionDraftName}
                                onPointerDown={(e) => e.stopPropagation()}
                                onChange={(e) => setSectionDraftName(e.target.value)}
                                onBlur={() => {
                                  const t = sectionDraftName.trim();
                                  if (t && t !== section.name) {
                                    renameFolder(section.id, t);
                                    showToast(`已更名為「${t}」`);
                                  }
                                  setEditingSectionId(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    e.currentTarget.blur();
                                  } else if (e.key === 'Escape') {
                                    setEditingSectionId(null);
                                  }
                                }}
                                className="px-2 py-0.5 text-lg font-bold rounded-lg bg-white border border-blue-500 text-zinc-900 focus:outline-none w-48"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  if (shouldSuppressClick()) {
                                    e.stopPropagation();
                                    return;
                                  }
                                  closeAction();
                                  toggleSectionExpand(section.id);
                                }}
                                title={`${isExpanded ? '點擊收合' : '點擊展開'} · 長按顯示操作或拖曳排序`}
                                className="flex items-center gap-1.5 text-left py-0.5"
                              >
                                <span className="text-xl font-bold tracking-tight text-zinc-950">
                                  {section.name}
                                </span>
                                {isExpanded ? (
                                  <ChevronDown className="w-5 h-5 text-zinc-800 stroke-[2]" />
                                ) : (
                                  <ChevronRight className="w-5 h-5 text-zinc-800 stroke-[2]" />
                                )}
                              </button>
                            )}

                            {isOverSection && (
                              <span className="ml-2 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold shadow-xs">
                                放開移入
                              </span>
                            )}
                          </div>

                          {/* 長按（或右鍵）最上層群組資料夾才浮動出現的操作膠囊（閃避游標） */}
                          {sectionActionsOpen && activeAction && !isEditingThis && (() => {
                            const pos = computeCursorDodgePillStyle(activeAction.anchor, 152, 42);
                            return (
                              <div
                                style={{ left: pos.left, top: pos.top }}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                                className="fixed flex items-center gap-1 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl z-50"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeAction();
                                    ensureSectionExpanded(section.id);
                                    openCreateCaseModal(section.id);
                                  }}
                                  title={`在「${section.name}」下新增空白檔案`}
                                  className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-blue-50 text-blue-600 flex items-center justify-center transition"
                                >
                                  <FilePlus2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeAction();
                                    handleQuickCreateFolder(section.id);
                                  }}
                                  title={`在「${section.name}」下新增空白子資料夾`}
                                  className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-amber-50 text-amber-600 flex items-center justify-center transition"
                                >
                                  <FolderPlus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeAction();
                                    setSectionDraftName(section.name);
                                    setEditingSectionId(section.id);
                                  }}
                                  title="重新命名群組"
                                  className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center transition"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeAction();
                                    handleDeleteFolder(section.id);
                                  }}
                                  title="刪除群組資料夾"
                                  className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })()}
                        </div>

                        {/* 展開該群組內容：格狀模式為一體化卡片／清單模式為 7 欄對齊表格 */}
                        {isExpanded && (subFolders.length > 0 || subProjects.length > 0) && (
                          <div
                            data-section-body={section.id}
                            data-section-name={section.name}
                            className={
                              viewMode === 'list'
                                ? 'space-y-3'
                                : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5'
                            }
                          >
                            {subFolders.length > 0 &&
                              (viewMode === 'list' ? (
                                <div className="flex flex-col rounded-xl bg-white border border-slate-200/90 divide-y divide-slate-100 shadow-xs overflow-hidden">
                                  {subFolders.map((sub, subIdx) => {
                                    const stats = getFolderStats(sub.id);
                                    const { isDragging, isDropInside, dropEdge } =
                                      getFolderDropProps(sub.id);
                                    return (
                                      <FolderCard
                                        key={sub.id}
                                        folder={sub}
                                        parentId={section.id}
                                        orderIndex={subIdx}
                                        viewMode={viewMode}
                                        previewProjects={stats.previewProjects}
                                        customBlocks={customBlocks}
                                        actionsOpen={activeActionKey === `folder:${sub.id}`}
                                        actionAnchor={
                                          activeActionKey === `folder:${sub.id}`
                                            ? activeAction?.anchor
                                            : null
                                        }
                                        isDragging={isDragging}
                                        isDropInside={isDropInside}
                                        dropEdge={dropEdge}
                                        onBeginPointerPress={beginPointerPress}
                                        shouldSuppressClick={shouldSuppressClick}
                                        onOpenActions={(fid, anchor) =>
                                          openAction(`folder:${fid}`, anchor)
                                        }
                                        onCloseActions={closeAction}
                                        onOpen={(fid) => setCurrentFolderId(fid)}
                                        onRename={(fid, name) => {
                                          renameFolder(fid, name);
                                          showToast(`已更名為「${name}」`);
                                        }}
                                        onDelete={handleDeleteFolder}
                                        onOpenMoveMenu={(fid, rect) =>
                                          setMoveMenu({
                                            kind: 'folder',
                                            id: fid,
                                            x: Math.min(rect.left, window.innerWidth - 230),
                                            y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                          })
                                        }
                                      />
                                    );
                                  })}
                                </div>
                              ) : (
                                subFolders.map((sub, subIdx) => {
                                  const stats = getFolderStats(sub.id);
                                  const { isDragging, isDropInside, dropEdge } =
                                    getFolderDropProps(sub.id);
                                  return (
                                    <FolderCard
                                      key={sub.id}
                                      folder={sub}
                                      parentId={section.id}
                                      orderIndex={subIdx}
                                      viewMode={viewMode}
                                      previewProjects={stats.previewProjects}
                                      customBlocks={customBlocks}
                                      actionsOpen={activeActionKey === `folder:${sub.id}`}
                                      actionAnchor={
                                        activeActionKey === `folder:${sub.id}`
                                          ? activeAction?.anchor
                                          : null
                                      }
                                      isDragging={isDragging}
                                      isDropInside={isDropInside}
                                      dropEdge={dropEdge}
                                      onBeginPointerPress={beginPointerPress}
                                      shouldSuppressClick={shouldSuppressClick}
                                      onOpenActions={(fid, anchor) =>
                                        openAction(`folder:${fid}`, anchor)
                                      }
                                      onCloseActions={closeAction}
                                      onOpen={(fid) => setCurrentFolderId(fid)}
                                      onRename={(fid, name) => {
                                        renameFolder(fid, name);
                                        showToast(`已更名為「${name}」`);
                                      }}
                                      onDelete={handleDeleteFolder}
                                      onOpenMoveMenu={(fid, rect) =>
                                        setMoveMenu({
                                          kind: 'folder',
                                          id: fid,
                                          x: Math.min(rect.left, window.innerWidth - 230),
                                          y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                        })
                                      }
                                    />
                                  );
                                })
                              ))}

                            {subProjects.length > 0 &&
                              (viewMode === 'list' ? (
                                <div className="flex flex-col rounded-xl bg-white border border-slate-200/90 divide-y divide-slate-100 shadow-xs overflow-hidden">
                                  {renderListTableHeader()}
                                  {applyListSort(subProjects).map((proj, projIdx) => {
                                    const { isDragging, dropEdge } = getProjectDropProps(proj.id);
                                    return (
                                      <ProjectCard
                                        key={proj.id}
                                        project={proj}
                                        parentId={section.id}
                                        orderIndex={projIdx}
                                        viewMode={viewMode}
                                        customBlocks={customBlocks}
                                        actionsOpen={activeActionKey === `project:${proj.id}`}
                                        actionAnchor={
                                          activeActionKey === `project:${proj.id}`
                                            ? activeAction?.anchor
                                            : null
                                        }
                                        isDragging={isDragging}
                                        isRecentlyDuplicated={recentlyDuplicatedId === proj.id}
                                        dropEdge={dropEdge}
                                        onBeginPointerPress={beginPointerPress}
                                        shouldSuppressClick={shouldSuppressClick}
                                        onOpenActions={(pid, anchor) =>
                                          openAction(`project:${pid}`, anchor)
                                        }
                                        onCloseActions={closeAction}
                                        onOpen={onOpenProject}
                                        onEditCaseInfo={(p) => setEditingCaseProjectId(p.id)}
                                        onMissingLocationNavigate={handleMissingLocationNavigate}
                                        onDuplicate={handleDuplicateProject}
                                        onDelete={handleDeleteProject}
                                        onOpenMoveMenu={(pid, rect) =>
                                          setMoveMenu({
                                            kind: 'project',
                                            id: pid,
                                            x: Math.min(rect.left, window.innerWidth - 230),
                                            y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                          })
                                        }
                                      />
                                    );
                                  })}
                                </div>
                              ) : (
                                subProjects.map((proj, projIdx) => {
                                  const { isDragging, dropEdge } = getProjectDropProps(proj.id);
                                  return (
                                    <ProjectCard
                                      key={proj.id}
                                      project={proj}
                                      parentId={section.id}
                                      orderIndex={projIdx}
                                      viewMode={viewMode}
                                      customBlocks={customBlocks}
                                      actionsOpen={activeActionKey === `project:${proj.id}`}
                                      actionAnchor={
                                        activeActionKey === `project:${proj.id}`
                                          ? activeAction?.anchor
                                          : null
                                      }
                                      isDragging={isDragging}
                                      isRecentlyDuplicated={recentlyDuplicatedId === proj.id}
                                      dropEdge={dropEdge}
                                      onBeginPointerPress={beginPointerPress}
                                      shouldSuppressClick={shouldSuppressClick}
                                      onOpenActions={(pid, anchor) =>
                                        openAction(`project:${pid}`, anchor)
                                      }
                                      onCloseActions={closeAction}
                                      onOpen={onOpenProject}
                                      onEditCaseInfo={(p) => setEditingCaseProjectId(p.id)}
                                      onMissingLocationNavigate={handleMissingLocationNavigate}
                                      onDuplicate={handleDuplicateProject}
                                      onDelete={handleDeleteProject}
                                      onOpenMoveMenu={(pid, rect) =>
                                        setMoveMenu({
                                          kind: 'project',
                                          id: pid,
                                          x: Math.min(rect.left, window.innerWidth - 230),
                                          y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                        })
                                      }
                                    />
                                  );
                                })
                              ))}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              </>
            )}

            {/* ============ 視圖 B：進入子資料夾內 或 全域搜尋模式 ============ */}
            {!isRootView && (
              <>
                {visibleFolders.length === 0 && visibleProjects.length === 0 ? (
                  isSearching ? (
                    <div className="mt-16 text-center text-xs text-zinc-500">
                      找不到符合關鍵字的資料夾或檔案
                    </div>
                  ) : null
                ) : (
                  <div
                    className={
                      viewMode === 'list'
                        ? 'space-y-3'
                        : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5'
                    }
                  >
                    {visibleFolders.length > 0 &&
                      (viewMode === 'list' ? (
                        <div className="flex flex-col rounded-xl bg-white border border-slate-200/90 divide-y divide-slate-100 shadow-xs overflow-hidden">
                          {visibleFolders.map((folder, folderIdx) => {
                            const stats = getFolderStats(folder.id);
                            const { isDragging, isDropInside, dropEdge } = getFolderDropProps(
                              folder.id
                            );
                            return (
                              <FolderCard
                                key={folder.id}
                                folder={folder}
                                parentId={isSearching ? folder.parentId : currentFolderId}
                                orderIndex={folderIdx}
                                viewMode={viewMode}
                                previewProjects={stats.previewProjects}
                                customBlocks={customBlocks}
                                pathHint={
                                  isSearching ? getFolderPathText(folder.parentId) : undefined
                                }
                                actionsOpen={activeActionKey === `folder:${folder.id}`}
                                actionAnchor={
                                  activeActionKey === `folder:${folder.id}`
                                    ? activeAction?.anchor
                                    : null
                                }
                                isDragging={isDragging}
                                isDropInside={isDropInside}
                                dropEdge={dropEdge}
                                onBeginPointerPress={beginPointerPress}
                                shouldSuppressClick={shouldSuppressClick}
                                onOpenActions={(fid, anchor) => openAction(`folder:${fid}`, anchor)}
                                onCloseActions={closeAction}
                                onOpen={(fid) => {
                                  setSearchQuery('');
                                  setCurrentFolderId(fid);
                                }}
                                onRename={(fid, name) => {
                                  renameFolder(fid, name);
                                  showToast(`已更名為「${name}」`);
                                }}
                                onDelete={handleDeleteFolder}
                                onOpenMoveMenu={(fid, rect) =>
                                  setMoveMenu({
                                    kind: 'folder',
                                    id: fid,
                                    x: Math.min(rect.left, window.innerWidth - 230),
                                    y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                  })
                                }
                              />
                            );
                          })}
                        </div>
                      ) : (
                        visibleFolders.map((folder, folderIdx) => {
                          const stats = getFolderStats(folder.id);
                          const { isDragging, isDropInside, dropEdge } = getFolderDropProps(
                            folder.id
                          );
                          return (
                            <FolderCard
                              key={folder.id}
                              folder={folder}
                              parentId={isSearching ? folder.parentId : currentFolderId}
                              orderIndex={folderIdx}
                              viewMode={viewMode}
                              previewProjects={stats.previewProjects}
                              customBlocks={customBlocks}
                              pathHint={
                                isSearching ? getFolderPathText(folder.parentId) : undefined
                              }
                              actionsOpen={activeActionKey === `folder:${folder.id}`}
                              actionAnchor={
                                activeActionKey === `folder:${folder.id}`
                                  ? activeAction?.anchor
                                  : null
                              }
                              isDragging={isDragging}
                              isDropInside={isDropInside}
                              dropEdge={dropEdge}
                              onBeginPointerPress={beginPointerPress}
                              shouldSuppressClick={shouldSuppressClick}
                              onOpenActions={(fid, anchor) => openAction(`folder:${fid}`, anchor)}
                              onCloseActions={closeAction}
                              onOpen={(fid) => {
                                setSearchQuery('');
                                setCurrentFolderId(fid);
                              }}
                              onRename={(fid, name) => {
                                renameFolder(fid, name);
                                showToast(`已更名為「${name}」`);
                              }}
                              onDelete={handleDeleteFolder}
                              onOpenMoveMenu={(fid, rect) =>
                                setMoveMenu({
                                  kind: 'folder',
                                  id: fid,
                                  x: Math.min(rect.left, window.innerWidth - 230),
                                  y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                })
                              }
                            />
                          );
                        })
                      ))}

                    {visibleProjects.length > 0 &&
                      (viewMode === 'list' ? (
                        <div className="flex flex-col rounded-xl bg-white border border-slate-200/90 divide-y divide-slate-100 shadow-xs overflow-hidden">
                          {renderListTableHeader()}
                          {applyListSort(visibleProjects).map((proj, projIdx) => {
                            const { isDragging, dropEdge } = getProjectDropProps(proj.id);
                            return (
                              <ProjectCard
                                key={proj.id}
                                project={proj}
                                parentId={isSearching ? proj.folderId ?? null : currentFolderId}
                                orderIndex={projIdx}
                                viewMode={viewMode}
                                customBlocks={customBlocks}
                                pathHint={isSearching ? getFolderPathText(proj.folderId) : undefined}
                                actionsOpen={activeActionKey === `project:${proj.id}`}
                                actionAnchor={
                                  activeActionKey === `project:${proj.id}`
                                    ? activeAction?.anchor
                                    : null
                                }
                                isDragging={isDragging}
                                isRecentlyDuplicated={recentlyDuplicatedId === proj.id}
                                dropEdge={dropEdge}
                                onBeginPointerPress={beginPointerPress}
                                shouldSuppressClick={shouldSuppressClick}
                                onOpenActions={(pid, anchor) => openAction(`project:${pid}`, anchor)}
                                onCloseActions={closeAction}
                                onOpen={onOpenProject}
                                onEditCaseInfo={(p) => setEditingCaseProjectId(p.id)}
                                onMissingLocationNavigate={handleMissingLocationNavigate}
                                onDuplicate={handleDuplicateProject}
                                onDelete={handleDeleteProject}
                                onOpenMoveMenu={(pid, rect) =>
                                  setMoveMenu({
                                    kind: 'project',
                                    id: pid,
                                    x: Math.min(rect.left, window.innerWidth - 230),
                                    y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                  })
                                }
                              />
                            );
                          })}
                        </div>
                      ) : (
                        visibleProjects.map((proj, projIdx) => {
                          const { isDragging, dropEdge } = getProjectDropProps(proj.id);
                          return (
                            <ProjectCard
                              key={proj.id}
                              project={proj}
                              parentId={isSearching ? proj.folderId ?? null : currentFolderId}
                              orderIndex={projIdx}
                              viewMode={viewMode}
                              customBlocks={customBlocks}
                              pathHint={isSearching ? getFolderPathText(proj.folderId) : undefined}
                              actionsOpen={activeActionKey === `project:${proj.id}`}
                              actionAnchor={
                                activeActionKey === `project:${proj.id}`
                                  ? activeAction?.anchor
                                  : null
                              }
                              isDragging={isDragging}
                              isRecentlyDuplicated={recentlyDuplicatedId === proj.id}
                              dropEdge={dropEdge}
                              onBeginPointerPress={beginPointerPress}
                              shouldSuppressClick={shouldSuppressClick}
                              onOpenActions={(pid, anchor) => openAction(`project:${pid}`, anchor)}
                              onCloseActions={closeAction}
                              onOpen={onOpenProject}
                              onEditCaseInfo={(p) => setEditingCaseProjectId(p.id)}
                              onMissingLocationNavigate={handleMissingLocationNavigate}
                              onDuplicate={handleDuplicateProject}
                              onDelete={handleDeleteProject}
                              onOpenMoveMenu={(pid, rect) =>
                                setMoveMenu({
                                  kind: 'project',
                                  id: pid,
                                  x: Math.min(rect.left, window.innerWidth - 230),
                                  y: Math.min(rect.bottom + 6, window.innerHeight - 260),
                                })
                              }
                            />
                          );
                        })
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* 拖曳中的浮動預覽卡片（跟隨游標／手指，60fps transform 定位） */}
      {activeDrag && (
        <div
          ref={ghostRef}
          className="fixed top-0 left-0 z-[80] pointer-events-none will-change-transform flex flex-col items-center gap-1.5"
        >
          {viewMode === 'list' || activeDrag.kind === 'section' ? (
            <div className="max-w-[240px] px-3.5 py-2 rounded-xl bg-white/96 backdrop-blur-md border border-blue-500/40 shadow-2xl shadow-black/25 flex items-center gap-2 rotate-[1deg]">
              {activeDrag.kind === 'project' ? (
                <FileText className="w-4 h-4 text-blue-600 shrink-0" />
              ) : (
                <Folder className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <span className="text-xs font-bold text-zinc-900 truncate">{activeDrag.name}</span>
            </div>
          ) : (
            <div className="w-36 rounded-xl bg-white/96 backdrop-blur-md border border-blue-500/40 shadow-2xl shadow-black/25 p-1.5 rotate-[1.5deg]">
              {activeDrag.previewSvg ? (
                <div
                  className="aspect-[4/3] w-full rounded-lg bg-[#f3f4f6] overflow-hidden"
                  dangerouslySetInnerHTML={{ __html: activeDrag.previewSvg }}
                />
              ) : (
                <div className="aspect-[4/3] w-full rounded-lg bg-[#e7e9ec] flex items-center justify-center">
                  <Folder className="w-9 h-9 text-zinc-500 stroke-[1.5]" />
                </div>
              )}
              <div className="mt-1 px-1 text-[11.5px] font-bold text-zinc-900 truncate text-center">
                {activeDrag.name}
              </div>
            </div>
          )}

          <span
            className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold shadow-md whitespace-nowrap ${
              dropTarget ? 'bg-blue-600 text-white' : 'bg-zinc-900/85 text-white'
            }`}
          >
            {ghostBadgeText}
          </span>
        </div>
      )}

      {/* 階層式「移動至資料夾」淺色毛玻璃彈出選單 */}
      {moveMenu && (
        <div
          style={{ left: moveMenu.x, top: moveMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-56 max-h-64 overflow-y-auto bg-white/95 backdrop-blur-md border border-black/10 rounded-2xl shadow-2xl py-1.5 text-xs text-zinc-800 no-scrollbar"
        >
          <div className="px-3 py-1 text-[10px] font-bold text-zinc-400 border-b border-zinc-100 mb-1">
            移動至目標資料夾
          </div>
          <button
            type="button"
            onClick={() => {
              if (moveMenu.kind === 'project') {
                moveProjectToFolder(moveMenu.id, null);
                showToast('已移至最外層');
              } else {
                const ok = moveFolder(moveMenu.id, null);
                if (ok) showToast('已移至最外層群組');
              }
              setMoveMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-zinc-100 flex items-center gap-1.5 text-zinc-700 font-medium"
          >
            <Home className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>專案總覽（最外層）</span>
          </button>

          {folderTree.map((item) => {
            const disabled = moveMenu.kind === 'folder' && item.folder.id === moveMenu.id;
            return (
              <button
                key={item.folder.id}
                type="button"
                disabled={disabled}
                style={{ paddingLeft: `${12 + item.depth * 14}px` }}
                onClick={() => {
                  if (moveMenu.kind === 'project') {
                    moveProjectToFolder(moveMenu.id, item.folder.id);
                    showToast(`已移至「${item.pathLabel}」`);
                  } else {
                    const ok = moveFolder(moveMenu.id, item.folder.id);
                    if (ok) showToast(`已移至「${item.pathLabel}」`);
                    else showToast('無法將資料夾移入自身或子資料夾內');
                  }
                  setMoveMenu(null);
                }}
                className="w-full text-left pr-3 py-1.5 hover:bg-zinc-100 disabled:opacity-35 flex items-center gap-1.5 text-zinc-700 truncate"
              >
                <Folder className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span className="truncate">{item.folder.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 自製刪除確認視窗（避免原生 window.confirm 被嵌入式瀏覽器阻擋） */}
      {deleteConfirm && (
        <div
          className="fixed inset-0 z-[60] bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteConfirm(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white/98 backdrop-blur-md border border-black/10 shadow-2xl p-5 text-zinc-800">
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-8 h-8 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-zinc-900">
                {deleteConfirm.kind === 'folder' ? '確定刪除資料夾？' : '確定要刪除此專案嗎？'}
              </h3>
            </div>

            <p className="text-xs text-zinc-600 leading-relaxed mb-4">
              {deleteConfirm.kind === 'project' ? (
                <>
                  即將永久刪除「<strong className="text-zinc-900">{deleteConfirm.name}</strong>」，刪除後無法復原。
                </>
              ) : (deleteConfirm.subFolderCount || 0) > 0 || (deleteConfirm.projectCount || 0) > 0 ? (
                <>
                  資料夾「<strong className="text-zinc-900">{deleteConfirm.name}</strong>」內尚有{' '}
                  <strong>{deleteConfirm.subFolderCount || 0}</strong> 個子資料夾與{' '}
                  <strong>{deleteConfirm.projectCount || 0}</strong> 份檔案，請選擇刪除方式：
                </>
              ) : (
                <>
                  即將刪除空白資料夾「<strong className="text-zinc-900">{deleteConfirm.name}</strong>」。
                </>
              )}
            </p>

            {deleteConfirm.kind === 'folder' &&
            ((deleteConfirm.subFolderCount || 0) > 0 || (deleteConfirm.projectCount || 0) > 0) ? (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    deleteFolder(deleteConfirm.id, false);
                    showToast(`已刪除資料夾「${deleteConfirm.name}」，內部檔案已移回上一層`);
                    setDeleteConfirm(null);
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition"
                >
                  僅刪除資料夾（檔案保留並移回上一層）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteFolder(deleteConfirm.id, true);
                    showToast(`已刪除「${deleteConfirm.name}」及內部所有檔案`);
                    setDeleteConfirm(null);
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition"
                >
                  連同內部子資料夾與檔案全部刪除
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="w-full py-1.5 px-3 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-600 text-xs font-medium transition"
                >
                  取消
                </button>
              </div>
            ) : (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="px-3.5 py-1.5 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (deleteConfirm.kind === 'project') {
                      deleteProject(deleteConfirm.id);
                      showToast(`已刪除檔案「${deleteConfirm.name}」`);
                    } else {
                      deleteFolder(deleteConfirm.id, true);
                      showToast(`已刪除資料夾「${deleteConfirm.name}」`);
                    }
                    setDeleteConfirm(null);
                  }}
                  className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition"
                >
                  確定刪除
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 點擊右下角紅色「＋」展開後的極淡遮罩 */}
      {fabOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/15 backdrop-blur-[1px]"
          onClick={() => setFabOpen(false)}
        />
      )}

      {/* 右下角紅色圓形懸浮按鈕（FAB）與精簡雙項白底浮動卡片選單 */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-3">
        {fabOpen && (
          <div
            role="menu"
            aria-label="新增項目選單"
            className="w-56 rounded-2xl bg-white/98 backdrop-blur-md border border-slate-200/90 shadow-[0_14px_38px_-10px_rgba(15,23,42,0.22)] p-1.5 overflow-hidden"
          >
            <div className="px-3 pt-1.5 pb-1 text-[10.5px] font-medium text-slate-400 truncate border-b border-slate-100 mb-1">
              新增至：{smartCreateTargetLabel}
            </div>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFabOpen(false);
                openCreateCaseModal(smartCreateTargetFolderId);
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-red-50/70 active:bg-red-50 text-left transition"
            >
              <FilePlus2 className="w-5 h-5 text-red-600 shrink-0 stroke-[2]" />
              <span className="text-[14.5px] font-bold text-slate-900">新增竣工圖</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFabOpen(false);
                handleQuickCreateFolder(smartCreateTargetFolderId);
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-amber-50/80 active:bg-amber-50 text-left transition"
            >
              <FolderPlus className="w-5 h-5 text-amber-500 shrink-0 stroke-[2]" />
              <span className="text-[14.5px] font-bold text-slate-900">新增資料夾</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setFabOpen((o) => !o)}
          data-tooltip={fabOpen ? '收合選單' : '新增竣工圖 / 資料夾'}
          data-tooltip-pos="left"
          aria-expanded={fabOpen}
          aria-label={fabOpen ? '關閉新增選單' : '開啟新增選單'}
          className={`w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 active:scale-95 text-white shadow-xl shadow-red-600/30 flex items-center justify-center transition-all duration-200 ${
            fabOpen ? 'rotate-45' : ''
          }`}
        >
          <Plus className="w-6 h-6 stroke-[2.4]" />
        </button>
      </div>

      {/* 隱藏 .giso 匯入選擇器 */}
      <input
        ref={importInputRef}
        type="file"
        accept=".giso,application/json"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            const targetFolder = smartCreateTargetFolderId;
            void importGisoFiles(Array.from(files), targetFolder).then((count) => {
              if (count > 0) {
                if (currentFolderId === null) {
                  ensureSectionExpanded(targetFolder ?? DRAFT_SECTION_KEY);
                }
                showToast(`已匯入 ${count} 份 .giso 檔案至「${smartCreateTargetLabel}」`);
              } else {
                showToast('未偵測到有效的 .giso 檔案');
              }
            });
          }
          e.target.value = '';
        }}
      />

      <FullBackupModal
        open={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        onRestored={() => setViewModeState(loadViewMode())}
      />

      {/* 首頁「新增竣工圖」案件基本資料表單（填完後返回專案總覽並展開目標區） */}
      <CaseBasicInfoModal
        open={Boolean(createCaseModal)}
        mode="create"
        initialValue={createCaseModal?.initialInfo ?? editingCaseInitialValue}
        onClose={() => setCreateCaseModal(null)}
        onSkipCreate={() => {
          const folderId = createCaseModal?.targetFolderId ?? smartCreateTargetFolderId;
          setCreateCaseModal(null);
          if (currentFolderId === null) {
            ensureSectionExpanded(folderId ?? DRAFT_SECTION_KEY);
          }
          onCreateBlankProject(folderId);
        }}
        onSubmit={(nextInfo) => {
          const folderId = createCaseModal?.targetFolderId ?? smartCreateTargetFolderId;
          setCreateCaseModal(null);
          if (currentFolderId === null) {
            ensureSectionExpanded(folderId ?? DRAFT_SECTION_KEY);
          }
          onCreateBlankProject(folderId, nextInfo);
        }}
      />

      {/* 首頁圖檔卡片長按／右鍵「案件基本資料」直接編輯（即時自動儲存） */}
      <CaseBasicInfoModal
        open={Boolean(editingCaseProject)}
        mode="edit"
        initialValue={editingCaseInitialValue}
        manualOverrideCount={countFrameManualOverrides(
          editingCaseProject?.payload.outputConfig?.frameManualOverrides
        )}
        onClose={() => setEditingCaseProjectId(null)}
        onAutoSave={(nextInfo) => {
          if (!editingCaseProject) return;
          updateProjectCaseInfo(editingCaseProject.id, nextInfo);
        }}
      />
    </div>
  );
}

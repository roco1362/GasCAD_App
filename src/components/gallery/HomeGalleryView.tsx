import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileUp,
  Folder,
  FolderPlus,
  Home,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useUiStore } from '../../store/useUiStore';
import type { GallerySort, ProjectFolder, SavedProject } from '../../types/project';
import {
  FolderCard,
  GALLERY_DRAG_FOLDER_MIME,
  GALLERY_DRAG_PROJECT_MIME,
} from './FolderCard';
import { ProjectCard } from './ProjectCard';

const EXPANDED_SECTIONS_KEY = 'giso_expanded_sections_v1';

interface HomeGalleryViewProps {
  onOpenProject: (project: SavedProject) => void;
  onCreateBlankProject: (targetFolderId?: string | null) => void;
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

function loadExpandedIds(): string[] | null {
  try {
    const raw = localStorage.getItem(EXPANDED_SECTIONS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : null;
  } catch {
    return null;
  }
}

function saveExpandedIds(ids: string[]) {
  try {
    localStorage.setItem(EXPANDED_SECTIONS_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

/**
 * Concepts App iOS 風格啟始畫面：
 * - 柔和淺銀灰背景 (#d1d3d6) + 毛玻璃浮動頂部膠囊
 * - 根目錄：上方獨立圖檔 + 下方可折疊大分類群組（如 111 >、112 >、115 ⌄），展開顯示左大右二小三格拼貼子資料夾與圖檔
 * - 進入子資料夾：支援無限多層巢狀資料夾與乾淨留白空資料夾
 * - 右下角純白圓形「＋」按鈕展開：新增檔案、新增資料夾、匯入 .giso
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
  const deleteFolder = useProjectStore((s) => s.deleteFolder);
  const renameProject = useProjectStore((s) => s.renameProject);
  const moveProjectToFolder = useProjectStore((s) => s.moveProjectToFolder);
  const duplicateProject = useProjectStore((s) => s.duplicateProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const importGisoFiles = useProjectStore((s) => s.importGisoFiles);
  const getBreadcrumbPath = useProjectStore((s) => s.getBreadcrumbPath);
  const getFolderPathText = useProjectStore((s) => s.getFolderPathText);
  const getFlattenedFolderTree = useProjectStore((s) => s.getFlattenedFolderTree);
  const getChildFolders = useProjectStore((s) => s.getChildFolders);
  const getFolderStats = useProjectStore((s) => s.getFolderStats);
  const getVisibleProjects = useProjectStore((s) => s.getVisibleProjects);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const showToast = useUiStore((s) => s.showToast);

  const [isExternalDragOver, setIsExternalDragOver] = useState(false);
  const [dragOverTargetId, setDragOverTargetId] = useState<string | '__ROOT__' | null>(null);
  const [fabOpen, setFabOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [moveMenu, setMoveMenu] = useState<MoveMenuState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null);
  const [activeActionKey, setActiveActionKey] = useState<string | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionDraftName, setSectionDraftName] = useState('');
  const [expandedIds, setExpandedIds] = useState<string[]>(() => loadExpandedIds() ?? []);

  const importInputRef = useRef<HTMLInputElement>(null);
  const sectionPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sectionLongPressFiredRef = useRef(false);

  const clearSectionLongPress = () => {
    if (sectionPressTimerRef.current) {
      clearTimeout(sectionPressTimerRef.current);
      sectionPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!activeActionKey) return;
    const onOutside = () => setActiveActionKey(null);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveActionKey(null);
    };
    window.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [activeActionKey]);
  const isSearching = searchQuery.trim() !== '';

  const breadcrumb = useMemo(
    () => getBreadcrumbPath(currentFolderId),
    [getBreadcrumbPath, currentFolderId, folders]
  );

  // 根目錄的頂層資料夾（作為可折疊群組區塊顯示，如 111 >、115 ⌄）
  const rootSections = useMemo(() => {
    const list = folders.filter((f) => f.parentId === null);
    const copy = [...list];
    if (sort === 'name_asc') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
    } else {
      copy.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }
    return copy;
  }, [folders, sort]);

  // 若初次開啟尚未設定展開狀態，預設展開最後一個頂層群組（跟截圖中 115 ⌄ 一樣）
  useEffect(() => {
    if (rootSections.length > 0 && loadExpandedIds() === null && expandedIds.length === 0) {
      const initial = [rootSections[rootSections.length - 1].id];
      setExpandedIds(initial);
      saveExpandedIds(initial);
    }
  }, [rootSections, expandedIds.length]);

  const toggleSectionExpand = (sectionId: string) => {
    setExpandedIds((prev) => {
      const next = prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : [...prev, sectionId];
      saveExpandedIds(next);
      return next;
    });
  };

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
    const subFolders = folders
      .filter((f) => f.parentId === folderId)
      .sort((a, b) =>
        sort === 'name_asc'
          ? a.name.localeCompare(b.name, 'zh-Hant', { numeric: true })
          : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
    const subProjects = projects
      .filter((p) => (p.folderId ?? null) === folderId)
      .sort((a, b) =>
        sort === 'name_asc'
          ? a.name.localeCompare(b.name, 'zh-Hant', { numeric: true })
          : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
    return { subFolders, subProjects };
  };

  const handleQuickCreateFolder = (parentId: string | null = currentFolderId) => {
    const created = createFolder(undefined, parentId);
    // 若在根目錄新增頂層群組，自動展開它；若在群組內新增子資料夾，確保母群組展開
    if (parentId === null) {
      setExpandedIds((prev) => {
        const next = Array.from(new Set([...prev, created.id]));
        saveExpandedIds(next);
        return next;
      });
    } else if (currentFolderId === null) {
      setExpandedIds((prev) => {
        const next = Array.from(new Set([...prev, parentId]));
        saveExpandedIds(next);
        return next;
      });
    }
    showToast(`已建立空白資料夾「${created.name}」`);
  };

  const handleDropToTargetFolder = (e: React.DragEvent, targetFolderId: string | null) => {
    const projId = e.dataTransfer.getData(GALLERY_DRAG_PROJECT_MIME);
    const draggedFolderId = e.dataTransfer.getData(GALLERY_DRAG_FOLDER_MIME);
    setDragOverTargetId(null);

    if (projId) {
      e.preventDefault();
      e.stopPropagation();
      moveProjectToFolder(projId, targetFolderId);
      showToast(`已移至「${getFolderPathText(targetFolderId)}」`);
      return true;
    }
    if (draggedFolderId) {
      e.preventDefault();
      e.stopPropagation();
      const ok = moveFolder(draggedFolderId, targetFolderId);
      if (ok) {
        showToast(`已移至「${getFolderPathText(targetFolderId)}」`);
      } else {
        showToast('無法將資料夾移入自身或子資料夾內');
      }
      return true;
    }
    return false;
  };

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

  return (
    <div
      id="home-gallery-view"
      className="fixed inset-0 z-40 bg-[#d1d3d6] text-zinc-900 flex flex-col overflow-hidden no-print"
    >
      {/* 頂部 Concepts 風格毛玻璃浮動列 */}
      <header className="shrink-0 px-4 sm:px-7 pt-4 pb-2.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          {/* 左側：根目錄顯示圖庫標題；進入資料夾時合併為單一列完整路徑（含返回鍵） */}
          <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
            {currentFolderId && !isSearching ? (
              <nav aria-label="資料夾路徑" className="flex items-center gap-1 min-w-0 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(parentFolderId)}
                  title="返回上一層"
                  aria-label="返回上一層"
                  onDragOver={(e) => {
                    if (
                      e.dataTransfer.types.includes(GALLERY_DRAG_PROJECT_MIME) ||
                      e.dataTransfer.types.includes(GALLERY_DRAG_FOLDER_MIME)
                    ) {
                      e.preventDefault();
                      setDragOverTargetId(parentFolderId ?? '__ROOT__');
                    }
                  }}
                  onDragLeave={() => setDragOverTargetId(null)}
                  onDrop={(e) => handleDropToTargetFolder(e, parentFolderId)}
                  className={`w-8 h-8 shrink-0 rounded-full bg-white/85 hover:bg-white backdrop-blur-md border shadow-xs flex items-center justify-center text-zinc-800 transition ${
                    dragOverTargetId === (parentFolderId ?? '__ROOT__')
                      ? 'border-blue-500 ring-2 ring-blue-300'
                      : 'border-black/5'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setCurrentFolderId(null)}
                  onDragOver={(e) => {
                    if (
                      e.dataTransfer.types.includes(GALLERY_DRAG_PROJECT_MIME) ||
                      e.dataTransfer.types.includes(GALLERY_DRAG_FOLDER_MIME)
                    ) {
                      e.preventDefault();
                      setDragOverTargetId('__ROOT__');
                    }
                  }}
                  onDragLeave={() => setDragOverTargetId(null)}
                  onDrop={(e) => handleDropToTargetFolder(e, null)}
                  className={`px-2 py-1 rounded-full text-xs font-medium text-zinc-700 hover:bg-white/75 flex items-center gap-1 shrink-0 transition ${
                    dragOverTargetId === '__ROOT__' ? 'bg-blue-600 text-white' : ''
                  }`}
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>所有圖庫</span>
                </button>

                {breadcrumb.slice(0, -1).map((f) => (
                  <Fragment key={f.id}>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <button
                      type="button"
                      onClick={() => setCurrentFolderId(f.id)}
                      onDragOver={(e) => {
                        if (
                          e.dataTransfer.types.includes(GALLERY_DRAG_PROJECT_MIME) ||
                          e.dataTransfer.types.includes(GALLERY_DRAG_FOLDER_MIME)
                        ) {
                          e.preventDefault();
                          setDragOverTargetId(f.id);
                        }
                      }}
                      onDragLeave={() => setDragOverTargetId(null)}
                      onDrop={(e) => handleDropToTargetFolder(e, f.id)}
                      className={`px-2 py-1 rounded-full text-xs font-medium text-zinc-700 hover:bg-white/75 max-w-[140px] truncate transition ${
                        dragOverTargetId === f.id ? 'bg-blue-600 text-white' : ''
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
                        sectionLongPressFiredRef.current = false;
                        clearSectionLongPress();
                        sectionPressTimerRef.current = setTimeout(() => {
                          sectionLongPressFiredRef.current = true;
                          setActiveActionKey(`header:${activeFolder.id}`);
                        }, 420);
                      }}
                      onPointerUp={() => clearSectionLongPress()}
                      onPointerCancel={() => clearSectionLongPress()}
                      onPointerLeave={() => clearSectionLongPress()}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        clearSectionLongPress();
                        setActiveActionKey(`header:${activeFolder.id}`);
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
                        editingSectionId !== activeFolder.id && (
                          <div
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl z-30"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setActiveActionKey(null);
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
                                setActiveActionKey(null);
                                handleDeleteFolder(activeFolder.id);
                              }}
                              title="刪除目前資料夾"
                              className="w-7 h-7 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                    </div>
                  </>
                )}
              </nav>
            ) : (
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-full bg-white/85 backdrop-blur-md border border-black/5 shadow-xs flex items-center justify-center">
                  <span className="w-5 h-5 rounded-md bg-red-600 text-white text-[11px] font-bold flex items-center justify-center">
                    瓦
                  </span>
                </div>
                <span className="text-[15px] font-bold tracking-tight text-zinc-900">
                  欣中瓦斯圖庫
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
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as GallerySort)}
                  aria-label="排序方式"
                  className="bg-transparent pl-2.5 pr-1 text-xs font-semibold text-zinc-700 focus:outline-none cursor-pointer"
                >
                  <option value="updated_desc">最新修改</option>
                  <option value="name_asc">依名稱</option>
                </select>
                <div className="w-px h-4 bg-zinc-300/80 mx-0.5" />
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  title="搜尋"
                  className="w-8 h-8 rounded-full hover:bg-white text-zinc-700 flex items-center justify-center transition"
                >
                  <Search className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 主捲動內容區 */}
      <div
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
            void importGisoFiles(Array.from(e.dataTransfer.files), currentFolderId).then((count) => {
              if (count > 0) showToast(`已匯入 ${count} 份 .giso 檔案`);
            });
          } else {
            setIsExternalDragOver(false);
          }
        }}
        className={`flex-1 overflow-y-auto px-4 sm:px-7 pt-2 pb-28 no-scrollbar transition-colors ${
          isExternalDragOver ? 'bg-blue-200/50 ring-2 ring-inset ring-blue-500' : ''
        }`}
      >
        <div className="max-w-5xl mx-auto space-y-6">
          {/* ============ 視圖 A：根目錄（Concepts 風格：上方獨立圖檔 + 下方可折疊群組如 111 >、115 ⌄） ============ */}
          {isRootView && (
            <>
              {/* 頂端獨立圖檔（未放入資料夾的檔案，類似截圖最上方的「畫作」） */}
              {visibleProjects.length > 0 && (
                <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                  {visibleProjects.map((proj) => (
                    <ProjectCard
                      key={proj.id}
                      project={proj}
                      customBlocks={customBlocks}
                      actionsOpen={activeActionKey === `project:${proj.id}`}
                      onOpenActions={(pid) => setActiveActionKey(`project:${pid}`)}
                      onCloseActions={() => setActiveActionKey(null)}
                      onOpen={onOpenProject}
                      onRename={(id, name) => {
                        renameProject(id, name);
                        showToast(`已更名為「${name}」`);
                      }}
                      onDuplicate={(id) => {
                        duplicateProject(id);
                        showToast('已建立副本');
                      }}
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
                  ))}
                </section>
              )}

              {/* 可展開／收合的頂層資料夾群組（如 111 >、112 >、115 ⌄） */}
              <div className="space-y-4">
                {rootSections.map((section) => {
                  const isExpanded = expandedIds.includes(section.id);
                  const isOver = dragOverTargetId === section.id;
                  const { subFolders, subProjects } = getDirectChildrenOfFolder(section.id);
                  const isEditingThis = editingSectionId === section.id;
                  const sectionActionsOpen = activeActionKey === `section:${section.id}`;

                  return (
                    <section key={section.id} className="space-y-3">
                      {/* 粗體群組標題列：平時純淨只留標題與箭頭，長按（或右鍵）才浮動出現子資料夾/改名/刪除膠囊 */}
                      <div
                        onDragOver={(e) => {
                          if (
                            e.dataTransfer.types.includes(GALLERY_DRAG_PROJECT_MIME) ||
                            e.dataTransfer.types.includes(GALLERY_DRAG_FOLDER_MIME)
                          ) {
                            e.preventDefault();
                            setDragOverTargetId(section.id);
                          }
                        }}
                        onDragLeave={() => setDragOverTargetId(null)}
                        onDrop={(e) => handleDropToTargetFolder(e, section.id)}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || isEditingThis) return;
                          sectionLongPressFiredRef.current = false;
                          clearSectionLongPress();
                          sectionPressTimerRef.current = setTimeout(() => {
                            sectionLongPressFiredRef.current = true;
                            setActiveActionKey(`section:${section.id}`);
                          }, 420);
                        }}
                        onPointerUp={() => clearSectionLongPress()}
                        onPointerCancel={() => clearSectionLongPress()}
                        onPointerLeave={() => clearSectionLongPress()}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          clearSectionLongPress();
                          setActiveActionKey(`section:${section.id}`);
                        }}
                        className={`relative flex items-center justify-between py-1 px-1.5 -mx-1.5 rounded-xl transition ${
                          isOver ? 'bg-blue-500/20 ring-2 ring-blue-500' : 'hover:bg-black/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isEditingThis ? (
                            <input
                              autoFocus
                              type="text"
                              value={sectionDraftName}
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
                                if (sectionLongPressFiredRef.current) {
                                  e.stopPropagation();
                                  sectionLongPressFiredRef.current = false;
                                  return;
                                }
                                setActiveActionKey(null);
                                toggleSectionExpand(section.id);
                              }}
                              title={`${isExpanded ? '點擊收合' : '點擊展開'} · 長按顯示操作選單`}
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
                        </div>

                        {/* 長按（或右鍵）最上層群組資料夾才浮動出現的操作膠囊 */}
                        {sectionActionsOpen && !isEditingThis && (
                          <div
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 p-1 rounded-full bg-white/96 backdrop-blur-md border border-black/10 shadow-xl z-20"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setActiveActionKey(null);
                                onCreateBlankProject(section.id);
                                setExpandedIds((prev) => {
                                  const next = Array.from(new Set([...prev, section.id]));
                                  saveExpandedIds(next);
                                  return next;
                                });
                              }}
                              title={`在「${section.name}」下新增空白檔案`}
                              className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-blue-50 text-blue-600 flex items-center justify-center transition"
                            >
                              <FilePlus2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveActionKey(null);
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
                                setActiveActionKey(null);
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
                                setActiveActionKey(null);
                                handleDeleteFolder(section.id);
                              }}
                              title="刪除群組資料夾"
                              className="w-8 h-8 rounded-full bg-zinc-50 hover:bg-rose-500 hover:text-white text-zinc-700 flex items-center justify-center transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 展開該群組內容：左大右二小三格拼貼子資料夾 + 圖檔卡片 */}
                      {isExpanded && (subFolders.length > 0 || subProjects.length > 0) && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                          {subFolders.map((sub) => {
                            const stats = getFolderStats(sub.id);
                            return (
                              <FolderCard
                                key={sub.id}
                                folder={sub}
                                previewProjects={stats.previewProjects}
                                customBlocks={customBlocks}
                                actionsOpen={activeActionKey === `folder:${sub.id}`}
                                onOpenActions={(fid) => setActiveActionKey(`folder:${fid}`)}
                                onCloseActions={() => setActiveActionKey(null)}
                                onOpen={(fid) => setCurrentFolderId(fid)}
                                onRename={(fid, name) => {
                                  renameFolder(fid, name);
                                  showToast(`已更名為「${name}」`);
                                }}
                                onDelete={handleDeleteFolder}
                                onDropProject={(projId, targetFid) => {
                                  moveProjectToFolder(projId, targetFid);
                                  showToast(`已移入「${sub.name}」`);
                                }}
                                onDropFolder={(draggedFid, targetFid) => {
                                  const ok = moveFolder(draggedFid, targetFid);
                                  if (ok) showToast(`已移入「${sub.name}」`);
                                  else showToast('無法將資料夾移入自身或子資料夾內');
                                }}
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

                          {subProjects.map((proj) => (
                            <ProjectCard
                              key={proj.id}
                              project={proj}
                              customBlocks={customBlocks}
                              actionsOpen={activeActionKey === `project:${proj.id}`}
                              onOpenActions={(pid) => setActiveActionKey(`project:${pid}`)}
                              onCloseActions={() => setActiveActionKey(null)}
                              onOpen={onOpenProject}
                              onRename={(id, name) => {
                                renameProject(id, name);
                                showToast(`已更名為「${name}」`);
                              }}
                              onDuplicate={(id) => {
                                duplicateProject(id);
                                showToast('已建立副本');
                              }}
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
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                  {visibleFolders.map((folder) => {
                    const stats = getFolderStats(folder.id);
                    return (
                      <FolderCard
                        key={folder.id}
                        folder={folder}
                        previewProjects={stats.previewProjects}
                        customBlocks={customBlocks}
                        pathHint={isSearching ? getFolderPathText(folder.parentId) : undefined}
                        actionsOpen={activeActionKey === `folder:${folder.id}`}
                        onOpenActions={(fid) => setActiveActionKey(`folder:${fid}`)}
                        onCloseActions={() => setActiveActionKey(null)}
                        onOpen={(fid) => {
                          setSearchQuery('');
                          setCurrentFolderId(fid);
                        }}
                        onRename={(fid, name) => {
                          renameFolder(fid, name);
                          showToast(`已更名為「${name}」`);
                        }}
                        onDelete={handleDeleteFolder}
                        onDropProject={(projId, targetFid) => {
                          moveProjectToFolder(projId, targetFid);
                          showToast(`已移入「${folder.name}」`);
                        }}
                        onDropFolder={(draggedFid, targetFid) => {
                          const ok = moveFolder(draggedFid, targetFid);
                          if (ok) showToast(`已移入「${folder.name}」`);
                          else showToast('無法將資料夾移入自身或子資料夾內');
                        }}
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

                  {visibleProjects.map((proj) => (
                    <ProjectCard
                      key={proj.id}
                      project={proj}
                      customBlocks={customBlocks}
                      pathHint={isSearching ? getFolderPathText(proj.folderId) : undefined}
                      actionsOpen={activeActionKey === `project:${proj.id}`}
                      onOpenActions={(pid) => setActiveActionKey(`project:${pid}`)}
                      onCloseActions={() => setActiveActionKey(null)}
                      onOpen={onOpenProject}
                      onRename={(id, name) => {
                        renameProject(id, name);
                        showToast(`已更名為「${name}」`);
                      }}
                      onDuplicate={(id) => {
                        duplicateProject(id);
                        showToast('已建立副本');
                      }}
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
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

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
            <span>所有圖庫（最外層）</span>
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
                {deleteConfirm.kind === 'folder' ? '確定刪除資料夾？' : '確定刪除檔案？'}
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

      {/* 點擊右下角白色「＋」展開後的極淡遮罩 */}
      {fabOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/15 backdrop-blur-[1px]"
          onClick={() => setFabOpen(false)}
        />
      )}

      {/* 右下角 Concepts 風格純白圓形「＋」按鈕與向上展開選單 */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2.5">
        {fabOpen && (
          <div className="flex flex-col items-end gap-2 mb-1">
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                importInputRef.current?.click();
              }}
              className="flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-full bg-white/95 hover:bg-white backdrop-blur-md border border-black/8 text-zinc-800 text-xs font-semibold shadow-lg transition"
            >
              <span>匯入 .giso 檔案</span>
              <span className="w-7 h-7 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <FileUp className="w-4 h-4" />
              </span>
            </button>

            {currentFolderId === null && (() => {
              const expandedRoot =
                rootSections.filter((s) => expandedIds.includes(s.id)).slice(-1)[0] ||
                rootSections[rootSections.length - 1] ||
                null;
              return (
                <>
                  {expandedRoot && (
                    <button
                      type="button"
                      onClick={() => {
                        setFabOpen(false);
                        handleQuickCreateFolder(expandedRoot.id);
                      }}
                      className="flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-full bg-white/95 hover:bg-white backdrop-blur-md border border-black/8 text-zinc-800 text-xs font-semibold shadow-lg transition"
                    >
                      <span>新增子資料夾（{expandedRoot.name}）</span>
                      <span className="w-7 h-7 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                        <FolderPlus className="w-4 h-4" />
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setFabOpen(false);
                      handleQuickCreateFolder(null);
                    }}
                    className="flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-full bg-white/95 hover:bg-white backdrop-blur-md border border-black/8 text-zinc-800 text-xs font-semibold shadow-lg transition"
                  >
                    <span>新增大群組</span>
                    <span className="w-7 h-7 rounded-full bg-zinc-100 text-zinc-700 flex items-center justify-center">
                      <Folder className="w-4 h-4" />
                    </span>
                  </button>
                </>
              );
            })()}

            {currentFolderId !== null && (
              <button
                type="button"
                onClick={() => {
                  setFabOpen(false);
                  handleQuickCreateFolder(currentFolderId);
                }}
                className="flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-full bg-white/95 hover:bg-white backdrop-blur-md border border-black/8 text-zinc-800 text-xs font-semibold shadow-lg transition"
              >
                <span>新增子資料夾</span>
                <span className="w-7 h-7 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                  <FolderPlus className="w-4 h-4" />
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                onCreateBlankProject(currentFolderId);
              }}
              className="flex items-center gap-2.5 pl-3.5 pr-2.5 py-2 rounded-full bg-white/95 hover:bg-white backdrop-blur-md border border-black/8 text-zinc-800 text-xs font-semibold shadow-lg transition"
            >
              <span>新增檔案</span>
              <span className="w-7 h-7 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                <FilePlus2 className="w-4 h-4" />
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setFabOpen((o) => !o)}
          title={fabOpen ? '收合選單' : '新增檔案 / 新增資料夾 / 匯入'}
          aria-expanded={fabOpen}
          aria-label="新增功能選單"
          className={`w-13 h-13 rounded-full bg-white/95 hover:bg-white active:scale-95 backdrop-blur-md border border-black/8 text-zinc-900 shadow-xl shadow-black/15 flex items-center justify-center transition-all duration-200 ${
            fabOpen ? 'rotate-45' : ''
          }`}
        >
          <Plus className="w-6 h-6 stroke-[2]" />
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
            void importGisoFiles(Array.from(files), currentFolderId).then((count) => {
              if (count > 0) showToast(`已匯入 ${count} 份 .giso 檔案`);
              else showToast('未偵測到有效的 .giso 檔案');
            });
          }
          e.target.value = '';
        }}
      />
    </div>
  );
}

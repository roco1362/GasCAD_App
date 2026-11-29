import {
  ArrowLeft,
  ChevronRight,
  FilePlus2,
  FileUp,
  Folder,
  FolderPlus,
  Home,
  Plus,
  Search,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useUiStore } from '../../store/useUiStore';
import type { GallerySort, SavedProject } from '../../types/project';
import {
  FolderCard,
  GALLERY_DRAG_FOLDER_MIME,
  GALLERY_DRAG_PROJECT_MIME,
} from './FolderCard';
import { ProjectCard } from './ProjectCard';

interface HomeGalleryViewProps {
  onOpenProject: (project: SavedProject) => void;
  onCreateBlankProject: () => void;
}

interface MoveMenuState {
  kind: 'project' | 'folder';
  id: string;
  x: number;
  y: number;
}

export function HomeGalleryView({ onOpenProject, onCreateBlankProject }: HomeGalleryViewProps) {
  const projects = useProjectStore((s) => s.projects);
  const folders = useProjectStore((s) => s.folders);
  const currentFolderId = useProjectStore((s) => s.currentFolderId);
  const galleryNote = useProjectStore((s) => s.galleryNote);
  const sort = useProjectStore((s) => s.sort);
  const searchQuery = useProjectStore((s) => s.searchQuery);

  const setGalleryNote = useProjectStore((s) => s.setGalleryNote);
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
  const [dragOverCrumbId, setDragOverCrumbId] = useState<string | '__ROOT__' | null>(null);
  const [fabOpen, setFabOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [moveMenu, setMoveMenu] = useState<MoveMenuState | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const isSearching = searchQuery.trim() !== '';

  const breadcrumb = useMemo(
    () => getBreadcrumbPath(currentFolderId),
    [getBreadcrumbPath, currentFolderId, folders]
  );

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

  const handleCreateFolderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    createFolder(name, currentFolderId);
    setNewFolderName('');
    setNewFolderOpen(false);
    showToast(`已建立資料夾「${name}」`);
  };

  const handleDropToTargetFolder = (
    e: React.DragEvent,
    targetFolderId: string | null
  ) => {
    const projId = e.dataTransfer.getData(GALLERY_DRAG_PROJECT_MIME);
    const draggedFolderId = e.dataTransfer.getData(GALLERY_DRAG_FOLDER_MIME);
    setDragOverCrumbId(null);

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
        showToast(`已移動資料夾至「${getFolderPathText(targetFolderId)}」`);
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
    if (window.confirm(`確定要刪除「${target.name}」嗎？`)) {
      deleteProject(id);
      showToast('已刪除檔案');
    }
  };

  const handleDeleteFolder = (folderId: string) => {
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    if (
      window.confirm(
        `確定要刪除資料夾「${target.name}」嗎？\n（內部的子資料夾與圖檔會安全移回上一層，不會被刪除）`
      )
    ) {
      deleteFolder(folderId);
      showToast(`已刪除資料夾「${target.name}」`);
    }
  };

  const parentFolderId =
    breadcrumb.length >= 2 ? breadcrumb[breadcrumb.length - 2].id : null;

  const totalItems = visibleFolders.length + visibleProjects.length;

  return (
    <div
      id="home-gallery-view"
      className="fixed inset-0 z-40 bg-[#232426] text-zinc-100 flex flex-col overflow-hidden no-print"
    >
      {/* 頂部精簡標題與多層資料夾工具列 */}
      <header className="shrink-0 px-4 sm:px-8 pt-5 pb-3 border-b border-zinc-700/60 bg-[#232426]/95">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-red-600 text-white font-bold text-sm flex items-center justify-center shadow">
                瓦
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                    瓦斯竣工圖專案牆
                  </h1>
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-zinc-800 border border-zinc-600 text-amber-300">
                    欣中標準 · 三向圖庫
                  </span>
                </div>
                <input
                  type="text"
                  value={galleryNote}
                  onChange={(e) => setGalleryNote(e.target.value)}
                  placeholder="在此處添加備註或案件資料夾描述..."
                  className="mt-0.5 bg-transparent text-xs text-zinc-400 hover:text-zinc-200 focus:text-white focus:outline-none w-64 sm:w-96"
                />
              </div>
            </div>

            {/* 排序與搜尋（所有新增功能整合至右下角「＋」按鈕） */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as GallerySort)}
                className="px-2.5 py-1.5 rounded-xl bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 focus:outline-none focus:border-blue-500"
              >
                <option value="updated_desc">↕ 依最新修改排序</option>
                <option value="name_asc">↕ 依名稱排序</option>
              </select>

              <div className="relative min-w-[170px] sm:w-56">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜尋資料夾、案號或路名..."
                  className="w-full pl-3 pr-8 py-1.5 rounded-xl bg-zinc-800/90 border border-zinc-700 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500"
                />
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* 多層資料夾麵包屑導覽列（支援拖曳檔案/子資料夾直接放上任一層搬移） */}
          <nav
            aria-label="資料夾路徑"
            className="flex flex-wrap items-center gap-1 pt-1 text-xs"
          >
            {currentFolderId && !isSearching && (
              <button
                type="button"
                onClick={() => setCurrentFolderId(parentFolderId)}
                title="返回上一層資料夾"
                className="mr-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 flex items-center gap-1 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>上一層</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCurrentFolderId(null);
              }}
              onDragOver={(e) => {
                if (
                  e.dataTransfer.types.includes(GALLERY_DRAG_PROJECT_MIME) ||
                  e.dataTransfer.types.includes(GALLERY_DRAG_FOLDER_MIME)
                ) {
                  e.preventDefault();
                  setDragOverCrumbId('__ROOT__');
                }
              }}
              onDragLeave={() => setDragOverCrumbId(null)}
              onDrop={(e) => handleDropToTargetFolder(e, null)}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 font-semibold transition ${
                dragOverCrumbId === '__ROOT__'
                  ? 'bg-blue-600 text-white ring-2 ring-blue-300'
                  : currentFolderId === null && !isSearching
                    ? 'bg-zinc-700 text-white'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              <span>所有檔案</span>
            </button>

            {!isSearching &&
              breadcrumb.map((folder, index) => {
                const isLast = index === breadcrumb.length - 1;
                const isOver = dragOverCrumbId === folder.id;
                return (
                  <Fragment key={folder.id}>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                    <button
                      type="button"
                      onClick={() => setCurrentFolderId(folder.id)}
                      onDragOver={(e) => {
                        if (
                          e.dataTransfer.types.includes(GALLERY_DRAG_PROJECT_MIME) ||
                          e.dataTransfer.types.includes(GALLERY_DRAG_FOLDER_MIME)
                        ) {
                          e.preventDefault();
                          setDragOverCrumbId(folder.id);
                        }
                      }}
                      onDragLeave={() => setDragOverCrumbId(null)}
                      onDrop={(e) => handleDropToTargetFolder(e, folder.id)}
                      className={`px-2 py-1 rounded-lg flex items-center gap-1 max-w-[180px] transition ${
                        isOver
                          ? 'bg-blue-600 text-white ring-2 ring-blue-300 font-semibold'
                          : isLast
                            ? 'bg-zinc-700 text-amber-200 font-semibold'
                            : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                      }`}
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                      <span className="truncate">{folder.name}</span>
                    </button>
                  </Fragment>
                );
              })}

            {isSearching && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                <span className="px-2 py-1 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-300 font-medium">
                  全域搜尋：「{searchQuery}」
                </span>
              </>
            )}

            <span className="ml-auto text-[11px] text-zinc-400 font-mono">
              {visibleFolders.length} 夾 · {visibleProjects.length} 檔
            </span>
          </nav>
        </div>
      </header>

      {/* 多層資料夾與專案縮圖卡片網格（同時靜默支援拖入外部 .giso 檔案） */}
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
              if (count > 0) showToast(`已匯入 ${count} 份 .giso 專案至目前資料夾`);
            });
          } else {
            setIsExternalDragOver(false);
          }
        }}
        className={`flex-1 overflow-y-auto px-4 sm:px-8 py-5 dark-scrollbar transition-colors ${
          isExternalDragOver ? 'bg-blue-950/30 ring-2 ring-inset ring-blue-500/70' : ''
        }`}
      >
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] text-zinc-400">
              點擊縮圖進入編輯 · 拖曳檔案或資料夾可自由歸檔至任意資料夾或上方路徑列
            </span>
          </div>

          {totalItems === 0 ? (
            <div className="mt-10 rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/40 p-10 text-center">
              <p className="text-sm font-medium text-zinc-300 mb-1">
                {isSearching ? '找不到符合關鍵字的資料夾或檔案' : '此資料夾目前為空'}
              </p>
              <p className="text-xs text-zinc-500 mb-4">
                點擊右下角「＋」建立新竣工圖，或點上方「新增資料夾」建立下一層分類
              </p>
              {!isSearching && (
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewFolderName('');
                      setNewFolderOpen(true);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-xs font-semibold text-amber-300 transition"
                  >
                    ＋ 新增子資料夾
                  </button>
                  <button
                    type="button"
                    onClick={onCreateBlankProject}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition"
                  >
                    ＋ 建立新竣工圖
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 pb-24">
              {/* 多層資料夾卡片置於前方 */}
              {visibleFolders.map((folder) => {
                const stats = getFolderStats(folder.id);
                return (
                  <FolderCard
                    key={folder.id}
                    folder={folder}
                    subFolderCount={stats.subFolderCount}
                    projectCount={stats.projectCount}
                    previewProjects={stats.previewProjects}
                    customBlocks={customBlocks}
                    pathHint={isSearching ? getFolderPathText(folder.parentId) : undefined}
                    onOpen={(fid) => {
                      setSearchQuery('');
                      setCurrentFolderId(fid);
                    }}
                    onRename={(fid, name) => {
                      renameFolder(fid, name);
                      showToast(`已更名資料夾為「${name}」`);
                    }}
                    onDelete={handleDeleteFolder}
                    onDropProject={(projId, targetFid) => {
                      moveProjectToFolder(projId, targetFid);
                      showToast(`已移入資料夾「${folder.name}」`);
                    }}
                    onDropFolder={(draggedFid, targetFid) => {
                      const ok = moveFolder(draggedFid, targetFid);
                      if (ok) showToast(`已移入資料夾「${folder.name}」`);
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

              {/* 專案縮圖卡片 */}
              {visibleProjects.map((proj) => (
                <ProjectCard
                  key={proj.id}
                  project={proj}
                  customBlocks={customBlocks}
                  pathHint={isSearching ? getFolderPathText(proj.folderId) : undefined}
                  onOpen={onOpenProject}
                  onRename={(id, name) => {
                    renameProject(id, name);
                    showToast(`已更名為「${name}」`);
                  }}
                  onDuplicate={(id) => {
                    duplicateProject(id);
                    showToast('已建立專案副本');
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
        </div>
      </div>

      {/* 階層式「移動至資料夾」彈出選單 */}
      {moveMenu && (
        <div
          style={{ left: moveMenu.x, top: moveMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-56 max-h-64 overflow-y-auto bg-[#2c2e33] border border-zinc-600 rounded-xl shadow-2xl py-1.5 text-xs text-zinc-100 dark-scrollbar"
        >
          <div className="px-3 py-1 text-[10px] font-bold text-zinc-400 border-b border-zinc-700 mb-1">
            移動至目標資料夾
          </div>
          <button
            type="button"
            onClick={() => {
              if (moveMenu.kind === 'project') {
                moveProjectToFolder(moveMenu.id, null);
                showToast('已移至「所有檔案（根目錄）」');
              } else {
                const ok = moveFolder(moveMenu.id, null);
                if (ok) showToast('已移至「所有檔案（根目錄）」');
              }
              setMoveMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-zinc-700/80 flex items-center gap-1.5 text-zinc-200"
          >
            <Home className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>所有檔案（根目錄）</span>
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
                className="w-full text-left pr-3 py-1.5 hover:bg-zinc-700/80 disabled:opacity-35 flex items-center gap-1.5 text-zinc-200 truncate"
              >
                <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">{item.folder.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 新增資料夾對話視窗 */}
      {newFolderOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNewFolderOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateFolderSubmit}
            className="w-full max-w-sm rounded-2xl bg-[#2c2e33] border border-zinc-600 shadow-2xl p-5"
          >
            <div className="flex items-center gap-2 mb-1">
              <FolderPlus className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-bold text-white">新增資料夾</h3>
            </div>
            <p className="text-[11px] text-zinc-400 mb-3 truncate">
              位置：{getFolderPathText(currentFolderId)}
            </p>
            <input
              autoFocus
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="輸入資料夾名稱（如：115年工程、西屯區...）"
              className="w-full bg-zinc-900 border border-zinc-600 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-400 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="px-3 py-1.5 rounded-xl border border-zinc-600 text-zinc-300 hover:bg-zinc-700 text-xs transition"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold transition"
              >
                建立資料夾
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 點擊「＋」展開後的背景遮罩 */}
      {fabOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px]"
          onClick={() => setFabOpen(false)}
        />
      )}

      {/* 右下角快速新增浮動圓鈕 (+) 與展開功能選單 */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2.5">
        {fabOpen && (
          <div className="flex flex-col items-end gap-2 mb-1">
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                importInputRef.current?.click();
              }}
              className="flex items-center gap-2.5 pl-3.5 pr-3 py-2 rounded-2xl bg-[#2d3036] hover:bg-zinc-700 border border-zinc-600/90 text-zinc-100 text-xs font-semibold shadow-xl transition"
            >
              <span>匯入 .giso 檔案</span>
              <span className="w-7 h-7 rounded-full bg-emerald-600/20 text-emerald-400 flex items-center justify-center">
                <FileUp className="w-4 h-4" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                setNewFolderName('');
                setNewFolderOpen(true);
              }}
              className="flex items-center gap-2.5 pl-3.5 pr-3 py-2 rounded-2xl bg-[#2d3036] hover:bg-zinc-700 border border-zinc-600/90 text-zinc-100 text-xs font-semibold shadow-xl transition"
            >
              <span>新增資料夾</span>
              <span className="w-7 h-7 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center">
                <FolderPlus className="w-4 h-4" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                onCreateBlankProject();
              }}
              className="flex items-center gap-2.5 pl-3.5 pr-3 py-2 rounded-2xl bg-[#2d3036] hover:bg-zinc-700 border border-zinc-600/90 text-zinc-100 text-xs font-semibold shadow-xl transition"
            >
              <span>新增檔案</span>
              <span className="w-7 h-7 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center">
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
          className={`w-14 h-14 rounded-full border text-white shadow-2xl shadow-black/50 flex items-center justify-center transition-all duration-200 ${
            fabOpen
              ? 'bg-zinc-700 hover:bg-zinc-600 border-zinc-500 rotate-45'
              : 'bg-blue-600 hover:bg-blue-500 active:scale-95 border-blue-400/40'
          }`}
        >
          <Plus className="w-7 h-7 stroke-[2.2]" />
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
              if (count > 0) showToast(`已匯入 ${count} 份 .giso 檔案至目前資料夾`);
              else showToast('未偵測到有效的 .giso 檔案');
            });
          }
          e.target.value = '';
        }}
      />
    </div>
  );
}

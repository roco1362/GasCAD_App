import { FileUp, FolderSearch, Plus, Search } from 'lucide-react';
import { useRef, useState } from 'react';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useUiStore } from '../../store/useUiStore';
import type { GalleryFilter, GallerySort, SavedProject } from '../../types/project';
import { ProjectCard } from './ProjectCard';

interface HomeGalleryViewProps {
  onOpenProject: (project: SavedProject) => void;
  onCreateBlankProject: () => void;
}

const FILTER_TABS: { id: GalleryFilter; label: string }[] = [
  { id: 'ALL', label: '全部案件' },
  { id: 'PENDING', label: '未施作案件' },
  { id: 'DONE', label: '已竣工案件' },
];

export function HomeGalleryView({ onOpenProject, onCreateBlankProject }: HomeGalleryViewProps) {
  const {
    galleryNote,
    filter,
    sort,
    searchQuery,
    setGalleryNote,
    setFilter,
    setSort,
    setSearchQuery,
    toggleProjectStatus,
    duplicateProject,
    deleteProject,
    importGisoFiles,
    getFilteredProjects,
  } = useProjectStore();

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const showToast = useUiStore((s) => s.showToast);

  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const visibleProjects = getFilteredProjects();

  const handleImportFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const count = await importGisoFiles(Array.from(fileList));
    if (count > 0) {
      showToast(`已成功匯入 ${count} 份 .giso 工程專案`);
    } else {
      showToast('未偵測到有效的 .giso 專案檔');
    }
  };

  const handleDelete = (id: string) => {
    const target = visibleProjects.find((p) => p.id === id);
    if (!target) return;
    if (window.confirm(`確定要刪除「${target.name}」嗎？`)) {
      deleteProject(id);
      showToast('已刪除專案');
    }
  };

  const sectionTitle =
    filter === 'PENDING' ? '未施作案件' : filter === 'DONE' ? '已竣工案件' : '全部案件';

  return (
    <div id="home-gallery-view" className="fixed inset-0 z-40 bg-[#232426] text-zinc-100 flex flex-col overflow-hidden no-print">
      {/* 頂部專案牆工具列 */}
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

            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                title="掃描電腦資料夾內所有 .giso 檔並產生預覽"
                className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition"
              >
                <FolderSearch className="w-3.5 h-3.5" />
                <span>掃描資料夾</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="選取電腦中的 .giso 檔匯入預覽"
                className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>匯入 .giso</span>
              </button>
              <button
                type="button"
                onClick={onCreateBlankProject}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white shadow flex items-center gap-1 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新增圖檔</span>
              </button>
            </div>
          </div>

          {/* 分類群組、排序與搜尋列 */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="flex items-center bg-zinc-800/90 border border-zinc-700/80 rounded-xl p-0.5 text-xs">
              {FILTER_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    filter === tab.id
                      ? 'font-semibold bg-zinc-700 text-white'
                      : 'font-medium text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as GallerySort)}
              className="px-2.5 py-1.5 rounded-xl bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 focus:outline-none focus:border-blue-500"
            >
              <option value="updated_desc">↕ 依最新修改排序</option>
              <option value="name_asc">↕ 依案件名稱排序</option>
            </select>

            <div className="relative flex-1 min-w-[160px] max-w-xs ml-auto">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋案號、路名、區別或許可證號..."
                className="w-full pl-3 pr-8 py-1.5 rounded-xl bg-zinc-800/90 border border-zinc-700 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500"
              />
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>
      </header>

      {/* 卡片縮圖網格（支援拖曳 .giso 檔案進入匯入） */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          void handleImportFiles(e.dataTransfer.files);
        }}
        className={`flex-1 overflow-y-auto px-4 sm:px-8 py-5 dark-scrollbar transition-colors ${
          isDragOver ? 'bg-blue-950/30 ring-2 ring-inset ring-blue-500/70' : ''
        }`}
      >
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-white">{sectionTitle}</h2>
              <span className="px-2 py-0.5 text-[11px] rounded-full bg-zinc-800 text-zinc-400 font-mono">
                {visibleProjects.length}
              </span>
            </div>
            <span className="text-[11px] text-zinc-400 hidden sm:inline">
              點擊任一張縮圖立即進入畫布編輯 · 支援直接拖曳 .giso 檔案到此預覽 · 所有資料永久保存在本機
            </span>
          </div>

          {visibleProjects.length === 0 ? (
            <div className="mt-12 rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/40 p-10 text-center">
              <p className="text-sm font-medium text-zinc-300 mb-1">目前分類尚無符合的工程專案</p>
              <p className="text-xs text-zinc-500 mb-4">
                點擊右下角「＋」新增空白竣工圖，或將 .giso 檔案拖曳至此處匯入
              </p>
              <button
                type="button"
                onClick={onCreateBlankProject}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition"
              >
                ＋ 建立新竣工圖
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 pb-24">
              {visibleProjects.map((proj) => (
                <ProjectCard
                  key={proj.id}
                  project={proj}
                  customBlocks={customBlocks}
                  onOpen={onOpenProject}
                  onToggleStatus={(id) => {
                    toggleProjectStatus(id);
                    showToast('已更新案件狀態');
                  }}
                  onDuplicate={(id) => {
                    duplicateProject(id);
                    showToast('已建立專案副本');
                  }}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 右下角快速新增浮動圓鈕 (+) */}
      <button
        type="button"
        onClick={onCreateBlankProject}
        title="新增空白竣工圖"
        aria-label="新增空白竣工圖"
        className="fixed bottom-6 right-6 w-14 h-14 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-95 border border-blue-400/40 text-white shadow-2xl shadow-black/50 flex items-center justify-center transition z-50"
      >
        <Plus className="w-7 h-7 stroke-[2.2]" />
      </button>

      {/* 隱藏檔案與資料夾選擇器 */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".giso,application/json"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is supported in Chromium/Edge for folder scanning
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          void handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

import { useEffect } from 'react';
import { ToastBar } from './components/common/ToastBar';
import { HomeGalleryView } from './components/gallery/HomeGalleryView';
import { requestAndCheckPersistence } from './services/storage/persistence';
import { useLibraryStore } from './store/useLibraryStore';
import { useProjectStore } from './store/useProjectStore';
import { useUiStore } from './store/useUiStore';
import type { SavedProject } from './types/project';

export default function App() {
  const hydrateProjects = useProjectStore((s) => s.hydrate);
  const hydrateLibrary = useLibraryStore((s) => s.hydrate);
  const createBlankProject = useProjectStore((s) => s.createBlankProject);
  const setCurrentProjectId = useProjectStore((s) => s.setCurrentProjectId);
  const activeView = useUiStore((s) => s.activeView);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const setStorageStatus = useUiStore((s) => s.setStorageStatus);
  const showToast = useUiStore((s) => s.showToast);

  useEffect(() => {
    void (async () => {
      await Promise.all([hydrateLibrary(), hydrateProjects()]);
      const status = await requestAndCheckPersistence();
      setStorageStatus(status);
    })();
  }, [hydrateLibrary, hydrateProjects, setStorageStatus]);

  const handleOpenProject = (proj: SavedProject) => {
    setCurrentProjectId(proj.id);
    setActiveView('editor');
    showToast(`已開啟：${proj.name}`);
  };

  const handleCreateBlank = () => {
    const proj = createBlankProject();
    setActiveView('editor');
    showToast(`已建立空白圖檔：${proj.name}`);
  };

  return (
    <>
      {activeView === 'gallery' ? (
        <HomeGalleryView
          onOpenProject={handleOpenProject}
          onCreateBlankProject={handleCreateBlank}
        />
      ) : (
        <div className="h-full w-full flex flex-col items-center justify-center bg-slate-100 text-slate-700 gap-3">
          <p className="text-sm font-semibold">編輯器工作區建置中（Phase 3）</p>
          <button
            type="button"
            onClick={() => setActiveView('gallery')}
            className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
          >
            返回檔案總覽
          </button>
        </div>
      )}
      <ToastBar />
    </>
  );
}

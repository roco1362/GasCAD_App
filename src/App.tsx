import { useEffect } from 'react';
import { FloatingTooltipHost } from './components/common/FloatingTooltipHost';
import { ToastBar } from './components/common/ToastBar';
import { EditorWorkspace } from './components/editor/EditorWorkspace';
import { HomeGalleryView } from './components/gallery/HomeGalleryView';
import { LIB_STORAGE_KEY, requestAndCheckPersistence } from './services/storage/persistence';
import { useEditorStore } from './store/useEditorStore';
import { useLibraryStore } from './store/useLibraryStore';
import { useProjectStore } from './store/useProjectStore';
import { useUiStore } from './store/useUiStore';
import type { SavedProject } from './types/project';

export default function App() {
  const hydrateProjects = useProjectStore((s) => s.hydrate);
  const hydrateLibrary = useLibraryStore((s) => s.hydrate);
  const flushLibraryToStorage = useLibraryStore((s) => s.flushToStorage);
  const syncLibraryFromExternal = useLibraryStore((s) => s.syncFromExternalSnapshot);
  const createBlankProject = useProjectStore((s) => s.createBlankProject);
  const setCurrentProjectId = useProjectStore((s) => s.setCurrentProjectId);
  const loadProjectIntoEditor = useEditorStore((s) => s.loadProject);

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

  // 監聽頁面切換背景、關閉分頁、重整與跨分頁同步，確保任何時候建立的圖塊與圖塊群都能即時落盤不遺失
  useEffect(() => {
    const onFlush = () => {
      flushLibraryToStorage();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushLibraryToStorage();
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === LIB_STORAGE_KEY) {
        syncLibraryFromExternal(e.newValue);
      }
    };

    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [flushLibraryToStorage, syncLibraryFromExternal]);

  const handleOpenProject = (proj: SavedProject) => {
    setCurrentProjectId(proj.id);
    loadProjectIntoEditor(proj, useLibraryStore.getState().customBlocks);
    useLibraryStore.getState().restoreCategoryForProject(proj.payload.lastLibraryCategory);
    setActiveView('editor');
    showToast(`已開啟：${proj.name}`);
  };

  const handleCreateBlank = (targetFolderId?: string | null) => {
    const proj = createBlankProject(targetFolderId);
    showToast(`已新增空白檔案：${proj.name}`);
  };

  return (
    <>
      {activeView === 'gallery' ? (
        <HomeGalleryView
          onOpenProject={handleOpenProject}
          onCreateBlankProject={handleCreateBlank}
        />
      ) : (
        <EditorWorkspace />
      )}
      <ToastBar />
      <FloatingTooltipHost />
    </>
  );
}

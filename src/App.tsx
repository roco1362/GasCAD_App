import { useEffect } from 'react';
import { FloatingTooltipHost } from './components/common/FloatingTooltipHost';
import { ToastBar } from './components/common/ToastBar';
import { EditorWorkspace } from './components/editor/EditorWorkspace';
import { HomeGalleryView } from './components/gallery/HomeGalleryView';
import { requestAndCheckPersistence } from './services/storage/persistence';
import { useEditorStore } from './store/useEditorStore';
import { useLibraryStore } from './store/useLibraryStore';
import { useProjectStore } from './store/useProjectStore';
import { useUiStore } from './store/useUiStore';
import type { SavedProject } from './types/project';

export default function App() {
  const hydrateProjects = useProjectStore((s) => s.hydrate);
  const hydrateLibrary = useLibraryStore((s) => s.hydrate);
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

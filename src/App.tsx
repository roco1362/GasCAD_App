import { useEffect } from 'react';
import { FloatingTooltipHost } from './components/common/FloatingTooltipHost';
import { ToastBar } from './components/common/ToastBar';
import { EditorWorkspace } from './components/editor/EditorWorkspace';
import { HomeGalleryView } from './components/gallery/HomeGalleryView';
import { CloudSyncModal } from './components/modals/CloudSyncModal';
import { LIB_STORAGE_KEY, requestAndCheckPersistence } from './services/storage/persistence';
import { useCloudSyncStore } from './store/useCloudSyncStore';
import { attachDeviceAutoDetection } from './store/useDeviceStore';
import { useEditorStore } from './store/useEditorStore';
import { useLibraryStore } from './store/useLibraryStore';
import { useProjectStore } from './store/useProjectStore';
import { useUiStore } from './store/useUiStore';
import type { CaseBasicInfo } from './types/caseInfo';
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

  // 純自動裝置偵測（iPhone 觸控 vs Windows 桌面），視窗／轉向變化時即時同步獨立佈局與磁吸參數
  useEffect(() => {
    return attachDeviceAutoDetection((nextMode) => {
      useUiStore.getState().applyDeviceModePanelPrefs(nextMode);
    });
  }, []);

  useEffect(() => {
    void (async () => {
      await Promise.all([
        hydrateLibrary(),
        hydrateProjects(),
        useCloudSyncStore.getState().hydrateConfig(),
      ]);
      const status = await requestAndCheckPersistence();
      setStorageStatus(status);
      // 若已設定跨裝置雲端同步，啟動完成後立即雙向同步最新圖塊庫與案件
      if (useCloudSyncStore.getState().config) {
        void useCloudSyncStore.getState().syncNow('startup');
      }
    })();
  }, [hydrateLibrary, hydrateProjects, setStorageStatus]);

  // 監聽頁面切換背景、重返前景、關閉分頁、跨分頁同步與定時拉取，確保單機與跨裝置（Windows ↔ iPhone）皆不遺失
  useEffect(() => {
    const onFlush = () => {
      flushLibraryToStorage();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushLibraryToStorage();
      } else if (document.visibilityState === 'visible') {
        if (useCloudSyncStore.getState().config) {
          void useCloudSyncStore.getState().syncNow('foreground');
        }
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === LIB_STORAGE_KEY) {
        syncLibraryFromExternal(e.newValue);
      }
    };

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && useCloudSyncStore.getState().config) {
        void useCloudSyncStore.getState().syncNow('auto');
      }
    }, 45_000);

    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('storage', onStorage);

    return () => {
      window.clearInterval(pollTimer);
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [flushLibraryToStorage, syncLibraryFromExternal]);

  const handleOpenProject = (proj: SavedProject) => {
    setCurrentProjectId(proj.id);
    loadProjectIntoEditor(proj, useLibraryStore.getState().customBlocks, 'OUTPUT');
    useLibraryStore.getState().restoreCategoryForProject(proj.payload.lastLibraryCategory);
    useUiStore.getState().closeBomModal();
    setActiveView('editor');
    showToast(`已開啟：${proj.name}`);
  };

  const handleCreateBlank = (
    targetFolderId?: string | null,
    initialCaseInfo?: Partial<CaseBasicInfo>
  ) => {
    const proj = createBlankProject(targetFolderId, initialCaseInfo);
    setCurrentProjectId(proj.id);
    loadProjectIntoEditor(proj, useLibraryStore.getState().customBlocks);
    useLibraryStore.getState().restoreCategoryForProject(proj.payload.lastLibraryCategory);
    setActiveView('editor');
    showToast(`已建立並開啟：${proj.name}`);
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
      <CloudSyncModal />
      <ToastBar />
      <FloatingTooltipHost />
    </>
  );
}

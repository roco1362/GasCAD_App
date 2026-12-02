import { create } from 'zustand';
import type { StorageStatusInfo } from '../services/storage/persistence';

export type ActiveView = 'gallery' | 'editor';

const PANEL_PREFS_KEY = 'giso_panel_prefs_v1';

interface PanelPrefs {
  drawToolbarOpen: boolean;
  libraryPanelOpen: boolean;
}

function loadInitialPanelPrefs(): PanelPrefs {
  const defaultOpen = typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
  try {
    const raw = localStorage.getItem(PANEL_PREFS_KEY);
    if (!raw) return { drawToolbarOpen: defaultOpen, libraryPanelOpen: defaultOpen };
    const parsed = JSON.parse(raw) as Partial<PanelPrefs>;
    return {
      drawToolbarOpen:
        typeof parsed.drawToolbarOpen === 'boolean' ? parsed.drawToolbarOpen : defaultOpen,
      libraryPanelOpen:
        typeof parsed.libraryPanelOpen === 'boolean' ? parsed.libraryPanelOpen : defaultOpen,
    };
  } catch {
    return { drawToolbarOpen: defaultOpen, libraryPanelOpen: defaultOpen };
  }
}

function savePanelPrefs(prefs: PanelPrefs): void {
  try {
    localStorage.setItem(PANEL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

const initialPanelPrefs = loadInitialPanelPrefs();

interface UiState {
  activeView: ActiveView;
  toastMessage: string | null;
  settingsModalOpen: boolean;
  saveModalOpen: boolean;
  saveModalIsSaveAs: boolean;
  bomModalOpen: boolean;
  clearModalOpen: boolean;
  cloudSyncModalOpen: boolean;
  storageStatus: StorageStatusInfo | null;
  outputPanelOpen: boolean;
  outputDragTarget: 'artwork' | 'view';
  outputViewZoom: number;
  drawToolbarOpen: boolean;
  libraryPanelOpen: boolean;

  setActiveView: (view: ActiveView) => void;
  showToast: (msg: string) => void;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
  openSaveModal: (isSaveAs?: boolean) => void;
  closeSaveModal: () => void;
  openBomModal: () => void;
  closeBomModal: () => void;
  openClearModal: () => void;
  closeClearModal: () => void;
  openCloudSyncModal: () => void;
  closeCloudSyncModal: () => void;
  setStorageStatus: (status: StorageStatusInfo) => void;
  setOutputPanelOpen: (open: boolean) => void;
  toggleOutputPanel: () => void;
  setOutputDragTarget: (target: 'artwork' | 'view') => void;
  setOutputViewZoom: (zoom: number) => void;
  setDrawToolbarOpen: (open: boolean) => void;
  toggleDrawToolbar: () => void;
  setLibraryPanelOpen: (open: boolean) => void;
  toggleLibraryPanel: () => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useUiStore = create<UiState>((set) => ({
  activeView: 'gallery',
  toastMessage: null,
  settingsModalOpen: false,
  saveModalOpen: false,
  saveModalIsSaveAs: false,
  bomModalOpen: false,
  clearModalOpen: false,
  cloudSyncModalOpen: false,
  storageStatus: null,
  outputPanelOpen: false,
  outputDragTarget: 'artwork',
  outputViewZoom: 0.62,
  drawToolbarOpen: initialPanelPrefs.drawToolbarOpen,
  libraryPanelOpen: initialPanelPrefs.libraryPanelOpen,

  setActiveView: (view) => set({ activeView: view }),

  showToast: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = setTimeout(() => {
      set({ toastMessage: null });
    }, 2400);
  },

  openSettingsModal: () => set({ settingsModalOpen: true }),
  closeSettingsModal: () => set({ settingsModalOpen: false }),
  openSaveModal: (isSaveAs = false) => set({ saveModalOpen: true, saveModalIsSaveAs: isSaveAs }),
  closeSaveModal: () => set({ saveModalOpen: false }),
  openBomModal: () => set({ bomModalOpen: true }),
  closeBomModal: () => set({ bomModalOpen: false }),
  openClearModal: () => set({ clearModalOpen: true }),
  closeClearModal: () => set({ clearModalOpen: false }),
  openCloudSyncModal: () => set({ cloudSyncModalOpen: true }),
  closeCloudSyncModal: () => set({ cloudSyncModalOpen: false }),
  setStorageStatus: (status) => set({ storageStatus: status }),
  setOutputPanelOpen: (open) => set({ outputPanelOpen: open }),
  toggleOutputPanel: () => set((s) => ({ outputPanelOpen: !s.outputPanelOpen })),
  setOutputDragTarget: (target) => set({ outputDragTarget: target }),
  setOutputViewZoom: (zoom) => set({ outputViewZoom: zoom }),

  setDrawToolbarOpen: (open) =>
    set((s) => {
      savePanelPrefs({ drawToolbarOpen: open, libraryPanelOpen: s.libraryPanelOpen });
      return { drawToolbarOpen: open };
    }),
  toggleDrawToolbar: () =>
    set((s) => {
      const next = !s.drawToolbarOpen;
      savePanelPrefs({ drawToolbarOpen: next, libraryPanelOpen: s.libraryPanelOpen });
      return { drawToolbarOpen: next };
    }),
  setLibraryPanelOpen: (open) =>
    set((s) => {
      savePanelPrefs({ drawToolbarOpen: s.drawToolbarOpen, libraryPanelOpen: open });
      return { libraryPanelOpen: open };
    }),
  toggleLibraryPanel: () =>
    set((s) => {
      const next = !s.libraryPanelOpen;
      savePanelPrefs({ drawToolbarOpen: s.drawToolbarOpen, libraryPanelOpen: next });
      return { libraryPanelOpen: next };
    }),
}));

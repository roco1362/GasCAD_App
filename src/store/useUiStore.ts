import { create } from 'zustand';
import type { StorageStatusInfo } from '../services/storage/persistence';

export type ActiveView = 'gallery' | 'editor';

interface UiState {
  activeView: ActiveView;
  toastMessage: string | null;
  settingsModalOpen: boolean;
  saveModalOpen: boolean;
  saveModalIsSaveAs: boolean;
  bomModalOpen: boolean;
  clearModalOpen: boolean;
  storageStatus: StorageStatusInfo | null;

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
  setStorageStatus: (status: StorageStatusInfo) => void;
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
  storageStatus: null,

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
  setStorageStatus: (status) => set({ storageStatus: status }),
}));

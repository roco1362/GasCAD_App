import { create } from 'zustand';
import type { StorageStatusInfo } from '../services/storage/persistence';

export type ActiveView = 'gallery' | 'editor';

const PANEL_PREFS_KEY = 'giso_panel_prefs_v1';

interface PanelPrefs {
  drawToolbarOpen: boolean;
  drawToolbarPinned: boolean;
  libraryPanelOpen: boolean;
}

function loadInitialPanelPrefs(): PanelPrefs {
  const defaultLibOpen = typeof window !== 'undefined' ? window.innerWidth >= 768 : true;
  try {
    const raw = localStorage.getItem(PANEL_PREFS_KEY);
    if (!raw) {
      return {
        drawToolbarOpen: false,
        drawToolbarPinned: false,
        libraryPanelOpen: defaultLibOpen,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PanelPrefs>;
    const pinned = typeof parsed.drawToolbarPinned === 'boolean' ? parsed.drawToolbarPinned : false;
    return {
      // 預設為自動隱藏模式（未釘選時初次進入收合至邊緣；釘選時固定展開）
      drawToolbarPinned: pinned,
      drawToolbarOpen: pinned,
      libraryPanelOpen:
        typeof parsed.libraryPanelOpen === 'boolean' ? parsed.libraryPanelOpen : defaultLibOpen,
    };
  } catch {
    return {
      drawToolbarOpen: false,
      drawToolbarPinned: false,
      libraryPanelOpen: defaultLibOpen,
    };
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
  /** 繪圖工具欄是否已釘選常駐（false = 自動隱藏模式［預設］；true = 常駐固定顯示） */
  drawToolbarPinned: boolean;
  libraryPanelOpen: boolean;
  /** 沉浸式全螢幕作業模式（收合頂部工具列與底部狀態列，撐滿 100dvh） */
  isFullscreen: boolean;
  /** 是否正於畫布上拖曳移動圖塊或拉動手把（拖曳期間自動隱藏浮動功能列） */
  isCanvasDraggingElement: boolean;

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
  setDrawToolbarPinned: (pinned: boolean) => void;
  toggleDrawToolbarPinned: () => void;
  setLibraryPanelOpen: (open: boolean) => void;
  toggleLibraryPanel: () => void;
  setFullscreen: (fullscreen: boolean) => void;
  toggleFullscreen: () => void;
  setCanvasDraggingElement: (dragging: boolean) => void;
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
  drawToolbarPinned: initialPanelPrefs.drawToolbarPinned,
  libraryPanelOpen: initialPanelPrefs.libraryPanelOpen,
  isFullscreen: false,
  isCanvasDraggingElement: false,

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
      savePanelPrefs({
        drawToolbarOpen: open,
        drawToolbarPinned: s.drawToolbarPinned,
        libraryPanelOpen: s.libraryPanelOpen,
      });
      return { drawToolbarOpen: open };
    }),
  toggleDrawToolbar: () =>
    set((s) => {
      const next = !s.drawToolbarOpen;
      savePanelPrefs({
        drawToolbarOpen: next,
        drawToolbarPinned: s.drawToolbarPinned,
        libraryPanelOpen: s.libraryPanelOpen,
      });
      return { drawToolbarOpen: next };
    }),
  setDrawToolbarPinned: (pinned) =>
    set((s) => {
      const nextOpen = pinned ? true : s.drawToolbarOpen;
      savePanelPrefs({
        drawToolbarOpen: nextOpen,
        drawToolbarPinned: pinned,
        libraryPanelOpen: s.libraryPanelOpen,
      });
      return { drawToolbarPinned: pinned, drawToolbarOpen: nextOpen };
    }),
  toggleDrawToolbarPinned: () =>
    set((s) => {
      const nextPinned = !s.drawToolbarPinned;
      const nextOpen = nextPinned ? true : s.drawToolbarOpen;
      savePanelPrefs({
        drawToolbarOpen: nextOpen,
        drawToolbarPinned: nextPinned,
        libraryPanelOpen: s.libraryPanelOpen,
      });
      return { drawToolbarPinned: nextPinned, drawToolbarOpen: nextOpen };
    }),
  setLibraryPanelOpen: (open) =>
    set((s) => {
      savePanelPrefs({
        drawToolbarOpen: s.drawToolbarOpen,
        drawToolbarPinned: s.drawToolbarPinned,
        libraryPanelOpen: open,
      });
      return { libraryPanelOpen: open };
    }),
  toggleLibraryPanel: () =>
    set((s) => {
      const next = !s.libraryPanelOpen;
      savePanelPrefs({
        drawToolbarOpen: s.drawToolbarOpen,
        drawToolbarPinned: s.drawToolbarPinned,
        libraryPanelOpen: next,
      });
      return { libraryPanelOpen: next };
    }),
  setFullscreen: (isFullscreen) => set({ isFullscreen }),
  toggleFullscreen: () => set((s) => ({ isFullscreen: !s.isFullscreen })),
  setCanvasDraggingElement: (isCanvasDraggingElement) =>
    set((s) => (s.isCanvasDraggingElement === isCanvasDraggingElement ? s : { isCanvasDraggingElement })),
}));

import { create } from 'zustand';
import {
  DEFAULT_DESKTOP_LAYOUT_PROFILE,
  DEFAULT_MOBILE_LAYOUT_PROFILE,
  detectDeviceMode,
  type DeviceMode,
} from '../constants/deviceProfiles';
import type { StorageStatusInfo } from '../services/storage/persistence';
import {
  clearRecentColors,
  loadFavoriteColorsState,
  recordRecentColor,
  removeFavoriteColor,
  saveFavoriteColorsState,
  togglePinColor,
  type FavoriteColorsState,
} from '../utils/favoriteColors';

export type ActiveView = 'gallery' | 'editor';

const LEGACY_PANEL_PREFS_KEY = 'giso_panel_prefs_v1';
const DUAL_PANEL_PREFS_KEY = 'giso_panel_prefs_v2';

interface PanelPrefs {
  drawToolbarOpen: boolean;
  drawToolbarPinned: boolean;
  libraryPanelOpen: boolean;
}

type DualPanelPrefs = Record<DeviceMode, PanelPrefs>;

function getDefaultPanelPrefsForMode(mode: DeviceMode): PanelPrefs {
  const layout = mode === 'mobile' ? DEFAULT_MOBILE_LAYOUT_PROFILE : DEFAULT_DESKTOP_LAYOUT_PROFILE;
  return {
    drawToolbarPinned: layout.defaultDrawToolbarPinned,
    drawToolbarOpen: layout.defaultDrawToolbarPinned,
    libraryPanelOpen: layout.defaultLibraryOpen,
  };
}

function loadDualPanelPrefs(): DualPanelPrefs {
  const fallback: DualPanelPrefs = {
    mobile: getDefaultPanelPrefsForMode('mobile'),
    desktop: getDefaultPanelPrefsForMode('desktop'),
  };
  if (typeof localStorage === 'undefined') return fallback;

  try {
    const rawV2 = localStorage.getItem(DUAL_PANEL_PREFS_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<Record<DeviceMode, Partial<PanelPrefs>>>;
      const normalize = (mode: DeviceMode): PanelPrefs => {
        const def = getDefaultPanelPrefsForMode(mode);
        const item = parsed[mode];
        if (!item) return def;
        const pinned =
          typeof item.drawToolbarPinned === 'boolean'
            ? item.drawToolbarPinned
            : def.drawToolbarPinned;
        return {
          drawToolbarPinned: pinned,
          drawToolbarOpen: pinned,
          libraryPanelOpen:
            typeof item.libraryPanelOpen === 'boolean'
              ? item.libraryPanelOpen
              : def.libraryPanelOpen,
        };
      };
      return {
        mobile: normalize('mobile'),
        desktop: normalize('desktop'),
      };
    }

    // 向下相容舊版偏好：僅遷移至對應當前偵測裝置的槽位，另一端仍維持乾淨預設
    const rawLegacy = localStorage.getItem(LEGACY_PANEL_PREFS_KEY);
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as Partial<PanelPrefs>;
      const curMode = detectDeviceMode();
      const def = getDefaultPanelPrefsForMode(curMode);
      const pinned =
        curMode === 'desktop'
          ? def.drawToolbarPinned
          : typeof legacy.drawToolbarPinned === 'boolean'
            ? legacy.drawToolbarPinned
            : def.drawToolbarPinned;
      fallback[curMode] = {
        drawToolbarPinned: pinned,
        drawToolbarOpen: pinned,
        libraryPanelOpen:
          typeof legacy.libraryPanelOpen === 'boolean'
            ? legacy.libraryPanelOpen
            : def.libraryPanelOpen,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function savePanelPrefsForMode(mode: DeviceMode, prefs: PanelPrefs): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const current = loadDualPanelPrefs();
    current[mode] = prefs;
    localStorage.setItem(DUAL_PANEL_PREFS_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

const initialDetectedMode = detectDeviceMode();
const initialDualPanelPrefs = loadDualPanelPrefs();
const initialPanelPrefs = initialDualPanelPrefs[initialDetectedMode];

interface UiState {
  activeView: ActiveView;
  toastMessage: string | null;
  settingsModalOpen: boolean;
  saveModalOpen: boolean;
  saveModalIsSaveAs: boolean;
  bomModalOpen: boolean;
  clearModalOpen: boolean;
  cloudSyncModalOpen: boolean;
  caseInfoModalOpen: boolean;
  storageStatus: StorageStatusInfo | null;
  outputPanelOpen: boolean;
  outputDragTarget: 'artwork' | 'view';
  outputViewZoom: number;
  /** 目前生效面板偏好的裝置端（由自動偵測同步，無手動切換按鈕） */
  panelPrefsDeviceMode: DeviceMode;
  drawToolbarOpen: boolean;
  /** 繪圖工具欄是否已釘選常駐（iPhone 預設自動隱藏 false；電腦版預設固定顯示 true） */
  drawToolbarPinned: boolean;
  libraryPanelOpen: boolean;
  /** 沉浸式全螢幕作業模式（收合頂部工具列與底部狀態列，撐滿 100dvh） */
  isFullscreen: boolean;
  /** 是否正於畫布上拖曳移動圖塊或拉動手把（拖曳期間自動隱藏浮動功能列） */
  isCanvasDraggingElement: boolean;
  /** 全站共用的常用色佇列（已釘選＋最近使用，持久化於 localStorage） */
  favoriteColors: FavoriteColorsState;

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
  openCaseInfoModal: () => void;
  closeCaseInfoModal: () => void;
  setStorageStatus: (status: StorageStatusInfo) => void;
  setOutputPanelOpen: (open: boolean) => void;
  toggleOutputPanel: () => void;
  setOutputDragTarget: (target: 'artwork' | 'view') => void;
  setOutputViewZoom: (zoom: number) => void;
  applyDeviceModePanelPrefs: (mode: DeviceMode) => void;
  setDrawToolbarOpen: (open: boolean) => void;
  toggleDrawToolbar: () => void;
  setDrawToolbarPinned: (pinned: boolean) => void;
  toggleDrawToolbarPinned: () => void;
  setLibraryPanelOpen: (open: boolean) => void;
  toggleLibraryPanel: () => void;
  setFullscreen: (fullscreen: boolean) => void;
  toggleFullscreen: () => void;
  setCanvasDraggingElement: (dragging: boolean) => void;
  recordFavoriteColor: (hex: string) => void;
  togglePinFavoriteColor: (hex: string) => void;
  removeFavoriteColor: (hex: string) => void;
  clearRecentFavoriteColors: () => void;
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
  caseInfoModalOpen: false,
  storageStatus: null,
  outputPanelOpen: false,
  outputDragTarget: 'artwork',
  outputViewZoom: 0.62,
  panelPrefsDeviceMode: initialDetectedMode,
  drawToolbarOpen: initialPanelPrefs.drawToolbarOpen,
  drawToolbarPinned: initialPanelPrefs.drawToolbarPinned,
  libraryPanelOpen: initialPanelPrefs.libraryPanelOpen,
  isFullscreen: false,
  isCanvasDraggingElement: false,
  favoriteColors: loadFavoriteColorsState(),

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
  openCaseInfoModal: () => set({ caseInfoModalOpen: true }),
  closeCaseInfoModal: () => set({ caseInfoModalOpen: false }),
  setStorageStatus: (status) => set({ storageStatus: status }),
  setOutputPanelOpen: (open) => set({ outputPanelOpen: open }),
  toggleOutputPanel: () => set((s) => ({ outputPanelOpen: !s.outputPanelOpen })),
  setOutputDragTarget: (target) => set({ outputDragTarget: target }),
  setOutputViewZoom: (zoom) => set({ outputViewZoom: zoom }),

  applyDeviceModePanelPrefs: (mode) =>
    set((s) => {
      if (s.panelPrefsDeviceMode === mode) return s;
      const dual = loadDualPanelPrefs();
      const target = dual[mode];
      return {
        panelPrefsDeviceMode: mode,
        drawToolbarPinned: target.drawToolbarPinned,
        drawToolbarOpen: target.drawToolbarOpen,
        libraryPanelOpen: target.libraryPanelOpen,
      };
    }),

  setDrawToolbarOpen: (open) =>
    set((s) => {
      savePanelPrefsForMode(s.panelPrefsDeviceMode, {
        drawToolbarOpen: open,
        drawToolbarPinned: s.drawToolbarPinned,
        libraryPanelOpen: s.libraryPanelOpen,
      });
      return { drawToolbarOpen: open };
    }),
  toggleDrawToolbar: () =>
    set((s) => {
      const next = !s.drawToolbarOpen;
      savePanelPrefsForMode(s.panelPrefsDeviceMode, {
        drawToolbarOpen: next,
        drawToolbarPinned: s.drawToolbarPinned,
        libraryPanelOpen: s.libraryPanelOpen,
      });
      return { drawToolbarOpen: next };
    }),
  setDrawToolbarPinned: (pinned) =>
    set((s) => {
      const nextOpen = pinned ? true : s.drawToolbarOpen;
      savePanelPrefsForMode(s.panelPrefsDeviceMode, {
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
      savePanelPrefsForMode(s.panelPrefsDeviceMode, {
        drawToolbarOpen: nextOpen,
        drawToolbarPinned: nextPinned,
        libraryPanelOpen: s.libraryPanelOpen,
      });
      return { drawToolbarPinned: nextPinned, drawToolbarOpen: nextOpen };
    }),
  setLibraryPanelOpen: (open) =>
    set((s) => {
      savePanelPrefsForMode(s.panelPrefsDeviceMode, {
        drawToolbarOpen: s.drawToolbarOpen,
        drawToolbarPinned: s.drawToolbarPinned,
        libraryPanelOpen: open,
      });
      return { libraryPanelOpen: open };
    }),
  toggleLibraryPanel: () =>
    set((s) => {
      const next = !s.libraryPanelOpen;
      savePanelPrefsForMode(s.panelPrefsDeviceMode, {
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
  recordFavoriteColor: (hex) =>
    set((s) => {
      const next = recordRecentColor(s.favoriteColors, hex);
      if (next === s.favoriteColors) return s;
      saveFavoriteColorsState(next);
      return { favoriteColors: next };
    }),
  togglePinFavoriteColor: (hex) =>
    set((s) => {
      const next = togglePinColor(s.favoriteColors, hex);
      if (next === s.favoriteColors) return s;
      saveFavoriteColorsState(next);
      return { favoriteColors: next };
    }),
  removeFavoriteColor: (hex) =>
    set((s) => {
      const next = removeFavoriteColor(s.favoriteColors, hex);
      if (next === s.favoriteColors) return s;
      saveFavoriteColorsState(next);
      return { favoriteColors: next };
    }),
  clearRecentFavoriteColors: () =>
    set((s) => {
      const next = clearRecentColors(s.favoriteColors);
      if (next === s.favoriteColors) return s;
      saveFavoriteColorsState(next);
      return { favoriteColors: next };
    }),
}));

import { create } from 'zustand';
import {
  detectDeviceMode,
  resolveDeviceProfile,
  type DeviceMode,
  type DeviceProfile,
  type DeviceSnapProfile,
} from '../constants/deviceProfiles';

export const DEVICE_SNAP_PREFS_KEY = 'giso_device_snap_prefs_v1';

export type DualDeviceSnapOverrides = Record<DeviceMode, Partial<DeviceSnapProfile>>;

function loadDualSnapOverrides(): DualDeviceSnapOverrides {
  const empty: DualDeviceSnapOverrides = { mobile: {}, desktop: {} };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(DEVICE_SNAP_PREFS_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DualDeviceSnapOverrides>;
    return {
      mobile: parsed.mobile && typeof parsed.mobile === 'object' ? { ...parsed.mobile } : {},
      desktop: parsed.desktop && typeof parsed.desktop === 'object' ? { ...parsed.desktop } : {},
    };
  } catch {
    return empty;
  }
}

function saveDualSnapOverrides(overrides: DualDeviceSnapOverrides): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DEVICE_SNAP_PREFS_KEY, JSON.stringify(overrides));
  } catch {
    // ignore storage quota errors
  }
}

function applyDocumentDeviceModeAttr(mode: DeviceMode): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.deviceMode = mode;
  }
}

interface DeviceState {
  /** 目前系統自動偵測之裝置模式（純自動識別，不提供手動切換） */
  mode: DeviceMode;
  /** 雙端完全獨立存放之磁吸靈敏度微調覆寫值（mobile 與 desktop 互不影響） */
  snapOverrides: DualDeviceSnapOverrides;
  /** 當前裝置生效之完整設定檔（佈局規則＋磁吸半徑） */
  profile: DeviceProfile;

  /** 重新偵測當前瀏覽器環境並同步裝置模式 */
  syncFromEnvironment: () => DeviceMode;
  /** 僅更新指定裝置端的磁吸靈敏度設定並獨立持久化，絕不更動另一端數值 */
  updateSnapSettings: (targetMode: DeviceMode, patch: Partial<DeviceSnapProfile>) => void;
  /** 僅將指定裝置端的磁吸靈敏度恢復為該端預設值 */
  resetSnapSettings: (targetMode: DeviceMode) => void;
}

const initialMode = detectDeviceMode();
const initialOverrides = loadDualSnapOverrides();
applyDocumentDeviceModeAttr(initialMode);

export const useDeviceStore = create<DeviceState>((set, get) => ({
  mode: initialMode,
  snapOverrides: initialOverrides,
  profile: resolveDeviceProfile(initialMode, initialOverrides[initialMode]),

  syncFromEnvironment: () => {
    const detected = detectDeviceMode();
    applyDocumentDeviceModeAttr(detected);
    const prev = get();
    if (prev.mode !== detected) {
      set({
        mode: detected,
        profile: resolveDeviceProfile(detected, prev.snapOverrides[detected]),
      });
    }
    return detected;
  },

  updateSnapSettings: (targetMode, patch) => {
    set((s) => {
      const nextOverrides: DualDeviceSnapOverrides = {
        mobile: targetMode === 'mobile' ? { ...s.snapOverrides.mobile, ...patch } : s.snapOverrides.mobile,
        desktop: targetMode === 'desktop' ? { ...s.snapOverrides.desktop, ...patch } : s.snapOverrides.desktop,
      };
      saveDualSnapOverrides(nextOverrides);
      return {
        snapOverrides: nextOverrides,
        profile: resolveDeviceProfile(s.mode, nextOverrides[s.mode]),
      };
    });
  },

  resetSnapSettings: (targetMode) => {
    set((s) => {
      const nextOverrides: DualDeviceSnapOverrides = {
        mobile: targetMode === 'mobile' ? {} : s.snapOverrides.mobile,
        desktop: targetMode === 'desktop' ? {} : s.snapOverrides.desktop,
      };
      saveDualSnapOverrides(nextOverrides);
      return {
        snapOverrides: nextOverrides,
        profile: resolveDeviceProfile(s.mode, nextOverrides[s.mode]),
      };
    });
  },
}));

/** 供非 React 畫布事件回呼即時同步讀取當前生效之裝置設定檔 */
export function getActiveDeviceProfile(): DeviceProfile {
  return useDeviceStore.getState().profile;
}

/** 掛載全域裝置環境自動偵測監聽（視窗尺寸、螢幕轉向、指標精度變化皆自動同步） */
export function attachDeviceAutoDetection(
  onModeChanged?: (nextMode: DeviceMode) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const sync = () => {
    const prevMode = useDeviceStore.getState().mode;
    const nextMode = useDeviceStore.getState().syncFromEnvironment();
    if (nextMode !== prevMode) {
      onModeChanged?.(nextMode);
    }
  };

  sync();

  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);

  const queries =
    typeof window.matchMedia === 'function'
      ? [
          window.matchMedia('(max-width: 767px)'),
          window.matchMedia('(pointer: coarse)'),
          window.matchMedia('(pointer: fine)'),
        ]
      : [];

  for (const mq of queries) {
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(sync);
    }
  }

  return () => {
    window.removeEventListener('resize', sync);
    window.removeEventListener('orientationchange', sync);
    for (const mq of queries) {
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', sync);
      } else if (typeof mq.removeListener === 'function') {
        mq.removeListener(sync);
      }
    }
  };
}

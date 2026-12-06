export type DeviceMode = 'mobile' | 'desktop';

/** 裝置環境快照（供純函式偵測與單元測試注入） */
export interface DeviceEnvSnapshot {
  userAgent: string;
  viewportWidth: number;
  pointerCoarse: boolean;
  pointerFine: boolean;
  maxTouchPoints: number;
}

/** 雙端獨立磁吸靈敏度設定（所有數值皆為螢幕像素 px，執行時依畫布縮放比例自動換算） */
export interface DeviceSnapProfile {
  /** 一般繪圖（直線／曲線／多邊形／端點手把）節點磁吸半徑（螢幕 px） */
  nodeSnapRadiusPx: number;
  /** 拖曳圖塊／群組兩節點結合磁吸半徑（螢幕 px） */
  objectPairSnapRadiusPx: number;
  /** 背景網點／網格交點磁吸半徑（螢幕 px） */
  gridSnapRadiusPx: number;
  /** 拉線切割工具（方式 B）端點／中點／頂點磁吸半徑（螢幕 px） */
  cutNodeSnapRadiusPx: number;
  /** 拉線切割工具（方式 B）線段／圓周交點磁吸半徑（螢幕 px） */
  cutIntersectionSnapRadiusPx: number;
  /** 拉線切割工具（方式 B）線上最近點磁吸半徑（螢幕 px） */
  cutNearestSnapRadiusPx: number;
  /** 游標附近鄰近節點亮起輔助提示範圍（螢幕 px） */
  nearbyShowRadiusPx: number;
  /** 端點／接續點優先於中點的微小加權補償（螢幕 px） */
  midpointTiePenaltyPx: number;
}

/** 雙端獨立介面佈局與互動路由參數 */
export interface DeviceLayoutProfile {
  /** 圖塊庫固定位置：手機底部單列橫向 Dock vs 電腦右側展開面板 */
  libraryPlacement: 'bottom-dock' | 'right-panel';
  /** 左側繪圖工具欄初始是否預設釘選常駐 */
  defaultDrawToolbarPinned: boolean;
  /** 圖塊庫初始是否預設展開 */
  defaultLibraryOpen: boolean;
  /** 是否啟用滑鼠懸停浮動 Tooltip */
  enableHoverTooltips: boolean;
  /** 是否顯示桌面鍵盤快捷鍵提示（如 Ctrl+Z、Esc） */
  showKeyboardHints: boolean;
  /** 是否允許滑鼠移入邊緣感應條自動展開工具欄 */
  enableEdgeHoverExpand: boolean;
  /** 是否套用行動裝置底部安全距離（env(safe-area-inset-bottom)） */
  useSafeAreaBottom: boolean;
}

export interface DeviceProfile {
  mode: DeviceMode;
  layout: DeviceLayoutProfile;
  snap: DeviceSnapProfile;
}

/** iPhone / 行動觸控模式預設磁吸靈敏度（螢幕 18~22px 寬鬆感應，確保手指相對位移輕鬆鎖定目標） */
export const DEFAULT_MOBILE_SNAP_PROFILE: DeviceSnapProfile = {
  nodeSnapRadiusPx: 20,
  objectPairSnapRadiusPx: 22,
  gridSnapRadiusPx: 18,
  cutNodeSnapRadiusPx: 20,
  cutIntersectionSnapRadiusPx: 20,
  cutNearestSnapRadiusPx: 15,
  nearbyShowRadiusPx: 104,
  midpointTiePenaltyPx: 2.5,
};

/** 電腦滑鼠模式預設磁吸靈敏度（螢幕 8~10px 精準感應，避免密集管線繪圖時過度吸扯干擾） */
export const DEFAULT_DESKTOP_SNAP_PROFILE: DeviceSnapProfile = {
  nodeSnapRadiusPx: 9,
  objectPairSnapRadiusPx: 10,
  gridSnapRadiusPx: 8,
  cutNodeSnapRadiusPx: 9,
  cutIntersectionSnapRadiusPx: 9,
  cutNearestSnapRadiusPx: 7,
  nearbyShowRadiusPx: 72,
  midpointTiePenaltyPx: 1.5,
};

export const DEFAULT_MOBILE_LAYOUT_PROFILE: DeviceLayoutProfile = {
  libraryPlacement: 'bottom-dock',
  defaultDrawToolbarPinned: false,
  defaultLibraryOpen: false,
  enableHoverTooltips: false,
  showKeyboardHints: false,
  enableEdgeHoverExpand: false,
  useSafeAreaBottom: true,
};

export const DEFAULT_DESKTOP_LAYOUT_PROFILE: DeviceLayoutProfile = {
  libraryPlacement: 'right-panel',
  defaultDrawToolbarPinned: true,
  defaultLibraryOpen: true,
  enableHoverTooltips: true,
  showKeyboardHints: true,
  enableEdgeHoverExpand: true,
  useSafeAreaBottom: false,
};

export const SNAP_RADIUS_LIMITS: Record<DeviceMode, { min: number; max: number }> = {
  mobile: { min: 10, max: 36 },
  desktop: { min: 4, max: 22 },
};

/** 擷取目前瀏覽器執行環境快照（無 DOM／Node 測試環境自動降級為桌面預設） */
export function getBrowserDeviceEnv(): DeviceEnvSnapshot {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      userAgent: '',
      viewportWidth: 1280,
      pointerCoarse: false,
      pointerFine: true,
      maxTouchPoints: 0,
    };
  }
  const hasMatchMedia = typeof window.matchMedia === 'function';
  return {
    userAgent: navigator.userAgent || '',
    viewportWidth: window.innerWidth || 1280,
    pointerCoarse: hasMatchMedia ? window.matchMedia('(pointer: coarse)').matches : false,
    pointerFine: hasMatchMedia ? window.matchMedia('(pointer: fine)').matches : true,
    maxTouchPoints: typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0,
  };
}

/**
 * 純自動裝置模式判定引擎（零手動切換開關）：
 * 1. User-Agent 含 iPhone / iPod（涵蓋 iOS Chrome 與 Safari）→ 強制 mobile（橫屏寬度 ≥ 768px 亦維持手機介面）
 * 2. 視窗寬度 < 768px 且具備粗略觸控指標（pointer: coarse 或 maxTouchPoints > 0）→ mobile
 * 3. 其餘（Windows / 桌面系統、細緻滑鼠指標或寬螢幕）→ desktop
 */
export function detectDeviceMode(env: DeviceEnvSnapshot = getBrowserDeviceEnv()): DeviceMode {
  if (/\b(iPhone|iPod)\b/i.test(env.userAgent)) {
    return 'mobile';
  }
  if (env.viewportWidth < 768 && (env.pointerCoarse || env.maxTouchPoints > 0)) {
    return 'mobile';
  }
  return 'desktop';
}

function clampSnapValue(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

/** 依據裝置模式與該端獨立微調值，組裝完整且受邊界保護的 DeviceProfile */
export function resolveDeviceProfile(
  mode: DeviceMode,
  snapOverrides?: Partial<DeviceSnapProfile>
): DeviceProfile {
  const baseSnap = mode === 'mobile' ? DEFAULT_MOBILE_SNAP_PROFILE : DEFAULT_DESKTOP_SNAP_PROFILE;
  const baseLayout = mode === 'mobile' ? DEFAULT_MOBILE_LAYOUT_PROFILE : DEFAULT_DESKTOP_LAYOUT_PROFILE;
  const limits = SNAP_RADIUS_LIMITS[mode];

  if (!snapOverrides) {
    return {
      mode,
      layout: { ...baseLayout },
      snap: { ...baseSnap },
    };
  }

  const nodeSnapRadiusPx = clampSnapValue(
    snapOverrides.nodeSnapRadiusPx,
    baseSnap.nodeSnapRadiusPx,
    limits.min,
    limits.max
  );
  const objectPairSnapRadiusPx = clampSnapValue(
    snapOverrides.objectPairSnapRadiusPx,
    baseSnap.objectPairSnapRadiusPx,
    limits.min,
    limits.max + 4
  );
  const gridSnapRadiusPx = clampSnapValue(
    snapOverrides.gridSnapRadiusPx,
    baseSnap.gridSnapRadiusPx,
    limits.min,
    limits.max
  );
  const cutNodeSnapRadiusPx = clampSnapValue(
    snapOverrides.cutNodeSnapRadiusPx,
    baseSnap.cutNodeSnapRadiusPx,
    limits.min,
    limits.max
  );
  const cutIntersectionSnapRadiusPx = clampSnapValue(
    snapOverrides.cutIntersectionSnapRadiusPx,
    baseSnap.cutIntersectionSnapRadiusPx,
    limits.min,
    limits.max
  );
  const cutNearestSnapRadiusPx = clampSnapValue(
    snapOverrides.cutNearestSnapRadiusPx,
    baseSnap.cutNearestSnapRadiusPx,
    Math.max(4, limits.min - 2),
    limits.max
  );
  const nearbyShowRadiusPx = clampSnapValue(
    snapOverrides.nearbyShowRadiusPx,
    baseSnap.nearbyShowRadiusPx,
    40,
    160
  );
  const midpointTiePenaltyPx =
    typeof snapOverrides.midpointTiePenaltyPx === 'number' &&
    Number.isFinite(snapOverrides.midpointTiePenaltyPx)
      ? Math.max(0.5, Math.min(6, snapOverrides.midpointTiePenaltyPx))
      : baseSnap.midpointTiePenaltyPx;

  return {
    mode,
    layout: { ...baseLayout },
    snap: {
      nodeSnapRadiusPx,
      objectPairSnapRadiusPx,
      gridSnapRadiusPx,
      cutNodeSnapRadiusPx,
      cutIntersectionSnapRadiusPx,
      cutNearestSnapRadiusPx,
      nearbyShowRadiusPx,
      midpointTiePenaltyPx,
    },
  };
}

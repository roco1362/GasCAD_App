export const FAVORITE_COLORS_STORAGE_KEY = 'giso_favorite_colors_v1';
export const MAX_RECENT_COLORS = 8;
export const MAX_PINNED_COLORS = 8;

export interface FavoriteColorsState {
  /** 已釘選常駐的常用色（排在佇列最前，不會被新選取的顏色淘汰） */
  pinned: string[];
  /** 最近使用的顏色（LRU 順序：最新排最前，最多 MAX_RECENT_COLORS 色，不與 pinned 重複） */
  recent: string[];
}

export const EMPTY_FAVORITE_COLORS_STATE: FavoriteColorsState = {
  pinned: [],
  recent: [],
};

const HEX_6_RE = /^#?([0-9a-f]{6})$/i;
const HEX_3_RE = /^#?([0-9a-f]{3})$/i;

/**
 * 將任意輸入色碼正規化為小寫 `#rrggbb`；支援 `#RGB`、`RGB`、`#RRGGBB`、`RRGGBB`。
 * 若格式無效則回傳 `null`。
 */
export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const m6 = HEX_6_RE.exec(trimmed);
  if (m6) {
    return `#${m6[1].toLowerCase()}`;
  }

  const m3 = HEX_3_RE.exec(trimmed);
  if (m3) {
    const [r, g, b] = m3[1].toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }

  return null;
}

/** 格式化顯示用色碼（大寫 `#RRGGBB`），無效時回傳空字串 */
export function formatHexDisplay(raw: string | null | undefined): string {
  const normalized = normalizeHexColor(raw);
  return normalized ? normalized.toUpperCase() : '';
}

/** 驗證與正規化持久化資料，去除重複並強制容量上限 */
export function sanitizeFavoriteColorsState(raw: unknown): FavoriteColorsState {
  if (!raw || typeof raw !== 'object') {
    return { pinned: [], recent: [] };
  }
  const obj = raw as { pinned?: unknown; recent?: unknown };
  const pinned: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(obj.pinned)) {
    for (const item of obj.pinned) {
      if (pinned.length >= MAX_PINNED_COLORS) break;
      const hex = normalizeHexColor(typeof item === 'string' ? item : null);
      if (hex && !seen.has(hex)) {
        seen.add(hex);
        pinned.push(hex);
      }
    }
  }

  const recent: string[] = [];
  if (Array.isArray(obj.recent)) {
    for (const item of obj.recent) {
      if (recent.length >= MAX_RECENT_COLORS) break;
      const hex = normalizeHexColor(typeof item === 'string' ? item : null);
      if (hex && !seen.has(hex)) {
        seen.add(hex);
        recent.push(hex);
      }
    }
  }

  return { pinned, recent };
}

/**
 * 記錄最近使用顏色至常用色佇列（LRU：最新排最前，滿上限淘汰最舊色）。
 * 若該色已在釘選清單中則維持釘選位置，不重複加入 recent。
 */
export function recordRecentColor(
  state: FavoriteColorsState,
  rawHex: string
): FavoriteColorsState {
  const hex = normalizeHexColor(rawHex);
  if (!hex) return state;

  if (state.pinned.includes(hex)) {
    return state;
  }

  if (state.recent[0] === hex) {
    return state;
  }

  const nextRecent = [hex, ...state.recent.filter((c) => c !== hex)].slice(0, MAX_RECENT_COLORS);
  return {
    pinned: state.pinned,
    recent: nextRecent,
  };
}

/**
 * 切換指定顏色的釘選狀態：
 * - 未釘選 → 釘選並移至 pinned 最前（若原本在 recent 則自 recent 移除）
 * - 已釘選 → 取消釘選並退回 recent 最前，避免誤點立即消失
 */
export function togglePinColor(
  state: FavoriteColorsState,
  rawHex: string
): FavoriteColorsState {
  const hex = normalizeHexColor(rawHex);
  if (!hex) return state;

  if (state.pinned.includes(hex)) {
    const nextPinned = state.pinned.filter((c) => c !== hex);
    const nextRecent = [hex, ...state.recent.filter((c) => c !== hex)].slice(0, MAX_RECENT_COLORS);
    return {
      pinned: nextPinned,
      recent: nextRecent,
    };
  }

  const nextPinned = [hex, ...state.pinned.filter((c) => c !== hex)].slice(0, MAX_PINNED_COLORS);
  const nextRecent = state.recent.filter((c) => c !== hex);
  return {
    pinned: nextPinned,
    recent: nextRecent,
  };
}

/** 自常用色佇列（含釘選與最近使用）移除單一顏色 */
export function removeFavoriteColor(
  state: FavoriteColorsState,
  rawHex: string
): FavoriteColorsState {
  const hex = normalizeHexColor(rawHex);
  if (!hex) return state;

  const hasPinned = state.pinned.includes(hex);
  const hasRecent = state.recent.includes(hex);
  if (!hasPinned && !hasRecent) return state;

  return {
    pinned: hasPinned ? state.pinned.filter((c) => c !== hex) : state.pinned,
    recent: hasRecent ? state.recent.filter((c) => c !== hex) : state.recent,
  };
}

/** 清空最近使用紀錄（保留所有已釘選常用色） */
export function clearRecentColors(state: FavoriteColorsState): FavoriteColorsState {
  if (state.recent.length === 0) return state;
  return {
    pinned: state.pinned,
    recent: [],
  };
}

export function loadFavoriteColorsState(): FavoriteColorsState {
  if (typeof localStorage === 'undefined') {
    return { pinned: [], recent: [] };
  }
  try {
    const raw = localStorage.getItem(FAVORITE_COLORS_STORAGE_KEY);
    if (!raw) return { pinned: [], recent: [] };
    return sanitizeFavoriteColorsState(JSON.parse(raw));
  } catch {
    return { pinned: [], recent: [] };
  }
}

export function saveFavoriteColorsState(state: FavoriteColorsState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FAVORITE_COLORS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota/privacy errors
  }
}

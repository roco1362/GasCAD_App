import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../store/useUiStore';
import {
  clearRecentColors,
  EMPTY_FAVORITE_COLORS_STATE,
  FAVORITE_COLORS_STORAGE_KEY,
  formatHexDisplay,
  loadFavoriteColorsState,
  MAX_PINNED_COLORS,
  MAX_RECENT_COLORS,
  normalizeHexColor,
  recordRecentColor,
  removeFavoriteColor,
  sanitizeFavoriteColorsState,
  togglePinColor,
} from './favoriteColors';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

describe('常用色佇列（favoriteColors）與 useUiStore 持久化整合', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
    useUiStore.setState({
      favoriteColors: { pinned: [], recent: [] },
    });
  });

  it('normalizeHexColor 與 formatHexDisplay 正確處理 #RGB、RGB、#RRGGBB、大小寫與無效輸入', () => {
    expect(normalizeHexColor('#1D4ED8')).toBe('#1d4ed8');
    expect(normalizeHexColor('  dc2626  ')).toBe('#dc2626');
    expect(normalizeHexColor('#f0A')).toBe('#ff00aa');
    expect(normalizeHexColor('0f9')).toBe('#00ff99');
    expect(normalizeHexColor('#12345')).toBeNull();
    expect(normalizeHexColor('not-a-color')).toBeNull();
    expect(normalizeHexColor('')).toBeNull();
    expect(normalizeHexColor(null)).toBeNull();

    expect(formatHexDisplay('#0f172a')).toBe('#0F172A');
    expect(formatHexDisplay('abc')).toBe('#AABBCC');
    expect(formatHexDisplay('invalid')).toBe('');
  });

  it('recordRecentColor 依 LRU 排序、不重複且自動淘汰超過上限的最舊色', () => {
    let state = EMPTY_FAVORITE_COLORS_STATE;
    const palette = [
      '#111111',
      '#222222',
      '#333333',
      '#444444',
      '#555555',
      '#666666',
      '#777777',
      '#888888',
      '#999999',
    ];
    for (const hex of palette) {
      state = recordRecentColor(state, hex);
    }

    expect(state.recent).toHaveLength(MAX_RECENT_COLORS);
    expect(state.recent[0]).toBe('#999999');
    expect(state.recent).not.toContain('#111111');

    // 重新選到舊色時移至最前面且不重複
    state = recordRecentColor(state, '#444444');
    expect(state.recent[0]).toBe('#444444');
    expect(state.recent.filter((c) => c === '#444444')).toHaveLength(1);
    expect(state.recent).toHaveLength(MAX_RECENT_COLORS);
  });

  it('togglePinColor 釘選時移至 pinned 且不會被新記錄淘汰，取消釘選時退回 recent 最前', () => {
    let state = recordRecentColor(EMPTY_FAVORITE_COLORS_STATE, '#aa1122');
    state = recordRecentColor(state, '#bb2233');

    // 釘選 #aa1122
    state = togglePinColor(state, '#aa1122');
    expect(state.pinned).toEqual(['#aa1122']);
    expect(state.recent).toEqual(['#bb2233']);

    // 再次記錄已釘選色不應重複出現在 recent
    const afterReRecord = recordRecentColor(state, '#AA1122');
    expect(afterReRecord).toBe(state);

    // 連續新增超過上限的新色，已釘選色不受影響
    for (let i = 0; i < MAX_RECENT_COLORS + 3; i++) {
      state = recordRecentColor(state, `#0000${i.toString(16).padStart(2, '0')}`);
    }
    expect(state.pinned).toEqual(['#aa1122']);
    expect(state.recent).toHaveLength(MAX_RECENT_COLORS);

    // 取消釘選應退回 recent 最前
    state = togglePinColor(state, '#aa1122');
    expect(state.pinned).toEqual([]);
    expect(state.recent[0]).toBe('#aa1122');
  });

  it('removeFavoriteColor 與 clearRecentColors 正確移除單色或保留釘選清空最近', () => {
    let state = EMPTY_FAVORITE_COLORS_STATE;
    state = togglePinColor(state, '#123456');
    state = recordRecentColor(state, '#abcdef');
    state = recordRecentColor(state, '#654321');

    state = removeFavoriteColor(state, '#abcdef');
    expect(state.recent).toEqual(['#654321']);
    expect(state.pinned).toEqual(['#123456']);

    state = clearRecentColors(state);
    expect(state.recent).toEqual([]);
    expect(state.pinned).toEqual(['#123456']);

    state = removeFavoriteColor(state, '#123456');
    expect(state.pinned).toEqual([]);
  });

  it('sanitizeFavoriteColorsState 去除無效值、重複色並遵守容量上限', () => {
    const tooManyPinned = Array.from(
      { length: MAX_PINNED_COLORS + 3 },
      (_, i) => `#1000${i.toString(16).padStart(2, '0')}`
    );
    const sanitized = sanitizeFavoriteColorsState({
      pinned: ['#FFF', '#ffffff', 'bad', ...tooManyPinned],
      recent: ['#ffffff', '#0f0', '#00ff00', 123, '#223344'],
    });

    expect(sanitized.pinned).toHaveLength(MAX_PINNED_COLORS);
    expect(sanitized.pinned[0]).toBe('#ffffff');
    expect(sanitized.recent).toEqual(['#00ff00', '#223344']);
  });

  it('useUiStore 動作會即時同步並持久化至 localStorage', () => {
    useUiStore.getState().recordFavoriteColor('#8b2635');
    useUiStore.getState().recordFavoriteColor('#1e3a8a');
    useUiStore.getState().togglePinFavoriteColor('#8b2635');

    expect(useUiStore.getState().favoriteColors).toEqual({
      pinned: ['#8b2635'],
      recent: ['#1e3a8a'],
    });

    const raw = localStorage.getItem(FAVORITE_COLORS_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(loadFavoriteColorsState()).toEqual({
      pinned: ['#8b2635'],
      recent: ['#1e3a8a'],
    });

    useUiStore.getState().clearRecentFavoriteColors();
    expect(loadFavoriteColorsState()).toEqual({
      pinned: ['#8b2635'],
      recent: [],
    });

    useUiStore.getState().removeFavoriteColor('#8b2635');
    expect(loadFavoriteColorsState()).toEqual({
      pinned: [],
      recent: [],
    });
  });
});

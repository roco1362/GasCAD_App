import { beforeEach, describe, expect, it } from 'vitest';
import { LIB_STORAGE_KEY } from '../services/storage/persistence';
import type { CustomBlockRecord } from '../types/block';
import { useLibraryStore } from './useLibraryStore';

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

describe('圖塊庫拖曳排序與重開持久化保存', () => {
  beforeEach(() => {
    const mem = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mem,
      configurable: true,
      writable: true,
    });
    useLibraryStore.setState({
      loaded: false,
      activeCategory: 'FAVORITES',
      searchQuery: '',
      favorites: ['pe_pipe_iso', 'pe_elbow_90', 'pe_ball_valve', 'valve_box_small'],
      deletedBuiltinIds: [],
      customBlocks: [],
      categoryOrder: {},
    });
  });

  it('在圖塊區內上下移動拖曳排序能正確更新位置並永久記錄', () => {
    const store = useLibraryStore.getState();

    // 將第 0 項往下移到第 3 槽位（索引 2 後方）
    store.reorderBlock('pe_pipe_iso', 'FAVORITES', 3);
    expect(useLibraryStore.getState().getVisibleBlocks().map((b) => b.id)).toEqual([
      'pe_elbow_90',
      'pe_ball_valve',
      'pe_pipe_iso',
      'valve_box_small',
    ]);

    // 將最後一項往上移到第 0 槽位
    store.reorderBlock('valve_box_small', 'FAVORITES', 0);
    expect(useLibraryStore.getState().getVisibleBlocks().map((b) => b.id)).toEqual([
      'valve_box_small',
      'pe_elbow_90',
      'pe_ball_valve',
      'pe_pipe_iso',
    ]);

    // 確認同步寫入本機儲存
    const raw = localStorage.getItem(LIB_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).favorites[0]).toBe('valve_box_small');
  });

  it('新增自訂圖塊並排序後，模擬重開軟體重新 hydrate 不會消失', async () => {
    const store = useLibraryStore.getState();
    const custom: CustomBlockRecord = {
      id: 'custom_test_999',
      name: '自訂球閥組',
      category: 'PE',
      svgTemplate: '<g><circle cx="0" cy="0" r="10" stroke="#dc2626" fill="none" /></g>',
      ports: [{ x: -10, y: 0 }, { x: 10, y: 0 }],
      customBounds: { width: 20, height: 20 },
      createdAt: new Date().toISOString(),
    };

    store.insertCustomBlock(custom, 'FAVORITES', 1);
    store.reorderBlock('custom_test_999', 'FAVORITES', 0);

    // 模擬關閉並重新開啟軟體（先清空記憶體狀態，再呼叫 hydrate）
    useLibraryStore.setState({
      loaded: false,
      favorites: [],
      customBlocks: [],
      categoryOrder: {},
    });

    await useLibraryStore.getState().hydrate();

    const after = useLibraryStore.getState();
    expect(after.customBlocks.some((b) => b.id === 'custom_test_999')).toBe(true);
    expect(after.getVisibleBlocks()[0].id).toBe('custom_test_999');

    // 切到 PE 分類也同樣找得到該永久自訂圖塊
    after.setActiveCategory('PE');
    expect(useLibraryStore.getState().getVisibleBlocks()[0].id).toBe('custom_test_999');
  });
});

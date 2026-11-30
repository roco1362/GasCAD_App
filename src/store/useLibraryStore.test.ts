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
      blockGroups: [],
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

  it('常用區固定只保留單獨圖塊、不可建立圖塊群；其他分類支援合併、封面固定、群內排序與移出自動解散', () => {
    const store = useLibraryStore.getState();

    // 常用區（FAVORITES）禁止合併成圖塊群
    expect(store.mergeIntoGroup('pe_elbow_90', 'pe_pipe_iso', 'FAVORITES')).toBeNull();
    expect(useLibraryStore.getState().blockGroups).toHaveLength(0);

    // 切至 PE 分類進行圖塊群編組
    useLibraryStore.getState().setActiveCategory('PE');
    const peCountBefore = useLibraryStore.getState().getVisibleEntries().length;

    // 將 pe_elbow_90 拖疊到 pe_pipe_iso 中央合併成群（目標 pe_pipe_iso 固定當封面）
    const grp = useLibraryStore.getState().mergeIntoGroup('pe_elbow_90', 'pe_pipe_iso', 'PE');
    expect(grp).not.toBeNull();
    expect(grp!.memberIds).toEqual(['pe_pipe_iso', 'pe_elbow_90']);

    // 再把 pe_ball_valve 加入該群
    const grp2 = useLibraryStore.getState().mergeIntoGroup('pe_ball_valve', grp!.id, 'PE');
    expect(grp2!.memberIds).toEqual(['pe_pipe_iso', 'pe_elbow_90', 'pe_ball_valve']);

    // 3 顆合成 1 群後，右側清單項目總數減少 2
    const entries = useLibraryStore.getState().getVisibleEntries();
    expect(entries).toHaveLength(peCountBefore - 2);
    const groupEntry = entries.find((e) => e.kind === 'group' && e.entryId === grp!.id);
    expect(groupEntry).toBeDefined();
    if (groupEntry && groupEntry.kind === 'group') {
      expect(groupEntry.members.map((m) => m.id)).toEqual([
        'pe_pipe_iso',
        'pe_elbow_90',
        'pe_ball_valve',
      ]);
    }

    // 展開列內拖曳排序：把 pe_ball_valve 拖到第 0 格成為新封面
    useLibraryStore.getState().reorderGroupMember(grp!.id, 'pe_ball_valve', 0);
    const afterReorder = useLibraryStore
      .getState()
      .getVisibleEntries()
      .find((e) => e.kind === 'group' && e.entryId === grp!.id);
    expect(afterReorder?.kind).toBe('group');
    if (afterReorder && afterReorder.kind === 'group') {
      expect(afterReorder.members[0].id).toBe('pe_ball_valve');
    }

    // 移出一顆剩 2 顆仍維持群組；再移出一顆剩 1 顆自動解散
    useLibraryStore.getState().removeBlockFromGroup(grp!.id, 'pe_elbow_90');
    expect(useLibraryStore.getState().blockGroups).toHaveLength(1);
    useLibraryStore.getState().removeBlockFromGroup(grp!.id, 'pe_pipe_iso');
    expect(useLibraryStore.getState().blockGroups).toHaveLength(0);
    expect(useLibraryStore.getState().getVisibleEntries()).toHaveLength(peCountBefore);
  });

  it('圖塊群支援內建與自訂圖塊混合成群，重開 hydrate 與 .gisolib 匯出入皆永久保留', async () => {
    const store = useLibraryStore.getState();
    const custom: CustomBlockRecord = {
      id: 'custom_mix_1',
      name: '自訂混搭管件',
      category: 'PE',
      svgTemplate: '<g><line x1="-15" y1="0" x2="15" y2="0" stroke="#dc2626" stroke-width="2" /></g>',
      createdAt: new Date().toISOString(),
    };
    store.setActiveCategory('PE');
    store.insertCustomBlock(custom, 'PE', 0);
    const grp = useLibraryStore.getState().mergeIntoGroup('custom_mix_1', 'pe_pipe_iso', 'PE');
    expect(grp).not.toBeNull();

    const exported = useLibraryStore.getState().exportPayload();
    expect(exported.blockGroups).toHaveLength(1);
    expect(exported.blockGroups![0].memberIds).toEqual(['pe_pipe_iso', 'custom_mix_1']);

    // 模擬重開清空記憶體並 hydrate
    useLibraryStore.setState({
      loaded: false,
      favorites: [],
      customBlocks: [],
      categoryOrder: {},
      blockGroups: [],
    });
    await useLibraryStore.getState().hydrate();

    const restored = useLibraryStore.getState();
    expect(restored.blockGroups).toHaveLength(1);
    expect(restored.blockGroups[0].memberIds).toEqual(['pe_pipe_iso', 'custom_mix_1']);

    // 驗證匯入 .gisolib 能還原圖塊群
    useLibraryStore.setState({
      favorites: [],
      customBlocks: [],
      categoryOrder: {},
      blockGroups: [],
    });
    useLibraryStore.getState().importPayload(exported, false);
    expect(useLibraryStore.getState().blockGroups).toHaveLength(1);
    expect(useLibraryStore.getState().blockGroups[0].memberIds).toEqual(['pe_pipe_iso', 'custom_mix_1']);
  });
});

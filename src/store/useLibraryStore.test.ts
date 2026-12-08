import { beforeEach, describe, expect, it } from 'vitest';
import { LIB_STORAGE_KEY } from '../services/storage/persistence';
import type { CustomBlockRecord } from '../types/block';
import type { SavedProject } from '../types/project';
import { useEditorStore } from './useEditorStore';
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
      revision: 0,
      activeCategory: 'FAVORITES',
      favorites: ['pe_pipe_iso', 'pe_elbow_90', 'pe_ball_valve', 'valve_box_small'],
      deletedBuiltinIds: [],
      customBlocks: [],
      categoryOrder: {},
      blockGroups: [],
      customCategories: [],
      deletedBuiltinCategoryIds: [],
      blockMetadata: {},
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

  it('可新增、改名、刪除自訂圖塊類別，並完整支援置入圖塊、合併成群與永久保存', async () => {
    const store = useLibraryStore.getState();

    // 不可與內建類別重複或為空白
    expect(store.addCustomCategory('   ')).toBeNull();
    expect(store.addCustomCategory('PE管')).toBeNull();

    // 新增自訂類別後自動切換至該類別
    const cat = store.addCustomCategory('閥類配件');
    expect(cat).not.toBeNull();
    expect(useLibraryStore.getState().activeCategory).toBe(cat!.id);
    expect(useLibraryStore.getState().customCategories).toHaveLength(1);
    expect(useLibraryStore.getState().addCustomCategory('閥類配件')).toBeNull();

    // 拖入兩顆自訂圖塊至新類別並合併成群
    const b1: CustomBlockRecord = {
      id: 'custom_cat_b1',
      name: '自訂閥1',
      category: cat!.id,
      svgTemplate: '<g><circle cx="0" cy="0" r="8" stroke="#dc2626" fill="none" /></g>',
      createdAt: new Date().toISOString(),
    };
    const b2: CustomBlockRecord = {
      id: 'custom_cat_b2',
      name: '自訂閥2',
      category: cat!.id,
      svgTemplate: '<g><rect x="-8" y="-8" width="16" height="16" stroke="#dc2626" fill="none" /></g>',
      createdAt: new Date().toISOString(),
    };
    useLibraryStore.getState().insertCustomBlock(b1, cat!.id, 0);
    useLibraryStore.getState().insertCustomBlock(b2, cat!.id, 1);
    expect(useLibraryStore.getState().getVisibleEntries()).toHaveLength(2);

    const grp = useLibraryStore.getState().mergeIntoGroup(b2.id, b1.id, cat!.id);
    expect(grp).not.toBeNull();
    expect(useLibraryStore.getState().getVisibleEntries()).toHaveLength(1);

    // 改名驗證
    expect(useLibraryStore.getState().renameCustomCategory(cat!.id, '特殊閥類')).toBe(true);
    expect(useLibraryStore.getState().customCategories[0].name).toBe('特殊閥類');

    // 模擬重開 hydrate 仍完整保留自訂類別、圖塊與群組
    useLibraryStore.setState({
      loaded: false,
      customCategories: [],
      customBlocks: [],
      blockGroups: [],
      categoryOrder: {},
    });
    await useLibraryStore.getState().hydrate();
    expect(useLibraryStore.getState().customCategories).toHaveLength(1);
    expect(useLibraryStore.getState().customCategories[0].name).toBe('特殊閥類');
    expect(useLibraryStore.getState().customBlocks).toHaveLength(2);
    expect(useLibraryStore.getState().blockGroups).toHaveLength(1);

    // 刪除自訂類別會自動切回常用並清理該類別圖塊與群組
    useLibraryStore.getState().setActiveCategory(cat!.id);
    useLibraryStore.getState().deleteCustomCategory(cat!.id);
    expect(useLibraryStore.getState().customCategories).toHaveLength(0);
    expect(useLibraryStore.getState().activeCategory).toBe('FAVORITES');
    expect(useLibraryStore.getState().customBlocks).toHaveLength(0);
    expect(useLibraryStore.getState().blockGroups).toHaveLength(0);

    // 清空並刪除內建類別（例如 GPS）後永久隱藏，自動切回常用，且日後可重新新增同名類別
    useLibraryStore.getState().setActiveCategory('GPS');
    useLibraryStore.getState().deleteCategory('GPS');
    expect(useLibraryStore.getState().deletedBuiltinCategoryIds).toContain('GPS');
    expect(useLibraryStore.getState().activeCategory).toBe('FAVORITES');

    // 常用區（FAVORITES）不可被刪除
    useLibraryStore.getState().deleteCategory('FAVORITES');
    expect(useLibraryStore.getState().deletedBuiltinCategoryIds).not.toContain('FAVORITES');

    // 刪除 GPS 後允許以同名重新建立自訂類別
    const recreated = useLibraryStore.getState().addCustomCategory('GPS');
    expect(recreated).not.toBeNull();
    expect(recreated!.name).toBe('GPS');
  });

  it('更動圖塊類別會永久記憶，重開軟體與切換不同檔案皆會還原各自上次使用的類別', async () => {
    const store = useLibraryStore.getState();

    // 1. 切換至 GIP 管，驗證寫入本機儲存且重開 hydrate 會還原
    store.setActiveCategory('GIP');
    expect(useLibraryStore.getState().activeCategory).toBe('GIP');

    const raw = localStorage.getItem(LIB_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).activeCategory).toBe('GIP');

    useLibraryStore.setState({ loaded: false, activeCategory: 'FAVORITES' });
    await useLibraryStore.getState().hydrate();
    expect(useLibraryStore.getState().activeCategory).toBe('GIP');

    // 2. 新增自訂類別並模擬檔案 A / 檔案 B 各自記錄不同類別
    const customCat = useLibraryStore.getState().addCustomCategory('專管配件');
    expect(customCat).not.toBeNull();

    const makeProject = (id: string, lastLibraryCategory?: string): SavedProject => ({
      id,
      name: id,
      status: 'PENDING',
      updatedAt: '2026-12-01T00:00:00Z',
      payload: {
        format: 'GISO_PROJECT',
        version: '4.0',
        canvasSize: 'INFINITE',
        scaleCm: 1,
        scaleM: 1,
        nextId: 1,
        nextGroupId: 1,
        elements: [],
        workspaceMode: 'STAMP',
        lastLibraryCategory,
        drawElements: [],
        stampElements: [],
      },
    });

    // 開啟檔案 A（原為 GIP），作業時改為自訂類別並存檔
    const projA = makeProject('proj_a', 'GIP');
    useEditorStore.getState().loadProject(projA, []);
    useLibraryStore.getState().restoreCategoryForProject(projA.payload.lastLibraryCategory);
    expect(useLibraryStore.getState().activeCategory).toBe('GIP');

    useLibraryStore.getState().setActiveCategory(customCat!.id);
    const savedPayloadA = useEditorStore
      .getState()
      .buildPayload(useLibraryStore.getState().activeCategory);
    expect(savedPayloadA.lastLibraryCategory).toBe(customCat!.id);

    // 切換開啟檔案 B（記錄為 PE），右側類別切為 PE
    const projB = makeProject('proj_b', 'PE');
    useEditorStore.getState().loadProject(projB, []);
    useLibraryStore.getState().restoreCategoryForProject(projB.payload.lastLibraryCategory);
    expect(useLibraryStore.getState().activeCategory).toBe('PE');

    // 再次開啟檔案 A，會自動記起上次作業時的自訂類別
    const reopenedA: SavedProject = { ...projA, payload: savedPayloadA };
    useEditorStore.getState().loadProject(reopenedA, []);
    useLibraryStore.getState().restoreCategoryForProject(reopenedA.payload.lastLibraryCategory);
    expect(useLibraryStore.getState().activeCategory).toBe(customCat!.id);

    // 若開啟尚未記錄類別的舊檔／新檔，保留目前有效類別
    const legacyProj = makeProject('proj_legacy', undefined);
    useLibraryStore.getState().restoreCategoryForProject(legacyProj.payload.lastLibraryCategory);
    expect(useLibraryStore.getState().activeCategory).toBe(customCat!.id);

    // 若該檔案記錄的自訂類別日後已被刪除，安全退回常用（FAVORITES）
    useLibraryStore.getState().deleteCustomCategory(customCat!.id);
    expect(useLibraryStore.getState().activeCategory).toBe('FAVORITES');
    useLibraryStore.getState().restoreCategoryForProject(savedPayloadA.lastLibraryCategory);
    expect(useLibraryStore.getState().activeCategory).toBe('FAVORITES');
  });

  it('圖塊群的 6 項物料屬性（名稱、前3碼、後6碼、分類、單位、規格）自動套用至全群成員，且個別圖塊可微調', () => {
    const store = useLibraryStore.getState();
    store.setActiveCategory('PE');

    const grp = store.mergeIntoGroup('pe_elbow_45', 'pe_elbow_90', 'PE');
    expect(grp).not.toBeNull();

    // 在圖塊群層級設定一次 6 項物料屬性
    expect(
      useLibraryStore.getState().updateBlockGroupBaseAttributes(grp!.id, {
        name: 'PE 電融彎頭',
        partCodePrefix: 'a02',
        partCodeSuffix: '000025',
        category: 'PE',
        measureMode: 'UNIT',
        spec: 'Ø32',
        hasMaterialAttrs: true,
      })
    ).toBe(true);

    // 群內全體成員自動繼承 6 項物料屬性
    const def90 = useLibraryStore.getState().getBlockEffectiveDefaults('pe_elbow_90');
    const def45 = useLibraryStore.getState().getBlockEffectiveDefaults('pe_elbow_45');

    expect(def90.blockName).toBe('PE 電融彎頭');
    expect(def45.blockName).toBe('PE 電融彎頭');
    expect(def90.partCodePrefix).toBe('A02');
    expect(def45.partCodePrefix).toBe('A02');
    expect(def90.partCodeSuffix).toBe('000025');
    expect(def45.partCodeSuffix).toBe('000025');
    expect(def90.partCode).toBe('A02-000025');
    expect(def45.partCode).toBe('A02-000025');
    expect(def90.blockCategory).toBe('PE');
    expect(def45.blockCategory).toBe('PE');
    expect(def90.measureMode).toBe('UNIT');
    expect(def45.measureMode).toBe('UNIT');
    expect(def90.diameter).toBe('Ø32');
    expect(def45.diameter).toBe('Ø32');
    expect(def90.hasMaterialAttrs).toBe(true);
    expect(def90.installStatus).toBe('NEW');
    expect(def90.strokeColor).toBe('#dc2626');

    // 個別圖塊仍可獨立微調，不影響群組其他成員
    useLibraryStore.getState().updateBlockMetadata('pe_elbow_45', {
      partCodePrefix: 'A05',
      defaultColor: '#1d4ed8',
    });
    const updated90 = useLibraryStore.getState().getBlockEffectiveDefaults('pe_elbow_90');
    const updated45 = useLibraryStore.getState().getBlockEffectiveDefaults('pe_elbow_45');
    expect(updated90.partCodePrefix).toBe('A02');
    expect(updated45.partCodePrefix).toBe('A05');
    expect(updated45.installStatus).toBe('EXISTING');
    expect(updated45.strokeColor).toBe('#1d4ed8');
  });

  it('任何時候建立的自訂圖塊、圖塊群與屬性在重啟 hydrate 後完整保留，且支援跨分頁同步', async () => {
    const b1: CustomBlockRecord = {
      id: 'custom_persist_1',
      name: '自訂閥件A',
      category: 'PE',
      svgTemplate: '<g><line x1="-12" y1="0" x2="12" y2="0" stroke="#dc2626" /></g>',
      createdAt: '2026-12-01T12:00:00Z',
    };
    const b2: CustomBlockRecord = {
      id: 'custom_persist_2',
      name: '自訂閥件B',
      category: 'PE',
      svgTemplate: '<g><circle cx="0" cy="0" r="8" stroke="#dc2626" fill="none" /></g>',
      createdAt: '2026-12-01T12:00:01Z',
    };

    useLibraryStore.getState().setActiveCategory('PE');
    useLibraryStore.getState().insertCustomBlock(b1, 'PE', 0);
    useLibraryStore.getState().insertCustomBlock(b2, 'PE', 1);
    const grp = useLibraryStore.getState().mergeIntoGroup(b2.id, b1.id, 'PE');
    expect(grp).not.toBeNull();
    useLibraryStore.getState().renameBlockGroup(grp!.id, '永久閥件群');
    useLibraryStore.getState().updateBlockMetadata(b1.id, { partCode: 'V-001', spec: 'Ø25' });
    useLibraryStore.getState().flushToStorage();

    // 模擬完全重啟（記憶體清空）後重新 hydrate
    useLibraryStore.setState({
      loaded: false,
      revision: 0,
      activeCategory: 'FAVORITES',
      customBlocks: [],
      blockGroups: [],
      blockMetadata: {},
      categoryOrder: {},
    });
    await useLibraryStore.getState().hydrate();

    const restored = useLibraryStore.getState();
    expect(restored.customBlocks.map((b) => b.id)).toContain('custom_persist_1');
    expect(restored.customBlocks.map((b) => b.id)).toContain('custom_persist_2');
    expect(restored.blockGroups).toHaveLength(1);
    expect(restored.blockGroups[0].name).toBe('永久閥件群');
    expect(restored.blockMetadata[b1.id]?.partCode).toBe('V-001');
    expect(restored.revision).toBeGreaterThan(0);

    // 模擬另一分頁寫入更高 revision 的新圖塊，跨分頁同步應自動吸收
    const externalSnapshot = {
      ...restored.exportPayload(),
      revision: restored.revision + 1,
      customBlocks: [
        ...restored.customBlocks,
        {
          id: 'custom_persist_tab2',
          name: '分頁二新圖塊',
          category: 'PE',
          svgTemplate: '<g><rect x="-6" y="-6" width="12" height="12" stroke="#dc2626" /></g>',
          createdAt: '2026-12-01T12:05:00Z',
        },
      ],
    };
    useLibraryStore.getState().syncFromExternalSnapshot(JSON.stringify(externalSnapshot));
    expect(useLibraryStore.getState().customBlocks.map((b) => b.id)).toContain('custom_persist_tab2');
  });
});

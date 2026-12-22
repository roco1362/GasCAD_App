import { beforeEach, describe, expect, it } from 'vitest';
import { addCustomCompass, loadCustomCompasses } from '../../engine/compassLibrary';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import type { CustomBlockRecord } from '../../types/block';
import {
  addCaseInfoPreset,
  loadCaseInfoPresetStore,
  removeCaseInfoPreset,
} from '../../types/caseInfo';
import {
  buildFullWorkspaceBackup,
  GALLERY_VIEW_MODE_KEY,
  restoreFullWorkspaceBackup,
} from './fullBackup';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('整站資料一鍵備份與還原 (fullBackup)', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    useProjectStore.setState({
      loaded: true,
      projects: [],
      folders: [],
      currentProjectId: null,
      currentFolderId: null,
      galleryNote: '',
      sort: 'updated_desc',
      searchQuery: '',
    });
    useLibraryStore.setState({
      loaded: true,
      activeCategory: 'FAVORITES',
      favorites: ['pe_pipe_iso'],
      deletedBuiltinIds: [],
      customBlocks: [],
      categoryOrder: {},
      blockGroups: [],
      customCategories: [],
      deletedBuiltinCategoryIds: [],
    });
  });

  it('可完整匯出並還原資料夾、圖檔、備註、檢視模式、自訂類別、自訂圖塊、圖塊群與刪除紀錄', async () => {
    // 建立來源端資料
    const f1 = useProjectStore.getState().createFolder('115年工程', null);
    const f2 = useProjectStore.getState().createFolder('西屯區', f1.id);
    const p1 = useProjectStore.getState().createBlankProject(f2.id);
    useProjectStore.getState().renameProject(p1.id, '西屯路二段竣工圖');
    useProjectStore.getState().setGalleryNote('現場施工備忘');
    useProjectStore.getState().setSort('manual');
    localStorage.setItem(GALLERY_VIEW_MODE_KEY, 'list');
    addCaseInfoPreset('contractor', '相互關懷');
    addCaseInfoPreset('projectName', '中壓C接氣工程');
    removeCaseInfoPreset('projectName', '改管工程');
    addCustomCompass('自製指北針', 'data:image/png;base64,BBBB');

    const cat = useLibraryStore.getState().addCustomCategory('特殊閥類')!;
    const b1: CustomBlockRecord = {
      id: 'custom_bk_1',
      name: '自訂閥A',
      category: cat.id,
      svgTemplate: '<g><circle cx="0" cy="0" r="8" stroke="#dc2626" fill="none" /></g>',
      createdAt: new Date().toISOString(),
    };
    const b2: CustomBlockRecord = {
      id: 'custom_bk_2',
      name: '自訂閥B',
      category: cat.id,
      svgTemplate: '<g><rect x="-8" y="-8" width="16" height="16" stroke="#dc2626" fill="none" /></g>',
      createdAt: new Date().toISOString(),
    };
    useLibraryStore.getState().insertCustomBlock(b1, cat.id, 0);
    useLibraryStore.getState().insertCustomBlock(b2, cat.id, 1);
    useLibraryStore.getState().mergeIntoGroup(b2.id, b1.id, cat.id);
    useLibraryStore.getState().deleteCategory('GPS');

    const exported = JSON.parse(JSON.stringify(buildFullWorkspaceBackup()));

    // 模擬切換到全新網域（清空所有本機與記憶體資料）
    localStorage.clear();
    useProjectStore.setState({
      loaded: true,
      projects: [],
      folders: [],
      galleryNote: '',
      sort: 'updated_desc',
    });
    useLibraryStore.setState({
      loaded: true,
      activeCategory: 'FAVORITES',
      favorites: [],
      deletedBuiltinIds: [],
      customBlocks: [],
      categoryOrder: {},
      blockGroups: [],
      customCategories: [],
      deletedBuiltinCategoryIds: [],
    });

    // 執行一鍵還原
    const summary = await restoreFullWorkspaceBackup(exported);
    expect(summary).toEqual({
      projectCount: 1,
      folderCount: 2,
      customBlockCount: 2,
      customCategoryCount: 1,
      blockGroupCount: 1,
    });

    const pAfter = useProjectStore.getState();
    expect(pAfter.folders).toHaveLength(2);
    expect(pAfter.getFolderPathText(f2.id)).toBe('115年工程 / 西屯區');
    expect(pAfter.projects[0].name).toBe('西屯路二段竣工圖');
    expect(pAfter.galleryNote).toBe('現場施工備忘');
    expect(pAfter.sort).toBe('manual');
    expect(localStorage.getItem(GALLERY_VIEW_MODE_KEY)).toBe('list');
    expect(loadCaseInfoPresetStore('contractor').items).toEqual(['相互關懷']);
    expect(loadCaseInfoPresetStore('projectName').items).toEqual(['中壓C接氣工程']);
    expect(loadCaseInfoPresetStore('projectName').hidden).toEqual(['改管工程']);
    expect(loadCustomCompasses()).toHaveLength(1);
    expect(loadCustomCompasses()[0].name).toBe('自製指北針');

    const lAfter = useLibraryStore.getState();
    expect(lAfter.customCategories).toHaveLength(1);
    expect(lAfter.customCategories[0].name).toBe('特殊閥類');
    expect(lAfter.customBlocks).toHaveLength(2);
    expect(lAfter.blockGroups).toHaveLength(1);
    expect(lAfter.deletedBuiltinCategoryIds).toContain('GPS');
  });
});

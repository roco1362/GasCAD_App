import { beforeEach, describe, expect, it } from 'vitest';
import { useProjectStore } from './useProjectStore';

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

describe('多層資料夾管理與專案分類持久化', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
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
  });

  it('支援建立多層巢狀資料夾、麵包屑路徑與專案分類', () => {
    const store = useProjectStore.getState();
    const yearFolder = store.createFolder('115年工程', null);
    const areaFolder = store.createFolder('西屯區', yearFolder.id);
    const roadFolder = store.createFolder('西屯路二段', areaFolder.id);

    expect(useProjectStore.getState().getFolderPathText(roadFolder.id)).toBe(
      '115年工程 / 西屯區 / 西屯路二段'
    );

    // 切換到最深層資料夾建立檔案
    useProjectStore.getState().setCurrentFolderId(roadFolder.id);
    const proj = useProjectStore.getState().createBlankProject();
    expect(proj.folderId).toBe(roadFolder.id);

    // 遞迴統計：頂層「115年工程」應統計到底下深層檔案共 1 檔
    const rootStats = useProjectStore.getState().getFolderStats(yearFolder.id);
    expect(rootStats.subFolderCount).toBe(1);
    expect(rootStats.projectCount).toBe(1);
  });

  it('防止將資料夾移入自身的子孫資料夾內，且刪除資料夾時檔案會安全移回上一層', () => {
    const store = useProjectStore.getState();
    const parent = store.createFolder('母資料夾', null);
    const child = store.createFolder('子資料夾', parent.id);
    const proj = store.createBlankProject(child.id);

    // 不可將母資料夾移入子資料夾
    expect(useProjectStore.getState().moveFolder(parent.id, child.id)).toBe(false);

    // 刪除子資料夾時，內部檔案安全移回母資料夾不消失
    useProjectStore.getState().deleteFolder(child.id);
    const updatedProj = useProjectStore.getState().projects.find((p) => p.id === proj.id);
    expect(updatedProj?.folderId).toBe(parent.id);
  });

  it('多層資料夾與檔案歸屬重開重新 hydrate 後永久保留', async () => {
    const store = useProjectStore.getState();
    const f1 = store.createFolder('北屯區', null);
    const p1 = store.createBlankProject(f1.id);

    // 模擬重開清空記憶體再 hydrate
    useProjectStore.setState({ loaded: false, projects: [], folders: [], currentFolderId: null });
    await useProjectStore.getState().hydrate();

    const after = useProjectStore.getState();
    expect(after.folders.some((f) => f.id === f1.id && f.name === '北屯區')).toBe(true);
    expect(after.projects.find((p) => p.id === p1.id)?.folderId).toBe(f1.id);
  });

  it('首次啟用多層資料夾時會自動建立「既有竣工圖檔案」專用資料夾並歸納先前的檔案', async () => {
    // 模擬僅有舊專案、尚未建立任何資料夾的狀態
    const legacyProj = useProjectStore.getState().createBlankProject(null);
    useProjectStore.setState({ loaded: false, projects: [], folders: [], currentFolderId: null });

    await useProjectStore.getState().hydrate();

    const after = useProjectStore.getState();
    const archiveFolder = after.folders.find((f) => f.id === 'folder_archive_existing');
    expect(archiveFolder).toBeDefined();
    expect(archiveFolder?.name).toBe('既有竣工圖檔案');
    expect(after.projects.find((p) => p.id === legacyProj.id)?.folderId).toBe(archiveFolder?.id);
  });

  it('支援拖曳調整頂層大群組與子資料夾的任意位置，並自動切換為自訂排序且重開保留', async () => {
    const store = useProjectStore.getState();
    const f111 = store.createFolder('111', null);
    const f112 = store.createFolder('112', null);
    const f113 = store.createFolder('113', null);

    // 111(0), 112(1), 113(2) -> 將 113 拖到最前面 (index 0)
    expect(useProjectStore.getState().reorderOrMoveFolder(f113.id, null, 0)).toBe(true);
    expect(useProjectStore.getState().sort).toBe('manual');
    expect(useProjectStore.getState().getChildFolders(null).map((f) => f.name)).toEqual([
      '113',
      '111',
      '112',
    ]);

    // 再將 113(0) 拖到 112(2) 後方 (raw targetIndex = 3)
    expect(useProjectStore.getState().reorderOrMoveFolder(f113.id, null, 3)).toBe(true);
    expect(useProjectStore.getState().getChildFolders(null).map((f) => f.name)).toEqual([
      '111',
      '112',
      '113',
    ]);

    // 將 f112 移進 f111 下成為子資料夾，再升級回頂層 index 0
    expect(useProjectStore.getState().reorderOrMoveFolder(f112.id, f111.id)).toBe(true);
    expect(useProjectStore.getState().getChildFolders(f111.id).map((f) => f.id)).toEqual([f112.id]);
    expect(useProjectStore.getState().reorderOrMoveFolder(f112.id, null, 0)).toBe(true);
    expect(useProjectStore.getState().getChildFolders(null).map((f) => f.name)).toEqual([
      '112',
      '111',
      '113',
    ]);

    // 模擬重新整理後 hydrate，自訂順序應完整保留
    useProjectStore.setState({ loaded: false, projects: [], folders: [], sort: 'updated_desc' });
    await useProjectStore.getState().hydrate();
    expect(useProjectStore.getState().sort).toBe('manual');
    expect(useProjectStore.getState().getChildFolders(null).map((f) => f.name)).toEqual([
      '112',
      '111',
      '113',
    ]);
  });

  it('支援拖曳調整檔案在同資料夾或跨資料夾內的指定位置', () => {
    const store = useProjectStore.getState();
    const fA = store.createFolder('A區', null);
    const fB = store.createFolder('B區', null);

    const p1 = store.createBlankProject(fA.id);
    store.renameProject(p1.id, '檔案1');
    const p2 = store.createBlankProject(fA.id);
    store.renameProject(p2.id, '檔案2');
    const p3 = store.createBlankProject(fA.id);
    store.renameProject(p3.id, '檔案3');

    useProjectStore.getState().setCurrentFolderId(fA.id);
    const beforeNames = useProjectStore.getState().getVisibleProjects().map((p) => p.name);
    expect(beforeNames).toHaveLength(3);

    // 把第 0 個移到最後 (index 3)
    const firstId = useProjectStore.getState().getVisibleProjects()[0].id;
    const secondId = useProjectStore.getState().getVisibleProjects()[1].id;
    const thirdId = useProjectStore.getState().getVisibleProjects()[2].id;
    expect(useProjectStore.getState().reorderOrMoveProject(firstId, fA.id, 3)).toBe(true);
    expect(useProjectStore.getState().getVisibleProjects().map((p) => p.id)).toEqual([
      secondId,
      thirdId,
      firstId,
    ]);

    // 跨資料夾拖曳到 fB 指定位置
    const pB1 = store.createBlankProject(fB.id);
    expect(useProjectStore.getState().reorderOrMoveProject(firstId, fB.id, 1)).toBe(true);
    useProjectStore.getState().setCurrentFolderId(fB.id);
    expect(useProjectStore.getState().getVisibleProjects().map((p) => p.id)).toEqual([
      pB1.id,
      firstId,
    ]);
  });
});

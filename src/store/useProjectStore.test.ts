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
});

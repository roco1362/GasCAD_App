import { beforeEach, describe, expect, it } from 'vitest';
import { createBlankProjectPayload } from '../data/demoProjects';
import { createDefaultOutputConfig } from '../engine/outputComposer';
import { useProjectStore } from '../store/useProjectStore';
import type { SavedProject } from '../types/project';
import {
  buildDuplicateProjectName,
  buildGoogleMapsNavUrl,
  formatProjectListSummary,
  formatProjectUpdatedAt,
  getProjectCardMeta,
  getProjectLocation,
  parseProjectCopyBadge,
  parseRocConstructionDateSortKey,
  sortProjectsByTableColumn,
} from './projectCardHelpers';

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

describe('圖庫卡片快捷導航、列表欄位摘要、表頭排序與複製命名', () => {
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

  it('buildGoogleMapsNavUrl 產生正確的 Google Maps 通用導航連結，空白位置回傳 null', () => {
    expect(buildGoogleMapsNavUrl('台中市西屯區西屯路二段103-12號')).toBe(
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent('台中市西屯區西屯路二段103-12號')}`
    );
    expect(buildGoogleMapsNavUrl('   ')).toBeNull();
    expect(buildGoogleMapsNavUrl('')).toBeNull();
  });

  it('getProjectLocation 與 getProjectCardMeta 優先讀取 caseInfo，舊檔無 caseInfo 時回退讀取 frameData', () => {
    const newProj: SavedProject = {
      id: 'p_new',
      name: '新案',
      status: 'PENDING',
      updatedAt: '2026-12-13T06:00:00Z',
      payload: createBlankProjectPayload({
        drawingZone: '408',
        projectLocation: '文心路三段88號',
        constructionDate: '115.12.13~115.12.31',
        projectCategory: '中壓接氣工程',
        contractor: '相互關懷',
      }),
    };
    expect(getProjectLocation(newProj)).toBe('文心路三段88號');
    expect(getProjectCardMeta(newProj)).toEqual({
      location: '文心路三段88號',
      drawingZone: '408',
      constructionDate: '115.12.13~115.12.31',
      projectCategory: '中壓接氣工程',
      contractor: '相互關懷',
    });

    const legacyProj: SavedProject = {
      id: 'p_legacy',
      name: '舊案',
      status: 'DONE',
      updatedAt: '2026-12-13T06:00:00Z',
      payload: {
        format: 'GISO_PROJECT',
        version: '4.0',
        canvasSize: 'INFINITE',
        scaleCm: 1,
        scaleM: 1,
        nextId: 1,
        nextGroupId: 1,
        elements: [],
        drawElements: [],
        stampElements: [],
        outputConfig: createDefaultOutputConfig({
          frameData: {
            projectTitle: '欣中天然氣公司管線竣工圖',
            zone: '711區',
            date: '115.11.29',
            permitNo: '',
            dispatchNo: '',
            jobNo: '工-15',
            address: '中港路一段1號',
            contractor: '欣中工程',
          },
        }),
      },
    };
    expect(getProjectLocation(legacyProj)).toBe('中港路一段1號');
    expect(getProjectCardMeta(legacyProj)).toEqual({
      location: '中港路一段1號',
      drawingZone: '711區',
      constructionDate: '115.11.29',
      projectCategory: '欣中天然氣公司管線竣工圖',
      contractor: '欣中工程',
    });
  });

  it('formatProjectListSummary 依序組合工程編號、圖區與更新時間，並自動略過空白欄位', () => {
    const now = new Date(2026, 11, 13, 15, 0);
    const updatedIso = new Date(2026, 11, 13, 14, 30).toISOString();
    expect(formatProjectUpdatedAt(updatedIso, now)).toBe('12/13 14:30');

    const fullProj: SavedProject = {
      id: 'p_full',
      name: '工-15 西屯路10號',
      status: 'PENDING',
      updatedAt: updatedIso,
      payload: createBlankProjectPayload({
        projectCode: '工-15',
        drawingZone: 'A3-01',
        projectLocation: '西屯路10號',
      }),
    };
    expect(formatProjectListSummary(fullProj, now)).toBe('工-15 · A3-01 · 12/13 14:30');

    const blankProj: SavedProject = {
      id: 'p_blank',
      name: '未命名竣工圖',
      status: 'PENDING',
      updatedAt: updatedIso,
      payload: createBlankProjectPayload(),
    };
    expect(formatProjectListSummary(blankProj, now)).toBe('12/13 14:30');
  });

  it('parseRocConstructionDateSortKey 與 sortProjectsByTableColumn 支援民國單日／區間日期、圖區與檔名排序且空白置底', () => {
    expect(parseRocConstructionDateSortKey('115.2.8')).toBe(20260208);
    expect(parseRocConstructionDateSortKey('115.12.13~115.12.31')).toBe(20261213);
    expect(parseRocConstructionDateSortKey('')).toBeNull();

    const makeProj = (
      id: string,
      name: string,
      drawingZone: string,
      constructionDate: string
    ): SavedProject => ({
      id,
      name,
      status: 'PENDING',
      updatedAt: '2026-12-13T06:00:00Z',
      payload: createBlankProjectPayload({
        fileName: name,
        drawingZone,
        constructionDate,
      }),
    });

    const pA = makeProj('a', 'B案', '711區', '115.11.29');
    const pB = makeProj('b', 'A案', '311區', '115.12.13~115.12.31');
    const pC = makeProj('c', 'C案', '408', '115.2.8');
    const pEmpty = makeProj('e', 'D空白案', '', '');

    // 依施工日期降冪：115.12.13 -> 115.11.29 -> 115.2.8 -> 空白永遠排最後
    expect(
      sortProjectsByTableColumn([pEmpty, pC, pA, pB], {
        field: 'constructionDate',
        dir: 'desc',
      }).map((p) => p.id)
    ).toEqual(['b', 'a', 'c', 'e']);

    // 依施工日期升冪：115.2.8 -> 115.11.29 -> 115.12.13 -> 空白永遠排最後
    expect(
      sortProjectsByTableColumn([pEmpty, pB, pA, pC], {
        field: 'constructionDate',
        dir: 'asc',
      }).map((p) => p.id)
    ).toEqual(['c', 'a', 'b', 'e']);

    // 依圖區升冪（數字自然排序）：311區 -> 408 -> 711區 -> 空白最後
    expect(
      sortProjectsByTableColumn([pEmpty, pA, pC, pB], {
        field: 'drawingZone',
        dir: 'asc',
      }).map((p) => p.id)
    ).toEqual(['b', 'c', 'a', 'e']);

    // 依檔名升冪
    expect(
      sortProjectsByTableColumn([pC, pA, pB], { field: 'name', dir: 'asc' }).map((p) => p.id)
    ).toEqual(['b', 'a', 'c']);
  });

  it('duplicateProject 複製專案時自動加上 _副本 並同步更新 caseInfo.fileName，連續複製不堆疊後綴', () => {
    const src = useProjectStore.getState().createBlankProject(null, {
      projectCode: '工-99',
      projectLocation: '公益路二段50號',
    });
    const copy1 = useProjectStore.getState().duplicateProject(src.id);
    expect(copy1).not.toBeNull();
    expect(copy1?.name).toBe('工-99 公益路二段50號_副本');
    expect(copy1?.payload.caseInfo?.fileName).toBe('工-99 公益路二段50號_副本');
    expect(copy1?.payload.caseInfo?.projectLocation).toBe('公益路二段50號');

    const copy2 = useProjectStore.getState().duplicateProject(copy1!.id);
    expect(copy2?.name).toBe('工-99 公益路二段50號_副本2');
    expect(copy2?.payload.caseInfo?.fileName).toBe('工-99 公益路二段50號_副本2');

    const copy3 = useProjectStore.getState().duplicateProject(src.id);
    expect(copy3?.name).toBe('工-99 公益路二段50號_副本3');
  });

  it('buildDuplicateProjectName 與 parseProjectCopyBadge 正確處理遞增編號、填補空缺與改名後隱藏徽章', () => {
    expect(buildDuplicateProjectName('華美西案', ['華美西案'])).toBe('華美西案_副本');
    expect(buildDuplicateProjectName('華美西案_副本', ['華美西案', '華美西案_副本'])).toBe(
      '華美西案_副本2'
    );
    expect(
      buildDuplicateProjectName('華美西案_副本2', ['華美西案', '華美西案_副本', '華美西案_副本2'])
    ).toBe('華美西案_副本3');
    expect(
      buildDuplicateProjectName('華美西案', ['華美西案', '華美西案_副本', '華美西案_副本3'])
    ).toBe('華美西案_副本2');

    expect(parseProjectCopyBadge('華美西案')).toBeNull();
    expect(parseProjectCopyBadge('華美西案_副本')).toBe('副本');
    expect(parseProjectCopyBadge('華美西案_副本2')).toBe('副本2');
    expect(parseProjectCopyBadge('華美西案_定稿')).toBeNull();
    expect(parseProjectCopyBadge('  華美西案_副本12  ')).toBe('副本12');
  });
});

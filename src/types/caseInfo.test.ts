import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultOutputConfig } from '../engine/outputComposer';
import { useEditorStore } from '../store/useEditorStore';
import { useProjectStore } from '../store/useProjectStore';
import {
  applyCaseInfoToFrameData,
  applyPickedRocDate,
  buildDefaultFileName,
  caseInfoToFrameData,
  countFrameManualOverrides,
  createBlankCaseInfo,
  DEFAULT_PROJECT_CATEGORIES,
  deriveCaseInfoFromLegacy,
  formatRocDate,
  isoDateToRocDate,
  loadLastContractor,
  rocDateToIsoDate,
  saveLastContractor,
  type CaseBasicInfo,
} from './caseInfo';
import type { SavedProject } from './project';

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

describe('CaseBasicInfo 案件基本資料（單一資料源）與出圖表單向同步', () => {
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

  it('buildDefaultFileName 依「工程編號 + 工程位置」自動組合檔名並自動去除多餘空白', () => {
    expect(buildDefaultFileName('工-15 540344-1', '西屯路二段103-12號')).toBe(
      '工-15 540344-1 西屯路二段103-12號'
    );
    expect(buildDefaultFileName('  A-001  ', '')).toBe('A-001');
    expect(buildDefaultFileName('', '  中清路一段88號 ')).toBe('中清路一段88號');
    expect(buildDefaultFileName('   ', '   ')).toBe('');
  });

  it('新建空白案件不再帶入示範假資料，且會記住上次輸入的承裝商', () => {
    const first = createBlankCaseInfo();
    expect(first.projectCode).toBe('');
    expect(first.drawingZone).toBe('');
    expect(first.projectLocation).toBe('');
    expect(first.excavationPermitNo).toBe('');
    expect(first.dispatchNo).toBe('');
    expect(first.contractor).toBe('');
    expect(first.projectCategory).toBe(DEFAULT_PROJECT_CATEGORIES[0]);

    saveLastContractor('欣中燃氣工程有限公司');
    expect(loadLastContractor()).toBe('欣中燃氣工程有限公司');

    const second = createBlankCaseInfo();
    expect(second.contractor).toBe('欣中燃氣工程有限公司');
  });

  it('民國日期轉換與單日／起訖區間組合正確', () => {
    expect(formatRocDate(new Date(2026, 1, 8))).toBe('115.02.08');
    expect(isoDateToRocDate('2026-02-08')).toBe('115.02.08');
    expect(rocDateToIsoDate('115.02.08~115.02.10')).toBe('2026-02-08');
    expect(applyPickedRocDate('', '115.02.08', 'single')).toBe('115.02.08');
    expect(applyPickedRocDate('115.02.08', '115.02.10', 'rangeEnd')).toBe('115.02.08~115.02.10');
    expect(applyPickedRocDate('115.02.08~115.02.10', '115.02.12', 'rangeEnd')).toBe(
      '115.02.08~115.02.12'
    );
  });

  it('方案 A 單向同步：出圖表手動改字不會回寫主資料，更新主資料時保留手動改字欄位並支援一鍵帶回', () => {
    const initialCase: CaseBasicInfo = {
      fileName: '工-115-01 西屯路二段10號',
      projectCode: '工-115-01',
      drawingZone: 'A3-01',
      projectLocation: '西屯路二段10號',
      contractor: '欣中燃氣工程有限公司',
      excavationPermitNo: 'U150001',
      dispatchNo: 'D90001',
      constructionDate: '115.02.08~115.02.10',
      projectCategory: '新設管線工程',
      notes: '原備註',
    };

    const proj = useProjectStore.getState().createBlankProject(null, initialCase);
    expect(proj.name).toBe('工-115-01 西屯路二段10號');
    expect(proj.payload.caseInfo?.projectCode).toBe('工-115-01');
    expect(proj.payload.outputConfig?.frameData.jobNo).toBe('工-115-01');
    expect(proj.payload.outputConfig?.frameData.address).toBe('西屯路二段10號');

    useEditorStore.getState().loadProject(proj, []);

    // 1. 在出圖表手動修改「工程位置」字樣 -> 絕不回寫 caseInfo
    useEditorStore.getState().updateOutputFrameField('address', '西屯路二段10號（出圖簡寫）');
    expect(useEditorStore.getState().outputConfig.frameData.address).toBe(
      '西屯路二段10號（出圖簡寫）'
    );
    expect(useEditorStore.getState().caseInfo.projectLocation).toBe('西屯路二段10號');
    expect(
      countFrameManualOverrides(useEditorStore.getState().outputConfig.frameManualOverrides)
    ).toBe(1);

    // 2. 回頭修改案件基本資料（改圖區與工程位置）
    useEditorStore.getState().updateCaseInfo({
      ...useEditorStore.getState().caseInfo,
      fileName: buildDefaultFileName('工-115-01', '西屯路二段99號'),
      drawingZone: '711區',
      projectLocation: '西屯路二段99號',
    });

    const afterUpdate = useEditorStore.getState();
    // 主資料與檔名即時更新
    expect(afterUpdate.projectName).toBe('工-115-01 西屯路二段99號');
    expect(afterUpdate.caseInfo.drawingZone).toBe('711區');
    expect(afterUpdate.caseInfo.projectLocation).toBe('西屯路二段99號');
    // 未手動覆寫的「圖區」自動同步為 711區；已手動改字的「工程位置」保留出圖表微調
    expect(afterUpdate.outputConfig.frameData.zone).toBe('711區');
    expect(afterUpdate.outputConfig.frameData.address).toBe('西屯路二段10號（出圖簡寫）');

    // 3. 在出圖區點擊「帶回案件資料」後，全部欄位重新對齊主資料並清除覆寫標記
    useEditorStore.getState().syncOutputFrameFromCaseInfo();
    const afterSync = useEditorStore.getState();
    expect(afterSync.outputConfig.frameData.address).toBe('西屯路二段99號');
    expect(countFrameManualOverrides(afterSync.outputConfig.frameManualOverrides)).toBe(0);

    // 4. buildPayload 完整保留 caseInfo
    const savedPayload = afterSync.buildPayload();
    expect(savedPayload.caseInfo?.projectLocation).toBe('西屯路二段99號');
    expect(savedPayload.caseInfo?.drawingZone).toBe('711區');
  });

  it('舊檔載入無 caseInfo 時自動由既有檔名與 outputConfig.frameData 平滑推導', () => {
    const legacyProj: SavedProject = {
      id: 'proj_legacy_no_caseinfo',
      name: '舊案竣工圖',
      status: 'DONE',
      updatedAt: '2026-11-01T00:00:00Z',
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
            projectTitle: '改管工程',
            zone: 'B2-05',
            date: '115.10.20',
            permitNo: 'U9988',
            dispatchNo: 'D7766',
            jobNo: '工-舊-01',
            address: '中港路一段5號',
            contractor: '相互關懷',
            note: '舊檔備註',
          },
        }),
      },
    };

    const derived = deriveCaseInfoFromLegacy(
      legacyProj.name,
      legacyProj.payload.outputConfig?.frameData
    );
    expect(derived.fileName).toBe('舊案竣工圖');
    expect(derived.projectCode).toBe('工-舊-01');
    expect(derived.drawingZone).toBe('B2-05');
    expect(derived.projectLocation).toBe('中港路一段5號');
    expect(derived.projectCategory).toBe('改管工程');

    useEditorStore.getState().loadProject(legacyProj, []);
    expect(useEditorStore.getState().caseInfo.projectCode).toBe('工-舊-01');
    expect(useEditorStore.getState().caseInfo.excavationPermitNo).toBe('U9988');
  });

  it('圖庫首頁支援不開畫布直接更新案件基本資料，且全域搜尋可命中所有案件基本資料欄位', () => {
    const proj = useProjectStore.getState().createBlankProject(null, {
      projectCode: '工-200',
      projectLocation: '文心路三段1號',
      drawingZone: 'A3-09',
      contractor: '欣中燃氣工程有限公司',
      excavationPermitNo: 'PERMIT-7788',
      dispatchNo: 'DISP-5566',
      notes: '夜間施工注意交通維持',
    });

    // 首頁直接更新案件基本資料
    const updated = useProjectStore.getState().updateProjectCaseInfo(proj.id, {
      fileName: buildDefaultFileName('工-200', '文心路三段88號'),
      projectCode: '工-200',
      drawingZone: 'A3-09',
      projectLocation: '文心路三段88號',
      contractor: '欣中燃氣工程有限公司',
      excavationPermitNo: 'PERMIT-7788',
      dispatchNo: 'DISP-5566',
      constructionDate: '115.03.01~115.03.03',
      projectCategory: '改管工程',
      notes: '夜間施工注意交通維持',
    });

    expect(updated?.name).toBe('工-200 文心路三段88號');
    expect(updated?.payload.outputConfig?.frameData.address).toBe('文心路三段88號');

    // 全域搜尋測試：依許可證號、圖區、承裝商、備註皆可命中
    for (const q of ['PERMIT-7788', 'A3-09', '欣中燃氣', '交通維持', '115.03.01']) {
      useProjectStore.getState().setSearchQuery(q);
      const found = useProjectStore.getState().getVisibleProjects();
      expect(found.map((p) => p.id)).toContain(proj.id);
    }

    // applyCaseInfoToFrameData 純函式驗證
    const baseFrame = caseInfoToFrameData(updated!.payload.caseInfo!);
    const nextFrame = applyCaseInfoToFrameData(
      { ...baseFrame, note: '出圖限定備註' },
      { ...updated!.payload.caseInfo!, notes: '主資料新備註', drawingZone: 'Z-99' },
      { note: true }
    );
    expect(nextFrame.note).toBe('出圖限定備註');
    expect(nextFrame.zone).toBe('Z-99');
  });
});

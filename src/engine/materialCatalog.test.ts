import { describe, expect, it } from 'vitest';
import { getDefById } from '../data/blocks';
import type { LibraryBlockGroup, LibraryStoragePayload, SpecSuffixCatalog } from '../types/block';
import type { CanvasElement } from '../types/element';
import { generateBomSummary } from './bom';
import {
  combinePartCode,
  getCatalogEntriesForPrefix,
  isValidPartCodePrefix,
  isValidPartCodeSuffix,
  lookupSpecBySuffix,
  lookupSuffixBySpec,
  mergeSpecSuffixCatalogs,
  migrateLibraryPartCodes,
  PART_CODE_MIGRATION_VERSION,
  resolveElementMaterialState,
  sanitizePartCodePrefixInput,
  sanitizePartCodeSuffixInput,
  splitLegacyPartCode,
  upsertSpecSuffixMemory,
} from './materialCatalog';

function makeEl(defId: string, patch: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: patch.id || `el_${Math.random().toString(36).slice(2, 8)}`,
    defId,
    x: patch.x ?? 0,
    y: patch.y ?? 0,
    angle: patch.angle ?? 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: patch.groupId ?? null,
    material: patch.material ?? 'PE',
    diameter: patch.diameter ?? '',
    lengthM: patch.lengthM ?? 2.5,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...patch,
  };
}

describe('圖塊物料屬性與新設/既設狀態引擎 (materialCatalog)', () => {
  it('兩階段 6 項屬性完整零件判定：缺規格或後 5 碼顯示未完成提示且不計 BOM，補齊後計入新設領料', () => {
    const def = getDefById('pe_pipe_iso');
    const group: LibraryBlockGroup = {
      id: 'libgrp_pe_pipe',
      category: 'PE',
      name: 'PE管',
      partCodePrefix: 'A010',
      baseCategory: 'PE',
      measureMode: 'METER',
      hasMaterialAttrs: true,
      defaultColor: '#dc2626',
      memberIds: ['pe_pipe_iso'],
      createdAt: '2026-12-01T00:00:00Z',
    };

    // 階段 1 剛貼上畫布：僅有繼承 4 項，尚缺「規格」與「物料編號-後5碼」
    const incompleteEl = makeEl('pe_pipe_iso', {
      id: 'p_inc',
      blockName: 'PE管',
      partCodePrefix: 'A010',
      partCodeSuffix: '',
      partCode: '',
      diameter: '',
      blockCategory: 'PE',
      measureMode: 'METER',
      hasMaterialAttrs: true,
      installStatus: 'NEW',
      strokeColor: '#dc2626',
      lengthM: 3.0,
    });

    const stateInc = resolveElementMaterialState(incompleteEl, def, { blockGroups: [group] });
    expect(stateInc.hasMaterialAttrs).toBe(true);
    expect(stateInc.installStatus).toBe('NEW');
    expect(stateInc.isCompletePart).toBe(false);
    expect(stateInc.showIncompleteHint).toBe(true);
    expect(stateInc.countsInBom).toBe(false);
    expect(stateInc.missingFields).toEqual(['規格', '物料編號-後6碼']);

    // 僅填規格但缺後 6 碼 -> 仍未完成
    const halfEl: CanvasElement = { ...incompleteEl, diameter: 'Ø25' };
    const stateHalf = resolveElementMaterialState(halfEl, def, { blockGroups: [group] });
    expect(stateHalf.isCompletePart).toBe(false);
    expect(stateHalf.showIncompleteHint).toBe(true);
    expect(stateHalf.missingFields).toEqual(['物料編號-後6碼']);

    // 階段 2 補齊後 2 項（規格 Ø25 + 後5碼 00025）與管線標示長度 3.0 -> 6 項齊全，解除未完成提示並計入新設領料
    const completeEl: CanvasElement = {
      ...halfEl,
      partCodeSuffix: '00025',
      partCode: combinePartCode('A010', '00025'),
      customText: 'PE Ø25-3.0',
      pipeLabelLength: '3.0',
    };
    const stateDone = resolveElementMaterialState(completeEl, def, { blockGroups: [group] });
    expect(stateDone.isCompletePart).toBe(true);
    expect(stateDone.showIncompleteHint).toBe(false);
    expect(stateDone.countsInBom).toBe(true);
    expect(stateDone.fullPartCode).toBe('A010-00025');

    const bom = generateBomSummary([incompleteEl, completeEl], [], { blockGroups: [group] });
    expect(bom.unnumberedRedCount).toBe(1);
    expect(bom.unlabeledPipeCount).toBe(0);
    expect(bom.totalNewPipeM).toBeCloseTo(3.0, 2);
    expect(bom.pipes[0]?.partCode).toBe('A010-00025');
    expect(bom.pipes[0]?.diameter).toBe('Ø25');
  });

  it('紅（新設）↔ 藍（既設）切換完整保留 6 項物料屬性，且藍（既設）不計入新設領料統計', () => {
    const def = getDefById('pe_ball_valve');
    const newEl = makeEl('pe_ball_valve', {
      id: 'v1',
      blockName: 'PE球閥',
      partCodePrefix: 'B020',
      partCodeSuffix: '00050',
      partCode: 'B020-00050',
      diameter: 'Ø50',
      blockCategory: 'PE',
      measureMode: 'UNIT',
      hasMaterialAttrs: true,
      installStatus: 'NEW',
      strokeColor: '#dc2626',
    });

    // 切換為既設（藍）
    const existingEl: CanvasElement = {
      ...newEl,
      strokeColor: '#1d4ed8',
      installStatus: 'EXISTING',
    };

    const existingState = resolveElementMaterialState(existingEl, def);
    expect(existingState.hasMaterialAttrs).toBe(true);
    expect(existingState.installStatus).toBe('EXISTING');
    expect(existingState.isCompletePart).toBe(true);
    expect(existingState.fullPartCode).toBe('B020-00050');
    expect(existingState.spec).toBe('Ø50');
    expect(existingState.name).toBe('PE球閥');
    expect(existingState.countsInBom).toBe(false);

    const bomExisting = generateBomSummary([existingEl]);
    expect(bomExisting.totalFittingCount).toBe(0);
    expect(bomExisting.unnumberedRedCount).toBe(0);

    // 切回新設（紅）後 6 項屬性完整保留並立即恢復計入 BOM
    const backToNewEl: CanvasElement = {
      ...existingEl,
      strokeColor: '#dc2626',
      installStatus: 'NEW',
    };
    const bomNew = generateBomSummary([backToNewEl]);
    expect(bomNew.totalFittingCount).toBe(1);
    expect(bomNew.fittings[0]?.partCode).toBe('B020-00050');
  });

  it('無屬性圖塊（其他顏色或 hasMaterialAttrs=false）不提示未完成且不計入零件統計', () => {
    const def = getDefById('pe_ball_valve');
    const otherColorEl = makeEl('pe_ball_valve', {
      id: 'unattr_1',
      strokeColor: '#16a34a',
      hasMaterialAttrs: false,
      diameter: '',
      partCodePrefix: '',
      partCodeSuffix: '',
    });

    const state = resolveElementMaterialState(otherColorEl, def);
    expect(state.hasMaterialAttrs).toBe(false);
    expect(state.showIncompleteHint).toBe(false);
    expect(state.countsInBom).toBe(false);

    const bom = generateBomSummary([otherColorEl]);
    expect(bom.totalFittingCount).toBe(0);
    expect(bom.unnumberedRedCount).toBe(0);
  });

  it('同前 4 碼下「規格 ↔ 物料編號-後5碼」雙向記憶與合併機制', () => {
    let catalog: SpecSuffixCatalog = {};
    catalog = upsertSpecSuffixMemory(catalog, 'a010', 'Ø25', '00025', '2026-12-01T00:00:00Z');
    catalog = upsertSpecSuffixMemory(catalog, 'A010', 'Ø50', '00050', '2026-12-01T00:01:00Z');
    catalog = upsertSpecSuffixMemory(catalog, 'B020', 'Ø25', '90025', '2026-12-01T00:02:00Z');

    // 正向：前4碼 + 規格 -> 後5碼（支援純數字 25 或 ø25 正規化比對）
    expect(lookupSuffixBySpec(catalog, 'A010', 'Ø25')).toBe('00025');
    expect(lookupSuffixBySpec(catalog, 'a010', '25')).toBe('00025');
    expect(lookupSuffixBySpec(catalog, 'A010', 'ø50')).toBe('00050');
    expect(lookupSuffixBySpec(catalog, 'B020', 'Ø25')).toBe('90025');

    // 反向：前4碼 + 後5碼 -> 規格
    expect(lookupSpecBySuffix(catalog, 'A010', '00025')).toBe('Ø25');
    expect(lookupSpecBySuffix(catalog, 'A010', '00050')).toBe('Ø50');
    expect(lookupSpecBySuffix(catalog, 'B020', '90025')).toBe('Ø25');

    // 更新配對不殘留舊衝突
    catalog = upsertSpecSuffixMemory(catalog, 'A010', 'Ø25', '00026', '2026-12-01T00:03:00Z');
    expect(lookupSuffixBySpec(catalog, 'A010', 'Ø25')).toBe('00026');
    expect(lookupSpecBySuffix(catalog, 'A010', '00025')).toBeNull();
    expect(getCatalogEntriesForPrefix(catalog, 'A010')[0]?.suffix).toBe('00026');

    // 跨裝置／匯入合併（preferred 優先、保留不重疊項目）
    const secondary: SpecSuffixCatalog = {
      A010: [
        { spec: 'Ø25', suffix: '00099', updatedAt: '2026-11-01T00:00:00Z' },
        { spec: 'Ø80', suffix: '00080', updatedAt: '2026-11-02T00:00:00Z' },
      ],
    };
    const merged = mergeSpecSuffixCatalogs(catalog, secondary);
    expect(lookupSuffixBySpec(merged, 'A010', 'Ø25')).toBe('00026');
    expect(lookupSuffixBySpec(merged, 'A010', 'Ø80')).toBe('00080');

    // 舊版單欄料號拆解相容（3 + 6 格式）
    expect(splitLegacyPartCode('A01-000025')).toEqual({ prefix: 'A01', suffix: '000025' });
    expect(splitLegacyPartCode('A01000025')).toEqual({ prefix: 'A01', suffix: '000025' });
    expect(splitLegacyPartCode('A01')).toEqual({ prefix: 'A01', suffix: '' });
  });

  it('物料編號前 3 碼與後 6 碼即時過濾與儲存前嚴格格式驗證', () => {
    // 前 3 碼：小寫自動轉大寫、忽略非英文開頭、後 2 碼只留數字且截斷為 3 碼
    expect(sanitizePartCodePrefixInput('a')).toBe('A');
    expect(sanitizePartCodePrefixInput('1a234')).toBe('A23');
    expect(sanitizePartCodePrefixInput('a10099')).toBe('A10');
    expect(sanitizePartCodePrefixInput('a1b2c3d4')).toBe('A12');
    expect(sanitizePartCodePrefixInput('  b 0 2 0 ')).toBe('B02');
    expect(sanitizePartCodePrefixInput('1234')).toBe('');

    // 儲存前必須完全符合 ^[A-Z][0-9]{2}$
    expect(isValidPartCodePrefix('A01')).toBe(true);
    expect(isValidPartCodePrefix('Z09')).toBe(true);
    expect(isValidPartCodePrefix('a01')).toBe(false);
    expect(isValidPartCodePrefix('A010')).toBe(false);
    expect(isValidPartCodePrefix('A1')).toBe(false);
    expect(isValidPartCodePrefix('')).toBe(false);
    expect(isValidPartCodePrefix('AB1')).toBe(false);

    // 後 6 碼：僅限數字且最多 6 碼，驗證 ^[0-9]{6}$
    expect(sanitizePartCodeSuffixInput('000025abc')).toBe('000025');
    expect(sanitizePartCodeSuffixInput('12345678')).toBe('123456');
    expect(isValidPartCodeSuffix('000025')).toBe(true);
    expect(isValidPartCodeSuffix('00025')).toBe(false);
    expect(isValidPartCodeSuffix('00002A')).toBe(false);
  });

  it('既有圖塊庫自動遷移（前4碼→前3碼、後5碼移除最後一碼並適配6碼）且具防重複標記', () => {
    const legacyPayload: Partial<LibraryStoragePayload> = {
      customBlocks: [
        {
          id: 'cb1',
          name: 'PE管',
          category: 'PE' as const,
          partCodePrefix: 'A010',
          partCode: 'A010-00025',
          svgTemplate: '',
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
      blockGroups: [
        {
          id: 'grp1',
          category: 'PE' as const,
          partCodePrefix: 'B020',
          memberIds: ['cb1'],
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
      blockMetadata: {
        pe_pipe_iso: {
          partCodePrefix: 'C030',
          partCode: 'C030-12345',
        },
      },
      specSuffixCatalog: {
        A010: [{ spec: 'Ø25', suffix: '00025', updatedAt: '2026-12-01T00:00:00Z' }],
      },
    };

    const migrated = migrateLibraryPartCodes(legacyPayload);
    expect(migrated.partCodeMigrationVersion).toBe(PART_CODE_MIGRATION_VERSION);
    expect(migrated.customBlocks?.[0]?.partCodePrefix).toBe('A01');
    expect(migrated.customBlocks?.[0]?.partCode).toBe('A01-0002');
    expect(migrated.blockGroups?.[0]?.partCodePrefix).toBe('B02');
    expect(migrated.blockMetadata?.pe_pipe_iso?.partCodePrefix).toBe('C03');
    expect(migrated.blockMetadata?.pe_pipe_iso?.partCode).toBe('C03-1234');
    expect(migrated.specSuffixCatalog?.A01?.[0]?.suffix).toBe('0002');
    expect(migrated.specSuffixCatalog?.A010).toBeUndefined();

    // 若使用者後續輸入新的 3 碼 + 6 碼，再次呼叫遷移函式不會被誤刪最後一碼
    const withNewCodes = {
      ...migrated,
      customBlocks: [
        {
          ...migrated.customBlocks![0],
          partCodePrefix: 'A01',
          partCode: 'A01-000025',
        },
      ],
    };
    const afterReload = migrateLibraryPartCodes(withNewCodes);
    expect(afterReload.customBlocks?.[0]?.partCodePrefix).toBe('A01');
    expect(afterReload.customBlocks?.[0]?.partCode).toBe('A01-000025');
  });
});

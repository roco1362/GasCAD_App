import { describe, expect, it } from 'vitest';
import { ELEMENT_COLOR_EXISTING, ELEMENT_COLOR_NEW } from '../constants/canvas';
import { getDefById } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type { LibraryBlockGroup, LibraryStoragePayload, SpecSuffixCatalog } from '../types/block';
import type { CanvasElement } from '../types/element';
import { generateBomSummary } from './bom';
import { getElementLabelColor } from './geometry';
import {
  combinePartCode,
  COMMON_SPEC_PRESETS,
  composeSpecFromDiameterParts,
  derivePartCodeSuffixFromDiameterParts,
  derivePartCodeSuffixFromSpec,
  getCatalogEntriesForPrefix,
  getSpecQuickPickTargetSegment,
  isSpecQuickPickTokenDisabled,
  isValidPartCodePrefix,
  isValidPartCodeSuffix,
  isValidSpecDiameterOrder,
  lookupSpecBySuffix,
  lookupSuffixBySpec,
  mergePartCodeSuffixParts,
  mergeSpecSuffixCatalogs,
  migrateLibraryPartCodes,
  parseSpecDiameterParts,
  PART_CODE_MIGRATION_VERSION,
  resolveElementMaterialState,
  resolvePartCodeSuffixSegmentInput,
  resolveSpecQuickPickApply,
  resolveStampElementRenderStrokeColor,
  sanitizePartCodePrefixInput,
  sanitizePartCodeSuffixInput,
  sanitizePartCodeSuffixPartInput,
  sanitizeSpecDiameterPartInput,
  splitLegacyPartCode,
  splitPartCodeSuffixParts,
  upsertSpecSuffixMemory,
} from './materialCatalog';
import { renderElementsToSvgString } from './outputComposer';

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

describe('圖塊物料屬性與「集齊 6 屬性＝新設零件」引擎 (materialCatalog)', () => {
  it('兩階段 6 項屬性判定：未集齊視為既設且不計 BOM，完整集齊 6 項即自動判定為新設零件並計入 BOM', () => {
    const def = getDefById('pe_pipe_iso');
    const group: LibraryBlockGroup = {
      id: 'libgrp_pe_pipe',
      category: 'PE',
      name: 'PE管',
      partCodePrefix: 'A01',
      baseCategory: 'PE',
      measureMode: 'METER',
      memberIds: ['pe_pipe_iso'],
      createdAt: '2026-12-01T00:00:00Z',
    };

    // 階段 1 剛貼上畫布：僅有繼承 4 項，尚缺「規格」與「物料編號-後6碼」-> 視為既設（不計 BOM，不顯示異常警告）
    const incompleteEl = makeEl('pe_pipe_iso', {
      id: 'p_inc',
      blockName: 'PE管',
      partCodePrefix: 'A01',
      partCodeSuffix: '',
      partCode: '',
      diameter: '',
      blockCategory: 'PE',
      measureMode: 'METER',
      strokeColor: '#dc2626',
      lengthM: 3.0,
    });

    const stateInc = resolveElementMaterialState(incompleteEl, def, { blockGroups: [group] });
    expect(stateInc.hasMaterialAttrs).toBe(true);
    expect(stateInc.installStatus).toBe('EXISTING');
    expect(stateInc.isCompletePart).toBe(false);
    expect(stateInc.showIncompleteHint).toBe(false);
    expect(stateInc.countsInBom).toBe(false);
    expect(stateInc.missingFields).toEqual(['規格', '物料編號-後6碼']);

    // 僅填規格但缺後 6 碼 -> 仍視為既設
    const halfEl: CanvasElement = { ...incompleteEl, diameter: 'Ø25' };
    const stateHalf = resolveElementMaterialState(halfEl, def, { blockGroups: [group] });
    expect(stateHalf.installStatus).toBe('EXISTING');
    expect(stateHalf.isCompletePart).toBe(false);
    expect(stateHalf.countsInBom).toBe(false);
    expect(stateHalf.missingFields).toEqual(['物料編號-後6碼']);

    // 階段 2 補齊後 2 項（規格 Ø25 + 後6碼 000025）與管線標示長度 3.0 -> 集齊全部 6 項，自動判定為新設零件並計入 BOM
    const completeEl: CanvasElement = {
      ...halfEl,
      partCodeSuffix: '000025',
      partCode: combinePartCode('A01', '000025'),
      customText: 'PE Ø25-3.0',
      pipeLabelLength: '3.0',
    };
    const stateDone = resolveElementMaterialState(completeEl, def, { blockGroups: [group] });
    expect(stateDone.installStatus).toBe('NEW');
    expect(stateDone.isCompletePart).toBe(true);
    expect(stateDone.showIncompleteHint).toBe(false);
    expect(stateDone.countsInBom).toBe(true);
    expect(stateDone.fullPartCode).toBe('A01-000025');

    const bom = generateBomSummary([incompleteEl, completeEl], [], { blockGroups: [group] });
    expect(bom.unnumberedRedCount).toBe(0);
    expect(bom.unlabeledPipeCount).toBe(0);
    expect(bom.totalNewPipeM).toBeCloseTo(3.0, 2);
    expect(bom.pipes[0]?.partCode).toBe('A01-000025');
    expect(bom.pipes[0]?.diameter).toBe('Ø25');
  });

  it('顏色與舊有屬性旗標完全脫鉤 BOM：集齊 6 屬性即為新設零件（不限顏色），缺任一項即為既設', () => {
    const def = getDefById('pe_ball_valve');
    const blueCompleteEl = makeEl('pe_ball_valve', {
      id: 'v_blue',
      blockName: 'PE球閥',
      partCodePrefix: 'B02',
      partCodeSuffix: '000050',
      partCode: 'B02-000050',
      diameter: 'Ø50',
      blockCategory: 'PE',
      measureMode: 'UNIT',
      strokeColor: '#1d4ed8',
    });
    const greenCompleteEl = makeEl('pe_ball_valve', {
      id: 'v_green',
      blockName: 'PE球閥',
      partCodePrefix: 'B02',
      partCodeSuffix: '000050',
      partCode: 'B02-000050',
      diameter: 'Ø50',
      blockCategory: 'PE',
      measureMode: 'UNIT',
      hasMaterialAttrs: false, // 舊資料旗標不再阻擋 6 屬性計數
      strokeColor: '#16a34a',
    });

    const blueState = resolveElementMaterialState(blueCompleteEl, def);
    expect(blueState.installStatus).toBe('NEW');
    expect(blueState.isCompletePart).toBe(true);
    expect(blueState.countsInBom).toBe(true);

    const greenState = resolveElementMaterialState(greenCompleteEl, def);
    expect(greenState.installStatus).toBe('NEW');
    expect(greenState.isCompletePart).toBe(true);
    expect(greenState.countsInBom).toBe(true);

    const bomBoth = generateBomSummary([blueCompleteEl, greenCompleteEl]);
    expect(bomBoth.totalFittingCount).toBe(2);
    expect(bomBoth.fittings[0]?.partCode).toBe('B02-000050');

    // 清空任一項基礎屬性（如清空名稱或分類）-> 立即降回既設且不計 BOM
    const clearedNameEl: CanvasElement = { ...blueCompleteEl, blockName: '' };
    const clearedCatEl: CanvasElement = { ...blueCompleteEl, blockCategory: '' };
    expect(resolveElementMaterialState(clearedNameEl, def).countsInBom).toBe(false);
    expect(resolveElementMaterialState(clearedNameEl, def).installStatus).toBe('EXISTING');
    expect(resolveElementMaterialState(clearedCatEl, def).countsInBom).toBe(false);
    expect(resolveElementMaterialState(clearedCatEl, def).installStatus).toBe('EXISTING');
  });

  it('未填齊屬性的任意顏色圖塊一律視為既設，不提示未完成且不計入零件統計', () => {
    const def = getDefById('pe_ball_valve');
    const existingEl = makeEl('pe_ball_valve', {
      id: 'existing_1',
      strokeColor: '#16a34a',
      diameter: '',
      partCodePrefix: '',
      partCodeSuffix: '',
    });

    const state = resolveElementMaterialState(existingEl, def);
    expect(state.hasMaterialAttrs).toBe(true);
    expect(state.installStatus).toBe('EXISTING');
    expect(state.showIncompleteHint).toBe(false);
    expect(state.countsInBom).toBe(false);

    const bom = generateBomSummary([existingEl]);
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

  it('後 6 碼雙 3 碼拆分、合併、純數字過濾、自動跳格與貼上拆分', () => {
    expect(sanitizePartCodeSuffixPartInput('a0-1b23')).toBe('012');
    expect(splitPartCodeSuffixParts('000025')).toEqual(['000', '025']);
    expect(splitPartCodeSuffixParts('000-025')).toEqual(['000', '025']);
    expect(splitPartCodeSuffixParts('01')).toEqual(['01', '']);
    expect(splitPartCodeSuffixParts('')).toEqual(['', '']);
    expect(mergePartCodeSuffixParts('000', '025')).toBe('000025');
    expect(mergePartCodeSuffixParts('0a0', '2-5')).toBe('0025');

    // 第一組輸入未滿 3 碼不跳格
    const typing2 = resolvePartCodeSuffixSegmentInput(1, '00', ['', '']);
    expect(typing2).toEqual({
      parts: ['00', ''],
      shouldFocusSecond: false,
      combined: '00',
    });

    // 第一組輸入滿 3 碼自動跳至第二組
    const typing3 = resolvePartCodeSuffixSegmentInput(1, '000', ['00', '']);
    expect(typing3).toEqual({
      parts: ['000', ''],
      shouldFocusSecond: true,
      combined: '000',
    });

    // 第一組已滿 3 碼但誤按非數字字元，值未改變不應誤觸跳格
    const invalidChar = resolvePartCodeSuffixSegmentInput(1, '000a', ['000', '']);
    expect(invalidChar).toEqual({
      parts: ['000', ''],
      shouldFocusSecond: false,
      combined: '000',
    });

    // 第一組貼上 6 碼數字（或含連字號）：自動拆為前 3 碼與後 3 碼，並跳至第二組
    const pasted6 = resolvePartCodeSuffixSegmentInput(1, '000025', ['', '']);
    expect(pasted6).toEqual({
      parts: ['000', '025'],
      shouldFocusSecond: true,
      combined: '000025',
    });

    const pastedWithDash = resolvePartCodeSuffixSegmentInput(1, '123-45678', ['', '']);
    expect(pastedWithDash).toEqual({
      parts: ['123', '456'],
      shouldFocusSecond: true,
      combined: '123456',
    });

    // 第二組正常輸入並與第一組合併為 6 碼
    const part2Typed = resolvePartCodeSuffixSegmentInput(2, '025', ['000', '02']);
    expect(part2Typed).toEqual({
      parts: ['000', '025'],
      shouldFocusSecond: false,
      combined: '000025',
    });

    // 第一組為空時於第二組貼上 6 碼亦自動拆分
    const pastedOnSecondWhenFirstEmpty = resolvePartCodeSuffixSegmentInput(2, '000025', ['', '']);
    expect(pastedOnSecondWhenFirstEmpty).toEqual({
      parts: ['000', '025'],
      shouldFocusSecond: false,
      combined: '000025',
    });

    // 第二組已有值時，在第一組多打第 4 碼不應覆蓋原有第二組
    const extraDigitOnPart1 = resolvePartCodeSuffixSegmentInput(1, '0009', ['000', '025'], false);
    expect(extraDigitOnPart1).toEqual({
      parts: ['000', '025'],
      shouldFocusSecond: false,
      combined: '000025',
    });

    // 顯式貼上超過 3 碼時則依 3+3 拆分覆寫
    const explicitPasteOverwrite = resolvePartCodeSuffixSegmentInput(1, '1234', ['000', '025'], true);
    expect(explicitPasteOverwrite).toEqual({
      parts: ['123', '4'],
      shouldFocusSecond: true,
      combined: '1234',
    });
  });

  it('規格雙框解析／組合、17 顆數字快選依序填入與「第一框須大於第二框（角度 45、90 除外）」驗證', () => {
    expect([...COMMON_SPEC_PRESETS]).toEqual([
      '20',
      '25',
      '32',
      '40',
      '45',
      '50',
      '65',
      '75',
      '80',
      '90',
      '100',
      '110',
      '150',
      '160',
      '200',
      '225',
      '250',
    ]);

    expect(sanitizeSpecDiameterPartInput('Ø50a')).toBe('50');
    expect(sanitizeSpecDiameterPartInput('12.5.3')).toBe('12.53');
    expect(sanitizeSpecDiameterPartInput('.5')).toBe('5');

    // 解析與組合（相容全形 × 與舊非數字規格）
    expect(parseSpecDiameterParts('Ø50x32')).toEqual(['50', '32']);
    expect(parseSpecDiameterParts('Ø100×25')).toEqual(['100', '25']);
    expect(parseSpecDiameterParts('Ø32')).toEqual(['32', '']);
    expect(parseSpecDiameterParts('R1')).toEqual(['R1', '']);
    expect(parseSpecDiameterParts('')).toEqual(['', '']);

    expect(composeSpecFromDiameterParts('32', '')).toBe('Ø32');
    expect(composeSpecFromDiameterParts('50', '32')).toBe('Ø50x32');
    expect(composeSpecFromDiameterParts('32', '45')).toBe('Ø32x45');
    expect(composeSpecFromDiameterParts('', '')).toBe('');
    expect(composeSpecFromDiameterParts('', '32')).toBe('');

    // 大小規則驗證（一般異徑須第一框 > 第二框；第二框為角度 45 或 90 時豁免）
    expect(isValidSpecDiameterOrder('', '')).toBe(true);
    expect(isValidSpecDiameterOrder('50', '')).toBe(true);
    expect(isValidSpecDiameterOrder('50', '32')).toBe(true);
    expect(isValidSpecDiameterOrder('50', '50')).toBe(false);
    expect(isValidSpecDiameterOrder('32', '50')).toBe(false);
    expect(isValidSpecDiameterOrder('', '32')).toBe(false);
    expect(isValidSpecDiameterOrder('', '45')).toBe(false);
    expect(isValidSpecDiameterOrder('32', '45')).toBe(true);
    expect(isValidSpecDiameterOrder('20', '90')).toBe(true);
    expect(isValidSpecDiameterOrder('45', '45')).toBe(true);
    expect(isValidSpecDiameterOrder('90', '90')).toBe(true);
    expect(isValidSpecDiameterOrder('100', '45')).toBe(true);

    // 快選目標與停用狀態：第 1 框為 32 時，20、25、45、90 可點選，32、50 等被阻擋
    expect(getSpecQuickPickTargetSegment(['', ''], null)).toBe(1);
    const step1 = resolveSpecQuickPickApply('32', ['', ''], null);
    expect(step1).toEqual({
      valid: true,
      parts: ['32', ''],
      composed: 'Ø32',
      targetSegment: 1,
    });

    expect(getSpecQuickPickTargetSegment(['32', ''], null)).toBe(2);
    expect(isSpecQuickPickTokenDisabled('20', ['32', ''], null)).toBe(false);
    expect(isSpecQuickPickTokenDisabled('25', ['32', ''], null)).toBe(false);
    expect(isSpecQuickPickTokenDisabled('45', ['32', ''], null)).toBe(false);
    expect(isSpecQuickPickTokenDisabled('90', ['32', ''], null)).toBe(false);
    expect(isSpecQuickPickTokenDisabled('32', ['32', ''], null)).toBe(true);
    expect(isSpecQuickPickTokenDisabled('50', ['32', ''], null)).toBe(true);

    // 嚴格阻擋不合規之異徑點選，但允許 45、90 角度填入
    const blockedEqual = resolveSpecQuickPickApply('32', ['32', ''], null);
    expect(blockedEqual.valid).toBe(false);
    expect(blockedEqual.parts).toEqual(['32', '']);

    const blockedLarger = resolveSpecQuickPickApply('50', ['32', ''], null);
    expect(blockedLarger.valid).toBe(false);
    expect(blockedLarger.parts).toEqual(['32', '']);

    const elbow45 = resolveSpecQuickPickApply('45', ['32', ''], null);
    expect(elbow45).toEqual({
      valid: true,
      parts: ['32', '45'],
      composed: 'Ø32x45',
      targetSegment: 2,
    });

    // 第二框為角度 45／90 時，焦點切回第一框允許任意管徑（不受 <= 45／90 阻擋）
    expect(isSpecQuickPickTokenDisabled('20', ['32', '45'], 1)).toBe(false);
    expect(isSpecQuickPickTokenDisabled('20', ['32', '90'], 1)).toBe(false);
    expect(resolveSpecQuickPickApply('20', ['32', '90'], 1)).toEqual({
      valid: true,
      parts: ['20', '90'],
      composed: 'Ø20x90',
      targetSegment: 1,
    });

    // 一般異徑：焦點切回第一框時，<= 第二框的按鈕阻擋；選 100 則更新為 Ø100x32
    expect(isSpecQuickPickTokenDisabled('32', ['50', '32'], 1)).toBe(true);
    expect(isSpecQuickPickTokenDisabled('25', ['50', '32'], 1)).toBe(true);
    expect(isSpecQuickPickTokenDisabled('100', ['50', '32'], 1)).toBe(false);
    const step3 = resolveSpecQuickPickApply('100', ['50', '32'], 1);
    expect(step3).toEqual({
      valid: true,
      parts: ['100', '32'],
      composed: 'Ø100x32',
      targetSegment: 1,
    });

    // 雙向反查：組合字串 Ø100x25 可命中舊記憶 Ø100×25，且後 6 碼反查回填雙框
    const catalog = upsertSpecSuffixMemory({}, 'G06', 'Ø100×25', '123456');
    const matchedSuffix = lookupSuffixBySpec(catalog, 'G06', composeSpecFromDiameterParts('100', '25'));
    expect(matchedSuffix).toBe('123456');
    expect(splitPartCodeSuffixParts(matchedSuffix)).toEqual(['123', '456']);
    const reversedSpec = lookupSpecBySuffix(catalog, 'G06', '123456');
    expect(parseSpecDiameterParts(reversedSpec)).toEqual(['100', '25']);
  });

  it('規格 → 後 6 碼一對一左側補零映射與單口徑補 000 預設規則（含 45／90 角度）', () => {
    expect(derivePartCodeSuffixFromDiameterParts('50', '32')).toBe('050032');
    expect(derivePartCodeSuffixFromDiameterParts('100', '25')).toBe('100025');
    expect(derivePartCodeSuffixFromDiameterParts('32', '')).toBe('032000');
    expect(derivePartCodeSuffixFromDiameterParts('32', '45')).toBe('032045');
    expect(derivePartCodeSuffixFromDiameterParts('20', '90')).toBe('020090');
    expect(derivePartCodeSuffixFromDiameterParts('', '')).toBe('');

    expect(derivePartCodeSuffixFromSpec('Ø50x32')).toBe('050032');
    expect(derivePartCodeSuffixFromSpec('Ø100×25')).toBe('100025');
    expect(derivePartCodeSuffixFromSpec('Ø32')).toBe('032000');
    expect(derivePartCodeSuffixFromSpec('Ø32x45')).toBe('032045');
    expect(derivePartCodeSuffixFromSpec('Ø20x90')).toBe('020090');
    expect(derivePartCodeSuffixFromSpec('')).toBe('');

    // 非 1~3 碼純整數（如小數、超長數字或非數字）不強行拼出非法後 6 碼
    expect(derivePartCodeSuffixFromDiameterParts('12.5', '')).toBe('');
    expect(derivePartCodeSuffixFromDiameterParts('1000', '25')).toBe('');
    expect(derivePartCodeSuffixFromSpec('R1')).toBe('');

    // 拆分至中 3 碼與末 3 碼輸入框
    expect(splitPartCodeSuffixParts(derivePartCodeSuffixFromSpec('Ø50x32'))).toEqual(['050', '032']);
    expect(splitPartCodeSuffixParts(derivePartCodeSuffixFromSpec('Ø32'))).toEqual(['032', '000']);
    expect(splitPartCodeSuffixParts(derivePartCodeSuffixFromSpec('Ø32x45'))).toEqual(['032', '045']);
  });

  it('手動標記 excludeFromBom 時保留完整 6 項屬性並排除於 BOM 統計，取消標記後恢復計入', () => {
    const def = getDefById('pe_ball_valve');
    const excludedEl = makeEl('pe_ball_valve', {
      id: 'excluded_valve',
      strokeColor: '#2563eb',
      diameter: 'Ø50',
      partCodePrefix: 'B02',
      partCodeSuffix: '050000',
      excludeFromBom: true,
    });

    const excludedState = resolveElementMaterialState(excludedEl, def);
    expect(excludedState.isCompletePart).toBe(true);
    expect(excludedState.excludeFromBom).toBe(true);
    expect(excludedState.countsInBom).toBe(false);
    expect(excludedState.installStatus).toBe('EXISTING');
    expect(excludedState.spec).toBe('Ø50');
    expect(excludedState.partCodeSuffix).toBe('050000');

    const bomExcluded = generateBomSummary([excludedEl]);
    expect(bomExcluded.totalFittingCount).toBe(0);
    expect(bomExcluded.fittings).toHaveLength(0);

    const restoredEl = { ...excludedEl, excludeFromBom: false, strokeColor: '#dc2626' };
    const restoredState = resolveElementMaterialState(restoredEl, def);
    expect(restoredState.excludeFromBom).toBe(false);
    expect(restoredState.countsInBom).toBe(true);
    expect(restoredState.installStatus).toBe('NEW');

    const bomRestored = generateBomSummary([restoredEl]);
    expect(bomRestored.totalFittingCount).toBe(1);
    expect(bomRestored.fittings[0]?.partCode).toBe('B02-050000');
  });

  it('集齊 6 屬性時物件以新設紅渲染，轉為不計 BOM 後物件變為既設藍且標註文字顏色不變', () => {
    const def = getDefById('pe_ball_valve');
    const completeEl = makeEl('pe_ball_valve', {
      id: 'bom_color_valve',
      strokeColor: '#16a34a',
      diameter: 'Ø100',
      partCodePrefix: 'G01',
      partCodeSuffix: '100000',
      showLabel: true,
      excludeFromBom: false,
    });

    // 計入 BOM：物件強制渲染為新設紅，文字保留原本 #16a34a
    expect(resolveStampElementRenderStrokeColor(completeEl, def)).toBe(ELEMENT_COLOR_NEW);
    expect(getElementLabelColor(completeEl)).toBe('#16a34a');

    // 透過 store 執行「轉為不計 BOM」：物件切為既設藍，文字鎖定維持 #16a34a 不變
    useEditorStore.setState({
      elements: [completeEl],
      selectedIds: [completeEl.id],
      workspaceMode: 'STAMP',
    });
    useEditorStore.getState().setSelectedExcludeFromBom(true, false);

    const afterExclude = useEditorStore.getState().elements[0];
    expect(afterExclude.excludeFromBom).toBe(true);
    expect(afterExclude.strokeColor).toBe(ELEMENT_COLOR_EXISTING);
    expect(afterExclude.labelColor).toBe('#16a34a');
    expect(getElementLabelColor(afterExclude)).toBe('#16a34a');
    expect(resolveStampElementRenderStrokeColor(afterExclude, def)).toBe(ELEMENT_COLOR_EXISTING);

    // 出圖 SVG 渲染：物件線色為既設藍，文字顏色維持原本 #16a34a
    const excludedSvg = renderElementsToSvgString([afterExclude], { scaleCm: 1, scaleM: 1 });
    expect(excludedSvg).toContain(ELEMENT_COLOR_EXISTING);
    expect(excludedSvg).toContain('fill="#16a34a"');

    // 再次「恢復計入 BOM」：物件回到新設紅，文字仍維持 #16a34a 不變
    useEditorStore.getState().setSelectedExcludeFromBom(false, false);
    const afterRestore = useEditorStore.getState().elements[0];
    expect(afterRestore.excludeFromBom).toBe(false);
    expect(afterRestore.strokeColor).toBe(ELEMENT_COLOR_NEW);
    expect(afterRestore.labelColor).toBe('#16a34a');
    expect(getElementLabelColor(afterRestore)).toBe('#16a34a');
    expect(resolveStampElementRenderStrokeColor(afterRestore, def)).toBe(ELEMENT_COLOR_NEW);

    const restoredSvg = renderElementsToSvgString([afterRestore], { scaleCm: 1, scaleM: 1 });
    expect(restoredSvg).toContain(ELEMENT_COLOR_NEW);
    expect(restoredSvg).toContain('fill="#16a34a"');
  });
});

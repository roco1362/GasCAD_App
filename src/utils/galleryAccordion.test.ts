import { describe, expect, it } from 'vitest';
import {
  DRAFT_SECTION_KEY,
  normalizePersistedAccordionKey,
  resolveSmartCreateTargetFolderId,
  toggleAccordionSection,
} from './galleryAccordion';

describe('專案總覽單一展開（手風琴）與智慧新增目標位置判斷', () => {
  it('toggleAccordionSection 確保同一時間最多僅展開一個分區，且允許全部收合', () => {
    // 預設全收起 -> 展開「既有竣工圖檔案」
    let state = toggleAccordionSection(null, 'folder_archive');
    expect(state).toBe('folder_archive');

    // 點擊另一個資料夾「115」 -> 自動收起原本展開者，改展開「115」
    state = toggleAccordionSection(state, 'folder_115');
    expect(state).toBe('folder_115');

    // 點擊「進行中 / 草稿專案」 -> 自動收起「115」，僅展開草稿區
    state = toggleAccordionSection(state, DRAFT_SECTION_KEY);
    expect(state).toBe(DRAFT_SECTION_KEY);

    // 再次點擊目前展開中的項目 -> 全部收起（沒有任何向下箭頭）
    state = toggleAccordionSection(state, DRAFT_SECTION_KEY);
    expect(state).toBeNull();
  });

  it('resolveSmartCreateTargetFolderId 依展開狀態智慧決定建立位置（情境 A 與情境 B）', () => {
    const validRoots = new Set(['folder_archive', 'folder_115']);

    // 情境 A：根目錄下「既有竣工圖檔案」展開（⌄） -> 建立於該資料夾內部
    expect(
      resolveSmartCreateTargetFolderId({
        currentFolderId: null,
        expandedSectionKey: 'folder_archive',
        validRootFolderIds: validRoots,
      })
    ).toBe('folder_archive');

    // 情境 B1：所有資料夾皆收起（null） -> 建立於最外層（根目錄 null）
    expect(
      resolveSmartCreateTargetFolderId({
        currentFolderId: null,
        expandedSectionKey: null,
        validRootFolderIds: validRoots,
      })
    ).toBeNull();

    // 情境 B2：僅「進行中 / 草稿專案」展開 -> 同樣屬於最外層（根目錄 null）
    expect(
      resolveSmartCreateTargetFolderId({
        currentFolderId: null,
        expandedSectionKey: DRAFT_SECTION_KEY,
        validRootFolderIds: validRoots,
      })
    ).toBeNull();

    // 情境 A2：已點進某個子資料夾內瀏覽 -> 直接建立於目前所在子資料夾
    expect(
      resolveSmartCreateTargetFolderId({
        currentFolderId: 'sub_folder_xyz',
        expandedSectionKey: null,
        validRootFolderIds: validRoots,
      })
    ).toBe('sub_folder_xyz');

    // 若原本展開的資料夾已不存在（被刪除），安全回退至根目錄
    expect(
      resolveSmartCreateTargetFolderId({
        currentFolderId: null,
        expandedSectionKey: 'deleted_folder',
        validRootFolderIds: validRoots,
      })
    ).toBeNull();
  });

  it('normalizePersistedAccordionKey 支援新版單鍵與舊版多選陣列平滑遷移', () => {
    const validRoots = new Set(['f1', 'f2']);

    // 明確全部收合（空字串）
    expect(
      normalizePersistedAccordionKey({
        savedAccordionKey: '',
        legacyExpandedIds: ['f1'],
        legacyDraftExpanded: true,
        validRootFolderIds: validRoots,
      })
    ).toBeNull();

    // 新版已存特定資料夾
    expect(
      normalizePersistedAccordionKey({
        savedAccordionKey: 'f2',
        legacyExpandedIds: ['f1'],
        legacyDraftExpanded: true,
        validRootFolderIds: validRoots,
      })
    ).toBe('f2');

    // 舊版多選陣列遷移：收斂為最後一個有效資料夾
    expect(
      normalizePersistedAccordionKey({
        savedAccordionKey: null,
        legacyExpandedIds: ['f1', 'f2'],
        legacyDraftExpanded: true,
        validRootFolderIds: validRoots,
      })
    ).toBe('f2');

    // 舊版僅展開草稿區
    expect(
      normalizePersistedAccordionKey({
        savedAccordionKey: null,
        legacyExpandedIds: [],
        legacyDraftExpanded: true,
        validRootFolderIds: validRoots,
      })
    ).toBe(DRAFT_SECTION_KEY);
  });
});

export const DRAFT_SECTION_KEY = '__DRAFT__';

/**
 * 專案總覽根目錄「單一展開（手風琴）」狀態鍵：
 * - `null`：所有分區與資料夾皆收起（畫面上沒有任何向下箭頭）
 * - `DRAFT_SECTION_KEY`：「進行中 / 草稿專案」展開
 * - `<folderId>`：對應的頂層資料夾群組展開
 */
export type GalleryExpandedSectionKey = string | null;

/**
 * 手風琴單一展開切換：
 * - 點擊目前唯一展開中的項目 -> 全部收起（回傳 null）
 * - 點擊其他已收起的項目 -> 展開該項目並自動收起原本展開者
 */
export function toggleAccordionSection(
  currentKey: GalleryExpandedSectionKey,
  targetKey: string
): GalleryExpandedSectionKey {
  return currentKey === targetKey ? null : targetKey;
}

/**
 * 從新版持久化鍵或舊版多選展開陣列平滑載入單一展開狀態。
 * - `savedAccordionKey === ''` 表示使用者明確將全部收合（回傳 null）
 */
export function normalizePersistedAccordionKey(params: {
  savedAccordionKey: string | null | undefined;
  legacyExpandedIds: string[] | null;
  legacyDraftExpanded: boolean | null;
  validRootFolderIds: Set<string>;
}): GalleryExpandedSectionKey {
  const { savedAccordionKey, legacyExpandedIds, legacyDraftExpanded, validRootFolderIds } = params;

  if (savedAccordionKey !== null && savedAccordionKey !== undefined) {
    if (savedAccordionKey === '') return null;
    if (savedAccordionKey === DRAFT_SECTION_KEY) return DRAFT_SECTION_KEY;
    if (validRootFolderIds.has(savedAccordionKey)) return savedAccordionKey;
    return null;
  }

  // 向下相容舊版多選陣列：優先取最後一個仍存在的展開資料夾，否則依舊版草稿展開偏好
  if (Array.isArray(legacyExpandedIds) && legacyExpandedIds.length > 0) {
    for (let i = legacyExpandedIds.length - 1; i >= 0; i -= 1) {
      const id = legacyExpandedIds[i];
      if (validRootFolderIds.has(id)) return id;
    }
  }
  if (legacyDraftExpanded === true) return DRAFT_SECTION_KEY;
  return null;
}

/**
 * 智慧判斷「新增竣工圖」與「新增資料夾」的目標歸屬資料夾 ID：
 * - 若使用者已進入某子資料夾內（`currentFolderId !== null`）：直接建立於該子資料夾內
 * - 情境 A（根目錄下有某個資料夾處於展開狀態 `⌄`）：建立於該展開資料夾內部
 * - 情境 B（所有資料夾皆收起，或僅「進行中 / 草稿專案」展開）：建立於最外層（根目錄 `null`）
 */
export function resolveSmartCreateTargetFolderId(params: {
  currentFolderId: string | null;
  expandedSectionKey: GalleryExpandedSectionKey;
  validRootFolderIds: Set<string>;
}): string | null {
  const { currentFolderId, expandedSectionKey, validRootFolderIds } = params;
  if (currentFolderId !== null) return currentFolderId;
  if (
    expandedSectionKey &&
    expandedSectionKey !== DRAFT_SECTION_KEY &&
    validRootFolderIds.has(expandedSectionKey)
  ) {
    return expandedSectionKey;
  }
  return null;
}

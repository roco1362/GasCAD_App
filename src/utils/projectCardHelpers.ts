import type { SavedProject } from '../types/project';

export type ProjectTableSortField = 'drawingZone' | 'name' | 'constructionDate';
export type ProjectTableSortDir = 'asc' | 'desc';

export interface ProjectTableSort {
  field: ProjectTableSortField;
  dir: ProjectTableSortDir;
}

export interface ProjectCardMeta {
  location: string;
  drawingZone: string;
  constructionDate: string;
  projectCategory: string;
  contractor: string;
}

/**
 * 讀取專案的「工程位置」欄位：
 * 優先取單一資料源 `payload.caseInfo.projectLocation`，舊檔無 caseInfo 時回退讀取 `outputConfig.frameData.address`。
 */
export function getProjectLocation(project: SavedProject): string {
  const fromCaseInfo = project.payload.caseInfo?.projectLocation?.trim();
  if (fromCaseInfo) return fromCaseInfo;
  const fromFrame = project.payload.outputConfig?.frameData?.address?.trim();
  if (fromFrame) return fromFrame;
  return '';
}

/** 讀取專案的「圖區」欄位（優先 caseInfo，舊檔回退 frameData） */
export function getProjectDrawingZone(project: SavedProject): string {
  const fromCaseInfo = project.payload.caseInfo?.drawingZone?.trim();
  if (fromCaseInfo) return fromCaseInfo;
  const fromFrame = project.payload.outputConfig?.frameData?.zone?.trim();
  if (fromFrame) return fromFrame;
  return '';
}

/** 讀取專案的「施工日期」欄位（優先 caseInfo，舊檔回退 frameData） */
export function getProjectConstructionDate(project: SavedProject): string {
  const fromCaseInfo = project.payload.caseInfo?.constructionDate?.trim();
  if (fromCaseInfo) return fromCaseInfo;
  const fromFrame = project.payload.outputConfig?.frameData?.date?.trim();
  if (fromFrame) return fromFrame;
  return '';
}

/** 讀取專案的「工程類別」欄位（優先 caseInfo，舊檔回退 frameData） */
export function getProjectCategory(project: SavedProject): string {
  const fromCaseInfo = project.payload.caseInfo?.projectCategory?.trim();
  if (fromCaseInfo) return fromCaseInfo;
  const fromFrame = project.payload.outputConfig?.frameData?.projectTitle?.trim();
  if (fromFrame) return fromFrame;
  return '';
}

/** 讀取專案的「承裝商」欄位（優先 caseInfo，舊檔回退 frameData） */
export function getProjectContractor(project: SavedProject): string {
  const fromCaseInfo = project.payload.caseInfo?.contractor?.trim();
  if (fromCaseInfo) return fromCaseInfo;
  const fromFrame = project.payload.outputConfig?.frameData?.contractor?.trim();
  if (fromFrame) return fromFrame;
  return '';
}

/** 一次取得卡片展示所需的案件基本資料欄位 */
export function getProjectCardMeta(project: SavedProject): ProjectCardMeta {
  return {
    location: getProjectLocation(project),
    drawingZone: getProjectDrawingZone(project),
    constructionDate: getProjectConstructionDate(project),
    projectCategory: getProjectCategory(project),
    contractor: getProjectContractor(project),
  };
}

/**
 * 產生 Google Maps 通用導航連結（支援電腦版網頁與手機端自動喚起 Google Maps App）。
 * 若工程位置為空白則回傳 null。
 */
export function buildGoogleMapsNavUrl(projectLocation: string): string | null {
  const trimmed = projectLocation.trim();
  if (!trimmed) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(trimmed)}`;
}

/**
 * 格式化專案最後更新時間（同年度顯示 MM/DD HH:mm；跨年度顯示 YYYY/MM/DD HH:mm）。
 */
export function formatProjectUpdatedAt(isoString: string, now: Date = new Date()): string {
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  if (d.getFullYear() !== now.getFullYear()) {
    return `${d.getFullYear()}/${mm}/${dd} ${hh}:${min}`;
  }
  return `${mm}/${dd} ${hh}:${min}`;
}

/**
 * 產生列表檢視精簡摘要：
 * 依序組合「工程編號 · 圖區 · 更新時間」，空白欄位自動略過。
 */
export function formatProjectListSummary(project: SavedProject, now: Date = new Date()): string {
  const projectCode =
    project.payload.caseInfo?.projectCode?.trim() ||
    project.payload.outputConfig?.frameData?.jobNo?.trim() ||
    '';
  const drawingZone = getProjectDrawingZone(project);
  const updatedText = formatProjectUpdatedAt(project.updatedAt, now);

  return [projectCode, drawingZone, updatedText].filter(Boolean).join(' · ');
}

/**
 * 將民國或西元施工日期（單日如 115.11.29 或區間如 115.02.08~115.02.10）轉為可比較的數值排序鍵（YYYYMMDD）。
 * 無法解析或空白時回傳 null（排序時自動排於尾端）。
 */
export function parseRocConstructionDateSortKey(dateStr: string): number | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const startPart = trimmed.split(/[~～]/)[0]?.trim() || '';
  const match = /^(\d{2,4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(startPart);
  if (!match) return null;
  const rawYear = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(rawYear) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const adYear = rawYear < 1900 ? rawYear + 1911 : rawYear;
  return adYear * 10000 + month * 100 + day;
}

/**
 * 依清單模式表頭欄位進行升冪／降冪排序（空白值永遠置底，不干擾有效資料）。
 */
export function sortProjectsByTableColumn(
  list: SavedProject[],
  tableSort: ProjectTableSort | null
): SavedProject[] {
  if (!tableSort) return list;
  const copy = [...list];
  const factor = tableSort.dir === 'asc' ? 1 : -1;

  copy.sort((a, b) => {
    if (tableSort.field === 'name') {
      return a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }) * factor;
    }

    if (tableSort.field === 'drawingZone') {
      const za = getProjectDrawingZone(a);
      const zb = getProjectDrawingZone(b);
      if (!za && !zb) return a.name.localeCompare(b.name, 'zh-Hant', { numeric: true });
      if (!za) return 1;
      if (!zb) return -1;
      const cmp = za.localeCompare(zb, 'zh-Hant', { numeric: true });
      if (cmp !== 0) return cmp * factor;
      return a.name.localeCompare(b.name, 'zh-Hant', { numeric: true });
    }

    // constructionDate
    const da = getProjectConstructionDate(a);
    const db = getProjectConstructionDate(b);
    const ka = parseRocConstructionDateSortKey(da);
    const kb = parseRocConstructionDateSortKey(db);

    if (ka === null && kb === null) {
      if (!da && !db) return a.name.localeCompare(b.name, 'zh-Hant', { numeric: true });
      if (!da) return 1;
      if (!db) return -1;
      return da.localeCompare(db, 'zh-Hant', { numeric: true }) * factor;
    }
    if (ka === null) return 1;
    if (kb === null) return -1;
    if (ka !== kb) return (ka - kb) * factor;
    return a.name.localeCompare(b.name, 'zh-Hant', { numeric: true });
  });

  return copy;
}

const DUPLICATE_SUFFIX_REGEX = /_副本\d*$/;
const COPY_BADGE_REGEX = /_(副本\d*)$/;

/**
 * 產生不堆疊、不撞名的副本檔名：
 * - 若來源檔名已以 `_副本` 或 `_副本N` 結尾，先去除舊後綴再遞增編號，避免 `_副本_副本`。
 * - 依序尋找第一個未被佔用的 `${base}_副本`、`${base}_副本2`、`${base}_副本3`...
 */
export function buildDuplicateProjectName(
  sourceName: string,
  existingNames: string[]
): string {
  const base = sourceName.trim().replace(DUPLICATE_SUFFIX_REGEX, '');
  const used = new Set(existingNames.map((n) => n.trim()));
  const firstCandidate = `${base}_副本`;
  if (!used.has(firstCandidate)) {
    return firstCandidate;
  }
  let index = 2;
  while (used.has(`${base}_副本${index}`)) {
    index += 1;
  }
  return `${base}_副本${index}`;
}

/**
 * 若專案名稱結尾符合 `_副本` 或 `_副本N`，回傳徽章顯示文字（如 `副本`、`副本2`）；
 * 使用者自行重新命名移除後綴後即自動回傳 `null` 隱藏徽章。
 */
export function parseProjectCopyBadge(projectName: string): string | null {
  const match = COPY_BADGE_REGEX.exec(projectName.trim());
  return match ? match[1] : null;
}


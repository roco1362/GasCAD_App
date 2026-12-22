import type { FrameData } from './element';

/**
 * 案件基本資料屬性（單一資料源 Single Source of Truth）
 * 說明：修改後儲存至檔案主資料；出圖表手動改字不會回寫此處。
 */
export interface CaseBasicInfo {
  /** 檔名（自動產生）：預設由「工程編號 + 工程位置」組成 */
  fileName: string;

  /** 工程編號（案號） */
  projectCode: string;

  /** 圖區（例：A3-01、711區） */
  drawingZone: string;

  /** 工程位置 */
  projectLocation: string;

  /** 承裝商（例：欣中燃氣工程有限公司、相互關懷） */
  contractor: string;

  /** 挖路許可證號（選填） */
  excavationPermitNo?: string;

  /** 派工編號（選填） */
  dispatchNo?: string;

  /** 施工日期：支援單日或起訖區間（例：115.02.08~115.02.10 或 115.11.29） */
  constructionDate: string;

  /** 工程類別（例：欣中天然氣公司管線竣工圖、新設管線工程、改管工程） */
  projectCategory: string;

  /** 備註（選填） */
  notes?: string;
}

/** 工程類別常用快選選項 */
export const DEFAULT_PROJECT_CATEGORIES = [
  '欣中天然氣公司管線竣工圖',
  '新設管線工程',
  '改管工程',
] as const;

/**
 * 依「工程編號 + 工程位置」產生預設檔名
 */
export function buildDefaultFileName(
  projectCode: string,
  projectLocation: string
): string {
  const code = projectCode.trim();
  const location = projectLocation.trim();
  return [code, location].filter(Boolean).join(' ');
}

/** 出圖表各欄位是否曾於出圖區手動覆寫（true 表示保留出圖表手動改字，不被案件主資料覆蓋） */
export type FrameManualOverrides = Partial<Record<keyof FrameData, boolean>>;

/** 案件基本資料欄位與出圖表 FrameData 欄位的單向對照表 */
export const FRAME_FIELD_TO_CASE_FIELD: Record<keyof FrameData, keyof CaseBasicInfo> = {
  projectTitle: 'projectCategory',
  zone: 'drawingZone',
  date: 'constructionDate',
  permitNo: 'excavationPermitNo',
  dispatchNo: 'dispatchNo',
  jobNo: 'projectCode',
  address: 'projectLocation',
  contractor: 'contractor',
  note: 'notes',
};

const LAST_CONTRACTOR_STORAGE_KEY = 'giso_last_contractor_v1';

/** 讀取上次輸入的承裝商名稱（供新增空白案件預填） */
export function loadLastContractor(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return (localStorage.getItem(LAST_CONTRACTOR_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

/** 記住最近一次儲存的承裝商名稱 */
export function saveLastContractor(contractor: string): void {
  const trimmed = contractor.trim();
  if (!trimmed || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LAST_CONTRACTOR_STORAGE_KEY, trimmed);
  } catch {
    // ignore storage errors
  }
}

/** 建立乾淨空白的案件基本資料（不預填示範假資料） */
export function createBlankCaseInfo(
  overrides?: Partial<CaseBasicInfo>,
  options?: { useRememberedContractor?: boolean }
): CaseBasicInfo {
  const useRemembered = options?.useRememberedContractor !== false;
  const projectCode = overrides?.projectCode ?? '';
  const projectLocation = overrides?.projectLocation ?? '';
  const contractor =
    overrides?.contractor !== undefined
      ? overrides.contractor
      : useRemembered
        ? loadLastContractor()
        : '';
  const autoName = buildDefaultFileName(projectCode, projectLocation);
  const fileName = overrides?.fileName !== undefined ? overrides.fileName : autoName;

  return {
    fileName,
    projectCode,
    drawingZone: overrides?.drawingZone ?? '',
    projectLocation,
    contractor,
    excavationPermitNo: overrides?.excavationPermitNo ?? '',
    dispatchNo: overrides?.dispatchNo ?? '',
    constructionDate: overrides?.constructionDate ?? '',
    projectCategory: overrides?.projectCategory ?? DEFAULT_PROJECT_CATEGORIES[0],
    notes: overrides?.notes ?? '',
  };
}

/** 將載入或使用者送出的局部 CaseBasicInfo 標準化為完整結構 */
export function normalizeCaseBasicInfo(
  raw?: Partial<CaseBasicInfo> | null,
  fallbackFileName = ''
): CaseBasicInfo {
  const projectCode = typeof raw?.projectCode === 'string' ? raw.projectCode : '';
  const projectLocation = typeof raw?.projectLocation === 'string' ? raw.projectLocation : '';
  const rawFileName = typeof raw?.fileName === 'string' ? raw.fileName.trim() : '';
  const autoName = buildDefaultFileName(projectCode, projectLocation);

  return {
    fileName: rawFileName || autoName || fallbackFileName,
    projectCode,
    drawingZone: typeof raw?.drawingZone === 'string' ? raw.drawingZone : '',
    projectLocation,
    contractor: typeof raw?.contractor === 'string' ? raw.contractor : '',
    excavationPermitNo: typeof raw?.excavationPermitNo === 'string' ? raw.excavationPermitNo : '',
    dispatchNo: typeof raw?.dispatchNo === 'string' ? raw.dispatchNo : '',
    constructionDate: typeof raw?.constructionDate === 'string' ? raw.constructionDate : '',
    projectCategory:
      typeof raw?.projectCategory === 'string' && raw.projectCategory.trim()
        ? raw.projectCategory
        : DEFAULT_PROJECT_CATEGORIES[0],
    notes: typeof raw?.notes === 'string' ? raw.notes : '',
  };
}

/** 決定最終專案檔名（優先取使用者檔名 -> 工程編號+工程位置 -> 備援檔名） */
export function resolveCaseFileName(
  info: Pick<CaseBasicInfo, 'fileName' | 'projectCode' | 'projectLocation'>,
  fallbackName: string
): string {
  const explicit = info.fileName.trim();
  if (explicit) return explicit;
  const built = buildDefaultFileName(info.projectCode, info.projectLocation);
  if (built) return built;
  return fallbackName;
}

/** 將案件基本資料轉換為出圖表標題欄 FrameData */
export function caseInfoToFrameData(info: CaseBasicInfo): FrameData {
  return {
    projectTitle: info.projectCategory || DEFAULT_PROJECT_CATEGORIES[0],
    zone: info.drawingZone || '',
    date: info.constructionDate || '',
    permitNo: info.excavationPermitNo || '',
    dispatchNo: info.dispatchNo || '',
    jobNo: info.projectCode || '',
    address: info.projectLocation || '',
    contractor: info.contractor || '',
    note: info.notes || '',
  };
}

/** 舊專案無 caseInfo 時，由既有的檔名與出圖表 FrameData 無痛推導案件基本資料 */
export function deriveCaseInfoFromLegacy(
  projectName: string,
  frameData?: Partial<FrameData> | null
): CaseBasicInfo {
  const projectCode = typeof frameData?.jobNo === 'string' ? frameData.jobNo : '';
  const projectLocation = typeof frameData?.address === 'string' ? frameData.address : '';
  const explicitName = (projectName || '').trim();
  const autoName = buildDefaultFileName(projectCode, projectLocation);

  return {
    fileName: explicitName || autoName,
    projectCode,
    drawingZone: typeof frameData?.zone === 'string' ? frameData.zone : '',
    projectLocation,
    contractor: typeof frameData?.contractor === 'string' ? frameData.contractor : '',
    excavationPermitNo: typeof frameData?.permitNo === 'string' ? frameData.permitNo : '',
    dispatchNo: typeof frameData?.dispatchNo === 'string' ? frameData.dispatchNo : '',
    constructionDate: typeof frameData?.date === 'string' ? frameData.date : '',
    projectCategory:
      typeof frameData?.projectTitle === 'string' && frameData.projectTitle.trim()
        ? frameData.projectTitle
        : DEFAULT_PROJECT_CATEGORIES[0],
    notes: typeof frameData?.note === 'string' ? frameData.note : '',
  };
}

/**
 * 單向同步：將最新案件基本資料套用至出圖表 FrameData。
 * - 若該欄位在 manualOverrides 中為 true（曾於出圖區手動改字），則保留出圖表目前內容。
 * - 其餘未手動改字的欄位自動跟隨最新案件基本資料更新。
 */
export function applyCaseInfoToFrameData(
  currentFrameData: FrameData,
  nextCaseInfo: CaseBasicInfo,
  manualOverrides?: FrameManualOverrides
): FrameData {
  const fromCase = caseInfoToFrameData(nextCaseInfo);
  const overrides = manualOverrides || {};
  return {
    projectTitle: overrides.projectTitle ? currentFrameData.projectTitle : fromCase.projectTitle,
    zone: overrides.zone ? currentFrameData.zone : fromCase.zone,
    date: overrides.date ? currentFrameData.date : fromCase.date,
    permitNo: overrides.permitNo ? currentFrameData.permitNo : fromCase.permitNo,
    dispatchNo: overrides.dispatchNo ? currentFrameData.dispatchNo : fromCase.dispatchNo,
    jobNo: overrides.jobNo ? currentFrameData.jobNo : fromCase.jobNo,
    address: overrides.address ? currentFrameData.address : fromCase.address,
    contractor: overrides.contractor ? currentFrameData.contractor : fromCase.contractor,
    note: overrides.note ? currentFrameData.note : fromCase.note,
  };
}

/** 判斷動態欄位綁定來源是否對應專案基本資料（排除 none 與 scale） */
export function isCaseInfoFrameBinding(binding?: string | null): binding is keyof FrameData {
  if (!binding || binding === 'none' || binding === 'scale') return false;
  return Object.prototype.hasOwnProperty.call(FRAME_FIELD_TO_CASE_FIELD, binding);
}

/**
 * 反向同步（三方連動）：當使用者在出圖區或表格內修改綁定專案基本資料的欄位時，
 * 回寫對應的 CaseBasicInfo 欄位；只要修改工程編號（jobNo）或工程位置（address），
 * 即自動重算檔名為「工程編號 + 工程位置」（同時自動解除 _副本 後綴）；
 * 若僅修改其他欄位（如圖區、施工日期），則暫時保留原檔名（含 _副本）。
 */
export function applyFrameFieldToCaseInfo(
  currentCaseInfo: CaseBasicInfo,
  currentProjectName: string,
  frameField: keyof FrameData,
  value: string
): { caseInfo: CaseBasicInfo; projectName: string } {
  const caseKey = FRAME_FIELD_TO_CASE_FIELD[frameField];
  const nextInfo: CaseBasicInfo = {
    ...currentCaseInfo,
    [caseKey]: value,
  };
  let nextFileName = currentCaseInfo.fileName;
  if (caseKey === 'projectCode' || caseKey === 'projectLocation') {
    const nextAutoName = buildDefaultFileName(nextInfo.projectCode, nextInfo.projectLocation);
    nextFileName = nextAutoName || currentCaseInfo.fileName;
  }
  nextInfo.fileName = nextFileName;
  return {
    caseInfo: nextInfo,
    projectName: nextFileName || currentProjectName,
  };
}

/** 判斷出圖表是否至少有一個欄位被手動改字覆寫 */
export function hasAnyFrameManualOverride(manualOverrides?: FrameManualOverrides): boolean {
  if (!manualOverrides) return false;
  return Object.values(manualOverrides).some(Boolean);
}

/** 取得目前所有被手動覆寫的出圖表欄位數 */
export function countFrameManualOverrides(manualOverrides?: FrameManualOverrides): number {
  if (!manualOverrides) return 0;
  return Object.values(manualOverrides).filter(Boolean).length;
}

/** 檢查專案的案件基本資料是否包含指定搜尋關鍵字（不分大小寫） */
export function caseInfoMatchesQuery(info: CaseBasicInfo | undefined | null, queryLower: string): boolean {
  if (!info || !queryLower) return false;
  return [
    info.fileName,
    info.projectCode,
    info.drawingZone,
    info.projectLocation,
    info.contractor,
    info.excavationPermitNo,
    info.dispatchNo,
    info.constructionDate,
    info.projectCategory,
    info.notes,
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .some((s) => s.toLowerCase().includes(queryLower));
}

/** 將 Date 轉為民國格式日期字串（例：115.02.08） */
export function formatRocDate(date: Date = new Date()): string {
  const rocYear = date.getFullYear() - 1911;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${rocYear}.${month}.${day}`;
}

/** 將 HTML date input 的 YYYY-MM-DD 轉為民國格式 YYY.MM.DD */
export function isoDateToRocDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return '';
  const rocYear = Number(match[1]) - 1911;
  if (!Number.isFinite(rocYear) || rocYear <= 0) return '';
  return `${rocYear}.${match[2]}.${match[3]}`;
}

/** 將民國格式 YYY.MM.DD（或區間起日）轉回 YYYY-MM-DD 供日曆選擇器預選 */
export function rocDateToIsoDate(rocDate: string): string {
  const firstPart = rocDate.split('~')[0]?.trim() || '';
  const match = /^(\d{2,3})[./-](\d{1,2})[./-](\d{1,2})$/.exec(firstPart);
  if (!match) return '';
  const adYear = Number(match[1]) + 1911;
  const month = String(Number(match[2])).padStart(2, '0');
  const day = String(Number(match[3])).padStart(2, '0');
  return `${adYear}-${month}-${day}`;
}

/** 組合單日或起訖區間施工日期字串 */
export function applyPickedRocDate(
  currentValue: string,
  pickedRocDate: string,
  mode: 'single' | 'rangeEnd'
): string {
  const picked = pickedRocDate.trim();
  if (!picked) return currentValue;
  if (mode === 'single') return picked;

  const trimmed = currentValue.trim();
  if (!trimmed) return picked;
  const startPart = trimmed.split('~')[0].trim();
  if (!startPart || startPart === picked) return picked;
  return `${startPart}~${picked}`;
}

export type CaseInfoPresetKind = 'contractor' | 'projectName';

export interface CaseInfoPresetStore {
  /** 使用者新增的常用選項 */
  items: string[];
  /** 使用者明確移除（×）的項目，避免預設值或舊專案彙整後再次出現 */
  hidden: string[];
}

export interface CaseInfoQuickPresetsBackup {
  contractors: CaseInfoPresetStore;
  projectNames: CaseInfoPresetStore;
}

const CONTRACTOR_PRESETS_STORAGE_KEY = 'giso_contractor_presets_v1';
const PROJECT_NAME_PRESETS_STORAGE_KEY = 'giso_project_name_presets_v1';

function getPresetStorageKey(kind: CaseInfoPresetKind): string {
  return kind === 'contractor' ? CONTRACTOR_PRESETS_STORAGE_KEY : PROJECT_NAME_PRESETS_STORAGE_KEY;
}

function dedupeStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function normalizePresetStore(raw: unknown): CaseInfoPresetStore {
  if (!raw || typeof raw !== 'object') {
    return { items: [], hidden: [] };
  }
  const obj = raw as Partial<CaseInfoPresetStore>;
  const items = dedupeStrings(obj.items);
  const itemSet = new Set(items);
  const hidden = dedupeStrings(obj.hidden).filter((h) => !itemSet.has(h));
  return { items, hidden };
}

/** 讀取指定欄位（承裝商／工程名稱）的常用下拉選單設定 */
export function loadCaseInfoPresetStore(kind: CaseInfoPresetKind): CaseInfoPresetStore {
  if (typeof localStorage === 'undefined') return { items: [], hidden: [] };
  try {
    const raw = localStorage.getItem(getPresetStorageKey(kind));
    if (!raw) return { items: [], hidden: [] };
    return normalizePresetStore(JSON.parse(raw));
  } catch {
    return { items: [], hidden: [] };
  }
}

/** 儲存指定欄位（承裝商／工程名稱）的常用下拉選單設定 */
export function saveCaseInfoPresetStore(
  kind: CaseInfoPresetKind,
  store: CaseInfoPresetStore
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const normalized = normalizePresetStore(store);
    localStorage.setItem(getPresetStorageKey(kind), JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
}

/** 新增一筆常用選項（若曾被移除會同步解除隱藏）並寫入 localStorage */
export function addCaseInfoPreset(kind: CaseInfoPresetKind, value: string): CaseInfoPresetStore {
  const trimmed = value.trim();
  const current = loadCaseInfoPresetStore(kind);
  if (!trimmed) return current;
  const next: CaseInfoPresetStore = {
    items: current.items.includes(trimmed) ? current.items : [...current.items, trimmed],
    hidden: current.hidden.filter((h) => h !== trimmed),
  };
  saveCaseInfoPresetStore(kind, next);
  return next;
}

/** 移除一筆常用選項（同時記錄於 hidden，避免預設值或舊專案彙整再次帶回） */
export function removeCaseInfoPreset(kind: CaseInfoPresetKind, value: string): CaseInfoPresetStore {
  const trimmed = value.trim();
  const current = loadCaseInfoPresetStore(kind);
  if (!trimmed) return current;
  const next: CaseInfoPresetStore = {
    items: current.items.filter((i) => i !== trimmed),
    hidden: current.hidden.includes(trimmed) ? current.hidden : [...current.hidden, trimmed],
  };
  saveCaseInfoPresetStore(kind, next);
  return next;
}

/**
 * 合併產出下拉選單顯示項目：
 * 預設項目（未隱藏） → 使用者新增項目 → 現有專案曾出現的值（未隱藏），自動去重。
 */
export function resolveCaseInfoPresetOptions(
  kind: CaseInfoPresetKind,
  store: CaseInfoPresetStore,
  projectValues: string[] = []
): string[] {
  const hiddenSet = new Set(store.hidden);
  const seen = new Set<string>();
  const result: string[] = [];

  const pushIfVisible = (raw: string, respectHidden: boolean) => {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) return;
    if (respectHidden && hiddenSet.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };

  if (kind === 'projectName') {
    for (const def of DEFAULT_PROJECT_CATEGORIES) {
      pushIfVisible(def, true);
    }
  }
  for (const item of store.items) {
    pushIfVisible(item, false);
  }
  for (const pv of projectValues) {
    pushIfVisible(pv, true);
  }
  return result;
}

/** 匯出承裝商與工程名稱常用選單（供整站備份使用） */
export function exportCaseInfoQuickPresets(): CaseInfoQuickPresetsBackup {
  return {
    contractors: loadCaseInfoPresetStore('contractor'),
    projectNames: loadCaseInfoPresetStore('projectName'),
  };
}

/** 還原承裝商與工程名稱常用選單（供整站還原使用） */
export function importCaseInfoQuickPresets(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const obj = raw as Partial<CaseInfoQuickPresetsBackup>;
  if (obj.contractors !== undefined) {
    saveCaseInfoPresetStore('contractor', normalizePresetStore(obj.contractors));
  }
  if (obj.projectNames !== undefined) {
    saveCaseInfoPresetStore('projectName', normalizePresetStore(obj.projectNames));
  }
}


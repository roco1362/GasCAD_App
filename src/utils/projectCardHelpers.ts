import type { SavedProject } from '../types/project';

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
 * 產生列表檢視（List View）第二行精簡摘要：
 * 依序組合「工程編號 · 圖區 · 更新時間」，空白欄位自動略過。
 */
export function formatProjectListSummary(project: SavedProject, now: Date = new Date()): string {
  const projectCode =
    project.payload.caseInfo?.projectCode?.trim() ||
    project.payload.outputConfig?.frameData?.jobNo?.trim() ||
    '';
  const drawingZone =
    project.payload.caseInfo?.drawingZone?.trim() ||
    project.payload.outputConfig?.frameData?.zone?.trim() ||
    '';
  const updatedText = formatProjectUpdatedAt(project.updatedAt, now);

  return [projectCode, drawingZone, updatedText].filter(Boolean).join(' · ');
}

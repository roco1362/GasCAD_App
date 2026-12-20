import { mergeSpecSuffixCatalogs } from '../../engine/materialCatalog';
import { mergeSnapPreferenceCatalogs } from '../../engine/snapPreferenceMemory';
import type { LibraryStoragePayload } from '../../types/block';
import type { ProjectFolder, SavedProject } from '../../types/project';
import { idbDelete, idbGet, idbSet } from './idb';
import {
  PROJECTS_STORAGE_KEY,
  hasUserLibraryData,
  normalizeLibraryPayload,
  pickBestLibrarySnapshot,
} from './persistence';

export const CLOUD_SYNC_CONFIG_KEY = 'giso_cloud_sync_config_v1';
export const GIST_SYNC_DESCRIPTION = '[GasCAD_App] 永久雲端同步資料庫 (請勿手動刪除)';
export const GIST_LIB_FILENAME = 'gascad_library_v3.json';
export const GIST_PROJECTS_FILENAME = 'gascad_projects_v3.json';
export const PAIRING_CODE_PREFIX = 'gascad-sync:';
export const GITHUB_TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?description=GasCAD_Cloud_Sync&scopes=gist';

export interface CloudSyncConfig {
  provider: 'github_gist';
  token: string;
  gistId: string;
  ownerLogin?: string;
  syncProjects: boolean;
  lastSyncedAt?: string;
}

export interface CloudProjectsPayload {
  format: 'GISO_CLOUD_PROJECTS';
  version: '3.0';
  updatedAt: string;
  projects: SavedProject[];
  folders: ProjectFolder[];
  galleryNote: string;
  deletedProjectIds?: Record<string, string>;
  deletedFolderIds?: Record<string, string>;
}

export interface CloudGistSnapshot {
  gistId: string;
  updatedAt: string;
  library: LibraryStoragePayload | null;
  projects: CloudProjectsPayload | null;
}

export interface UpdateSyncGistResult {
  projectsSkippedReason?: string;
}

interface GitHubGistFile {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GitHubGistRecord {
  id: string;
  description?: string | null;
  updated_at?: string;
  public?: boolean;
  files?: Record<string, GitHubGistFile>;
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

function normalizeCloudSyncConfig(raw: unknown): CloudSyncConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<CloudSyncConfig>;
  if (typeof parsed.token !== 'string' || !parsed.token.trim()) return null;
  return {
    provider: 'github_gist',
    token: parsed.token.trim(),
    gistId: typeof parsed.gistId === 'string' ? parsed.gistId.trim() : '',
    ownerLogin: typeof parsed.ownerLogin === 'string' ? parsed.ownerLogin : undefined,
    syncProjects: parsed.syncProjects !== false,
    lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : undefined,
  };
}

/** 偵測是否為 GitHub Fine-grained PAT（目前 GitHub Gist API 不支援 Fine-grained Token） */
export function isFineGrainedGitHubToken(token: string): boolean {
  return /^github_pat_/i.test(token.trim());
}

/** 產生跨裝置一鍵配對碼（同時綁定 Gist ID 與金鑰，徹底避免 Windows 與 iPhone 連到不同 Gist） */
export function encodePairingCode(token: string, gistId?: string): string {
  const cleanToken = token.trim();
  const cleanGistId = (gistId || '').trim();
  if (!cleanGistId) return cleanToken;
  return `${PAIRING_CODE_PREFIX}${cleanGistId}:${cleanToken}`;
}

/** 解析使用者貼上的純金鑰（ghp_...）或一鍵配對碼（gascad-sync:<gistId>:<token>），並清除不可見空白 */
export function parseTokenOrPairingInput(raw: string): { token: string; gistId?: string } {
  const cleaned = raw.replace(/[\u200B-\u200D\uFEFF\s]+/g, '');
  if (!cleaned) return { token: '' };
  if (cleaned.toLowerCase().startsWith(PAIRING_CODE_PREFIX)) {
    const rest = cleaned.slice(PAIRING_CODE_PREFIX.length);
    const sepIdx = rest.indexOf(':');
    if (sepIdx > 0 && sepIdx < rest.length - 1) {
      const gistId = rest.slice(0, sepIdx).trim();
      const token = rest.slice(sepIdx + 1).trim();
      if (gistId && token) {
        return { gistId, token };
      }
    }
  }
  return { token: cleaned };
}

export function loadCloudSyncConfig(): CloudSyncConfig | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_CONFIG_KEY);
    if (!raw) return null;
    return normalizeCloudSyncConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** 非同步讀取同步設定：若 iOS localStorage 空間不足遭清空，自動從 IndexedDB 還原 */
export async function loadCloudSyncConfigAsync(): Promise<CloudSyncConfig | null> {
  const fromLs = loadCloudSyncConfig();
  if (fromLs) return fromLs;
  try {
    const rawIdb = await idbGet<Partial<CloudSyncConfig>>(CLOUD_SYNC_CONFIG_KEY);
    const fromIdb = normalizeCloudSyncConfig(rawIdb);
    if (fromIdb) {
      saveCloudSyncConfig(fromIdb);
      return fromIdb;
    }
  } catch {
    // ignore IDB errors
  }
  return null;
}

export function saveCloudSyncConfig(config: CloudSyncConfig): void {
  const serialized = JSON.stringify(config);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CLOUD_SYNC_CONFIG_KEY, serialized);
    } catch {
      // 若 iOS localStorage 被大型專案快取塞滿，先釋放可由 IndexedDB 完整還原的專案快取再重試
      try {
        localStorage.removeItem(PROJECTS_STORAGE_KEY);
        localStorage.setItem(CLOUD_SYNC_CONFIG_KEY, serialized);
      } catch {
        // IndexedDB backup below still preserves config
      }
    }
  }
  void idbSet(CLOUD_SYNC_CONFIG_KEY, config);
}

export function clearCloudSyncConfig(): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(CLOUD_SYNC_CONFIG_KEY);
    } catch {
      // ignore
    }
  }
  void idbDelete(CLOUD_SYNC_CONFIG_KEY);
}

function libraryContentFingerprint(p: LibraryStoragePayload): string {
  return JSON.stringify({
    favorites: p.favorites,
    deletedBuiltinIds: p.deletedBuiltinIds,
    customBlocks: p.customBlocks,
    categoryOrder: p.categoryOrder,
    categoryListOrder: p.categoryListOrder || [],
    blockGroups: p.blockGroups || [],
    customCategories: p.customCategories || [],
    deletedBuiltinCategoryIds: p.deletedBuiltinCategoryIds || [],
    blockMetadata: p.blockMetadata || {},
    specSuffixCatalog: p.specSuffixCatalog || {},
    snapPreferenceCatalog: p.snapPreferenceCatalog || {},
    partCodeMigrationVersion: p.partCodeMigrationVersion || 0,
  });
}

function unionMergeLibraries(
  local: LibraryStoragePayload,
  remote: LibraryStoragePayload
): LibraryStoragePayload {
  const preferred = pickBestLibrarySnapshot([local, remote]) || local;
  const secondary = preferred === local ? remote : local;

  const seenBlocks = new Set(preferred.customBlocks.map((b) => b.id));
  const mergedCustomBlocks = [
    ...preferred.customBlocks,
    ...secondary.customBlocks.filter((b) => !seenBlocks.has(b.id)),
  ];

  const seenGroups = new Set((preferred.blockGroups || []).map((g) => g.id));
  const mergedBlockGroups = [
    ...(preferred.blockGroups || []),
    ...(secondary.blockGroups || []).filter((g) => !seenGroups.has(g.id)),
  ];

  const seenCats = new Set((preferred.customCategories || []).map((c) => c.id));
  const mergedCustomCategories = [
    ...(preferred.customCategories || []),
    ...(secondary.customCategories || []).filter((c) => !seenCats.has(c.id)),
  ];

  const mergedFavorites = Array.from(new Set([...preferred.favorites, ...secondary.favorites]));
  const mergedCategoryOrder = {
    ...(secondary.categoryOrder || {}),
    ...(preferred.categoryOrder || {}),
  };
  const mergedCategoryListOrder =
    preferred.categoryListOrder && preferred.categoryListOrder.length > 0
      ? Array.from(
          new Set([...preferred.categoryListOrder, ...(secondary.categoryListOrder || [])])
        )
      : secondary.categoryListOrder || [];
  const mergedMetadata = {
    ...(secondary.blockMetadata || {}),
    ...(preferred.blockMetadata || {}),
  };
  const mergedCatalog = mergeSpecSuffixCatalogs(
    preferred.specSuffixCatalog,
    secondary.specSuffixCatalog
  );
  const mergedSnapPrefs = mergeSnapPreferenceCatalogs(
    preferred.snapPreferenceCatalog,
    secondary.snapPreferenceCatalog
  );
  const nextRev = Math.max(local.revision || 0, remote.revision || 0) + 1;

  return normalizeLibraryPayload({
    ...preferred,
    updatedAt: new Date().toISOString(),
    revision: nextRev,
    customBlocks: mergedCustomBlocks,
    blockGroups: mergedBlockGroups,
    customCategories: mergedCustomCategories,
    favorites: mergedFavorites,
    categoryOrder: mergedCategoryOrder,
    categoryListOrder: mergedCategoryListOrder,
    blockMetadata: mergedMetadata,
    specSuffixCatalog: mergedCatalog,
    snapPreferenceCatalog: mergedSnapPrefs,
  });
}

/**
 * 合併本機與雲端圖塊庫：
 * - unionInitial = true（首次配對裝置時）：無損聯集合併兩邊的自訂圖塊、圖塊群、自訂分類與屬性，不遺失任何一邊
 * - unionInitial = false（日常雙向自動同步）：依單調 revision 決定勝負（空白預設永不覆蓋真實資料；同版號內容一致則跳過上傳，同版號離線分歧則無損聯集）
 */
export function mergeLibraryForCloud(
  localRaw: LibraryStoragePayload,
  remoteRaw: LibraryStoragePayload | null,
  options?: { unionInitial?: boolean }
): { merged: LibraryStoragePayload; needsLocalUpdate: boolean; needsRemoteUpdate: boolean } {
  const local = normalizeLibraryPayload(localRaw);
  const remote = remoteRaw ? normalizeLibraryPayload(remoteRaw) : null;

  if (!remote) {
    const nextRev = Math.max(1, local.revision || 0);
    return {
      merged: { ...local, revision: nextRev },
      needsLocalUpdate: nextRev !== (local.revision || 0),
      needsRemoteUpdate: true,
    };
  }

  if (options?.unionInitial) {
    const localHas = hasUserLibraryData(local);
    const remoteHas = hasUserLibraryData(remote);

    if (!localHas && remoteHas) {
      return {
        merged: remote,
        needsLocalUpdate: true,
        needsRemoteUpdate: false,
      };
    }
    if (localHas && !remoteHas) {
      const nextRev = Math.max(1, local.revision || 0, (remote.revision || 0) + 1);
      return {
        merged: { ...local, revision: nextRev },
        needsLocalUpdate: nextRev !== (local.revision || 0),
        needsRemoteUpdate: true,
      };
    }
    if (!localHas && !remoteHas) {
      const targetRev = Math.max(1, local.revision || 0, remote.revision || 0);
      return {
        merged: { ...remote, revision: targetRev },
        needsLocalUpdate: targetRev !== (local.revision || 0),
        needsRemoteUpdate: targetRev !== (remote.revision || 0),
      };
    }

    if (libraryContentFingerprint(local) === libraryContentFingerprint(remote)) {
      const targetRev = Math.max(local.revision || 0, remote.revision || 0);
      return {
        merged: { ...local, revision: targetRev },
        needsLocalUpdate: targetRev !== (local.revision || 0),
        needsRemoteUpdate: targetRev !== (remote.revision || 0),
      };
    }

    // 兩邊皆有不同資料：無損聯集合併並推進版本號
    return {
      merged: unionMergeLibraries(local, remote),
      needsLocalUpdate: true,
      needsRemoteUpdate: true,
    };
  }

  const localRev = local.revision || 0;
  const remoteRev = remote.revision || 0;
  if (localRev === remoteRev && localRev > 0) {
    if (libraryContentFingerprint(local) === libraryContentFingerprint(remote)) {
      return { merged: local, needsLocalUpdate: false, needsRemoteUpdate: false };
    }
    // 雙裝置離線同時修改到相同 revision：執行無損聯集合併避免任一邊遺失
    return {
      merged: unionMergeLibraries(local, remote),
      needsLocalUpdate: true,
      needsRemoteUpdate: true,
    };
  }

  const winner = pickBestLibrarySnapshot([local, remote]) || local;
  if (winner === remote) {
    return {
      merged: remote,
      needsLocalUpdate: true,
      needsRemoteUpdate: false,
    };
  }
  return {
    merged: local,
    needsLocalUpdate: false,
    needsRemoteUpdate: true,
  };
}

/** 依單筆 updatedAt 與刪除時間戳合併本機與雲端的專案與資料夾清單 */
export function mergeProjectsForCloud(
  local: CloudProjectsPayload,
  remote: CloudProjectsPayload | null
): { merged: CloudProjectsPayload; needsLocalUpdate: boolean; needsRemoteUpdate: boolean } {
  if (!remote) {
    return { merged: local, needsLocalUpdate: false, needsRemoteUpdate: true };
  }

  const mergedDeletedProj: Record<string, string> = { ...(local.deletedProjectIds || {}) };
  for (const [id, ts] of Object.entries(remote.deletedProjectIds || {})) {
    if (!mergedDeletedProj[id] || parseTimeMs(ts) > parseTimeMs(mergedDeletedProj[id])) {
      mergedDeletedProj[id] = ts;
    }
  }

  const mergedDeletedFolders: Record<string, string> = { ...(local.deletedFolderIds || {}) };
  for (const [id, ts] of Object.entries(remote.deletedFolderIds || {})) {
    if (!mergedDeletedFolders[id] || parseTimeMs(ts) > parseTimeMs(mergedDeletedFolders[id])) {
      mergedDeletedFolders[id] = ts;
    }
  }

  const projectMap = new Map<string, SavedProject>();
  for (const p of local.projects) {
    const delAt = parseTimeMs(mergedDeletedProj[p.id]);
    if (delAt > parseTimeMs(p.updatedAt)) continue;
    projectMap.set(p.id, p);
  }
  for (const p of remote.projects) {
    const delAt = parseTimeMs(mergedDeletedProj[p.id]);
    if (delAt > parseTimeMs(p.updatedAt)) continue;
    const prev = projectMap.get(p.id);
    if (!prev || parseTimeMs(p.updatedAt) > parseTimeMs(prev.updatedAt)) {
      projectMap.set(p.id, p);
    }
  }

  const folderMap = new Map<string, ProjectFolder>();
  for (const f of local.folders) {
    const delAt = parseTimeMs(mergedDeletedFolders[f.id]);
    if (delAt > parseTimeMs(f.updatedAt)) continue;
    folderMap.set(f.id, f);
  }
  for (const f of remote.folders) {
    const delAt = parseTimeMs(mergedDeletedFolders[f.id]);
    if (delAt > parseTimeMs(f.updatedAt)) continue;
    const prev = folderMap.get(f.id);
    if (!prev || parseTimeMs(f.updatedAt) > parseTimeMs(prev.updatedAt)) {
      folderMap.set(f.id, f);
    }
  }

  const mergedProjects = Array.from(projectMap.values());
  const mergedFolders = Array.from(folderMap.values());
  const localTime = parseTimeMs(local.updatedAt);
  const remoteTime = parseTimeMs(remote.updatedAt);
  const galleryNote =
    remoteTime > localTime
      ? remote.galleryNote || local.galleryNote
      : local.galleryNote || remote.galleryNote;

  const sig = (list: Array<{ id: string; updatedAt: string }>) =>
    list
      .map((x) => `${x.id}:${x.updatedAt}`)
      .sort()
      .join('|');

  const needsLocalUpdate =
    sig(mergedProjects) !== sig(local.projects) ||
    sig(mergedFolders) !== sig(local.folders) ||
    galleryNote !== local.galleryNote;

  const needsRemoteUpdate =
    sig(mergedProjects) !== sig(remote.projects) ||
    sig(mergedFolders) !== sig(remote.folders) ||
    galleryNote !== remote.galleryNote ||
    Object.keys(mergedDeletedProj).length !== Object.keys(remote.deletedProjectIds || {}).length ||
    Object.keys(mergedDeletedFolders).length !== Object.keys(remote.deletedFolderIds || {}).length;

  return {
    merged: {
      format: 'GISO_CLOUD_PROJECTS',
      version: '3.0',
      updatedAt: new Date(Math.max(localTime, remoteTime, Date.now())).toISOString(),
      projects: mergedProjects,
      folders: mergedFolders,
      galleryNote,
      deletedProjectIds: mergedDeletedProj,
      deletedFolderIds: mergedDeletedFolders,
    },
    needsLocalUpdate,
    needsRemoteUpdate,
  };
}

const DEFAULT_FETCH_TIMEOUT_MS = 20_000;
const DEFAULT_RETRY_DELAYS_MS = [1200, 2600];
export const DEFAULT_RATE_LIMIT_COOLDOWN_SEC = 60;
export const MAX_RATE_LIMIT_COOLDOWN_SEC = 300;
export const MAX_PRIMARY_RATE_LIMIT_WAIT_SEC = 3600;
const SHORT_INFLIGHT_RATE_LIMIT_MAX_SEC = 5;
let retryDelayOverrideMs: number[] | null = null;

/** GitHub API 限流錯誤（夾帶解析後的冷卻秒數，供 store 進入冷卻倒數與自動補傳） */
export class CloudSyncRateLimitError extends Error {
  /** GitHub 標頭明確指示的等待秒數；若未回傳標頭則為 null，由 store 採指數退避 */
  readonly retryAfterSeconds: number | null;
  readonly isPrimaryQuota: boolean;

  constructor(message: string, retryAfterSeconds: number | null, isPrimaryQuota = false) {
    super(message);
    this.name = 'CloudSyncRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
    this.isPrimaryQuota = isPrimaryQuota;
  }
}

export function formatCooldownDuration(seconds: number): string {
  const safeSec = Math.max(1, Math.ceil(seconds));
  if (safeSec < 60) return `${safeSec} 秒`;
  const mins = Math.floor(safeSec / 60);
  const rem = safeSec % 60;
  return rem > 0 ? `${mins} 分 ${rem} 秒` : `${mins} 分鐘`;
}

/** 供自動化測試調整重試等待時間，正式環境維持預設退避時間 */
export function setCloudSyncRetryDelaysForTest(delaysMs: number[] | null): void {
  retryDelayOverrideMs = delaysMs;
}

function buildGitHubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const hasAbort = typeof AbortController !== 'undefined';
  const controller = hasAbort ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: controller ? controller.signal : init.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('連線 GitHub 逾時（超過 20 秒），請檢查網路後再試一次');
    }
    throw new Error('無法連線至 GitHub（網路中斷、代理阻擋或暫時異常），請稍後再試');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readGitHubErrorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { message?: unknown };
      if (typeof parsed?.message === 'string') return parsed.message.trim();
    } catch {
      return text.slice(0, 160).trim();
    }
  } catch {
    // ignore body read errors
  }
  return '';
}

function isRateLimitError(res: Response, ghMessage: string): boolean {
  if (res.status === 429) return true;
  if (res.headers?.get('X-RateLimit-Remaining') === '0') return true;
  if (res.headers?.get('Retry-After')) return true;
  if (/rate\s*limit|secondary|abuse|too\s*many/i.test(ghMessage)) return true;
  return false;
}

function isExplicitPermissionError(ghMessage: string): boolean {
  return /resource not accessible|bad credentials|requires.*scope|must have|suspended/i.test(
    ghMessage
  );
}

/** 解析 GitHub Retry-After（秒數或 HTTP Date）與 X-RateLimit-Reset 標頭 */
export function parseRateLimitWaitInfo(
  res: Response,
  nowMs = Date.now()
): { seconds: number | null; isPrimaryQuota: boolean } {
  const retryAfterRaw = res.headers?.get('Retry-After')?.trim();
  const isPrimaryQuota = res.headers?.get('X-RateLimit-Remaining') === '0';

  if (retryAfterRaw) {
    const asNumber = Number(retryAfterRaw);
    if (Number.isFinite(asNumber) && asNumber > 0) {
      return {
        seconds: Math.min(MAX_PRIMARY_RATE_LIMIT_WAIT_SEC, Math.max(1, Math.ceil(asNumber))),
        isPrimaryQuota,
      };
    }
    const asDateMs = Date.parse(retryAfterRaw);
    if (!Number.isNaN(asDateMs)) {
      const deltaSec = Math.ceil((asDateMs - nowMs) / 1000);
      if (deltaSec > 0) {
        return {
          seconds: Math.min(MAX_PRIMARY_RATE_LIMIT_WAIT_SEC, Math.max(1, deltaSec)),
          isPrimaryQuota,
        };
      }
    }
  }

  if (isPrimaryQuota) {
    const resetRaw = res.headers?.get('X-RateLimit-Reset')?.trim();
    if (resetRaw) {
      const resetEpochSec = Number(resetRaw);
      if (Number.isFinite(resetEpochSec) && resetEpochSec > 0) {
        const deltaSec = Math.ceil(resetEpochSec - nowMs / 1000);
        if (deltaSec > 0) {
          return {
            seconds: Math.min(MAX_PRIMARY_RATE_LIMIT_WAIT_SEC, Math.max(5, deltaSec)),
            isPrimaryQuota: true,
          };
        }
      }
    }
    return { seconds: DEFAULT_RATE_LIMIT_COOLDOWN_SEC, isPrimaryQuota: true };
  }

  return { seconds: null, isPrimaryQuota: false };
}

function buildRateLimitError(actionLabel: string, res: Response): CloudSyncRateLimitError {
  const { seconds, isPrimaryQuota } = parseRateLimitWaitInfo(res);
  const waitHint = formatCooldownDuration(seconds ?? DEFAULT_RATE_LIMIT_COOLDOWN_SEC);
  const reasonLabel = isPrimaryQuota
    ? 'GitHub 每小時 API 配額已達上限（限流保護）'
    : `GitHub ${actionLabel}頻率過高（短時間限流保護）`;
  return new CloudSyncRateLimitError(
    `${reasonLabel}，將於 ${waitHint} 後自動補傳`,
    seconds,
    isPrimaryQuota
  );
}

function resolveRetryDelayMs(res: Response, attempt: number): number {
  const override = retryDelayOverrideMs;
  if (override) {
    return override[Math.min(attempt, override.length - 1)] ?? 0;
  }
  const { seconds } = parseRateLimitWaitInfo(res);
  if (seconds !== null) {
    return Math.min(SHORT_INFLIGHT_RATE_LIMIT_MAX_SEC * 1000, Math.max(800, seconds * 1000));
  }
  return DEFAULT_RETRY_DELAYS_MS[Math.min(attempt, DEFAULT_RETRY_DELAYS_MS.length - 1)] ?? 2600;
}

function formatByteSizeMb(str: string): string {
  const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function readGistFileText(file: GitHubGistFile | undefined): Promise<string | null> {
  if (!file) return null;
  if (file.truncated && file.raw_url) {
    const sep = file.raw_url.includes('?') ? '&' : '?';
    const res = await fetchWithTimeout(`${file.raw_url}${sep}t=${Date.now()}`, { method: 'GET' });
    if (!res.ok) {
      throw new Error(`下載大型雲端同步檔失敗 (HTTP ${res.status})，為避免覆蓋資料已中止本次同步`);
    }
    return await res.text();
  }
  return typeof file.content === 'string' ? file.content : null;
}

export async function verifyGitHubToken(token: string): Promise<{ login: string }> {
  if (isFineGrainedGitHubToken(token)) {
    throw new Error(
      '偵測到 Fine-grained Token (github_pat_...)：GitHub 目前不支援此類型存取 Gist，請點上方按鈕改產生 Classic Token (ghp_...) 並勾選 gist'
    );
  }
  const res = await fetchWithTimeout('https://api.github.com/user', {
    method: 'GET',
    headers: buildGitHubHeaders(token),
  });
  if (res.status === 401) {
    throw new Error('GitHub 金鑰無效或已過期，請重新產生勾選 gist 權限的 Classic Token (ghp_...)');
  }
  if (res.status === 403 || res.status === 429) {
    const ghMsg = await readGitHubErrorMessage(res);
    if (isRateLimitError(res, ghMsg)) {
      throw buildRateLimitError('連線', res);
    }
    throw new Error(
      `GitHub 金鑰驗證被拒：${ghMsg || '請確認使用 Classic Token 並勾選 gist 權限'}`
    );
  }
  if (!res.ok) {
    const ghMsg = await readGitHubErrorMessage(res);
    throw new Error(`GitHub 驗證失敗 (HTTP ${res.status}${ghMsg ? `：${ghMsg}` : ''})`);
  }

  const scopesHeader = res.headers?.get('X-OAuth-Scopes');
  if (scopesHeader && scopesHeader.trim().length > 0) {
    const scopes = scopesHeader
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (scopes.length > 0 && !scopes.includes('gist')) {
      throw new Error('此 GitHub 金鑰缺少「gist」權限，請重新產生並勾選 gist 選項');
    }
  }

  const data = (await res.json()) as { login?: string };
  return { login: data.login || 'GitHub 使用者' };
}

export async function findExistingSyncGist(token: string): Promise<string | null> {
  let fallbackDescMatch: string | null = null;
  const MAX_PAGES = 3;

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url =
      page === 1
        ? 'https://api.github.com/gists?per_page=100'
        : `https://api.github.com/gists?per_page=100&page=${page}`;
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: buildGitHubHeaders(token),
    });
    if (res.status === 401) {
      throw new Error('GitHub 金鑰無效或已過期，請重新產生勾選 gist 權限的 Classic Token');
    }
    if (res.status === 403 || res.status === 429) {
      const ghMsg = await readGitHubErrorMessage(res);
      if (isRateLimitError(res, ghMsg)) {
        throw buildRateLimitError('查詢', res);
      }
      throw new Error(
        `金鑰缺少 gist 權限，請確認產生 Classic Token 時已勾選「gist」${ghMsg ? `（${ghMsg}）` : ''}`
      );
    }
    if (!res.ok) {
      const ghMsg = await readGitHubErrorMessage(res);
      throw new Error(`無法查詢雲端同步紀錄 (HTTP ${res.status}${ghMsg ? `：${ghMsg}` : ''})`);
    }

    const list = (await res.json()) as GitHubGistRecord[];
    if (!Array.isArray(list) || list.length === 0) break;

    const exactLibMatch = list.find((g) => Boolean(g.files?.[GIST_LIB_FILENAME]));
    if (exactLibMatch) return exactLibMatch.id;

    if (!fallbackDescMatch) {
      const descMatch = list.find(
        (g) => typeof g.description === 'string' && g.description.includes('[GasCAD_App]')
      );
      if (descMatch) fallbackDescMatch = descMatch.id;
    }

    if (list.length < 100) break;
  }

  return fallbackDescMatch;
}

export async function fetchSyncGistSnapshot(
  token: string,
  gistId: string
): Promise<CloudGistSnapshot | null> {
  const res = await fetchWithTimeout(
    `https://api.github.com/gists/${encodeURIComponent(gistId)}?t=${Date.now()}`,
    {
      method: 'GET',
      headers: buildGitHubHeaders(token),
    }
  );
  if (res.status === 404) return null;
  if (res.status === 401) {
    throw new Error('GitHub 金鑰無效或已過期，請重新連線');
  }
  if (res.status === 403 || res.status === 429) {
    const ghMsg = await readGitHubErrorMessage(res);
    if (isRateLimitError(res, ghMsg)) {
      throw buildRateLimitError('讀取', res);
    }
    throw new Error(`GitHub 讀取權限不足或已失效${ghMsg ? `（${ghMsg}）` : ''}`);
  }
  if (!res.ok) {
    const ghMsg = await readGitHubErrorMessage(res);
    throw new Error(`讀取雲端資料失敗 (HTTP ${res.status}${ghMsg ? `：${ghMsg}` : ''})`);
  }
  const data = (await res.json()) as GitHubGistRecord;
  const libText = await readGistFileText(data.files?.[GIST_LIB_FILENAME]);
  const projText = await readGistFileText(data.files?.[GIST_PROJECTS_FILENAME]);

  let library: LibraryStoragePayload | null = null;
  if (libText) {
    try {
      const parsed = JSON.parse(libText) as Partial<LibraryStoragePayload>;
      if (parsed && Array.isArray(parsed.customBlocks)) {
        library = normalizeLibraryPayload(parsed);
      }
    } catch {
      library = null;
    }
  }

  let projects: CloudProjectsPayload | null = null;
  if (projText) {
    try {
      const parsed = JSON.parse(projText) as Partial<CloudProjectsPayload>;
      if (parsed && Array.isArray(parsed.projects)) {
        projects = {
          format: 'GISO_CLOUD_PROJECTS',
          version: '3.0',
          updatedAt: parsed.updatedAt || data.updated_at || new Date(0).toISOString(),
          projects: parsed.projects,
          folders: Array.isArray(parsed.folders) ? parsed.folders : [],
          galleryNote: typeof parsed.galleryNote === 'string' ? parsed.galleryNote : '',
          deletedProjectIds: parsed.deletedProjectIds || {},
          deletedFolderIds: parsed.deletedFolderIds || {},
        };
      }
    } catch {
      projects = null;
    }
  }

  return {
    gistId: data.id,
    updatedAt: data.updated_at || new Date().toISOString(),
    library,
    projects,
  };
}

async function sendGistWriteWithRetry(
  url: string,
  method: 'POST' | 'PATCH',
  token: string,
  body: string
): Promise<{ res: Response; ghMsg: string }> {
  const MAX_RETRIES = 2;
  let lastRes: Response | null = null;
  let lastMsg = '';

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const res = await fetchWithTimeout(url, {
      method,
      headers: {
        ...buildGitHubHeaders(token),
        'Content-Type': 'application/json',
      },
      body,
    });
    if (res.ok) {
      return { res, ghMsg: '' };
    }

    const ghMsg = await readGitHubErrorMessage(res);
    lastRes = res;
    lastMsg = ghMsg;

    const rateLimited = isRateLimitError(res, ghMsg);
    const transientServer =
      res.status === 409 || res.status === 502 || res.status === 503 || res.status === 504;
    // 只有當 GitHub 明確指示極短冷卻（<= 5 秒）才在當次請求內原地重試；
    // 一般次要限流（通常需等 60 秒以上）或主配額耗盡，不可連撞 API，改交由 store 進入冷卻倒數與自動補傳
    const waitInfo = rateLimited ? parseRateLimitWaitInfo(res) : null;
    const shortRateLimitRetry =
      rateLimited &&
      waitInfo !== null &&
      waitInfo.seconds !== null &&
      waitInfo.seconds <= SHORT_INFLIGHT_RATE_LIMIT_MAX_SEC &&
      attempt === 0;
    // PATCH 階段若收到非限流且非明確權限錯誤的 403，僅容錯重試一次
    const ambiguousPatch403 =
      method === 'PATCH' &&
      res.status === 403 &&
      !rateLimited &&
      !isExplicitPermissionError(ghMsg) &&
      attempt === 0;

    if ((shortRateLimitRetry || transientServer || ambiguousPatch403) && attempt < MAX_RETRIES) {
      await sleep(resolveRetryDelayMs(res, attempt));
      continue;
    }
    break;
  }

  return { res: lastRes!, ghMsg: lastMsg };
}

export async function createSyncGist(
  token: string,
  library: LibraryStoragePayload,
  projects: CloudProjectsPayload | null
): Promise<string> {
  const files: Record<string, { content: string }> = {
    [GIST_LIB_FILENAME]: { content: JSON.stringify(library) },
  };
  if (projects) {
    files[GIST_PROJECTS_FILENAME] = { content: JSON.stringify(projects) };
  }

  const { res, ghMsg } = await sendGistWriteWithRetry(
    'https://api.github.com/gists',
    'POST',
    token,
    JSON.stringify({
      description: GIST_SYNC_DESCRIPTION,
      public: false,
      files,
    })
  );

  if (res.status === 401) {
    throw new Error('建立雲端資料庫失敗：GitHub 金鑰無效或已過期');
  }
  if (res.status === 403 || res.status === 429) {
    if (isRateLimitError(res, ghMsg)) {
      throw buildRateLimitError('寫入', res);
    }
    throw new Error(
      `建立雲端資料庫失敗：請確認金鑰為 Classic Token 且已勾選「gist」權限${ghMsg ? `（${ghMsg}）` : ''}`
    );
  }
  if (!res.ok) {
    throw new Error(`建立雲端資料庫失敗 (HTTP ${res.status}${ghMsg ? `：${ghMsg}` : ''})`);
  }
  const created = (await res.json()) as GitHubGistRecord;
  return created.id;
}

export async function updateSyncGist(
  token: string,
  gistId: string,
  library: LibraryStoragePayload,
  projects: CloudProjectsPayload | null
): Promise<UpdateSyncGistResult> {
  const libJson = JSON.stringify(library);
  const projJson = projects ? JSON.stringify(projects) : null;
  const files: Record<string, { content: string }> = {
    [GIST_LIB_FILENAME]: { content: libJson },
  };
  if (projJson) {
    files[GIST_PROJECTS_FILENAME] = { content: projJson };
  }

  const url = `https://api.github.com/gists/${encodeURIComponent(gistId)}`;
  const { res, ghMsg } = await sendGistWriteWithRetry(
    url,
    'PATCH',
    token,
    JSON.stringify({
      description: GIST_SYNC_DESCRIPTION,
      files,
    })
  );

  if (res.ok) {
    return {};
  }

  // 若含地圖照片之案件檔過大導致 413 / 422 拒收，自動降級先同步圖塊庫，確保圖塊庫不受牽連
  if (projJson && (res.status === 413 || res.status === 422)) {
    const fallback = await sendGistWriteWithRetry(
      url,
      'PATCH',
      token,
      JSON.stringify({
        description: GIST_SYNC_DESCRIPTION,
        files: { [GIST_LIB_FILENAME]: { content: libJson } },
      })
    );
    if (fallback.res.ok) {
      return {
        projectsSkippedReason: `圖塊庫已同步成功，但案件檔體積過大（約 ${formatByteSizeMb(projJson)}，可能含高解析度地圖照片）超出 GitHub Gist 單檔限制，請先關閉「同步案件」或改用完整備份檔搬移大型案件`,
      };
    }
  }

  if (res.status === 401) {
    throw new Error('更新雲端資料失敗：GitHub 金鑰無效或已過期，請重新產生 Classic Token');
  }
  if (res.status === 409) {
    throw new Error('雲端寫入衝突 (HTTP 409)，請再試一次同步');
  }
  if (res.status === 403 || res.status === 429) {
    if (isRateLimitError(res, ghMsg)) {
      throw buildRateLimitError('寫入', res);
    }
    throw new Error(
      `Token 無寫入權限或遭拒絕 (HTTP ${res.status}${ghMsg ? `：${ghMsg}` : ''})`
    );
  }
  throw new Error(`上傳雲端資料失敗 (HTTP ${res.status}${ghMsg ? `：${ghMsg}` : ''})`);
}


import { mergeSpecSuffixCatalogs } from '../../engine/materialCatalog';
import type { LibraryStoragePayload } from '../../types/block';
import type { ProjectFolder, SavedProject } from '../../types/project';
import {
  hasUserLibraryData,
  normalizeLibraryPayload,
  pickBestLibrarySnapshot,
} from './persistence';

export const CLOUD_SYNC_CONFIG_KEY = 'giso_cloud_sync_config_v1';
export const GIST_SYNC_DESCRIPTION = '[GasCAD_App] 永久雲端同步資料庫 (請勿手動刪除)';
export const GIST_LIB_FILENAME = 'gascad_library_v3.json';
export const GIST_PROJECTS_FILENAME = 'gascad_projects_v3.json';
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

export function loadCloudSyncConfig(): CloudSyncConfig | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CloudSyncConfig>;
    if (!parsed || typeof parsed.token !== 'string' || !parsed.token.trim()) return null;
    return {
      provider: 'github_gist',
      token: parsed.token.trim(),
      gistId: typeof parsed.gistId === 'string' ? parsed.gistId.trim() : '',
      ownerLogin: typeof parsed.ownerLogin === 'string' ? parsed.ownerLogin : undefined,
      syncProjects: parsed.syncProjects !== false,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function saveCloudSyncConfig(config: CloudSyncConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CLOUD_SYNC_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function clearCloudSyncConfig(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CLOUD_SYNC_CONFIG_KEY);
  } catch {
    // ignore
  }
}

function libraryContentFingerprint(p: LibraryStoragePayload): string {
  return JSON.stringify({
    favorites: p.favorites,
    deletedBuiltinIds: p.deletedBuiltinIds,
    customBlocks: p.customBlocks,
    categoryOrder: p.categoryOrder,
    blockGroups: p.blockGroups || [],
    customCategories: p.customCategories || [],
    deletedBuiltinCategoryIds: p.deletedBuiltinCategoryIds || [],
    blockMetadata: p.blockMetadata || {},
    specSuffixCatalog: p.specSuffixCatalog || {},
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
  const mergedMetadata = {
    ...(secondary.blockMetadata || {}),
    ...(preferred.blockMetadata || {}),
  };
  const mergedCatalog = mergeSpecSuffixCatalogs(
    preferred.specSuffixCatalog,
    secondary.specSuffixCatalog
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
    blockMetadata: mergedMetadata,
    specSuffixCatalog: mergedCatalog,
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

function buildGitHubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function readGistFileText(file: GitHubGistFile | undefined): Promise<string | null> {
  if (!file) return null;
  if (file.truncated && file.raw_url) {
    const res = await fetch(file.raw_url);
    if (!res.ok) return null;
    return await res.text();
  }
  return typeof file.content === 'string' ? file.content : null;
}

export async function verifyGitHubToken(token: string): Promise<{ login: string }> {
  const res = await fetch('https://api.github.com/user', {
    headers: buildGitHubHeaders(token),
  });
  if (res.status === 401) {
    throw new Error('GitHub 金鑰無效或已過期，請重新產生勾選 gist 權限的金鑰');
  }
  if (!res.ok) {
    throw new Error(`GitHub 驗證失敗 (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { login?: string };
  return { login: data.login || 'GitHub 使用者' };
}

export async function findExistingSyncGist(token: string): Promise<string | null> {
  const res = await fetch('https://api.github.com/gists?per_page=100', {
    headers: buildGitHubHeaders(token),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('金鑰缺少 gist 權限，請確認產生金鑰時已勾選「gist」');
  }
  if (!res.ok) {
    throw new Error(`無法查詢雲端同步紀錄 (HTTP ${res.status})`);
  }
  const list = (await res.json()) as GitHubGistRecord[];
  if (!Array.isArray(list)) return null;
  const found = list.find(
    (g) =>
      Boolean(g.files?.[GIST_LIB_FILENAME]) ||
      (typeof g.description === 'string' && g.description.includes('[GasCAD_App]'))
  );
  return found ? found.id : null;
}

export async function fetchSyncGistSnapshot(
  token: string,
  gistId: string
): Promise<CloudGistSnapshot | null> {
  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers: buildGitHubHeaders(token),
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) {
    throw new Error('GitHub 金鑰權限不足或已失效');
  }
  if (!res.ok) {
    throw new Error(`讀取雲端資料失敗 (HTTP ${res.status})`);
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

  const res = await fetch('https://api.github.com/gists', {
    method: 'POST',
    headers: {
      ...buildGitHubHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      description: GIST_SYNC_DESCRIPTION,
      public: false,
      files,
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('建立雲端資料庫失敗：請確認金鑰已勾選「gist」權限');
  }
  if (!res.ok) {
    throw new Error(`建立雲端資料庫失敗 (HTTP ${res.status})`);
  }
  const created = (await res.json()) as GitHubGistRecord;
  return created.id;
}

export async function updateSyncGist(
  token: string,
  gistId: string,
  library: LibraryStoragePayload,
  projects: CloudProjectsPayload | null
): Promise<void> {
  const files: Record<string, { content: string }> = {
    [GIST_LIB_FILENAME]: { content: JSON.stringify(library) },
  };
  if (projects) {
    files[GIST_PROJECTS_FILENAME] = { content: JSON.stringify(projects) };
  }

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    method: 'PATCH',
    headers: {
      ...buildGitHubHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      description: GIST_SYNC_DESCRIPTION,
      files,
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('更新雲端資料失敗：金鑰權限不足或已過期');
  }
  if (!res.ok) {
    throw new Error(`上傳雲端資料失敗 (HTTP ${res.status})`);
  }
}

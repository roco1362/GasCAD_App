import { create } from 'zustand';
import {
  clearCloudSyncConfig,
  createSyncGist,
  fetchSyncGistSnapshot,
  findExistingSyncGist,
  loadCloudSyncConfig,
  mergeLibraryForCloud,
  mergeProjectsForCloud,
  saveCloudSyncConfig,
  updateSyncGist,
  verifyGitHubToken,
  type CloudSyncConfig,
} from '../services/storage/cloudSync';
import { useLibraryStore } from './useLibraryStore';
import { useProjectStore } from './useProjectStore';

export type CloudSyncStatus = 'disconnected' | 'idle' | 'syncing' | 'synced' | 'error';

interface CloudSyncState {
  config: CloudSyncConfig | null;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;

  connectWithToken: (
    rawToken: string,
    syncProjects?: boolean
  ) => Promise<{ ok: boolean; message: string }>;
  disconnect: () => void;
  setSyncProjects: (enabled: boolean) => void;
  syncNow: (
    reason?: 'startup' | 'manual' | 'foreground' | 'auto' | 'connect'
  ) => Promise<{ ok: boolean; message: string }>;
  scheduleAutoSync: (delayMs?: number) => void;
}

let inFlightSync: Promise<{ ok: boolean; message: string }> | null = null;
let pendingResyncAfterFlight = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let suppressAutoPush = false;
let subscribersInitialized = false;

function initAutoPushSubscribers() {
  if (subscribersInitialized) return;
  subscribersInitialized = true;

  // 監聽圖塊庫異動（revision 遞增）：建立圖塊、圖塊群、改屬性、改分類皆自動排程同步至雲端
  useLibraryStore.subscribe((state, prevState) => {
    if (suppressAutoPush) return;
    if (!useCloudSyncStore.getState().config) return;
    if (state.revision !== prevState.revision && state.revision > 0) {
      useCloudSyncStore.getState().scheduleAutoSync(1200);
    }
  });

  // 監聽案件與資料夾異動：若啟用案件同步則自動排程上傳至雲端
  useProjectStore.subscribe((state, prevState) => {
    if (suppressAutoPush) return;
    const cfg = useCloudSyncStore.getState().config;
    if (!cfg || !cfg.syncProjects) return;
    if (!prevState.loaded) return;
    if (
      state.projects !== prevState.projects ||
      state.folders !== prevState.folders ||
      state.galleryNote !== prevState.galleryNote
    ) {
      useCloudSyncStore.getState().scheduleAutoSync(2000);
    }
  });
}

const initialConfig = loadCloudSyncConfig();

export const useCloudSyncStore = create<CloudSyncState>((set, get) => ({
  config: initialConfig,
  status: initialConfig ? 'idle' : 'disconnected',
  lastSyncedAt: initialConfig?.lastSyncedAt || null,
  lastError: null,

  connectWithToken: async (rawToken, syncProjects = true) => {
    const token = rawToken.trim();
    if (!token) {
      return { ok: false, message: '請貼上 GitHub 同步金鑰 (Token)' };
    }

    initAutoPushSubscribers();
    set({ status: 'syncing', lastError: null });

    try {
      const user = await verifyGitHubToken(token);
      let gistId = await findExistingSyncGist(token);

      const localLib = useLibraryStore.getState().exportPayload();
      const localProjects = syncProjects
        ? useProjectStore.getState().exportCloudProjectsPayload()
        : null;

      if (!gistId) {
        const nextLib = {
          ...localLib,
          revision: Math.max(1, localLib.revision || 0),
          updatedAt: new Date().toISOString(),
        };
        gistId = await createSyncGist(token, nextLib, localProjects);
        suppressAutoPush = true;
        try {
          useLibraryStore.getState().applyCloudSnapshot(nextLib);
        } finally {
          suppressAutoPush = false;
        }
      } else {
        const remote = await fetchSyncGistSnapshot(token, gistId);
        const libMerge = mergeLibraryForCloud(localLib, remote?.library || null, {
          unionInitial: true,
        });
        const projMerge =
          syncProjects && localProjects
            ? mergeProjectsForCloud(localProjects, remote?.projects || null)
            : null;

        suppressAutoPush = true;
        try {
          if (libMerge.needsLocalUpdate) {
            useLibraryStore.getState().applyCloudSnapshot(libMerge.merged);
          }
          if (projMerge?.needsLocalUpdate) {
            useProjectStore.getState().applyCloudProjectsPayload(projMerge.merged);
          }
        } finally {
          suppressAutoPush = false;
        }

        if (libMerge.needsRemoteUpdate || projMerge?.needsRemoteUpdate) {
          await updateSyncGist(
            token,
            gistId,
            libMerge.merged,
            projMerge ? projMerge.merged : null
          );
        }
      }

      const syncedAt = new Date().toISOString();
      const nextConfig: CloudSyncConfig = {
        provider: 'github_gist',
        token,
        gistId,
        ownerLogin: user.login,
        syncProjects,
        lastSyncedAt: syncedAt,
      };
      saveCloudSyncConfig(nextConfig);
      set({
        config: nextConfig,
        status: 'synced',
        lastSyncedAt: syncedAt,
        lastError: null,
      });

      return {
        ok: true,
        message: `已連線 GitHub (${user.login}) 並完成雲端同步`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '雲端連線失敗，請檢查網路與金鑰';
      set((s) => ({
        status: s.config ? 'error' : 'disconnected',
        lastError: message,
      }));
      return { ok: false, message };
    }
  },

  disconnect: () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    clearCloudSyncConfig();
    set({
      config: null,
      status: 'disconnected',
      lastSyncedAt: null,
      lastError: null,
    });
  },

  setSyncProjects: (enabled) => {
    const cfg = get().config;
    if (!cfg) return;
    const nextConfig: CloudSyncConfig = { ...cfg, syncProjects: enabled };
    saveCloudSyncConfig(nextConfig);
    set({ config: nextConfig });
    if (enabled) {
      void get().syncNow('manual');
    }
  },

  scheduleAutoSync: (delayMs = 1400) => {
    initAutoPushSubscribers();
    if (!get().config) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void get().syncNow('auto');
    }, delayMs);
  },

  syncNow: async (reason = 'manual') => {
    initAutoPushSubscribers();
    const cfg = get().config;
    if (!cfg || !cfg.token) {
      return { ok: false, message: '尚未設定雲端同步' };
    }

    if (inFlightSync) {
      pendingResyncAfterFlight = true;
      return inFlightSync;
    }

    set({ status: 'syncing', lastError: null });

    const run = async (): Promise<{ ok: boolean; message: string }> => {
      try {
        let gistId = cfg.gistId;
        if (!gistId) {
          gistId = (await findExistingSyncGist(cfg.token)) || '';
        }

        const localLib = useLibraryStore.getState().exportPayload();
        const localProjects = cfg.syncProjects
          ? useProjectStore.getState().exportCloudProjectsPayload()
          : null;

        if (!gistId) {
          const nextLib = {
            ...localLib,
            revision: Math.max(1, localLib.revision || 0),
            updatedAt: new Date().toISOString(),
          };
          gistId = await createSyncGist(cfg.token, nextLib, localProjects);
        } else {
          const remote = await fetchSyncGistSnapshot(cfg.token, gistId);
          if (!remote) {
            // 若原 Gist 被刪，重新建立私有 Gist 保護本機資料
            gistId = await createSyncGist(cfg.token, localLib, localProjects);
          } else {
            const libMerge = mergeLibraryForCloud(localLib, remote.library, {
              unionInitial: false,
            });
            const projMerge =
              cfg.syncProjects && localProjects
                ? mergeProjectsForCloud(localProjects, remote.projects)
                : null;

            suppressAutoPush = true;
            try {
              if (libMerge.needsLocalUpdate) {
                useLibraryStore.getState().applyCloudSnapshot(libMerge.merged);
              }
              if (projMerge?.needsLocalUpdate) {
                useProjectStore.getState().applyCloudProjectsPayload(projMerge.merged);
              }
            } finally {
              suppressAutoPush = false;
            }

            if (libMerge.needsRemoteUpdate || projMerge?.needsRemoteUpdate) {
              await updateSyncGist(
                cfg.token,
                gistId,
                libMerge.merged,
                projMerge ? projMerge.merged : null
              );
            }
          }
        }

        const syncedAt = new Date().toISOString();
        const latestCfg = get().config;
        if (latestCfg) {
          const updatedCfg: CloudSyncConfig = {
            ...latestCfg,
            gistId,
            lastSyncedAt: syncedAt,
          };
          saveCloudSyncConfig(updatedCfg);
          set({
            config: updatedCfg,
            status: 'synced',
            lastSyncedAt: syncedAt,
            lastError: null,
          });
        }

        return {
          ok: true,
          message: reason === 'manual' ? '已完成雲端雙向同步' : '雲端同步完成',
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : '雲端同步失敗';
        set({
          status: 'error',
          lastError: message,
        });
        return { ok: false, message };
      } finally {
        inFlightSync = null;
        if (pendingResyncAfterFlight && get().config) {
          pendingResyncAfterFlight = false;
          get().scheduleAutoSync(800);
        }
      }
    };

    inFlightSync = run();
    return inFlightSync;
  },
}));

// 若啟動時已儲存雲端設定，立刻啟用自動推送訂閱
if (initialConfig) {
  initAutoPushSubscribers();
}

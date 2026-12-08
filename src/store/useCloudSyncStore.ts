import { create } from 'zustand';
import {
  clearCloudSyncConfig,
  createSyncGist,
  fetchSyncGistSnapshot,
  findExistingSyncGist,
  loadCloudSyncConfig,
  loadCloudSyncConfigAsync,
  mergeLibraryForCloud,
  mergeProjectsForCloud,
  parseTokenOrPairingInput,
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

  hydrateConfig: () => Promise<void>;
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

  // 監聽圖塊庫實質資料異動（revision 遞增）：建立圖塊、圖塊群、改屬性、改分類皆自動排程同步至雲端
  useLibraryStore.subscribe((state, prevState) => {
    if (suppressAutoPush) return;
    if (!useCloudSyncStore.getState().config) return;
    if (state.revision !== prevState.revision && state.revision > 0) {
      useCloudSyncStore.getState().scheduleAutoSync(1500);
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
      useCloudSyncStore.getState().scheduleAutoSync(3000);
    }
  });
}

const initialConfig = loadCloudSyncConfig();

export const useCloudSyncStore = create<CloudSyncState>((set, get) => ({
  config: initialConfig,
  status: initialConfig ? 'idle' : 'disconnected',
  lastSyncedAt: initialConfig?.lastSyncedAt || null,
  lastError: null,

  hydrateConfig: async () => {
    if (get().config) {
      initAutoPushSubscribers();
      return;
    }
    const restored = await loadCloudSyncConfigAsync();
    if (restored && !get().config) {
      initAutoPushSubscribers();
      set({
        config: restored,
        status: 'idle',
        lastSyncedAt: restored.lastSyncedAt || null,
        lastError: null,
      });
    }
  },

  connectWithToken: async (rawToken, syncProjects = true) => {
    const { token, gistId: pairedGistId } = parseTokenOrPairingInput(rawToken);
    if (!token) {
      return { ok: false, message: '請貼上 GitHub 同步金鑰 (ghp_...) 或配對碼' };
    }

    initAutoPushSubscribers();
    set({ status: 'syncing', lastError: null });

    try {
      const user = await verifyGitHubToken(token);

      // 若使用一鍵配對碼，優先直接鎖定同一份 Gist ID，杜絕跨裝置重複建立 Gist
      let remoteSnapshot = pairedGistId
        ? await fetchSyncGistSnapshot(token, pairedGistId)
        : null;
      let gistId = remoteSnapshot ? remoteSnapshot.gistId : await findExistingSyncGist(token);

      const localLib = useLibraryStore.getState().exportPayload();
      const localProjects = syncProjects
        ? useProjectStore.getState().exportCloudProjectsPayload()
        : null;

      let warningMessage: string | null = null;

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
        const remote = remoteSnapshot || (await fetchSyncGistSnapshot(token, gistId));
        const libMerge = mergeLibraryForCloud(localLib, remote?.library || null, {
          unionInitial: true,
        });
        const projMerge =
          syncProjects && localProjects
            ? mergeProjectsForCloud(localProjects, remote?.projects || null)
            : null;

        // 驗證與 Gist 定位已成功：先保存連線設定，即使後續上傳遇暫時限流也不必重貼金鑰
        const preliminaryConfig: CloudSyncConfig = {
          provider: 'github_gist',
          token,
          gistId,
          ownerLogin: user.login,
          syncProjects,
          lastSyncedAt: get().lastSyncedAt || undefined,
        };
        saveCloudSyncConfig(preliminaryConfig);
        set({ config: preliminaryConfig });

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
          const uploadRes = await updateSyncGist(
            token,
            gistId,
            libMerge.merged,
            projMerge ? projMerge.merged : null
          );
          if (uploadRes.projectsSkippedReason) {
            warningMessage = uploadRes.projectsSkippedReason;
          }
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
        status: warningMessage ? 'error' : 'synced',
        lastSyncedAt: syncedAt,
        lastError: warningMessage,
      });

      return {
        ok: true,
        message: warningMessage
          ? `已連線 GitHub (${user.login})，圖塊庫已同步（案件因體積過大已略過）`
          : `已連線 GitHub (${user.login}) 並完成雲端同步`,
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

  scheduleAutoSync: (delayMs = 1500) => {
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

        let warningMessage: string | null = null;

        if (!gistId) {
          const nextLib = {
            ...localLib,
            revision: Math.max(1, localLib.revision || 0),
            updatedAt: new Date().toISOString(),
          };
          gistId = await createSyncGist(cfg.token, nextLib, localProjects);
        } else {
          let remote = await fetchSyncGistSnapshot(cfg.token, gistId);
          if (!remote) {
            // 404 時先搜尋帳號內是否仍有現存同步 Gist，避免輕易重複建立新 Gist
            const rediscoveredId = await findExistingSyncGist(cfg.token);
            if (rediscoveredId && rediscoveredId !== gistId) {
              gistId = rediscoveredId;
              remote = await fetchSyncGistSnapshot(cfg.token, gistId);
            }
          }

          if (!remote) {
            // 確認原 Gist 已被手動刪除，重新建立私有 Gist 保護本機資料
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
              try {
                const uploadRes = await updateSyncGist(
                  cfg.token,
                  gistId,
                  libMerge.merged,
                  projMerge ? projMerge.merged : null
                );
                if (uploadRes.projectsSkippedReason) {
                  warningMessage = uploadRes.projectsSkippedReason;
                }
              } catch (err) {
                const msg = err instanceof Error ? err.message : '';
                if (!msg.includes('409')) throw err;
                // 若遇 409 寫入衝突，重新抓取遠端最新資料並以最新本地圖塊庫重試一次
                const freshRemote = await fetchSyncGistSnapshot(cfg.token, gistId);
                const latestLib = useLibraryStore.getState().exportPayload();
                const latestProj = cfg.syncProjects
                  ? useProjectStore.getState().exportCloudProjectsPayload()
                  : null;
                const retryLibMerge = mergeLibraryForCloud(latestLib, freshRemote?.library || null, {
                  unionInitial: false,
                });
                const retryProjMerge =
                  cfg.syncProjects && latestProj
                    ? mergeProjectsForCloud(latestProj, freshRemote?.projects || null)
                    : null;
                const retryRes = await updateSyncGist(
                  cfg.token,
                  gistId,
                  retryLibMerge.merged,
                  retryProjMerge ? retryProjMerge.merged : null
                );
                if (retryRes.projectsSkippedReason) {
                  warningMessage = retryRes.projectsSkippedReason;
                }
              }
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
            status: warningMessage ? 'error' : 'synced',
            lastSyncedAt: syncedAt,
            lastError: warningMessage,
          });
        }

        const customCount = useLibraryStore.getState().customBlocks.length;
        return {
          ok: true,
          message: warningMessage
            ? '圖塊庫已同步完成（案件檔過大暫未上傳，點擊雲端狀態查看詳情）'
            : reason === 'manual'
              ? `同步成功，已更新 ${customCount} 個自訂圖塊`
              : '雲端同步完成',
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
          get().scheduleAutoSync(1500);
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


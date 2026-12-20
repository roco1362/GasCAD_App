import { create } from 'zustand';
import {
  CloudSyncRateLimitError,
  DEFAULT_RATE_LIMIT_COOLDOWN_SEC,
  MAX_PRIMARY_RATE_LIMIT_WAIT_SEC,
  MAX_RATE_LIMIT_COOLDOWN_SEC,
  clearCloudSyncConfig,
  createSyncGist,
  fetchSyncGistSnapshot,
  findExistingSyncGist,
  formatCooldownDuration,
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

export const LIBRARY_AUTO_SYNC_DEBOUNCE_MS = 5_000;
export const PROJECTS_AUTO_SYNC_DEBOUNCE_MS = 6_000;
export const MIN_REMOTE_WRITE_INTERVAL_MS = 10_000;
const CLOUD_SYNC_COOLDOWN_KEY = 'giso_cloud_sync_cooldown_v1';

interface CloudSyncState {
  config: CloudSyncConfig | null;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  /** GitHub 限流冷卻截止時間戳（epoch ms），null 表示未冷卻 */
  rateLimitedUntil: number | null;
  /** 是否有已延後的本機變更排隊等待下次自動上傳 */
  hasPendingAutoSync: boolean;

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
let cooldownRetryTimer: ReturnType<typeof setTimeout> | null = null;
let lastRemoteWriteAt = 0;
let consecutiveRateLimits = 0;
let suppressAutoPush = false;
let subscribersInitialized = false;

function loadSavedCooldownUntil(): number | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLOUD_SYNC_COOLDOWN_KEY);
    if (!raw) return null;
    const ts = Number(raw);
    const now = Date.now();
    if (Number.isFinite(ts) && ts > now && ts <= now + MAX_PRIMARY_RATE_LIMIT_WAIT_SEC * 1000) {
      return ts;
    }
    localStorage.removeItem(CLOUD_SYNC_COOLDOWN_KEY);
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCooldownUntil(untilMs: number | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (untilMs && untilMs > Date.now()) {
      localStorage.setItem(CLOUD_SYNC_COOLDOWN_KEY, String(untilMs));
    } else {
      localStorage.removeItem(CLOUD_SYNC_COOLDOWN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function clearCooldownRetryTimer(): void {
  if (cooldownRetryTimer) {
    clearTimeout(cooldownRetryTimer);
    cooldownRetryTimer = null;
  }
}

function clearDebounceTimer(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}

function buildCooldownMessage(seconds: number, isPrimaryQuota: boolean): string {
  const waitText = formatCooldownDuration(seconds);
  if (isPrimaryQuota) {
    return `GitHub 每小時 API 配額已達上限（限流保護），將於 ${waitText} 後自動補傳（本機資料已安全保存）`;
  }
  return `GitHub 寫入頻率過高（限流保護），將於 ${waitText} 後自動補傳（本機資料已安全保存）`;
}

function armCooldownAutoRetry(untilMs: number): void {
  clearCooldownRetryTimer();
  const delayMs = Math.max(250, untilMs - Date.now() + 250);
  cooldownRetryTimer = setTimeout(() => {
    cooldownRetryTimer = null;
    saveCooldownUntil(null);
    const state = useCloudSyncStore.getState();
    if (!state.config) {
      useCloudSyncStore.setState({ rateLimitedUntil: null });
      return;
    }
    useCloudSyncStore.setState({ rateLimitedUntil: null });
    void useCloudSyncStore.getState().syncNow('auto');
  }, delayMs);
}

function enterRateLimitCooldown(
  err: CloudSyncRateLimitError,
  hasConfig: boolean
): { untilMs: number; message: string } {
  consecutiveRateLimits += 1;
  const cooldownSec =
    err.retryAfterSeconds !== null
      ? err.retryAfterSeconds
      : Math.min(
          MAX_RATE_LIMIT_COOLDOWN_SEC,
          DEFAULT_RATE_LIMIT_COOLDOWN_SEC * Math.pow(2, consecutiveRateLimits - 1)
        );
  const untilMs = Date.now() + cooldownSec * 1000;
  const message = buildCooldownMessage(cooldownSec, err.isPrimaryQuota);

  clearDebounceTimer();
  if (hasConfig) {
    saveCooldownUntil(untilMs);
    armCooldownAutoRetry(untilMs);
  }
  return { untilMs, message };
}

function initAutoPushSubscribers() {
  if (subscribersInitialized) return;
  subscribersInitialized = true;

  // 監聽圖塊庫實質資料異動（revision 遞增）：建立圖塊、圖塊群、改屬性、改分類皆合併防抖後自動同步
  useLibraryStore.subscribe((state, prevState) => {
    if (suppressAutoPush) return;
    if (!useCloudSyncStore.getState().config) return;
    if (state.revision !== prevState.revision && state.revision > 0) {
      useCloudSyncStore.getState().scheduleAutoSync(LIBRARY_AUTO_SYNC_DEBOUNCE_MS);
    }
  });

  // 監聽案件與資料夾異動：若啟用案件同步則合併防抖後自動上傳至雲端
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
      useCloudSyncStore.getState().scheduleAutoSync(PROJECTS_AUTO_SYNC_DEBOUNCE_MS);
    }
  });
}

const initialConfig = loadCloudSyncConfig();
const initialCooldownUntil = loadSavedCooldownUntil();

export const useCloudSyncStore = create<CloudSyncState>((set, get) => ({
  config: initialConfig,
  status: initialConfig ? (initialCooldownUntil ? 'error' : 'idle') : 'disconnected',
  lastSyncedAt: initialConfig?.lastSyncedAt || null,
  lastError:
    initialConfig && initialCooldownUntil
      ? buildCooldownMessage(Math.ceil((initialCooldownUntil - Date.now()) / 1000), false)
      : null,
  rateLimitedUntil: initialConfig ? initialCooldownUntil : null,
  hasPendingAutoSync: Boolean(initialConfig && initialCooldownUntil),

  hydrateConfig: async () => {
    const savedCooldown = loadSavedCooldownUntil();
    if (get().config) {
      initAutoPushSubscribers();
      if (savedCooldown) {
        armCooldownAutoRetry(savedCooldown);
      }
      return;
    }
    const restored = await loadCloudSyncConfigAsync();
    if (restored && !get().config) {
      initAutoPushSubscribers();
      if (savedCooldown) {
        armCooldownAutoRetry(savedCooldown);
      }
      set({
        config: restored,
        status: savedCooldown ? 'error' : 'idle',
        lastSyncedAt: restored.lastSyncedAt || null,
        lastError: savedCooldown
          ? buildCooldownMessage(Math.ceil((savedCooldown - Date.now()) / 1000), false)
          : null,
        rateLimitedUntil: savedCooldown,
        hasPendingAutoSync: Boolean(savedCooldown),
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
        lastRemoteWriteAt = Date.now();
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
          lastRemoteWriteAt = Date.now();
          if (uploadRes.projectsSkippedReason) {
            warningMessage = uploadRes.projectsSkippedReason;
          }
        }
      }

      consecutiveRateLimits = 0;
      clearCooldownRetryTimer();
      saveCooldownUntil(null);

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
        rateLimitedUntil: null,
        hasPendingAutoSync: false,
      });

      return {
        ok: true,
        message: warningMessage
          ? `已連線 GitHub (${user.login})，圖塊庫已同步（案件因體積過大已略過）`
          : `已連線 GitHub (${user.login}) 並完成雲端同步`,
      };
    } catch (err) {
      if (err instanceof CloudSyncRateLimitError) {
        const hasCfg = Boolean(get().config);
        const { untilMs, message } = enterRateLimitCooldown(err, hasCfg);
        set({
          status: hasCfg ? 'error' : 'disconnected',
          lastError: message,
          rateLimitedUntil: hasCfg ? untilMs : null,
          hasPendingAutoSync: hasCfg,
        });
        return { ok: false, message };
      }
      const message = err instanceof Error ? err.message : '雲端連線失敗，請檢查網路與金鑰';
      set((s) => ({
        status: s.config ? 'error' : 'disconnected',
        lastError: message,
      }));
      return { ok: false, message };
    }
  },

  disconnect: () => {
    clearDebounceTimer();
    clearCooldownRetryTimer();
    pendingResyncAfterFlight = false;
    lastRemoteWriteAt = 0;
    consecutiveRateLimits = 0;
    saveCooldownUntil(null);
    clearCloudSyncConfig();
    set({
      config: null,
      status: 'disconnected',
      lastSyncedAt: null,
      lastError: null,
      rateLimitedUntil: null,
      hasPendingAutoSync: false,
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

  scheduleAutoSync: (delayMs = LIBRARY_AUTO_SYNC_DEBOUNCE_MS) => {
    initAutoPushSubscribers();
    if (!get().config) return;

    set({ hasPendingAutoSync: true });

    const until = get().rateLimitedUntil;
    if (until && until > Date.now()) {
      // 冷卻期間暫停一切背景推播，僅確保冷卻結束後會自動補傳一次
      clearDebounceTimer();
      armCooldownAutoRetry(until);
      return;
    }

    const sinceLastWrite = lastRemoteWriteAt > 0 ? Date.now() - lastRemoteWriteAt : Infinity;
    const minWriteRemaining =
      sinceLastWrite < MIN_REMOTE_WRITE_INTERVAL_MS
        ? MIN_REMOTE_WRITE_INTERVAL_MS - sinceLastWrite + 100
        : 0;
    const effectiveDelay = Math.max(delayMs, minWriteRemaining);

    clearDebounceTimer();
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void get().syncNow('auto');
    }, effectiveDelay);
  },

  syncNow: async (reason = 'manual') => {
    initAutoPushSubscribers();
    const cfg = get().config;
    if (!cfg || !cfg.token) {
      return { ok: false, message: '尚未設定雲端同步' };
    }

    // 限流冷卻期間全面停火（包含背景輪詢、切回前景與手動重試），避免延長 GitHub 限流視窗
    const activeCooldownUntil = get().rateLimitedUntil;
    if (activeCooldownUntil && activeCooldownUntil > Date.now()) {
      const remainSec = Math.max(1, Math.ceil((activeCooldownUntil - Date.now()) / 1000));
      armCooldownAutoRetry(activeCooldownUntil);
      const waitMsg = `GitHub 限流冷卻中，將於 ${formatCooldownDuration(remainSec)} 後自動補傳（本機資料已安全保存）`;
      if (reason === 'auto') {
        set({ hasPendingAutoSync: true, lastError: waitMsg });
      }
      return { ok: false, message: waitMsg };
    }
    if (activeCooldownUntil && activeCooldownUntil <= Date.now()) {
      saveCooldownUntil(null);
      set({ rateLimitedUntil: null });
    }

    if (inFlightSync) {
      pendingResyncAfterFlight = true;
      return inFlightSync;
    }

    if (reason === 'manual') {
      clearDebounceTimer();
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
        let deferredRemoteWriteMs = 0;

        if (!gistId) {
          const nextLib = {
            ...localLib,
            revision: Math.max(1, localLib.revision || 0),
            updatedAt: new Date().toISOString(),
          };
          gistId = await createSyncGist(cfg.token, nextLib, localProjects);
          lastRemoteWriteAt = Date.now();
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
            lastRemoteWriteAt = Date.now();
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
              const sinceLastWrite =
                lastRemoteWriteAt > 0 ? Date.now() - lastRemoteWriteAt : Infinity;
              const shouldThrottleAutoWrite =
                reason !== 'manual' &&
                reason !== 'connect' &&
                sinceLastWrite < MIN_REMOTE_WRITE_INTERVAL_MS;

              if (shouldThrottleAutoWrite) {
                // 距離上次寫入未達最小間隔（10 秒）：自動合併延後至間隔期滿再一次上傳
                deferredRemoteWriteMs = Math.max(500, MIN_REMOTE_WRITE_INTERVAL_MS - sinceLastWrite);
              } else {
                try {
                  const uploadRes = await updateSyncGist(
                    cfg.token,
                    gistId,
                    libMerge.merged,
                    projMerge ? projMerge.merged : null
                  );
                  lastRemoteWriteAt = Date.now();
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
                  const retryLibMerge = mergeLibraryForCloud(
                    latestLib,
                    freshRemote?.library || null,
                    { unionInitial: false }
                  );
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
                  lastRemoteWriteAt = Date.now();
                  if (retryRes.projectsSkippedReason) {
                    warningMessage = retryRes.projectsSkippedReason;
                  }
                }
              }
            }
          }
        }

        consecutiveRateLimits = 0;
        clearCooldownRetryTimer();
        saveCooldownUntil(null);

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
            rateLimitedUntil: null,
            hasPendingAutoSync: deferredRemoteWriteMs > 0,
          });
        }

        if (deferredRemoteWriteMs > 0) {
          get().scheduleAutoSync(deferredRemoteWriteMs);
        }

        const customCount = useLibraryStore.getState().customBlocks.length;
        return {
          ok: true,
          message: warningMessage
            ? '圖塊庫已同步完成（案件檔過大暫未上傳，點擊雲端狀態查看詳情）'
            : deferredRemoteWriteMs > 0
              ? '已合併近期變更，數秒後自動上傳雲端'
              : reason === 'manual'
                ? `同步成功，已更新 ${customCount} 個自訂圖塊`
                : '雲端同步完成',
        };
      } catch (err) {
        if (err instanceof CloudSyncRateLimitError) {
          const { untilMs, message } = enterRateLimitCooldown(err, Boolean(get().config));
          set({
            status: 'error',
            lastError: message,
            rateLimitedUntil: untilMs,
            hasPendingAutoSync: true,
          });
          return { ok: false, message };
        }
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
          get().scheduleAutoSync(LIBRARY_AUTO_SYNC_DEBOUNCE_MS);
        }
      }
    };

    inFlightSync = run();
    return inFlightSync;
  },
}));

// 若啟動時已儲存雲端設定，立刻啟用自動推送訂閱；若尚在冷卻中則掛起冷卻自動補傳排程
if (initialConfig) {
  initAutoPushSubscribers();
  if (initialCooldownUntil) {
    armCooldownAutoRetry(initialCooldownUntil);
  }
}


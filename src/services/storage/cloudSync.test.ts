import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBlankProjectPayload } from '../../data/demoProjects';
import { useCloudSyncStore } from '../../store/useCloudSyncStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import type { LibraryStoragePayload } from '../../types/block';
import type { ProjectFolder, SavedProject } from '../../types/project';
import {
  CloudSyncRateLimitError,
  GIST_LIB_FILENAME,
  GIST_PROJECTS_FILENAME,
  GIST_SYNC_DESCRIPTION,
  encodePairingCode,
  formatCooldownDuration,
  isFineGrainedGitHubToken,
  mergeLibraryForCloud,
  mergeProjectsForCloud,
  parseRateLimitWaitInfo,
  parseTokenOrPairingInput,
  setCloudSyncRetryDelaysForTest,
  updateSyncGist,
  verifyGitHubToken,
  type CloudProjectsPayload,
} from './cloudSync';
import { createDefaultLibraryPayload } from './persistence';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

function makeLibrary(patch: Partial<LibraryStoragePayload> = {}): LibraryStoragePayload {
  return {
    ...createDefaultLibraryPayload(),
    updatedAt: '2026-12-01T10:00:00.000Z',
    revision: 1,
    ...patch,
  };
}

function makeProject(id: string, name: string, updatedAt: string, folderId: string | null = null): SavedProject {
  return {
    id,
    name,
    status: 'PENDING',
    folderId,
    updatedAt,
    payload: createBlankProjectPayload(),
  };
}

function makeFolder(id: string, name: string, updatedAt: string): ProjectFolder {
  return {
    id,
    name,
    parentId: null,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt,
  };
}

describe('GitHub 私有 Gist 跨裝置雲端同步 (mergeLibraryForCloud / mergeProjectsForCloud / store)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
    useCloudSyncStore.getState().disconnect();
    useLibraryStore.setState({
      loaded: true,
      revision: 0,
      activeCategory: 'FAVORITES',
      favorites: [],
      deletedBuiltinIds: [],
      customBlocks: [],
      categoryOrder: {},
      blockGroups: [],
      customCategories: [],
      deletedBuiltinCategoryIds: [],
      blockMetadata: {},
    });
    useProjectStore.setState({
      loaded: true,
      projects: [],
      folders: [],
      deletedProjectIds: {},
      deletedFolderIds: {},
      currentProjectId: null,
      currentFolderId: null,
      galleryNote: '',
      sort: 'updated_desc',
      searchQuery: '',
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setCloudSyncRetryDelaysForTest(null);
    vi.restoreAllMocks();
  });

  it('首次配對裝置 (unionInitial: true) 會無損聯集合併 Windows 與 iPhone 兩邊的圖塊與圖塊群', () => {
    const winLib = makeLibrary({
      revision: 3,
      updatedAt: '2026-12-01T10:00:00.000Z',
      customBlocks: [
        {
          id: 'win_blk_1',
          name: 'Windows 彎頭',
          category: 'PE',
          svgTemplate: '<g><line x1="-8" y1="0" x2="8" y2="0" stroke="#dc2626" /></g>',
          createdAt: '2026-12-01T09:00:00.000Z',
        },
      ],
      blockGroups: [
        {
          id: 'grp_win',
          category: 'PE',
          name: '電腦群組',
          memberIds: ['pe_elbow_90', 'win_blk_1'],
          createdAt: '2026-12-01T09:05:00.000Z',
        },
      ],
    });

    const iphoneLib = makeLibrary({
      revision: 2,
      updatedAt: '2026-12-01T09:50:00.000Z',
      customBlocks: [
        {
          id: 'ios_blk_1',
          name: 'iPhone 閥件',
          category: 'PE',
          svgTemplate: '<g><circle cx="0" cy="0" r="6" stroke="#dc2626" /></g>',
          createdAt: '2026-12-01T09:40:00.000Z',
        },
      ],
    });

    const res = mergeLibraryForCloud(iphoneLib, winLib, { unionInitial: true });
    expect(res.needsLocalUpdate).toBe(true);
    expect(res.needsRemoteUpdate).toBe(true);
    expect(res.merged.revision).toBe(4);
    expect(res.merged.customBlocks.map((b) => b.id).sort()).toEqual(['ios_blk_1', 'win_blk_1']);
    expect(res.merged.blockGroups?.map((g) => g.id)).toEqual(['grp_win']);
  });

  it('空白 iPhone 首次配對時直接拉取雲端圖塊，不覆蓋也不多餘上傳', () => {
    const emptyIphone = makeLibrary({ revision: 0, customBlocks: [] });
    const cloudWin = makeLibrary({
      revision: 5,
      customBlocks: [
        {
          id: 'win_blk_1',
          name: '電腦圖塊',
          category: 'PE',
          svgTemplate: '<g />',
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    });

    const res = mergeLibraryForCloud(emptyIphone, cloudWin, { unionInitial: true });
    expect(res.needsLocalUpdate).toBe(true);
    expect(res.needsRemoteUpdate).toBe(false);
    expect(res.merged.revision).toBe(5);
    expect(res.merged.customBlocks.map((b) => b.id)).toEqual(['win_blk_1']);
  });

  it('日常同步版號與內容相同時即使 updatedAt 不同也不會多餘上傳；同版號離線分歧則無損合併', () => {
    const baseBlocks = [
      {
        id: 'blk_1',
        name: '共用圖塊',
        category: 'PE' as const,
        svgTemplate: '<g />',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ];
    const localSame = makeLibrary({
      revision: 5,
      updatedAt: '2026-12-01T12:00:00.000Z',
      customBlocks: baseBlocks,
    });
    const remoteSame = makeLibrary({
      revision: 5,
      updatedAt: '2026-12-01T11:00:00.000Z',
      customBlocks: baseBlocks,
    });

    const noopRes = mergeLibraryForCloud(localSame, remoteSame, { unionInitial: false });
    expect(noopRes.needsLocalUpdate).toBe(false);
    expect(noopRes.needsRemoteUpdate).toBe(false);

    // 離線各自新增導致相同 revision=6 但內容分歧
    const localOffline = makeLibrary({
      revision: 6,
      customBlocks: [
        ...baseBlocks,
        {
          id: 'blk_offline_ios',
          name: '手機離線圖塊',
          category: 'PE',
          svgTemplate: '<g />',
          createdAt: '2026-12-01T12:01:00.000Z',
        },
      ],
    });
    const remoteOffline = makeLibrary({
      revision: 6,
      customBlocks: [
        ...baseBlocks,
        {
          id: 'blk_offline_win',
          name: '電腦離線圖塊',
          category: 'PE',
          svgTemplate: '<g />',
          createdAt: '2026-12-01T12:02:00.000Z',
        },
      ],
    });

    const diverged = mergeLibraryForCloud(localOffline, remoteOffline, { unionInitial: false });
    expect(diverged.needsLocalUpdate).toBe(true);
    expect(diverged.needsRemoteUpdate).toBe(true);
    expect(diverged.merged.revision).toBe(7);
    expect(diverged.merged.customBlocks.map((b) => b.id).sort()).toEqual([
      'blk_1',
      'blk_offline_ios',
      'blk_offline_win',
    ]);
  });

  it('mergeProjectsForCloud 依單筆 updatedAt 合併案件與資料夾，且尊重刪除時間戳不復活已刪案件', () => {
    const local: CloudProjectsPayload = {
      format: 'GISO_CLOUD_PROJECTS',
      version: '3.0',
      updatedAt: '2026-12-01T11:00:00.000Z',
      projects: [
        makeProject('p1', '案件1（電腦新版）', '2026-12-01T11:00:00.000Z', 'f1'),
        makeProject('p2', '電腦新建案', '2026-12-01T10:30:00.000Z', null),
      ],
      folders: [makeFolder('f1', '西屯區', '2026-12-01T10:00:00.000Z')],
      galleryNote: '電腦備註',
      deletedProjectIds: { p_del: '2026-12-01T10:50:00.000Z' },
      deletedFolderIds: {},
    };

    const remote: CloudProjectsPayload = {
      format: 'GISO_CLOUD_PROJECTS',
      version: '3.0',
      updatedAt: '2026-12-01T10:40:00.000Z',
      projects: [
        makeProject('p1', '案件1（舊版）', '2026-12-01T09:00:00.000Z', 'f1'),
        makeProject('p_del', '已刪除舊案', '2026-12-01T09:30:00.000Z', null),
        makeProject('p3', '手機現場新案', '2026-12-01T10:40:00.000Z', 'f2'),
      ],
      folders: [makeFolder('f2', '北屯區', '2026-12-01T10:40:00.000Z')],
      galleryNote: '手機備註',
      deletedProjectIds: {},
      deletedFolderIds: {},
    };

    const res = mergeProjectsForCloud(local, remote);
    expect(res.needsLocalUpdate).toBe(true);
    expect(res.needsRemoteUpdate).toBe(true);
    expect(res.merged.projects.map((p) => p.id).sort()).toEqual(['p1', 'p2', 'p3']);
    expect(res.merged.projects.find((p) => p.id === 'p1')?.name).toBe('案件1（電腦新版）');
    expect(res.merged.folders.map((f) => f.id).sort()).toEqual(['f1', 'f2']);
  });

  it('connectWithToken 首次連線自動建立私有 (public: false) Gist，第二台裝置同金鑰自動拉取合併', async () => {
    const captured: {
      body: { public?: boolean; description?: string; files?: Record<string, { content: string }> } | null;
    } = { body: null };

    // 裝置 A（Windows）本地先有一個自訂圖塊
    useLibraryStore.setState({
      loaded: true,
      revision: 2,
      customBlocks: [
        {
          id: 'win_custom_1',
          name: 'Windows 製作圖塊',
          category: 'PE',
          svgTemplate: '<g><rect x="-5" y="-5" width="10" height="10" stroke="#dc2626" /></g>',
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();

      if (url === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ login: 'roco1362' }), { status: 200 });
      }
      if (url.startsWith('https://api.github.com/gists?per_page=100') && method === 'GET') {
        if (!captured.body) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        return new Response(
          JSON.stringify([
            {
              id: 'gist_secret_123',
              description: GIST_SYNC_DESCRIPTION,
              public: false,
              files: { [GIST_LIB_FILENAME]: { filename: GIST_LIB_FILENAME } },
            },
          ]),
          { status: 200 }
        );
      }
      if (url === 'https://api.github.com/gists' && method === 'POST') {
        captured.body = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({ id: 'gist_secret_123' }), { status: 201 });
      }
      if (url.startsWith('https://api.github.com/gists/gist_secret_123') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'gist_secret_123',
            updated_at: '2026-12-01T10:05:00.000Z',
            files: {
              [GIST_LIB_FILENAME]: { content: captured.body?.files?.[GIST_LIB_FILENAME]?.content },
              [GIST_PROJECTS_FILENAME]: {
                content: captured.body?.files?.[GIST_PROJECTS_FILENAME]?.content,
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url === 'https://api.github.com/gists/gist_secret_123' && method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'gist_secret_123' }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    // 1. 裝置 A 連線 → 建立私有 Gist
    const r1 = await useCloudSyncStore.getState().connectWithToken('ghp_test_token', true);
    expect(r1.ok).toBe(true);
    expect(captured.body?.public).toBe(false);
    expect(useCloudSyncStore.getState().config?.gistId).toBe('gist_secret_123');
    expect(useCloudSyncStore.getState().status).toBe('synced');

    // 2. 模擬換到空白 iPhone（清空本機 store 與設定），貼上同一把金鑰連線
    useCloudSyncStore.getState().disconnect();
    useLibraryStore.setState({ loaded: true, revision: 0, customBlocks: [], blockGroups: [] });

    const r2 = await useCloudSyncStore.getState().connectWithToken('ghp_test_token', true);
    expect(r2.ok).toBe(true);
    expect(useLibraryStore.getState().customBlocks.map((b) => b.id)).toEqual(['win_custom_1']);
  });

  it('金鑰無效 (HTTP 401) 時回報錯誤且不覆寫設定', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;

    const res = await useCloudSyncStore.getState().connectWithToken('ghp_bad_token', true);
    expect(res.ok).toBe(false);
    expect(res.message).toContain('無效');
    expect(useCloudSyncStore.getState().config).toBeNull();
    expect(useCloudSyncStore.getState().status).toBe('disconnected');
  });

  it('支援一鍵配對碼（gascad-sync:<gistId>:<token>）解析並清除空白，且即時攔截 Fine-grained Token', async () => {
    const code = encodePairingCode('ghp_abc123', 'gist_999');
    expect(code).toBe('gascad-sync:gist_999:ghp_abc123');
    expect(parseTokenOrPairingInput(`  ${code}\n`)).toEqual({
      gistId: 'gist_999',
      token: 'ghp_abc123',
    });
    expect(parseTokenOrPairingInput(' ghp_only_token \n')).toEqual({
      token: 'ghp_only_token',
    });
    expect(isFineGrainedGitHubToken('github_pat_11ABC')).toBe(true);
    expect(isFineGrainedGitHubToken('ghp_classic')).toBe(false);

    await expect(verifyGitHubToken('github_pat_11ABC')).rejects.toThrow('Classic Token');
  });

  it('PATCH 遇極短 Retry-After 會原地退避重試；遇次要限流則立即中止連撞並回報 CloudSyncRateLimitError', async () => {
    setCloudSyncRetryDelaysForTest([0, 0]);
    const lib = makeLibrary({ revision: 2 });

    // 情境 1：第一次 429 帶極短 Retry-After (<= 5s) → 原地重試後第二次 200 成功
    let shortRetryCalls = 0;
    globalThis.fetch = vi.fn(async () => {
      shortRetryCalls += 1;
      if (shortRetryCalls === 1) {
        return new Response(JSON.stringify({ message: 'Too many requests' }), {
          status: 429,
          headers: { 'Retry-After': '2' },
        });
      }
      return new Response(JSON.stringify({ id: 'gist_1' }), { status: 200 });
    }) as unknown as typeof fetch;

    const okRes = await updateSyncGist('ghp_ok', 'gist_1', lib, null);
    expect(okRes.projectsSkippedReason).toBeUndefined();
    expect(shortRetryCalls).toBe(2);

    // 情境 2：403 Secondary rate limit（Retry-After: 75）→ 不再連撞 API，立即拋出 CloudSyncRateLimitError
    let secondaryCalls = 0;
    globalThis.fetch = vi.fn(async () => {
      secondaryCalls += 1;
      return new Response(
        JSON.stringify({ message: 'You have exceeded a secondary rate limit' }),
        { status: 403, headers: { 'Retry-After': '75' } }
      );
    }) as unknown as typeof fetch;

    let caughtErr: unknown = null;
    try {
      await updateSyncGist('ghp_ok', 'gist_1', lib, null);
    } catch (err) {
      caughtErr = err;
    }
    expect(secondaryCalls).toBe(1);
    expect(caughtErr).toBeInstanceOf(CloudSyncRateLimitError);
    expect((caughtErr as CloudSyncRateLimitError).retryAfterSeconds).toBe(75);
    expect((caughtErr as Error).message).toContain('限流保護');

    // 情境 3：parseRateLimitWaitInfo 正確解析 X-RateLimit-Reset 與冷卻時間格式化
    const nowMs = Date.parse('2026-12-20T08:00:00.000Z');
    const resetEpochSec = Math.floor(nowMs / 1000) + 125;
    const primaryRes = new Response('{}', {
      status: 403,
      headers: {
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(resetEpochSec),
      },
    });
    expect(parseRateLimitWaitInfo(primaryRes, nowMs)).toEqual({
      seconds: 125,
      isPrimaryQuota: true,
    });
    expect(formatCooldownDuration(45)).toBe('45 秒');
    expect(formatCooldownDuration(120)).toBe('2 分鐘');
    expect(formatCooldownDuration(125)).toBe('2 分 5 秒');
  });

  it('store 遇 GitHub 限流後會進入冷卻停火，期間封鎖重複請求並在冷卻期滿自動補傳成功', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-20T08:00:00.000Z'));
      const remoteLib = makeLibrary({ revision: 1 });
      useLibraryStore.setState({ loaded: true, revision: 2 });

      useCloudSyncStore.setState({
        config: {
          provider: 'github_gist',
          token: 'ghp_cooldown_test',
          gistId: 'gist_cooldown_1',
          ownerLogin: 'tester',
          syncProjects: false,
        },
        status: 'idle',
        lastError: null,
        rateLimitedUntil: null,
        hasPendingAutoSync: false,
      });

      let getCalls = 0;
      let patchCalls = 0;
      globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method || 'GET';
        if (method === 'GET') {
          getCalls += 1;
          return new Response(
            JSON.stringify({
              id: 'gist_cooldown_1',
              updated_at: '2026-12-20T08:00:00.000Z',
              files: {
                [GIST_LIB_FILENAME]: { content: JSON.stringify(remoteLib) },
              },
            }),
            { status: 200 }
          );
        }
        patchCalls += 1;
        if (patchCalls === 1) {
          return new Response(
            JSON.stringify({ message: 'You have exceeded a secondary rate limit' }),
            { status: 403, headers: { 'Retry-After': '45' } }
          );
        }
        return new Response(JSON.stringify({ id: 'gist_cooldown_1' }), { status: 200 });
      }) as unknown as typeof fetch;

      // 1. 第一次寫入遇 403 Secondary rate limit (45s) → 進入冷卻
      const r1 = await useCloudSyncStore.getState().syncNow('manual');
      expect(r1.ok).toBe(false);
      expect(r1.message).toContain('45 秒');
      expect(patchCalls).toBe(1);
      expect(useCloudSyncStore.getState().rateLimitedUntil).not.toBeNull();
      expect(useCloudSyncStore.getState().hasPendingAutoSync).toBe(true);

      // 2. 冷卻期間（10 秒後）：背景輪詢、前景與手動點擊皆不送出任何 API 請求
      await vi.advanceTimersByTimeAsync(10_000);
      const callsBeforeCooldownCheck = getCalls + patchCalls;
      const rAuto = await useCloudSyncStore.getState().syncNow('auto');
      const rFg = await useCloudSyncStore.getState().syncNow('foreground');
      const rManual = await useCloudSyncStore.getState().syncNow('manual');
      expect(rAuto.ok).toBe(false);
      expect(rFg.ok).toBe(false);
      expect(rManual.ok).toBe(false);
      expect(getCalls + patchCalls).toBe(callsBeforeCooldownCheck);

      // 3. 冷卻期滿後自動補傳一次並恢復 synced
      await vi.advanceTimersByTimeAsync(36_000);
      expect(patchCalls).toBe(2);
      expect(useCloudSyncStore.getState().status).toBe('synced');
      expect(useCloudSyncStore.getState().rateLimitedUntil).toBeNull();
      expect(useCloudSyncStore.getState().hasPendingAutoSync).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('兩次自動寫入間隔小於 10 秒時會自動節流合併延後，手動同步仍可立即上傳', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-20T09:00:00.000Z'));
      let remoteRev = 1;
      useLibraryStore.setState({ loaded: true, revision: 2 });

      useCloudSyncStore.setState({
        config: {
          provider: 'github_gist',
          token: 'ghp_throttle_test',
          gistId: 'gist_throttle_1',
          ownerLogin: 'tester',
          syncProjects: false,
        },
        status: 'idle',
        lastError: null,
        rateLimitedUntil: null,
        hasPendingAutoSync: false,
      });

      let patchCalls = 0;
      globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method || 'GET';
        if (method === 'GET') {
          return new Response(
            JSON.stringify({
              id: 'gist_throttle_1',
              updated_at: '2026-12-20T09:00:00.000Z',
              files: {
                [GIST_LIB_FILENAME]: {
                  content: JSON.stringify(makeLibrary({ revision: remoteRev })),
                },
              },
            }),
            { status: 200 }
          );
        }
        patchCalls += 1;
        remoteRev = useLibraryStore.getState().revision;
        return new Response(JSON.stringify({ id: 'gist_throttle_1' }), { status: 200 });
      }) as unknown as typeof fetch;

      // 第一次上傳成功（記錄 lastRemoteWriteAt）
      const first = await useCloudSyncStore.getState().syncNow('auto');
      expect(first.ok).toBe(true);
      expect(patchCalls).toBe(1);

      // 2 秒後又有本機變更並觸發 auto 同步 → 受 10 秒最小寫入間隔節流，先排隊延後不立刻 PATCH
      await vi.advanceTimersByTimeAsync(2_000);
      useLibraryStore.setState({ revision: 3 });
      const throttled = await useCloudSyncStore.getState().syncNow('auto');
      expect(throttled.ok).toBe(true);
      expect(patchCalls).toBe(1);
      expect(useCloudSyncStore.getState().hasPendingAutoSync).toBe(true);

      // 再推進 9 秒（累計滿 10 秒）→ 自動補傳合併執行第 2 次 PATCH
      await vi.advanceTimersByTimeAsync(9_000);
      expect(patchCalls).toBe(2);
      expect(useCloudSyncStore.getState().hasPendingAutoSync).toBe(false);

      // 2 秒後若使用者手動點擊「立即雙向同步」，不受 10 秒自動節流限制可立刻上傳
      await vi.advanceTimersByTimeAsync(2_000);
      useLibraryStore.setState({ revision: 4 });
      const manual = await useCloudSyncStore.getState().syncNow('manual');
      expect(manual.ok).toBe(true);
      expect(patchCalls).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('案件檔過大導致 422 拒收時，自動降級僅上傳圖塊庫以確保圖塊同步不中斷', async () => {
    setCloudSyncRetryDelaysForTest([0, 0]);
    const lib = makeLibrary({ revision: 3 });
    const bigProjects: CloudProjectsPayload = {
      format: 'GISO_CLOUD_PROJECTS',
      version: '3.0',
      updatedAt: '2026-12-06T00:00:00.000Z',
      projects: [makeProject('p1', '大型地圖案', '2026-12-06T00:00:00.000Z')],
      folders: [],
      galleryNote: '',
    };

    const uploadedFileLists: string[][] = [];
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body || '{}')) as { files?: Record<string, unknown> };
      const keys = Object.keys(parsed.files || {});
      uploadedFileLists.push(keys);
      if (keys.includes(GIST_PROJECTS_FILENAME)) {
        return new Response(JSON.stringify({ message: 'Validation Failed' }), { status: 422 });
      }
      return new Response(JSON.stringify({ id: 'gist_1' }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await updateSyncGist('ghp_ok', 'gist_1', lib, bigProjects);
    expect(uploadedFileLists).toEqual([
      [GIST_LIB_FILENAME, GIST_PROJECTS_FILENAME],
      [GIST_LIB_FILENAME],
    ]);
    expect(res.projectsSkippedReason).toContain('圖塊庫已同步成功');
  });

  it('僅切換圖塊分類頁籤不會遞增 revision，避免無效觸發 GitHub 寫入限流或誤蓋另一端資料', () => {
    useLibraryStore.setState({ loaded: true, revision: 5, activeCategory: 'FAVORITES' });
    useLibraryStore.getState().setActiveCategory('PE');
    expect(useLibraryStore.getState().activeCategory).toBe('PE');
    expect(useLibraryStore.getState().revision).toBe(5);
  });
});


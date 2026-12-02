import { beforeEach, describe, expect, it } from 'vitest';
import type { LibraryStoragePayload } from '../../types/block';
import {
  createDefaultLibraryPayload,
  LIB_BACKUP_KEY,
  LIB_STORAGE_KEY,
  loadLibraryFromStorage,
  pickBestLibrarySnapshot,
  PROJECTS_STORAGE_KEY,
  saveLibraryToStorage,
  writeLibrarySyncToLocalStorage,
} from './persistence';

class QuotaMemoryStorage {
  private map = new Map<string, string>();
  public maxTotalChars = Infinity;

  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    const str = String(value);
    let total = str.length;
    for (const [k, v] of this.map.entries()) {
      if (k !== key) total += v.length;
    }
    if (total > this.maxTotalChars) {
      throw new Error('QuotaExceededError');
    }
    this.map.set(key, str);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

function makeSamplePayload(patch: Partial<LibraryStoragePayload> = {}): LibraryStoragePayload {
  return {
    ...createDefaultLibraryPayload(),
    updatedAt: '2026-12-01T10:00:00.000Z',
    revision: 1,
    customBlocks: [
      {
        id: 'custom_1',
        name: '自訂彎頭',
        category: 'PE',
        svgTemplate: '<g><line x1="-10" y1="0" x2="10" y2="0" stroke="#dc2626" /></g>',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    blockGroups: [
      {
        id: 'libgrp_1',
        category: 'PE',
        name: 'PE 彎頭群',
        memberIds: ['pe_elbow_90', 'custom_1'],
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    ...patch,
  };
}

describe('圖塊與圖塊群多層永久保存與防遺失機制', () => {
  let mem: QuotaMemoryStorage;

  beforeEach(() => {
    mem = new QuotaMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mem,
      configurable: true,
      writable: true,
    });
  });

  it('空白預設快照即使時間戳較新，也絕不會覆蓋已存的自訂圖塊與圖塊群', () => {
    const saved = makeSamplePayload({
      revision: 3,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const emptyNewer = {
      ...createDefaultLibraryPayload(),
      revision: 0,
      updatedAt: '2026-12-02T23:59:59.000Z',
    };

    const winner = pickBestLibrarySnapshot([emptyNewer, saved]);
    expect(winner?.customBlocks).toHaveLength(1);
    expect(winner?.blockGroups).toHaveLength(1);
    expect(winner?.revision).toBe(3);
  });

  it('較高 revision 永遠勝出（支援合法刪除不復活，並防止舊備份回滾）', () => {
    const older = makeSamplePayload({
      revision: 5,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const newer = makeSamplePayload({
      revision: 6,
      updatedAt: '2026-12-01T10:00:01.000Z',
      customBlocks: [
        ...older.customBlocks,
        {
          id: 'custom_2',
          name: '自訂三通',
          category: 'PE',
          svgTemplate: '<g><circle cx="0" cy="0" r="6" stroke="#dc2626" /></g>',
          createdAt: '2026-12-01T10:00:01.000Z',
        },
      ],
    });

    const winner = pickBestLibrarySnapshot([older, newer]);
    expect(winner?.revision).toBe(6);
    expect(winner?.customBlocks).toHaveLength(2);
  });

  it('主鍵損毀或被清空時，重開能從滾動備份鍵完整還原所有圖塊與圖塊群', async () => {
    const payload = makeSamplePayload({ revision: 4 });
    await saveLibraryToStorage(payload);

    // 模擬主鍵損毀，但備份鍵仍完整
    mem.setItem(LIB_STORAGE_KEY, '{corrupt json');
    expect(mem.getItem(LIB_BACKUP_KEY)).not.toBeNull();

    const recovered = await loadLibraryFromStorage();
    expect(recovered.customBlocks.map((b) => b.id)).toEqual(['custom_1']);
    expect(recovered.blockGroups?.map((g) => g.id)).toEqual(['libgrp_1']);
    // 並自動修復主鍵
    expect(JSON.parse(mem.getItem(LIB_STORAGE_KEY)!).customBlocks).toHaveLength(1);
  });

  it('當大型專案塞滿 localStorage 配額時，自動釋放專案快取空間優先保住永久圖塊庫', () => {
    mem.maxTotalChars = 1500;
    mem.setItem(PROJECTS_STORAGE_KEY, 'X'.repeat(1200));

    const payload = makeSamplePayload({ revision: 2 });
    const ok = writeLibrarySyncToLocalStorage(payload);

    expect(ok).toBe(true);
    expect(mem.getItem(PROJECTS_STORAGE_KEY)).toBeNull();
    expect(JSON.parse(mem.getItem(LIB_STORAGE_KEY)!).customBlocks).toHaveLength(1);
  });
});

import { describe, expect, it } from 'vitest';
import type { BlockAttributesConfig, BlockDef, CustomBlockRecord } from '../types/block';
import {
  classifyBlockConnectionGenders,
  ensureConnectionPointGenders,
  migrateLibraryConnectionGenders,
} from './connectionPolarity';

describe('connectionPolarity', () => {
  it('直管類（isResizablePipe 或直管名稱）兩端預設為公（male）', () => {
    expect(classifyBlockConnectionGenders({ name: '英制PE管', isResizablePipe: true }, 2)).toEqual([
      'male',
      'male',
    ]);
    expect(classifyBlockConnectionGenders({ name: 'GIP直管' }, 2)).toEqual(['male', 'male']);
  });

  it('一般管件類（彎頭、三通、四通、大小頭、套管、管帽）預設為母（female）', () => {
    expect(classifyBlockConnectionGenders({ name: '90度彎頭' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: 'PE電融三通' }, 3)).toEqual([
      'female',
      'female',
      'female',
    ]);
    expect(classifyBlockConnectionGenders({ name: '大小頭' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '由令套管' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '管帽' }, 1)).toEqual(['female']);
  });

  it('內外牙彎頭 / 街頭 / 補心：第 1 點為公（male），其餘為母（female）', () => {
    expect(classifyBlockConnectionGenders({ name: '內外牙彎頭' }, 2)).toEqual(['male', 'female']);
    expect(classifyBlockConnectionGenders({ name: '大小頭補心' }, 2)).toEqual(['male', 'female']);
    expect(classifyBlockConnectionGenders({ name: '內外牙三通' }, 3)).toEqual([
      'male',
      'female',
      'female',
    ]);
  });

  it('閥件與設備：一般內牙預設母（female），外牙考克 / 表接頭首點預設公（male）', () => {
    expect(classifyBlockConnectionGenders({ name: 'PE球塞閥' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '整壓器' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '外牙考克' }, 2)).toEqual(['male', 'female']);
    expect(classifyBlockConnectionGenders({ name: '表接頭' }, 1)).toEqual(['male']);
  });

  it('未明確命名之圖塊：1 個點設公（male），2 個以上設母（female）', () => {
    expect(classifyBlockConnectionGenders({ name: '自訂符號A' }, 1)).toEqual(['male']);
    expect(classifyBlockConnectionGenders({ name: '自訂符號B' }, 2)).toEqual(['female', 'female']);
  });

  it('ensureConnectionPointGenders 僅補齊未設定 gender 的點，不覆寫已有設定', () => {
    const res = ensureConnectionPointGenders(
      [
        { id: 'cp_1', x: 0, y: 0, gender: 'female' },
        { id: 'cp_2', x: 20, y: 0 },
      ],
      { name: '直管', isResizablePipe: true }
    );
    expect(res.changed).toBe(true);
    expect(res.points).toEqual([
      { id: 'cp_1', x: 0, y: 0, gender: 'female' },
      { id: 'cp_2', x: 20, y: 0, gender: 'male' },
    ]);
  });

  it('migrateLibraryConnectionGenders 同時遷移 customBlocks 與 blockMetadata', () => {
    const builtinDefs: BlockDef[] = [
      {
        id: 'pe_elbow_90',
        name: 'PE 90°彎頭',
        category: 'PE',
        defaultAngle: 0,
        ports: [],
        svgTemplate: '',
      },
    ];
    const customBlocks: CustomBlockRecord[] = [
      {
        id: 'custom_pipe_1',
        name: '測試直管',
        category: 'PE',
        svgTemplate: '',
        isResizablePipe: true,
        connectionPoints: [
          { id: 'cp_1', x: -10, y: 0 },
          { id: 'cp_2', x: 10, y: 0 },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const blockMetadata: Record<string, BlockAttributesConfig> = {
      pe_elbow_90: {
        connectionPoints: [
          { id: 'cp_1', x: 0, y: -10 },
          { id: 'cp_2', x: 10, y: 0 },
        ],
      },
    };
    const payload = {
      customBlocks,
      blockMetadata,
    };

    const migrated = migrateLibraryConnectionGenders(payload, builtinDefs);
    expect(migrated.changed).toBe(true);
    expect(migrated.summaries.length).toBe(2);
    expect(migrated.payload.customBlocks?.[0].connectionPoints?.map((p) => p.gender)).toEqual([
      'male',
      'male',
    ]);
    expect(
      migrated.payload.blockMetadata?.pe_elbow_90?.connectionPoints?.map((p) => p.gender)
    ).toEqual(['female', 'female']);
  });
});

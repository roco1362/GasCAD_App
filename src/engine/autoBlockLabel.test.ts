import { describe, expect, it } from 'vitest';
import { resolveBomPipeLengthM } from './bom';
import {
  computeAutoLabelTextForElement,
  extractPipeLengthTokenFromLabel,
  formatBlockAutoLabelText,
  getElementLabelText,
  normalizePipeLengthNumber,
  resolveCategoryLabelForAutoText,
} from './geometry';
import { useEditorStore } from '../store/useEditorStore';
import { useLibraryStore } from '../store/useLibraryStore';

describe('autoBlockLabel: 貼圖區標註文字與方向自動組合公式', () => {
  it('1. 完整涵蓋所有組合情境與空值省略規則（管長不附加 M）', () => {
    // 分類 + 主口徑 + 支口徑 + 長度
    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        diameter: 'Ø100x50',
        pipeLabelLength: '3.0',
      })
    ).toBe('PE Ø100x50-3.0');

    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        mainDiameter: '100',
        branchDiameter: '50',
        pipeLabelLength: '3.0',
      })
    ).toBe('PE Ø100x50-3.0');

    // 分類 + 主口徑 + 長度（支口徑為「無」）
    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        mainDiameter: '100',
        branchDiameter: '無',
        pipeLabelLength: '3.0',
      })
    ).toBe('PE Ø100-3.0');

    // 分類 + 主口徑（無長度）
    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        diameter: 'Ø100',
        pipeLabelLength: '',
      })
    ).toBe('PE Ø100');

    // 只有分類 + 長度
    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        diameter: '',
        pipeLabelLength: '3.0',
      })
    ).toBe('PE-3.0');

    // 只有主口徑 + 長度
    expect(
      formatBlockAutoLabelText({
        category: '',
        diameter: '100',
        pipeLabelLength: '3.0',
      })
    ).toBe('Ø100-3.0');

    // 只有長度（去掉最前面的連字號，不附加 M）
    expect(
      formatBlockAutoLabelText({
        category: '',
        diameter: '',
        pipeLabelLength: '3.0',
      })
    ).toBe('3.0');

    // 四者皆未填：維持空白
    expect(
      formatBlockAutoLabelText({
        category: '',
        diameter: '',
        pipeLabelLength: '',
      })
    ).toBe('');
  });

  it('2. 防呆處理：輸入含 M/m 時自動去 M、0 長度省略、主口徑空時不出現懸空 x50', () => {
    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        diameter: 'Ø100',
        pipeLabelLength: '3.0M',
      })
    ).toBe('PE Ø100-3.0');

    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        diameter: 'Ø100',
        pipeLabelLength: '3.0m',
      })
    ).toBe('PE Ø100-3.0');

    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        diameter: 'Ø100',
        pipeLabelLength: '0',
      })
    ).toBe('PE Ø100');

    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        diameter: 'Ø100',
        pipeLabelLength: '0.0',
      })
    ).toBe('PE Ø100');

    expect(
      formatBlockAutoLabelText({
        category: 'PE',
        mainDiameter: '無',
        branchDiameter: '50',
        pipeLabelLength: '',
      })
    ).toBe('PE');

    expect(
      formatBlockAutoLabelText({
        category: '無',
        mainDiameter: '無',
        branchDiameter: '無',
        pipeLabelLength: '0M',
      })
    ).toBe('');

    expect(normalizePipeLengthNumber('3.0M')).toBe('3.0');
    expect(normalizePipeLengthNumber('0.00')).toBe('');
  });

  it('3. 內建與自訂分類顯示名稱解析與 BOM 長度相容性（同時支援無 M 與舊資料含 M）', () => {
    expect(resolveCategoryLabelForAutoText('PE')).toBe('PE');
    expect(resolveCategoryLabelForAutoText('GIP')).toBe('GIP');
    expect(resolveCategoryLabelForAutoText('CIP')).toBe('CIP');
    expect(resolveCategoryLabelForAutoText('REGULATOR')).toBe('整壓器');
    expect(
      resolveCategoryLabelForAutoText('cat_custom_1', [
        { id: 'cat_custom_1', name: 'VI', createdAt: '2026-01-01T00:00:00.000Z' },
      ])
    ).toBe('VI');

    expect(extractPipeLengthTokenFromLabel('PE Ø100x50-3.0')).toBe('3.0');
    expect(extractPipeLengthTokenFromLabel('PE Ø100x50-3.0M')).toBe('3.0');
    expect(extractPipeLengthTokenFromLabel('PE-3.0')).toBe('3.0');
    expect(extractPipeLengthTokenFromLabel('3.0')).toBe('3.0');
    expect(extractPipeLengthTokenFromLabel('3.0M')).toBe('3.0');
    expect(resolveBomPipeLengthM({ customText: '3.0', pipeLabelLength: '' })).toEqual({
      lengthM: 3.0,
      hasDeclaredLength: true,
    });
    expect(resolveBomPipeLengthM({ customText: '3.0M', pipeLabelLength: '' })).toEqual({
      lengthM: 3.0,
      hasDeclaredLength: true,
    });
    expect(resolveBomPipeLengthM({ customText: '', pipeLabelLength: '4.5M' })).toEqual({
      lengthM: 4.5,
      hasDeclaredLength: true,
    });
  });

  it('4. 貼圖區新增圖塊自動帶入預設標註文字、舊管線自動隱藏尾碼 M，繪圖區置入不污染文字欄位', () => {
    const defaults = useLibraryStore.getState().getBlockEffectiveDefaults('pe_elbow_90');
    expect(defaults.customText).toBe('PE');
    expect(defaults.isLabelManuallyEdited).toBe(false);

    useEditorStore.setState({
      workspaceMode: 'STAMP',
      elements: [],
      selectedIds: [],
      connections: [],
    });
    const stampEl = useEditorStore.getState().createAndAddElement(
      'pe_pipe_iso',
      0,
      0,
      [],
      {
        blockCategory: 'PE',
        diameter: 'Ø100',
        pipeLabelLength: '3.0',
      },
      false
    );
    expect(stampEl.customText).toBe('PE Ø100-3.0');
    expect(stampEl.isLabelManuallyEdited).toBe(false);

    // 舊專案已儲存為 PE Ø25-0.35M 且未手動覆寫的管線 → 畫布顯示自動去掉 M
    expect(
      getElementLabelText(
        { ...stampEl, customText: 'PE Ø25-0.35M', pipeLabelLength: '0.35', isLabelManuallyEdited: false },
        { id: 'pe_pipe_iso', name: 'PE管', category: 'PE', isScalablePipe: true }
      )
    ).toBe('PE Ø25-0.35');

    // 手動覆寫標記為 true 時保留原自訂文字
    expect(
      getElementLabelText(
        { ...stampEl, customText: 'PE Ø25-0.35M', pipeLabelLength: '0.35', isLabelManuallyEdited: true },
        { id: 'pe_pipe_iso', name: 'PE管', category: 'PE', isScalablePipe: true }
      )
    ).toBe('PE Ø25-0.35M');

    // 繪圖區置入圖塊庫圖塊時不帶入物料標註文字
    useEditorStore.setState({
      workspaceMode: 'DRAW',
      elements: [],
      selectedIds: [],
      connections: [],
    });
    const drawEl = useEditorStore.getState().createAndAddElement(
      'pe_elbow_90',
      0,
      0,
      [],
      defaults,
      false
    );
    expect(drawEl.customText).toBe('');

    // computeAutoLabelTextForElement 對一般圖塊支援分類+主x支口徑
    expect(
      computeAutoLabelTextForElement(
        { defId: 'pe_elbow_90', blockCategory: 'PE', diameter: 'Ø100x50', pipeLabelLength: '' },
        { id: 'pe_elbow_90', name: 'PE 90°彎頭', category: 'PE' }
      )
    ).toBe('PE Ø100x50');
  });
});

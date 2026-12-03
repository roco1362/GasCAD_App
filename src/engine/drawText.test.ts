import { beforeEach, describe, expect, it } from 'vitest';
import {
  resolveTextFontFamily,
  TEXT_DEFAULT_COLOR,
  TEXT_FONT_OPTIONS,
} from '../constants/canvas';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';
import { buildCustomBlockFromElements, extractElementsFromCustomBlock } from './customBlockBuilder';

const SC = { scaleCm: 1, scaleM: 1 };

describe('繪圖區文字預設黑色、向量字型選擇與粗細設定', () => {
  beforeEach(() => {
    useEditorStore.setState({
      elements: [],
      selectedIds: [],
      past: [],
      future: [],
      nextId: 1,
      nextGroupId: 1,
    });
  });

  it('預設文字顏色為黑色 (#0f172a)，並正確解析 5 種工程向量字型', () => {
    expect(TEXT_DEFAULT_COLOR).toBe('#0f172a');
    expect(TEXT_FONT_OPTIONS.map((o) => o.id)).toEqual([
      'sans',
      'serif',
      'kai',
      'rounded',
      'mono',
    ]);
    expect(resolveTextFontFamily(undefined)).toContain('Noto Sans TC');
    expect(resolveTextFontFamily('serif')).toContain('Noto Serif TC');
    expect(resolveTextFontFamily('kai')).toContain('DFKai-SB');
    expect(resolveTextFontFamily('rounded')).toContain('Yuanti TC');
    expect(resolveTextFontFamily('mono')).toContain('monospace');
  });

  it('draw_text SVG 正確輸出黑色預設值、所選 font-family 與 font-weight', () => {
    const def = getDefById('draw_text')!;
    const defaultSvg = getBlockSvgContent(
      def,
      { customText: '瓦斯管線', showLabel: true },
      false,
      SC
    );
    expect(defaultSvg).toContain(`fill="${TEXT_DEFAULT_COLOR}"`);
    expect(defaultSvg).toContain('font-weight="600"');
    expect(defaultSvg).toContain('Noto Sans TC');

    const kaiSvg = getBlockSvgContent(
      def,
      {
        customText: '竣工圖標註',
        strokeColor: TEXT_DEFAULT_COLOR,
        fontFamily: 'kai',
        fontWeight: 700,
        fontSize: 18,
        showLabel: true,
      },
      false,
      SC
    );
    expect(kaiSvg).toContain('DFKai-SB');
    expect(kaiSvg).toContain('font-weight="700"');
    expect(kaiSvg).toContain('font-size="18"');
  });

  it('store 建立與修改文字字型／粗細支援 Undo，打包自訂圖塊與拆解亦完整保留', () => {
    const st = useEditorStore.getState();
    const el = st.createAndAddElement(
      'draw_text',
      40,
      50,
      [],
      {
        customText: 'PE 100mm',
        strokeColor: TEXT_DEFAULT_COLOR,
        fontFamily: 'mono',
        fontWeight: 400,
        showLabel: true,
      },
      true,
      true
    );
    expect(el.strokeColor).toBe('#0f172a');
    expect(el.fontFamily).toBe('mono');
    expect(el.fontWeight).toBe(400);

    useEditorStore.getState().updateSelectedProps({ fontFamily: 'serif', fontWeight: 700 }, true);
    let cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(cur.fontFamily).toBe('serif');
    expect(cur.fontWeight).toBe(700);

    expect(useEditorStore.getState().undo()).toBe(true);
    cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(cur.fontFamily).toBe('mono');
    expect(cur.fontWeight).toBe(400);

    // 封裝與拆解自訂圖塊保留字型與粗細
    const customBlock = buildCustomBlockFromElements([cur], 'PE', SC, []);
    expect(customBlock).not.toBeNull();
    if (!customBlock) return;
    const customDef = getDefById(customBlock.id, [customBlock]);
    const placed: CanvasElement = {
      ...cur,
      id: 'el_custom_text',
      defId: customBlock.id,
      x: 150,
      y: 80,
    };
    const { elements: extracted } = extractElementsFromCustomBlock(placed, customDef, 20, [
      customBlock,
    ]);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].fontFamily).toBe('mono');
    expect(extracted[0].fontWeight).toBe(400);
    expect(extracted[0].strokeColor).toBe('#0f172a');
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import { countAlignableUnits } from './alignment';
import { getElementWorldBounds } from './geometry';
import { measureDrawTextBox } from './textMetrics';

const SC = { scaleCm: 1, scaleM: 1 };

describe('文字對齊（textAlign）與多選物件 6 向對齊／均分', () => {
  beforeEach(() => {
    useEditorStore.setState({
      workspaceMode: 'DRAW',
      elements: [],
      connections: [],
      selectedIds: [],
      past: [],
      future: [],
      nextId: 1,
      nextGroupId: 1,
      scaleCm: 1,
      scaleM: 1,
    });
  });

  it('measureDrawTextBox 區分全形中文、半形字元與多行高度', () => {
    const cjk = measureDrawTextBox('工程類別', 14);
    const shortMixed = measureDrawTextBox('工 -', 14);
    expect(cjk.width).toBeCloseTo(56, 1);
    expect(shortMixed.width).toBeLessThan(cjk.width);
    expect(cjk.lines).toHaveLength(1);

    const multi = measureDrawTextBox('第一行\n第二行比較長', 14);
    expect(multi.lines).toHaveLength(2);
    expect(multi.height).toBeGreaterThan(cjk.height);
    expect(multi.width).toBeCloseTo(6 * 14, 1);
  });

  it('draw_text SVG 依 textAlign 正確輸出 start / middle / end 與對應 tspan 座標', () => {
    const def = getDefById('draw_text')!;
    const centerSvg = getBlockSvgContent(def, { customText: '工程類別', fontSize: 14, showLabel: true }, false, SC);
    expect(centerSvg).toContain('text-anchor="middle"');
    expect(centerSvg).toContain('x="0"');

    const leftSvg = getBlockSvgContent(
      def,
      { customText: '第一行\n工程類別', fontSize: 14, textAlign: 'left', showLabel: true },
      false,
      SC
    );
    expect(leftSvg).toContain('text-anchor="start"');
    expect(leftSvg).toContain('<tspan x="-28.0"');

    const rightSvg = getBlockSvgContent(
      def,
      { customText: '工程類別', fontSize: 14, textAlign: 'right', showLabel: true },
      false,
      SC
    );
    expect(rightSvg).toContain('text-anchor="end"');
    expect(rightSvg).toContain('x="28.0"');
  });

  it('靠左或靠右對齊的 draw_text 修改文字內容時維持錨定邊界不動', () => {
    const st = useEditorStore.getState();
    const leftEl = st.createAndAddElement(
      'draw_text',
      100,
      50,
      [],
      { customText: '工 -', fontSize: 14, textAlign: 'left', showLabel: true },
      false,
      true
    );
    const oldLeftEdge = getElementWorldBounds(leftEl, SC).minX;

    useEditorStore.getState().updateSelectedProps({ customText: '工程編號：115001' }, true);
    const updatedLeft = useEditorStore.getState().elements.find((e) => e.id === leftEl.id)!;
    const newLeftEdge = getElementWorldBounds(updatedLeft, SC).minX;
    expect(newLeftEdge).toBeCloseTo(oldLeftEdge, 2);

    const rightEl = useEditorStore.getState().createAndAddElement(
      'draw_text',
      200,
      50,
      [],
      { customText: '工 -', fontSize: 14, textAlign: 'right', showLabel: true },
      false,
      true
    );
    const oldRightEdge = getElementWorldBounds(rightEl, SC).maxX;
    useEditorStore.getState().updateElementById(rightEl.id, { customText: '欣中天然氣公司' });
    const updatedRight = useEditorStore.getState().elements.find((e) => e.id === rightEl.id)!;
    const newRightEdge = getElementWorldBounds(updatedRight, SC).maxX;
    expect(newRightEdge).toBeCloseTo(oldRightEdge, 2);
  });

  it('多選文字物件支援 6 向對齊、垂直／水平均分與單步 Undo', () => {
    const st = useEditorStore.getState();
    const t1 = st.createAndAddElement('draw_text', 120, 40, [], { customText: '工程類別', fontSize: 14 }, false, false);
    const t2 = st.createAndAddElement('draw_text', 155, 78, [], { customText: '工 -', fontSize: 14 }, false, false);
    const t3 = st.createAndAddElement('draw_text', 135, 160, [], { customText: '工程位置', fontSize: 14 }, false, false);

    useEditorStore.getState().setSelectedIds([t1.id, t2.id, t3.id], false);
    expect(countAlignableUnits(useEditorStore.getState().elements, [t1.id, t2.id, t3.id])).toBe(3);

    // 靠左對齊：所有文字世界 minX 一致
    const movedLeft = useEditorStore.getState().alignSelectedElements('left');
    expect(movedLeft).toBeGreaterThan(0);
    const afterLeft = useEditorStore.getState().elements;
    const minXs = afterLeft.map((el) => getElementWorldBounds(el, SC).minX);
    expect(minXs[0]).toBeCloseTo(minXs[1], 2);
    expect(minXs[1]).toBeCloseTo(minXs[2], 2);

    // 垂直均分：中間項 y 精準位於首尾正中央（三項同高）
    const movedDistV = useEditorStore.getState().alignSelectedElements('distributeV');
    expect(movedDistV).toBe(1);
    const afterDistV = useEditorStore.getState().elements;
    const yMap = new Map(afterDistV.map((el) => [el.id, el.y]));
    expect(yMap.get(t1.id)).toBeCloseTo(40, 2);
    expect(yMap.get(t2.id)).toBeCloseTo(100, 2);
    expect(yMap.get(t3.id)).toBeCloseTo(160, 2);

    // 單步 Undo 還原至均分前位置
    expect(useEditorStore.getState().undo()).toBe(true);
    const undoneT2 = useEditorStore.getState().elements.find((el) => el.id === t2.id)!;
    expect(undoneT2.y).toBeCloseTo(78, 2);

    // 垂直置中對齊：所有物件中心 Y 相等
    useEditorStore.getState().alignSelectedElements('centerY');
    const afterCenterY = useEditorStore.getState().elements;
    expect(afterCenterY[0].y).toBeCloseTo(afterCenterY[1].y, 2);
    expect(afterCenterY[1].y).toBeCloseTo(afterCenterY[2].y, 2);
  });

  it('已鎖定物件不參與對齊，群組物件作為單一整體移動不拆散', () => {
    const st = useEditorStore.getState();
    const g1a = st.createAndAddElement('draw_rect', 100, 100, [], { w: 40, h: 20 }, false, false);
    const g1b = st.createAndAddElement('draw_rect', 140, 100, [], { w: 40, h: 20 }, false, false);
    useEditorStore.getState().setSelectedIds([g1a.id, g1b.id], false);
    useEditorStore.getState().toggleGroupSelected();

    const lone = useEditorStore.getState().createAndAddElement('draw_rect', 220, 180, [], { w: 40, h: 20 }, false, false);
    const locked = useEditorStore.getState().createAndAddElement('draw_rect', 20, 20, [], { w: 40, h: 20, locked: true }, false, false);

    const allIds = [g1a.id, g1b.id, lone.id, locked.id];
    useEditorStore.getState().setSelectedIds(allIds, false);
    // 群組計為 1 單位 + lone 計為 1 單位（locked 略過）= 2 單位
    expect(countAlignableUnits(useEditorStore.getState().elements, allIds)).toBe(2);

    // 少於 3 個未鎖定單位時，均分不移動任何物件
    expect(useEditorStore.getState().alignSelectedElements('distributeH')).toBe(0);

    // 靠左對齊：以未鎖定單位（群組左緣 80）為基準，lone 移至左緣 80（x=100），群組兩成員間距維持 40，locked 維持不動
    useEditorStore.getState().alignSelectedElements('left');
    const cur = useEditorStore.getState().elements;
    const nextG1a = cur.find((e) => e.id === g1a.id)!;
    const nextG1b = cur.find((e) => e.id === g1b.id)!;
    const nextLone = cur.find((e) => e.id === lone.id)!;
    const nextLocked = cur.find((e) => e.id === locked.id)!;

    expect(nextG1b.x - nextG1a.x).toBeCloseTo(40, 2);
    expect(getElementWorldBounds(nextLone, SC).minX).toBeCloseTo(
      getElementWorldBounds(nextG1a, SC).minX,
      2
    );
    expect(nextLocked.x).toBe(20);
  });
});

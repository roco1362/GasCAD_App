import { describe, expect, it } from 'vitest';
import { OUTPUT_PAPER_SIZES, PX_PER_CM } from '../constants/canvas';
import { createDemoProjectPayload } from '../data/demoProjects';
import { useEditorStore } from '../store/useEditorStore';
import { useLibraryStore } from '../store/useLibraryStore';
import type { CustomBlockRecord } from '../types/block';
import type { CanvasElement } from '../types/element';
import type { ProjectPayload, SavedProject } from '../types/project';
import { isAllowedMapImageFile } from '../utils/mapImageImport';
import {
  buildOutputCompositionSvg,
  buildTableLayoutSnapshotFromConfig,
  clientToPaperPoint,
  computeAutoFitArtworkTransform,
  computeOutputArtworkPinch,
  computeOutputArtworkWheelZoom,
  computeOutputViewWheelZoom,
  computeResizedMaskRect,
  createDefaultDynamicField,
  createDefaultOutputConfig,
  getAvailableOutputTemplates,
  getMapInsetMaskClipRect,
  getMapInsetMaskSizeCm,
  getTableMaskClipRect,
  isPointInClipRect,
  normalizeOutputPaperSize,
  renderOutputDynamicFieldsSvg,
  resolveDynamicFieldDisplayValue,
  OUTPUT_MIN_SCALE,
  resolveOutputPinchTarget,
  resolveProjectLayers,
} from './outputComposer';
import { wrapTextLinesToWidth } from './textMetrics';
import { buildProjectThumbnailSvg } from './thumbnail';

function makeEl(id: string, defId: string, x: number, y: number, extra: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id,
    defId,
    x,
    y,
    angle: 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: null,
    material: 'PE',
    diameter: 'Ø25',
    lengthM: 2.0,
    omitDraw: false,
    customText: '',
    showLabel: true,
    labelAngle: 0,
    ...extra,
  };
}

describe('v2 三大工作區（繪圖區／貼圖區／出圖區）與表格遮罩合成', () => {
  it('可將 v1 舊檔自動升級為三區結構：圖框移至出圖區表格設定、管件移至貼圖區', () => {
    const legacyPayload: ProjectPayload = {
      format: 'GISO_PROJECT',
      version: '3.0',
      canvasSize: 'A4',
      scaleCm: 1,
      scaleM: 1,
      nextId: 3,
      nextGroupId: 1,
      elements: [
        makeEl('el_1', 'frame_sinchung_ext', 0, 0, {
          frameData: {
            zone: '808區',
            date: '115.12.01',
            permitNo: 'U999',
            dispatchNo: 'D888',
            jobNo: '工-99',
            address: '中清路一段88號',
            contractor: '欣中工程',
            note: '測試備註',
          },
        }),
        makeEl('el_2', 'pe_pipe_iso', 10, 20),
      ],
    };

    const layers = resolveProjectLayers(legacyPayload, []);
    expect(layers.drawElements).toHaveLength(0);
    expect(layers.stampElements).toHaveLength(1);
    expect(layers.stampElements[0].defId).toBe('pe_pipe_iso');
    expect(layers.outputConfig.templateId).toBe('frame_sinchung_ext');
    expect(layers.outputConfig.frameData.address).toBe('中清路一段88號');
    expect(layers.outputConfig.frameData.note).toBe('測試備註');
  });

  it('出圖區表格清單僅列出圖塊庫「圖表」分類自訂表格（不顯示內建表格），且仍相容舊案內建表格遮罩計算', () => {
    const customTable: CustomBlockRecord = {
      id: 'custom_tbl_1',
      name: '自訂A4施工表',
      category: 'FRAME_BLOCK',
      svgTemplate: '<g><rect x="-200" y="-280" width="400" height="560" fill="none" stroke="#0f172a" /></g>',
      customBounds: { width: 400, height: 560 },
      createdAt: '2026-12-01T00:00:00Z',
    };
    const otherBlock: CustomBlockRecord = {
      id: 'custom_part_1',
      name: '一般自訂零件',
      category: 'USER_CUSTOM',
      svgTemplate: '<g><circle cx="0" cy="0" r="20" /></g>',
      createdAt: '2026-12-01T00:00:00Z',
    };

    const templates = getAvailableOutputTemplates([customTable, otherBlock]);
    expect(templates).toHaveLength(1);
    expect(templates[0].id).toBe('custom_tbl_1');
    expect(templates.some((t) => t.id === 'frame_sinchung_std')).toBe(false);
    expect(templates.some((t) => t.id === 'frame_sinchung_bom')).toBe(false);

    // 勾選顯示全部自訂圖塊時才包含非圖表分類
    const allCustomTemplates = getAvailableOutputTemplates([customTable, otherBlock], true);
    expect(allCustomTemplates.map((t) => t.id)).toEqual(['custom_tbl_1', 'custom_part_1']);

    // 舊專案若仍引用內建表格 ID，遮罩計算仍向後相容
    const stdClip = getTableMaskClipRect(
      createDefaultOutputConfig({ templateId: 'frame_sinchung_std', paperSize: 'A4' })
    );
    const bomClip = getTableMaskClipRect(
      createDefaultOutputConfig({ templateId: 'frame_sinchung_bom', paperSize: 'A4' })
    );
    // 含 BOM 表格的遮罩繪圖視窗高度應小於標準表（為底部 BOM 明細騰出遮罩區）
    expect(bomClip.height).toBeLessThan(stdClip.height);

    const customCfg = createDefaultOutputConfig({
      templateId: 'custom_tbl_1',
      paperSize: 'A4',
      maskInsetTop: 40,
      maskInsetBottom: 160,
      maskInsetLeft: 30,
      maskInsetRight: 30,
    });
    const customClip = getTableMaskClipRect(customCfg, [customTable]);
    expect(customClip.height).toBe(1123 - 40 - 160);
    expect(customClip.width).toBe(794 - 30 - 30);

    const payload: ProjectPayload = {
      format: 'GISO_PROJECT',
      version: '4.0',
      canvasSize: 'INFINITE',
      scaleCm: 1,
      scaleM: 1,
      nextId: 2,
      nextGroupId: 1,
      elements: [makeEl('el_1', 'pe_pipe_iso', 0, 0)],
      drawElements: [makeEl('el_draw', 'draw_rect', 0, 0, { w: 120, h: 80 })],
      stampElements: [makeEl('el_1', 'pe_pipe_iso', 0, 0)],
      outputConfig: customCfg,
    };

    const { svg } = buildOutputCompositionSvg(payload, [customTable], { clipId: 'test_clip_1' });
    expect(svg).toContain('clipPath id="test_clip_1"');
    expect(svg).toContain('output-table-mask');
    expect(svg).toContain('width="400" height="560"');
  });

  it('檔案總覽縮圖預覽以出圖區為主，顯示表格遮罩與貼圖區作品且不包含繪圖區草稿', () => {
    const demo = createDemoProjectPayload({
      zone: '711區',
      date: '115.12.01',
      permitNo: 'U151060173',
      dispatchNo: '第D301020479號',
      jobNo: '工 - 15 540344-1',
      address: '測試出圖預覽地址',
    });
    demo.drawElements = [
      makeEl('el_draft_only', 'draw_text', 0, 0, { customText: '繪圖區草稿不應出現在縮圖' }),
    ];

    const thumbSvg = buildProjectThumbnailSvg(demo, []);
    expect(thumbSvg).toContain('output-table-mask');
    expect(thumbSvg).toContain('測試出圖預覽地址');
    expect(thumbSvg).not.toContain('繪圖區草稿不應出現在縮圖');
  });

  it('computeAutoFitArtworkTransform 可計算合理置中縮放參數', () => {
    const els = [
      makeEl('el_1', 'pe_pipe_iso', 300, 200),
      makeEl('el_2', 'pe_ball_valve', 500, 400),
    ];
    const cfg = createDefaultOutputConfig({ templateId: 'frame_sinchung_std', paperSize: 'A4' });
    const fit = computeAutoFitArtworkTransform(els, cfg, { scaleCm: 1, scaleM: 1 }, []);
    expect(fit.artworkScale).toBeGreaterThanOrEqual(OUTPUT_MIN_SCALE);
    expect(fit.artworkScale).toBeLessThanOrEqual(1.6);
    expect(Number.isFinite(fit.artworkOffsetX)).toBe(true);
    expect(Number.isFinite(fit.artworkOffsetY)).toBe(true);
  });

  it('useEditorStore 三區切換時繪圖區與貼圖區物件獨立隔離，且貼圖區限制不可啟用繪圖工具', () => {
    const proj: SavedProject = {
      id: 'proj_test_v2',
      name: '三區測試案',
      status: 'PENDING',
      updatedAt: '2026-12-01T00:00:00Z',
      payload: {
        format: 'GISO_PROJECT',
        version: '4.0',
        canvasSize: 'INFINITE',
        scaleCm: 1,
        scaleM: 1,
        nextId: 1,
        nextGroupId: 1,
        elements: [],
        workspaceMode: 'DRAW',
        drawElements: [],
        stampElements: [],
        outputConfig: createDefaultOutputConfig(),
      },
    };

    useEditorStore.getState().loadProject(proj, []);
    expect(useEditorStore.getState().workspaceMode).toBe('DRAW');

    // 在繪圖區啟用直線工具並新增草稿物件
    useEditorStore.getState().setActiveTool('LINE');
    expect(useEditorStore.getState().activeTool).toBe('LINE');
    useEditorStore.getState().createAndAddElement('draw_rect', 0, 0, [], { w: 100, h: 60 });
    expect(useEditorStore.getState().elements).toHaveLength(1);

    // 切換至貼圖區：繪圖工具自動退回 SELECT，畫布為獨立貼圖層（空）
    useEditorStore.getState().setWorkspaceMode('STAMP');
    expect(useEditorStore.getState().workspaceMode).toBe('STAMP');
    expect(useEditorStore.getState().activeTool).toBe('SELECT');
    expect(useEditorStore.getState().elements).toHaveLength(0);

    // 貼圖區已取消左側繪圖列，工具固定維持 SELECT 供圖塊貼上與拖曳對位
    useEditorStore.getState().setActiveTool('RECT');
    expect(useEditorStore.getState().activeTool).toBe('SELECT');
    useEditorStore.getState().setActiveTool('PAN');
    expect(useEditorStore.getState().activeTool).toBe('SELECT');

    // 在貼圖區貼上圖塊
    useEditorStore.getState().createAndAddElement('pe_ball_valve', 50, 50);
    expect(useEditorStore.getState().elements).toHaveLength(1);

    // 切換至出圖區並驗證 buildPayload 完整保留兩區物件與表格設定
    useEditorStore.getState().setWorkspaceMode('OUTPUT');
    useEditorStore.getState().updateOutputFrameField('address', '西屯區新案場');
    const savedPayload = useEditorStore.getState().buildPayload();
    expect(savedPayload.drawElements).toHaveLength(1);
    expect(savedPayload.drawElements?.[0].defId).toBe('draw_rect');
    expect(savedPayload.stampElements).toHaveLength(1);
    expect(savedPayload.stampElements?.[0].defId).toBe('pe_ball_valve');
    expect(savedPayload.outputConfig?.frameData.address).toBe('西屯區新案場');
  });

  it('從專案總覽開啟既有案件時可強制預設進入出圖區（OUTPUT），且不遺失繪圖／貼圖資料並可正常切換工作區', () => {
    const proj: SavedProject = {
      id: 'proj_open_default_output',
      name: '預設進出圖區測試案',
      status: 'DONE',
      updatedAt: '2026-12-13T00:00:00Z',
      payload: {
        format: 'GISO_PROJECT',
        version: '4.0',
        canvasSize: 'INFINITE',
        scaleCm: 1,
        scaleM: 1,
        nextId: 3,
        nextGroupId: 1,
        elements: [makeEl('el_stamp', 'pe_ball_valve', 40, 40)],
        workspaceMode: 'DRAW',
        drawElements: [makeEl('el_draw', 'draw_rect', 0, 0, { w: 120, h: 80 })],
        stampElements: [makeEl('el_stamp', 'pe_ball_valve', 40, 40)],
        outputConfig: createDefaultOutputConfig(),
      },
    };

    useEditorStore.getState().loadProject(proj, [], 'OUTPUT');
    expect(useEditorStore.getState().workspaceMode).toBe('OUTPUT');
    expect(useEditorStore.getState().drawElements).toHaveLength(1);
    expect(useEditorStore.getState().stampElements).toHaveLength(1);

    // 手動切換至繪圖區與相片存留區皆應正常維持操作
    useEditorStore.getState().setWorkspaceMode('DRAW');
    expect(useEditorStore.getState().workspaceMode).toBe('DRAW');
    expect(useEditorStore.getState().elements[0]?.id).toBe('el_draw');

    useEditorStore.getState().setWorkspaceMode('PHOTOS');
    expect(useEditorStore.getState().workspaceMode).toBe('PHOTOS');
  });

  it('出圖區遮罩內雙指手勢：2 指外撥放大畫布、2 指往內縮小畫布，且焦點精準鎖定並正確判定遮罩邊界', () => {
    const clip = { x: -450, y: -620, width: 900, height: 960 };
    expect(isPointInClipRect({ x: 0, y: -100 }, clip)).toBe(true);
    expect(isPointInClipRect({ x: 0, y: 420 }, clip)).toBe(false);

    // clientToPaperPoint 將紙張中心對應到 (0, 0)、左上角對應到 (-w/2, -h/2)
    const paperRect = { left: 100, top: 50, width: 500, height: 700 };
    const center = clientToPaperPoint(350, 400, paperRect, 1000, 1400);
    expect(center.x).toBeCloseTo(0, 4);
    expect(center.y).toBeCloseTo(0, 4);
    const topLeft = clientToPaperPoint(100, 50, paperRect, 1000, 1400);
    expect(topLeft.x).toBeCloseTo(-500, 4);
    expect(topLeft.y).toBeCloseTo(-700, 4);

    // 2 指外撥（dist 100 -> 180）放大遮罩內畫布至 1.8 倍，且雙指焦點 (120, -80) 不偏移
    const zoomIn = computeOutputArtworkPinch(1, 20, -30, 120, -80, 100, 180, 120, -80);
    expect(zoomIn.artworkScale).toBeCloseTo(1.8, 3);
    // 起始焦點相對原偏移量為 (100, -50)，放大 1.8x 後應在 (120 - 180, -80 - (-90)) = (-60, 10)
    expect(zoomIn.artworkOffsetX).toBeCloseTo(-60, 1);
    expect(zoomIn.artworkOffsetY).toBeCloseTo(10, 1);

    // 2 指往內（dist 200 -> 100）縮小遮罩內畫布至一半，且同步跟隨雙指中點平移
    const zoomOut = computeOutputArtworkPinch(1.6, 40, 20, 100, 60, 200, 100, 130, 80);
    expect(zoomOut.artworkScale).toBeCloseTo(0.8, 3);
    // ratio = 0.5；nextOffset = (130 - 60*0.5, 80 - 40*0.5) = (100, 60)
    expect(zoomOut.artworkOffsetX).toBeCloseTo(100, 1);
    expect(zoomOut.artworkOffsetY).toBeCloseTo(60, 1);

    // 取消人為縮小下限：僅保留數值安全下限 OUTPUT_MIN_SCALE（0.001），上限維持 4
    expect(computeOutputArtworkPinch(0.2, 0, 0, 0, 0, 300, 10, 0, 0).artworkScale).toBeCloseTo(
      0.0067,
      4
    );
    expect(computeOutputArtworkPinch(0.01, 0, 0, 0, 0, 300, 10, 0, 0).artworkScale).toBe(
      OUTPUT_MIN_SCALE
    );
    expect(computeOutputArtworkPinch(2, 0, 0, 0, 0, 20, 400, 0, 0).artworkScale).toBe(4);
    expect(computeOutputViewWheelZoom(0.1, 0, 0, 0, 0, 0.5).viewZoom).toBeCloseTo(0.05, 4);

    // 遮罩啟用狀態下，滾輪以游標焦點放大／縮小遮罩內畫布
    const wheelIn = computeOutputArtworkWheelZoom(1, 0, 0, 100, -50, 1.1);
    expect(wheelIn.artworkScale).toBeCloseTo(1.1, 3);
    expect(wheelIn.artworkOffsetX).toBeCloseTo(-10, 1);
    expect(wheelIn.artworkOffsetY).toBeCloseTo(5, 1);

    const wheelOut = computeOutputArtworkWheelZoom(1, 0, 0, 100, -50, 0.9);
    expect(wheelOut.artworkScale).toBeCloseTo(0.9, 3);
    expect(wheelOut.artworkOffsetX).toBeCloseTo(10, 1);
    expect(wheelOut.artworkOffsetY).toBeCloseTo(-5, 1);

    // 整張紙張預覽縮放：依滑鼠相對容器中心位置 (pivotRelX, pivotRelY) 固定焦點
    const viewZoomIn = computeOutputViewWheelZoom(1, 0, 0, 200, -100, 1.1);
    expect(viewZoomIn.viewZoom).toBeCloseTo(1.1, 3);
    expect(viewZoomIn.viewPanX).toBeCloseTo(-20, 2);
    expect(viewZoomIn.viewPanY).toBeCloseTo(10, 2);

    const viewZoomOut = computeOutputViewWheelZoom(1.2, 60, -40, 180, 80, 0.9);
    expect(viewZoomOut.viewZoom).toBeCloseTo(1.08, 3);
    expect(viewZoomOut.viewPanX).toBeCloseTo(72, 2);
    expect(viewZoomOut.viewPanY).toBeCloseTo(-28, 2);

    // 抵達縮放上下限時平移量保持不動、不產生偏移漂移
    const clampedMax = computeOutputViewWheelZoom(2.6, 50, -30, 200, 100, 1.1);
    expect(clampedMax.viewZoom).toBe(2.6);
    expect(clampedMax.viewPanX).toBe(50);
    expect(clampedMax.viewPanY).toBe(-30);

    // 手指雙指縮放比照滑鼠點擊遮罩區啟用規則：
    // 僅點擊遮罩區啟用後縮放遮罩畫布，點擊遮罩外（未啟用）恢復縮放整張紙張
    expect(resolveOutputPinchTarget(true, 'artwork')).toBe('artwork');
    expect(resolveOutputPinchTarget(false, 'artwork')).toBe('view');
    expect(resolveOutputPinchTarget(true, 'view')).toBe('view');
    // 已鎖住遮罩時，即使遮罩曾啟用且為移動作品模式，雙指縮放一律操作整張預覽紙張
    expect(resolveOutputPinchTarget(true, 'artwork', true)).toBe('view');
    expect(resolveOutputPinchTarget(false, 'artwork', true)).toBe('view');
    expect(resolveOutputPinchTarget(true, 'view', true)).toBe('view');
  });

  it('左上角地圖相片小遮罩：A4 為 10×10cm、A3 為 15×15cm，僅接受 PNG/JPEG 並完整匯出至 SVG', () => {
    const a4Cfg = createDefaultOutputConfig({ templateId: 'frame_sinchung_std', paperSize: 'A4' });
    const a4Main = getTableMaskClipRect(a4Cfg);
    const a4Map = getMapInsetMaskClipRect(a4Cfg);
    expect(getMapInsetMaskSizeCm('A4')).toBe(10);
    expect(a4Map.x).toBe(a4Main.x);
    expect(a4Map.y).toBe(a4Main.y);
    expect(a4Map.width).toBe(Math.round(10 * PX_PER_CM));
    expect(a4Map.height).toBe(Math.round(10 * PX_PER_CM));

    const a3Cfg = createDefaultOutputConfig({
      templateId: 'frame_sinchung_a3',
      paperSize: 'A3_LANDSCAPE',
    });
    const a3Main = getTableMaskClipRect(a3Cfg);
    const a3Map = getMapInsetMaskClipRect(a3Cfg);
    expect(getMapInsetMaskSizeCm('A3_LANDSCAPE')).toBe(15);
    expect(a3Map.x).toBe(a3Main.x);
    expect(a3Map.y).toBe(a3Main.y);
    expect(a3Map.width).toBe(Math.round(15 * PX_PER_CM));
    expect(a3Map.height).toBe(Math.round(15 * PX_PER_CM));

    // 僅允許 PNG 與 JPEG 格式
    expect(isAllowedMapImageFile({ name: 'map.png', type: 'image/png' })).toBe(true);
    expect(isAllowedMapImageFile({ name: 'site.jpg', type: 'image/jpeg' })).toBe(true);
    expect(isAllowedMapImageFile({ name: 'SITE.JPEG', type: '' })).toBe(true);
    expect(isAllowedMapImageFile({ name: 'anim.gif', type: 'image/gif' })).toBe(false);
    expect(isAllowedMapImageFile({ name: 'photo.webp', type: 'image/webp' })).toBe(false);
    expect(isAllowedMapImageFile({ name: 'vector.svg', type: 'image/svg+xml' })).toBe(false);
    expect(isAllowedMapImageFile({ name: 'ios.heic', type: 'image/heic' })).toBe(false);

    // 匯入地圖相片後，出圖 SVG 與縮圖皆包含裁切後的地圖圖層
    const payloadWithMap: ProjectPayload = {
      format: 'GISO_PROJECT',
      version: '4.0',
      canvasSize: 'INFINITE',
      scaleCm: 1,
      scaleM: 1,
      nextId: 1,
      nextGroupId: 1,
      elements: [],
      drawElements: [],
      stampElements: [],
      outputConfig: createDefaultOutputConfig({
        paperSize: 'A4',
        mapPhoto: {
          dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          naturalWidth: 800,
          naturalHeight: 600,
          fileName: 'site_map.png',
          offsetX: 12,
          offsetY: -8,
          scale: 1.2,
        },
      }),
    };
    const composed = buildOutputCompositionSvg(payloadWithMap, [], { clipId: 'test_map_clip' });
    expect(composed.svg).toContain('id="test_map_clip_map"');
    expect(composed.svg).toContain('id="output-map-inset"');
    expect(composed.svg).toContain('data:image/png;base64,iVBORw0KGgo=');

    // 隱藏小遮罩時，出圖 SVG 不輸出地圖圖層（但保留資料方便再次顯示）
    const hiddenPayload: ProjectPayload = {
      ...payloadWithMap,
      outputConfig: {
        ...payloadWithMap.outputConfig!,
        showMapMask: false,
      },
    };
    const hiddenComposed = buildOutputCompositionSvg(hiddenPayload, [], { clipId: 'test_map_hide' });
    expect(hiddenComposed.svg).not.toContain('id="output-map-inset"');
  });

  it('支援四種紙張規格（A4直/橫、A3直/橫）與對應小遮罩尺寸、@page 規則', () => {
    expect(normalizeOutputPaperSize('A4')).toBe('A4');
    expect(normalizeOutputPaperSize('A4_LANDSCAPE')).toBe('A4_LANDSCAPE');
    expect(normalizeOutputPaperSize('A3')).toBe('A3');
    expect(normalizeOutputPaperSize('A3_LANDSCAPE')).toBe('A3_LANDSCAPE');
    expect(normalizeOutputPaperSize('UNKNOWN')).toBe('A4');

    expect(OUTPUT_PAPER_SIZES.A4.mmWidth).toBe(210);
    expect(OUTPUT_PAPER_SIZES.A4.mmHeight).toBe(297);
    expect(OUTPUT_PAPER_SIZES.A4.pageCssRule).toBe('A4 portrait');

    expect(OUTPUT_PAPER_SIZES.A4_LANDSCAPE.mmWidth).toBe(297);
    expect(OUTPUT_PAPER_SIZES.A4_LANDSCAPE.mmHeight).toBe(210);
    expect(OUTPUT_PAPER_SIZES.A4_LANDSCAPE.pageCssRule).toBe('A4 landscape');

    expect(OUTPUT_PAPER_SIZES.A3.mmWidth).toBe(297);
    expect(OUTPUT_PAPER_SIZES.A3.mmHeight).toBe(420);
    expect(OUTPUT_PAPER_SIZES.A3.pageCssRule).toBe('A3 portrait');

    expect(OUTPUT_PAPER_SIZES.A3_LANDSCAPE.mmWidth).toBe(420);
    expect(OUTPUT_PAPER_SIZES.A3_LANDSCAPE.mmHeight).toBe(297);
    expect(OUTPUT_PAPER_SIZES.A3_LANDSCAPE.pageCssRule).toBe('A3 landscape');

    expect(getMapInsetMaskSizeCm('A4')).toBe(10);
    expect(getMapInsetMaskSizeCm('A4_LANDSCAPE')).toBe(10);
    expect(getMapInsetMaskSizeCm('A3')).toBe(15);
    expect(getMapInsetMaskSizeCm('A3_LANDSCAPE')).toBe(15);
  });

  it('大小遮罩與動態欄位支援拖移與 8 向縮放，且限制在紙張範圍與最小尺寸內', () => {
    const paper = OUTPUT_PAPER_SIZES.A4_LANDSCAPE;
    const orig = { x: -200, y: -150, width: 400, height: 300 };

    // 整體平移並限制不可超出紙張右邊界
    const moved = computeResizedMaskRect(orig, 'move', 9999, 20, paper, 60, 40);
    expect(moved.x + moved.width).toBeLessThanOrEqual(paper.width / 2);
    expect(moved.width).toBe(400);
    expect(moved.y).toBe(-130);

    // 東南角拉大與縮小至最小尺寸
    const expanded = computeResizedMaskRect(orig, 'se', 50, 40, paper, 60, 40);
    expect(expanded.width).toBe(450);
    expect(expanded.height).toBe(340);

    const shrunk = computeResizedMaskRect(orig, 'se', -500, -500, paper, 60, 40);
    expect(shrunk.width).toBe(60);
    expect(shrunk.height).toBe(40);

    // 西北角拉動不超出最小尺寸，且右／下邊界保持固定
    const nwResized = computeResizedMaskRect(orig, 'nw', 80, 60, paper, 60, 40);
    expect(nwResized.x).toBe(-120);
    expect(nwResized.y).toBe(-90);
    expect(nwResized.x + nwResized.width).toBe(orig.x + orig.width);
    expect(nwResized.y + nwResized.height).toBe(orig.y + orig.height);
  });

  it('每張圖表皆可保存專屬版型（紙張、大小遮罩、動態欄位），切換表格各自保留輸入資料並正確輸出至 SVG', () => {
    const tableA: CustomBlockRecord = {
      id: 'tbl_custom_a',
      name: '施工峻工表A',
      category: 'FRAME_BLOCK',
      svgTemplate: '<g><rect x="-300" y="-420" width="600" height="840" fill="none" stroke="#0f172a" /></g>',
      customBounds: { width: 600, height: 840 },
      createdAt: '2026-12-20T00:00:00Z',
    };
    const tableB: CustomBlockRecord = {
      id: 'tbl_custom_b',
      name: '變更設計表B',
      category: 'FRAME_BLOCK',
      svgTemplate: '<g><rect x="-420" y="-280" width="840" height="560" fill="none" stroke="#0f172a" /></g>',
      customBounds: { width: 840, height: 560 },
      createdAt: '2026-12-20T00:00:00Z',
    };

    const prevCustomBlocks = useLibraryStore.getState().customBlocks;
    useLibraryStore.setState({ customBlocks: [tableA, tableB] });

    try {
      const proj: SavedProject = {
        id: 'proj_dyn_output_test',
        name: '動態出圖測試',
        status: 'PENDING',
        updatedAt: '2026-12-20T00:00:00Z',
        payload: {
          format: 'GISO_PROJECT',
          version: '4.0',
          canvasSize: 'INFINITE',
          scaleCm: 1,
          scaleM: 2,
          nextId: 1,
          nextGroupId: 1,
          elements: [],
          workspaceMode: 'OUTPUT',
          drawElements: [],
          stampElements: [],
          outputConfig: createDefaultOutputConfig({
            frameData: {
              zone: '711區',
              date: '115.12.20',
              permitNo: 'U151001',
              dispatchNo: 'D301002',
              jobNo: '工-100',
              address: '台中市北屯區松竹路99號',
              contractor: '測試承包商',
              note: '',
            },
          }),
        },
      };

      useEditorStore.getState().loadProject(proj, [tableA, tableB], 'OUTPUT');
      useEditorStore.getState().selectOutputTemplate('tbl_custom_a', [tableA, tableB]);

      // 為表格 A 配置 A3 直式、自訂大/小遮罩與兩個動態輸入框（一自由文字、一綁定工程地址）
      const fieldFree = {
        ...createDefaultDynamicField(0, OUTPUT_PAPER_SIZES.A3),
        id: 'dyn_a_free',
        label: '備註欄',
        x: -220,
        y: 300,
        width: 240,
        height: 40,
        binding: 'none' as const,
      };
      const fieldAddr = {
        ...createDefaultDynamicField(1, OUTPUT_PAPER_SIZES.A3),
        id: 'dyn_a_addr',
        label: '工程地址',
        x: 40,
        y: 300,
        width: 260,
        height: 40,
        binding: 'address' as const,
      };

      useEditorStore.getState().updateOutputConfig({
        paperSize: 'A3',
        mainMaskRect: { x: -450, y: -620, width: 900, height: 860 },
        mapMaskRect: { x: -420, y: -590, width: 320, height: 280 },
        showMapMask: true,
        tableScale: 1.05,
        tableOffsetX: 10,
        tableOffsetY: -6,
      });
      useEditorStore.getState().upsertOutputDynamicField(fieldFree);
      useEditorStore.getState().upsertOutputDynamicField(fieldAddr);

      // 儲存表格 A 的版型至圖塊庫
      const snapA = buildTableLayoutSnapshotFromConfig(
        useEditorStore.getState().outputConfig,
        useLibraryStore.getState().customBlocks
      );
      expect(useLibraryStore.getState().updateCustomBlockOutputLayout('tbl_custom_a', snapA)).toBe(true);

      // 在表格 A 填寫自由文字，且驗證綁定欄位自動帶出地址、覆寫與還原
      useEditorStore.getState().setOutputDynamicFieldValue('dyn_a_free', '本案採明挖施工');
      const autoAddr = resolveDynamicFieldDisplayValue(
        fieldAddr,
        useEditorStore.getState().outputConfig,
        { scaleCm: 1, scaleM: 2 }
      );
      expect(autoAddr.text).toBe('台中市北屯區松竹路99號');
      expect(autoAddr.isManual).toBe(false);

      useEditorStore.getState().setOutputDynamicFieldValue('dyn_a_addr', '臨時改寫地址');
      const linkedAddr = resolveDynamicFieldDisplayValue(
        fieldAddr,
        useEditorStore.getState().outputConfig,
        { scaleCm: 1, scaleM: 2 }
      );
      expect(linkedAddr.text).toBe('臨時改寫地址');
      expect(linkedAddr.isManual).toBe(false);
      expect(useEditorStore.getState().caseInfo.projectLocation).toBe('臨時改寫地址');

      useEditorStore.getState().updateCaseInfo({
        ...useEditorStore.getState().caseInfo,
        projectLocation: '台中市北屯區松竹路99號',
      });
      expect(
        resolveDynamicFieldDisplayValue(fieldAddr, useEditorStore.getState().outputConfig, {
          scaleCm: 1,
          scaleM: 2,
        }).text
      ).toBe('台中市北屯區松竹路99號');

      // 切換至表格 B 填寫專屬動態欄位，再切回表格 A，驗證版型與各自填入資料皆完整保留
      const latestBlocks = useLibraryStore.getState().customBlocks;
      useEditorStore.getState().selectOutputTemplate('tbl_custom_b', latestBlocks);
      useEditorStore.getState().updateOutputConfig({ paperSize: 'A4_LANDSCAPE' });
      const fieldB = {
        ...createDefaultDynamicField(0, OUTPUT_PAPER_SIZES.A4_LANDSCAPE),
        id: 'dyn_b_scale',
        label: '比例尺',
        binding: 'scale' as const,
      };
      useEditorStore.getState().upsertOutputDynamicField(fieldB);
      expect(
        resolveDynamicFieldDisplayValue(fieldB, useEditorStore.getState().outputConfig, {
          scaleCm: 1,
          scaleM: 2,
        }).text
      ).toBe('1 : 200');

      useEditorStore.getState().selectOutputTemplate('tbl_custom_a', latestBlocks);
      const restoredCfg = useEditorStore.getState().outputConfig;
      expect(restoredCfg.paperSize).toBe('A3');
      expect(restoredCfg.mainMaskRect).toEqual({ x: -450, y: -620, width: 900, height: 860 });
      expect(restoredCfg.mapMaskRect).toEqual({ x: -420, y: -590, width: 320, height: 280 });
      expect(restoredCfg.dynamicFields?.map((f) => f.id)).toEqual(['dyn_a_free', 'dyn_a_addr']);
      expect(restoredCfg.dynamicValuesByTemplate?.tbl_custom_a?.dyn_a_free).toBe('本案採明挖施工');

      // 驗證完整 SVG 輸出包含自訂大小遮罩裁切與動態文字內容
      const composed = buildOutputCompositionSvg(useEditorStore.getState().buildPayload(), latestBlocks, {
        clipId: 'test_dyn_clip',
      });
      expect(composed.svg).toContain('id="output-dynamic-fields"');
      expect(composed.svg).toContain('本案採明挖施工');
      expect(composed.svg).toContain('台中市北屯區松竹路99號');
      expect(composed.svg).toContain('x="-450.00" y="-620.00" width="900.00" height="860.00"');
      expect(composed.svg).toContain('x="-420.00" y="-590.00" width="320.00" height="280.00"');
    } finally {
      useLibraryStore.setState({ customBlocks: prevCustomBlocks });
    }
  });

  it('出圖區動態文字框支援手動換行與依寬度自動折行（SVG 輸出多行 tspan 不裁切）', () => {
    expect(wrapTextLinesToWidth('第一行\n\n第三行', 200, 12)).toEqual(['第一行', '', '第三行']);
    // 10 個全形字 @ 12px = 120px，上限 60px -> 自動拆為兩行各 5 字
    expect(wrapTextLinesToWidth('一二三四五六七八九十', 60, 12)).toEqual([
      '一二三四五',
      '六七八九十',
    ]);

    const cfg = createDefaultOutputConfig({
      templateId: '__blank__',
      dynamicFields: [
        {
          id: 'dyn_note_wrap',
          label: '備註',
          x: 100,
          y: -200,
          width: 72, // availWidth = 64px, 約 5 個全形字/行
          height: 60,
          fontSize: 12,
          binding: 'none',
        },
      ],
      dynamicValuesByTemplate: {
        __blank__: {
          dyn_note_wrap: '整壓器由內管安裝\n12345678901234567890',
        },
      },
    });
    const svg = renderOutputDynamicFieldsSvg(cfg, { scaleCm: 1, scaleM: 1 });
    expect(svg).toContain('<tspan');
    expect(svg).toContain('整壓器由內');
    expect(svg).toContain('管安裝');
    expect(svg).toContain('123456789');
  });
});

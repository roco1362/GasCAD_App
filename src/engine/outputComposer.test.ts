import { describe, expect, it } from 'vitest';
import { PX_PER_CM } from '../constants/canvas';
import { createDemoProjectPayload } from '../data/demoProjects';
import { useEditorStore } from '../store/useEditorStore';
import type { CustomBlockRecord } from '../types/block';
import type { CanvasElement } from '../types/element';
import type { ProjectPayload, SavedProject } from '../types/project';
import { isAllowedMapImageFile } from '../utils/mapImageImport';
import {
  buildOutputCompositionSvg,
  clientToPaperPoint,
  computeAutoFitArtworkTransform,
  computeOutputArtworkPinch,
  computeOutputArtworkWheelZoom,
  computeOutputViewWheelZoom,
  createDefaultOutputConfig,
  getAvailableOutputTemplates,
  getMapInsetMaskClipRect,
  getMapInsetMaskSizeCm,
  getTableMaskClipRect,
  isPointInClipRect,
  resolveOutputPinchTarget,
  resolveProjectLayers,
} from './outputComposer';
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

  it('出圖區支援內建表格遮罩與繪圖區自訂表格遮罩，且裁切視窗獨立計算', () => {
    const customTable: CustomBlockRecord = {
      id: 'custom_tbl_1',
      name: '自訂A4施工表',
      category: 'FRAME_BLOCK',
      svgTemplate: '<g><rect x="-200" y="-280" width="400" height="560" fill="none" stroke="#0f172a" /></g>',
      customBounds: { width: 400, height: 560 },
      createdAt: '2026-12-01T00:00:00Z',
    };

    const templates = getAvailableOutputTemplates([customTable]);
    expect(templates.some((t) => t.id === 'frame_sinchung_std')).toBe(true);
    expect(templates.some((t) => t.id === 'frame_sinchung_bom')).toBe(true);
    expect(templates.some((t) => t.id === 'custom_tbl_1')).toBe(true);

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
    expect(fit.artworkScale).toBeGreaterThanOrEqual(0.25);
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

    // 縮放比例安全限制在 [0.15, 4]
    expect(computeOutputArtworkPinch(0.2, 0, 0, 0, 0, 300, 10, 0, 0).artworkScale).toBe(0.15);
    expect(computeOutputArtworkPinch(2, 0, 0, 0, 0, 20, 400, 0, 0).artworkScale).toBe(4);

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
});

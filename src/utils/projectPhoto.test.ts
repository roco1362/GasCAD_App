import { beforeEach, describe, expect, it } from 'vitest';
import { WORKSPACE_MODE_MAP, WORKSPACE_MODES } from '../constants/canvas';
import { DEFAULT_FAVORITE_BLOCK_IDS, LIBRARY_CATEGORIES } from '../constants/categories';
import { BUILTIN_BLOCK_DEFS, getDefById } from '../data/blocks';
import { createBlankProjectPayload } from '../data/demoProjects';
import { useEditorStore } from '../store/useEditorStore';
import { useProjectStore } from '../store/useProjectStore';
import type { ProjectPayload, ProjectPhotoItem, SavedProject } from '../types/project';
import {
  buildA4PhotoReportHtml,
  buildSinglePhotoExportBlob,
  buildSinglePhotoExportFilename,
  clampGalleryColumns,
  clampPhotosPerPage,
  composePhotoLocationText,
  computeA4PhotoGridLayout,
  computeNextPinchColumns,
  computeScaledDimensions,
  estimateDataUrlBytes,
  formatCaseLabel,
  formatPhotoDateTime,
  normalizeProjectPhotos,
  parseExifDateTimeFromJpeg,
  PHOTO_MAX_LONGEST_EDGE,
  PHOTO_TARGET_MAX_BYTES,
  resolvePhotoTakenAt,
  sortPhotosNewestFirst,
} from './projectPhoto';

/** 建構最小合法 JPEG APP1 EXIF 緩衝區（含 DateTimeOriginal 0x9003）供 EXIF 解析測試 */
function buildSyntheticJpegWithExifDate(exifDateStr: string): ArrayBuffer {
  const ascii = `${exifDateStr}\0`;
  const bytes: number[] = [];
  const pushU16BE = (v: number) => bytes.push((v >> 8) & 0xff, v & 0xff);
  const pushU16LE = (v: number) => bytes.push(v & 0xff, (v >> 8) & 0xff);
  const pushU32LE = (v: number) =>
    bytes.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff);

  // JPEG SOI + APP1 marker
  pushU16BE(0xffd8);
  pushU16BE(0xffe1);

  const lenPos = bytes.length;
  pushU16BE(0); // placeholder for APP1 length

  // "Exif\0\0"
  bytes.push(0x45, 0x78, 0x69, 0x66, 0x00, 0x00);

  // TIFF Header (Little Endian 'II', 0x002A, IFD0 offset = 8)
  const tiffStart = bytes.length;
  bytes.push(0x49, 0x49);
  pushU16LE(0x002a);
  pushU32LE(8);

  // IFD0: 1 entry (ExifIFD pointer 0x8769 -> offset 26)
  // 8 (header) + 2 (count) + 12 (entry) + 4 (next IFD) = 26
  const exifIfdOffset = 26;
  pushU16LE(1);
  pushU16LE(0x8769); // ExifIFD
  pushU16LE(4); // LONG
  pushU32LE(1);
  pushU32LE(exifIfdOffset);
  pushU32LE(0); // next IFD

  // ExifIFD at offset 26: 1 entry (DateTimeOriginal 0x9003 -> ASCII value at offset 44)
  // 26 + 2 + 12 + 4 = 44
  const dateStrOffset = 44;
  pushU16LE(1);
  pushU16LE(0x9003); // DateTimeOriginal
  pushU16LE(2); // ASCII
  pushU32LE(ascii.length);
  pushU32LE(dateStrOffset);
  pushU32LE(0);

  // ASCII string at offset 44
  for (let i = 0; i < ascii.length; i += 1) {
    bytes.push(ascii.charCodeAt(i));
  }

  // Patch APP1 segment length (includes length field itself)
  const segLen = bytes.length - lenPos;
  bytes[lenPos] = (segLen >> 8) & 0xff;
  bytes[lenPos + 1] = segLen & 0xff;

  // JPEG EOI
  pushU16BE(0xffd9);

  // Sanity check TIFF start
  expect(tiffStart).toBeGreaterThan(0);
  return new Uint8Array(bytes).buffer;
}

function makeSamplePhoto(overrides: Partial<ProjectPhotoItem> = {}): ProjectPhotoItem {
  const sampleBase64 = btoa('sample-jpeg-binary-data-1234567890');
  const dataUrl = `data:image/jpeg;base64,${sampleBase64}`;
  return {
    id: 'photo_test_1',
    dataUrl,
    width: 1200,
    height: 900,
    sizeBytes: estimateDataUrlBytes(dataUrl),
    fileName: 'IMG_0001.JPG',
    takenAt: '2026-12-10T02:30:00.000Z',
    addedAt: '2026-12-10T03:00:00.000Z',
    note: 'PE Ø25 接管點埋深 1.2m',
    ...overrides,
  };
}

describe('四大工作區與相片存留區整合驗證', () => {
  beforeEach(() => {
    const payload = createBlankProjectPayload();
    useEditorStore.getState().loadProject({
      id: 'proj_test_photo',
      name: '15 540344-1 崇德路一段',
      status: 'PENDING',
      updatedAt: '2026-12-10T00:00:00.000Z',
      payload,
    });
  });

  it('應並列提供完整 4 個工作區（繪圖區、貼圖區、出圖區、相片存留區）', () => {
    expect(WORKSPACE_MODES).toHaveLength(4);
    expect(WORKSPACE_MODES.map((m) => m.id)).toEqual(['DRAW', 'STAMP', 'OUTPUT', 'PHOTOS']);
    expect(WORKSPACE_MODES.map((m) => m.label)).toEqual([
      '繪圖區',
      '貼圖區',
      '出圖區',
      '相片存留區',
    ]);
    expect(WORKSPACE_MODE_MAP.PHOTOS.label).toBe('相片存留區');
  });

  it('在 4 個工作區間任意切換，應完整保留繪圖區、貼圖區、出圖區與相片資料', () => {
    const store = useEditorStore.getState();

    // 在繪圖區新增 1 個元素
    store.setWorkspaceMode('DRAW');
    store.createAndAddElement('draw_line', 0, 0, []);
    expect(useEditorStore.getState().elements).toHaveLength(1);

    // 切至貼圖區新增 1 個圖塊
    useEditorStore.getState().setWorkspaceMode('STAMP');
    useEditorStore.getState().createAndAddElement('pe_ball_valve', 50, 50, []);
    expect(useEditorStore.getState().elements).toHaveLength(1);

    // 切至相片存留區新增 2 張相片與編輯備註
    useEditorStore.getState().setWorkspaceMode('PHOTOS');
    expect(useEditorStore.getState().workspaceMode).toBe('PHOTOS');

    const p1 = makeSamplePhoto({ id: 'p1', note: '開挖前' });
    const p2 = makeSamplePhoto({ id: 'p2', note: '回填後' });
    useEditorStore.getState().addPhotos([p1, p2]);
    useEditorStore.getState().updatePhotoNote('p1', '開挖前確認管位');

    // 切至出圖區再切回繪圖區與貼圖區
    useEditorStore.getState().setWorkspaceMode('OUTPUT');
    expect(useEditorStore.getState().workspaceMode).toBe('OUTPUT');

    useEditorStore.getState().setWorkspaceMode('DRAW');
    expect(useEditorStore.getState().elements).toHaveLength(1);

    useEditorStore.getState().setWorkspaceMode('STAMP');
    expect(useEditorStore.getState().elements).toHaveLength(1);

    // 檢查 buildPayload 同時完整保存四區資料
    const built = useEditorStore.getState().buildPayload();
    expect(built.drawElements).toHaveLength(1);
    expect(built.stampElements).toHaveLength(1);
    expect(built.photos).toHaveLength(2);
    expect(built.photos?.[0].note).toBe('開挖前確認管位');

    // 刪除單張相片
    useEditorStore.getState().deletePhoto('p1');
    expect(useEditorStore.getState().photos.map((p) => p.id)).toEqual(['p2']);
  });

  it('舊版 .giso 專案檔（不含 photos 欄位）可正常載入，相片預設為空陣列', () => {
    const legacyPayload: ProjectPayload = {
      format: 'GISO_PROJECT',
      version: '4.0',
      canvasSize: 'A4',
      scaleCm: 1,
      scaleM: 1,
      nextId: 2,
      nextGroupId: 1,
      elements: [],
      drawElements: [],
      stampElements: [],
    };
    expect('photos' in legacyPayload).toBe(false);

    const legacyProject: SavedProject = {
      id: 'proj_legacy',
      name: '舊版專案',
      status: 'DONE',
      updatedAt: '2025-05-01T00:00:00.000Z',
      payload: legacyPayload,
    };

    useEditorStore.getState().loadProject(legacyProject);
    expect(useEditorStore.getState().photos).toEqual([]);
    expect(useEditorStore.getState().projectName).toBe('舊版專案');
  });

  it('.giso 匯入匯出應完整保留相片與備註', async () => {
    const photo = makeSamplePhoto({ id: 'photo_roundtrip', note: '閥箱施工完成' });
    useEditorStore.getState().addPhotos([photo]);
    useEditorStore.getState().setWorkspaceMode('PHOTOS');

    const exportedJson = JSON.stringify({
      ...useEditorStore.getState().buildPayload(),
      name: '含相片專案',
      status: 'PENDING',
    });

    const mockFile = {
      name: '含相片專案.giso',
      lastModified: Date.now(),
      text: async () => exportedJson,
    } as unknown as File;

    const importedCount = await useProjectStore.getState().importGisoFiles([mockFile], null);
    expect(importedCount).toBe(1);

    const importedProject = useProjectStore
      .getState()
      .projects.find((p) => p.name === '含相片專案');
    expect(importedProject).toBeDefined();
    expect(importedProject?.payload.photos).toHaveLength(1);
    expect(importedProject?.payload.photos?.[0].note).toBe('閥箱施工完成');

    useEditorStore.getState().loadProject(importedProject!);
    expect(useEditorStore.getState().workspaceMode).toBe('PHOTOS');
    expect(useEditorStore.getState().photos).toHaveLength(1);
    expect(useEditorStore.getState().photos[0].note).toBe('閥箱施工完成');
  });
});

describe('相片工具函式（縮放規格、EXIF 時間解析、案件標籤與無浮水印匯出）', () => {
  it('壓縮預設上限為最長邊 1200px 與目標 360KB，且等比縮放正確', () => {
    expect(PHOTO_MAX_LONGEST_EDGE).toBe(1200);
    expect(PHOTO_TARGET_MAX_BYTES).toBe(360 * 1024);

    expect(computeScaledDimensions(4000, 3000)).toEqual({ width: 1200, height: 900 });
    expect(computeScaledDimensions(2400, 3600)).toEqual({ width: 800, height: 1200 });
    expect(computeScaledDimensions(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('可正確解析 JPEG EXIF DateTimeOriginal，無 EXIF 時退回檔案修改時間', () => {
    const buf = buildSyntheticJpegWithExifDate('2026:11:28 14:35:22');
    const parsedIso = parseExifDateTimeFromJpeg(buf);
    expect(parsedIso).not.toBeNull();
    expect(formatPhotoDateTime(parsedIso!)).toBe('2026/11/28 14:35:22');

    const fileTs = new Date(2026, 9, 15, 8, 20, 0).getTime();
    const fallbackIso = resolvePhotoTakenAt({ lastModified: fileTs }, new ArrayBuffer(8));
    expect(formatPhotoDateTime(fallbackIso)).toBe('2026/10/15 08:20:00');
  });

  it('案件名稱標籤會自動組合專案檔名與工作單號且不重複', () => {
    expect(formatCaseLabel('15 540344-1 崇德路', '工 - 15 540344-1')).toBe(
      '15 540344-1 崇德路 · 工 - 15 540344-1'
    );
    expect(formatCaseLabel('15 540344-1 崇德路', '')).toBe('15 540344-1 崇德路');
    expect(formatCaseLabel('工 - 15 540344-1 崇德路', '工 - 15 540344-1')).toBe(
      '工 - 15 540344-1 崇德路'
    );
  });

  it('單張匯出直接產出乾淨 JPEG Blob（不使用浮水印）與合法檔名', () => {
    const photo = makeSamplePhoto();
    const blob = buildSinglePhotoExportBlob(photo);
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBe(photo.sizeBytes);

    const filename = buildSinglePhotoExportFilename('15/540344:崇德路', photo);
    expect(filename).toMatch(/^15_540344_崇德路_\d{8}_\d{6}\.jpg$/);
  });

  it('最新拍攝置頂（由新到舊）與雙指捏放 1～4 欄縮放計算正確', () => {
    useEditorStore.getState().clearPhotos();
    const older = makeSamplePhoto({ id: 'old', takenAt: '2026-12-01T08:00:00.000Z' });
    const mid = makeSamplePhoto({ id: 'mid', takenAt: '2026-12-05T10:00:00.000Z' });
    const newest = makeSamplePhoto({ id: 'new', takenAt: '2026-12-12T15:30:00.000Z' });

    useEditorStore.getState().addPhotos([older, newest, mid]);
    expect(useEditorStore.getState().photos.map((p) => p.id)).toEqual(['new', 'mid', 'old']);

    // 手動拖曳改變順序後，可一鍵切回最新拍攝優先
    useEditorStore.getState().reorderPhotos(2, 0);
    expect(useEditorStore.getState().photos[0].id).toBe('old');
    useEditorStore.getState().sortPhotosNewestFirst();
    expect(useEditorStore.getState().photos.map((p) => p.id)).toEqual(['new', 'mid', 'old']);

    // 雙指捏放欄數控制（預設 3 欄，範圍 1～4）
    expect(clampGalleryColumns(0)).toBe(1);
    expect(clampGalleryColumns(9)).toBe(4);
    expect(computeNextPinchColumns(3, 1.3)).toBe(2); // 張開放大縮圖（欄數減少）
    expect(computeNextPinchColumns(1, 1.3)).toBe(1);
    expect(computeNextPinchColumns(3, 0.75)).toBe(4); // 捏合縮小縮圖（欄數增加）
    expect(computeNextPinchColumns(4, 0.75)).toBe(4);
    expect(computeNextPinchColumns(3, 1.05)).toBe(3); // 閾值內不誤觸

    expect(sortPhotosNewestFirst([older, mid, newest]).map((p) => p.id)).toEqual([
      'new',
      'mid',
      'old',
    ]);
  });

  it('reorderPhotos 與 updatePhotoLocation 可正確調整照片順序與地點備註', () => {
    useEditorStore.getState().clearPhotos();
    const p1 = makeSamplePhoto({ id: 'p1', jobNo: '工-001', location: '崇德路' });
    const p2 = makeSamplePhoto({ id: 'p2', jobNo: '工-001', location: '崇德路' });
    const p3 = makeSamplePhoto({ id: 'p3', jobNo: '工-001', location: '崇德路' });

    useEditorStore.getState().addPhotos([p1, p2, p3]);
    useEditorStore.getState().reorderPhotos(2, 0);
    expect(useEditorStore.getState().photos.map((p) => p.id)).toEqual(['p3', 'p1', 'p2']);

    useEditorStore.getState().updatePhotoLocation('p3', '崇德路一段503巷');
    expect(useEditorStore.getState().photos[0].location).toBe('崇德路一段503巷');
  });

  it('A4 施工相片紀錄表（1～16 張／頁）動態排版不溢出 A4 邊界且保留圖塊不變形', () => {
    expect(clampPhotosPerPage(0)).toBe(1);
    expect(clampPhotosPerPage(99)).toBe(16);

    for (let n = 1; n <= 16; n += 1) {
      const layout = computeA4PhotoGridLayout(n);
      expect(layout.perPage).toBe(n);
      expect(layout.cols * layout.rows).toBeGreaterThanOrEqual(n);
      expect(layout.cellWidthMm).toBeGreaterThan(20);
      expect(layout.cellHeightMm).toBeGreaterThan(20);

      const usedW = layout.cols * layout.cellWidthMm + (layout.cols - 1) * layout.gapXMm;
      const usedH = layout.rows * layout.cellHeightMm + (layout.rows - 1) * layout.gapYMm;
      expect(usedW).toBeLessThanOrEqual(layout.gridWidthMm + 0.1);
      expect(usedH).toBeLessThanOrEqual(layout.gridHeightMm + 0.1);
    }

    expect(composePhotoLocationText('崇德路一段', '24.16210, 120.68420')).toBe(
      '崇德路一段 (24.16210, 120.68420)'
    );

    const samplePhotos = [1, 2, 3, 4, 5].map((idx) =>
      makeSamplePhoto({ id: `r_${idx}`, note: `施工節點 ${idx}` })
    );
    const html = buildA4PhotoReportHtml(samplePhotos, {
      projectName: '測試專案',
      jobNo: '工 - 15 540344-1',
      address: '台中市北屯區崇德路一段503巷45號',
      perPage: 4,
    });
    expect(html).toContain('@page { size: A4 portrait; margin: 0; }');
    expect(html).toContain('object-fit: contain');
    expect(html).toContain('工 - 15 540344-1');
    expect(html).toContain('台中市北屯區崇德路一段503巷45號');
    expect(html).toContain('第 1 / 2 頁');
    expect(html).toContain('第 2 / 2 頁');
  });

  it('normalizeProjectPhotos 會過濾損壞項目並補齊預設欄位', () => {
    expect(normalizeProjectPhotos(undefined)).toEqual([]);
    expect(normalizeProjectPhotos(null)).toEqual([]);
    const list = normalizeProjectPhotos([
      { dataUrl: 'invalid' },
      { dataUrl: 'data:image/jpeg;base64,AAAA', fileName: 'ok.jpg' },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].fileName).toBe('ok.jpg');
    expect(list[0].sizeBytes).toBeGreaterThan(0);
  });
});

describe('硬性限制防護：既有圖塊庫分類與內建圖塊完全保留未刪除', () => {
  it('既有 7 大圖塊庫分類（☆常用、PE管、GIP管、CIP管、整壓器、GPS、圖表）全部保留', () => {
    expect(LIBRARY_CATEGORIES.map((c) => c.id)).toEqual([
      'FAVORITES',
      'PE',
      'GIP',
      'CIP',
      'REGULATOR',
      'GPS',
      'FRAME_BLOCK',
    ]);
    expect(LIBRARY_CATEGORIES.map((c) => c.shortLabel)).toEqual([
      '☆常用',
      'PE管',
      'GIP管',
      'CIP管',
      '整壓器',
      'GPS',
      '圖表',
    ]);
  });

  it('既有內建圖塊與預設常用圖塊全部完整存在', () => {
    const requiredCategories = ['PE', 'GIP', 'CIP', 'REGULATOR', 'GPS', 'FRAME_BLOCK'] as const;
    for (const cat of requiredCategories) {
      const count = BUILTIN_BLOCK_DEFS.filter((b) => b.category === cat).length;
      expect(count).toBeGreaterThan(0);
    }
    for (const favId of DEFAULT_FAVORITE_BLOCK_IDS) {
      expect(getDefById(favId)).toBeDefined();
    }
  });
});

import type { CustomBlockRecord } from '../types/block';
import type { ProjectPayload } from '../types/project';
import { buildOutputCompositionSvg } from './outputComposer';

/**
 * 檔案總覽縮圖預覽：統一以「出圖區（表格遮罩＋貼圖區作品）」為基準產生，
 * 讓使用者在檔案總覽卡片即可直接確認出圖版面與表格內容。
 */
export function buildProjectThumbnailSvg(
  payload: ProjectPayload,
  customBlocks: CustomBlockRecord[] = []
): string {
  const { svg } = buildOutputCompositionSvg(payload, customBlocks, {
    forThumbnail: true,
  });
  return svg;
}

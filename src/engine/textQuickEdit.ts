import type { BlockAttributesConfig, BlockDef, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';
import { extractPipeLengthTokenFromLabel, getElementLabelText } from './geometry';
import { isLinearLabelElement } from './labelLayout';

export const TEXT_LONG_PRESS_MS = 500;
export const TEXT_LONG_PRESS_MOVE_LIMIT_PX = 8;

/**
 * 取得任一畫布元素於「長按文字快速編輯框」開啟時應預填的原始文字內容
 */
export function resolveInitialEditableText(
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 }
): string {
  if (el.defId === 'draw_text') {
    return el.customText || '';
  }
  if (el.defId === 'spec_leader') {
    return el.customText !== undefined && el.customText !== '' ? el.customText : 'Ø100x25';
  }
  if (el.defId === 'gps_of_dp') {
    return el.customText !== undefined && el.customText !== '' ? el.customText : 'OF:1.1 / DP:0.2';
  }
  const computed = getElementLabelText(el, def, scaleCtx);
  if (computed) return computed;
  return el.customText || '';
}

/**
 * 依元素類型與編輯後文字建立更新 patch（保留原字級、顏色、角度與座標；
 * 若為線型管線且符合 `材質 Ø管徑-長度` 格式則同步更新 pipeLabelLength 以維持 BOM 一致性）
 */
export function buildTextEditElementPatch(
  el: CanvasElement,
  def: BlockDef | undefined,
  nextRawText: string,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): Partial<CanvasElement> {
  const patch: Partial<CanvasElement> = {
    customText: nextRawText,
    showLabel: true,
  };

  const trimmed = nextRawText.trim();
  const isPipeLike =
    isLinearLabelElement(el, def, blockMetadata) &&
    el.defId !== 'draw_line' &&
    el.defId !== 'draw_curve' &&
    el.defId !== 'building_line' &&
    el.defId !== 'ditch_line';

  if (isPipeLike && /[ØøΦ]/.test(trimmed)) {
    const token = extractPipeLengthTokenFromLabel(trimmed);
    if (token) {
      patch.pipeLabelLength = token;
    }
  }

  return patch;
}

/**
 * 判斷目前指標位移是否仍在長按容許半徑（< 8px）內
 */
export function isWithinLongPressMoveThreshold(
  startClient: { x: number; y: number },
  curClient: { x: number; y: number },
  limitPx = TEXT_LONG_PRESS_MOVE_LIMIT_PX
): boolean {
  return Math.hypot(curClient.x - startClient.x, curClient.y - startClient.y) < limitPx;
}

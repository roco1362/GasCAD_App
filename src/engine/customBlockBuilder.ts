import { getBlockSvgContent, getDefById } from '../data/blocks';
import type { CustomBlockRecord, LibraryCategoryId, ScaleContext } from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import {
  getElementLabelColor,
  getElementLabelPose,
  getElementLabelText,
  getElementTransformAttr,
  getUnionBounds,
} from './geometry';
import { getElementNodes } from './nodes';
import { escXml } from './scale';

/**
 * 將畫布上框選的 1 個或多個物件打包為永久自訂圖塊：
 * - 自動計算聯集包圍盒中心並平移至 (0, 0) 達到精準幾何置中
 * - 保留端點 ports（最多 8 個外圍端點）供日後拖出畫布時磁性吸附
 */
export function buildCustomBlockFromElements(
  elements: CanvasElement[],
  targetCategory: LibraryCategoryId,
  scaleCtx: ScaleContext,
  existingCustomBlocks: CustomBlockRecord[]
): CustomBlockRecord | null {
  if (elements.length === 0) return null;

  const union = getUnionBounds(elements, scaleCtx, existingCustomBlocks);
  if (!union) return null;

  const cx = (union.minX + union.maxX) / 2;
  const cy = (union.minY + union.maxY) / 2;
  const width = Math.max(24, union.maxX - union.minX);
  const height = Math.max(24, union.maxY - union.minY);

  const svgParts = elements
    .map((el) => {
      const def = getDefById(el.defId, existingCustomBlocks);
      if (!def) return '';
      const shifted: CanvasElement = {
        ...el,
        x: el.x - cx,
        y: el.y - cy,
      };
      const inner = getBlockSvgContent(def, shifted, false, scaleCtx);
      const label = shifted.showLabel === true ? getElementLabelText(shifted, def, scaleCtx) : '';
      const pose = label ? getElementLabelPose(shifted, def) : null;
      const color = label ? getElementLabelColor(shifted) : '#dc2626';
      const labelSvg =
        label && pose
          ? `<g transform="translate(${pose.x.toFixed(1)}, ${pose.y.toFixed(1)}) rotate(${pose.angleDeg.toFixed(2)})">
            <text x="0" y="${pose.offsetY}" text-anchor="middle" font-size="12" fill="${color}" font-weight="600">${escXml(label)}</text>
          </g>`
          : '';
      return `<g transform="${getElementTransformAttr(shifted)}">${inner}</g>${labelSvg}`;
    })
    .join('');

  // 收集原始物件的端點作為新圖塊的吸附接點（去重並相對於新中心）
  const rawPorts: Point[] = [];
  for (const el of elements) {
    const nodes = getElementNodes(el, scaleCtx, existingCustomBlocks);
    for (const n of nodes) {
      if (n.kind !== 'endpoint') continue;
      const px = Number((n.x - cx).toFixed(1));
      const py = Number((n.y - cy).toFixed(1));
      if (!rawPorts.some((p) => Math.hypot(p.x - px, p.y - py) < 6)) {
        rawPorts.push({ x: px, y: py });
      }
    }
  }

  const firstDef = getDefById(elements[0].defId, existingCustomBlocks);
  const baseName =
    elements.length === 1
      ? elements[0].customText?.trim() || firstDef?.name || '自訂圖塊'
      : `自訂組合 (${elements.length}件)`;

  const resolvedCat: Exclude<LibraryCategoryId, 'FAVORITES'> =
    targetCategory === 'FAVORITES' ? 'PE' : targetCategory;

  return {
    id: `custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: baseName,
    category: resolvedCat,
    svgTemplate: `<g>${svgParts}</g>`,
    ports: rawPorts.slice(0, 10),
    customBounds: { width, height },
    createdAt: new Date().toISOString(),
  };
}

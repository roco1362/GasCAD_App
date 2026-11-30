import { getBlockSvgContent, getDefById } from '../data/blocks';
import type { CustomBlockRecord } from '../types/block';
import type { ProjectPayload } from '../types/project';
import {
  getElementLabelColor,
  getElementLabelPose,
  getElementLabelText,
  getElementTransformAttr,
  getUnionBounds,
} from './geometry';
import { escXml } from './scale';

export function buildProjectThumbnailSvg(
  payload: ProjectPayload,
  customBlocks: CustomBlockRecord[] = []
): string {
  const elements = payload.elements || [];
  const scaleCtx = {
    scaleCm: payload.scaleCm || 1,
    scaleM: payload.scaleM || 1,
  };

  if (elements.length === 0) {
    return `
      <svg viewBox="0 0 240 160" xmlns="http://www.w3.org/2000/svg" class="w-full h-full">
        <rect width="240" height="160" fill="#f8fafc" />
        <rect x="64" y="16" width="112" height="128" rx="2" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="4 3" />
        <text x="120" y="84" text-anchor="middle" font-size="11" fill="#94a3b8" font-weight="500">空白竣工圖</text>
      </svg>
    `;
  }

  const bounds = getUnionBounds(elements, scaleCtx, customBlocks);
  const pad = 42;
  const minX = (bounds?.minX ?? -360) - pad;
  const minY = (bounds?.minY ?? -520) - pad;
  const vbW = Math.max(160, (bounds ? bounds.maxX - bounds.minX : 720) + pad * 2);
  const vbH = Math.max(120, (bounds ? bounds.maxY - bounds.minY : 1040) + pad * 2);

  // 圖框放底層，其餘管件放上層
  const sorted = [...elements].sort((a, b) => {
    const da = getDefById(a.defId, customBlocks);
    const db = getDefById(b.defId, customBlocks);
    return (da?.isFrame ? 0 : 1) - (db?.isFrame ? 0 : 1);
  });

  const body = sorted
    .map((el) => {
      const def = getDefById(el.defId, customBlocks);
      if (!def) return '';
      const inner = getBlockSvgContent(def, el, false, scaleCtx);
      const label = el.showLabel === true ? getElementLabelText(el, def, scaleCtx) : '';
      const pose = label ? getElementLabelPose(el, def) : null;
      const color = label ? getElementLabelColor(el) : '#dc2626';
      const labelSvg =
        label && pose
          ? `<g transform="translate(${pose.x.toFixed(1)}, ${pose.y.toFixed(1)}) rotate(${pose.angleDeg.toFixed(2)})">
            <text x="0" y="${pose.offsetY}" text-anchor="middle" font-size="12" fill="${color}" font-weight="600">${escXml(label)}</text>
          </g>`
          : '';
      return `<g transform="${getElementTransformAttr(el)}">${inner}</g>${labelSvg}`;
    })
    .join('');

  const thumbBg = payload.canvasSize === 'INFINITE' ? '#ffffff' : '#f1f5f9';

  return `
    <svg viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}"
         preserveAspectRatio="xMidYMid meet"
         xmlns="http://www.w3.org/2000/svg"
         class="w-full h-full">
      <rect x="${minX.toFixed(1)}" y="${minY.toFixed(1)}" width="${vbW.toFixed(1)}" height="${vbH.toFixed(1)}" fill="${thumbBg}" />
      ${body}
    </svg>
  `;
}

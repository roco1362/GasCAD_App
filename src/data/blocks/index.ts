import { applyColorOverrideToSvg } from '../../engine/elementColor';
import type { BlockDef, CustomBlockRecord, ScaleContext } from '../../types/block';
import type { CanvasElement } from '../../types/element';
import { CIP_BLOCK_DEFS } from './cipBlocks';
import { DRAW_SHAPE_DEFS } from './drawShapes';
import { GIP_BLOCK_DEFS } from './gipBlocks';
import { GPS_BLOCK_DEFS } from './gpsBlocks';
import { PE_BLOCK_DEFS } from './peBlocks';
import { REGULATOR_BLOCK_DEFS } from './regulatorBlocks';
import { FRAME_BLOCK_DEFS } from './sinchungFrames';

export const BUILTIN_BLOCK_DEFS: BlockDef[] = [
  ...DRAW_SHAPE_DEFS,
  ...PE_BLOCK_DEFS,
  ...GIP_BLOCK_DEFS,
  ...CIP_BLOCK_DEFS,
  ...REGULATOR_BLOCK_DEFS,
  ...GPS_BLOCK_DEFS,
  ...FRAME_BLOCK_DEFS,
];

export function customRecordToBlockDef(rec: CustomBlockRecord): BlockDef {
  return {
    id: rec.id,
    name: rec.name,
    category: rec.category,
    isCustom: true,
    partCode: rec.partCode,
    material: rec.material,
    diameter: rec.spec,
    defaultColor: rec.defaultColor,
    measureMode: rec.measureMode,
    defaultAngle: 0,
    ports: rec.ports || [],
    svgTemplate: rec.svgTemplate,
    customBounds: rec.customBounds,
    sourceElements: rec.sourceElements,
  };
}

export function getAllBlockDefs(customBlocks: CustomBlockRecord[] = []): BlockDef[] {
  return [...BUILTIN_BLOCK_DEFS, ...customBlocks.map(customRecordToBlockDef)];
}

export function getDefById(defId: string, customBlocks: CustomBlockRecord[] = []): BlockDef | undefined {
  const found = BUILTIN_BLOCK_DEFS.find((b) => b.id === defId);
  if (found) return found;
  const custom = customBlocks.find((c) => c.id === defId);
  return custom ? customRecordToBlockDef(custom) : undefined;
}

export function getBlockSvgContent(
  def: BlockDef | undefined,
  el: Partial<CanvasElement> | null,
  isThumb: boolean,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 }
): string {
  if (!def) return '';
  const raw = def.isCustom
    ? def.svgTemplate || ''
    : def.renderSvg
      ? def.renderSvg(el, isThumb, scaleCtx)
      : '';
  const colorOverride = el?.strokeColor || (isThumb ? def.defaultColor : undefined);
  if (!def.isFrame && !def.isDrawShape && colorOverride) {
    return applyColorOverrideToSvg(raw, colorOverride);
  }
  return raw;
}

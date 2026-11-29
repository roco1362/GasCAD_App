import { escXml, getScaleRatioText } from '../../engine/scale';
import type { BlockDef, ScaleContext } from '../../types/block';
import type { CanvasElement } from '../../types/element';

export function renderSinChungFrameSvg(
  el: Partial<CanvasElement> | null,
  isThumb: boolean,
  isExt: boolean,
  scaleCtx: ScaleContext
): string {
  if (isThumb) {
    return `
      <g>
        <rect x="-32" y="-44" width="64" height="88" fill="#ffffff" stroke="#2563eb" stroke-width="2" />
        <rect x="-27" y="-39" width="54" height="78" fill="none" stroke="#1e293b" stroke-width="1" />
        <rect x="-27" y="21" width="54" height="18" fill="#f8fafc" stroke="#1e293b" stroke-width="1" />
        <line x1="-27" y1="27" x2="27" y2="27" stroke="#1e293b" stroke-width="0.8" />
        <line x1="-27" y1="33" x2="27" y2="33" stroke="#1e293b" stroke-width="0.8" />
        <line x1="-10" y1="21" x2="-10" y2="39" stroke="#1e293b" stroke-width="0.8" />
        <line x1="10" y1="21" x2="10" y2="39" stroke="#1e293b" stroke-width="0.8" />
        <text x="0" y="-4" text-anchor="middle" font-size="9" fill="#2563eb" font-weight="700">${isExt ? 'A4延伸' : 'A4圖框'}</text>
      </g>
    `;
  }

  const d = el?.frameData;
  const w = 720;
  const h = 1040;
  const x0 = -w / 2;
  const y0 = -h / 2;
  const tbH = isExt ? 116 : 92;
  const tbY = y0 + h - tbH;
  const ratioTxt = getScaleRatioText(scaleCtx);

  return `
    <g>
      <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff" stroke="#2563eb" stroke-width="2.2" />
      <rect x="${x0 + 16}" y="${y0 + 16}" width="${w - 32}" height="${h - 32}" fill="none" stroke="#1e293b" stroke-width="1.3" />
      <text x="${x0 + 24}" y="${tbY - 10}" font-size="13" fill="#2563eb" font-weight="600">${escXml(d?.zone || '711區')}</text>
      <text x="${x0 + 210}" y="${tbY - 10}" font-size="13" fill="#2563eb">施工日期：${escXml(d?.date || '115.11.29')}</text>
      <text x="${x0 + w - 24}" y="${tbY - 26}" text-anchor="end" font-size="12" fill="#2563eb">挖路許可證號：${escXml(d?.permitNo || 'U151060173')}</text>
      <text x="${x0 + w - 24}" y="${tbY - 10}" text-anchor="end" font-size="12" fill="#2563eb">派工編號：${escXml(d?.dispatchNo || '第D301020479號')}</text>

      <rect x="${x0 + 16}" y="${tbY}" width="${w - 32}" height="${tbH - 16}" fill="#ffffff" stroke="#1e293b" stroke-width="1.2" />
      <line x1="${x0 + 16}" y1="${tbY + 25}" x2="${x0 + w - 16}" y2="${tbY + 25}" stroke="#1e293b" stroke-width="1" />
      <line x1="${x0 + 16}" y1="${tbY + 50}" x2="${x0 + w - 16}" y2="${tbY + 50}" stroke="#1e293b" stroke-width="1" />
      ${isExt ? `<line x1="${x0 + 16}" y1="${tbY + 75}" x2="${x0 + w - 16}" y2="${tbY + 75}" stroke="#1e293b" stroke-width="1" />` : ''}

      <line x1="${x0 + 100}" y1="${tbY}" x2="${x0 + 100}" y2="${tbY + tbH - 16}" stroke="#1e293b" stroke-width="1" />
      <line x1="${x0 + 360}" y1="${tbY}" x2="${x0 + 360}" y2="${tbY + tbH - 16}" stroke="#1e293b" stroke-width="1" />
      <line x1="${x0 + 440}" y1="${tbY}" x2="${x0 + 440}" y2="${tbY + tbH - 16}" stroke="#1e293b" stroke-width="1" />
      <line x1="${x0 + 540}" y1="${tbY}" x2="${x0 + 540}" y2="${tbY + tbH - 16}" stroke="#1e293b" stroke-width="1" />
      <line x1="${x0 + 610}" y1="${tbY}" x2="${x0 + 610}" y2="${tbY + tbH - 16}" stroke="#1e293b" stroke-width="1" />

      <text x="${x0 + 58}" y="${tbY + 17}" text-anchor="middle" font-size="12" fill="#0f172a">工程類別</text>
      <text x="${x0 + 112}" y="${tbY + 17}" font-size="13" fill="#0f172a" font-weight="600">欣中天然氣公司管線竣工圖</text>
      <text x="${x0 + 400}" y="${tbY + 17}" text-anchor="middle" font-size="12" fill="#0f172a">竣工日期</text>
      <text x="${x0 + 575}" y="${tbY + 17}" text-anchor="middle" font-size="12" fill="#0f172a">監　工</text>

      <text x="${x0 + 58}" y="${tbY + 42}" text-anchor="middle" font-size="12" fill="#0f172a">工程編號</text>
      <text x="${x0 + 112}" y="${tbY + 42}" font-size="12" fill="#0f172a">${escXml(d?.jobNo || '工 - 15 540344-1')}</text>
      <text x="${x0 + 400}" y="${tbY + 42}" text-anchor="middle" font-size="12" fill="#0f172a">承裝商</text>
      <text x="${x0 + 490}" y="${tbY + 42}" text-anchor="middle" font-size="12" fill="#0f172a">${escXml(d?.contractor || '相互關懷')}</text>
      <text x="${x0 + 575}" y="${tbY + 42}" text-anchor="middle" font-size="12" fill="#0f172a">校　核</text>

      <text x="${x0 + 58}" y="${tbY + 67}" text-anchor="middle" font-size="12" fill="#0f172a">工程位置</text>
      <text x="${x0 + 112}" y="${tbY + 67}" font-size="12" fill="#0f172a">${escXml(d?.address || '西屯路二段103-12號')}</text>
      <text x="${x0 + 400}" y="${tbY + 67}" text-anchor="middle" font-size="12" fill="#0f172a">比　例</text>
      <text x="${x0 + 490}" y="${tbY + 67}" text-anchor="middle" font-size="12" fill="#0f172a">${ratioTxt}</text>
      <text x="${x0 + 575}" y="${tbY + 67}" text-anchor="middle" font-size="12" fill="#0f172a">科　長</text>

      ${
        isExt
          ? `
      <text x="${x0 + 58}" y="${tbY + 92}" text-anchor="middle" font-size="12" fill="#0f172a">備　註</text>
      <text x="${x0 + 112}" y="${tbY + 92}" font-size="11.5" fill="#475569">${escXml(d?.note || '該案整壓器由內管安裝')}</text>`
          : ''
      }
    </g>
  `;
}

export const FRAME_BLOCK_DEFS: BlockDef[] = [
  {
    id: 'frame_sinchung_std',
    name: '欣中 A4 標準竣工圖框',
    category: 'FRAME_BLOCK',
    material: '',
    diameter: '',
    isFrame: true,
    defaultAngle: 0,
    renderSvg(el, isThumb, scaleCtx) {
      return renderSinChungFrameSvg(el, isThumb, false, scaleCtx);
    },
  },
  {
    id: 'frame_sinchung_ext',
    name: '欣中 A4 延伸竣工圖框',
    category: 'FRAME_BLOCK',
    material: '',
    diameter: '',
    isFrame: true,
    defaultAngle: 0,
    renderSvg(el, isThumb, scaleCtx) {
      return renderSinChungFrameSvg(el, isThumb, true, scaleCtx);
    },
  },
];

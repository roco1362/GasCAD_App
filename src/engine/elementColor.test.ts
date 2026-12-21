import { describe, expect, it } from 'vitest';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import {
  applyColorOverrideToSvg,
  applyStrokeWidthOverrideToSvg,
  applyStrokeWidthScaleCompensation,
  classifyHexColor,
  extractVisibleSvgColors,
  getColorRoleFromColors,
  normalizeCssColorToHex,
} from './elementColor';

describe('圖塊內物件色彩解析、變色與語意角色引擎', () => {
  it('能正確正規化各種 CSS 色彩並區分紅(新設)／藍(既設)／其他顏色', () => {
    expect(normalizeCssColorToHex('#f00')).toBe('#ff0000');
    expect(normalizeCssColorToHex('rgb(220, 38, 38)')).toBe('#dc2626');
    expect(normalizeCssColorToHex('transparent')).toBeNull();
    expect(normalizeCssColorToHex('none')).toBeNull();

    // 紅色 = 新設
    expect(classifyHexColor('#dc2626')).toBe('NEW');
    expect(classifyHexColor('#ff0000')).toBe('NEW');
    expect(classifyHexColor('#b91c1c')).toBe('NEW');

    // 藍色 = 既設
    expect(classifyHexColor('#1d4ed8')).toBe('EXISTING');
    expect(classifyHexColor('#2563eb')).toBe('EXISTING');
    expect(classifyHexColor('#0000ff')).toBe('EXISTING');

    // 其他顏色（淺藍基準線、綠、橘黃、紫、灰、黑）
    expect(classifyHexColor('#0ea5e9')).toBe('OTHER');
    expect(classifyHexColor('#16a34a')).toBe('OTHER');
    expect(classifyHexColor('#d97706')).toBe('OTHER');
    expect(classifyHexColor('#7c3aed')).toBe('OTHER');
    expect(classifyHexColor('#334155')).toBe('OTHER');
    expect(classifyHexColor('#0f172a')).toBe('OTHER');
  });

  it('能正確判別內建圖塊原色（全紅／全藍／多色），並於變更顏色後同步變更圖塊內所有物件顏色', () => {
    const scaleCtx = { scaleCm: 1, scaleM: 1 };

    const ballValve = getDefById('pe_ball_valve')!;
    const existingPipe = getDefById('pe_existing_pipe')!;
    const valveBox = getDefById('valve_box_small')!;
    const regulator = getDefById('regulator_r1')!;
    const cipSaddle = getDefById('cip_saddle_branch')!;

    // 預設顏色判定
    expect(
      getColorRoleFromColors(extractVisibleSvgColors(getBlockSvgContent(ballValve, null, false, scaleCtx)))
    ).toBe('NEW');
    expect(
      getColorRoleFromColors(extractVisibleSvgColors(getBlockSvgContent(existingPipe, null, false, scaleCtx)))
    ).toBe('EXISTING');
    // 小閥箱含灰色 PVC 套筒、整壓器含黃色圓、CIP 鞍帶含藍管+紅分歧 -> 皆非全紅
    expect(
      getColorRoleFromColors(extractVisibleSvgColors(getBlockSvgContent(valveBox, null, false, scaleCtx)))
    ).toBe('OTHER');
    expect(
      getColorRoleFromColors(extractVisibleSvgColors(getBlockSvgContent(regulator, null, false, scaleCtx)))
    ).toBe('OTHER');
    expect(
      getColorRoleFromColors(extractVisibleSvgColors(getBlockSvgContent(cipSaddle, null, false, scaleCtx)))
    ).toBe('OTHER');

    // 將全紅球塞閥改為藍色（既設）與綠色（其他）
    const blueValveSvg = getBlockSvgContent(ballValve, { strokeColor: '#1d4ed8' }, false, scaleCtx);
    expect(getColorRoleFromColors(extractVisibleSvgColors(blueValveSvg))).toBe('EXISTING');
    expect(blueValveSvg).toContain('fill="transparent"'); // 保留隱形命中區

    const greenValveSvg = getBlockSvgContent(ballValve, { strokeColor: '#16a34a' }, false, scaleCtx);
    expect(getColorRoleFromColors(extractVisibleSvgColors(greenValveSvg))).toBe('OTHER');

    // 將多色圖塊（小閥箱、整壓器）改為紅色 -> 圖塊內物件全部轉為全紅，且保留白色底板確保清晰
    const redValveBoxSvg = getBlockSvgContent(valveBox, { strokeColor: '#dc2626' }, false, scaleCtx);
    expect(getColorRoleFromColors(extractVisibleSvgColors(redValveBoxSvg))).toBe('NEW');
    expect(redValveBoxSvg).toContain('fill="#ffffff"');

    const redRegulatorSvg = getBlockSvgContent(regulator, { strokeColor: '#dc2626' }, false, scaleCtx);
    expect(getColorRoleFromColors(extractVisibleSvgColors(redRegulatorSvg))).toBe('NEW');
    expect(redRegulatorSvg).toContain('fill="#ffffff"');
    expect(redRegulatorSvg).not.toContain('#fef08a');
  });

  it('applyColorOverrideToSvg 保留 none 與 transparent 屬性不受污染', () => {
    const raw =
      '<line x1="-10" y1="0" x2="10" y2="0" stroke="transparent" stroke-width="16" />' +
      '<path d="M 0 0 L 10 10" fill="none" stroke="#1d4ed8" stroke-width="2" />';
    const recolored = applyColorOverrideToSvg(raw, '#dc2626');
    expect(recolored).toContain('stroke="transparent"');
    expect(recolored).toContain('fill="none"');
    expect(recolored).toContain('stroke="#dc2626"');
    expect(recolored).not.toContain('#1d4ed8');
  });

  it('applyStrokeWidthOverrideToSvg 與 getBlockSvgContent 正確覆寫圖塊線粗且保留隱形命中區與文字', () => {
    const raw =
      '<line x1="-10" y1="0" x2="10" y2="0" stroke="transparent" stroke-width="16" />' +
      '<path d="M 0 0 L 10 10" fill="none" stroke="#dc2626" stroke-width="2" />' +
      '<text x="0" y="3" font-size="12" fill="#dc2626">R</text>';
    const thick = applyStrokeWidthOverrideToSvg(raw, 4.5);
    expect(thick).toContain('stroke="transparent" stroke-width="16"');
    expect(thick).toContain('stroke="#dc2626" stroke-width="4.5"');
    expect(thick).not.toContain('<text x="0" y="3" font-size="12" fill="#dc2626" stroke-width');

    const scaleCtx = { scaleCm: 1, scaleM: 1 };
    const pePipe = getDefById('pe_pipe_iso')!;
    const pipeSvg = getBlockSvgContent(pePipe, { strokeWidth: 3.75 }, false, scaleCtx);
    expect(pipeSvg).toContain('stroke="transparent" stroke-width="16"');
    expect(pipeSvg).toContain('stroke="#dc2626" stroke-width="3.75"');

    const specLeader = getDefById('spec_leader')!;
    const leaderSvg = getBlockSvgContent(
      specLeader,
      { customText: 'Ø50', showLabel: true, fontSize: 18 },
      false,
      scaleCtx
    );
    expect(leaderSvg).toContain('font-size="18"');
  });

  it('applyStrokeWidthScaleCompensation 與 getBlockSvgContent 在物件縮放時反向補償線寬，保持視覺線寬不變', () => {
    const raw =
      '<line x1="-10" y1="0" x2="10" y2="0" stroke="transparent" stroke-width="16" />' +
      '<line x1="-10" y1="0" x2="10" y2="0" stroke="#2563eb" stroke-width="2" />' +
      '<path d="M0,0 L5,5" stroke="#2563eb" style="stroke-width: 4; fill: none" />' +
      '<circle cx="0" cy="0" r="3" stroke="#2563eb" fill="none" />' +
      '<text x="0" y="3" font-size="12" fill="#2563eb">A</text>';

    const doubled = applyStrokeWidthScaleCompensation(raw, 2);
    // 隱形命中區略過、屬性線寬 2 -> 1、style 線寬 4 -> 2、未指定預設 1 -> 0.5、文字不加描邊
    expect(doubled).toContain('stroke="transparent" stroke-width="16"');
    expect(doubled).toContain('stroke="#2563eb" stroke-width="1"');
    expect(doubled).toContain('style="stroke-width: 2; fill: none"');
    expect(doubled).toContain('<circle cx="0" cy="0" r="3" stroke="#2563eb" fill="none" stroke-width="0.5"');
    expect(doubled).not.toContain('<text x="0" y="3" font-size="12" fill="#2563eb" stroke-width');

    const scaleCtx = { scaleCm: 1, scaleM: 1 };
    const pePipe = getDefById('pe_pipe_iso')!;
    const scaledPipeSvg = getBlockSvgContent(
      pePipe,
      { strokeWidth: 4, scale: 2 },
      false,
      scaleCtx
    );
    expect(scaledPipeSvg).toContain('stroke="#dc2626" stroke-width="2"');

    const halvedPipeSvg = getBlockSvgContent(
      pePipe,
      { strokeWidth: 4, scale: 0.5 },
      false,
      scaleCtx
    );
    expect(halvedPipeSvg).toContain('stroke="#dc2626" stroke-width="8"');
  });

  it('applyStrokeWidthOverrideToSvg 自動扣除自訂圖塊內層 <g transform="scale(...)"> 累積縮放倍率，確保視覺線粗一致', () => {
    const scaledBlockSvg =
      '<g transform="translate(0.00, 0.00) rotate(0.00) scale(0.4000, 0.4000)">' +
      '<line x1="-10" y1="0" x2="10" y2="0" stroke="transparent" stroke-width="16" />' +
      '<path d="M -10 0 L 10 0" fill="none" stroke="#16a34a" stroke-width="2.2" />' +
      '</g>';

    const overridden = applyStrokeWidthOverrideToSvg(scaledBlockSvg, 2.2);
    // 2.2 / 0.4 = 5.5 → 渲染乘上內層 scale(0.4) 後視覺粗細精準等於 2.2
    expect(overridden).toContain('stroke="transparent" stroke-width="16"');
    expect(overridden).toContain('stroke="#16a34a" stroke-width="5.5"');

    // 再疊加物件層 el.scale = 2 補償後應為 5.5 / 2 = 2.75（2.75 * 0.4 * 2 = 2.2）
    const doubleComp = applyStrokeWidthScaleCompensation(overridden, 2);
    expect(doubleComp).toContain('stroke="#16a34a" stroke-width="2.75"');
  });

  it('applyStrokeWidthOverrideToSvg 同步更新繼承父層 <g stroke="..."> 且自帶 stroke-width 的子圖元', () => {
    const inheritedSvg =
      '<g stroke="#16a34a">' +
      '<path d="M 0 0 L 10 0" stroke-width="1.2" />' +
      '<line x1="0" y1="0" x2="10" y2="0" stroke="transparent" stroke-width="16" />' +
      '</g>';

    const overridden = applyStrokeWidthOverrideToSvg(inheritedSvg, 2.2);
    expect(overridden).toContain('<g stroke="#16a34a" stroke-width="2.2">');
    expect(overridden).toContain('<path d="M 0 0 L 10 0" stroke-width="2.2" />');
    expect(overridden).toContain('stroke="transparent" stroke-width="16"');
  });
});

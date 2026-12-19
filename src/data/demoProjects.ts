import { DEFAULT_SCALE_CM, DEFAULT_SCALE_M } from '../constants/canvas';
import { getDefById } from './blocks';
import { isLineLikeElement } from '../engine/geometry';
import { createDefaultOutputConfig } from '../engine/outputComposer';
import {
  buildDefaultFileName,
  caseInfoToFrameData,
  createBlankCaseInfo,
  DEFAULT_PROJECT_CATEGORIES,
  type CaseBasicInfo,
} from '../types/caseInfo';
import type { CanvasElement } from '../types/element';
import type { ProjectPayload, SavedProject } from '../types/project';

interface DemoConfig {
  zone: string;
  date: string;
  permitNo: string;
  dispatchNo: string;
  jobNo: string;
  address: string;
  mainDia?: string;
  pipeLen?: number;
  ofdp?: string;
  frameOnly?: boolean;
}

export function createDemoProjectPayload(cfg: DemoConfig): ProjectPayload {
  const els: CanvasElement[] = [];
  let nid = 1;

  const mk = (defId: string, x: number, y: number, extra: Partial<CanvasElement> = {}): CanvasElement => {
    const def = getDefById(defId);
    return {
      id: `el_${nid++}`,
      defId,
      x,
      y,
      angle: extra.angle !== undefined ? extra.angle : def?.defaultAngle || 0,
      flipX: Boolean(extra.flipX),
      flipY: Boolean(extra.flipY),
      locked: Boolean(extra.locked),
      groupId: extra.groupId || null,
      material: extra.material !== undefined ? extra.material : def?.material || '',
      diameter: extra.diameter !== undefined ? extra.diameter : def?.diameter || '',
      lengthM: extra.lengthM !== undefined ? extra.lengthM : def?.defaultLengthM || 1.0,
      omitDraw: extra.omitDraw !== undefined ? extra.omitDraw : Boolean(def?.defaultOmit),
      customText: extra.customText !== undefined ? extra.customText : def?.defaultText || '',
      showLabel: extra.showLabel !== undefined ? extra.showLabel : !isLineLikeElement(defId, def),
      labelAngle: extra.labelAngle !== undefined ? extra.labelAngle : def?.defaultAngle || 0,
    };
  };

  els.push(mk('compass_north', -235, -140));

  if (!cfg.frameOnly) {
    const dia = cfg.mainDia || 'Ø100';
    els.push(mk('pe_existing_pipe', -155, 250, { material: 'PE', diameter: dia, lengthM: 3.0, angle: 0, labelAngle: 0 }));
    els.push(mk('pe_tee_saddle', -105, 236, { material: 'PE', diameter: `${dia}×25`, angle: 0 }));
    els.push(mk('spec_leader', -105, 230, { customText: `${dia}x25` }));
    els.push(
      mk('pe_pipe_omit', -10, 145, {
        material: 'PE',
        diameter: 'Ø25',
        lengthM: cfg.pipeLen || 4.0,
        angle: -45,
        labelAngle: -45,
        omitDraw: true,
      })
    );
    els.push(mk('pe_ball_valve', 70, 65, { material: 'PE', diameter: 'Ø25', angle: -45, customText: 'Ø25英制開關', labelAngle: 0 }));
    els.push(mk('valve_box_small', 70, 10, { customText: '小閥箱', labelAngle: 0 }));
    els.push(mk('vi_ditch_sleeve', 145, -45, { material: 'VI', diameter: 'Ø50', lengthM: 0.8, angle: -45, labelAngle: -45, omitDraw: true }));
    els.push(mk('building_line', 145, -80, { customText: '建築線' }));
    els.push(mk('ditch_line', 145, -25, { customText: '水溝' }));
    els.push(mk('gip_riser_valve', 205, -145, { material: 'VI', diameter: 'Ø25', lengthM: 0.55, angle: -90, labelAngle: -90, omitDraw: true }));
    els.push(mk('gps_of_dp', 175, 95, { customText: cfg.ofdp || 'OF:3.1 / DP:1.55' }));
  }

  const demoCaseInfo: CaseBasicInfo = {
    fileName: buildDefaultFileName(cfg.jobNo, cfg.address),
    projectCode: cfg.jobNo,
    drawingZone: cfg.zone,
    projectLocation: cfg.address,
    contractor: '相互關懷',
    excavationPermitNo: cfg.permitNo,
    dispatchNo: cfg.dispatchNo,
    constructionDate: cfg.date,
    projectCategory: DEFAULT_PROJECT_CATEGORIES[0],
    notes: '',
  };

  return {
    format: 'GISO_PROJECT',
    version: '4.0',
    canvasSize: 'INFINITE',
    scaleCm: 1,
    scaleM: 1,
    nextId: nid,
    nextGroupId: 1,
    elements: els,
    workspaceMode: 'STAMP',
    drawElements: [],
    stampElements: els,
    caseInfo: demoCaseInfo,
    outputConfig: createDefaultOutputConfig({
      templateId: 'frame_sinchung_std',
      paperSize: 'A4',
      frameData: caseInfoToFrameData(demoCaseInfo),
    }),
  };
}

export function createBlankProjectPayload(initialCaseInfo?: Partial<CaseBasicInfo>): ProjectPayload {
  const caseInfo = createBlankCaseInfo(initialCaseInfo);
  return {
    format: 'GISO_PROJECT',
    version: '4.0',
    canvasSize: 'INFINITE',
    scaleCm: DEFAULT_SCALE_CM,
    scaleM: DEFAULT_SCALE_M,
    nextId: 1,
    nextGroupId: 1,
    elements: [],
    workspaceMode: 'STAMP',
    drawElements: [],
    stampElements: [],
    caseInfo,
    outputConfig: createDefaultOutputConfig({
      frameData: caseInfoToFrameData(caseInfo),
      frameManualOverrides: {},
    }),
  };
}

export function createInitialDemoProjects(): SavedProject[] {
  const now = Date.now();
  return [
    {
      id: 'proj_demo_1',
      name: '15 540344-1 崇德路一段503巷45號',
      status: 'PENDING',
      updatedAt: new Date(now - 3600 * 1000 * 2).toISOString(),
      payload: createDemoProjectPayload({
        zone: '311區',
        date: '115.11.28',
        permitNo: 'U152050001',
        dispatchNo: '第D302020011號',
        jobNo: '工 - 15 540344-1',
        address: '崇德路一段503巷45號',
        mainDia: 'Ø100',
        pipeLen: 3.5,
        ofdp: 'OF:3.1 / DP:1.55',
      }),
    },
    {
      id: 'proj_demo_2',
      name: '14 397429-1 西屯路二段103-12號',
      status: 'DONE',
      updatedAt: new Date(now - 3600 * 1000 * 26).toISOString(),
      payload: createDemoProjectPayload({
        zone: '711區',
        date: '115.11.11',
        permitNo: 'U151060173',
        dispatchNo: '第D301020479號',
        jobNo: '工 - 14 397429-1',
        address: '西屯路二段103-12號',
        mainDia: 'Ø50',
        pipeLen: 4.0,
        ofdp: 'OF:1.1 / DP:0.2',
      }),
    },
    {
      id: 'proj_demo_3',
      name: '15 568952-1 安順東八街26號',
      status: 'PENDING',
      updatedAt: new Date(now - 3600 * 1000 * 50).toISOString(),
      payload: createDemoProjectPayload({
        zone: '605區',
        date: '115.11.25',
        permitNo: 'U152060060',
        dispatchNo: '第D302020179號',
        jobNo: '工 - 15 568952-1',
        address: '安順東八街26號',
        mainDia: 'Ø100',
        pipeLen: 2.6,
        ofdp: 'OF:2.5 / DP:1.1',
      }),
    },
    {
      id: 'proj_demo_4',
      name: '14 571979-1 敦仁街近敦和一街 (空白圖框)',
      status: 'PENDING',
      updatedAt: new Date(now - 3600 * 1000 * 75).toISOString(),
      payload: createDemoProjectPayload({
        zone: '708區',
        date: '115.11.26',
        permitNo: 'U152080113',
        dispatchNo: '第D302020188號',
        jobNo: '工 - 14 571979-1',
        address: '敦仁街近敦和一街',
        frameOnly: true,
      }),
    },
  ];
}

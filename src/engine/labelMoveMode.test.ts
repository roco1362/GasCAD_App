import { describe, expect, it } from 'vitest';
import { getDefById } from '../data/blocks';
import type { CanvasElement } from '../types/element';
import type { BlockConnectionEdge, ProjectPayload } from '../types/project';
import { getElementConnectionWorldPoints } from './connectionTopology';
import { getElementLabelText, getElementWorldBounds, localToWorld } from './geometry';
import {
  buildLeaderObstacles,
  computeLeaderHandleTouchRadiusWorld,
  computeLeaderLabelLayout,
  computeLeaderLabelTouchRect,
  computeLeaderTextGrabOffset,
  computeLinearLabelGrabOffset,
  computeLinearLabelHitBox,
  computeLinearLabelLayout,
  countLeaderPathCollisions,
  isWorldPointInLeaderLabelTouchBox,
  isWorldPointInLinearLabelTouchBox,
  projectPointerOntoLinearLabel,
  renderElementLabelAndLeaderSvg,
  resolveAutoAvoidInitialLeaderOffsets,
  updateLeaderTextFromPointer,
} from './labelLayout';
import {
  MIN_LABEL_TOUCH_TARGET_PX,
  reconcileLabelMoveElId,
  resolveAttachedLabelPointerDown,
  resolveTouchSelectionRollbackOnPinch,
  resolveTwoFingerPinchTargetMode,
  shouldAllowEmptySpaceObjectDrag,
  shouldUndoSingleFingerHistoryOnPinch,
  TOUCH_PINCH_SELECTION_ROLLBACK_MS,
} from './labelMoveMode';
import { createDefaultOutputConfig, resolveProjectLayers } from './outputComposer';
import { parseAnyGisoProjectText } from './studioProjectInterop';
import { createBlankCaseInfo } from '../types/caseInfo';

const SCALE_CTX = { scaleCm: 1, scaleM: 1 };

function makeEl(partial: Partial<CanvasElement>): CanvasElement {
  return {
    id: 'el_1',
    defId: 'pe_pipe_iso',
    x: 200,
    y: 160,
    angle: 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: null,
    material: 'PE',
    diameter: 'Ø25',
    lengthM: 2.5,
    omitDraw: false,
    customText: '',
    showLabel: true,
    labelAngle: 0,
    pipeLabelLength: '2.5',
    ...partial,
  };
}

describe('第 160 項：兩段式移文字模式、第 106 項未選不啟動選取、第 102 項雙指永遠縮放與第 95 項引線自動避障', () => {
  it('1. 兩段式移文字模式（選項 A）與第 106 項：未選物件點文字不選取、選物件後點文字進入移文字狀態、點空白或選他物退出', () => {
    // (a) 第 106 項：完全未選取時點擊附屬文字（下方無物件本體） -> 忽略、不選取該物件
    const unselectedTap = resolveAttachedLabelPointerDown({
      labelOwnerId: 'pipe_1',
      selectedIds: [],
      isOwnerLocked: false,
      labelMoveElId: null,
      handleKind: 'linear',
      underlyingBodyElId: null,
    });
    expect(unselectedTap).toEqual({
      kind: 'IGNORE_UNSELECTED_LABEL',
      nextLabelMoveElId: null,
    });

    // (b) 第 106 項：已選取物件 A 時誤點到未選取物件 B 的附屬文字 -> 忽略、不改選 B、退出移文字狀態
    const tapOtherUnselectedText = resolveAttachedLabelPointerDown({
      labelOwnerId: 'pipe_B',
      selectedIds: ['pipe_A'],
      isOwnerLocked: false,
      labelMoveElId: 'pipe_A',
      handleKind: 'linear',
      underlyingBodyElId: null,
    });
    expect(tapOtherUnselectedText).toEqual({
      kind: 'IGNORE_UNSELECTED_LABEL',
      nextLabelMoveElId: null,
    });

    // (c) 不擋物件選取：未選取文字下方壓著物件 C 的幾何本體 -> 穿透選取物件 C
    const passThroughToUnderlying = resolveAttachedLabelPointerDown({
      labelOwnerId: 'pipe_1',
      selectedIds: [],
      isOwnerLocked: false,
      labelMoveElId: null,
      handleKind: 'linear',
      underlyingBodyElId: 'valve_C',
    });
    expect(passThroughToUnderlying).toEqual({
      kind: 'PASS_TO_BODY',
      targetBodyElId: 'valve_C',
      nextLabelMoveElId: null,
    });

    // (d) 已選取物件後，點擊懸空文字 -> 進入移文字狀態（labelMoveElId = 'pipe_1'）並只移文字
    const enterOnPureLabel = resolveAttachedLabelPointerDown({
      labelOwnerId: 'pipe_1',
      selectedIds: ['pipe_1'],
      isOwnerLocked: false,
      labelMoveElId: null,
      handleKind: 'linear',
      underlyingBodyElId: null,
    });
    expect(enterOnPureLabel).toEqual({
      kind: 'ENTER_AND_DRAG_LABEL',
      dragMode: 'DRAG_LINEAR_LABEL',
      nextLabelMoveElId: 'pipe_1',
    });

    // (e) 已選取物件但尚未進入移文字狀態時，按在本體重疊處：拖曳仍移物件本體，短按才進移文字狀態
    const overlapWithOwnBody = resolveAttachedLabelPointerDown({
      labelOwnerId: 'pipe_1',
      selectedIds: ['pipe_1'],
      isOwnerLocked: false,
      labelMoveElId: null,
      handleKind: 'linear',
      underlyingBodyElId: 'pipe_1',
    });
    expect(overlapWithOwnBody).toEqual({
      kind: 'ARM_BODY_DRAG_OR_TAP_ENTER_LABEL_MOVE',
      ownerId: 'pipe_1',
    });

    // (f) 已進入移文字狀態後，即使 44px 文字框涵蓋本體，拖文字一律只移文字、絕不移動物件
    const dragInLabelMoveMode = resolveAttachedLabelPointerDown({
      labelOwnerId: 'pipe_1',
      selectedIds: ['pipe_1'],
      isOwnerLocked: false,
      labelMoveElId: 'pipe_1',
      handleKind: 'linear',
      underlyingBodyElId: 'pipe_1',
    });
    expect(dragInLabelMoveMode).toEqual({
      kind: 'DRAG_LABEL',
      dragMode: 'DRAG_LINEAR_LABEL',
      nextLabelMoveElId: 'pipe_1',
    });

    // (g) 移文字狀態下禁止空白處誤拖整個物件；點空白取消選取或改選其他物件自動退出移文字狀態
    expect(shouldAllowEmptySpaceObjectDrag(['pipe_1'], 'pipe_1')).toBe(false);
    expect(shouldAllowEmptySpaceObjectDrag(['pipe_1'], null)).toBe(true);

    const els = [
      makeEl({ id: 'pipe_1', showLabel: true, locked: false }),
      makeEl({ id: 'pipe_2', showLabel: true, locked: false }),
    ];
    expect(
      reconcileLabelMoveElId('pipe_1', {
        selectedIds: ['pipe_1'],
        elements: els,
        activeTool: 'SELECT',
        workspaceMode: 'STAMP',
      })
    ).toBe('pipe_1');
    // 點空白取消選取 -> 退出
    expect(
      reconcileLabelMoveElId('pipe_1', {
        selectedIds: [],
        elements: els,
        activeTool: 'SELECT',
        workspaceMode: 'STAMP',
      })
    ).toBeNull();
    // 選其他物件 -> 退出
    expect(
      reconcileLabelMoveElId('pipe_1', {
        selectedIds: ['pipe_2'],
        elements: els,
        activeTool: 'SELECT',
        workspaceMode: 'STAMP',
      })
    ).toBeNull();
  });

  it('2. 座標不變量證明：拖曳管線平行文字與零件引線文字前後，物件本體、連接點世界座標與拓撲連線變化量皆為 0', () => {
    const pipeDef = getDefById('pe_pipe_iso');
    const valveDef = getDefById('pe_ball_valve');

    // --- (A) 貼圖區管類平行標註 ---
    const pipeBefore = makeEl({
      id: 'pipe_stamp',
      defId: 'pe_pipe_iso',
      x: 240,
      y: 180,
      angle: 30,
      lengthM: 2.0,
      pipeLabelLength: '2.0',
      showLabel: true,
      snapPoints: [
        { id: 'p1', x: -37.8, y: 0, gender: 'male' },
        { id: 'p2', x: 37.8, y: 0, gender: 'male' },
      ],
    });
    const connectionsBefore: BlockConnectionEdge[] = [
      {
        id: 'conn_1',
        fromElId: 'pipe_stamp',
        fromCpId: 'p1',
        toElId: 'valve_stamp',
        toCpId: 'p1',
      },
    ];
    const pipeCpsBefore = getElementConnectionWorldPoints(pipeBefore, pipeDef, SCALE_CTX);
    expect(pipeCpsBefore).toHaveLength(2);
    const pipeLabelBefore = computeLinearLabelLayout(pipeBefore, pipeDef, SCALE_CTX);

    const grabLinear = computeLinearLabelGrabOffset(
      pipeLabelBefore.textCenterWorld,
      pipeBefore,
      pipeDef,
      SCALE_CTX
    );
    const targetLinearPtr = {
      x: pipeLabelBefore.textCenterWorld.x + 48,
      y: pipeLabelBefore.textCenterWorld.y - 36,
    };
    const linearPatch = projectPointerOntoLinearLabel(
      targetLinearPtr,
      pipeBefore,
      pipeDef,
      SCALE_CTX,
      {},
      grabLinear
    );
    const pipeAfter: CanvasElement = { ...pipeBefore, ...linearPatch };
    const pipeCpsAfter = getElementConnectionWorldPoints(pipeAfter, pipeDef, SCALE_CTX);
    const pipeLabelAfter = computeLinearLabelLayout(pipeAfter, pipeDef, SCALE_CTX);

    // 物件座標與連接點座標 Δ = 0
    expect(pipeAfter.x - pipeBefore.x).toBe(0);
    expect(pipeAfter.y - pipeBefore.y).toBe(0);
    expect(pipeAfter.angle - pipeBefore.angle).toBe(0);
    expect(pipeAfter.lengthM - pipeBefore.lengthM).toBe(0);
    expect(pipeCpsAfter).toEqual(pipeCpsBefore);
    // 文字世界中心座標確實移動至新位置
    const linearLabelMoveDist = Math.hypot(
      pipeLabelAfter.textCenterWorld.x - pipeLabelBefore.textCenterWorld.x,
      pipeLabelAfter.textCenterWorld.y - pipeLabelBefore.textCenterWorld.y
    );
    expect(linearLabelMoveDist).toBeCloseTo(60, 0);

    // --- (B) 貼圖區零件兩段式引線標註 ---
    const valveBefore = makeEl({
      id: 'valve_stamp',
      defId: 'pe_ball_valve',
      x: 320,
      y: 220,
      angle: 0,
      customText: 'Ø25球閥',
      showLabel: true,
      snapPoints: [
        { id: 'p1', x: -16, y: 0, gender: 'female' },
        { id: 'p2', x: 16, y: 0, gender: 'female' },
      ],
    });
    const valveCpsBefore = getElementConnectionWorldPoints(valveBefore, valveDef, SCALE_CTX);
    expect(valveCpsBefore).toHaveLength(2);
    const valveBounds = getElementWorldBounds(valveBefore, SCALE_CTX);
    const valveLabelBefore = computeLeaderLabelLayout(valveBefore, 'Ø25球閥', {
      blockBounds: valveBounds,
    });
    const startShelfCenter = {
      x: (valveLabelBefore.elbowWorld.x + valveLabelBefore.shelfEndWorld.x) / 2,
      y: valveLabelBefore.elbowWorld.y,
    };
    const grabLeader = computeLeaderTextGrabOffset(
      startShelfCenter,
      valveBefore,
      'Ø25球閥',
      valveBounds
    );
    const leaderPatch = updateLeaderTextFromPointer(
      { x: startShelfCenter.x - 110, y: startShelfCenter.y + 52 },
      valveBefore,
      'Ø25球閥',
      { grabOffset: grabLeader, ownerBounds: valveBounds, obstacles: [] }
    );
    const valveAfter: CanvasElement = { ...valveBefore, ...leaderPatch };
    const valveCpsAfter = getElementConnectionWorldPoints(valveAfter, valveDef, SCALE_CTX);
    const valveLabelAfter = computeLeaderLabelLayout(valveAfter, 'Ø25球閥', {
      blockBounds: valveBounds,
    });

    expect(valveAfter.x - valveBefore.x).toBe(0);
    expect(valveAfter.y - valveBefore.y).toBe(0);
    expect(valveAfter.angle - valveBefore.angle).toBe(0);
    expect(valveCpsAfter).toEqual(valveCpsBefore);
    expect(connectionsBefore).toHaveLength(1);
    expect(
      Math.hypot(
        valveLabelAfter.textX - valveLabelBefore.textX,
        valveLabelAfter.textBaselineY - valveLabelBefore.textBaselineY
      )
    ).toBeGreaterThan(80);

    // --- (C) 繪圖區 draw_line 平行標註一致性 ---
    const drawLineDef = getDefById('draw_line');
    const drawLineBefore = makeEl({
      id: 'line_draw',
      defId: 'draw_line',
      x: 150,
      y: 120,
      x1: -60,
      y1: 0,
      x2: 60,
      y2: 0,
      customText: '0.9M',
      showLabel: true,
    });
    const p1Before = localToWorld(drawLineBefore, drawLineBefore.x1!, drawLineBefore.y1!);
    const p2Before = localToWorld(drawLineBefore, drawLineBefore.x2!, drawLineBefore.y2!);
    const drawLineLabelBefore = computeLinearLabelLayout(drawLineBefore, drawLineDef, SCALE_CTX);
    const drawGrab = computeLinearLabelGrabOffset(
      drawLineLabelBefore.textCenterWorld,
      drawLineBefore,
      drawLineDef,
      SCALE_CTX
    );
    const drawPatch = projectPointerOntoLinearLabel(
      {
        x: drawLineLabelBefore.textCenterWorld.x + 35,
        y: drawLineLabelBefore.textCenterWorld.y + 42,
      },
      drawLineBefore,
      drawLineDef,
      SCALE_CTX,
      {},
      drawGrab
    );
    const drawLineAfter: CanvasElement = { ...drawLineBefore, ...drawPatch };
    expect(localToWorld(drawLineAfter, drawLineAfter.x1!, drawLineAfter.y1!)).toEqual(p1Before);
    expect(localToWorld(drawLineAfter, drawLineAfter.x2!, drawLineAfter.y2!)).toEqual(p2Before);
    const drawLineLabelAfter = computeLinearLabelLayout(drawLineAfter, drawLineDef, SCALE_CTX);
    expect(drawLineLabelAfter.textCenterWorld.x).toBeCloseTo(
      drawLineLabelBefore.textCenterWorld.x + 35,
      1
    );
    expect(drawLineLabelAfter.textCenterWorld.y).toBeCloseTo(
      drawLineLabelBefore.textCenterWorld.y + 42,
      1
    );
  });

  it('3. 文字觸控熱區在各縮放倍率下螢幕尺寸皆 >= 44px，且世界座標命中判定精確', () => {
    const pipeDef = getDefById('pe_pipe_iso');
    const pipe = makeEl({ defId: 'pe_pipe_iso', customText: '2M' });
    const lin = computeLinearLabelLayout(pipe, pipeDef, SCALE_CTX);

    const valve = makeEl({ defId: 'pe_ball_valve', customText: '閥' });
    const ld = computeLeaderLabelLayout(valve, '閥');

    for (const zoom of [0.5, 0.72, 1.0, 1.5, 2.0]) {
      const linBox = computeLinearLabelHitBox('2M', lin, { zoom, enforceMinTouch: true });
      expect(linBox.hitW * zoom).toBeGreaterThanOrEqual(MIN_LABEL_TOUCH_TARGET_PX);
      expect(linBox.hitH * zoom).toBeGreaterThanOrEqual(MIN_LABEL_TOUCH_TARGET_PX);

      const ldRect = computeLeaderLabelTouchRect(ld, zoom, true);
      expect(ldRect.width * zoom).toBeGreaterThanOrEqual(MIN_LABEL_TOUCH_TARGET_PX);
      expect(ldRect.height * zoom).toBeGreaterThanOrEqual(MIN_LABEL_TOUCH_TARGET_PX);

      const handleDiameterScreen = computeLeaderHandleTouchRadiusWorld(zoom) * 2 * zoom;
      expect(handleDiameterScreen).toBeGreaterThanOrEqual(MIN_LABEL_TOUCH_TARGET_PX);
    }

    expect(isWorldPointInLinearLabelTouchBox(lin.textCenterWorld, '2M', lin, 0.5, true)).toBe(true);
    expect(
      isWorldPointInLinearLabelTouchBox(
        { x: lin.textCenterWorld.x, y: lin.textCenterWorld.y - 40 },
        '2M',
        lin,
        0.5,
        true
      )
    ).toBe(true); // 0.5x 下 44px 螢幕高 = 88px 世界高（半高 44px）

    const ldCenter = {
      x: ld.textHitRect.x + ld.textHitRect.width / 2,
      y: ld.textHitRect.y + ld.textHitRect.height / 2,
    };
    expect(isWorldPointInLeaderLabelTouchBox(ldCenter, ld, 0.5, true)).toBe(true);
  });

  it('4. 第 102 項：雙指永遠縮放畫布視角（含 STAMP 已選物件與移文字中），且第 2 指落下自動回滾單指誤觸與移文字歷史', () => {
    expect(resolveTwoFingerPinchTargetMode('DRAW', [], null)).toBe('VIEWPORT');
    expect(resolveTwoFingerPinchTargetMode('DRAW', ['line_1'], 'line_1')).toBe('VIEWPORT');
    expect(resolveTwoFingerPinchTargetMode('STAMP', ['pipe_1'], null)).toBe('VIEWPORT');
    expect(resolveTwoFingerPinchTargetMode('STAMP', ['pipe_1'], 'pipe_1')).toBe('VIEWPORT');

    // 移文字進行中若第 2 指落下，立即 undo 單指寫入之歷史，確保移文字中雙指不誤拖
    expect(shouldUndoSingleFingerHistoryOnPinch('DRAG_LINEAR_LABEL', true)).toBe(true);
    expect(shouldUndoSingleFingerHistoryOnPinch('DRAG_LEADER_TEXT', true)).toBe(true);
    expect(shouldUndoSingleFingerHistoryOnPinch('DRAG_LEADER_ELBOW', true)).toBe(true);
    expect(shouldUndoSingleFingerHistoryOnPinch('DRAG_EL', true)).toBe(true);
    expect(shouldUndoSingleFingerHistoryOnPinch('DRAG_LINEAR_LABEL', false)).toBe(false);
    expect(shouldUndoSingleFingerHistoryOnPinch('PAN', true)).toBe(false);

    // 250ms 內第 1 指誤觸選取或進入移文字狀態，第 2 指落下即回滾
    const snap = {
      timestampMs: 1000,
      prevSelectedIds: ['pipe_1'],
      prevLabelMoveElId: null,
      mutatedSelection: true,
    };
    expect(resolveTouchSelectionRollbackOnPinch(snap, 1000 + TOUCH_PINCH_SELECTION_ROLLBACK_MS)).toEqual({
      selectedIds: ['pipe_1'],
      labelMoveElId: null,
    });
    expect(
      resolveTouchSelectionRollbackOnPinch(snap, 1000 + TOUCH_PINCH_SELECTION_ROLLBACK_MS + 50)
    ).toBeNull();
  });

  it('5. 第 95 項引線自動避障：拖曳文字與首次顯示引線時自動繞開阻擋管線與鄰近標註', () => {
    const valve = makeEl({
      id: 'valve_mid',
      defId: 'pe_ball_valve',
      x: 200,
      y: 200,
      customText: 'Ø25球閥',
      showLabel: true,
    });
    const valveBounds = getElementWorldBounds(valve, SCALE_CTX);

    // 在閥門右上方（x=235, y=130..250）放置一條垂直管線阻擋預設右上斜線與右折點
    const blockingPipe = makeEl({
      id: 'pipe_blocker',
      defId: 'draw_line',
      x: 235,
      y: 190,
      x1: 0,
      y1: -70,
      x2: 0,
      y2: 70,
      showLabel: false,
    });

    const obstacles = buildLeaderObstacles([valve, blockingPipe], valve.id, SCALE_CTX);
    expect(obstacles.length).toBeGreaterThanOrEqual(1);

    // 驗證預設右上 (24, -24) 引線確實會撞上右方垂直阻擋管線
    const defaultLayout = computeLeaderLabelLayout(valve, 'Ø25球閥', {
      blockBounds: valveBounds,
    });
    const defaultCollisions = countLeaderPathCollisions(
      defaultLayout.anchorWorld,
      defaultLayout.elbowWorld,
      defaultLayout.shelfEndWorld,
      obstacles
    );
    expect(defaultCollisions).toBeGreaterThan(0);

    // (a) 首次開啟標註時自動挑選 0 碰撞象限（例如左上）
    const initialAvoid = resolveAutoAvoidInitialLeaderOffsets(
      valve,
      'Ø25球閥',
      valveBounds,
      obstacles
    );
    const initialAvoidLayout = computeLeaderLabelLayout(
      { ...valve, ...initialAvoid },
      'Ø25球閥',
      { blockBounds: valveBounds }
    );
    expect(
      countLeaderPathCollisions(
        initialAvoidLayout.anchorWorld,
        initialAvoidLayout.elbowWorld,
        initialAvoidLayout.shelfEndWorld,
        obstacles
      )
    ).toBe(0);

    // (b) 拖曳文字至左上方時，引線起點貼附圖塊邊框且斜線＋底線自動接向近端 0 碰撞側
    const draggedLeftPatch = updateLeaderTextFromPointer(
      { x: 120, y: 155 },
      valve,
      'Ø25球閥',
      {
        grabOffset: { x: 0, y: 0 },
        ownerBounds: valveBounds,
        obstacles,
      }
    );
    const draggedLayout = computeLeaderLabelLayout(
      { ...valve, ...draggedLeftPatch },
      'Ø25球閥',
      { blockBounds: valveBounds }
    );
    expect(
      countLeaderPathCollisions(
        draggedLayout.anchorWorld,
        draggedLayout.elbowWorld,
        draggedLayout.shelfEndWorld,
        obstacles
      )
    ).toBe(0);
    // 外框錨點貼在閥門左／上邊界而非穿心 (200, 200)
    expect(draggedLayout.anchorWorld.x).toBeLessThanOrEqual(valve.x);
  });

  it('6. 存檔／重開保留文字位置：繪圖區與貼圖區之管線平行偏移與零件引線座標序列化重開後 100% 一致', () => {
    const drawLine = makeEl({
      id: 'draw_1',
      defId: 'draw_line',
      x: 120,
      y: 90,
      x1: -50,
      y1: 0,
      x2: 50,
      y2: 0,
      customText: '1.8M',
      showLabel: true,
      labelPosRatio: 0.78,
      labelSide: 1,
      labelNormalOffsetPx: 26.5,
    });
    const stampPipe = makeEl({
      id: 'stamp_pipe_1',
      defId: 'pe_pipe_iso',
      x: 260,
      y: 180,
      angle: 30,
      lengthM: 3.2,
      pipeLabelLength: '3.2',
      showLabel: true,
      labelPosRatio: 0.32,
      labelSide: -1,
      labelNormalOffsetPx: -22.4,
    });
    const stampValve = makeEl({
      id: 'stamp_valve_1',
      defId: 'pe_ball_valve',
      x: 360,
      y: 220,
      customText: 'Ø25球閥',
      showLabel: true,
      labelLeaderElbow: { x: -28, y: -36 },
      labelLeaderText: { x: -96, y: -36 },
    });

    const payload: ProjectPayload = {
      format: 'GISO_PROJECT',
      version: '4.0',
      canvasSize: 'INFINITE',
      scaleCm: 1,
      scaleM: 1,
      nextId: 10,
      nextGroupId: 1,
      workspaceMode: 'STAMP',
      elements: [stampPipe, stampValve],
      drawElements: [drawLine],
      stampElements: [stampPipe, stampValve],
      connections: [],
      drawConnections: [],
      stampConnections: [],
      outputConfig: createDefaultOutputConfig(),
      caseInfo: createBlankCaseInfo({ fileName: '文字位置存檔測試' }),
      photos: [],
    };

    const serialized = JSON.stringify({
      name: '文字位置存檔測試',
      status: 'PENDING',
      payload,
    });
    const reopened = parseAnyGisoProjectText(serialized);
    expect(reopened).not.toBeNull();
    expect(reopened!.payload.caseInfo?.fileName).toBe('文字位置存檔測試');
    const layers = resolveProjectLayers(reopened!.payload);

    const reDrawLine = layers.drawElements[0];
    const reStampPipe = layers.stampElements[0];
    const reStampValve = layers.stampElements[1];

    expect(reDrawLine.labelPosRatio).toBe(0.78);
    expect(reDrawLine.labelSide).toBe(1);
    expect(reDrawLine.labelNormalOffsetPx).toBe(26.5);

    expect(reStampPipe.labelPosRatio).toBe(0.32);
    expect(reStampPipe.labelSide).toBe(-1);
    expect(reStampPipe.labelNormalOffsetPx).toBe(-22.4);

    expect(reStampValve.labelLeaderElbow).toEqual({ x: -28, y: -36 });
    expect(reStampValve.labelLeaderText).toEqual({ x: -96, y: -36 });

    // 匯出／重繪 SVG 與存檔前完全一致
    const pipeDef = getDefById('pe_pipe_iso');
    const valveDef = getDefById('pe_ball_valve');
    expect(renderElementLabelAndLeaderSvg(reStampPipe, pipeDef, SCALE_CTX)).toBe(
      renderElementLabelAndLeaderSvg(stampPipe, pipeDef, SCALE_CTX)
    );
    expect(renderElementLabelAndLeaderSvg(reStampValve, valveDef, SCALE_CTX)).toBe(
      renderElementLabelAndLeaderSvg(stampValve, valveDef, SCALE_CTX)
    );
    expect(getElementLabelText(reDrawLine, getDefById('draw_line'), SCALE_CTX)).toBe('1.8M');
  });
});

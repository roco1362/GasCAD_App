import type { CanvasElement } from '../types/element';
import type { DrawTool } from '../types/interaction';
import type { WorkspaceMode } from '../types/project';

/** 第 160 項：附屬標註文字最小螢幕觸控熱區尺寸（px） */
export const MIN_LABEL_TOUCH_TARGET_PX = 44;

/** 第 102 項：雙指落下時回滾第一指誤觸選取／移文字狀態之時間視窗（ms） */
export const TOUCH_PINCH_SELECTION_ROLLBACK_MS = 250;

export type AttachedLabelHandleKind = 'linear' | 'leader-text' | 'leader-elbow';

export type LabelDragInteractionMode =
  | 'DRAG_LINEAR_LABEL'
  | 'DRAG_LEADER_TEXT'
  | 'DRAG_LEADER_ELBOW';

export type AttachedLabelPointerDecision =
  | {
      /** 已處於移文字狀態，按住文字／把手拖曳僅移動文字 */
      kind: 'DRAG_LABEL';
      dragMode: LabelDragInteractionMode;
      nextLabelMoveElId: string;
    }
  | {
      /** 已選取該物件且點在純文字區（未壓到本體或其他物件），立即進入移文字狀態並允許直接只拖文字 */
      kind: 'ENTER_AND_DRAG_LABEL';
      dragMode: LabelDragInteractionMode;
      nextLabelMoveElId: string;
    }
  | {
      /** 已選取該物件但指標同時落在物件本體與 44px 文字區重疊處：拖曳本體仍移物件，短按放開進入移文字狀態 */
      kind: 'ARM_BODY_DRAG_OR_TAP_ENTER_LABEL_MOVE';
      ownerId: string;
    }
  | {
      /** 文字下方存在實際物件幾何本體，穿透交由物件本體選取／拖曳（不擋物件選取） */
      kind: 'PASS_TO_BODY';
      targetBodyElId: string;
      nextLabelMoveElId: null;
    }
  | {
      /** 第 106 項：未選取該物件時只點附屬文字，不啟動選取、不移動任何物件 */
      kind: 'IGNORE_UNSELECTED_LABEL';
      nextLabelMoveElId: null;
    };

export interface ResolveAttachedLabelPointerParams {
  labelOwnerId: string;
  selectedIds: readonly string[];
  isOwnerLocked: boolean;
  labelMoveElId: string | null;
  handleKind: AttachedLabelHandleKind;
  /** 透過 elementsFromPoint 或幾何命中在同座標下方找到的實際物件本體 ID（無則為 null） */
  underlyingBodyElId: string | null;
}

function toLabelDragMode(handleKind: AttachedLabelHandleKind): LabelDragInteractionMode {
  if (handleKind === 'linear') return 'DRAG_LINEAR_LABEL';
  if (handleKind === 'leader-elbow') return 'DRAG_LEADER_ELBOW';
  return 'DRAG_LEADER_TEXT';
}

/**
 * 第 160 項（選項 A）＋ 第 106 項：判定點擊／按住附屬標註文字時的互動分流
 * 1. 先選物件，再點它的文字進入移文字狀態（`labelMoveElId = ownerId`）；拖文字只移文字，物件與接點不動。
 * 2. 未選取該物件時只點文字不啟動選取（106），但若文字下方壓著其他物件本體則穿透選取該物件（不擋物件選取）。
 * 3. 已選取該物件但尚未進入移文字狀態時，若按在物件本體重疊處並拖曳仍移動物件本體；短按放開則進入移文字狀態。
 */
export function resolveAttachedLabelPointerDown(
  params: ResolveAttachedLabelPointerParams
): AttachedLabelPointerDecision {
  const {
    labelOwnerId,
    selectedIds,
    isOwnerLocked,
    labelMoveElId,
    handleKind,
    underlyingBodyElId,
  } = params;

  const isOwnerSingleSelected =
    selectedIds.length === 1 && selectedIds[0] === labelOwnerId && !isOwnerLocked;

  if (!isOwnerSingleSelected) {
    if (underlyingBodyElId) {
      return {
        kind: 'PASS_TO_BODY',
        targetBodyElId: underlyingBodyElId,
        nextLabelMoveElId: null,
      };
    }
    return {
      kind: 'IGNORE_UNSELECTED_LABEL',
      nextLabelMoveElId: null,
    };
  }

  const dragMode = toLabelDragMode(handleKind);

  if (labelMoveElId === labelOwnerId) {
    return {
      kind: 'DRAG_LABEL',
      dragMode,
      nextLabelMoveElId: labelOwnerId,
    };
  }

  if (underlyingBodyElId && underlyingBodyElId !== labelOwnerId) {
    return {
      kind: 'PASS_TO_BODY',
      targetBodyElId: underlyingBodyElId,
      nextLabelMoveElId: null,
    };
  }

  if (underlyingBodyElId === labelOwnerId && handleKind !== 'leader-elbow') {
    return {
      kind: 'ARM_BODY_DRAG_OR_TAP_ENTER_LABEL_MOVE',
      ownerId: labelOwnerId,
    };
  }

  return {
    kind: 'ENTER_AND_DRAG_LABEL',
    dragMode,
    nextLabelMoveElId: labelOwnerId,
  };
}

/**
 * 校驗目前 `labelMoveElId` 是否仍有效；若選取改變、取消選取、多選、切換工具／分區、鎖定或隱藏文字則自動退出。
 */
export function reconcileLabelMoveElId(
  labelMoveElId: string | null,
  context: {
    selectedIds: readonly string[];
    elements: readonly Pick<CanvasElement, 'id' | 'locked' | 'showLabel'>[];
    activeTool: DrawTool;
    workspaceMode: WorkspaceMode;
  }
): string | null {
  if (!labelMoveElId) return null;
  if (context.workspaceMode !== 'DRAW' && context.workspaceMode !== 'STAMP') return null;
  if (context.activeTool !== 'SELECT') return null;
  if (context.selectedIds.length !== 1 || context.selectedIds[0] !== labelMoveElId) return null;
  const target = context.elements.find((el) => el.id === labelMoveElId);
  if (!target || target.locked || target.showLabel !== true) return null;
  return labelMoveElId;
}

/**
 * 處於移文字狀態（`labelMoveElId !== null`）時，禁止「於空白畫布拖曳直接移動選取物件」，
 * 防止手指在文字框邊緣些微偏出時誤把整個物件與接點拖走；點空白放開即退出移文字狀態。
 */
export function shouldAllowEmptySpaceObjectDrag(
  selectedIds: readonly string[],
  labelMoveElId: string | null
): boolean {
  return selectedIds.length > 0 && labelMoveElId === null;
}

/**
 * 計算滿足螢幕最小觸控尺寸（預設 44px）之世界座標長度：
 * `worldSize * zoom >= minScreenPx`（在 `zoom >= 0.25` 範圍內恆成立）。
 */
export function computeMinTouchWorldSize(
  baseWorldSize: number,
  zoom: number,
  minScreenPx = MIN_LABEL_TOUCH_TARGET_PX
): number {
  const safeZoom = Math.max(0.25, Number.isFinite(zoom) && zoom > 0 ? zoom : 1);
  return Math.max(baseWorldSize, minScreenPx / safeZoom);
}

/**
 * 第 102 項：雙指手勢永遠為畫布視角縮放／平移（`'VIEWPORT'`），
 * 即使在貼圖區（`STAMP`）已選取物件或處於移文字狀態，亦絕不旋轉或縮放選取物件。
 */
export function resolveTwoFingerPinchTargetMode(
  _workspaceMode: WorkspaceMode,
  _selectedIds: readonly string[],
  _labelMoveElId: string | null
): 'VIEWPORT' {
  return 'VIEWPORT';
}

export interface TouchSelectionRollbackSnapshot {
  timestampMs: number;
  prevSelectedIds: string[];
  prevLabelMoveElId: string | null;
  mutatedSelection: boolean;
}

/**
 * 第 102 項：當第 2 指在 `TOUCH_PINCH_SELECTION_ROLLBACK_MS` 內落下進入雙指縮放時，
 * 若第 1 指落下瞬間曾改變選取或移文字狀態，回傳應還原的快照。
 */
export function resolveTouchSelectionRollbackOnPinch(
  snapshot: TouchSelectionRollbackSnapshot | null,
  nowMs: number
): { selectedIds: string[]; labelMoveElId: string | null } | null {
  if (!snapshot || !snapshot.mutatedSelection) return null;
  if (nowMs - snapshot.timestampMs > TOUCH_PINCH_SELECTION_ROLLBACK_MS) return null;
  return {
    selectedIds: [...snapshot.prevSelectedIds],
    labelMoveElId: snapshot.prevLabelMoveElId,
  };
}

const SINGLE_FINGER_MUTATING_MODES = new Set<string>([
  'DRAG_EL',
  'DRAG_GROUP',
  'DRAG_LINEAR_LABEL',
  'DRAG_LEADER_ELBOW',
  'DRAG_LEADER_TEXT',
  'RESIZE_PIPE',
  'RESIZE_LINE',
  'RESIZE_CURVE',
  'ROTATE_EL',
]);

/** 第 2 指落下切換為雙指縮放時，判斷單指互動若已寫入歷史快照是否應立即 `undo()` 回滾 */
export function shouldUndoSingleFingerHistoryOnPinch(
  mode: string | null,
  historyPushed: boolean
): boolean {
  return Boolean(historyPushed && mode && SINGLE_FINGER_MUTATING_MODES.has(mode));
}

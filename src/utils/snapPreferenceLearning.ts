import {
  extractSnapCorrectionObservation,
  type SnapPreferenceObservation,
} from '../engine/snapPreferenceMemory';
import { useEditorStore } from '../store/useEditorStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useUiStore } from '../store/useUiStore';

/**
 * 當貼圖區內剛完成吸附的單一圖塊被手動更正（切換出口、旋轉、翻轉鏡射或拖曳改接）後，
 * 檢查更正後的接合狀態是否仍符合公母相容與 6 向導引線規則；若符合則寫入跨專案吸附記憶學習庫。
 */
export function learnSnapCorrectionIfEligible(options?: {
  placedElId?: string;
  preferredTargetElId?: string | null;
  force?: boolean;
  silentToast?: boolean;
}): SnapPreferenceObservation | null {
  const ed = useEditorStore.getState();
  if (ed.workspaceMode !== 'STAMP') return null;

  const ctx = ed.recentSnapContext;
  const targetPlacedId =
    options?.placedElId ?? (ed.selectedIds.length === 1 ? ed.selectedIds[0] : null);
  const matchesRecentCtx = Boolean(ctx && targetPlacedId && ctx.placedElId === targetPlacedId);
  if (!targetPlacedId || (!matchesRecentCtx && !options?.force)) {
    return null;
  }

  const preferredTargetElId =
    options?.preferredTargetElId !== undefined
      ? options.preferredTargetElId
      : matchesRecentCtx
        ? ctx!.targetElId
        : null;

  const lib = useLibraryStore.getState();
  const obs = extractSnapCorrectionObservation({
    placedElId: targetPlacedId,
    preferredTargetElId,
    elements: ed.elements,
    connections: ed.connections,
    customBlocks: lib.customBlocks,
    blockMetadata: lib.blockMetadata,
    scaleCtx: { scaleCm: ed.scaleCm, scaleM: ed.scaleM },
  });

  if (!obs) return null;

  lib.recordSnapPreference(obs);
  if (!options?.silentToast) {
    useUiStore.getState().showToast('已記憶此對接姿態（下次吸附優先套用）');
  }
  return obs;
}

/**
 * 拖曳或從圖塊庫拖放單一圖塊並建立新接續時，更新 recentSnapContext 以便後續旋轉／翻轉啟動記憶學習。
 */
export function trackRecentSnapConnectionForElement(placedElId: string): boolean {
  const ed = useEditorStore.getState();
  if (ed.workspaceMode !== 'STAMP') return false;
  const edge = ed.connections.find(
    (c) => c.fromElId === placedElId || c.toElId === placedElId
  );
  if (!edge) return false;
  const targetElId = edge.fromElId === placedElId ? edge.toElId : edge.fromElId;
  ed.setRecentSnapContext({ placedElId, targetElId });
  return true;
}

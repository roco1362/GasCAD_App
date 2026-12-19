import { getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  CustomBlockRecord,
  GuideDirectionAngle,
  ScaleContext,
  SnapPreferenceCatalog,
  SnapPreferenceEntry,
} from '../types/block';
import type { CanvasElement } from '../types/element';
import type { BlockConnectionEdge } from '../types/project';
import { areGuideAnglesCompatible, isAllowedGuideAngle } from './connectionGuide';
import { areConnectionGendersCompatible } from './connectionPolarity';
import {
  areElementGuidesAllValidSixWay,
  buildLiveGeometricConnections,
  getElementConnectionWorldPoints,
  normalizeAngle360,
} from './connectionTopology';

export const MAX_SNAP_PREFERENCE_ENTRIES = 500;

export interface SnapPreferenceObservation {
  targetDefId: string;
  targetCpId: string;
  targetGuideAngle: GuideDirectionAngle | null;
  sourceDefId: string;
  sourceCpId: string;
  angle: number;
  flipX: boolean;
  flipY: boolean;
}

export interface SnapPreferenceQuery {
  targetDefId: string;
  targetCpId: string;
  targetGuideAngle: GuideDirectionAngle | null;
  sourceDefId: string;
}

export interface SnapPreferenceMatch {
  tier: 'exact' | 'direction';
  entry: SnapPreferenceEntry;
}

function guideKeyToken(angle: GuideDirectionAngle | null | undefined): string {
  return isAllowedGuideAngle(angle) ? String(angle) : 'any';
}

export function buildExactSnapPreferenceKey(
  targetDefId: string,
  targetCpId: string,
  targetGuideAngle: GuideDirectionAngle | null | undefined,
  sourceDefId: string
): string {
  return `exact::${targetDefId}::${targetCpId}::${guideKeyToken(targetGuideAngle)}::${sourceDefId}`;
}

export function buildDirectionSnapPreferenceKey(
  targetGuideAngle: GuideDirectionAngle,
  sourceDefId: string
): string {
  return `dir::${targetGuideAngle}::${sourceDefId}`;
}

function normalizePoseAngle(deg: number): number {
  return normalizeAngle360(Number.isFinite(deg) ? deg : 0);
}

function isSamePose(
  a: { sourceCpId: string; angle: number; flipX: boolean; flipY: boolean },
  b: { sourceCpId: string; angle: number; flipX: boolean; flipY: boolean }
): boolean {
  if (a.sourceCpId !== b.sourceCpId) return false;
  if (Boolean(a.flipX) !== Boolean(b.flipX)) return false;
  if (Boolean(a.flipY) !== Boolean(b.flipY)) return false;
  const a360 = normalizePoseAngle(a.angle);
  const b360 = normalizePoseAngle(b.angle);
  const diff = Math.abs(a360 - b360);
  return Math.min(diff, 360 - diff) <= 0.5;
}

export function matchesSnapPreferencePose(
  candidate: { sourceCpId: string; angle?: number; flipX?: boolean; flipY?: boolean },
  entry: SnapPreferenceEntry
): boolean {
  return isSamePose(
    {
      sourceCpId: candidate.sourceCpId,
      angle: candidate.angle ?? 0,
      flipX: Boolean(candidate.flipX),
      flipY: Boolean(candidate.flipY),
    },
    entry
  );
}

function isValidEntry(raw: unknown): raw is SnapPreferenceEntry {
  if (!raw || typeof raw !== 'object') return false;
  const e = raw as Partial<SnapPreferenceEntry>;
  if (typeof e.key !== 'string' || !e.key) return false;
  if (e.scope !== 'exact' && e.scope !== 'direction') return false;
  if (typeof e.sourceDefId !== 'string' || !e.sourceDefId) return false;
  if (typeof e.sourceCpId !== 'string' || !e.sourceCpId) return false;
  if (typeof e.angle !== 'number' || !Number.isFinite(e.angle)) return false;
  if (e.targetGuideAngle !== null && !isAllowedGuideAngle(e.targetGuideAngle)) return false;
  return true;
}

export function sanitizeSnapPreferenceCatalog(raw: unknown): SnapPreferenceCatalog {
  if (!raw || typeof raw !== 'object') return {};
  const out: SnapPreferenceCatalog = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidEntry(v)) continue;
    out[k] = {
      ...v,
      key: k,
      angle: normalizePoseAngle(v.angle),
      flipX: Boolean(v.flipX),
      flipY: Boolean(v.flipY),
      useCount: Number.isFinite(v.useCount) && v.useCount > 0 ? Math.floor(v.useCount) : 1,
      updatedAt: typeof v.updatedAt === 'string' && v.updatedAt ? v.updatedAt : new Date(0).toISOString(),
    };
  }
  return out;
}

function pruneSnapPreferenceCatalog(catalog: SnapPreferenceCatalog): SnapPreferenceCatalog {
  const entries = Object.values(catalog);
  if (entries.length <= MAX_SNAP_PREFERENCE_ENTRIES) return catalog;
  entries.sort((a, b) => {
    const ta = Date.parse(a.updatedAt) || 0;
    const tb = Date.parse(b.updatedAt) || 0;
    return tb - ta;
  });
  const pruned: SnapPreferenceCatalog = {};
  for (const entry of entries.slice(0, MAX_SNAP_PREFERENCE_ENTRIES)) {
    pruned[entry.key] = entry;
  }
  return pruned;
}

/**
 * 記錄一次「吸附後手動更正」的記憶項目（同步寫入精準層＋同方向泛化層，以最新更正覆寫舊記憶）
 */
export function upsertSnapPreferenceMemory(
  catalog: SnapPreferenceCatalog | undefined,
  obs: SnapPreferenceObservation,
  nowIso = new Date().toISOString()
): SnapPreferenceCatalog {
  if (!obs.targetDefId || !obs.targetCpId || !obs.sourceDefId || !obs.sourceCpId) {
    return catalog || {};
  }

  const next: SnapPreferenceCatalog = { ...(catalog || {}) };
  const normAngle = normalizePoseAngle(obs.angle);
  const normFlipX = Boolean(obs.flipX);
  const normFlipY = Boolean(obs.flipY);
  const normGuide = isAllowedGuideAngle(obs.targetGuideAngle) ? obs.targetGuideAngle : null;

  const exactKey = buildExactSnapPreferenceKey(
    obs.targetDefId,
    obs.targetCpId,
    normGuide,
    obs.sourceDefId
  );
  const prevExact = next[exactKey];
  const exactUseCount =
    prevExact &&
    isSamePose(prevExact, {
      sourceCpId: obs.sourceCpId,
      angle: normAngle,
      flipX: normFlipX,
      flipY: normFlipY,
    })
      ? prevExact.useCount + 1
      : 1;

  next[exactKey] = {
    key: exactKey,
    scope: 'exact',
    targetDefId: obs.targetDefId,
    targetCpId: obs.targetCpId,
    targetGuideAngle: normGuide,
    sourceDefId: obs.sourceDefId,
    sourceCpId: obs.sourceCpId,
    angle: normAngle,
    flipX: normFlipX,
    flipY: normFlipY,
    useCount: exactUseCount,
    updatedAt: nowIso,
  };

  if (normGuide !== null) {
    const dirKey = buildDirectionSnapPreferenceKey(normGuide, obs.sourceDefId);
    const prevDir = next[dirKey];
    const dirUseCount =
      prevDir &&
      isSamePose(prevDir, {
        sourceCpId: obs.sourceCpId,
        angle: normAngle,
        flipX: normFlipX,
        flipY: normFlipY,
      })
        ? prevDir.useCount + 1
        : 1;

    next[dirKey] = {
      key: dirKey,
      scope: 'direction',
      targetGuideAngle: normGuide,
      sourceDefId: obs.sourceDefId,
      sourceCpId: obs.sourceCpId,
      angle: normAngle,
      flipX: normFlipX,
      flipY: normFlipY,
      useCount: dirUseCount,
      updatedAt: nowIso,
    };
  }

  return pruneSnapPreferenceCatalog(next);
}

/**
 * 查詢兩層記憶匹配：
 * 1. 第 1 優先（exact）：同基準圖塊 + 同出口 + 同世界導引方向 + 同新圖塊
 * 2. 第 2 優先（direction）：任意基準圖塊 + 同世界導引方向 + 同新圖塊
 */
export function findPreferredSnapMatch(
  catalog: SnapPreferenceCatalog | undefined,
  query: SnapPreferenceQuery
): SnapPreferenceMatch | null {
  if (!catalog) return null;
  const normGuide = isAllowedGuideAngle(query.targetGuideAngle) ? query.targetGuideAngle : null;

  const exactKey = buildExactSnapPreferenceKey(
    query.targetDefId,
    query.targetCpId,
    normGuide,
    query.sourceDefId
  );
  const exact = catalog[exactKey];
  if (exact && isValidEntry(exact)) {
    return { tier: 'exact', entry: exact };
  }

  if (normGuide !== null) {
    const dirKey = buildDirectionSnapPreferenceKey(normGuide, query.sourceDefId);
    const dir = catalog[dirKey];
    if (dir && isValidEntry(dir)) {
      return { tier: 'direction', entry: dir };
    }
  }

  return null;
}

/** 計算記憶庫中「精準配對」與總筆數（供設定頁顯示） */
export function countSnapPreferenceEntries(catalog: SnapPreferenceCatalog | undefined): {
  exactCount: number;
  directionCount: number;
  totalCount: number;
} {
  if (!catalog) return { exactCount: 0, directionCount: 0, totalCount: 0 };
  let exactCount = 0;
  let directionCount = 0;
  for (const entry of Object.values(catalog)) {
    if (!isValidEntry(entry)) continue;
    if (entry.scope === 'exact') exactCount += 1;
    else directionCount += 1;
  }
  return { exactCount, directionCount, totalCount: exactCount + directionCount };
}

/** 合併兩份記憶庫（同一 key 以 updatedAt 較新者為準） */
export function mergeSnapPreferenceCatalogs(
  primary: SnapPreferenceCatalog | undefined,
  secondary: SnapPreferenceCatalog | undefined
): SnapPreferenceCatalog {
  const cleanPrimary = sanitizeSnapPreferenceCatalog(primary);
  const cleanSecondary = sanitizeSnapPreferenceCatalog(secondary);
  const merged: SnapPreferenceCatalog = { ...cleanSecondary };

  for (const [key, entry] of Object.entries(cleanPrimary)) {
    const existing = merged[key];
    if (!existing) {
      merged[key] = entry;
      continue;
    }
    const tp = Date.parse(entry.updatedAt) || 0;
    const ts = Date.parse(existing.updatedAt) || 0;
    if (tp >= ts) {
      merged[key] = entry;
    }
  }

  return pruneSnapPreferenceCatalog(merged);
}

/**
 * 從畫布目前實際接合狀態擷取單一更正圖塊（placedElId）的合法吸附記憶觀察值：
 * - 優先配對與 preferredTargetElId 之間的即時幾何接續邊
 * - 僅當雙方極性相容、6 向導引線共線對向、且雙方所有端點皆符合 6 向時才回傳觀察值
 */
export function extractSnapCorrectionObservation(params: {
  placedElId: string;
  preferredTargetElId?: string | null;
  elements: CanvasElement[];
  connections: BlockConnectionEdge[];
  customBlocks?: CustomBlockRecord[];
  blockMetadata?: Record<string, BlockAttributesConfig>;
  scaleCtx: ScaleContext;
}): SnapPreferenceObservation | null {
  const {
    placedElId,
    preferredTargetElId,
    elements,
    customBlocks = [],
    blockMetadata = {},
    scaleCtx,
  } = params;

  const elMap = new Map(elements.map((e) => [e.id, e]));
  const placedEl = elMap.get(placedElId);
  if (!placedEl) return null;

  const placedDef = getDefById(placedEl.defId, customBlocks);
  if (!placedDef || placedDef.isDrawShape || placedDef.isFrame) return null;

  const placedPts = getElementConnectionWorldPoints(placedEl, placedDef, scaleCtx, blockMetadata);
  if (placedPts.length === 0 || !areElementGuidesAllValidSixWay(placedPts)) return null;

  const liveConns = buildLiveGeometricConnections(
    elements,
    customBlocks,
    blockMetadata,
    scaleCtx,
    2.5
  );

  const touching = liveConns.filter(
    (edge) => edge.fromElId === placedElId || edge.toElId === placedElId
  );
  if (touching.length === 0) return null;

  // 若指定了原基準圖塊且仍相接，優先學習與它的對接關係
  const chosenEdge =
    (preferredTargetElId
      ? touching.find(
          (edge) =>
            edge.fromElId === preferredTargetElId || edge.toElId === preferredTargetElId
        )
      : undefined) ?? touching[0];

  const isFromPlaced = chosenEdge.fromElId === placedElId;
  const targetElId = isFromPlaced ? chosenEdge.toElId : chosenEdge.fromElId;
  const targetCpId = isFromPlaced ? chosenEdge.toCpId : chosenEdge.fromCpId;
  const sourceCpId = isFromPlaced ? chosenEdge.fromCpId : chosenEdge.toCpId;

  const targetEl = elMap.get(targetElId);
  if (!targetEl) return null;
  const targetDef = getDefById(targetEl.defId, customBlocks);
  if (!targetDef || targetDef.isDrawShape || targetDef.isFrame) return null;

  const targetPts = getElementConnectionWorldPoints(targetEl, targetDef, scaleCtx, blockMetadata);
  if (targetPts.length === 0 || !areElementGuidesAllValidSixWay(targetPts)) return null;

  const targetCp = targetPts.find((p) => p.id === targetCpId);
  const sourceCp = placedPts.find((p) => p.id === sourceCpId);
  if (!targetCp || !sourceCp) return null;

  if (!areConnectionGendersCompatible(targetCp.gender, sourceCp.gender)) return null;
  if (!areGuideAnglesCompatible(targetCp.guideAngle, sourceCp.guideAngle)) return null;

  return {
    targetDefId: targetEl.defId,
    targetCpId: targetCp.id,
    targetGuideAngle: isAllowedGuideAngle(targetCp.guideAngle) ? targetCp.guideAngle : null,
    sourceDefId: placedEl.defId,
    sourceCpId: sourceCp.id,
    angle: normalizePoseAngle(placedEl.angle || 0),
    flipX: Boolean(placedEl.flipX),
    flipY: Boolean(placedEl.flipY),
  };
}

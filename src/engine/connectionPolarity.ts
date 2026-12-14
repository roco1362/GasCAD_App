import type {
  BlockAttributesConfig,
  BlockDef,
  ConnectionGender,
  ConnectionPoint,
  CustomBlockRecord,
} from '../types/block';

export interface PolarityClassificationContext {
  id?: string;
  name?: string;
  category?: string;
  isResizablePipe?: boolean;
}

export interface AutoClassifiedBlockSummary {
  id: string;
  name: string;
  source: 'builtin' | 'custom';
  pointCount: number;
  genders: ConnectionGender[];
}

const STRAIGHT_PIPE_RE = /(直管|管段|pipe)/i;
const FITTING_EXCLUDE_FROM_PIPE_RE =
  /(補心|彎頭|彎管|三通|四通|大小頭|套管|由令|管帽|閥|考克|整壓|瓦斯表|軟管|鞍座|法蘭|接頭|雙線管口|組合)/i;
const MIXED_MALE_FEMALE_RE = /(內外牙|街頭|street\s*elbow|補心|bushing)/i;
const MALE_THREAD_PORT_RE = /(外牙考克|表接頭|外牙)/i;
const GENERAL_FITTING_RE =
  /(彎頭|彎管|elbow|三通|tee|四通|cross|大小頭|reducer|套管|由令|coupling|socket|管帽|cap|saddle|鞍座|法蘭|flange|雙線管口|接頭|組合)/i;
const VALVE_EQUIPMENT_RE =
  /(球塞閥|凡而|valve|考克|cock|整壓器|regulator|瓦斯表|meter|防震軟管|hose)/i;

/**
 * 依天然氣管件接頭工程實務規則，計算圖塊各吸附點的預設極性（male 公 / female 母）：
 * 1. 直管類（isResizablePipe 或直管名稱）：全部預設 male（公）
 * 2. 內外牙彎頭／內外牙三通／街頭彎頭／補心：第 1 點設 male（外牙插口），其餘設 female（內牙承口）
 * 3. 外牙接頭（外牙考克、表接頭等）：若含「表接頭」或「外牙」且非「內外牙」，第 1 點或全體設 male
 * 4. 一般管件（彎頭、三通、四通、大小頭、套管／由令、管帽）：全部預設 female（母）
 * 5. 凡而／閥件／設備（球塞閥、考克、整壓器、瓦斯表、防震軟管）：預設 female（母）
 * 6. 無法明確判斷：1 個點預設 male（公），2 個以上預設 female（母）
 */
export function classifyBlockConnectionGenders(
  ctx: PolarityClassificationContext,
  pointCount: number
): ConnectionGender[] {
  if (pointCount <= 0) return [];

  const name = (ctx.name || '').trim();
  const id = (ctx.id || '').trim();
  const combined = `${name} ${id}`;

  // 1. 直管類：兩端皆為公（Male）
  if (
    ctx.isResizablePipe ||
    (STRAIGHT_PIPE_RE.test(combined) && !FITTING_EXCLUDE_FROM_PIPE_RE.test(combined))
  ) {
    return Array.from({ length: pointCount }, () => 'male');
  }

  // 2. 內外牙 / 街頭 / 補心：一端外牙（公）＋其餘內牙（母）
  if (MIXED_MALE_FEMALE_RE.test(combined)) {
    return Array.from({ length: pointCount }, (_, idx) => (idx === 0 ? 'male' : 'female'));
  }

  // 3. 外牙考克 / 表接頭等明確外牙端
  if (MALE_THREAD_PORT_RE.test(combined)) {
    if (pointCount === 1) return ['male'];
    return Array.from({ length: pointCount }, (_, idx) => (idx === 0 ? 'male' : 'female'));
  }

  // 4. 一般管件類（承口端）：預設皆為母（Female）
  if (GENERAL_FITTING_RE.test(combined)) {
    return Array.from({ length: pointCount }, () => 'female');
  }

  // 5. 凡而 / 閥件 / 設備類（一般內牙）：預設皆為母（Female）
  if (VALVE_EQUIPMENT_RE.test(combined)) {
    return Array.from({ length: pointCount }, () => 'female');
  }

  // 6. 無法明確判斷的圖塊
  if (pointCount === 1) return ['male'];
  return Array.from({ length: pointCount }, () => 'female');
}

export function normalizeConnectionGender(
  gender: unknown,
  fallback: ConnectionGender = 'female'
): ConnectionGender {
  return gender === 'male' || gender === 'female' ? gender : fallback;
}

/**
 * 判斷兩個接續點極性是否相容（公 ↔ 母相吸、同性相斥；任一方未設定極性時向後相容允許對接）
 */
export function areConnectionGendersCompatible(
  a?: ConnectionGender,
  b?: ConnectionGender
): boolean {
  if ((a === 'male' || a === 'female') && (b === 'male' || b === 'female')) {
    return a !== b;
  }
  return true;
}

/**
 * 為單一圖塊的 connectionPoints 補齊缺少的 gender 屬性（不覆寫使用者已手動設定的極性）
 */
export function ensureConnectionPointGenders(
  points: ConnectionPoint[] | undefined,
  ctx: PolarityClassificationContext
): { points: ConnectionPoint[]; changed: boolean } {
  if (!Array.isArray(points) || points.length === 0) {
    return { points: Array.isArray(points) ? points : [], changed: false };
  }

  const defaults = classifyBlockConnectionGenders(ctx, points.length);
  let changed = false;

  const nextPoints = points.map((cp, idx) => {
    if (cp.gender === 'male' || cp.gender === 'female') {
      return cp;
    }
    changed = true;
    return {
      ...cp,
      gender: defaults[idx] ?? 'female',
    };
  });

  return { points: changed ? nextPoints : points, changed };
}

/**
 * 批次遷移圖庫資料中的 customBlocks 與 blockMetadata，補齊所有既有吸附點的預設公／母極性
 */
export function migrateLibraryConnectionGenders<
  T extends {
    customBlocks?: CustomBlockRecord[];
    blockMetadata?: Record<string, BlockAttributesConfig>;
  },
>(
  payload: T,
  builtinDefs: BlockDef[] = []
): {
  payload: T;
  changed: boolean;
  summaries: AutoClassifiedBlockSummary[];
} {
  const builtinById = new Map(builtinDefs.map((b) => [b.id, b]));
  const summaries: AutoClassifiedBlockSummary[] = [];
  let changed = false;

  const nextCustomBlocks = Array.isArray(payload.customBlocks)
    ? payload.customBlocks.map((cb) => {
        if (!cb || !Array.isArray(cb.connectionPoints) || cb.connectionPoints.length === 0) {
          return cb;
        }
        const res = ensureConnectionPointGenders(cb.connectionPoints, {
          id: cb.id,
          name: cb.name,
          category: cb.category,
          isResizablePipe: cb.isResizablePipe,
        });
        if (res.changed) {
          changed = true;
          summaries.push({
            id: cb.id,
            name: cb.name,
            source: 'custom',
            pointCount: res.points.length,
            genders: res.points.map((p) => p.gender || 'female'),
          });
          return {
            ...cb,
            connectionPoints: res.points,
          };
        }
        return cb;
      })
    : payload.customBlocks;

  let nextBlockMetadata = payload.blockMetadata;
  if (payload.blockMetadata && typeof payload.blockMetadata === 'object') {
    const outMeta: Record<string, BlockAttributesConfig> = {};
    let metaChanged = false;

    for (const [id, meta] of Object.entries(payload.blockMetadata)) {
      if (!meta || !Array.isArray(meta.connectionPoints) || meta.connectionPoints.length === 0) {
        outMeta[id] = meta;
        continue;
      }
      const builtin = builtinById.get(id);
      const custom = Array.isArray(nextCustomBlocks)
        ? nextCustomBlocks.find((c) => c?.id === id)
        : undefined;
      const resolvedName = meta.name || builtin?.name || custom?.name || id;
      const resolvedCategory = meta.category || builtin?.category || custom?.category;
      const resolvedResizable =
        meta.isResizablePipe ?? builtin?.isResizablePipe ?? custom?.isResizablePipe ?? false;

      const res = ensureConnectionPointGenders(meta.connectionPoints, {
        id,
        name: resolvedName,
        category: resolvedCategory,
        isResizablePipe: resolvedResizable,
      });

      if (res.changed) {
        metaChanged = true;
        changed = true;
        summaries.push({
          id,
          name: resolvedName,
          source: builtin ? 'builtin' : 'custom',
          pointCount: res.points.length,
          genders: res.points.map((p) => p.gender || 'female'),
        });
        outMeta[id] = {
          ...meta,
          connectionPoints: res.points,
        };
      } else {
        outMeta[id] = meta;
      }
    }

    if (metaChanged) {
      nextBlockMetadata = outMeta;
    }
  }

  if (!changed) {
    return { payload, changed: false, summaries: [] };
  }

  return {
    payload: {
      ...payload,
      ...(Array.isArray(payload.customBlocks) ? { customBlocks: nextCustomBlocks } : {}),
      ...(payload.blockMetadata ? { blockMetadata: nextBlockMetadata } : {}),
    },
    changed: true,
    summaries,
  };
}

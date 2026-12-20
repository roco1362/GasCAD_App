import { Layers, SlidersHorizontal, Tag, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getDefById } from '../../data/blocks';
import {
  isValidPartCodePrefix,
  normalizePartCodeSegment,
  sanitizePartCodePrefixInput,
  splitLegacyPartCode,
} from '../../engine/materialCatalog';
import {
  getOrderedLibraryCategories,
  resolveEffectiveBlockDef,
  useLibraryStore,
} from '../../store/useLibraryStore';
import type { BlockMeasureMode, LibraryCategoryId } from '../../types/block';

export type BlockAttributesModalTarget =
  | { kind: 'block'; defId: string }
  | { kind: 'group'; groupId: string };

interface BlockAttributesModalProps {
  target: BlockAttributesModalTarget | null;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

interface BlockBasicAttributesFormProps {
  target: BlockAttributesModalTarget;
  onSaved?: (message: string) => void;
}

export function BlockBasicAttributesForm({ target, onSaved }: BlockBasicAttributesFormProps) {
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const deletedBuiltinCategoryIds = useLibraryStore((s) => s.deletedBuiltinCategoryIds);
  const categoryListOrder = useLibraryStore((s) => s.categoryListOrder);
  const updateBlockMetadata = useLibraryStore((s) => s.updateBlockMetadata);
  const updateBlockGroupBaseAttributes = useLibraryStore((s) => s.updateBlockGroupBaseAttributes);

  const categoryOptions = useMemo(
    () =>
      getOrderedLibraryCategories(
        customCategories,
        deletedBuiltinCategoryIds,
        categoryListOrder
      ),
    [customCategories, deletedBuiltinCategoryIds, categoryListOrder]
  );

  const ownerGroup = useMemo(() => {
    if (target.kind === 'group') {
      return blockGroups.find((g) => g.id === target.groupId) || null;
    }
    return blockGroups.find((g) => g.memberIds.includes(target.defId)) || null;
  }, [target, blockGroups]);

  const resolvedBlock = useMemo(() => {
    if (target.kind === 'block') {
      const base = getDefById(target.defId, customBlocks);
      if (!base) return null;
      return resolveEffectiveBlockDef(base, blockMetadata, blockGroups);
    }
    const coverId = ownerGroup?.memberIds[0];
    if (!coverId) return null;
    const base = getDefById(coverId, customBlocks);
    if (!base) return null;
    return resolveEffectiveBlockDef(base, blockMetadata, blockGroups);
  }, [target, ownerGroup, customBlocks, blockMetadata, blockGroups]);

  const [name, setName] = useState('');
  const [partCodePrefix, setPartCodePrefix] = useState('');
  const [prefixError, setPrefixError] = useState<string | null>(null);
  const [category, setCategory] = useState<Exclude<LibraryCategoryId, 'FAVORITES'> | ''>('');
  const [measureMode, setMeasureMode] = useState<BlockMeasureMode>('UNIT');

  const storedNameRef = useRef('');
  const storedPrefixRef = useRef('');

  useEffect(() => {
    if (target.kind === 'group') {
      if (!ownerGroup) return;

      const nextName =
        ownerGroup.name !== undefined ? ownerGroup.name.trim() : resolvedBlock?.name || '';
      setName(nextName);
      storedNameRef.current = nextName;

      const legacy = splitLegacyPartCode(resolvedBlock?.partCode);
      const nextPrefix = sanitizePartCodePrefixInput(
        normalizePartCodeSegment(
          ownerGroup.partCodePrefix !== undefined
            ? ownerGroup.partCodePrefix
            : resolvedBlock?.partCodePrefix || legacy.prefix
        )
      );
      setPartCodePrefix(nextPrefix);
      storedPrefixRef.current = nextPrefix;
      setPrefixError(null);

      const validCat: Exclude<LibraryCategoryId, 'FAVORITES'> | '' =
        ownerGroup.baseCategory !== undefined
          ? ownerGroup.baseCategory
          : ownerGroup.category && ownerGroup.category !== 'FAVORITES'
            ? (ownerGroup.category as Exclude<LibraryCategoryId, 'FAVORITES'>)
            : '';
      setCategory(validCat);
      setMeasureMode(
        ownerGroup.measureMode ||
          resolvedBlock?.measureMode ||
          (resolvedBlock?.isResizablePipe || resolvedBlock?.isScalablePipe ? 'METER' : 'UNIT')
      );
      return;
    }

    if (resolvedBlock) {
      const meta = blockMetadata[resolvedBlock.id];

      const nextName = resolvedBlock.name || '';
      setName(nextName);
      storedNameRef.current = nextName;

      const legacy = splitLegacyPartCode(resolvedBlock.partCode);
      const nextPrefix = sanitizePartCodePrefixInput(
        normalizePartCodeSegment(resolvedBlock.partCodePrefix || legacy.prefix)
      );
      setPartCodePrefix(nextPrefix);
      storedPrefixRef.current = nextPrefix;
      setPrefixError(null);

      let validCat: Exclude<LibraryCategoryId, 'FAVORITES'> | '' = '';
      if (meta?.baseCategory !== undefined) {
        validCat = meta.baseCategory;
      } else if (meta?.category !== undefined) {
        validCat = meta.category;
      } else if (ownerGroup?.baseCategory !== undefined) {
        validCat = ownerGroup.baseCategory;
      } else if (
        resolvedBlock.category &&
        resolvedBlock.category !== '_DRAW_' &&
        resolvedBlock.category !== 'FAVORITES'
      ) {
        validCat = resolvedBlock.category as Exclude<LibraryCategoryId, 'FAVORITES'>;
      }
      setCategory(validCat);
      setMeasureMode(
        resolvedBlock.measureMode ||
          (resolvedBlock.isResizablePipe || resolvedBlock.isScalablePipe ? 'METER' : 'UNIT')
      );
    }
  }, [target, ownerGroup, resolvedBlock, blockGroups, blockMetadata, categoryOptions]);

  if (target.kind === 'group' && !ownerGroup) return null;
  if (target.kind === 'block' && !resolvedBlock) return null;

  const isGroupTarget = target.kind === 'group';

  const persistPatch = (
    patch: {
      name?: string;
      partCodePrefix?: string;
      baseCategory?: Exclude<LibraryCategoryId, 'FAVORITES'> | '';
      measureMode?: BlockMeasureMode;
    },
    toastMessage?: string
  ) => {
    if (isGroupTarget && ownerGroup) {
      updateBlockGroupBaseAttributes(ownerGroup.id, patch);
    } else if (resolvedBlock) {
      const nextBaseCat = patch.baseCategory;
      const shouldUpdateSidebarCategory =
        nextBaseCat !== undefined &&
        nextBaseCat !== '' &&
        (!ownerGroup || nextBaseCat === ownerGroup.category);
      updateBlockMetadata(resolvedBlock.id, {
        ...patch,
        ...(shouldUpdateSidebarCategory && nextBaseCat ? { category: nextBaseCat } : {}),
      });
    }

    if (toastMessage) {
      onSaved?.(toastMessage);
    }
  };

  const commitName = () => {
    const trimmed = name.trim();
    if (trimmed === storedNameRef.current) return;
    storedNameRef.current = trimmed;
    setName(trimmed);
    persistPatch(
      { name: trimmed },
      trimmed ? `已儲存名稱「${trimmed}」` : '已清除名稱（未集齊 6 屬性將視為既設）'
    );
  };

  const commitPrefix = () => {
    const clean = sanitizePartCodePrefixInput(normalizePartCodeSegment(partCodePrefix));
    setPartCodePrefix(clean);
    if (clean && !isValidPartCodePrefix(clean)) {
      setPrefixError('格式錯誤：請輸入 1 碼大寫英文 + 2 碼數字（例：A01）');
      return;
    }
    setPrefixError(null);
    if (clean === storedPrefixRef.current) return;
    storedPrefixRef.current = clean;
    persistPatch(
      { partCodePrefix: clean },
      clean ? `已儲存物料編號-前3碼「${clean}」` : '已清除物料編號-前3碼'
    );
  };

  return (
    <div className="space-y-3 text-xs">
      {/* 群組繼承說明 */}
      {isGroupTarget && ownerGroup && (
        <div className="rounded-xl bg-indigo-50/90 border border-indigo-200/80 px-3 py-2 text-[11px] text-indigo-800 leading-relaxed">
          群內全部 <strong className="font-mono">{ownerGroup.memberIds.length}</strong> 個圖塊將即時同步套用以下 4 項基礎屬性（變更即自動回存，個別圖塊日後仍可獨立微調）。
        </div>
      )}
          {!isGroupTarget && ownerGroup && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5 text-[11px] text-slate-600 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>
                此圖塊屬於圖塊群「<strong>{ownerGroup.name || '未命名群組'}</strong>」，此處修改僅套用於本圖塊並即時回存。
              </span>
            </div>
          )}

          {/* 基礎物料屬性（4 項・即時自動回存，皆可自由填寫或留白） */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-blue-600" />
                <span>基礎物料屬性（4 項・即時自動回存）</span>
              </span>
              <span className="text-[10px] text-slate-400">例：GIP管 / A01 / GIP / M</span>
            </div>

            {/* 1. 名稱 + 2. 物料編號-前3碼 */}
            <div className="grid grid-cols-5 gap-2">
              <div className="col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  1. 名稱
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitName();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setName(storedNameRef.current);
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="例：英制PE管（可留白）"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  2. 物料編號-前3碼
                </label>
                <input
                  type="text"
                  maxLength={3}
                  value={partCodePrefix}
                  onChange={(e) => {
                    const next = sanitizePartCodePrefixInput(e.target.value);
                    setPartCodePrefix(next);
                    if (prefixError && (!next || isValidPartCodePrefix(next))) {
                      setPrefixError(null);
                    }
                  }}
                  onBlur={commitPrefix}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitPrefix();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setPartCodePrefix(storedPrefixRef.current);
                      setPrefixError(null);
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="例：G01"
                  aria-invalid={Boolean(prefixError)}
                  className={`w-full px-2.5 py-1.5 rounded-lg border bg-white text-xs font-mono uppercase focus:outline-none focus:ring-2 ${
                    prefixError
                      ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500 focus:ring-rose-500/25'
                      : 'border-slate-300 focus:ring-blue-500/25 focus:border-blue-500'
                  }`}
                />
              </div>
            </div>
            {prefixError && (
              <p className="text-[11px] font-semibold text-rose-600 -mt-1">{prefixError}</p>
            )}

            {/* 3. 分類 + 4. 單位（只 / M） */}
            <div className="grid grid-cols-5 gap-2">
              <div className="col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  3. 分類
                </label>
                <select
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value as Exclude<LibraryCategoryId, 'FAVORITES'> | '';
                    setCategory(nextCat);
                    persistPatch({ baseCategory: nextCat });
                  }}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                >
                  <option value="">（未指定）</option>
                  {categoryOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  4. 單位
                </label>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMeasureMode('UNIT');
                      persistPatch({ measureMode: 'UNIT' });
                    }}
                    className={`py-1.5 rounded-lg border text-xs font-bold transition ${
                      measureMode === 'UNIT'
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    只
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMeasureMode('METER');
                      persistPatch({ measureMode: 'METER' });
                    }}
                    className={`py-1.5 rounded-lg border text-xs font-bold transition ${
                      measureMode === 'METER'
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    M
                  </button>
                </div>
              </div>
            </div>

            <p className="text-[10.5px] text-slate-500 leading-relaxed pt-1 border-t border-slate-200/70">
              4 項基礎屬性皆可自由填寫或留白；於貼圖區補齊規格與後 6 碼、完整集齊全部 6 項屬性時，系統自動判定為「<strong className="text-slate-700">新設零件</strong>」並計入材料表，其餘一律視為「<strong className="text-slate-700">既設</strong>」。
            </p>
          </div>
    </div>
  );
}

export function BlockAttributesModal({ target, onClose, onSaved }: BlockAttributesModalProps) {
  if (!target) return null;
  const isGroupTarget = target.kind === 'group';

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-1.5 min-w-0">
            {isGroupTarget ? (
              <Layers className="w-4 h-4 text-indigo-600 shrink-0" />
            ) : (
              <SlidersHorizontal className="w-4 h-4 text-blue-600 shrink-0" />
            )}
            <h3 className="text-sm font-bold text-slate-800 truncate">
              {isGroupTarget ? '編輯圖塊群屬性' : '編輯圖塊屬性'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉"
            className="text-slate-400 hover:text-slate-700 p-0.5 rounded-lg hover:bg-slate-200/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-[82vh] overflow-y-auto">
          <BlockBasicAttributesForm target={target} onSaved={onSaved} />
        </div>
      </div>
    </div>
  );
}

import { Layers, RotateCcw, SlidersHorizontal, Tag, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ELEMENT_COLOR_PRESETS } from '../../constants/canvas';
import { LIBRARY_CATEGORIES } from '../../constants/categories';
import { getDefById } from '../../data/blocks';
import {
  COMMON_SPEC_PRESETS,
  combinePartCode,
  isValidPartCodePrefix,
  isValidPartCodeSuffix,
  lookupSpecBySuffix,
  lookupSuffixBySpec,
  normalizePartCodeSegment,
  normalizeSpecKey,
  resolveBlockHasMaterialAttrs,
  sanitizePartCodePrefixInput,
  sanitizePartCodeSuffixInput,
  splitLegacyPartCode,
} from '../../engine/materialCatalog';
import { resolveEffectiveBlockDef, useLibraryStore } from '../../store/useLibraryStore';
import type { BlockMeasureMode, LibraryCategoryId } from '../../types/block';

export type BlockAttributesModalTarget =
  | { kind: 'block'; defId: string }
  | { kind: 'group'; groupId: string };

interface BlockAttributesModalProps {
  target: BlockAttributesModalTarget | null;
  onClose: () => void;
  onSaved?: (message: string) => void;
}

const OTHER_SWATCHES = ELEMENT_COLOR_PRESETS.filter((p) => p.role === 'OTHER');

export function BlockAttributesModal({ target, onClose, onSaved }: BlockAttributesModalProps) {
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const deletedBuiltinCategoryIds = useLibraryStore((s) => s.deletedBuiltinCategoryIds);
  const specSuffixCatalog = useLibraryStore((s) => s.specSuffixCatalog);
  const updateBlockMetadata = useLibraryStore((s) => s.updateBlockMetadata);
  const updateBlockGroupBaseAttributes = useLibraryStore((s) => s.updateBlockGroupBaseAttributes);
  const recordSpecSuffixMapping = useLibraryStore((s) => s.recordSpecSuffixMapping);

  const categoryOptions = useMemo(() => {
    const builtins = LIBRARY_CATEGORIES.filter(
      (c) => c.id !== 'FAVORITES' && !deletedBuiltinCategoryIds.includes(c.id)
    ).map((c) => ({ id: c.id as Exclude<LibraryCategoryId, 'FAVORITES'>, label: c.shortLabel }));
    const customs = customCategories.map((c) => ({
      id: c.id as Exclude<LibraryCategoryId, 'FAVORITES'>,
      label: c.name,
    }));
    return [...builtins, ...customs];
  }, [customCategories, deletedBuiltinCategoryIds]);

  const ownerGroup = useMemo(() => {
    if (!target) return null;
    if (target.kind === 'group') {
      return blockGroups.find((g) => g.id === target.groupId) || null;
    }
    return blockGroups.find((g) => g.memberIds.includes(target.defId)) || null;
  }, [target, blockGroups]);

  const resolvedBlock = useMemo(() => {
    if (!target) return null;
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

  const [hasMaterialAttrs, setHasMaterialAttrs] = useState(true);
  const [name, setName] = useState('');
  const [partCodePrefix, setPartCodePrefix] = useState('');
  const [partCodeSuffix, setPartCodeSuffix] = useState('');
  const [spec, setSpec] = useState('');
  const [prefixError, setPrefixError] = useState<string | null>(null);
  const [suffixError, setSuffixError] = useState<string | null>(null);
  const [defaultColor, setDefaultColor] = useState<string>('');
  const [category, setCategory] = useState<Exclude<LibraryCategoryId, 'FAVORITES'>>('PE');
  const [measureMode, setMeasureMode] = useState<BlockMeasureMode>('UNIT');

  const storedNameRef = useRef('');
  const storedPrefixRef = useRef('');
  const storedSuffixRef = useRef('');
  const storedSpecRef = useRef('');

  useEffect(() => {
    if (!target) return;
    const fallbackCat = categoryOptions[0]?.id || 'PE';

    if (target.kind === 'group') {
      if (!ownerGroup) return;
      const inferredHasAttrs =
        ownerGroup.hasMaterialAttrs !== undefined
          ? Boolean(ownerGroup.hasMaterialAttrs)
          : resolvedBlock
            ? resolveBlockHasMaterialAttrs(resolvedBlock, blockMetadata, blockGroups)
            : true;
      setHasMaterialAttrs(inferredHasAttrs);

      const nextName = ownerGroup.name?.trim() || resolvedBlock?.name || '';
      setName(nextName);
      storedNameRef.current = nextName;

      const legacy = splitLegacyPartCode(resolvedBlock?.partCode);
      const nextPrefix = sanitizePartCodePrefixInput(
        normalizePartCodeSegment(
          ownerGroup.partCodePrefix || resolvedBlock?.partCodePrefix || legacy.prefix
        )
      );
      setPartCodePrefix(nextPrefix);
      storedPrefixRef.current = nextPrefix;
      setPrefixError(null);

      const nextSuffix = sanitizePartCodeSuffixInput(
        normalizePartCodeSegment(
          ownerGroup.partCodeSuffix || resolvedBlock?.partCodeSuffix || legacy.suffix
        )
      );
      setPartCodeSuffix(nextSuffix);
      storedSuffixRef.current = nextSuffix;
      setSuffixError(null);

      const nextSpec = (ownerGroup.spec ?? resolvedBlock?.diameter ?? '').trim();
      setSpec(nextSpec);
      storedSpecRef.current = nextSpec;

      const validCat =
        ownerGroup.baseCategory ||
        (ownerGroup.category && ownerGroup.category !== 'FAVORITES'
          ? (ownerGroup.category as Exclude<LibraryCategoryId, 'FAVORITES'>)
          : fallbackCat);
      setCategory(validCat);
      setMeasureMode(
        ownerGroup.measureMode ||
          resolvedBlock?.measureMode ||
          (resolvedBlock?.isResizablePipe || resolvedBlock?.isScalablePipe ? 'METER' : 'UNIT')
      );
      setDefaultColor(ownerGroup.defaultColor || resolvedBlock?.defaultColor || '');
      return;
    }

    if (resolvedBlock) {
      const meta = blockMetadata[resolvedBlock.id];
      const inferredHasAttrs = resolveBlockHasMaterialAttrs(
        resolvedBlock,
        blockMetadata,
        blockGroups
      );
      setHasMaterialAttrs(inferredHasAttrs);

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

      const nextSuffix = sanitizePartCodeSuffixInput(
        normalizePartCodeSegment(resolvedBlock.partCodeSuffix || legacy.suffix)
      );
      setPartCodeSuffix(nextSuffix);
      storedSuffixRef.current = nextSuffix;
      setSuffixError(null);

      const nextSpec = (resolvedBlock.diameter ?? '').trim();
      setSpec(nextSpec);
      storedSpecRef.current = nextSpec;

      const rawCat = meta?.category || ownerGroup?.baseCategory || resolvedBlock.category;
      const validCat =
        rawCat && rawCat !== '_DRAW_' && rawCat !== 'FAVORITES'
          ? (rawCat as Exclude<LibraryCategoryId, 'FAVORITES'>)
          : fallbackCat;
      setCategory(validCat);
      setMeasureMode(
        resolvedBlock.measureMode ||
          (resolvedBlock.isResizablePipe || resolvedBlock.isScalablePipe ? 'METER' : 'UNIT')
      );
      setDefaultColor(resolvedBlock.defaultColor || '');
    }
  }, [target, ownerGroup, resolvedBlock, blockGroups, blockMetadata, categoryOptions]);

  if (!target) return null;
  if (target.kind === 'group' && !ownerGroup) return null;
  if (target.kind === 'block' && !resolvedBlock) return null;

  const isGroupTarget = target.kind === 'group';

  const persistPatch = (
    patch: {
      name?: string;
      partCodePrefix?: string;
      partCodeSuffix?: string;
      spec?: string;
      category?: Exclude<LibraryCategoryId, 'FAVORITES'>;
      measureMode?: BlockMeasureMode;
      hasMaterialAttrs?: boolean;
      defaultColor?: string;
    },
    toastMessage?: string
  ) => {
    const nextPrefix =
      patch.partCodePrefix !== undefined ? patch.partCodePrefix : partCodePrefix;
    const nextSuffix =
      patch.partCodeSuffix !== undefined ? patch.partCodeSuffix : partCodeSuffix;
    const nextSpec = patch.spec !== undefined ? patch.spec : spec;

    if (isGroupTarget && ownerGroup) {
      updateBlockGroupBaseAttributes(ownerGroup.id, patch);
    } else if (resolvedBlock) {
      const shouldUpdateSidebarCategory =
        patch.category !== undefined && (!ownerGroup || patch.category === ownerGroup.category);
      const { category: nextCat, ...restPatch } = patch;
      const partCodePatch =
        patch.partCodePrefix !== undefined || patch.partCodeSuffix !== undefined
          ? { partCode: combinePartCode(nextPrefix, nextSuffix) }
          : {};
      updateBlockMetadata(resolvedBlock.id, {
        ...restPatch,
        ...partCodePatch,
        ...(shouldUpdateSidebarCategory && nextCat ? { category: nextCat } : {}),
      });
    }

    if (
      isValidPartCodePrefix(nextPrefix) &&
      isValidPartCodeSuffix(nextSuffix) &&
      nextSpec.trim()
    ) {
      recordSpecSuffixMapping(nextPrefix, nextSpec.trim(), nextSuffix);
    }

    if (toastMessage) {
      onSaved?.(toastMessage);
    }
  };

  const handleToggleHasAttrs = (nextVal: boolean) => {
    setHasMaterialAttrs(nextVal);
    if (!nextVal) {
      setPrefixError(null);
      setSuffixError(null);
    }
    const nextColor = nextVal ? '' : defaultColor || '#334155';
    setDefaultColor(nextColor);
    persistPatch(
      {
        hasMaterialAttrs: nextVal,
        defaultColor: nextColor,
      },
      nextVal ? '已切換為「有屬性圖塊（計入 BOM）」' : '已切換為「無屬性圖塊（不計 BOM）」'
    );
  };

  const commitName = () => {
    const trimmed = name.trim();
    if (trimmed === storedNameRef.current) return;
    if (!trimmed) {
      setName(storedNameRef.current);
      return;
    }
    storedNameRef.current = trimmed;
    setName(trimmed);
    persistPatch({ name: trimmed }, `已儲存名稱「${trimmed}」`);
  };

  const commitPrefix = () => {
    const clean = sanitizePartCodePrefixInput(normalizePartCodeSegment(partCodePrefix));
    setPartCodePrefix(clean);
    if (clean && !isValidPartCodePrefix(clean)) {
      setPrefixError('格式錯誤：請輸入 1 碼大寫英文 + 2 碼數字（例：G08）');
      return;
    }
    setPrefixError(null);
    if (clean === storedPrefixRef.current) return;
    storedPrefixRef.current = clean;
    persistPatch({ partCodePrefix: clean }, clean ? `已儲存物料編號-前3碼「${clean}」` : undefined);
  };

  const commitSuffix = () => {
    const clean = sanitizePartCodeSuffixInput(normalizePartCodeSegment(partCodeSuffix));
    setPartCodeSuffix(clean);
    if (clean && !isValidPartCodeSuffix(clean)) {
      setSuffixError('格式錯誤：物料編號-後6碼須為 6 碼數字（例：000025）');
      return;
    }
    setSuffixError(null);
    if (clean === storedSuffixRef.current) return;
    storedSuffixRef.current = clean;

    const matchedSpec =
      clean && isValidPartCodePrefix(partCodePrefix)
        ? lookupSpecBySuffix(specSuffixCatalog, partCodePrefix, clean)
        : null;
    const nextSpec = matchedSpec && !spec.trim() ? matchedSpec : spec;
    if (nextSpec !== spec) {
      setSpec(nextSpec);
      storedSpecRef.current = nextSpec;
    }

    persistPatch(
      {
        partCodeSuffix: clean,
        ...(nextSpec !== spec ? { spec: nextSpec } : {}),
      },
      clean ? `已儲存物料編號-後6碼「${clean}」` : undefined
    );
  };

  const commitSpec = (overrideSpec?: string) => {
    const nextSpec = (overrideSpec !== undefined ? overrideSpec : spec).trim();
    setSpec(nextSpec);
    if (nextSpec === storedSpecRef.current && overrideSpec === undefined) return;
    storedSpecRef.current = nextSpec;

    const matchedSuffix =
      nextSpec && isValidPartCodePrefix(partCodePrefix)
        ? lookupSuffixBySpec(specSuffixCatalog, partCodePrefix, nextSpec)
        : null;
    const shouldAutoFillSuffix = Boolean(matchedSuffix) && !partCodeSuffix;
    const nextSuffix = shouldAutoFillSuffix && matchedSuffix ? matchedSuffix : partCodeSuffix;
    if (nextSuffix !== partCodeSuffix) {
      setPartCodeSuffix(nextSuffix);
      storedSuffixRef.current = nextSuffix;
      setSuffixError(null);
    }

    persistPatch(
      {
        spec: nextSpec,
        ...(nextSuffix !== partCodeSuffix ? { partCodeSuffix: nextSuffix } : {}),
      },
      nextSpec ? `已儲存規格「${nextSpec}」` : undefined
    );
  };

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

        <div className="p-4 space-y-3 text-xs max-h-[82vh] overflow-y-auto">
          {/* 群組繼承說明 */}
          {isGroupTarget && ownerGroup && (
            <div className="rounded-xl bg-indigo-50/90 border border-indigo-200/80 px-3 py-2 text-[11px] text-indigo-800 leading-relaxed">
              群內全部 <strong className="font-mono">{ownerGroup.memberIds.length}</strong> 個圖塊將即時同步套用以下設定（變更後自動回存，個別圖塊日後仍可獨立微調）。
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

          {/* 圖塊種類切換：有屬性圖塊（計入 BOM） vs 無屬性圖塊（不計 BOM） */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              圖塊種類
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleToggleHasAttrs(true)}
                className={`px-2.5 py-2 rounded-xl border text-left transition ${
                  hasMaterialAttrs
                    ? 'border-blue-500 bg-blue-50/80 text-blue-900 ring-1 ring-blue-400/70'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-[11px]">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
                  <span>有屬性圖塊</span>
                </div>
                <div className="text-[10px] opacity-80 mt-0.5">計入 BOM · 具 6 項物料屬性</div>
              </button>
              <button
                type="button"
                onClick={() => handleToggleHasAttrs(false)}
                className={`px-2.5 py-2 rounded-xl border text-left transition ${
                  !hasMaterialAttrs
                    ? 'border-slate-700 bg-slate-100 text-slate-900 ring-1 ring-slate-400/70'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-[11px]">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-500 shrink-0" />
                  <span>無屬性圖塊</span>
                </div>
                <div className="text-[10px] opacity-80 mt-0.5">不計 BOM · 無物料屬性</div>
              </button>
            </div>
          </div>

          {hasMaterialAttrs ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-blue-600" />
                  <span>物料屬性（6 項・即時自動回存）</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {partCodePrefix && partCodeSuffix
                    ? `${partCodePrefix}-${partCodeSuffix}`
                    : '例：G08-000025'}
                </span>
              </div>

              {/* 1. 名稱 */}
              <div>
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
                  placeholder="例：英制PE電融丁字"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
                />
              </div>

              {/* 2. 物料編號-前3碼 + 3. 物料編號-後6碼 */}
              <div className="grid grid-cols-5 gap-2">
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
                    placeholder="例：G08"
                    aria-invalid={Boolean(prefixError)}
                    className={`w-full px-2.5 py-1.5 rounded-lg border bg-white text-xs font-mono uppercase focus:outline-none focus:ring-2 ${
                      prefixError
                        ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500 focus:ring-rose-500/25'
                        : 'border-slate-300 focus:ring-blue-500/25 focus:border-blue-500'
                    }`}
                  />
                </div>
                <div className="col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    3. 物料編號-後6碼
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={partCodeSuffix}
                    onChange={(e) => {
                      const next = sanitizePartCodeSuffixInput(e.target.value);
                      setPartCodeSuffix(next);
                      if (suffixError && (!next || isValidPartCodeSuffix(next))) {
                        setSuffixError(null);
                      }
                    }}
                    onBlur={commitSuffix}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitSuffix();
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setPartCodeSuffix(storedSuffixRef.current);
                        setSuffixError(null);
                        e.currentTarget.blur();
                      }
                    }}
                    placeholder="例：000025"
                    aria-invalid={Boolean(suffixError)}
                    className={`w-full px-2.5 py-1.5 rounded-lg border bg-white text-xs font-mono focus:outline-none focus:ring-2 ${
                      suffixError
                        ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500 focus:ring-rose-500/25'
                        : 'border-slate-300 focus:ring-blue-500/25 focus:border-blue-500'
                    }`}
                  />
                </div>
              </div>
              {prefixError && (
                <p className="text-[11px] font-semibold text-rose-600 -mt-1">{prefixError}</p>
              )}
              {suffixError && (
                <p className="text-[11px] font-semibold text-rose-600 -mt-1">{suffixError}</p>
              )}

              {/* 4. 分類 + 5. 單位（只 / M） */}
              <div className="grid grid-cols-5 gap-2">
                <div className="col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    4. 分類
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCat = e.target.value as Exclude<LibraryCategoryId, 'FAVORITES'>;
                      setCategory(nextCat);
                      persistPatch({ category: nextCat });
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                  >
                    {categoryOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    5. 單位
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

              {/* 6. 規格 */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  6. 規格
                </label>
                <input
                  type="text"
                  value={spec}
                  onChange={(e) => setSpec(e.target.value)}
                  onBlur={() => commitSpec()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitSpec();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setSpec(storedSpecRef.current);
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="例：Ø25（可點下方快選或手動輸入）"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {COMMON_SPEC_PRESETS.map((preset) => {
                    const isActive = normalizeSpecKey(spec) === normalizeSpecKey(preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => commitSpec(preset)}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition ${
                          isActive
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* 無屬性圖塊：僅顯示名稱與其他顏色設定 */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  圖塊顯示名稱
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
                  placeholder="輸入圖塊名稱"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 leading-relaxed">
                無屬性圖塊不具備 6 項物料屬性，不列入材料領料統計清單。
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                  預設顏色
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {OTHER_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => {
                        setDefaultColor(sw.hex);
                        persistPatch({ defaultColor: sw.hex });
                      }}
                      aria-label={sw.title}
                      style={{ backgroundColor: sw.hex }}
                      className={`w-6 h-6 rounded-full transition ${
                        defaultColor.toLowerCase() === sw.hex
                          ? 'ring-2 ring-offset-1 ring-slate-800 scale-110'
                          : 'border border-black/15 opacity-85 hover:opacity-100'
                      }`}
                    />
                  ))}
                  <label
                    className="relative w-6 h-6 rounded-full border border-slate-300 cursor-pointer overflow-hidden flex items-center justify-center"
                    style={{
                      background:
                        'conic-gradient(#0ea5e9, #16a34a, #d97706, #7c3aed, #334155, #0ea5e9)',
                    }}
                  >
                    <input
                      type="color"
                      value={defaultColor || '#334155'}
                      onChange={(e) => {
                        const nextColor = e.target.value;
                        setDefaultColor(nextColor);
                        persistPatch({ defaultColor: nextColor });
                      }}
                      aria-label="自訂顏色"
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                    />
                  </label>
                  {defaultColor && (
                    <button
                      type="button"
                      onClick={() => {
                        setDefaultColor('');
                        persistPatch({ defaultColor: '' });
                      }}
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-600 hover:bg-slate-100 flex items-center gap-0.5"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>還原原色</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

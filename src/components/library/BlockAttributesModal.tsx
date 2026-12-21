import { Eye, EyeOff, Layers, SlidersHorizontal, Tag, Type, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ELEMENT_COLOR_PRESETS,
  resolveTextFontFamily,
  STROKE_WIDTH_OPTIONS,
  TEXT_FONT_OPTIONS,
  TEXT_FONT_WEIGHT_OPTIONS,
} from '../../constants/canvas';
import { getDefById } from '../../data/blocks';
import {
  isValidPartCodePrefix,
  normalizePartCodeSegment,
  sanitizePartCodePrefixInput,
  splitLegacyPartCode,
} from '../../engine/materialCatalog';
import {
  formatMetersInUnit,
  formatMetersWithUnit,
  getDimensionUnitLabel,
  getMinLengthForUnit,
  getStepForUnit,
  MAX_PIPE_LENGTH_M,
  metersToUnitValue,
  MIN_PIPE_LENGTH_M,
  unitValueToMeters,
} from '../../engine/scale';
import { useEditorStore } from '../../store/useEditorStore';
import {
  getOrderedLibraryCategories,
  resolveEffectiveBlockDef,
  useLibraryStore,
} from '../../store/useLibraryStore';
import type { BlockMeasureMode, LibraryCategoryId } from '../../types/block';
import { isImeComposingEvent, shouldSyncDraftFromExternal } from '../../utils/inputGuards';
import {
  FavoriteColorQueue,
  useCommittedColorPicker,
} from '../common/FavoriteColorQueue';

const BLOCK_FONT_SIZE_OPTIONS = [10, 12.5, 16, 20];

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
  const lastTargetKeyRef = useRef<string | null>(null);
  const nameFocusedRef = useRef(false);
  const prefixFocusedRef = useRef(false);
  const nameComposingRef = useRef(false);
  const prefixComposingRef = useRef(false);
  const skipNameBlurRef = useRef(false);
  const skipPrefixBlurRef = useRef(false);
  const prefixErrorRef = useRef(false);
  prefixErrorRef.current = Boolean(prefixError);

  const targetKey = target.kind === 'group' ? `group:${target.groupId}` : `block:${target.defId}`;

  const externalValues = useMemo(() => {
    if (target.kind === 'group') {
      if (!ownerGroup) return null;
      const nextName =
        ownerGroup.name !== undefined ? ownerGroup.name.trim() : resolvedBlock?.name || '';
      const legacy = splitLegacyPartCode(resolvedBlock?.partCode);
      const nextPrefix = sanitizePartCodePrefixInput(
        normalizePartCodeSegment(
          ownerGroup.partCodePrefix !== undefined
            ? ownerGroup.partCodePrefix
            : resolvedBlock?.partCodePrefix || legacy.prefix
        )
      );
      const validCat: Exclude<LibraryCategoryId, 'FAVORITES'> | '' =
        ownerGroup.baseCategory !== undefined
          ? ownerGroup.baseCategory
          : ownerGroup.category && ownerGroup.category !== 'FAVORITES'
            ? (ownerGroup.category as Exclude<LibraryCategoryId, 'FAVORITES'>)
            : '';
      const nextMeasureMode: BlockMeasureMode =
        ownerGroup.measureMode ||
        resolvedBlock?.measureMode ||
        (resolvedBlock?.isResizablePipe || resolvedBlock?.isScalablePipe ? 'METER' : 'UNIT');
      return {
        name: nextName,
        partCodePrefix: nextPrefix,
        category: validCat,
        measureMode: nextMeasureMode,
      };
    }

    if (!resolvedBlock) return null;
    const meta = blockMetadata[resolvedBlock.id];
    const nextName = resolvedBlock.name || '';
    const legacy = splitLegacyPartCode(resolvedBlock.partCode);
    const nextPrefix = sanitizePartCodePrefixInput(
      normalizePartCodeSegment(resolvedBlock.partCodePrefix || legacy.prefix)
    );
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
    const nextMeasureMode: BlockMeasureMode =
      resolvedBlock.measureMode ||
      (resolvedBlock.isResizablePipe || resolvedBlock.isScalablePipe ? 'METER' : 'UNIT');
    return {
      name: nextName,
      partCodePrefix: nextPrefix,
      category: validCat,
      measureMode: nextMeasureMode,
    };
  }, [target.kind, ownerGroup, resolvedBlock, blockMetadata]);

  useEffect(() => {
    if (!externalValues) return;

    const targetChanged = lastTargetKeyRef.current !== targetKey;
    if (targetChanged) {
      lastTargetKeyRef.current = targetKey;
      nameFocusedRef.current = false;
      prefixFocusedRef.current = false;
      nameComposingRef.current = false;
      prefixComposingRef.current = false;
      setPrefixError(null);
      prefixErrorRef.current = false;
    }

    if (
      shouldSyncDraftFromExternal({
        targetChanged,
        isFocused: nameFocusedRef.current,
        isComposing: nameComposingRef.current,
        externalValue: externalValues.name,
        lastSyncedValue: storedNameRef.current,
      })
    ) {
      setName(externalValues.name);
      storedNameRef.current = externalValues.name;
    }

    if (
      shouldSyncDraftFromExternal({
        targetChanged,
        isFocused: prefixFocusedRef.current,
        isComposing: prefixComposingRef.current,
        hasValidationError: prefixErrorRef.current,
        externalValue: externalValues.partCodePrefix,
        lastSyncedValue: storedPrefixRef.current,
      })
    ) {
      setPartCodePrefix(externalValues.partCodePrefix);
      storedPrefixRef.current = externalValues.partCodePrefix;
      if (prefixErrorRef.current) {
        setPrefixError(null);
        prefixErrorRef.current = false;
      }
    }

    setCategory(externalValues.category);
    setMeasureMode(externalValues.measureMode);
  }, [
    targetKey,
    externalValues?.name,
    externalValues?.partCodePrefix,
    externalValues?.category,
    externalValues?.measureMode,
  ]);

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
                  onFocus={() => {
                    nameFocusedRef.current = true;
                  }}
                  onCompositionStart={() => {
                    nameComposingRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    nameComposingRef.current = false;
                    setName(e.currentTarget.value);
                  }}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => {
                    nameFocusedRef.current = false;
                    nameComposingRef.current = false;
                    if (skipNameBlurRef.current) {
                      skipNameBlurRef.current = false;
                      return;
                    }
                    commitName();
                  }}
                  onKeyDown={(e) => {
                    if (isImeComposingEvent(e, nameComposingRef.current)) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      nameFocusedRef.current = false;
                      skipNameBlurRef.current = true;
                      commitName();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      nameFocusedRef.current = false;
                      skipNameBlurRef.current = true;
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
                  onFocus={() => {
                    prefixFocusedRef.current = true;
                  }}
                  onCompositionStart={() => {
                    prefixComposingRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    prefixComposingRef.current = false;
                    const next = sanitizePartCodePrefixInput(e.currentTarget.value);
                    setPartCodePrefix(next);
                    if (prefixError && (!next || isValidPartCodePrefix(next))) {
                      setPrefixError(null);
                    }
                  }}
                  onChange={(e) => {
                    if (
                      prefixComposingRef.current ||
                      Boolean((e.nativeEvent as InputEvent).isComposing)
                    ) {
                      setPartCodePrefix(e.target.value);
                      return;
                    }
                    const next = sanitizePartCodePrefixInput(e.target.value);
                    setPartCodePrefix(next);
                    if (prefixError && (!next || isValidPartCodePrefix(next))) {
                      setPrefixError(null);
                    }
                  }}
                  onBlur={() => {
                    prefixFocusedRef.current = false;
                    prefixComposingRef.current = false;
                    if (skipPrefixBlurRef.current) {
                      skipPrefixBlurRef.current = false;
                      return;
                    }
                    commitPrefix();
                  }}
                  onKeyDown={(e) => {
                    if (isImeComposingEvent(e, prefixComposingRef.current)) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      prefixFocusedRef.current = false;
                      skipPrefixBlurRef.current = true;
                      commitPrefix();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      prefixFocusedRef.current = false;
                      skipPrefixBlurRef.current = true;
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

export function BlockObjectAttributesForm({
  defId,
  groupId,
  onSaved,
}: {
  defId: string;
  groupId?: string;
  onSaved?: (message: string) => void;
}) {
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const updateBlockMetadata = useLibraryStore((s) => s.updateBlockMetadata);
  const updateBlockGroupBaseAttributes = useLibraryStore((s) => s.updateBlockGroupBaseAttributes);
  const defaultDimUnit = useEditorStore((s) => s.defaultDimUnit);
  const setDefaultDimUnit = useEditorStore((s) => s.setDefaultDimUnit);
  const defaultColorCommit = useCommittedColorPicker();

  const ownerGroup = useMemo(
    () => (groupId ? blockGroups.find((g) => g.id === groupId) || null : null),
    [groupId, blockGroups]
  );

  const resolvedBlock = useMemo(() => {
    const base = getDefById(defId, customBlocks);
    if (!base) return null;
    return resolveEffectiveBlockDef(base, blockMetadata, blockGroups);
  }, [defId, customBlocks, blockMetadata, blockGroups]);

  const meta = blockMetadata[defId];
  const activeStrokeWidth = ownerGroup
    ? (ownerGroup.defaultStrokeWidth ?? meta?.defaultStrokeWidth ?? resolvedBlock?.defaultStrokeWidth)
    : (meta?.defaultStrokeWidth ?? resolvedBlock?.defaultStrokeWidth);
  const activeColor = ownerGroup
    ? (ownerGroup.defaultColor ?? meta?.defaultColor ?? resolvedBlock?.defaultColor)
    : (meta?.defaultColor ?? resolvedBlock?.defaultColor);
  const isPipe = ownerGroup
    ? ownerGroup.memberIds.some((id) => {
        const d = getDefById(id, customBlocks);
        return Boolean(d?.isResizablePipe || d?.isScalablePipe || blockMetadata[id]?.isResizablePipe);
      })
    : Boolean(resolvedBlock?.isResizablePipe || resolvedBlock?.isScalablePipe);
  const activeLengthM = ownerGroup
    ? (ownerGroup.defaultLengthM ?? meta?.defaultLengthM ?? resolvedBlock?.defaultLengthM ?? 1)
    : (meta?.defaultLengthM ?? resolvedBlock?.defaultLengthM ?? 1);

  const persistObjectPatch = (patch: {
    defaultStrokeWidth?: number;
    defaultColor?: string;
    defaultLengthM?: number;
  }) => {
    if (groupId && ownerGroup) {
      updateBlockGroupBaseAttributes(groupId, patch);
    } else {
      updateBlockMetadata(defId, patch);
    }
  };

  const [strokeDraft, setStrokeDraft] = useState('');
  const [lengthDraft, setLengthDraft] = useState('');
  const strokeFocusedRef = useRef(false);
  const lengthFocusedRef = useRef(false);

  useEffect(() => {
    if (!strokeFocusedRef.current) {
      setStrokeDraft(activeStrokeWidth !== undefined ? String(activeStrokeWidth) : '');
    }
  }, [activeStrokeWidth, defId, groupId]);

  useEffect(() => {
    if (!lengthFocusedRef.current) {
      setLengthDraft(formatMetersInUnit(activeLengthM, defaultDimUnit));
    }
  }, [activeLengthM, defaultDimUnit, defId, groupId]);

  if (!resolvedBlock && !ownerGroup) return null;

  const commitStrokeDraft = () => {
    const raw = strokeDraft.trim();
    if (!raw) {
      if (activeStrokeWidth !== undefined) {
        persistObjectPatch({ defaultStrokeWidth: undefined });
        onSaved?.(groupId ? '已還原圖塊群預設線粗' : '已還原預設線粗');
      }
      return;
    }
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val <= 0) {
      setStrokeDraft(activeStrokeWidth !== undefined ? String(activeStrokeWidth) : '');
      return;
    }
    const clamped = Math.min(20, Math.max(0.1, Number(val.toFixed(1))));
    setStrokeDraft(String(clamped));
    if (activeStrokeWidth === undefined || Math.abs(clamped - activeStrokeWidth) >= 0.05) {
      persistObjectPatch({ defaultStrokeWidth: clamped });
      onSaved?.(`已儲存預設線粗 ${clamped.toFixed(1)} px`);
    }
  };

  const commitLengthDraft = () => {
    const val = parseFloat(lengthDraft);
    if (!Number.isFinite(val) || val <= 0) {
      setLengthDraft(formatMetersInUnit(activeLengthM, defaultDimUnit));
      return;
    }
    const rawM = unitValueToMeters(val, defaultDimUnit);
    const clampedM = Math.min(
      MAX_PIPE_LENGTH_M,
      Math.max(MIN_PIPE_LENGTH_M, Math.round(rawM * 1000) / 1000)
    );
    setLengthDraft(formatMetersInUnit(clampedM, defaultDimUnit));
    if (Math.abs(clampedM - activeLengthM) >= 0.0005) {
      persistObjectPatch({ defaultLengthM: clampedM });
      onSaved?.(`已儲存預設管長 ${formatMetersWithUnit(clampedM, defaultDimUnit)}`);
    }
  };

  const unitLabel = getDimensionUnitLabel(defaultDimUnit);
  const altReadout =
    defaultDimUnit === 'mm'
      ? `= ${formatMetersWithUnit(activeLengthM, 'cm')} · ${formatMetersWithUnit(activeLengthM, 'm')}`
      : defaultDimUnit === 'cm'
        ? `= ${formatMetersWithUnit(activeLengthM, 'mm')} · ${formatMetersWithUnit(activeLengthM, 'm')}`
        : `= ${formatMetersWithUnit(activeLengthM, 'cm')} · ${formatMetersWithUnit(activeLengthM, 'mm')}`;

  return (
    <div className="space-y-2.5 text-xs">
      {/* 線粗（線寬） */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <div className="text-[11px] font-bold text-slate-700">預設線粗（px）</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {STROKE_WIDTH_OPTIONS.map((wOpt) => {
            const active =
              activeStrokeWidth !== undefined && Math.abs(activeStrokeWidth - wOpt) < 0.05;
            return (
              <button
                key={wOpt}
                type="button"
                onClick={() => {
                  strokeFocusedRef.current = false;
                  persistObjectPatch({ defaultStrokeWidth: wOpt });
                  setStrokeDraft(String(wOpt));
                  onSaved?.(`已儲存預設線粗 ${wOpt.toFixed(1)} px`);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {wOpt.toFixed(1)}
              </button>
            );
          })}
          <input
            type="number"
            inputMode="decimal"
            step={0.1}
            min={0.1}
            value={strokeDraft}
            placeholder="預設"
            onFocus={(e) => {
              strokeFocusedRef.current = true;
              e.currentTarget.select();
            }}
            onBlur={() => {
              strokeFocusedRef.current = false;
              commitStrokeDraft();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                strokeFocusedRef.current = false;
                commitStrokeDraft();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                strokeFocusedRef.current = false;
                setStrokeDraft(activeStrokeWidth !== undefined ? String(activeStrokeWidth) : '');
                e.currentTarget.blur();
              }
            }}
            onChange={(e) => setStrokeDraft(e.target.value)}
            aria-label="預設線粗數值"
            className="w-14 px-1.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
          />
          {activeStrokeWidth !== undefined && (
            <button
              type="button"
              onClick={() => {
                strokeFocusedRef.current = false;
                persistObjectPatch({ defaultStrokeWidth: undefined });
                setStrokeDraft('');
                onSaved?.('已還原原始線粗');
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[10.5px] text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              還原
            </button>
          )}
        </div>
      </div>

      {/* 預設線條顏色 */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700">預設線條顏色</span>
          {activeColor && (
            <button
              type="button"
              onClick={() => {
                persistObjectPatch({ defaultColor: undefined });
                onSaved?.('已還原原始顏色');
              }}
              className="text-[10.5px] text-slate-500 hover:text-slate-700"
            >
              還原原色
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ELEMENT_COLOR_PRESETS.map((sw) => {
            const active = activeColor?.toLowerCase() === sw.hex.toLowerCase();
            return (
              <button
                key={sw.hex}
                type="button"
                onClick={() => {
                  persistObjectPatch({ defaultColor: sw.hex });
                  onSaved?.(`已儲存預設顏色`);
                }}
                title={sw.title}
                aria-label={sw.title}
                style={{ backgroundColor: sw.hex }}
                className={`w-6 h-6 rounded-full transition ${
                  active
                    ? 'ring-2 ring-offset-2 ring-slate-800 scale-105'
                    : 'border border-black/10 opacity-90 hover:opacity-100 hover:scale-105'
                }`}
              />
            );
          })}
          <input
            type="color"
            value={activeColor || '#dc2626'}
            onChange={(e) => {
              const nextHex = e.target.value;
              persistObjectPatch({ defaultColor: nextHex });
              defaultColorCommit.scheduleCommit(nextHex);
            }}
            onBlur={() => defaultColorCommit.flushCommit()}
            aria-label="自訂預設顏色"
            className="w-6 h-6 rounded-full border border-slate-300 cursor-pointer overflow-hidden p-0 bg-transparent"
          />
        </div>
        <FavoriteColorQueue
          compact
          showWhenEmpty
          activeColor={activeColor}
          onSelect={(hex) => {
            persistObjectPatch({ defaultColor: hex });
            onSaved?.('已儲存預設顏色');
          }}
          className="pt-1 border-t border-slate-200/70"
        />
      </div>

      {/* 預設管長（僅可伸縮管段顯示） */}
      {isPipe && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-slate-700">預設管長({unitLabel})</span>
            <input
              type="number"
              inputMode="decimal"
              step={getStepForUnit(defaultDimUnit)}
              min={getMinLengthForUnit(defaultDimUnit)}
              max={metersToUnitValue(MAX_PIPE_LENGTH_M, defaultDimUnit)}
              value={lengthDraft}
              onFocus={(e) => {
                lengthFocusedRef.current = true;
                e.currentTarget.select();
              }}
              onBlur={() => {
                lengthFocusedRef.current = false;
                commitLengthDraft();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  lengthFocusedRef.current = false;
                  commitLengthDraft();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  lengthFocusedRef.current = false;
                  setLengthDraft(formatMetersInUnit(activeLengthM, defaultDimUnit));
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => setLengthDraft(e.target.value)}
              aria-label={`預設管長（${unitLabel}）`}
              className="w-20 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono text-center focus:outline-none focus:border-blue-500"
            />
            <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 ml-auto">
              {(['m', 'cm', 'mm'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setDefaultDimUnit(u)}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono font-semibold transition ${
                    defaultDimUnit === u
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  {getDimensionUnitLabel(u)}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[10.5px] font-mono text-slate-500">{altReadout}</div>
        </div>
      )}

      <p className="text-[10.5px] text-slate-500 px-1 leading-relaxed">
        以上設定為置入畫布時的預設外觀，變更後即時自動回存（不影響畫布上已放置的舊物件）。
      </p>
    </div>
  );
}

export function BlockTextAttributesForm({
  defId,
  groupId,
  onSaved,
}: {
  defId: string;
  groupId?: string;
  onSaved?: (message: string) => void;
}) {
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const updateBlockMetadata = useLibraryStore((s) => s.updateBlockMetadata);
  const updateBlockGroupBaseAttributes = useLibraryStore((s) => s.updateBlockGroupBaseAttributes);
  const defaultLabelColorCommit = useCommittedColorPicker();

  const ownerGroup = useMemo(
    () => (groupId ? blockGroups.find((g) => g.id === groupId) || null : null),
    [groupId, blockGroups]
  );

  const resolvedBlock = useMemo(() => {
    const base = getDefById(defId, customBlocks);
    if (!base) return null;
    return resolveEffectiveBlockDef(base, blockMetadata, blockGroups);
  }, [defId, customBlocks, blockMetadata, blockGroups]);

  const meta = blockMetadata[defId];
  const activeText = ownerGroup
    ? (ownerGroup.defaultText ?? meta?.defaultText ?? resolvedBlock?.defaultText ?? '')
    : (meta?.defaultText ?? resolvedBlock?.defaultText ?? '');
  const activeShowLabel = ownerGroup
    ? (ownerGroup.defaultShowLabel ?? meta?.defaultShowLabel ?? resolvedBlock?.defaultShowLabel ?? false)
    : (meta?.defaultShowLabel ?? resolvedBlock?.defaultShowLabel ?? false);
  const activeOrientation = ownerGroup
    ? (ownerGroup.defaultLabelOrientation ?? meta?.defaultLabelOrientation ?? resolvedBlock?.defaultLabelOrientation ?? 'parallel')
    : (meta?.defaultLabelOrientation ?? resolvedBlock?.defaultLabelOrientation ?? 'parallel');
  const activeFontSize = ownerGroup
    ? (ownerGroup.defaultFontSize ?? meta?.defaultFontSize ?? resolvedBlock?.defaultFontSize ?? 12.5)
    : (meta?.defaultFontSize ?? resolvedBlock?.defaultFontSize ?? 12.5);
  const activeFontFamily = ownerGroup
    ? (ownerGroup.defaultFontFamily ?? meta?.defaultFontFamily ?? resolvedBlock?.defaultFontFamily ?? 'sans')
    : (meta?.defaultFontFamily ?? resolvedBlock?.defaultFontFamily ?? 'sans');
  const activeFontWeight = ownerGroup
    ? (ownerGroup.defaultFontWeight ?? meta?.defaultFontWeight ?? resolvedBlock?.defaultFontWeight ?? 600)
    : (meta?.defaultFontWeight ?? resolvedBlock?.defaultFontWeight ?? 600);
  const activeLabelColor = ownerGroup
    ? (ownerGroup.defaultLabelColor ?? meta?.defaultLabelColor ?? resolvedBlock?.defaultLabelColor)
    : (meta?.defaultLabelColor ?? resolvedBlock?.defaultLabelColor);

  const persistTextPatch = (patch: {
    defaultText?: string;
    defaultShowLabel?: boolean;
    defaultLabelOrientation?: 'parallel' | 'horizontal';
    defaultFontSize?: number;
    defaultFontFamily?: string;
    defaultFontWeight?: number;
    defaultLabelColor?: string;
  }) => {
    if (groupId && ownerGroup) {
      updateBlockGroupBaseAttributes(groupId, patch);
    } else {
      updateBlockMetadata(defId, patch);
    }
  };

  const [textDraft, setTextDraft] = useState('');
  const [fontSizeDraft, setFontSizeDraft] = useState('');
  const textFocusedRef = useRef(false);
  const textComposingRef = useRef(false);
  const fontSizeFocusedRef = useRef(false);

  useEffect(() => {
    if (!textFocusedRef.current && !textComposingRef.current) {
      setTextDraft(activeText);
    }
  }, [activeText, defId, groupId]);

  useEffect(() => {
    if (!fontSizeFocusedRef.current) {
      setFontSizeDraft(String(activeFontSize));
    }
  }, [activeFontSize, defId, groupId]);

  if (!resolvedBlock && !ownerGroup) return null;

  const commitTextDraft = () => {
    const trimmed = textDraft.trim();
    if (trimmed === activeText) return;
    persistTextPatch({ defaultText: trimmed || undefined });
    onSaved?.(trimmed ? `已儲存預設標註「${trimmed}」` : '已清除預設標註（改回自動組合）');
  };

  const commitFontSizeDraft = () => {
    const val = parseFloat(fontSizeDraft);
    if (!Number.isFinite(val) || val <= 0) {
      setFontSizeDraft(String(activeFontSize));
      return;
    }
    const clamped = Math.min(72, Math.max(6, Number(val.toFixed(1))));
    setFontSizeDraft(String(clamped));
    if (Math.abs(clamped - activeFontSize) >= 0.05) {
      persistTextPatch({ defaultFontSize: clamped });
      onSaved?.(`已儲存預設字級 ${clamped} px`);
    }
  };

  return (
    <div className="space-y-2.5 text-xs">
      {/* 預設標註文字、顯示／隱藏與方向 */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <div className="text-[11px] font-bold text-slate-700">預設標註文字與方向</div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={textDraft}
            placeholder="留白則自動依屬性組合"
            onFocus={(e) => {
              textFocusedRef.current = true;
              e.currentTarget.select();
            }}
            onCompositionStart={() => {
              textComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              textComposingRef.current = false;
              setTextDraft(e.currentTarget.value);
            }}
            onBlur={() => {
              textFocusedRef.current = false;
              textComposingRef.current = false;
              commitTextDraft();
            }}
            onKeyDown={(e) => {
              if (isImeComposingEvent(e, textComposingRef.current)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                textFocusedRef.current = false;
                commitTextDraft();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                textFocusedRef.current = false;
                setTextDraft(activeText);
                e.currentTarget.blur();
              }
            }}
            onChange={(e) => setTextDraft(e.target.value)}
            aria-label="預設標註文字"
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={() => {
              const next = !activeShowLabel;
              persistTextPatch({ defaultShowLabel: next });
              onSaved?.(next ? '置入時預設顯示標註' : '置入時預設隱藏標註');
            }}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 shrink-0 transition ${
              activeShowLabel
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {activeShowLabel ? (
              <>
                <Eye className="w-3.5 h-3.5" /> 顯示
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5" /> 隱藏
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              const next: 'parallel' | 'horizontal' =
                activeOrientation === 'horizontal' ? 'parallel' : 'horizontal';
              persistTextPatch({ defaultLabelOrientation: next });
              onSaved?.(next === 'horizontal' ? '預設水平標註' : '預設沿線平行');
            }}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border shrink-0 transition ${
              activeOrientation === 'horizontal'
                ? 'bg-indigo-50 text-indigo-700 border-indigo-300 hover:bg-indigo-100/80'
                : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100/80'
            }`}
          >
            {activeOrientation === 'horizontal' ? '水平' : '平行'}
          </button>
        </div>
      </div>

      {/* 字級 */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <div className="text-[11px] font-bold text-slate-700">預設字級（px）</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {BLOCK_FONT_SIZE_OPTIONS.map((fsOpt) => {
            const active = Math.abs(activeFontSize - fsOpt) < 0.05;
            return (
              <button
                key={fsOpt}
                type="button"
                onClick={() => {
                  fontSizeFocusedRef.current = false;
                  persistTextPatch({ defaultFontSize: fsOpt });
                  setFontSizeDraft(String(fsOpt));
                  onSaved?.(`已儲存預設字級 ${fsOpt} px`);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {fsOpt}
              </button>
            );
          })}
          <input
            type="number"
            inputMode="decimal"
            step={0.5}
            min={6}
            max={72}
            value={fontSizeDraft}
            onFocus={(e) => {
              fontSizeFocusedRef.current = true;
              e.currentTarget.select();
            }}
            onBlur={() => {
              fontSizeFocusedRef.current = false;
              commitFontSizeDraft();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                fontSizeFocusedRef.current = false;
                commitFontSizeDraft();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                fontSizeFocusedRef.current = false;
                setFontSizeDraft(String(activeFontSize));
                e.currentTarget.blur();
              }
            }}
            onChange={(e) => setFontSizeDraft(e.target.value)}
            aria-label="預設字級數值"
            className="w-14 px-1.5 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-mono font-semibold text-center focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* 字體與粗細 */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <div className="text-[11px] font-bold text-slate-700">預設字體與粗細</div>
        <div className="grid grid-cols-5 gap-2 items-center">
          <select
            value={activeFontFamily}
            onChange={(e) => {
              persistTextPatch({ defaultFontFamily: e.target.value });
              onSaved?.('已儲存預設字體');
            }}
            style={{ fontFamily: resolveTextFontFamily(activeFontFamily) }}
            className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
          >
            {TEXT_FONT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <div className="col-span-3 grid grid-cols-3 gap-1">
            {TEXT_FONT_WEIGHT_OPTIONS.map((opt) => {
              const active = activeFontWeight === opt.weight;
              return (
                <button
                  key={opt.weight}
                  type="button"
                  onClick={() => {
                    persistTextPatch({ defaultFontWeight: opt.weight });
                    onSaved?.(`已儲存預設粗細：${opt.label}`);
                  }}
                  style={{ fontWeight: opt.weight }}
                  className={`py-1.5 rounded-lg text-[11px] border transition whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 預設文字顏色（獨立於線條顏色，未指定時自動跟隨線色） */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700">預設文字顏色</span>
          {activeLabelColor && (
            <button
              type="button"
              onClick={() => {
                persistTextPatch({ defaultLabelColor: undefined });
                onSaved?.('預設文字顏色已改回跟隨線條顏色');
              }}
              className="text-[10.5px] text-slate-500 hover:text-slate-700"
            >
              跟隨線條顏色
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ELEMENT_COLOR_PRESETS.map((sw) => {
            const active = activeLabelColor?.toLowerCase() === sw.hex.toLowerCase();
            return (
              <button
                key={`lbl-${sw.hex}`}
                type="button"
                onClick={() => {
                  persistTextPatch({ defaultLabelColor: sw.hex });
                  onSaved?.('已儲存預設文字顏色');
                }}
                title={`文字顏色：${sw.title}`}
                aria-label={`預設文字顏色：${sw.title}`}
                style={{ backgroundColor: sw.hex }}
                className={`w-6 h-6 rounded-full transition ${
                  active
                    ? 'ring-2 ring-offset-2 ring-slate-800 scale-105'
                    : 'border border-black/10 opacity-90 hover:opacity-100 hover:scale-105'
                }`}
              />
            );
          })}
          <input
            type="color"
            value={activeLabelColor || meta?.defaultColor || resolvedBlock?.defaultColor || '#1e293b'}
            onChange={(e) => {
              const nextHex = e.target.value;
              persistTextPatch({ defaultLabelColor: nextHex });
              defaultLabelColorCommit.scheduleCommit(nextHex);
            }}
            onBlur={() => defaultLabelColorCommit.flushCommit()}
            aria-label="自訂預設文字顏色"
            className="w-6 h-6 rounded-full border border-slate-300 cursor-pointer overflow-hidden p-0 bg-transparent"
          />
        </div>
        <FavoriteColorQueue
          compact
          showWhenEmpty
          activeColor={activeLabelColor}
          onSelect={(hex) => {
            persistTextPatch({ defaultLabelColor: hex });
            onSaved?.('已儲存預設文字顏色');
          }}
          className="pt-1 border-t border-slate-200/70"
        />
        {!activeLabelColor && (
          <div className="text-[10px] text-slate-400">未指定（自動跟隨圖塊線條顏色）</div>
        )}
      </div>

      <p className="text-[10.5px] text-slate-500 px-1 leading-relaxed">
        以上設定為置入畫布時的預設文字標註樣式，變更後即時自動回存（不影響畫布上已放置的舊物件）。
      </p>
    </div>
  );
}

export function BlockAttributesModal({ target, onClose, onSaved }: BlockAttributesModalProps) {
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const [activeTab, setActiveTab] = useState<'basic' | 'object' | 'text'>('basic');

  const targetKey = target ? (target.kind === 'group' ? `g:${target.groupId}` : `b:${target.defId}`) : '';
  useEffect(() => {
    if (targetKey) setActiveTab('basic');
  }, [targetKey]);

  if (!target) return null;
  const isGroupTarget = target.kind === 'group';
  const ownerGroup = isGroupTarget
    ? blockGroups.find((g) => g.id === target.groupId) || null
    : null;
  const sampleDefId = isGroupTarget ? ownerGroup?.memberIds[0] || '' : target.defId;

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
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

        {/* 三分頁標籤列（基本屬性 / 物件屬性 / 文字屬性） */}
        <div className="px-4 py-2 border-b border-slate-200 bg-white shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80">
            <button
              type="button"
              onClick={() => setActiveTab('basic')}
              aria-selected={activeTab === 'basic'}
              className={`py-1.5 px-1 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                activeTab === 'basic'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Tag className="w-3.5 h-3.5 shrink-0" />
              <span>基本屬性</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('object')}
              aria-selected={activeTab === 'object'}
              className={`py-1.5 px-1 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                activeTab === 'object'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>物件屬性</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('text')}
              aria-selected={activeTab === 'text'}
              className={`py-1.5 px-1 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap ${
                activeTab === 'text'
                  ? 'bg-white text-amber-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Type className="w-3.5 h-3.5 shrink-0" />
              <span>文字屬性</span>
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto flex-1">
          {isGroupTarget && ownerGroup && activeTab !== 'basic' && (
            <div className="rounded-xl bg-indigo-50/90 border border-indigo-200/80 px-3 py-2 mb-2.5 text-[11px] text-indigo-800 leading-relaxed">
              群內全部 <strong className="font-mono">{ownerGroup.memberIds.length}</strong> 個圖塊將即時同步套用以下設定（變更即自動回存）。
            </div>
          )}
          {activeTab === 'basic' && (
            <BlockBasicAttributesForm target={target} onSaved={onSaved} />
          )}
          {activeTab === 'object' && sampleDefId && (
            <BlockObjectAttributesForm
              defId={sampleDefId}
              groupId={ownerGroup?.id}
              onSaved={onSaved}
            />
          )}
          {activeTab === 'text' && sampleDefId && (
            <BlockTextAttributesForm
              defId={sampleDefId}
              groupId={ownerGroup?.id}
              onSaved={onSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
}

import { Layers, RotateCcw, Save, SlidersHorizontal, Tag, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  ELEMENT_COLOR_EXISTING,
  ELEMENT_COLOR_NEW,
  ELEMENT_COLOR_PRESETS,
} from '../../constants/canvas';
import { LIBRARY_CATEGORIES } from '../../constants/categories';
import { getDefById } from '../../data/blocks';
import { classifyHexColor } from '../../engine/elementColor';
import {
  isValidPartCodePrefix,
  normalizePartCodeSegment,
  resolveBlockHasMaterialAttrs,
  sanitizePartCodePrefixInput,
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
  const updateBlockMetadata = useLibraryStore((s) => s.updateBlockMetadata);
  const updateBlockGroupBaseAttributes = useLibraryStore((s) => s.updateBlockGroupBaseAttributes);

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
  const [prefixError, setPrefixError] = useState<string | null>(null);
  const [defaultColor, setDefaultColor] = useState<string>(ELEMENT_COLOR_NEW);
  const [category, setCategory] = useState<Exclude<LibraryCategoryId, 'FAVORITES'>>('PE');
  const [measureMode, setMeasureMode] = useState<BlockMeasureMode>('UNIT');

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
      setName(ownerGroup.name?.trim() || resolvedBlock?.name || '');
      const prefix = sanitizePartCodePrefixInput(
        normalizePartCodeSegment(
          ownerGroup.partCodePrefix ||
            resolvedBlock?.partCodePrefix ||
            splitLegacyPartCode(resolvedBlock?.partCode).prefix
        )
      );
      setPartCodePrefix(prefix);
      setPrefixError(null);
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
      const rawColor = ownerGroup.defaultColor || resolvedBlock?.defaultColor || '';
      if (inferredHasAttrs) {
        const role = classifyHexColor(rawColor);
        setDefaultColor(role === 'EXISTING' ? ELEMENT_COLOR_EXISTING : ELEMENT_COLOR_NEW);
      } else {
        setDefaultColor(rawColor);
      }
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
      setName(resolvedBlock.name || '');
      const prefix = sanitizePartCodePrefixInput(
        normalizePartCodeSegment(
          resolvedBlock.partCodePrefix || splitLegacyPartCode(resolvedBlock.partCode).prefix
        )
      );
      setPartCodePrefix(prefix);
      setPrefixError(null);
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
      const rawColor = resolvedBlock.defaultColor || '';
      if (inferredHasAttrs) {
        const role = classifyHexColor(rawColor);
        setDefaultColor(role === 'EXISTING' ? ELEMENT_COLOR_EXISTING : ELEMENT_COLOR_NEW);
      } else {
        setDefaultColor(rawColor);
      }
    }
  }, [target, ownerGroup, resolvedBlock, blockGroups, blockMetadata, categoryOptions]);

  if (!target) return null;
  if (target.kind === 'group' && !ownerGroup) return null;
  if (target.kind === 'block' && !resolvedBlock) return null;

  const isGroupTarget = target.kind === 'group';

  const handleToggleHasAttrs = (nextVal: boolean) => {
    setHasMaterialAttrs(nextVal);
    if (!nextVal) {
      setPrefixError(null);
    }
    if (nextVal) {
      const role = classifyHexColor(defaultColor);
      if (role !== 'NEW' && role !== 'EXISTING') {
        setDefaultColor(ELEMENT_COLOR_NEW);
      }
    } else {
      const role = classifyHexColor(defaultColor);
      if (role === 'NEW' || role === 'EXISTING') {
        setDefaultColor('#334155');
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const normalizedPrefix = hasMaterialAttrs
      ? sanitizePartCodePrefixInput(normalizePartCodeSegment(partCodePrefix))
      : '';
    if (hasMaterialAttrs && !isValidPartCodePrefix(normalizedPrefix)) {
      setPrefixError('格式錯誤：請輸入 1 碼大寫英文 + 3 碼數字（例：A100）');
      return;
    }
    setPrefixError(null);
    const resolvedColor = hasMaterialAttrs
      ? classifyHexColor(defaultColor) === 'EXISTING'
        ? ELEMENT_COLOR_EXISTING
        : ELEMENT_COLOR_NEW
      : defaultColor || '';

    if (isGroupTarget && ownerGroup) {
      updateBlockGroupBaseAttributes(ownerGroup.id, {
        name: trimmedName || ownerGroup.name || resolvedBlock?.name || '圖塊群',
        partCodePrefix: normalizedPrefix,
        category,
        measureMode,
        hasMaterialAttrs,
        defaultColor: resolvedColor,
      });
      onSaved?.(
        `已套用圖塊群「${trimmedName || ownerGroup.name || '圖塊群'}」基礎屬性至全群 ${ownerGroup.memberIds.length} 個圖塊`
      );
      onClose();
      return;
    }

    if (resolvedBlock) {
      // 若單一圖塊屬於某個圖塊群，避免更改 category 時意外將成員移出群組頁籤
      const shouldUpdateSidebarCategory =
        !ownerGroup || category === ownerGroup.category;
      updateBlockMetadata(resolvedBlock.id, {
        name: trimmedName || resolvedBlock.name,
        partCodePrefix: normalizedPrefix,
        hasMaterialAttrs,
        defaultColor: resolvedColor,
        ...(shouldUpdateSidebarCategory ? { category } : {}),
        measureMode,
      });
      onSaved?.(`已更新「${trimmedName || resolvedBlock.name}」圖塊階段 1 基礎屬性`);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-1.5 min-w-0">
            {isGroupTarget ? (
              <Layers className="w-4 h-4 text-indigo-600 shrink-0" />
            ) : (
              <SlidersHorizontal className="w-4 h-4 text-blue-600 shrink-0" />
            )}
            <h3 className="text-sm font-bold text-slate-800 truncate">
              {isGroupTarget ? '編輯圖塊群基礎屬性（階段 1）' : '編輯圖塊基礎屬性（階段 1）'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          {/* 群組繼承說明 */}
          {isGroupTarget && ownerGroup && (
            <div className="rounded-xl bg-indigo-50/90 border border-indigo-200/80 px-3 py-2 text-[11px] text-indigo-800 leading-relaxed">
              在此設定一次，群內全部 <strong className="font-mono">{ownerGroup.memberIds.length}</strong> 個圖塊將自動套用相同的 4 項基礎屬性（個別圖塊日後仍可獨立微調）。
            </div>
          )}
          {!isGroupTarget && ownerGroup && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5 text-[11px] text-slate-600 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>
                此圖塊屬於圖塊群「<strong>{ownerGroup.name || '未命名群組'}</strong>」，此處修改僅套用於本圖塊。
              </span>
            </div>
          )}

          {/* 圖塊種類切換：有屬性圖塊 vs 無屬性圖塊 */}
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
                    ? 'border-red-500 bg-red-50/80 text-red-800 ring-1 ring-red-400/70'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-[11px]">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626] shrink-0" />
                  <span>有屬性圖塊</span>
                </div>
                <div className="text-[10px] opacity-80 mt-0.5">預設新設（紅）· 具 6 項物料屬性</div>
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
                <div className="text-[10px] opacity-80 mt-0.5">其他顏色 · 不顯示屬性不計 BOM</div>
              </button>
            </div>
          </div>

          {hasMaterialAttrs ? (
            <>
              {/* 階段 1 四項基礎屬性 */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-blue-600" />
                    <span>階段 1：4 項基礎物料屬性</span>
                  </span>
                  <span className="text-[10px] text-slate-400">例：PE管 / A010 / PE / M</span>
                </div>

                {/* 1. 名稱 + 2. 物料編號-前4碼 */}
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      1. 名稱
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="例：PE管"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      2. 物料編號-前4碼
                    </label>
                    <input
                      type="text"
                      maxLength={4}
                      value={partCodePrefix}
                      onChange={(e) => {
                        const next = sanitizePartCodePrefixInput(e.target.value);
                        setPartCodePrefix(next);
                        if (prefixError && isValidPartCodePrefix(next)) {
                          setPrefixError(null);
                        }
                      }}
                      placeholder="例：A100"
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
                  <p className="text-[11px] font-semibold text-rose-600 -mt-1">
                    {prefixError}
                  </p>
                )}

                {/* 3. 分類 + 4. 單位（固定 只 / M） */}
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      3. 分類
                    </label>
                    <select
                      value={category}
                      onChange={(e) =>
                        setCategory(e.target.value as Exclude<LibraryCategoryId, 'FAVORITES'>)
                      }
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
                      4. 單位
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => setMeasureMode('UNIT')}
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
                        onClick={() => setMeasureMode('METER')}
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

                <p className="text-[10px] text-slate-500 leading-relaxed pt-0.5">
                  「規格（如 Ø25）」與「物料編號-後5碼（如 00025）」將於貼上畫布後在進階屬性面板補齊，並自動記住同前 4 碼下的規格↔後 5 碼對照。
                </p>
              </div>

              {/* 預設施工狀態顏色（紅・新設 / 藍・既設） */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                  貼上畫布預設狀態（貼上後仍可於畫布一鍵紅↔藍切換）
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDefaultColor(ELEMENT_COLOR_NEW)}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition ${
                      classifyHexColor(defaultColor) !== 'EXISTING'
                        ? 'border-red-500 bg-red-50 text-red-700 ring-1 ring-red-400'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]" />
                    <span>新設・紅色（預設）</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDefaultColor(ELEMENT_COLOR_EXISTING)}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition ${
                      classifyHexColor(defaultColor) === 'EXISTING'
                        ? 'border-blue-500 bg-blue-50 text-blue-700 ring-1 ring-blue-400'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-[#1d4ed8]" />
                    <span>既設・藍色</span>
                  </button>
                </div>
              </div>
            </>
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
                  placeholder="輸入圖塊名稱"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 leading-relaxed">
                無屬性圖塊不具備 6 項物料屬性，貼入畫布後不顯示進階物料屬性欄位，且不列入新設材料領料統計清單。
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
                  預設顏色（其他非紅藍顏色）
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {OTHER_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setDefaultColor(sw.hex)}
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
                      onChange={(e) => setDefaultColor(e.target.value)}
                      aria-label="自訂其他顏色"
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                    />
                  </label>
                  {defaultColor && (
                    <button
                      type="button"
                      onClick={() => setDefaultColor('')}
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

        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            className={`px-3 py-1.5 rounded-lg text-white text-xs font-semibold flex items-center gap-1 ${
              isGroupTarget
                ? 'bg-indigo-600 hover:bg-indigo-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isGroupTarget ? '套用至整個圖塊群' : '儲存基礎屬性'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}


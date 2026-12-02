import { RotateCcw, Save, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  ELEMENT_COLOR_EXISTING,
  ELEMENT_COLOR_NEW,
  ELEMENT_COLOR_PRESETS,
} from '../../constants/canvas';
import { LIBRARY_CATEGORIES } from '../../constants/categories';
import { getDefById } from '../../data/blocks';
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
  const renameBlockGroup = useLibraryStore((s) => s.renameBlockGroup);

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
    if (!target || target.kind !== 'block') return null;
    const base = getDefById(target.defId, customBlocks);
    if (!base) return null;
    return resolveEffectiveBlockDef(base, blockMetadata, blockGroups);
  }, [target, customBlocks, blockMetadata, blockGroups]);

  const [name, setName] = useState('');
  const [partCode, setPartCode] = useState('');
  const [material, setMaterial] = useState('');
  const [spec, setSpec] = useState('');
  const [defaultColor, setDefaultColor] = useState<string>('');
  const [category, setCategory] = useState<Exclude<LibraryCategoryId, 'FAVORITES'>>('PE');
  const [measureMode, setMeasureMode] = useState<BlockMeasureMode>('UNIT');

  useEffect(() => {
    if (!target) return;
    if (target.kind === 'group') {
      const grp = blockGroups.find((g) => g.id === target.groupId);
      const coverId = grp?.memberIds[0];
      const coverDef = coverId ? getDefById(coverId, customBlocks) : undefined;
      setName(grp?.name?.trim() || (coverId && blockMetadata[coverId]?.name) || coverDef?.name || '');
      return;
    }
    if (resolvedBlock) {
      setName(resolvedBlock.name || '');
      setPartCode(resolvedBlock.partCode || '');
      setMaterial(resolvedBlock.material || '');
      setSpec(resolvedBlock.diameter || '');
      setDefaultColor(resolvedBlock.defaultColor || '');
      const validCat =
        resolvedBlock.category &&
        resolvedBlock.category !== '_DRAW_' &&
        resolvedBlock.category !== 'FAVORITES'
          ? (resolvedBlock.category as Exclude<LibraryCategoryId, 'FAVORITES'>)
          : categoryOptions[0]?.id || 'PE';
      setCategory(validCat);
      setMeasureMode(
        resolvedBlock.measureMode || (resolvedBlock.isScalablePipe ? 'METER' : 'UNIT')
      );
    }
  }, [target, resolvedBlock, blockGroups, blockMetadata, customBlocks, categoryOptions]);

  if (!target) return null;

  if (target.kind === 'group') {
    if (!ownerGroup) return null;
    const handleSaveGroupName = (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = name.trim();
      if (!trimmed) return;
      renameBlockGroup(ownerGroup.id, trimmed);
      onSaved?.(`已更新圖塊群名稱為「${trimmed}」（只同步名稱）`);
      onClose();
    };

    return (
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <form
          onSubmit={handleSaveGroupName}
          className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-800">修改圖塊群名稱</h3>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 text-xs">
            <p className="text-[11px] text-slate-500 leading-relaxed">
              同一個圖塊群（共 {ownerGroup.memberIds.length} 個圖塊）<strong>只同步「名稱」</strong>，群內各圖塊的編號、規格、顏色與計量方式各自獨立。
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                圖塊群共用名稱
              </label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="輸入圖塊群名稱"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>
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
              disabled={!name.trim()}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-40 flex items-center gap-1"
            >
              <Save className="w-3.5 h-3.5" />
              <span>儲存名稱</span>
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (!resolvedBlock) return null;

  const handleSaveBlock = (e: React.FormEvent) => {
    e.preventDefault();
    updateBlockMetadata(resolvedBlock.id, {
      name: name.trim() || resolvedBlock.name,
      partCode: partCode.trim(),
      material: material.trim(),
      spec: spec.trim(),
      defaultColor: defaultColor || '',
      category,
      measureMode,
    });
    onSaved?.(`已更新「${name.trim() || resolvedBlock.name}」圖塊預設屬性`);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSaveBlock}
        className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-800">編輯圖塊預設屬性</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          {/* 1. 名稱 + 2. 編號 */}
          <div className="grid grid-cols-5 gap-2">
            <div className="col-span-3">
              <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 mb-1">
                <span>名稱</span>
                {ownerGroup && (
                  <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 text-[10px] font-medium border border-indigo-200">
                    群組同名
                  </span>
                )}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="圖塊名稱"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                編號 <span className="text-[10px] font-normal text-slate-400">(BOM累計鍵)</span>
              </label>
              <input
                type="text"
                value={partCode}
                onChange={(e) => setPartCode(e.target.value)}
                placeholder="如 PE-025"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
              />
            </div>
          </div>

          {/* 3. 分類 + 4. 規格 / 材質 */}
          <div className="grid grid-cols-5 gap-2">
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">分類</label>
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
            <div className="col-span-1">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">材質</label>
              <select
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                className="w-full px-1.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="PE">PE</option>
                <option value="BPE">BPE</option>
                <option value="GIP">GIP</option>
                <option value="VI">VI</option>
                <option value="CIP">CIP</option>
                <option value="PVC">PVC</option>
                <option value="">無</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">規格</label>
              <input
                type="text"
                value={spec}
                onChange={(e) => setSpec(e.target.value)}
                placeholder="如 Ø25 / Ø100×25"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
              />
            </div>
          </div>

          {/* 5. 顏色（圖塊內物件預設顏色） */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              預設顏色（圖塊內物件顏色 · BOM 僅計全紅）
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDefaultColor(ELEMENT_COLOR_NEW)}
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition ${
                  defaultColor.toLowerCase() === ELEMENT_COLOR_NEW
                    ? 'border-red-500 bg-red-50 text-red-700 ring-1 ring-red-400'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]" />
                <span>紅・新設</span>
              </button>
              <button
                type="button"
                onClick={() => setDefaultColor(ELEMENT_COLOR_EXISTING)}
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition ${
                  defaultColor.toLowerCase() === ELEMENT_COLOR_EXISTING
                    ? 'border-blue-500 bg-blue-50 text-blue-700 ring-1 ring-blue-400'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#1d4ed8]" />
                <span>藍・既設</span>
              </button>
              <div className="w-px h-4 bg-slate-200 mx-0.5" />
              {OTHER_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() => setDefaultColor(sw.hex)}
                  aria-label={sw.title}
                  style={{ backgroundColor: sw.hex }}
                  className={`w-5 h-5 rounded-full transition ${
                    defaultColor.toLowerCase() === sw.hex
                      ? 'ring-2 ring-offset-1 ring-slate-800 scale-110'
                      : 'border border-black/15 opacity-85 hover:opacity-100'
                  }`}
                />
              ))}
              <label
                className="relative w-5 h-5 rounded-full border border-slate-300 cursor-pointer overflow-hidden flex items-center justify-center"
                style={{
                  background:
                    'conic-gradient(#dc2626, #d97706, #16a34a, #0ea5e9, #1d4ed8, #7c3aed, #dc2626)',
                }}
              >
                <input
                  type="color"
                  value={defaultColor || '#dc2626'}
                  onChange={(e) => setDefaultColor(e.target.value)}
                  aria-label="自訂其他顏色"
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
              {defaultColor && (
                <button
                  type="button"
                  onClick={() => setDefaultColor('')}
                  className="px-1.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-600 hover:bg-slate-100 flex items-center gap-0.5"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>原色</span>
                </button>
              )}
            </div>
          </div>

          {/* 6. 計量方式（個體 vs M數） */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              計量方式（零件個體 或 管長 M 數）
            </label>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => setMeasureMode('UNIT')}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition ${
                  measureMode === 'UNIT'
                    ? 'bg-white text-blue-700 shadow-xs border border-blue-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                個體（零件只數）
              </button>
              <button
                type="button"
                onClick={() => setMeasureMode('METER')}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition ${
                  measureMode === 'METER'
                    ? 'bg-white text-blue-700 shadow-xs border border-blue-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                M數（管長公尺）
              </button>
            </div>
          </div>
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
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1"
          >
            <Save className="w-3.5 h-3.5" />
            <span>儲存屬性</span>
          </button>
        </div>
      </form>
    </div>
  );
}

import { Calendar, CalendarRange, Check, RotateCcw, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyPickedRocDate,
  buildDefaultFileName,
  DEFAULT_PROJECT_CATEGORIES,
  formatRocDate,
  isoDateToRocDate,
  rocDateToIsoDate,
  type CaseBasicInfo,
} from '../../types/caseInfo';
import { isImeComposingEvent } from '../../utils/inputGuards';
import { BrandLogo } from '../common/BrandLogo';

export interface CaseBasicInfoModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialValue: CaseBasicInfo;
  /** 出圖區目前被手動改字覆寫的欄位數（僅編輯模式提示用） */
  manualOverrideCount?: number;
  onClose: () => void;
  /** 建立模式按下「建立案件」時觸發（編輯模式若未提供 onAutoSave 則退回此回呼） */
  onSubmit?: (value: CaseBasicInfo) => void;
  /** 編輯模式即時自動儲存回呼（防抖寫入，關閉前同步沖刷，不關閉彈窗） */
  onAutoSave?: (value: CaseBasicInfo) => void;
  /** 建立模式限定：略過填寫直接建立空白檔案並開始繪圖 */
  onSkipCreate?: () => void;
}

function shouldStartAutoLinked(mode: 'create' | 'edit', info: CaseBasicInfo): boolean {
  if (mode === 'create') return true;
  const trimmed = info.fileName.trim();
  if (!trimmed || trimmed.startsWith('未命名竣工圖')) return true;
  const built = buildDefaultFileName(info.projectCode, info.projectLocation);
  return built.length > 0 && trimmed === built;
}

function normalizeCaseBasicInfoDraft(draft: CaseBasicInfo, autoLinked: boolean): CaseBasicInfo {
  const autoBuiltName = buildDefaultFileName(draft.projectCode, draft.projectLocation);
  const resolvedFileName = autoLinked
    ? autoBuiltName || draft.fileName.trim()
    : draft.fileName.trim() || autoBuiltName;
  return {
    ...draft,
    fileName: resolvedFileName,
    projectCode: draft.projectCode.trim(),
    drawingZone: draft.drawingZone.trim(),
    projectLocation: draft.projectLocation.trim(),
    contractor: draft.contractor.trim(),
    excavationPermitNo: (draft.excavationPermitNo || '').trim(),
    dispatchNo: (draft.dispatchNo || '').trim(),
    constructionDate: draft.constructionDate.trim(),
    projectCategory: draft.projectCategory.trim() || DEFAULT_PROJECT_CATEGORIES[0],
    notes: (draft.notes || '').trim(),
  };
}

export function CaseBasicInfoModal({
  open,
  mode,
  initialValue,
  manualOverrideCount = 0,
  onClose,
  onSubmit,
  onAutoSave,
  onSkipCreate,
}: CaseBasicInfoModalProps) {
  const [draft, setDraft] = useState<CaseBasicInfo>(initialValue);
  const [autoLinked, setAutoLinked] = useState<boolean>(() =>
    shouldStartAutoLinked(mode, initialValue)
  );
  const [editSaveState, setEditSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const singleDateInputRef = useRef<HTMLInputElement>(null);
  const rangeEndDateInputRef = useRef<HTMLInputElement>(null);
  const projectCodeInputRef = useRef<HTMLInputElement>(null);

  const wasOpenRef = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const autoLinkedRef = useRef(autoLinked);
  autoLinkedRef.current = autoLinked;
  const lastSavedJsonRef = useRef<string>('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAutoSaveRef = useRef(onAutoSave);
  onAutoSaveRef.current = onAutoSave;
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;

  const flushAutoSave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (mode !== 'edit') return;
    const normalized = normalizeCaseBasicInfoDraft(draftRef.current, autoLinkedRef.current);
    const serialized = JSON.stringify(normalized);
    if (serialized === lastSavedJsonRef.current) {
      return;
    }
    lastSavedJsonRef.current = serialized;
    const handler = onAutoSaveRef.current ?? onSubmitRef.current;
    handler?.(normalized);
    setEditSaveState('saved');
  }, [mode]);

  const handleClose = useCallback(() => {
    flushAutoSave();
    onClose();
  }, [flushAutoSave, onClose]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const nextDraft: CaseBasicInfo = {
      ...initialValue,
      excavationPermitNo: initialValue.excavationPermitNo ?? '',
      dispatchNo: initialValue.dispatchNo ?? '',
      notes: initialValue.notes ?? '',
    };
    const nextAutoLinked = shouldStartAutoLinked(mode, nextDraft);
    setDraft(nextDraft);
    setAutoLinked(nextAutoLinked);
    draftRef.current = nextDraft;
    autoLinkedRef.current = nextAutoLinked;
    lastSavedJsonRef.current = JSON.stringify(
      normalizeCaseBasicInfoDraft(nextDraft, nextAutoLinked)
    );
    setEditSaveState('idle');

    const timer = window.setTimeout(() => {
      projectCodeInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, mode, initialValue]);

  // 編輯模式：任一欄位異動後 250ms 防抖動自動回存
  useEffect(() => {
    if (!open || mode !== 'edit' || !wasOpenRef.current) return;
    if (draft !== draftRef.current || autoLinked !== autoLinkedRef.current) return;
    const normalized = normalizeCaseBasicInfoDraft(draft, autoLinked);
    const serialized = JSON.stringify(normalized);
    if (serialized === lastSavedJsonRef.current) return;

    setEditSaveState('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      flushAutoSave();
    }, 250);

    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [open, mode, draft, autoLinked, flushAutoSave]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposingEvent(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleClose]);

  if (!open) return null;

  const autoBuiltName = buildDefaultFileName(draft.projectCode, draft.projectLocation);

  const updateProjectCode = (projectCode: string) => {
    setDraft((prev) => {
      const nextAuto = buildDefaultFileName(projectCode, prev.projectLocation);
      return {
        ...prev,
        projectCode,
        fileName: autoLinked ? nextAuto : prev.fileName,
      };
    });
  };

  const updateProjectLocation = (projectLocation: string) => {
    setDraft((prev) => {
      const nextAuto = buildDefaultFileName(prev.projectCode, projectLocation);
      return {
        ...prev,
        projectLocation,
        fileName: autoLinked ? nextAuto : prev.fileName,
      };
    });
  };

  const updateManualFileName = (fileName: string) => {
    setAutoLinked(false);
    setDraft((prev) => ({ ...prev, fileName }));
  };

  const relinkAutoFileName = () => {
    setAutoLinked(true);
    setDraft((prev) => ({
      ...prev,
      fileName: buildDefaultFileName(prev.projectCode, prev.projectLocation),
    }));
  };

  const triggerNativeDatePicker = (input: HTMLInputElement | null) => {
    if (!input) return;
    const pickerInput = input as HTMLInputElement & { showPicker?: () => void };
    if (typeof pickerInput.showPicker === 'function') {
      try {
        pickerInput.showPicker();
        return;
      } catch {
        // fallback for browsers blocking showPicker
      }
    }
    input.focus();
    input.click();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'edit') {
      flushAutoSave();
      return;
    }
    onSubmit?.(normalizeCaseBasicInfoDraft(draft, autoLinked));
  };

  const hasStartDate = draft.constructionDate.trim().length > 0;
  const isoPreviewDate = rocDateToIsoDate(draft.constructionDate);

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden"
      >
        {/* 頂部標題列 */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size={32} />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                {mode === 'create' ? '新增案件檔案' : '案件基本資料'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {mode === 'create'
                  ? '單一資料源 · 建立後自動同步檔名與出圖表欄位'
                  : '單一資料源 · 變更即時自動儲存，同步檔名與未手動改字的出圖表欄位'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="關閉視窗"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 內容捲動區 */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 text-xs">
          {/* 檔名（自動產生） */}
          <div className="rounded-xl bg-blue-50/60 border border-blue-200/80 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="case-info-filename"
                className="text-[11px] font-bold text-blue-900 flex items-center gap-1"
              >
                <span>檔名</span>
                <span className="font-medium text-blue-600">
                  {autoLinked ? '（自動：工程編號 + 工程位置）' : '（已自訂檔名）'}
                </span>
              </label>
              {!autoLinked && (
                <button
                  type="button"
                  onClick={relinkAutoFileName}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-blue-200 text-[10.5px] font-semibold text-blue-700 hover:bg-blue-100/70 transition"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>套用自動檔名</span>
                </button>
              )}
            </div>
            <input
              id="case-info-filename"
              type="text"
              value={autoLinked ? autoBuiltName : draft.fileName}
              onChange={(e) => updateManualFileName(e.target.value)}
              placeholder="輸入工程編號與工程位置後自動產生（可手動微調）"
              className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-blue-200 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {/* 工程編號 + 圖區 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="case-info-project-code"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                工程編號（案號）
              </label>
              <input
                ref={projectCodeInputRef}
                id="case-info-project-code"
                type="text"
                value={draft.projectCode}
                onChange={(e) => updateProjectCode(e.target.value)}
                placeholder="例：工-15 540344-1"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <div>
              <label
                htmlFor="case-info-drawing-zone"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                圖區
              </label>
              <input
                id="case-info-drawing-zone"
                type="text"
                value={draft.drawingZone}
                onChange={(e) => setDraft((prev) => ({ ...prev, drawingZone: e.target.value }))}
                placeholder="例：A3-01、711區"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          {/* 工程位置 */}
          <div>
            <label
              htmlFor="case-info-location"
              className="block text-[11px] font-bold text-slate-700 mb-1"
            >
              工程位置
            </label>
            <input
              id="case-info-location"
              type="text"
              value={draft.projectLocation}
              onChange={(e) => updateProjectLocation(e.target.value)}
              placeholder="例：西屯路二段103-12號"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {/* 承裝商 */}
          <div>
            <label
              htmlFor="case-info-contractor"
              className="block text-[11px] font-bold text-slate-700 mb-1"
            >
              承裝商
            </label>
            <input
              id="case-info-contractor"
              type="text"
              value={draft.contractor}
              onChange={(e) => setDraft((prev) => ({ ...prev, contractor: e.target.value }))}
              placeholder="例：欣中燃氣工程有限公司、相互關懷"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {/* 挖路許可證號 + 派工編號 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="case-info-permit"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                挖路許可證號 <span className="font-normal text-slate-400">（選填）</span>
              </label>
              <input
                id="case-info-permit"
                type="text"
                value={draft.excavationPermitNo || ''}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, excavationPermitNo: e.target.value }))
                }
                placeholder="例：U151060173"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <div>
              <label
                htmlFor="case-info-dispatch"
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                派工編號 <span className="font-normal text-slate-400">（選填）</span>
              </label>
              <input
                id="case-info-dispatch"
                type="text"
                value={draft.dispatchNo || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, dispatchNo: e.target.value }))}
                placeholder="例：第D301020479號"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          {/* 施工日期（支援單日或區間 + 今天 / 日曆快填） */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="case-info-date"
                className="text-[11px] font-bold text-slate-700"
              >
                施工日期
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, constructionDate: formatRocDate() }))
                  }
                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 text-[10.5px] font-semibold text-slate-700 transition"
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={() => triggerNativeDatePicker(singleDateInputRef.current)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 text-[10.5px] font-semibold text-slate-700 transition"
                >
                  <Calendar className="w-3 h-3" />
                  <span>{hasStartDate ? '改起日' : '選日期'}</span>
                </button>
                {hasStartDate && (
                  <button
                    type="button"
                    onClick={() => triggerNativeDatePicker(rangeEndDateInputRef.current)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 border border-slate-200 text-[10.5px] font-semibold text-slate-700 transition"
                  >
                    <CalendarRange className="w-3 h-3" />
                    <span>+ 迄日</span>
                  </button>
                )}
              </div>
            </div>
            <div className="relative">
              <input
                id="case-info-date"
                type="text"
                value={draft.constructionDate}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, constructionDate: e.target.value }))
                }
                placeholder="例：115.02.08~115.02.10 或 115.11.29"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
              {/* 隱藏原生日期選擇器（單日／起日） */}
              <input
                ref={singleDateInputRef}
                type="date"
                value={isoPreviewDate}
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const roc = isoDateToRocDate(e.target.value);
                  if (!roc) return;
                  setDraft((prev) => ({
                    ...prev,
                    constructionDate: applyPickedRocDate(prev.constructionDate, roc, 'single'),
                  }));
                }}
                className="sr-only"
              />
              {/* 隱藏原生日期選擇器（區間迄日） */}
              <input
                ref={rangeEndDateInputRef}
                type="date"
                value={isoPreviewDate}
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const roc = isoDateToRocDate(e.target.value);
                  if (!roc) return;
                  setDraft((prev) => ({
                    ...prev,
                    constructionDate: applyPickedRocDate(prev.constructionDate, roc, 'rangeEnd'),
                  }));
                }}
                className="sr-only"
              />
            </div>
          </div>

          {/* 工程類別（自由輸入 + 常用快選標籤） */}
          <div>
            <label
              htmlFor="case-info-category"
              className="block text-[11px] font-bold text-slate-700 mb-1"
            >
              工程類別
            </label>
            <input
              id="case-info-category"
              type="text"
              value={draft.projectCategory}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, projectCategory: e.target.value }))
              }
              placeholder="例：欣中天然氣公司管線竣工圖"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {DEFAULT_PROJECT_CATEGORIES.map((category) => {
                const active = draft.projectCategory.trim() === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, projectCategory: category }))
                    }
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border transition ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 備註 */}
          <div>
            <label
              htmlFor="case-info-notes"
              className="block text-[11px] font-bold text-slate-700 mb-1"
            >
              備註 <span className="font-normal text-slate-400">（選填）</span>
            </label>
            <textarea
              id="case-info-notes"
              rows={2}
              value={draft.notes || ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="例：該案整壓器由內管安裝"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 resize-none"
            />
          </div>

          {mode === 'edit' && manualOverrideCount > 0 && (
            <div className="rounded-xl bg-amber-50/90 border border-amber-200 px-3 py-2 text-[11px] text-amber-800 flex items-start gap-2">
              <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span>
                此案出圖表已有 <strong>{manualOverrideCount}</strong> 個欄位手動改字，自動儲存時將保留您的手動排版微調；若需整份對齊案件資料，可於出圖區點擊「帶回案件資料」。
              </span>
            </div>
          )}
        </div>

        {/* 底部操作列 */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2 shrink-0">
          {mode === 'create' ? (
            <>
              {onSkipCreate ? (
                <button
                  type="button"
                  onClick={onSkipCreate}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition"
                >
                  略過直接建立
                </button>
              ) : (
                <span className="text-[10.5px] text-slate-400 hidden sm:inline">
                  可於建立後隨時修改案件資料
                </span>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-600 transition"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition"
                >
                  建立案件
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1 font-semibold shrink-0 ${
                    editSaveState === 'saving' ? 'text-amber-600' : 'text-emerald-700'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {editSaveState === 'saving' ? '自動儲存中...' : '變更已即時自動儲存'}
                  </span>
                </span>
                <span className="text-[10.5px] text-slate-400 hidden sm:inline truncate">
                  · 出圖表手動改字不會回寫此處
                </span>
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition shrink-0 ml-auto"
              >
                關閉
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

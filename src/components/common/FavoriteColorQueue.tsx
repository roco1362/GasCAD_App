import { Pin, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUiStore } from '../../store/useUiStore';
import { formatHexDisplay, normalizeHexColor } from '../../utils/favoriteColors';

/**
 * 原生 `<input type="color">` 在拖曳調色盤時會高頻觸發 `onChange`，
 * 透過防抖（預設 600ms）＋ `onBlur`／卸載時立即沖刷，確保只將最終選定的顏色寫入常用色佇列，不致拖曳洗版。
 */
export function useCommittedColorPicker(
  onCommit?: (hex: string) => void,
  delayMs = 600
) {
  const recordFavoriteColor = useUiStore((s) => s.recordFavoriteColor);
  const pendingHexRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  const commitNow = useCallback(
    (rawHex: string) => {
      const normalized = normalizeHexColor(rawHex);
      if (!normalized) return;
      recordFavoriteColor(normalized);
      onCommitRef.current?.(normalized);
    },
    [recordFavoriteColor]
  );

  const flushCommit = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingHexRef.current;
    pendingHexRef.current = null;
    if (pending) {
      commitNow(pending);
    }
  }, [commitNow]);

  const scheduleCommit = useCallback(
    (rawHex: string) => {
      const normalized = normalizeHexColor(rawHex);
      if (!normalized) return;
      pendingHexRef.current = normalized;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        const pending = pendingHexRef.current;
        pendingHexRef.current = null;
        if (pending) {
          commitNow(pending);
        }
      }, delayMs);
    },
    [commitNow, delayMs]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const pending = pendingHexRef.current;
      pendingHexRef.current = null;
      if (pending) {
        commitNow(pending);
      }
    };
  }, [commitNow]);

  return useMemo(() => ({ scheduleCommit, flushCommit }), [scheduleCommit, flushCommit]);
}

export interface HexColorInputProps {
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * 精簡 `#HEX` 色碼輸入框：支援直接輸入或貼上 `#RRGGBB` / `RRGGBB` / `#RGB`，
 * 按 Enter 或失焦時正規化套用並自動記錄至常用色佇列。
 */
export function HexColorInput({
  value,
  onChange,
  disabled = false,
  ariaLabel = '輸入色碼',
  className = '',
}: HexColorInputProps) {
  const recordFavoriteColor = useUiStore((s) => s.recordFavoriteColor);
  const formatted = formatHexDisplay(value) || '#0F172A';
  const [draft, setDraft] = useState(formatted);
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setDraft(formatted);
    }
  }, [formatted, isEditing]);

  const commitDraft = useCallback(() => {
    const normalized = normalizeHexColor(draft);
    if (normalized) {
      onChange(normalized);
      recordFavoriteColor(normalized);
      setDraft(normalized.toUpperCase());
    } else {
      setDraft(formatted);
    }
  }, [draft, formatted, onChange, recordFavoriteColor]);

  return (
    <input
      type="text"
      inputMode="text"
      spellCheck={false}
      maxLength={7}
      disabled={disabled}
      aria-label={ariaLabel}
      value={draft}
      onFocus={(e) => {
        setIsEditing(true);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setIsEditing(false);
        commitDraft();
      }}
      onChange={(e) => setDraft(e.target.value.toUpperCase())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitDraft();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(formatted);
          e.currentTarget.blur();
        }
      }}
      className={`w-[68px] px-1.5 py-0.5 text-[10.5px] font-mono uppercase rounded border border-slate-300 bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-40 ${className}`}
    />
  );
}

export interface FavoriteColorQueueProps {
  /** 目前作用中的顏色（用於高亮對應色票與釘選切換） */
  activeColor?: string | null;
  /** 點擊色票套用顏色時的回呼（參數已正規化為小寫 `#rrggbb`） */
  onSelect: (hex: string) => void;
  /** 停用所有按鈕（例如物件鎖定） */
  disabled?: boolean;
  /** 精簡模式（浮動列、繪圖預設、圖塊屬性用）；false 為完整模式（出圖區欄位設定用） */
  compact?: boolean;
  /** 尚無任何常用色紀錄時是否仍顯示區塊與釘選按鈕 */
  showWhenEmpty?: boolean;
  className?: string;
}

/**
 * 全站共用的「常用色佇列」元件：
 * - 自動列出已釘選色（排前、帶琥珀角標）與最近使用自訂色（LRU，上限 8 色）
 * - 支援單鍵套用、釘選目前色、右鍵切換釘選、懸停或管理模式單色移除、清空最近使用
 */
export function FavoriteColorQueue({
  activeColor,
  onSelect,
  disabled = false,
  compact = false,
  showWhenEmpty = !compact,
  className = '',
}: FavoriteColorQueueProps) {
  const favoriteColors = useUiStore((s) => s.favoriteColors);
  const recordFavoriteColor = useUiStore((s) => s.recordFavoriteColor);
  const togglePinFavoriteColor = useUiStore((s) => s.togglePinFavoriteColor);
  const removeFavoriteColor = useUiStore((s) => s.removeFavoriteColor);
  const clearRecentFavoriteColors = useUiStore((s) => s.clearRecentFavoriteColors);
  const [manageMode, setManageMode] = useState(false);

  const normalizedActive = normalizeHexColor(activeColor);
  const { pinned, recent } = favoriteColors;
  const hasAny = pinned.length > 0 || recent.length > 0;
  const isActivePinned = Boolean(normalizedActive && pinned.includes(normalizedActive));

  // 當佇列已清空時自動關閉管理模式
  useEffect(() => {
    if (!hasAny && manageMode) {
      setManageMode(false);
    }
  }, [hasAny, manageMode]);

  if (!hasAny && !showWhenEmpty) {
    return null;
  }

  const swatchSizeClass = compact ? 'w-4.5 h-4.5' : 'w-5 h-5';

  const handleSelectSwatch = (hex: string) => {
    if (disabled) return;
    onSelect(hex);
    recordFavoriteColor(hex);
  };

  const renderSwatch = (hex: string, isPinned: boolean) => {
    const isActive = normalizedActive === hex;
    const upper = hex.toUpperCase();
    const tooltipText = isPinned
      ? `已釘選常用色 ${upper}（點擊套用・右鍵取消釘選）`
      : `最近使用 ${upper}（點擊套用・右鍵釘選常駐）`;

    return (
      <div key={`${isPinned ? 'p' : 'r'}-${hex}`} className="relative group shrink-0">
        <button
          type="button"
          disabled={disabled}
          onClick={() => handleSelectSwatch(hex)}
          onContextMenu={(e) => {
            e.preventDefault();
            if (disabled) return;
            togglePinFavoriteColor(hex);
          }}
          title={tooltipText}
          aria-label={tooltipText}
          style={{ backgroundColor: hex }}
          className={`${swatchSizeClass} rounded-full transition block disabled:opacity-35 ${
            isActive
              ? 'ring-2 ring-offset-1 ring-slate-800 scale-105'
              : 'border border-black/15 opacity-90 hover:opacity-100 hover:scale-105'
          }`}
        />

        {/* 已釘選角標 */}
        {isPinned && !manageMode && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 border border-white shadow-xs"
          />
        )}

        {/* 單色移除按鈕（桌面滑過或管理模式下顯示） */}
        {!disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              removeFavoriteColor(hex);
            }}
            title={`從常用色移除 ${upper}`}
            aria-label={`移除常用色 ${upper}`}
            className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-slate-700 hover:bg-rose-600 text-white flex items-center justify-center shadow-xs transition ${
              manageMode
                ? 'opacity-100 scale-100'
                : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus:opacity-100 focus:pointer-events-auto'
            }`}
          >
            <X className="w-2.5 h-2.5" strokeWidth={2.5} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className={`space-y-1 ${className}`}>
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] font-semibold text-slate-500">常用色佇列</span>
        <div className="flex items-center gap-1">
          {normalizedActive && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => togglePinFavoriteColor(normalizedActive)}
              title={
                isActivePinned
                  ? `取消釘選 ${normalizedActive.toUpperCase()}`
                  : `將目前顏色 ${normalizedActive.toUpperCase()} 釘選至常用色`
              }
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-semibold border transition disabled:opacity-35 ${
                isActivePinned
                  ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700'
              }`}
            >
              <Pin className="w-2.5 h-2.5" />
              <span>{isActivePinned ? '已釘選' : '釘選目前色'}</span>
            </button>
          )}
          {hasAny && !disabled && (
            <button
              type="button"
              onClick={() => setManageMode((v) => !v)}
              title={manageMode ? '完成整理' : '移除個別常用色'}
              className={`px-1 py-0.5 rounded text-[9.5px] font-medium transition ${
                manageMode
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100'
              }`}
            >
              {manageMode ? '完成' : '整理'}
            </button>
          )}
          {recent.length > 0 && !disabled && (
            <button
              type="button"
              onClick={() => clearRecentFavoriteColors()}
              title="清空最近使用紀錄（保留已釘選常用色）"
              className="px-1 py-0.5 rounded text-[9.5px] text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
            >
              清空
            </button>
          )}
        </div>
      </div>

      {hasAny ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {pinned.map((hex) => renderSwatch(hex, true))}
          {pinned.length > 0 && recent.length > 0 && (
            <span aria-hidden="true" className="w-px h-3.5 bg-slate-200 mx-0.5 shrink-0" />
          )}
          {recent.map((hex) => renderSwatch(hex, false))}
        </div>
      ) : (
        <div className="text-[9.5px] text-slate-400">
          自訂調色後自動記錄（最多 8 色），或點「釘選目前色」常駐。
        </div>
      )}
    </div>
  );
}

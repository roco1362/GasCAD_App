import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isImeComposingEvent } from '../../utils/inputGuards';

export interface QuickSelectDropdownProps {
  id: string;
  label: string;
  value: string;
  options: string[];
  placeholder?: string;
  addPlaceholder?: string;
  menuPlacement?: 'bottom' | 'top';
  onChange: (nextValue: string) => void;
  onAddOption: (newValue: string) => void;
  onRemoveOption: (targetValue: string) => void;
}

/**
 * 常用下拉快速選單（支援點選快填、自由輸入微調、即時新增常用項與移除項目）。
 */
export function QuickSelectDropdown({
  id,
  label,
  value,
  options,
  placeholder,
  addPlaceholder = '新增常用項目...',
  menuPlacement = 'bottom',
  onChange,
  onAddOption,
  onRemoveOption,
}: QuickSelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [newItemText, setNewItemText] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  const trimmedValue = value.trim();
  const canQuickAddCurrent = trimmedValue.length > 0 && !options.includes(trimmedValue);

  const commitNewItem = () => {
    const trimmed = newItemText.trim();
    if (!trimmed) return;
    onAddOption(trimmed);
    onChange(trimmed);
    setNewItemText('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="block text-[11px] font-bold text-slate-700 mb-1">
        {label}
      </label>

      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (isImeComposingEvent(e)) return;
            if (e.key === 'Escape' && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            } else if (e.key === 'ArrowDown' && !open) {
              e.preventDefault();
              setOpen(true);
            }
          }}
          placeholder={placeholder}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          className="w-full pl-2.5 pr-8 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setOpen((prev) => !prev)}
          aria-label={`展開${label}快速選單`}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {open && (
        <div
          className={`absolute left-0 right-0 z-30 rounded-xl bg-white border border-slate-200 shadow-lg overflow-hidden ${
            menuPlacement === 'top' ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
        >
          {canQuickAddCurrent && (
            <button
              type="button"
              onClick={() => {
                onAddOption(trimmedValue);
                setOpen(false);
              }}
              className="w-full px-2.5 py-1.5 text-left text-[11px] font-semibold text-blue-700 bg-blue-50/80 hover:bg-blue-100/80 border-b border-blue-100 flex items-center gap-1.5 transition"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">將「{trimmedValue}」加入常用選單</span>
            </button>
          )}

          <div className="max-h-44 overflow-y-auto py-1">
            {options.length === 0 ? (
              <div className="px-3 py-2 text-[11px] text-slate-400 text-center">
                尚無常用項目，請於下方新增
              </div>
            ) : (
              options.map((opt) => {
                const active = trimmedValue === opt;
                return (
                  <div
                    key={opt}
                    className={`group flex items-center gap-1 px-2 py-0.5 ${
                      active ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onChange(opt);
                        setOpen(false);
                      }}
                      className={`flex-1 min-w-0 flex items-center gap-1.5 px-1 py-1 text-left text-xs rounded transition ${
                        active ? 'font-bold text-blue-700' : 'text-slate-700'
                      }`}
                    >
                      <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
                        {active && <Check className="w-3.5 h-3.5 text-blue-600" />}
                      </span>
                      <span className="truncate">{opt}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveOption(opt);
                      }}
                      aria-label={`移除常用選項 ${opt}`}
                      title="從常用選單移除"
                      className="w-6 h-6 shrink-0 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-100 bg-slate-50/80 p-1.5 flex items-center gap-1.5">
            <input
              type="text"
              value={newItemText}
              onChange={(e) => setNewItemText(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposingEvent(e)) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  commitNewItem();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              placeholder={addPlaceholder}
              className="flex-1 min-w-0 px-2 py-1 rounded-md bg-white border border-slate-200 text-[11px] text-slate-900 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={commitNewItem}
              disabled={!newItemText.trim()}
              className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] font-semibold shrink-0 transition"
            >
              <Plus className="w-3 h-3" />
              <span>新增</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

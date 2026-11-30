import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';

interface CategoryManagerModalProps {
  open: boolean;
  onClose: () => void;
}

export function CategoryManagerModal({ open, onClose }: CategoryManagerModalProps) {
  const customCategories = useLibraryStore((s) => s.customCategories);
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const activeCategory = useLibraryStore((s) => s.activeCategory);
  const setActiveCategory = useLibraryStore((s) => s.setActiveCategory);
  const addCustomCategory = useLibraryStore((s) => s.addCustomCategory);
  const renameCustomCategory = useLibraryStore((s) => s.renameCustomCategory);
  const deleteCustomCategory = useLibraryStore((s) => s.deleteCustomCategory);
  const showToast = useUiStore((s) => s.showToast);

  const [newName, setNewName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setNewName('');
    setErrorMsg('');
    setEditingId(null);
    setConfirmDeleteId(null);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingId) {
          setEditingId(null);
          setErrorMsg('');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, editingId, onClose]);

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setErrorMsg('請輸入類別名稱');
      inputRef.current?.focus();
      return;
    }
    const created = addCustomCategory(trimmed);
    if (!created) {
      setErrorMsg('此類別名稱已存在或與內建類別重複');
      inputRef.current?.focus();
      return;
    }
    showToast(`✓ 已新增圖塊類別「${created.name}」`);
    onClose();
  };

  const handleCommitRename = (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setErrorMsg('類別名稱不可為空白');
      return;
    }
    const ok = renameCustomCategory(id, trimmed);
    if (!ok) {
      setErrorMsg('此類別名稱已存在或與內建類別重複');
      return;
    }
    setEditingId(null);
    setErrorMsg('');
    showToast(`✓ 已將類別更名為「${trimmed}」`);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/35 backdrop-blur-[1px] flex items-center justify-center p-4 no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xs rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <h3 className="text-sm font-bold text-slate-800">新增圖塊類別</h3>
          <button
            type="button"
            onClick={onClose}
            title="關閉"
            className="w-6 h-6 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3">
          <form onSubmit={handleAdd} className="flex gap-1.5">
            <input
              ref={inputRef}
              type="text"
              value={newName}
              maxLength={20}
              onChange={(e) => {
                setNewName(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder="輸入新類別名稱（如：閥類、配件）"
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1 shrink-0 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新增</span>
            </button>
          </form>

          {errorMsg && (
            <p className="text-[11px] text-rose-600 font-medium -mt-1">{errorMsg}</p>
          )}

          {customCategories.length > 0 && (
            <div className="border-t border-slate-100 pt-2.5 flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold text-slate-500">已建立的自訂類別</div>
              <div className="max-h-48 overflow-y-auto flex flex-col gap-1 pr-0.5">
                {customCategories.map((cat) => {
                  const blockCount = customBlocks.filter((b) => b.category === cat.id).length;
                  const isEditing = editingId === cat.id;
                  const isConfirming = confirmDeleteId === cat.id;
                  const isActive = activeCategory === cat.id;

                  return (
                    <div
                      key={cat.id}
                      className={`rounded-lg border px-2 py-1.5 flex items-center justify-between gap-1.5 transition ${
                        isActive
                          ? 'border-blue-300 bg-blue-50/50'
                          : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                          <input
                            type="text"
                            autoFocus
                            maxLength={20}
                            value={editingName}
                            onChange={(e) => {
                              setEditingName(e.target.value);
                              if (errorMsg) setErrorMsg('');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleCommitRename(cat.id);
                              }
                            }}
                            className="flex-1 min-w-0 px-1.5 py-0.5 text-xs border border-blue-400 rounded bg-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleCommitRename(cat.id)}
                            title="確認更名"
                            className="w-6 h-6 rounded text-emerald-600 hover:bg-emerald-50 flex items-center justify-center shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setErrorMsg('');
                            }}
                            title="取消"
                            className="w-6 h-6 rounded text-slate-400 hover:bg-slate-200/70 flex items-center justify-center shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : isConfirming ? (
                        <div className="flex items-center justify-between gap-1 flex-1 min-w-0">
                          <span className="text-[11px] text-rose-700 font-medium truncate">
                            含 {blockCount} 個圖塊，確定刪除？
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                deleteCustomCategory(cat.id);
                                setConfirmDeleteId(null);
                                showToast(`已刪除類別「${cat.name}」`);
                              }}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold"
                            >
                              刪除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-semibold"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveCategory(cat.id);
                              onClose();
                            }}
                            className="flex-1 min-w-0 text-left flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700 truncate"
                          >
                            <span className="truncate">{cat.name}</span>
                            <span className="text-[10px] text-slate-400 font-mono shrink-0">
                              ({blockCount})
                            </span>
                          </button>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(cat.id);
                                setEditingName(cat.name);
                                setConfirmDeleteId(null);
                                setErrorMsg('');
                              }}
                              title="重新命名"
                              className="w-6 h-6 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 flex items-center justify-center transition"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (blockCount > 0) {
                                  setConfirmDeleteId(cat.id);
                                  setEditingId(null);
                                } else {
                                  deleteCustomCategory(cat.id);
                                  showToast(`已刪除類別「${cat.name}」`);
                                }
                              }}
                              title="刪除類別"
                              className="w-6 h-6 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

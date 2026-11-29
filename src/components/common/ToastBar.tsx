import { useUiStore } from '../../store/useUiStore';

export function ToastBar() {
  const message = useUiStore((s) => s.toastMessage);

  return (
    <div
      className={`fixed bottom-11 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-xl bg-slate-900/92 text-white text-xs font-medium shadow-lg pointer-events-none transition-opacity duration-200 z-[70] no-print ${
        message ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {message || ''}
    </div>
  );
}

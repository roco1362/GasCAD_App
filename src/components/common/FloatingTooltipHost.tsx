import { useEffect, useRef, useState } from 'react';
import { useDeviceStore } from '../../store/useDeviceStore';

type TooltipPos = 'top' | 'bottom' | 'left' | 'right';

interface TooltipState {
  id: number;
  text: string;
  x: number;
  y: number;
  pos: TooltipPos;
  fading: boolean;
}

const HOLD_MS = 1450;
const FADE_MS = 450;
const GAP = 8;

function resolveTooltipPlacement(
  rect: DOMRect,
  preferred: string | null
): { x: number; y: number; pos: TooltipPos } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let pos: TooltipPos;
  if (
    preferred === 'top' ||
    preferred === 'bottom' ||
    preferred === 'left' ||
    preferred === 'right'
  ) {
    pos = preferred;
  } else if (rect.top < 76) {
    pos = 'bottom';
  } else if (rect.left < 68) {
    pos = 'right';
  } else if (vw - rect.right < 88) {
    pos = 'left';
  } else {
    pos = 'top';
  }

  // 邊界翻轉保護，避免氣泡超出視窗外
  if (pos === 'top' && rect.top < 40) pos = 'bottom';
  if (pos === 'bottom' && vh - rect.bottom < 40) pos = 'top';
  if (pos === 'right' && vw - rect.right < 120) pos = 'left';
  if (pos === 'left' && rect.left < 120) pos = 'right';

  if (pos === 'bottom') {
    const x = Math.min(vw - 16, Math.max(16, rect.left + rect.width / 2));
    return { x, y: rect.bottom + GAP, pos };
  }
  if (pos === 'top') {
    const x = Math.min(vw - 16, Math.max(16, rect.left + rect.width / 2));
    return { x, y: rect.top - GAP, pos };
  }
  if (pos === 'right') {
    const y = Math.min(vh - 16, Math.max(16, rect.top + rect.height / 2));
    return { x: rect.right + GAP, y, pos };
  }
  const y = Math.min(vh - 16, Math.max(16, rect.top + rect.height / 2));
  return { x: rect.left - GAP, y, pos };
}

/**
 * 全域半透明自動淡出浮動文字提示（配合極簡純圖標介面）：
 * - 滑鼠移至任何含 `data-tooltip` 之圖標時，半透明毛玻璃浮動文字輕巧現身
 * - 停留約 1.45 秒後自動平滑淡出消失，不長駐遮擋畫布
 * - 移開游標、點擊或捲動時立即消失
 */
export function FloatingTooltipHost() {
  const enableHoverTooltips = useDeviceStore((s) => s.profile.layout.enableHoverTooltips);
  const [tip, setTip] = useState<TooltipState | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const seqRef = useRef(0);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enableHoverTooltips) {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      fadeTimerRef.current = null;
      hideTimerRef.current = null;
      activeElRef.current = null;
      setTip(null);
      return;
    }

    const clearTimers = () => {
      if (fadeTimerRef.current) {
        clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };

    const dismissNow = () => {
      clearTimers();
      activeElRef.current = null;
      setTip(null);
    };

    const showForElement = (el: HTMLElement) => {
      const text = el.getAttribute('data-tooltip')?.trim();
      if (!text) {
        dismissNow();
        return;
      }
      clearTimers();
      activeElRef.current = el;
      const rect = el.getBoundingClientRect();
      const preferred = el.getAttribute('data-tooltip-pos');
      const { x, y, pos } = resolveTooltipPlacement(rect, preferred);
      const id = ++seqRef.current;

      setTip({ id, text, x, y, pos, fading: false });

      fadeTimerRef.current = setTimeout(() => {
        setTip((prev) => (prev && prev.id === id ? { ...prev, fading: true } : prev));
      }, HOLD_MS);

      hideTimerRef.current = setTimeout(() => {
        setTip((prev) => (prev && prev.id === id ? null : prev));
        if (activeElRef.current === el) activeElRef.current = null;
      }, HOLD_MS + FADE_MS);
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const target = e.target as Element | null;
      const el = target?.closest?.('[data-tooltip]') as HTMLElement | null;
      if (!el) {
        if (activeElRef.current) dismissNow();
        return;
      }
      if (el === activeElRef.current) return;
      showForElement(el);
    };

    const onPointerOut = (e: PointerEvent) => {
      const current = activeElRef.current;
      if (!current) return;
      const next = e.relatedTarget as Node | null;
      if (next && current.contains(next)) return;
      dismissNow();
    };

    const onPointerDown = () => {
      if (activeElRef.current) dismissNow();
    };

    const onScroll = () => {
      if (activeElRef.current) dismissNow();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeElRef.current) dismissNow();
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimers();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [enableHoverTooltips]);

  if (!enableHoverTooltips || !tip) return null;

  const transformByPos: Record<TooltipPos, string> = {
    top: 'translate(-50%, -100%)',
    bottom: 'translate(-50%, 0%)',
    left: 'translate(-100%, -50%)',
    right: 'translate(0%, -50%)',
  };

  return (
    <div
      key={tip.id}
      role="tooltip"
      style={{
        left: `${Math.round(tip.x)}px`,
        top: `${Math.round(tip.y)}px`,
        transform: transformByPos[tip.pos],
      }}
      className={`fixed z-[9999] pointer-events-none select-none no-print px-2.5 py-1 rounded-full bg-slate-900/70 backdrop-blur-md border border-white/15 text-white/95 text-[11px] font-medium tracking-wide whitespace-nowrap shadow-lg transition-opacity duration-500 ${
        tip.fading ? 'opacity-0' : 'floating-tooltip-enter'
      }`}
    >
      {tip.text}
    </div>
  );
}

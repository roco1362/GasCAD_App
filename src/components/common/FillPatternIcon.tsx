import { useId } from 'react';
import type { FillPatternType } from '../../types/element';

interface FillPatternIconProps {
  pattern: FillPatternType;
  color?: string;
  className?: string;
}

/** 工程圖填充樣式三款圖示（半透明純色 / 45°斜線 / 45°與-45°交叉網格） */
export function FillPatternIcon({
  pattern,
  color = 'currentColor',
  className = 'w-4 h-4',
}: FillPatternIconProps) {
  const clipId = useId();

  if (pattern === 'solid') {
    return (
      <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect
          x="3"
          y="3"
          width="14"
          height="14"
          rx="2.5"
          fill={color}
          fillOpacity="0.45"
          stroke={color}
          strokeWidth="1.5"
        />
      </svg>
    );
  }

  if (pattern === 'diagonal') {
    return (
      <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <rect x="3" y="3" width="14" height="14" rx="2" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`} stroke={color} strokeWidth="1.5" strokeLinecap="round">
          <line x1="1" y1="9" x2="9" y2="1" />
          <line x1="1" y1="14" x2="14" y2="1" />
          <line x1="2" y1="18" x2="18" y2="2" />
          <line x1="6" y1="19" x2="19" y2="6" />
          <line x1="11" y1="19" x2="19" y2="11" />
        </g>
        <rect x="3" y="3" width="14" height="14" rx="2.5" stroke={color} strokeWidth="1.3" strokeOpacity="0.55" />
      </svg>
    );
  }

  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <rect x="3" y="3" width="14" height="14" rx="2" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`} stroke={color} strokeWidth="1.35" strokeLinecap="round">
        <line x1="1" y1="10" x2="10" y2="1" />
        <line x1="1" y1="16" x2="16" y2="1" />
        <line x1="4" y1="19" x2="19" y2="4" />
        <line x1="10" y1="19" x2="19" y2="10" />
        <line x1="10" y1="1" x2="19" y2="10" />
        <line x1="4" y1="1" x2="19" y2="16" />
        <line x1="1" y1="4" x2="16" y2="19" />
        <line x1="1" y1="10" x2="10" y2="19" />
      </g>
      <rect x="3" y="3" width="14" height="14" rx="2.5" stroke={color} strokeWidth="1.3" strokeOpacity="0.55" />
    </svg>
  );
}

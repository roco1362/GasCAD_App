interface BrandLogoProps {
  /** 圓形徽章直徑（px，預設 32；傳 null 時交由 className 控制響應式尺寸） */
  size?: number | null;
  className?: string;
  alt?: string;
}

/**
 * 全站統一品牌 LOGO 元件（三向管線網格圓形徽章）
 * 統一引用 public/logo.png，確保全站工作區與彈窗品牌識別一致。
 */
export function BrandLogo({
  size = 32,
  className = '',
  alt = '專案總覽 LOGO',
}: BrandLogoProps) {
  return (
    <img
      src="./logo.png"
      alt={alt}
      width={size ?? undefined}
      height={size ?? undefined}
      draggable={false}
      style={size !== null ? { width: size, height: size } : undefined}
      className={`rounded-full bg-white object-cover ring-1 ring-slate-300/95 shadow-sm shrink-0 select-none ${className}`}
    />
  );
}

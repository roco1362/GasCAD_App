interface BrandLogoProps {
  /** 圓形徽章直徑（px，預設 32） */
  size?: number;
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
      width={size}
      height={size}
      draggable={false}
      style={{ width: size, height: size }}
      className={`rounded-full bg-white object-cover ring-1 ring-slate-900/10 shadow-xs shrink-0 select-none ${className}`}
    />
  );
}

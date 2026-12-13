interface WorkspaceIconProps {
  className?: string;
  active?: boolean;
}

/** 繪圖區：座標軸折線＋紅色節點強調（純幾何製圖與實尺寸繪製） */
export function DrawWorkspaceIcon({ className = 'w-5 h-5', active = false }: WorkspaceIconProps) {
  const nodeColor = active ? '#dc2626' : '#e11d48';
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* 座標軸 L 形外框與刻度 */}
      <path
        d="M4.5 4.5V19.5H19.5"
        stroke="#15345a"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 9.5H6.2M4.5 14.5H6.2M9.5 19.5V17.8M14.5 19.5V17.8"
        stroke="#15345a"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      {/* 幾何折線 */}
      <path
        d="M8.5 14.8L12.6 10.6L16.2 12.2L19 8.6"
        stroke="#15345a"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 紅色節點強調 */}
      <circle cx="8.5" cy="14.8" r="2.05" fill="#ffffff" stroke={nodeColor} strokeWidth="1.75" />
      <circle cx="12.6" cy="10.6" r="2.05" fill="#ffffff" stroke={nodeColor} strokeWidth="1.75" />
      <circle cx="19" cy="8.6" r="2.05" fill="#ffffff" stroke={nodeColor} strokeWidth="1.75" />
    </svg>
  );
}

/** 貼圖區：管件接頭／準心對齊線條圖示 */
export function StampWorkspaceIcon({ className = 'w-5 h-5' }: WorkspaceIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* 管件水平接續與法蘭 */}
      <path
        d="M3.5 9.5V14.5M3.5 12H8.5M14.5 12H18.5"
        stroke="#15345a"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      {/* 中心對齊準心圓與十字 */}
      <circle cx="11.5" cy="12" r="3" stroke="#15345a" strokeWidth="1.75" />
      <path
        d="M11.5 6.8V8.8M11.5 15.2V17.2"
        stroke="#15345a"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* 右側下接管口與底座法蘭 */}
      <path
        d="M18.5 12V18.2M15.6 18.2H21.2M16.2 12H20.8"
        stroke="#15345a"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 出圖區：A4／A3 圖框、略圖遮罩與標題欄版面圖示 */
export function OutputWorkspaceIcon({ className = 'w-5 h-5' }: WorkspaceIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* 外圖框 */}
      <rect
        x="3.5"
        y="5"
        width="17"
        height="14"
        rx="2.2"
        stroke="#15345a"
        strokeWidth="1.75"
      />
      {/* 左上 A 字圖紙標記 */}
      <path
        d="M6.6 13.6L8.4 8.6L10.2 13.6M7.2 12.1H9.6"
        stroke="#15345a"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 右上角略圖遮罩折角 */}
      <path
        d="M13.2 8.4H17.2V11.2"
        stroke="#15345a"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 右下標題欄格線 */}
      <rect x="12.2" y="13.5" width="8.3" height="5.5" stroke="#15345a" strokeWidth="1.35" />
      <path d="M12.2 16.2H20.5M16.3 13.5V19" stroke="#15345a" strokeWidth="1.2" />
    </svg>
  );
}

/** 材料表：數據表格線條圖示 */
export function BomWorkspaceIcon({ className = 'w-5 h-5' }: WorkspaceIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="3.5"
        y="5.2"
        width="17"
        height="13.6"
        rx="2.2"
        stroke="#15345a"
        strokeWidth="1.75"
      />
      <path
        d="M3.5 9.8H20.5M3.5 14.3H20.5M9.5 9.8V18.8M15 9.8V18.8"
        stroke="#15345a"
        strokeWidth="1.5"
      />
    </svg>
  );
}

/** 相片存留區：相片／山景圖框線條圖示 */
export function PhotosWorkspaceIcon({ className = 'w-5 h-5' }: WorkspaceIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="3.5"
        y="5.2"
        width="17"
        height="13.6"
        rx="2.2"
        stroke="#15345a"
        strokeWidth="1.75"
      />
      <circle cx="9" cy="9.6" r="1.35" fill="#15345a" />
      <path
        d="M4.5 16.8L9.6 12.2L13 15.1L15.8 12.5L19.6 16.5"
        stroke="#15345a"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

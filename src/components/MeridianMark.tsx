import React from 'react';

interface MeridianMarkProps {
  size?: number;
  cursorColor?: string;
  className?: string;
}

export const MeridianMark: React.FC<MeridianMarkProps> = ({
  size = 24,
  cursorColor = 'var(--cursor-color)',
  className,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="7"
        fill="var(--bg-surface)"
        stroke="var(--border-strong)"
        strokeWidth="1"
      />
      <line
        x1="7.5"
        y1="11"
        x2="24.5"
        y2="11"
        stroke="currentColor"
        strokeOpacity="0.24"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <line
        x1="6"
        y1="16"
        x2="13"
        y2="16"
        stroke="currentColor"
        strokeOpacity="0.88"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <line
        x1="19"
        y1="16"
        x2="26"
        y2="16"
        stroke="currentColor"
        strokeOpacity="0.88"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect x="15.1" y="10" width="1.8" height="12" rx="0.9" fill={cursorColor} />
      <line
        x1="9"
        y1="21"
        x2="23"
        y2="21"
        stroke="currentColor"
        strokeOpacity="0.24"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
};

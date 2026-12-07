import React from 'react';
import { WifiOff } from 'lucide-react';

interface OfflineIndicatorProps {
  bottomValue: string;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ bottomValue }) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-3 sm:left-8 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs pointer-events-none select-none"
      style={{
        bottom: bottomValue,
        backgroundColor: 'var(--bg-elevated)',
        border: '1px solid var(--border-hairline)',
        color: 'var(--text-muted)',
      }}
    >
      <WifiOff className="w-3 h-3 shrink-0" strokeWidth={1.7} />
      <span className="whitespace-nowrap">Offline · Saving locally</span>
    </div>
  );
};

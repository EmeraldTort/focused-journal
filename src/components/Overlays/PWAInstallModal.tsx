import React, { useRef, useState } from 'react';
import { PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { MeridianMark } from '../MeridianMark';

interface PWAInstallModalProps {
  isOpen: boolean;
  cursorColor: string;
  isInstallable: boolean;
  isIOS: boolean;
  onTriggerNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onClose: () => void;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  isOpen,
  cursorColor,
  isInstallable,
  isIOS,
  onTriggerNativeInstall,
  onClose,
}) => {
  const [isPrompting, setIsPrompting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(isOpen, panelRef);

  if (!isOpen) return null;

  const handleNativeInstall = async () => {
    setIsPrompting(true);
    setStatusMessage(null);
    try {
      const outcome = await onTriggerNativeInstall();
      if (outcome === 'accepted') {
        onClose();
      } else if (outcome === 'dismissed') {
        setStatusMessage('Installation cancelled. You can install Meridian any time.');
      } else {
        setStatusMessage('Use your browser menu to add Meridian to your Home Screen.');
      }
    } finally {
      setIsPrompting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] meridian-modal-backdrop"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.45)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="meridian-install-title"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-lg overflow-hidden meridian-palette-enter meridian-modal-surface"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="px-5 pt-4 pb-3.5 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <MeridianMark size={18} cursorColor={cursorColor} className="shrink-0" />
            <h2 id="meridian-install-title" className="text-sm font-medium tracking-tight">
              Install Meridian
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="inline-flex items-center justify-center min-h-10 min-w-10 -mr-2 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
            style={{ color: 'var(--text-primary)' }}
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        <div className="px-5 py-5 space-y-4 text-xs leading-relaxed">
          <p style={{ color: 'var(--text-secondary)' }}>
            Add Meridian to your home screen for a full-screen, distraction-free writing space
            that works offline and keeps your local journal safe on your device.
          </p>

          {isInstallable ? (
            <div className="space-y-3">
              <button
                type="button"
                disabled={isPrompting}
                onClick={() => void handleNativeInstall()}
                className="w-full inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 text-xs font-medium rounded-md transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--text-primary)',
                  color: 'var(--bg-canvas)',
                }}
              >
                <Smartphone className="w-4 h-4" strokeWidth={1.7} />
                {isPrompting ? 'Opening prompt…' : 'Install app on this device'}
              </button>
            </div>
          ) : isIOS ? (
            <ol
              className="space-y-3 p-3.5 rounded-md border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <li className="flex items-start gap-3">
                <span
                  className="inline-flex items-center justify-center w-5 h-5 rounded-sm text-[11px] font-medium shrink-0 tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  1
                </span>
                <span style={{ color: 'var(--text-primary)' }}>
                  Open Meridian in <strong>Safari</strong>, then tap the{' '}
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Share className="w-3.5 h-3.5 inline" strokeWidth={1.7} /> Share
                  </span>{' '}
                  button in the browser toolbar.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span
                  className="inline-flex items-center justify-center w-5 h-5 rounded-sm text-[11px] font-medium shrink-0 tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  2
                </span>
                <span style={{ color: 'var(--text-primary)' }}>
                  Scroll down and tap{' '}
                  <span className="inline-flex items-center gap-1 font-medium">
                    <PlusSquare className="w-3.5 h-3.5 inline" strokeWidth={1.7} /> Add to Home
                    Screen
                  </span>
                  .
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span
                  className="inline-flex items-center justify-center w-5 h-5 rounded-sm text-[11px] font-medium shrink-0 tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  3
                </span>
                <span style={{ color: 'var(--text-primary)' }}>
                  Tap <strong>Add</strong> in the top-right corner to launch Meridian like a
                  native app.
                </span>
              </li>
            </ol>
          ) : (
            <div
              className="p-3.5 rounded-md border space-y-1.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                Browser menu installation
              </p>
              <p>
                Open your browser menu and select <strong>Install app</strong> or{' '}
                <strong>Add to Home screen</strong>.
              </p>
            </div>
          )}

          {statusMessage && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {statusMessage}
            </p>
          )}
        </div>

        <div
          className="px-5 py-3 flex items-center justify-end border-t"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 px-4 py-2 text-xs font-medium rounded-md transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { MeridianMark } from '../MeridianMark';

interface WelcomeGuideModalProps {
  isOpen: boolean;
  cursorColor: string;
  onStartWriting: () => void;
  onOpenAppearance: () => void;
  onOpenDataSettings: () => void;
}

const GUIDE_POINTS: Array<{
  title: string;
  detail: string;
  shortcut?: string;
}> = [
  {
    title: 'Write from the centre',
    detail:
      'Your active line and cursor remain anchored at the centre of the canvas so your eye stays steady as paragraphs grow.',
  },
  {
    title: 'Scroll to shift focus',
    detail:
      'Scroll up or down to glide through earlier writing. Lines sharpen as they cross the centre and soften toward the edges.',
  },
  {
    title: 'Daily entries, notes & search',
    detail:
      'Keep Daily pages grouped by date and Independent notes apart. Jump anywhere, switch themes, or search every word instantly.',
    shortcut: '⌘K',
  },
  {
    title: 'Stored locally & optionally synced',
    detail:
      'Everything saves automatically in this browser. Optionally connect encrypted vault sync in Settings to sync across devices, or export JSON, Markdown, text, and HTML anytime.',
  },
];

export const WelcomeGuideModal: React.FC<WelcomeGuideModalProps> = ({
  isOpen,
  cursorColor,
  onStartWriting,
  onOpenAppearance,
  onOpenDataSettings,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const startButtonRef = useRef<HTMLButtonElement | null>(null);

  useFocusTrap(isOpen, panelRef, startButtonRef);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6 meridian-modal-backdrop"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.48)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onStartWriting();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onStartWriting();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="meridian-welcome-title"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-lg max-h-[calc(100dvh-1.5rem)] sm:max-h-[88vh] flex flex-col rounded-lg overflow-hidden meridian-palette-enter meridian-modal-surface"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="px-6 pt-5 pb-4 border-b flex items-start justify-between gap-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <MeridianMark size={28} cursorColor={cursorColor} className="shrink-0" />
            <div className="min-w-0">
              <h2 id="meridian-welcome-title" className="text-base font-medium tracking-tight">
                Welcome to Meridian
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                A quiet place to think and write, one centred line at a time.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onStartWriting}
            aria-label="Dismiss guide and start writing"
            className="inline-flex items-center justify-center min-h-10 min-w-10 -mr-2 -mt-1 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
            style={{ color: 'var(--text-primary)' }}
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto meridian-scroll px-6 py-5 space-y-4">
          {GUIDE_POINTS.map((item) => (
            <div
              key={item.title}
              className="flex items-start justify-between gap-4 pb-4 last:pb-0 border-b last:border-b-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-medium">{item.title}</h3>
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {item.detail}
                </p>
              </div>
              {item.shortcut && (
                <span
                  className="text-xs shrink-0 pt-0.5"
                  style={{
                    color: 'var(--text-muted)',
                    fontFamily: 'var(--font-mono)',
                  }}
                >
                  {item.shortcut}
                </span>
              )}
            </div>
          ))}
        </div>

        <div
          className="px-5 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:py-4 border-t flex items-center justify-between gap-3 flex-wrap shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={onOpenAppearance}
              className="py-1.5 hover:underline underline-offset-4 whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              Customise appearance
            </button>
            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
              ·
            </span>
            <button
              type="button"
              onClick={onOpenDataSettings}
              className="py-1.5 hover:underline underline-offset-4 whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              Backups & export
            </button>
          </div>

          <button
            ref={startButtonRef}
            type="button"
            onClick={onStartWriting}
            className="px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--text-primary)',
              color: 'var(--bg-canvas)',
            }}
          >
            Start writing
          </button>
        </div>
      </div>
    </div>
  );
};

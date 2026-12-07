import { useEffect, useRef } from 'react';

interface ShortcutHandlers {
  onToggleCommandPalette: () => void;
  onToggleSettings: () => void;
  onToggleEntries: () => void;
  onToggleInsights: () => void;
  onToggleZenFocus: () => void;
  onExitZenFocus?: () => void;
  onEscape: () => void;
  isOverlayOpen: boolean;
  isZenFocus?: boolean;
  hasActiveSearch?: boolean;
  onDismissSearch?: () => void;
  onNextMatch?: () => void;
  onPrevMatch?: () => void;
}

export function useCommandRegistry(handlers: ShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const {
        onToggleCommandPalette,
        onToggleSettings,
        onToggleEntries,
        onToggleInsights,
        onToggleZenFocus,
        onExitZenFocus,
        onEscape,
        isOverlayOpen,
        isZenFocus,
        hasActiveSearch,
        onDismissSearch,
        onNextMatch,
        onPrevMatch,
      } = handlersRef.current;

      const isMod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (isMod && !event.altKey && !event.shiftKey && key === 'k') {
        event.preventDefault();
        onToggleCommandPalette();
        return;
      }

      if (isMod && !event.altKey && !event.shiftKey && key === 'f') {
        event.preventDefault();
        onToggleZenFocus();
        return;
      }

      if (isMod && !event.altKey && !event.shiftKey && event.key === ',') {
        event.preventDefault();
        onToggleSettings();
        return;
      }

      if (isMod && !event.altKey && !event.shiftKey && key === 'j') {
        event.preventDefault();
        onToggleEntries();
        return;
      }

      if (isMod && !event.altKey && !event.shiftKey && key === 'i') {
        event.preventDefault();
        onToggleInsights();
        return;
      }

      if (!isOverlayOpen && hasActiveSearch) {
        if ((isMod && !event.altKey && key === 'g') || event.key === 'F3') {
          event.preventDefault();
          if (event.shiftKey) {
            onPrevMatch?.();
          } else {
            onNextMatch?.();
          }
          return;
        }
      }

      if (event.key === 'Escape') {
        if (isOverlayOpen) {
          event.preventDefault();
          onEscape();
        } else if (hasActiveSearch) {
          event.preventDefault();
          onDismissSearch?.();
        } else if (isZenFocus) {
          event.preventDefault();
          onExitZenFocus?.();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}

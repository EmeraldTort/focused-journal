import React, { useState } from 'react';
import { Cloud, CloudOff, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { CloudSyncStatus, CloudSyncUser } from '../../storage/cloudSync';
import { formatShortTimestamp, getLocalDateKey } from '../../utils/date';

interface AccountSyncPanelProps {
  user: CloudSyncUser | null;
  syncStatus: CloudSyncStatus;
  syncError: string | null;
  lastSyncedAt: number | null;
  entryCount: number;
  cursorColor: string;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export const AccountSyncPanel: React.FC<AccountSyncPanelProps> = ({
  user,
  syncStatus,
  syncError,
  lastSyncedAt,
  entryCount,
  cursorColor,
  onSignInGoogle,
  onSignOutGoogle,
  onSyncNow,
}) => {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSyncingManual, setIsSyncingManual] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionIsError, setActionIsError] = useState(false);

  const todayKey = getLocalDateKey();

  const statusLabel = (() => {
    if (!user) return 'Local only';
    if (syncStatus === 'syncing' || isSyncingManual) return 'Syncing…';
    if (syncStatus === 'offline') return 'Offline (queued locally)';
    if (syncStatus === 'error') return 'Sync attention needed';
    return 'Synced';
  })();

  const handleSignIn = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setActionNotice(null);
    setActionIsError(false);
    try {
      await onSignInGoogle();
    } catch (err) {
      setActionIsError(true);
      setActionNotice(
        err instanceof Error ? err.message : 'Unable to complete Google sign-in.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setActionNotice(null);
    setActionIsError(false);
    try {
      await onSignOutGoogle();
      setActionNotice('Signed out. Your local entries remain safely stored on this device.');
    } catch (err) {
      setActionIsError(true);
      setActionNotice(err instanceof Error ? err.message : 'Unable to sign out.');
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleManualSync = async () => {
    if (!user || isSyncingManual) return;
    setIsSyncingManual(true);
    setActionNotice(null);
    setActionIsError(false);
    try {
      await onSyncNow();
      setActionNotice('Journal entries and settings are up to date.');
    } catch (err) {
      setActionIsError(true);
      setActionNotice(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setIsSyncingManual(false);
    }
  };

  return (
    <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
      <section className="py-5 space-y-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1 max-w-md">
            <h3 className="text-sm font-medium">Google account sync</h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {user
                ? 'Your journal entries and preferences stay backed up privately to your Google account and automatically merge across devices.'
                : 'Sign in with your Google account to securely sync your entries and editor settings across browsers and devices.'}
            </p>
          </div>

          {!user && (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--text-primary)',
                color: 'var(--bg-canvas)',
              }}
            >
              <LogIn className="w-3.5 h-3.5" strokeWidth={1.7} />
              {isSigningIn ? 'Connecting…' : 'Sign in with Google'}
            </button>
          )}
        </div>

        {user && (
          <div
            className="p-4 rounded-md space-y-3"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">
                  {user.displayName || 'Google Account'}
                </div>
                {user.email && (
                  <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                    {user.email}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-xs shrink-0">
                {syncStatus === 'offline' ? (
                  <CloudOff className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} strokeWidth={1.7} />
                ) : (
                  <Cloud
                    className="w-3.5 h-3.5"
                    style={{
                      color:
                        syncStatus === 'error'
                          ? '#EF4444'
                          : syncStatus === 'synced'
                            ? cursorColor
                            : 'var(--text-secondary)',
                    }}
                    strokeWidth={1.7}
                  />
                )}
                <span
                  style={{
                    color: syncStatus === 'error' ? '#EF4444' : 'var(--text-secondary)',
                  }}
                >
                  {statusLabel}
                </span>
              </div>
            </div>

            <div
              className="pt-2.5 border-t flex items-center justify-between gap-3 flex-wrap text-xs"
              style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
            >
              <span className="tabular-nums">
                {entryCount} {entryCount === 1 ? 'entry' : 'entries'} · Settings included
                {lastSyncedAt
                  ? ` · Last synced ${formatShortTimestamp(lastSyncedAt, todayKey)}`
                  : ''}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSyncingManual || syncStatus === 'syncing'}
                  onClick={() => void handleManualSync()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isSyncingManual || syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                    strokeWidth={1.7}
                  />
                  Sync now
                </button>

                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm transition-colors disabled:opacity-50 hover:underline underline-offset-4"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <LogOut className="w-3 h-3" strokeWidth={1.6} />
                  {isSigningOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>
          </div>
        )}

        {(syncError || actionNotice) && (
          <p
            className="text-xs leading-relaxed"
            style={{
              color: syncError || actionIsError ? '#EF4444' : 'var(--text-secondary)',
            }}
          >
            {syncError ?? actionNotice}
          </p>
        )}
      </section>

      <section className="py-5 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
        <h4 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          How privacy and offline writing work together
        </h4>
        <ul className="space-y-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          <li>
            • Meridian always writes locally first, so typing never waits on the network and works seamlessly offline.
          </li>
          <li>
            • When signed in, entries and settings sync strictly under your own verified Google account ID and are never visible to other users.
          </li>
          <li>
            • Signing out disconnects cloud sync without deleting any entries already saved in this browser.
          </li>
        </ul>
      </section>
    </div>
  );
};

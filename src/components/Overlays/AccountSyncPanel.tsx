import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import {
  CloudSyncStatus,
  CloudSyncUser,
  SyncBackendKind,
  getSavedSyncHandleHint,
  saveSyncHandleHint,
} from '../../storage/cloudSync';
import { generateStrongPassphrase } from '../../storage/vaultCrypto';
import { CLOUDFLARE_WORKER_SYNC_TEMPLATE } from '../../utils/cloudflareWorkerTemplate';
import { formatShortTimestamp, getLocalDateKey } from '../../utils/date';

interface AccountSyncPanelProps {
  user: CloudSyncUser | null;
  syncStatus: CloudSyncStatus;
  syncError: string | null;
  lastSyncedAt: number | null;
  entryCount: number;
  cursorColor: string;
  syncBackendKind: SyncBackendKind;
  customSyncEndpoint: string;
  onCreateAccount: (
    handle: string,
    passphrase: string,
    options?: { rememberOnDevice?: boolean }
  ) => Promise<void>;
  onSignIn: (
    handle: string,
    passphrase: string,
    options?: { rememberOnDevice?: boolean }
  ) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSaveCustomEndpoint: (url: string) => Promise<{ backend: SyncBackendKind; error?: string }>;
}

export const AccountSyncPanel: React.FC<AccountSyncPanelProps> = ({
  user,
  syncStatus,
  syncError,
  lastSyncedAt,
  entryCount,
  cursorColor,
  syncBackendKind,
  customSyncEndpoint,
  onCreateAccount,
  onSignIn,
  onSignOut,
  onSyncNow,
  onSaveCustomEndpoint,
}) => {
  const [authMode, setAuthMode] = useState<'sign-in' | 'create'>('sign-in');
  const [handle, setHandle] = useState<string>(() => getSavedSyncHandleHint());
  const [passphrase, setPassphrase] = useState<string>('');
  const [confirmPassphrase, setConfirmPassphrase] = useState<string>('');
  const [showPassphrase, setShowPassphrase] = useState<boolean>(false);
  const [copiedPassphrase, setCopiedPassphrase] = useState<boolean>(false);
  const [staySignedIn, setStaySignedIn] = useState<boolean>(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSyncingManual, setIsSyncingManual] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionIsError, setActionIsError] = useState(false);

  const [showCloudflareSetup, setShowCloudflareSetup] = useState<boolean>(false);
  const [endpointDraft, setEndpointDraft] = useState<string>(customSyncEndpoint);
  const [isSavingEndpoint, setIsSavingEndpoint] = useState<boolean>(false);
  const [copiedWorkerScript, setCopiedWorkerScript] = useState<boolean>(false);

  useEffect(() => {
    setEndpointDraft(customSyncEndpoint);
  }, [customSyncEndpoint]);

  const todayKey = getLocalDateKey();

  const statusLabel = (() => {
    if (!user) return 'Local only';
    if (syncStatus === 'syncing' || isSyncingManual) return 'Syncing…';
    if (syncStatus === 'offline') return 'Offline (queued locally)';
    if (syncStatus === 'error') return 'Sync attention needed';
    return 'Synced';
  })();

  const backendLabel = (() => {
    if (customSyncEndpoint) return 'Custom Cloudflare Worker';
    if (syncBackendKind === 'cloudflare-kv') return 'Cloudflare KV';
    if (syncBackendKind === 'local-server') return 'Built-in sync server';
    if (syncBackendKind === 'kv-not-bound') return 'Cloudflare KV setup needed';
    if (syncBackendKind === 'checking') return 'Checking sync server…';
    return 'Sync server unreachable';
  })();

  const handleGeneratePassphrase = () => {
    const generated = generateStrongPassphrase();
    setPassphrase(generated);
    setConfirmPassphrase(generated);
    setShowPassphrase(true);
    setCopiedPassphrase(false);
    setActionNotice('Generated a recovery passphrase. Copy or save it somewhere safe before continuing.');
    setActionIsError(false);
  };

  const handleCopyPassphrase = async () => {
    if (!passphrase) return;
    try {
      await navigator.clipboard.writeText(passphrase);
      setCopiedPassphrase(true);
      window.setTimeout(() => setCopiedPassphrase(false), 1800);
    } catch {
      setActionIsError(true);
      setActionNotice('Unable to copy automatically — select the passphrase field to copy.');
    }
  };

  const handleSubmitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanHandle = handle.trim();
    if (cleanHandle.length < 2) {
      setActionIsError(true);
      setActionNotice('Enter a sync handle or email (at least 2 characters).');
      return;
    }
    if (passphrase.length < 8) {
      setActionIsError(true);
      setActionNotice('Passphrase must be at least 8 characters long.');
      return;
    }
    if (authMode === 'create' && passphrase !== confirmPassphrase) {
      setActionIsError(true);
      setActionNotice('Passphrases do not match.');
      return;
    }

    setIsSubmitting(true);
    setActionNotice(null);
    setActionIsError(false);

    try {
      if (authMode === 'create') {
        await onCreateAccount(cleanHandle, passphrase, { rememberOnDevice: staySignedIn });
        setActionNotice('Encrypted vault created and synced.');
      } else {
        await onSignIn(cleanHandle, passphrase, { rememberOnDevice: staySignedIn });
        setActionNotice('Encrypted vault unlocked and synced.');
      }
      setPassphrase('');
      setConfirmPassphrase('');
      setShowPassphrase(false);
    } catch (err) {
      setActionIsError(true);
      setActionNotice(
        err instanceof Error ? err.message : 'Unable to connect to encrypted sync.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setActionNotice(null);
    setActionIsError(false);
    try {
      await onSignOut();
      setActionNotice(
        'Vault locked on this device. Your local entries remain safely stored in this browser.'
      );
    } catch (err) {
      setActionIsError(true);
      setActionNotice(err instanceof Error ? err.message : 'Unable to lock sync session.');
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

  const handleSaveEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingEndpoint) return;
    setIsSavingEndpoint(true);
    setActionNotice(null);
    setActionIsError(false);
    try {
      const res = await onSaveCustomEndpoint(endpointDraft);
      if (res.backend === 'cloudflare-kv' || res.backend === 'local-server') {
        setActionNotice(
          endpointDraft.trim()
            ? 'Connected to custom Cloudflare Worker sync endpoint.'
            : 'Restored built-in /api/sync endpoint.'
        );
      } else {
        setActionIsError(true);
        setActionNotice(
          res.error ?? 'Saved URL, but the sync endpoint did not respond with /status ok.'
        );
      }
    } catch (err) {
      setActionIsError(true);
      setActionNotice(err instanceof Error ? err.message : 'Invalid Worker URL.');
    } finally {
      setIsSavingEndpoint(false);
    }
  };

  const handleCopyWorkerScript = async () => {
    try {
      await navigator.clipboard.writeText(CLOUDFLARE_WORKER_SYNC_TEMPLATE);
      setCopiedWorkerScript(true);
      window.setTimeout(() => setCopiedWorkerScript(false), 2000);
    } catch {
      setActionIsError(true);
      setActionNotice('Unable to copy script automatically.');
    }
  };

  return (
    <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
      <section className="py-5 space-y-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1 max-w-md">
            <h3 className="text-sm font-medium">Encrypted vault sync</h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {user
                ? 'Your journal entries and preferences are encrypted in this browser before syncing and merge automatically across devices.'
                : 'Sync entries and editor settings across devices with zero third-party login. Your browser encrypts everything with your passphrase before anything leaves this device.'}
            </p>
          </div>
          <span
            className="text-[11px] tabular-nums shrink-0 pt-0.5"
            style={{ color: 'var(--text-muted)' }}
          >
            {backendLabel}
          </span>
        </div>

        {(syncBackendKind === 'kv-not-bound' || syncBackendKind === 'unavailable') && !user && (
          <div
            className="p-3.5 rounded-md text-xs space-y-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <p className="leading-relaxed">
              {syncBackendKind === 'kv-not-bound'
                ? 'This Cloudflare Pages deployment is live, and the sync route only needs a KV namespace named JOURNAL_SYNC_KV bound in Cloudflare Pages Settings.'
                : 'Built-in sync server is not reachable right now. Connect Cloudflare KV in Pages Settings or point to a standalone Cloudflare Worker URL below.'}
            </p>
            <button
              type="button"
              onClick={() => setShowCloudflareSetup(true)}
              className="underline underline-offset-4 font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              Show Cloudflare setup steps
            </button>
          </div>
        )}

        {!user ? (
          <form
            onSubmit={(e) => void handleSubmitAuth(e)}
            className="p-4 rounded-md space-y-3.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div
              className="inline-flex rounded-md p-0.5 border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              {(
                [
                  { id: 'sign-in', label: 'Sign in' },
                  { id: 'create', label: 'Create vault' },
                ] as const
              ).map((tab) => {
                const active = authMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setAuthMode(tab.id);
                      setActionNotice(null);
                      setActionIsError(false);
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-sm transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <span>Sync handle or email</span>
                  {handle && (
                    <button
                      type="button"
                      onClick={() => {
                        setHandle('');
                        saveSyncHandleHint('');
                      }}
                      className="text-[11px] hover:underline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Clear
                    </button>
                  )}
                </span>
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  autoComplete="username"
                  placeholder="name@example.com or personal handle"
                  className="w-full px-3 py-2 text-base sm:text-xs rounded-sm outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <label className="block space-y-1">
                <span className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <span>Encryption passphrase</span>
                  {authMode === 'create' && (
                    <button
                      type="button"
                      onClick={handleGeneratePassphrase}
                      className="inline-flex items-center gap-1 text-[11px] hover:underline"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <KeyRound className="w-3 h-3" strokeWidth={1.6} />
                      Generate strong passphrase
                    </button>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type={showPassphrase ? 'text' : 'password'}
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      autoComplete={authMode === 'create' ? 'new-password' : 'current-password'}
                      placeholder={
                        authMode === 'create'
                          ? 'At least 8 characters — save this safely'
                          : 'Enter your vault passphrase'
                      }
                      className="w-full pl-3 pr-10 py-2 text-base sm:text-xs rounded-sm outline-none"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassphrase((v) => !v)}
                      aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-8 h-8 opacity-65 hover:opacity-100"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {showPassphrase ? (
                        <EyeOff className="w-3.5 h-3.5" strokeWidth={1.6} />
                      ) : (
                        <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                      )}
                    </button>
                  </div>

                  {authMode === 'create' && passphrase.length >= 8 && (
                    <button
                      type="button"
                      onClick={() => void handleCopyPassphrase()}
                      title="Copy passphrase"
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs rounded-sm shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {copiedPassphrase ? (
                        <Check className="w-3.5 h-3.5" strokeWidth={1.8} />
                      ) : (
                        <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
                      )}
                      <span className="hidden sm:inline">
                        {copiedPassphrase ? 'Copied' : 'Copy'}
                      </span>
                    </button>
                  )}
                </div>
              </label>

              {authMode === 'create' && (
                <label className="block space-y-1">
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Confirm passphrase
                  </span>
                  <input
                    type={showPassphrase ? 'text' : 'password'}
                    value={confirmPassphrase}
                    onChange={(e) => setConfirmPassphrase(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Re-enter passphrase"
                    className="w-full px-3 py-2 text-base sm:text-xs rounded-sm outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
              )}
              <label className="inline-flex items-center gap-2 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={staySignedIn}
                  onChange={(e) => setStaySignedIn(e.target.checked)}
                  className="w-3.5 h-3.5 rounded-sm"
                  style={{ accentColor: cursorColor }}
                />
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Stay signed in on this device
                </span>
              </label>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
              <p className="text-[11px] leading-relaxed max-w-xs" style={{ color: 'var(--text-muted)' }}>
                {authMode === 'create'
                  ? 'Because encryption happens in your browser, lost passphrases cannot be recovered by the server.'
                  : staySignedIn
                    ? 'Stays unlocked on this device across reloads until you click Lock & sign out.'
                    : 'Your encryption key stays only in active browser memory and locks when this tab closes.'}
              </p>

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--text-primary)',
                  color: 'var(--bg-canvas)',
                }}
              >
                <Lock className="w-3.5 h-3.5" strokeWidth={1.7} />
                {isSubmitting
                  ? authMode === 'create'
                    ? 'Creating vault…'
                    : 'Unlocking…'
                  : authMode === 'create'
                    ? 'Create encrypted vault'
                    : 'Unlock & sync'}
              </button>
            </div>
          </form>
        ) : (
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
                  {user.displayName || user.email}
                </div>
                <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                  End-to-end encrypted vault
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-xs shrink-0">
                {syncStatus === 'offline' ? (
                  <CloudOff
                    className="w-3.5 h-3.5"
                    style={{ color: 'var(--text-muted)' }}
                    strokeWidth={1.7}
                  />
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
                  {isSigningOut ? 'Locking…' : 'Lock & sign out'}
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

      {/* Cloudflare KV & Custom Worker Endpoint */}
      <section className="py-5 space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
        <button
          type="button"
          onClick={() => setShowCloudflareSetup((v) => !v)}
          className="w-full flex items-center justify-between gap-3 text-left"
          aria-expanded={showCloudflareSetup}
        >
          <div>
            <h4 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Cloudflare setup &amp; custom Worker URL
            </h4>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {customSyncEndpoint
                ? `Using ${customSyncEndpoint}`
                : 'Built-in Cloudflare Pages Function (/api/sync)'}
            </p>
          </div>
          {showCloudflareSetup ? (
            <ChevronUp className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          )}
        </button>

        {showCloudflareSetup && (
          <div className="pt-2 space-y-4 text-xs">
            <div
              className="p-3.5 rounded-md space-y-2 leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                Cloudflare Pages setup (recommended)
              </div>
              <ol className="list-decimal list-inside space-y-1">
                <li>
                  In Cloudflare Dashboard, go to <strong>Storage &amp; Databases → KV</strong> and create a namespace (e.g. <code>MERIDIAN_SYNC</code>).
                </li>
                <li>
                  Open your Pages project → <strong>Settings → Bindings</strong> (or Functions) → Add KV namespace binding with variable name <code>JOURNAL_SYNC_KV</code>.
                </li>
                <li>
                  Deploy with Git or Wrangler so <code>functions/api/sync/[[path]].ts</code> is included automatically.
                </li>
              </ol>
            </div>

            <form onSubmit={(e) => void handleSaveEndpoint(e)} className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label
                  htmlFor="meridian-worker-url"
                  className="font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Optional standalone Cloudflare Worker URL
                </label>
                <button
                  type="button"
                  onClick={() => void handleCopyWorkerScript()}
                  className="inline-flex items-center gap-1 text-[11px] hover:underline"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {copiedWorkerScript ? (
                    <Check className="w-3 h-3" strokeWidth={1.8} />
                  ) : (
                    <Copy className="w-3 h-3" strokeWidth={1.6} />
                  )}
                  {copiedWorkerScript ? 'Copied Worker script' : 'Copy Worker script'}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                If you upload only the built <code>dist</code> folder via drag-and-drop, deploy a standalone Worker using the script above (bound to <code>JOURNAL_SYNC_KV</code>) and paste its URL here.
              </p>
              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <input
                  id="meridian-worker-url"
                  type="url"
                  value={endpointDraft}
                  onChange={(e) => setEndpointDraft(e.target.value)}
                  placeholder="https://meridian-sync.your-subdomain.workers.dev"
                  className="flex-1 min-w-0 px-3 py-2 text-base sm:text-xs rounded-sm outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  disabled={isSavingEndpoint}
                  className="px-3 py-2 rounded-sm font-medium whitespace-nowrap disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {isSavingEndpoint ? 'Checking…' : 'Save URL'}
                </button>
                {customSyncEndpoint && (
                  <button
                    type="button"
                    disabled={isSavingEndpoint}
                    onClick={() => {
                      setEndpointDraft('');
                      void onSaveCustomEndpoint('');
                    }}
                    className="px-2.5 py-2 whitespace-nowrap hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Use default
                  </button>
                )}
              </div>
            </form>
          </div>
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
            • Your browser derives an AES-256 encryption key from your handle and passphrase—only ciphertext leaves your device.
          </li>
          <li>
            • Locking or signing out disconnects cloud sync without deleting any entries already saved in this browser.
          </li>
        </ul>
      </section>
    </div>
  );
};

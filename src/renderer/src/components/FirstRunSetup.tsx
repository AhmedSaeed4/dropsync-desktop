import { RecentVaults } from './RecentVaults';
import { useState } from 'react';
import { getEditorialThemeColors } from '../lib/editorialTheme';

interface FirstRunSetupProps {
  theme: 'light' | 'dark' | 'minimal';
  folder: string | null;
  onRecent: (path: string) => Promise<void>;
  onPickFolder: () => Promise<void>;
  onCreate: (password: string) => Promise<string | null>; // resolves error string or null
  onOpenExisting: () => void;
  /** Round 118 hotfix-2 — quiet update sign at the bottom (only when a newer version exists). */
  updateVersion?: string | null;
  onOpenUpdate?: () => void;
}

/**
 * First-run flow: folder picker → vault password create. The unrecoverable-data warning is the
 * LITERAL spec string — do not reword it.
 */
export function FirstRunSetup({ theme, folder, onPickFolder, onRecent, onCreate, onOpenExisting, updateVersion, onOpenUpdate }: FirstRunSetupProps) {
  const tc = getEditorialThemeColors(theme);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (password.length < 8) {
      setError('Use a vault password with at least 8 characters.');
      return;
    }
    if (password.length > 512) {
      setError('The vault password is too long.');
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    const createError = await onCreate(password);
    setBusy(false);
    if (createError) setError(createError);
  };

  return (
    // R130 owner follow-up: fill the space below the band. Equal spacers center the
    // form, but the lower one reserves the footer even in a short window.
    <div className={`h-full ${tc.bg} overflow-y-auto transition-colors duration-500`}>
      <main className="min-h-full flex flex-col items-center px-8 relative before:flex-1 before:min-h-2 after:flex-1 after:min-h-16">
        <div className="max-w-md text-center w-full">
          <div className={`text-2xl font-medium tracking-tight ${tc.fontClass} ${tc.text} mb-8`}>
            <span className="inline-block mr-2 text-lg">&#9670;</span>
            DropSync
          </div>

          <p className={`text-base md:text-lg leading-relaxed tracking-wide mb-2 ${tc.fontClass} ${tc.text}`}>
            Create your local vault
          </p>
          <p className={`text-sm ${tc.fontClass} ${tc.muted} mb-8`}>
            Choose a folder on this computer. Everything stays offline.
          </p>

          <div className="space-y-3 text-left">
            <RecentVaults theme={theme} onBrowse={onPickFolder} onRecent={onRecent}>
              {(toggle, open) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={open}
                  className={`w-full px-4 py-3 border ${tc.border} ${tc.roundedClass} text-sm ${tc.fontClass} ${tc.text} hover:border-[#1a1a1a] transition-colors text-left`}
                >
                  <span className={`block text-[10px] uppercase tracking-wider ${tc.muted} mb-1`}>Vault folder</span>
                  {folder || 'Choose a folder…'}
                </button>
              )}
            </RecentVaults>

            <div>
              <label className={`block text-xs ${tc.muted} ${tc.fontClass} mb-1`}>Vault password (min 8 characters)</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`w-full px-4 py-2.5 text-sm border ${tc.border} ${tc.bg} ${tc.text} ${tc.roundedClass} focus:outline-none focus:border-[#1a1a1a] ${tc.fontClass}`}
                autoComplete="new-password"
              />
            </div>
            <div>
              <label className={`block text-xs ${tc.muted} ${tc.fontClass} mb-1`}>Confirm password</label>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void submit()}
                className={`w-full px-4 py-2.5 text-sm border ${tc.border} ${tc.bg} ${tc.text} ${tc.roundedClass} focus:outline-none focus:border-[#1a1a1a] ${tc.fontClass}`}
                autoComplete="new-password"
              />
            </div>

            <div className={`border ${tc.border} ${tc.roundedClass} px-4 py-3`}>
              <p className={`text-xs leading-relaxed ${tc.fontClass} ${tc.text}`}>
                If you ever forget this password, your data cannot be recovered.
              </p>
            </div>

            {error && (
              <p className="text-xs text-red-600 border border-red-200 bg-red-50 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={() => void submit()}
              disabled={busy || !folder}
              className={`w-full py-3 text-sm ${tc.activePillBg} ${tc.activePillText} ${tc.roundedClass} hover:opacity-90 transition-opacity ${tc.fontClass} disabled:opacity-50`}
            >
              {busy ? 'Creating vault…' : 'Create vault'}
            </button>

            <button
              type="button"
              onClick={onOpenExisting}
              className={`w-full py-2 text-xs ${tc.fontClass} ${tc.muted} hover:underline`}
            >
              I already have a vault in another folder
            </button>
          </div>
        </div>

        <div className={`absolute bottom-8 left-8 text-xs ${tc.fontClass} ${tc.muted}`}>
          {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
        </div>
        <div className={`absolute bottom-8 right-8 text-xs ${tc.fontClass} ${tc.muted}`}>
          EDITION 2.0
        </div>
        {/* Round 118 hotfix-2 — the update sign: centered bottom line between the clock
            and EDITION corners. Dot = the theme's link-hover crimson; click opens the modal. */}
        {updateVersion && onOpenUpdate && (
          <button
            type="button"
            onClick={onOpenUpdate}
            className={`absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-2 text-xs ${tc.fontClass} ${tc.muted} hover:underline underline-offset-4`}
          >
            <span className="h-[7px] w-[7px] rounded-full" style={{ background: 'var(--link-hover, #C81E3C)' }} />
            Update available
          </button>
        )}
      </main>
    </div>
  );
}

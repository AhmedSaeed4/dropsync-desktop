import { useEffect, useState } from 'react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { getEditorialThemeColors } from '../lib/editorialTheme';
import { useVaultStore } from '../store/vault';
import { EditorialSelect } from './editorial/EditorialSelect';
import type { LaunchAtLoginStateDTO } from '../../../preload/apiTypes';

interface SettingsModalProps {
  onClose: () => void;
  /** Exit door (M7): seal the vault and land on the UnlockScreen. */
  onLockNow?: (alreadyLocked?: boolean) => void;
  /** FIX 3: fired ONLY after a successful move-vault flow so App can refetch (new folder).
   * Every other close path is silent — the modal writes changes through the store live. */
  onVaultMoved?: () => void;
  /** C2 §2: mid-session "Switch to Cloud" — same guarded path as the badge menu. */
  onSwitchToCloud?: () => void;
}

/** FIX 7: minutes-based option set — 1–60 min plus 2/4/8 hours, or Off. Values are minutes. */
const AUTO_LOCK_OPTIONS = [
  { value: '1', label: '1 minute' },
  { value: '5', label: '5 minutes' },
  { value: '10', label: '10 minutes' },
  { value: '15', label: '15 minutes' },
  { value: '30', label: '30 minutes' },
  { value: '60', label: '60 minutes' },
  { value: '120', label: '2 hours' },
  { value: '240', label: '4 hours' },
  { value: '480', label: '8 hours' },
  { value: 'off', label: 'Off' },
];

/** Round 123 — Start-with-Windows switch (default ON, owner-locked). */
const STARTUP_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

/**
 * Desktop settings — the EditorialSettingsModal skeleton with the vault capabilities:
 * change password, move vault folder, idle auto-lock (1–60 min / 2–8 h / off), Lock now.
 */
export function SettingsModal({ onClose, onLockNow, onVaultMoved, onSwitchToCloud }: SettingsModalProps) {
  const { theme, folder, updateSettings, settings } = useVaultStore();
  const tc = getEditorialThemeColors(theme);
  useBodyScrollLock();
  useEscapeClose(true, onClose);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // R130: main owns this PC-only choice. Do not mirror it in vault settings.
  const [keep, setKeep] = useState<{ available: boolean; enabled: boolean } | null>(null);
  const [savingKeep, setSavingKeep] = useState(false);
  const [keepError, setKeepError] = useState('');
  useEffect(() => {
    let cancelled = false;
    void window.dropsync.vault.keepState().then(state => {
      if (!cancelled) setKeep(state);
    }).catch(() => { if (!cancelled) setKeepError('Could not check Keep unlocked.'); });
    return () => { cancelled = true; };
  }, [folder]);

  const handleKeep = async (value: string) => {
    const enabled = value === 'on';
    if (savingKeep || enabled === keep?.enabled) return;
    setSavingKeep(true);
    setKeepError('');
    try {
      const state = await window.dropsync.vault.setKeepUnlocked(enabled);
      setKeep(state);
      if (!enabled) onLockNow?.(true);
    } catch (error) {
      setKeepError(error instanceof Error ? error.message : 'Could not change Keep unlocked.');
    } finally {
      setSavingKeep(false);
    }
  };

  const [moveBusy, setMoveBusy] = useState(false);
  const [moveMessage, setMoveMessage] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  // C2l FIX 1 — `?? 10` treated the STORED "Off" (null) as "never set" and displayed 10 minutes.
  // Only a truly-absent setting falls back to the 10-minute default; an explicit Off stays Off.
  const autoLock = settings?.autoLockMinutes === undefined ? 10 : settings.autoLockMinutes;

  // Round 123 — Windows launch-at-login. The section renders only when main reports the
  // switch as available (installed builds; a dev tree hides it — Windows can only register
  // the packaged exe). The displayed value is the registry truth returned by main after
  // every write, never an optimistic local guess.
  const [startupState, setStartupState] = useState<LaunchAtLoginStateDTO | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.dropsync.startup.get()
      .then((state) => { if (!cancelled) setStartupState(state); })
      .catch(() => { /* bridge failure — the section simply stays hidden */ });
    return () => { cancelled = true; };
  }, []);

  const handleStartup = async (value: string) => {
    try {
      setStartupState(await window.dropsync.startup.set(value === 'on'));
    } catch {
      /* main already logged the failure; keep showing the last true state */
    }
  };

  const handleChangePassword = async () => {
    if (newPassword.length < 8) {
      setPwError('Use a vault password with at least 8 characters.');
      return;
    }
    if (newPassword.length > 512) {
      setPwError('The vault password is too long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('The passwords do not match.');
      return;
    }
    setPwBusy(true);
    setPwError(null);
    setPwSuccess(null);
    try {
      await window.dropsync.vault.changePassword(oldPassword, newPassword);
      setPwSuccess('Vault password changed.');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (caught) {
      setPwError(caught instanceof Error ? caught.message : 'The password change failed.');
    } finally {
      setPwBusy(false);
    }
  };

  const handleMoveVault = async () => {
    setMoveBusy(true);
    setMoveError(null);
    setMoveMessage(null);
    try {
      const newFolder = await window.dropsync.dialog.pickFolder({ title: 'Choose a new parent folder for DropSync.vault' });
      if (!newFolder) {
        setMoveBusy(false);
        return;
      }
      await window.dropsync.vault.move(newFolder);
      setMoveMessage(`Vault moved to ${newFolder}`);
      // FIX 3: the ONLY close-path-adjacent refresh — a moved vault means a new folder and the
      // App shell must re-probe. Fired on success only; plain closes never touch it.
      onVaultMoved?.();
    } catch (caught) {
      setMoveError(caught instanceof Error ? caught.message : 'The vault move failed.');
    } finally {
      setMoveBusy(false);
    }
  };

  const handleAutoLock = async (value: string) => {
    const parsed = value === 'off' ? null : parseInt(value, 10);
    await updateSettings({ autoLockMinutes: parsed });
  };

  const inputClass = `w-full px-3 py-2.5 text-sm border ${tc.border} ${tc.bg} ${tc.text} rounded-lg focus:outline-none focus:border-[#1a1a1a] ${tc.fontClass}`;

  return (
    <div
      className="fixed inset-0 bg-[#1a1a1a]/60 flex items-center justify-center z-50 p-4 modal-fade-in"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={`${tc.bg} border ${tc.border} rounded-xl w-full max-w-md overflow-hidden shadow-xl max-h-[80vh] flex flex-col modal-card-in`}>
        {/* Header */}
        <div className={`border-b ${tc.border} px-5 py-4 flex items-center justify-between`}>
          <h2 className={`${tc.fontClass} ${tc.text} font-medium text-[15px]`}>Settings</h2>
          <button onClick={onClose} className={`${tc.muted} hover:${tc.text} transition-colors p-1`}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Vault */}
          <div>
            <h3 className={`${tc.fontClass} ${tc.text} font-medium text-sm mb-3`}>Vault</h3>
            <div className={`p-3 rounded-lg border ${tc.border} ${tc.bg}`}>
              <label className={`block text-xs ${tc.muted} ${tc.fontClass} mb-1`}>Location</label>
              <p className={`${tc.text} text-sm ${tc.fontClass} break-all`}>
                {folder ? `${folder}/DropSync.vault` : '—'}
              </p>
            </div>
            <button
              onClick={() => void handleMoveVault()}
              disabled={moveBusy || savingKeep}
              className={`mt-2 w-full border ${tc.border} ${tc.text} py-2.5 text-sm rounded-lg hover:border-[#1a1a1a] transition-colors ${tc.fontClass} disabled:opacity-50`}
            >
              {moveBusy ? 'Moving…' : 'Move vault to another folder'}
            </button>
            {moveMessage && <p className={`text-xs text-green-600 mt-2 ${tc.fontClass}`}>{moveMessage}</p>}
            {moveError && <p className={`text-xs text-red-600 mt-2 ${tc.fontClass}`}>{moveError}</p>}
            {/* Exit door (M7): same seal path the idle auto-lock uses. */}
            {onLockNow && (
              <button
                onClick={() => onLockNow()}
                disabled={savingKeep || moveBusy || pwBusy}
                className={`mt-2 w-full border ${tc.border} ${tc.text} py-2.5 text-sm rounded-lg hover:border-[#1a1a1a] transition-colors ${tc.fontClass} flex items-center justify-center gap-2`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                Lock now
              </button>
            )}
            {onSwitchToCloud && (
              <button
                onClick={() => {
                  onClose();
                  onSwitchToCloud();
                }}
                className={`mt-2 w-full border ${tc.border} ${tc.text} py-2.5 text-sm rounded-lg hover:border-[#1a1a1a] transition-colors ${tc.fontClass} flex items-center justify-center gap-2`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" />
                </svg>
                Switch to Cloud
              </button>
            )}
          </div>

          {/* R130: make the Windows account trade-off clear before opting in. */}
          <div>
            <h3 className={`${tc.fontClass} ${tc.text} font-medium text-sm mb-3`}>Keep unlocked</h3>
            {keep && (keep.available || keep.enabled) && (
              <>
                <p className={`text-xs ${tc.muted} ${tc.fontClass} mb-2`}>
                  Anyone using this Windows account can open this vault on this PC without its password.
                </p>
                <EditorialSelect
                  theme={theme}
                  ariaLabel="Keep unlocked"
                  value={keep.enabled ? 'on' : 'off'}
                  onChange={(v) => void handleKeep(v)}
                  disabled={savingKeep || moveBusy || pwBusy}
                  options={STARTUP_OPTIONS}
                />
                {keep.enabled && (
                  <p className={`text-xs ${tc.muted} ${tc.fontClass} mt-2`}>
                    Opens at startup. Lock now lasts until restart. Turning this off locks immediately.
                  </p>
                )}
              </>
            )}
            {keep && !keep.available && (
              <p className={`text-xs ${tc.muted} ${tc.fontClass}`}>Windows key protection is unavailable.</p>
            )}
            {keepError && <p role="alert" className={`text-xs text-red-600 mt-2 ${tc.fontClass}`}>{keepError}</p>}
          </div>

          {/* R130: the idle preference is preserved but suspended while kept open. */}
          {keep && !keep.enabled && <div>
            <h3 className={`${tc.fontClass} ${tc.text} font-medium text-sm mb-3`}>Auto-lock</h3>
            <p className={`text-xs ${tc.muted} ${tc.fontClass} mb-2`}>
              Lock the vault automatically after a period of inactivity.
            </p>
            <EditorialSelect
              theme={theme}
              ariaLabel="Auto-lock after inactivity"
              value={autoLock === null ? 'off' : String(autoLock)}
              onChange={(v) => void handleAutoLock(v)}
              options={AUTO_LOCK_OPTIONS}
            />
          </div>}

          {/* Round 123 — Start with Windows (default ON; the packaged exe registers itself
              in the user's HKCU Run key — the same list Windows shows under Apps → Startup). */}
          {startupState?.available && (
            <div>
              <h3 className={`${tc.fontClass} ${tc.text} font-medium text-sm mb-3`}>Start with Windows</h3>
              <p className={`text-xs ${tc.muted} ${tc.fontClass} mb-2`}>
                Start DropSync automatically when you sign in to Windows. Keep unlocked controls whether your vault opens automatically.
              </p>
              <EditorialSelect
                theme={theme}
                ariaLabel="Start with Windows"
                value={startupState.enabled ? 'on' : 'off'}
                onChange={(v) => void handleStartup(v)}
                options={STARTUP_OPTIONS}
              />
            </div>
          )}

          {/* Theme */}
          <div>
            <h3 className={`${tc.fontClass} ${tc.text} font-medium text-sm mb-3`}>Theme</h3>
            <p className={`text-xs ${tc.muted} ${tc.fontClass} mb-2`}>
              Also changeable from the left panel.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(['light', 'dark', 'minimal'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => void updateSettings({ theme: t })}
                  className={`py-2 text-sm rounded-lg border transition-colors capitalize ${tc.fontClass} ${
                    theme === t
                      ? `${tc.activePillBg} ${tc.activePillText} border-transparent`
                      : `${tc.border} ${tc.text} hover:border-[#1a1a1a]`
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Security */}
          <div>
            <h3 className={`${tc.fontClass} ${tc.text} font-medium text-sm mb-3`}>Change vault password</h3>
            <div className="space-y-2">
              <input
                type="password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                placeholder="Current password"
                className={inputClass}
                autoComplete="current-password"
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 8 characters)"
                className={inputClass}
                autoComplete="new-password"
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
                className={inputClass}
                autoComplete="new-password"
              />
              {pwError && (
                <p className="text-xs text-red-600 border border-red-200 bg-red-50 rounded-lg px-3 py-2">{pwError}</p>
              )}
              {pwSuccess && (
                <p className="text-xs text-green-600 border border-green-200 bg-green-50 rounded-lg px-3 py-2">{pwSuccess}</p>
              )}
              <button
                onClick={() => void handleChangePassword()}
                disabled={pwBusy || savingKeep || !oldPassword || !newPassword}
                className={`w-full ${tc.activePillBg} ${tc.activePillText} py-2.5 text-sm rounded-lg hover:opacity-90 transition-opacity ${tc.fontClass} disabled:opacity-50`}
              >
                {pwBusy ? 'Changing…' : 'Change password'}
              </button>
              <p className={`text-xs ${tc.muted} ${tc.fontClass}`}>
                If you ever forget this password, your data cannot be recovered.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className={`border-t ${tc.border} px-5 py-4`}>
          <button
            onClick={onClose}
            className={`w-full ${tc.activePillBg} ${tc.activePillText} py-2.5 text-sm rounded-lg hover:opacity-90 transition-opacity ${tc.fontClass}`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getEditorialThemeColors } from '../lib/editorialTheme';

interface Props {
  theme: 'light' | 'dark' | 'minimal';
  above?: boolean;
  onBrowse: () => Promise<void>;
  onRecent: (path: string) => Promise<void>;
  children: (toggle: () => void, open: boolean) => ReactNode;
}

export function RecentVaults({ theme, above, onBrowse, onRecent, children }: Props) {
  const tc = getEditorialThemeColors(theme);
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Awaited<ReturnType<typeof window.dropsync.vault.recents>>>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    window.dropsync.vault.recents().then(items => {
      if (cancelled) return;
      if (items.length) setRows(items);
      else {
        setOpen(false);
        void onBrowse();
      }
    });
    return () => {
      cancelled = true;
      document.removeEventListener('pointerdown', outside);
    };
  }, [open, onBrowse]);

  const dark = theme === 'dark';
  const row = `block w-full text-left border-t px-4 py-2.5 ${dark ? 'border-[#232325] enabled:hover:bg-[#1e1e20]' : tc.border + ' enabled:hover:bg-black/5'}`;
  return (
    <div ref={root} className={above ? 'relative mb-8' : 'relative'}>
      {children(() => { setRows([]); setOpen(!open); }, open && rows.length > 0)}
      {open && rows.length > 0 && (
        <div className={`absolute z-20 overflow-y-auto text-left rounded-[10px] border ${tc.fontClass} ${dark ? 'bg-[#171718] border-[#343436] shadow-[0_14px_44px_rgba(0,0,0,.6)]' : tc.cardBg + ' ' + tc.border + ' shadow-xl'} ${above ? 'bottom-full mb-2 left-1/2 -translate-x-1/2 w-[400px] max-w-full max-h-[calc(50vh-110px)]' : 'top-full mt-2 inset-x-0 max-h-[55vh]'}`}>
          <div className={`px-4 pt-3 pb-2 text-[9px] uppercase tracking-[2.5px] ${tc.muted}`}>Recent vaults</div>
          {rows.map(({ path, exists }) => (
            <button key={path} type="button" title={path} disabled={!exists}
              className={`${row} disabled:cursor-not-allowed`}
              onClick={() => { setOpen(false); void onRecent(path); }}>
              <span className="flex items-center mb-0.5">
                <strong className={`truncate text-[13px] ${exists ? tc.text : dark ? 'text-[#5c5c5e]' : tc.muted}`}>
                  {path.split(/[\\/]/).filter(Boolean).pop() || path}
                </strong>
                {!exists && <span className="ml-2 shrink-0 rounded-full border border-[#4a3033] px-2 py-px text-[9px] tracking-[1px] text-[#c98187]">not found</span>}
              </span>
              <span className={`block truncate text-[11px] ${exists ? tc.muted : dark ? 'text-[#4b4b4d]' : tc.muted + ' opacity-60'}`}>{path}</span>
            </button>
          ))}
          <button type="button" className={`${row} text-xs ${dark ? 'text-[#b9b9b9]' : tc.text}`}
            onClick={() => { setOpen(false); void onBrowse(); }}>Browse for another folder…</button>
        </div>
      )}
    </div>
  );
}

// Round 130, owner-approved Local Spotlight. Keep Quick Jump's shortcuts and
// pick guards, but center the dialog independently of the last pointer position.
// The Cloud site owns its own keys. App mounts this component only in Local.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Drop, Workspace } from '../../lib/types';
import { usePendingDeletions } from '../../lib/pendingDeletions';
import { useNow } from '../../hooks/useNow';
import { drawingMediaKind, formatFileSize } from '../../lib/dropsHelpers';
import { getCachedPreviewPayload } from '../../lib/previewPayloadCache';
import { useVaultStore } from '../../store/vault';

type Theme = 'light' | 'dark' | 'minimal';
type Mode = 'drops' | 'workspaces';
type Result = { kind: 'drop'; drop: Drop } | { kind: 'workspace'; workspace: Workspace };

interface EditorialQuickJumpProps {
  theme: Theme;
  /** null = Personal — a VALID searchable space on desktop (no truthiness gate, plan A6). */
  currentSpaceId: string | null;
  /** Named workspaces only (App filters Personal out, header parity). */
  workspaces: Workspace[];
  drops: Drop[];
  dropsLoading: boolean;
  blocked: boolean;
  onSwitchWorkspace: (id: string) => void;
  onOpenRootDrop: (drop: Drop) => void;
}

const ROW_CAP = 100;
const nextTheme = { dark: 'light', light: 'minimal', minimal: 'dark' } as const;
const themeLabel = { dark: 'Dark', light: 'Light', minimal: 'Minimal' } as const;
const paths = {
  search: 'M20.5 20.5 16 16 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Z',
  workspaces: 'M5.5 3.5h13a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18V6a2.5 2.5 0 0 1 2.5-2.5ZM10 3.5v17M10 11.5h11',
  note: 'M6 3.5h12A2.5 2.5 0 0 1 20.5 6v8.5l-6 6H6A2.5 2.5 0 0 1 3.5 18V6A2.5 2.5 0 0 1 6 3.5Zm8.5 17v-4a2 2 0 0 1 2-2h4M8 8.5h8M8 12h4',
  link: 'm8.5 15.5 7-7M10 6.5 12 4.5a5.3 5.3 0 0 1 7.5 7.5l-2 2M14 17.5l-2 2A5.3 5.3 0 0 1 4.5 12l2-2',
  file: 'M13.5 2.5H7A2.5 2.5 0 0 0 4.5 5v14A2.5 2.5 0 0 0 7 21.5h10a2.5 2.5 0 0 0 2.5-2.5V8.5l-6-6Zm0 0V7A1.5 1.5 0 0 0 15 8.5h4.5M8.5 13h7M8.5 16.5H13',
  sheet: 'M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4ZM3 9.5h18M3 14.75h18M9.5 9.5V20',
  folder: 'M3 9h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9Zm0 0V6a2 2 0 0 1 2-2h4l2.5 2.5H19a2 2 0 0 1 2 2V9',
  enter: 'M20 5v7a3 3 0 0 1-3 3H4m5-5-5 5 5 5',
  up: 'M12 20V4m-7 7 7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  dark: 'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z',
  light: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  minimal: 'M21 3C18 5 8 3 5 9c-4 8 5 14 11 9 5-4 4-10 5-15ZM3 21l12-12',
  drawing: 'M17 3l4 4L8 20l-5 1 1-5L17 3z',
  image: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1',
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d={paths[name]} /></svg>;
}

function mediaSlot(drop: Drop) {
  if (drop.isDrawing) return drawingMediaKind(drop);
  if (drop.type === 'file' && drop.mimeType?.startsWith('image/')) return 'file';
  if (drop.type === 'text' && (drop.imageSize || drop.hasImagePayload)) return 'image';
  return null;
}

// Use the same media slots and session cache as the drop cards. Only resolve
// images inside the scrolling viewport. Never read image bytes or remote URLs.
function Thumbnail({ drop, slot }: { drop: Drop; slot: 'file' | 'image' }) {
  const { getMediaUrl } = useVaultStore();
  const tile = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const node = tile.current;
    if (!node) return;
    let live = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const cached = getCachedPreviewPayload(drop.id);
      const url = slot === 'file' ? cached?.fileUrl : cached?.imageUrl;
      if (url) setSrc(url);
      else void getMediaUrl(drop.id, slot).then((value) => {
        if (live) setSrc(value);
      }).catch(() => { /* A missing payload keeps its fallback icon. */ });
    }, { root: node.closest('[role="listbox"]') });
    observer.observe(node);
    return () => { live = false; observer.disconnect(); };
  }, [drop.id, slot, getMediaUrl]);
  return (
    <span ref={tile} className={src ? 'tile image' : 'tile'}>
      {src ? <img alt="" src={src} decoding="async" draggable={false} onError={() => setSrc(null)} />
        : <Icon name={drop.isDrawing ? 'drawing' : 'image'} />}
    </span>
  );
}

function dropDetails(drop: Drop): { icon: keyof typeof paths; label: string } {
  if (drop.isDrawing) return { icon: 'drawing', label: 'Drawing' };
  if (drop.type === 'text') {
    const link = drop.category?.toLowerCase() === 'link' || drop.categories?.some(c => c.toLowerCase() === 'link');
    return link ? { icon: 'link', label: 'Link' } : { icon: 'note', label: 'Text' };
  }
  if (drop.mimeType?.startsWith('image/')) return { icon: 'image', label: 'Image' };
  if (/\.(xlsx?|csv|ods)$/i.test(drop.name)) return { icon: 'sheet', label: 'Spreadsheet' };
  if (/\.(zip|rar|7z|tar|gz)$/i.test(drop.name)) return { icon: 'folder', label: 'Archive' };
  return { icon: 'file', label: /\.pdf$/i.test(drop.name) ? 'PDF' : 'File' };
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
function resultName(result: Result) {
  return result.kind === 'workspace' ? result.workspace.name : result.drop.name;
}

function ResultContent({ result, active, currentSpaceId }: {
  result: Result; active: boolean; currentSpaceId: string | null;
}) {
  const drop = result.kind === 'drop' ? result.drop : null;
  const slot = drop && mediaSlot(drop);
  const { icon, label } = drop ? dropDetails(drop) : { icon: 'workspaces' as const, label: 'Workspace' };
  const bytes = drop?.type === 'file' ? drop.fileSize : drop?.imageSize;
  const current = result.kind === 'workspace' && result.workspace.id === currentSpaceId;
  const date = result.kind === 'workspace' ? result.workspace.createdAt : result.drop.createdAt;
  const stamp = Number.isFinite(date.getTime()) ? shortDate.format(date) : '';
  return (
    <>
      {drop && slot
        ? <Thumbnail key={slot + (drop.contentSha256s?.[slot] ?? '')} drop={drop} slot={slot} />
        : <span className="tile"><Icon name={icon} /></span>}
      <span className="copy">
        <b>{resultName(result)}</b>
        <small>{current ? 'Current workspace' : label}{bytes != null && ' \u00b7 ' + formatFileSize(bytes)}</small>
      </span>
      <span className="trailing" aria-hidden="true">{active ? <Icon name="enter" /> : stamp}</span>
    </>
  );
}

// The shortcut listener stays light while closed. Mounting the search session
// only while visible resets its query, timer and thumbnails on block or lock.
export function EditorialQuickJump(props: EditorialQuickJumpProps) {
  const { blocked, currentSpaceId } = props;
  const [mode, setMode] = useState<Mode | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousSpace = useRef(currentSpaceId);
  useLayoutEffect(() => {
    if (blocked || previousSpace.current !== currentSpaceId) setMode(null);
    previousSpace.current = currentSpaceId;
  }, [blocked, currentSpaceId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (blocked || event.defaultPrevented || event.isComposing || event.repeat) return;
      const ownInput = event.target === inputRef.current;
      const target = event.target instanceof Element ? event.target : null;
      const editable = !!target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]');
      const ctrlOnly = event.ctrlKey && !event.metaKey && !event.altKey;
      let requested: Mode | null = null;
      if (ctrlOnly && !event.shiftKey && event.code === 'Space') requested = 'drops';
      if (ctrlOnly && !event.shiftKey && event.code === 'KeyW') requested = 'workspaces';
      if (ctrlOnly && event.shiftKey && event.code === 'Space') requested = 'workspaces';
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.code === 'Space') requested = 'workspaces';
      if (!requested || (editable && !ownInput)) return;
      event.preventDefault();
      setMode(current => current === requested ? null : requested);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [blocked]);

  if (!mode || blocked || previousSpace.current !== currentSpaceId) return null;
  return createPortal(
    <Spotlight {...props} mode={mode} setMode={setMode} inputRef={inputRef} />,
    document.body,
  );
}

function Spotlight({
  theme, currentSpaceId, workspaces, drops, dropsLoading, onSwitchWorkspace, onOpenRootDrop,
  mode, setMode, inputRef,
}: EditorialQuickJumpProps & {
  mode: Mode;
  setMode: (value: Mode | null) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { currentSpaceName, setTheme } = useVaultStore();
  const { pending, tombstone } = usePendingDeletions();
  const now = useNow().getTime();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Native modality keeps Tab inside the panel and restores prior focus on close.
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => {
    setQuery('');
    setSelected(0);
    inputRef.current?.focus({ preventScroll: true });
  }, [mode, inputRef]);

  const normalized = query.trim().toLowerCase();
  const eligible = useMemo(() => dropsLoading ? [] : drops.filter(drop =>
    drop.workspaceId === currentSpaceId && !pending.has(drop.id) && !tombstone.has(drop.id) &&
    (!drop.expiresAt || drop.expiresAt.getTime() > now)
  ), [dropsLoading, drops, currentSpaceId, pending, tombstone, now]);

  const { results, matches } = useMemo(() => {
    const starts: Result[] = [];
    const contains: Result[] = [];
    let matches = 0;
    function consider(result: Result) {
      const name = normalized ? resultName(result).toLowerCase() : '';
      const index = name.indexOf(normalized);
      if (index === -1) return;
      matches++;
      const list = index === 0 ? starts : contains;
      if (list.length < ROW_CAP) list.push(result);
    }
    if (mode === 'drops') eligible.forEach(drop => consider({ kind: 'drop', drop }));
    else workspaces.forEach(workspace => consider({ kind: 'workspace', workspace }));
    return { results: starts.concat(contains).slice(0, ROW_CAP), matches };
  }, [normalized, mode, eligible, workspaces]);

  const activeIndex = Math.min(selected, Math.max(0, results.length - 1));
  useLayoutEffect(() => {
    listRef.current?.scrollTo(0, 0);
  }, [mode, normalized]);
  useLayoutEffect(() => {
    listRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, mode, normalized]);

  const pick = (index: number) => {
    const chosen = results[index];
    if (!chosen) return;
    if (chosen.kind === 'workspace') {
      const workspace = workspaces.find((candidate) => candidate.id === chosen.workspace.id);
      if (!workspace) return; // removed between query and pick — no-op
      setMode(null);
      onSwitchWorkspace(workspace.id);
      return;
    }
    // Loading veto (plan A6, planner-accepted): an in-flight per-space refetch means the
    // array can hold stale same-space rows — never open a preview from it.
    const drop = drops.find((candidate) => candidate.id === chosen.drop.id);
    if (!drop || dropsLoading || drop.workspaceId !== currentSpaceId ||
        pending.has(drop.id) || tombstone.has(drop.id) ||
        (drop.expiresAt && drop.expiresAt.getTime() <= Date.now())) return;
    setMode(null);
    onOpenRootDrop(drop);
  };

  const label = mode === 'drops' ? 'Search drops' : 'Search workspaces';
  const loading = mode === 'drops' && dropsLoading;
  const hint = normalized
    ? (matches > ROW_CAP ? 'First ' + ROW_CAP + ' of ' + matches : matches + (matches === 1 ? ' result' : ' results'))
    : mode === 'drops' ? currentSpaceName : 'All workspaces';
  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setSelected((activeIndex + delta + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(activeIndex);
    }
  };

  return (
    <dialog ref={dialogRef} className="ds-spotlight" data-theme={theme} aria-label="Spotlight search"
      onCancel={event => { event.preventDefault(); setMode(null); }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          setMode(null);
        }
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const r = event.currentTarget.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) setMode(null);
      }}
    >
      <style>{spotlightStyles}</style>
      <div className="field">
        <Icon name="search" />
        <input ref={inputRef} value={query} onChange={event => { setQuery(event.target.value); setSelected(0); }}
          onKeyDown={onInputKeyDown} placeholder={label + '...'} aria-label={label} role="combobox"
          aria-autocomplete="list" aria-expanded="true" aria-controls="editorial-quick-jump-results"
          aria-activedescendant={results.length ? 'quick-result-' + activeIndex : undefined}
          autoComplete="off" spellCheck={false} />
        <button type="button" className="escape" aria-label="Close Spotlight" onClick={() => setMode(null)}>Esc</button>
      </div>
      <div className="modes" role="group" aria-label="Search in">
        <button type="button" className="mode" aria-pressed={mode === 'drops'} title="Ctrl + Space"
          onClick={() => { setMode('drops'); inputRef.current?.focus(); }}>
          Drops<small>{dropsLoading ? '\u2026' : eligible.length}</small>
        </button>
        <button type="button" className="mode" aria-pressed={mode === 'workspaces'} title="Shift + Space"
          onClick={() => { setMode('workspaces'); inputRef.current?.focus(); }}>
          Workspaces<small>{workspaces.length}</small>
        </button>
        <span className="hint" role="status">{loading ? 'Loading...' : hint}</span>
      </div>
      <div ref={listRef} className="options" id="editorial-quick-jump-results" role="listbox" aria-label={label}>
        {results.length ? results.map((result, index) => (
          <div key={result.kind === 'workspace' ? 'workspace-' + result.workspace.id : 'drop-' + result.drop.id}
            className="result" role="option" aria-selected={index === activeIndex} id={'quick-result-' + index}
            onPointerMove={event => { if (event.pointerType === 'mouse' && activeIndex !== index) setSelected(index); }}
            onMouseDown={event => event.preventDefault()} onClick={() => pick(index)}>
            <ResultContent result={result} active={index === activeIndex} currentSpaceId={currentSpaceId} />
          </div>
        )) : (
          <div className="empty" role="presentation">
            <Icon name="search" />
            <strong>{loading ? 'Loading drops...' : normalized ? 'No ' + mode + ' match' : 'No ' + mode + ' yet'}</strong>
            {normalized && !loading && 'Try a different name.'}
          </div>
        )}
      </div>
      <footer>
        <button type="button" className="theme" title="Switch app theme"
          onClick={() => { setTheme(nextTheme[theme]); inputRef.current?.focus(); }}>
          <Icon name={theme} />{themeLabel[theme]}
        </button>
        <span className="keyhelp"><kbd><Icon name="up" /></kbd><kbd><Icon name="down" /></kbd>Navigate</span>
        <span className="keyhelp"><kbd><Icon name="enter" /></kbd>{mode === 'drops' ? 'Open' : 'Switch'}</span>
      </footer>
    </dialog>
  );
}

// Scope the approved surface to the portaled dialog. No shared overlay, drag
// region, app theme or Cloud stylesheet needs to change.
const spotlightStyles = `
@keyframes ds-spotlight-in { from { opacity: 0; } to { opacity: 1; } }
dialog.ds-spotlight {
  --ink: #fafafa;
  --sub: #a4a4a5;
  --panel: rgba(22,22,23,.93);
  --line: #ffffff18;
  --outline: #ffffff24;
  --selection: #ffffff18;
  --mask: rgba(0,0,0,.55);
  --shadow: 0 20px 65px #0006, 0 4px 14px #0002;
  --active: #faf7f2;
  --active-text: #0d0d0d;
  --count: rgb(13 13 13 / 55%);
  --inactive: rgb(250 247 242 / 60%);
  --muted: #888;
  --hover: rgb(250 247 242 / 10%);

  &[data-theme=light], &[data-theme=minimal] {
    --ink: #1a1a1a;
    --sub: #626262;
    --panel: rgba(255,255,252,.94);
    --line: #00000016;
    --outline: #00000020;
    --selection: #17171310;
    --mask: rgba(0,0,0,.35);
    --shadow: 0 18px 65px #16161026, 0 4px 14px #1616100c;
    --active: #1a1a1a;
    --active-text: #faf7f2;
    --count: rgb(250 247 242 / 70%);
    --inactive: #666;
    --muted: #666;
    --hover: rgb(26 26 26 / 10%);
  }
  &[data-theme=minimal] {
    --sub: #494d42;
    --panel: rgba(213,217,202,.94);
    --selection: #1c260f17;
    --inactive: #4a4a4a;
    --muted: #4a4a4a;
  }

  position: fixed;
  inset: 0;
  margin: auto;
  width: min(616px, calc(100vw - 32px));
  max-width: none;
  max-height: calc(100dvh - 32px);
  padding: 0;
  overflow: hidden;
  color: var(--ink);
  background: var(--panel);
  border: 1px solid var(--outline);
  border-radius: 8px;
  box-shadow: var(--shadow);
  font: 14px var(--font-inter);
  &, & * { -webkit-app-region: no-drag; }
  &[open] { display: flex; flex-direction: column; }
  &::backdrop { background: var(--mask); backdrop-filter: blur(4px); }
  @media (prefers-reduced-motion: no-preference) {
    &[open], &::backdrop { animation: ds-spotlight-in 220ms ease-out; }
  }
  button, input { font: inherit; color: inherit; background: none; border: 0; padding: 0; }
  button { cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
  svg {
    display: block; flex: none; width: 18px; height: 18px;
    stroke: currentColor; stroke-width: 1.65; fill: none; stroke-linecap: round; stroke-linejoin: round;
  }
  .field, .result, .modes, .mode, footer, .keyhelp, .theme, .tile {
    display: flex; align-items: center; gap: 10px;
  }
  .field { flex: none; padding: 0 21px; height: 50px; border-bottom: 1px solid var(--line); }
  .field svg { height: 16px; width: 16px; color: var(--sub); }
  input { outline: none; min-width: 0; flex: 1; font: 400 15px var(--font-raleway); height: 100%; }
  input::placeholder { color: var(--sub); opacity: 1; }
  kbd, .escape {
    display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid var(--outline); border-radius: 5px; min-width: 21px;
    height: 20px; padding: 0 4px; color: var(--sub); font: 400 11px var(--font-inter);
  }
  .escape { height: 24px; padding: 0 7px; border-radius: 6px; }
  .escape:hover, .theme:hover { color: var(--ink); background: var(--line); }
  .modes { flex: none; gap: 12px; padding: 16px 17px; }
  .mode, .theme, .hint, .result small, .trailing { font-family: var(--font-raleway); }
  .mode {
    font-size: 12px; gap: 6px; line-height: 16px; padding: 6px 12px; font-weight: 400;
    border-radius: 6px; color: var(--inactive); transition: background-color 150ms, color 150ms;
  }
  .mode small { font-size: 10px; color: var(--muted); }
  .mode[aria-pressed=false]:hover { background: var(--hover); }
  .mode[aria-pressed=true] { background: var(--active); color: var(--active-text); }
  .mode[aria-pressed=true] small { color: var(--count); }
  .hint {
    margin-left: auto; padding-right: 7px; color: var(--sub); font-size: 11.5px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .options {
    flex: 1 1 auto; min-height: 0; overflow: auto; scrollbar-width: thin;
    scrollbar-color: var(--outline) transparent; margin: 0 9px 14px;
    padding: 0 1px; overscroll-behavior: contain; height: 285px;
  }
  .result {
    height: 57px; gap: 13px; border-radius: 6px; padding: 0 14px 0 11px;
    cursor: pointer; user-select: none; color: var(--ink);
  }
  .result[aria-selected=true] { background: var(--selection); }
  .tile {
    border-radius: 6px; color: color-mix(in srgb,var(--ink) 76%,var(--sub)); background: var(--line);
    width: 35px; height: 35px; flex: none; justify-content: center; overflow: hidden;
  }
  .tile.image { background: transparent; }
  .tile svg { width: 19px; height: 19px; stroke-width: 1.7; }
  .tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .copy { min-width: 0; display: grid; gap: 4px; }
  .copy b, .copy small { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  .copy b { font-size: 14px; line-height: 18px; font-weight: 500; }
  .copy small { font-size: 12px; line-height: 15px; color: var(--sub); }
  .trailing { margin-left: auto; font-size: 11.5px; white-space: nowrap; color: var(--sub); }
  .trailing svg { width: 17px; }
  .empty {
    height: 100%; display: grid; align-content: center; justify-items: center;
    gap: 8px; text-align: center; color: var(--sub); font-size: 13px;
  }
  .empty svg { width: 24px; height: 24px; margin-bottom: 6px; }
  .empty strong { font-weight: 500; color: var(--ink); font-size: 15px; }
  footer {
    height: 46px; flex: none; border-top: 1px solid var(--line);
    padding: 0 21px 0 14px; color: var(--sub); font-size: 11.5px; gap: 24px;
  }
  .keyhelp { gap: 6px; }
  .keyhelp kbd + kbd { margin-left: -3px; }
  kbd svg { height: 13px; width: 13px; stroke-width: 1.9; }
  .theme { gap: 7px; padding: 7px; border-radius: 6px; margin-right: auto; }
  .theme svg { height: 15px; width: 15px; }
}
`;

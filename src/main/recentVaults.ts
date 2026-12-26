import { app } from 'electron';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

interface Entry {
  path: string;
  lastUsedAt: string;
}

const file = () => join(app.getPath('userData'), 'recent-vaults.json');

function readEntries(): Entry[] {
  try {
    const rows = JSON.parse(readFileSync(file(), 'utf8'));
    if (!Array.isArray(rows) || rows.length > 5 || !rows.every(row =>
      row && Object.keys(row).length === 2 &&
      typeof row.path === 'string' && isAbsolute(row.path) && !row.path.includes('\0') &&
      typeof row.lastUsedAt === 'string' && Number.isFinite(Date.parse(row.lastUsedAt))
    )) return [];
    return rows;
  } catch {
    return [];
  }
}

export async function recentVaults() {
  // Drives can disappear between uses. Keep missing paths in their original positions.
  return Promise.all(readEntries().map(async ({ path }) => ({
    path,
    exists: await stat(path).then(info => info.isDirectory(), () => false),
  })));
}

export function recordVault(folder: string, movedFrom?: string | null): void {
  // Keep the small read-modify-rename operation together so concurrent completions cannot lose a use.
  try {
    const path = resolve(folder);
    const replaced = new Set([path.toLowerCase()]);
    if (movedFrom) replaced.add(resolve(movedFrom).toLowerCase());
    const others = readEntries().filter(row => !replaced.has(resolve(row.path).toLowerCase()));
    const rows = [{ path, lastUsedAt: new Date().toISOString() }, ...others.slice(0, 4)];
    const target = file();
    writeFileSync(target + '.tmp', JSON.stringify(rows), 'utf8');
    renameSync(target + '.tmp', target);
  } catch {
    // A preference write failure must never turn a successful create, unlock or move into a failure.
  }
}

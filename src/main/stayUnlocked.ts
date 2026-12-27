// Round 130. Main process only. No secret belongs to settings, IPC or the vault directory.
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

type Protection = Pick<Electron.SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'>;

export class StayUnlocked {
  private readonly userData: () => string;
  private readonly protection: Protection;

  constructor(userData: () => string, protection: Protection) {
    this.userData = userData;
    this.protection = protection;
  }

  private directory(): string {
    return join(this.userData(), 'keep-unlocked');
  }

  available(): boolean {
    try {
      return process.platform === 'win32' && this.protection.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  // Resolve aliases while the vault exists. Bind the encrypted payload as well as its
  // filename to this location. A different vault here must still authenticate its index.
  id(folder: string): string {
    const path = realpathSync.native(join(folder, 'DropSync.vault'));
    return createHash('sha256').update(path.toLowerCase()).digest('hex');
  }

  hasItems(): boolean {
    try {
      const files = readdirSync(this.directory());
      // An interrupted rename can leave a protected staging file. Never resume from it.
      for (const name of files) {
        if (/^[a-f0-9]{64}\.bin\.tmp$/.test(name)) rmSync(join(this.directory(), name), { force: true });
      }
      return this.available() && files.some(name => /^[a-f0-9]{64}\.bin$/.test(name));
    } catch {
      return false;
    }
  }

  load(folder: string): Uint8Array<ArrayBuffer> | null {
    if (!this.available()) return null;
    try {
      const id = this.id(folder);
      const path = join(this.directory(), id + '.bin');
      if (statSync(path).size > 16_384) return null;
      const bytes = readFileSync(path);
      if (bytes.length <= 4 || bytes.readUInt32LE(0) !== bytes.length - 4) return null;
      const text = this.protection.decryptString(bytes.subarray(4));
      const prefix = 'DropSync:1:' + id + ':';
      if (!text.startsWith(prefix)) return null;
      const encoded = text.slice(prefix.length);
      const raw = Buffer.from(encoded, 'base64');
      try {
        if (raw.length !== 32 || raw.toString('base64') !== encoded) return null;
        return new Uint8Array(raw);
      } finally {
        raw.fill(0);
      }
    } catch {
      return null; // Unavailable account, missing file or invalid ciphertext.
    }
  }

  matches(folder: string, key: Uint8Array): boolean {
    const saved = this.load(folder);
    if (!saved) return false;
    try {
      return timingSafeEqual(saved, key);
    } finally {
      saved.fill(0);
    }
  }

  save(folder: string, key: Uint8Array): void {
    if (!this.available() || key.length !== 32) throw new Error('Windows protection is unavailable.');
    const id = this.id(folder);
    const target = join(this.directory(), id + '.bin');
    const tmp = target + '.tmp';
    const encoded = Buffer.from(key.buffer, key.byteOffset, key.byteLength).toString('base64');
    const sealed = this.protection.encryptString('DropSync:1:' + id + ':' + encoded);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(sealed.length);
    mkdirSync(this.directory(), { recursive: true });
    try {
      writeFileSync(tmp, Buffer.concat([length, sealed]), { flag: 'wx', flush: true });
      renameSync(tmp, target);
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  remove(id: string): void {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid vault location.');
    const target = join(this.directory(), id + '.bin');
    // An I/O failure must reach Settings. Never claim OFF if deletion failed.
    rmSync(target + '.tmp', { force: true });
    rmSync(target, { force: true });
  }
}

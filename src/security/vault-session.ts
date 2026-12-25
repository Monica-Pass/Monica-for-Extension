export interface VaultSessionRecord {
  /** Changes on every unlock, including an unlock with the same key. */
  id?: string;
  rawKey: string;
  lastActivityAt: number;
  expiresAt: number;
}

export interface VaultSessionStore {
  read(): Promise<VaultSessionRecord | null>;
  write(session: VaultSessionRecord): Promise<void>;
  clear(): Promise<void>;
  readFailedHead?(): Promise<string | undefined>;
  rememberFailedHead?(digest: string): Promise<void>;
}

export class ChromeVaultSessionStore implements VaultSessionStore {
  private readonly key = "monica.secureVault.session.v1";
  private readonly failedHead = 'monica.secureVault.failedHead.v1';

  async readFailedHead() {
    const digest = (await chrome.storage.session.get(this.failedHead))[this.failedHead];
    return typeof digest === 'string' ? digest : undefined;
  }

  async rememberFailedHead(digest: string) {
    await chrome.storage.session.set({ [this.failedHead]: digest });
  }

  async read(): Promise<VaultSessionRecord | null> {
    const result = await chrome.storage.session.get(this.key);
    const value = result[this.key] as VaultSessionRecord | undefined;
    return value && typeof value.rawKey === "string" ? value : null;
  }

  async write(session: VaultSessionRecord): Promise<void> {
    await chrome.storage.session.set({ [this.key]: session, [this.failedHead]: null });
  }

  async clear(): Promise<void> {
    await chrome.storage.session.remove(this.key);
  }
}

export class MemoryVaultSessionStore implements VaultSessionStore {
  session: VaultSessionRecord | null = null;

  async read(): Promise<VaultSessionRecord | null> {
    return this.session ? { ...this.session } : null;
  }

  async write(session: VaultSessionRecord): Promise<void> {
    this.session = { ...session };
  }

  async clear(): Promise<void> {
    this.session = null;
  }
}

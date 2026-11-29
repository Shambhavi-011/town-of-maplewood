/**
 * localStorage wrapper that never throws.
 *
 * Private browsing modes, disabled site data, sandboxed iframes and full quotas can all make
 * `window.localStorage` (or its methods) throw. The chat must keep working in those cases, so every
 * read/write goes through here and degrades to "nothing stored".
 */
export const safeStorage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },

  set(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* storage unavailable: ignore */
    }
  },

  remove(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable: ignore */
    }
  },

  /** Reads and parses JSON; returns `null` for missing, unreadable or corrupt values. */
  getJSON<T>(key: string): T | null {
    const raw = safeStorage.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },
};

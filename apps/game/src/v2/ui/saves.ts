/** Where the game keeps what it saves in localStorage: every key starts with this. */
export const SAVE_PREFIX = "driftlings.";
/** The prefix saves had before the code was renamed (settings, progress and editor drafts). */
const OLD_PREFIX = "lr.";

let migrated = false;

/**
 * Moves saves from the old `lr.*` keys to `driftlings.*`, once per page. A key that already
 * exists under the new name is kept, and the old one is dropped.
 */
export function migrateSaves() {
  if (migrated) return;
  migrated = true;
  try {
    const old: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(OLD_PREFIX)) old.push(k);
    }
    for (const k of old) {
      const next = SAVE_PREFIX + k.slice(OLD_PREFIX.length);
      const v = localStorage.getItem(k);
      if (localStorage.getItem(next) === null && v !== null) localStorage.setItem(next, v);
      localStorage.removeItem(k);
    }
  } catch {
    /* private mode or blocked storage: nothing to move */
  }
}

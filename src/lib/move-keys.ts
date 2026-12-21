// What the page stored under the first working name moves to the game's name, once, so the player's choices
// survive the rename. Imported before anything else: other modules read storage as they load.
const OLD = "kingmaker:";
const NEW = "freemarch:";

export function moveKeys(store: Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">): void {
  const old: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key?.startsWith(OLD)) old.push(key);
  }
  for (const key of old) {
    const to = NEW + key.slice(OLD.length);
    const value = store.getItem(key);
    if (value !== null && store.getItem(to) === null) store.setItem(to, value);
    store.removeItem(key);
  }
}

try {
  moveKeys(localStorage);
} catch {
  // no storage (tests, private mode): nothing to move
}

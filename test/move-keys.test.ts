import { expect, test } from "bun:test";
import { moveKeys } from "../src/lib/move-keys";

const fakeStore = (entries: Record<string, string>) => {
  const map = new Map(Object.entries(entries));
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
};

test("stored choices move to the new name once, and a newer choice wins", () => {
  const store = fakeStore({
    "kingmaker:theme-choice": "vertep",
    "kingmaker:closed-at:w1": "{}",
    "kingmaker:chatter": "off",
    "freemarch:chatter": "on",
    "other:key": "x",
  });
  moveKeys(store);
  moveKeys(store);
  expect(Object.fromEntries(store.map)).toEqual({
    "freemarch:theme-choice": "vertep",
    "freemarch:closed-at:w1": "{}",
    "freemarch:chatter": "on",
    "other:key": "x",
  });
});

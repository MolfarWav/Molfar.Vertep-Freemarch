// The app runs in a frame with an opaque origin, so its own pictures are cross-origin there. The dungeon atlases are read
// back (the darkened copy), which needs a CORS load; without it `toBlob` threw on entering a dungeon.
import { expect, test } from "bun:test";
import { paintReady, dimmed } from "@/ui/dungeon/paint";
import { isoReady } from "@/ui/dungeon/iso-art";

test("both dungeon atlases are loaded with CORS", () => {
  const made: { crossOrigin?: string }[] = [];
  const before = globalThis.Image;
  globalThis.Image = class { crossOrigin?: string; constructor() { made.push(this); } } as unknown as typeof Image;
  try {
    paintReady();
    isoReady();
  } finally {
    globalThis.Image = before;
  }
  expect(made.map((i) => i.crossOrigin)).toEqual(["anonymous", "anonymous"]);
});

test("a canvas that cannot be exported is still the dim picture", () => {
  const cv = { getContext: () => ({ drawImage() {}, fillRect() {} }), toBlob: () => { throw new DOMException("tainted", "SecurityError"); } };
  const before = globalThis.document;
  globalThis.document = { createElement: () => cv } as unknown as Document;
  try {
    expect(dimmed({ naturalWidth: 1, naturalHeight: 1 } as HTMLImageElement)).toBe(cv as unknown as HTMLCanvasElement);
  } finally {
    globalThis.document = before;
  }
});

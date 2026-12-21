// A companion's own pictures are stored under their person id and shown under their place in the party, so they follow
// them through a parting and a new hire.
import { afterAll, describe, expect, test } from "bun:test";
import * as P from "../src/game/pictures";

const store: { portraits: Record<string, string>; minis: Record<string, string> } = { portraits: { c1: "old" }, minis: {} };
const sent: any[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (_url: string, init?: { method?: string; body?: string }) => {
  if (init?.method === "PUT") {
    const body = JSON.parse(init.body as string);
    sent.push(body);
    const mini = body.mini !== undefined;
    const to = mini ? store.minis : store.portraits;
    const data = mini ? body.mini : body.data;
    if (data === null) delete to[body.who];
    else to[body.who] = data;
  }
  return new Response(JSON.stringify(store), { status: 200 });
}) as typeof fetch;
afterAll(() => {
  globalThis.fetch = real;
});

describe("a companion's picture", () => {
  test("is kept with the person, takes the place of an older one and follows a new hire", async () => {
    await P.loadPictures("w1");
    P.setFaces({ c1: "painted" }, { c1: "f1" });
    expect(P.hasOwnPicture("c1")).toBe(true);
    const held = await P.putPicture("w1", "c1", { data: "mine" });
    expect(sent).toEqual([{ who: "c1", data: null }, { who: "f1", data: "mine" }]);
    expect(held.c1).toBe("mine");
    // hired again under a new place in the party
    P.setFaces({ c3: "painted" }, { c3: "f1" });
    expect(P.hasOwnPicture("c3")).toBe(true);
    const later = await P.putPicture("w1", "c3", { data: "" });
    expect(later.c3).toBe("painted");
    expect(P.hasOwnPicture("c3")).toBe(false);
  });
});

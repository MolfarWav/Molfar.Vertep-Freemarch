// A call for one world whose answer comes after the player switched worlds must not land in the next one.
// The page's modules keep state outside the world (fill drafts, quest words, companions' cards asked); a switch drops it.
import { afterEach, describe, expect, test } from "bun:test";
import { askFill, fillAsking, fillDraft } from "@/game/fill";
import { leaveWorld, stillIn, worldNow } from "@/game/store";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

/** fetch that answers only when the test releases a call; the world list (asked on leaving) answers at once */
function holdCalls() {
  const held: { url: string; answer: (json: unknown) => void }[] = [];
  globalThis.fetch = ((url: string) => {
    const reply = (json: unknown) => new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
    if (String(url).endsWith("/land/saves")) return Promise.resolve(reply({ saves: [] }));
    return new Promise((res) => held.push({ url: String(url), answer: (json) => res(reply(json)) }));
  }) as typeof fetch;
  return held;
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("switching worlds mid-call", () => {
  test("worldNow changes at each switch, and stillIn tells an old call from a current one", async () => {
    holdCalls();
    const mine = worldNow();
    expect(stillIn(mine)).toBe(true);
    await leaveWorld();
    expect(stillIn(mine)).toBe(false);
    expect(stillIn(worldNow())).toBe(true);
  });
  test("a fill draft asked in one world and answered after the switch is not kept in the next", async () => {
    const held = holdCalls();
    const asked = askFill("p1");
    await settle();
    expect(fillAsking("p1")).toBe(true);
    expect(held[0].url).toContain("/fill");
    await leaveWorld();
    expect(fillAsking("p1")).toBe(false); // the new world asks nothing yet
    held[0].answer({ draft: { fields: { look: "tall" }, at: 1 } });
    await asked;
    expect(fillDraft("p1")).toBeNull();
    expect(fillAsking("p1")).toBe(false);
  });
  test("a draft answered in the same world is kept", async () => {
    const held = holdCalls();
    const asked = askFill("p2");
    await settle();
    held[0].answer({ draft: { fields: { look: "short" }, at: 2 } });
    await asked;
    expect(fillDraft("p2")?.fields.look).toBe("short");
  });
});

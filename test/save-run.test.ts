// The page's saves (bug hunt): a save asked for while another runs is not dropped, a failed save stops the
// routes that hand the stored world back, and an answer for a world left does not touch the one on screen.
import { afterEach, beforeEach, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { bark } from "@/game/party";
import { createWorld, deleteWorld, doWork, game, leaveWorld, openWorld, saveNow, sendTalk } from "@/game/store";

const copy = (x: any) => JSON.parse(JSON.stringify(x));
const real = { fetch: globalThis.fetch, raf: globalThis.requestAnimationFrame };
let calls: { path: string; body: any }[] = [];
let answer: (path: string, body: any) => Promise<any> | any = () => ({});
const reply = (json: any, status = 200) => ({ ok: status < 400, status, json: async () => json });
const gate = () => {
  let open!: (v: any) => void;
  const p = new Promise<any>((r) => (open = r));
  return { p, open };
};
const made = L.newWorld({ seed: "save-run" }) as any;

beforeEach(() => {
  calls = [];
  answer = () => ({});
  (globalThis as any).requestAnimationFrame = () => 1;
  (globalThis as any).fetch = async (url: string, o: any) => {
    const path = `${o?.method ?? "GET"} ${String(url).split("/freemarch")[1]}`;
    const body = o?.body ? JSON.parse(o.body) : undefined;
    calls.push({ path, body });
    const r = path.endsWith("/words") ? { places: {}, people: {}, band: null, province: null } : await answer(path, body);
    return r?.json ? r : reply(r);
  };
  const g = game();
  Object.assign(g, { st: copy(made.state), grid: copy(made.grid), phase: "ready", encounter: null, talk: null, saveState: "saved" });
});
afterEach(() => {
  globalThis.fetch = real.fetch;
  globalThis.requestAnimationFrame = real.raf;
  Object.assign(game(), { st: null, grid: null, phase: "boot", talk: null, saveState: "saved" });
});
const puts = () => calls.filter((c) => c.path.startsWith("PUT") && c.path.endsWith("/state"));

test("a save asked for while one runs carries what changed since", async () => {
  const first = gate();
  answer = (path) => (path.startsWith("PUT") && puts().length === 1 ? first.p : {});
  const a = saveNow();
  game().st.party.purse = 777;
  const b = saveNow();
  first.open({});
  await Promise.all([a, b]);
  expect(puts().length).toBe(2);
  expect(puts()[1].body.state.party.purse).toBe(777);
});

test("a day's work does not begin when the save before it failed", async () => {
  answer = (path) => (path.startsWith("PUT") ? reply({ error: "disk" }, 500) : { state: copy(made.state), events: [] });
  game().st.party.purse = 777;
  await doWork("porter", false);
  expect(calls.some((c) => c.path.endsWith("/work"))).toBe(false);
  expect(game().st.party.purse).toBe(777);
});

test("of two worlds opened in a row the last one stays, whichever loads first", async () => {
  const slow = gate();
  const w = (id: string) => ({ state: { ...copy(made.state), id }, grid: copy(made.grid) });
  Object.assign(game(), { st: null, phase: "none" });
  answer = (path) => (path === "GET /land/saves/w2" ? slow.p : path === "GET /land/saves/w3" ? w("w3") : {});
  const a = openWorld("w2");
  await openWorld("w3");
  slow.open(w("w2"));
  await a;
  expect(game().st.id).toBe("w3");
});

test("an answer in a talk of a world left moves nobody in the next one", async () => {
  const late = gate();
  const w = { state: { ...copy(made.state), id: "w3" }, grid: copy(made.grid) };
  answer = (path) => (path.endsWith("/talk") ? late.p : path === "GET /land/saves/w3" ? w : {});
  const g = game();
  const p = g.st.people.find((x: any) => x.role === "guildmaster");
  g.talk = { person: p.id, id: "a", lines: [], busy: false, exchanges: 0, said: {}, vibe: 0 } as any;
  const said = sendTalk("Hello", "");
  await openWorld("w3");
  const before = JSON.stringify(g.st.people);
  late.open({ reply: "You are kind.", tone: "warm", pet: "dear" });
  await said;
  expect(g.st.id).toBe("w3");
  expect(JSON.stringify(g.st.people)).toBe(before);
});

test("the party talks on the road of a younger world too", async () => {
  const now = performance.now;
  let at = 1e6;
  performance.now = () => at;
  try {
    const w = { state: { ...copy(made.state), id: "w3" }, grid: copy(made.grid) };
    answer = (path) => (path === "GET /land/saves/w3" ? w : {});
    const walk = () => (game().st.party.path = [[1, 1]]);
    game().st.clock.t = 50_000;
    walk();
    expect(bark("walk")).toBe(true);
    await openWorld("w3");
    expect(game().st.clock.t).toBeLessThan(50_000);
    at += 100_000;
    walk();
    expect(bark("walk")).toBe(true);
  } finally {
    performance.now = now;
  }
});

// The names a model makes belong to the world, not to the visit it was asked in
const settle = () => new Promise((r) => setTimeout(r, 5));
const PLAIN = { places: {}, people: {}, band: null, province: null };
/** Two worlds on a small server that keeps the words and the big map, as the voice and land plugins do. */
function namer() {
  const kept: Record<string, { words: any; world: any }> = {};
  const asked: { id: string; act: string; body: any; done: ReturnType<typeof gate> }[] = [];
  const old = globalThis.fetch as any;
  (globalThis as any).fetch = async (url: string, o: any) => {
    const [, id] = String(url).match(/\/voice\/(\w+)\/words$/) || [];
    return id ? reply(kept[id]?.words || PLAIN) : old(url, o);
  };
  const w = (id: string) => ({ state: { ...copy(made.state), id }, grid: copy(made.grid), world: { name: "plain" } });
  answer = async (path, body) => {
    if (path === "POST /land/saves") return (kept[body.id] = { words: PLAIN, world: { name: "plain" } }), w(body.id);
    if (path === "GET /land/saves") return { saves: Object.keys(kept).map((id) => ({ id })) };
    const [, id, rest] = path.match(/^GET \/land\/saves\/(\w+)(\/world)?$/) || [];
    if (id) return rest ? { world: kept[id]?.world } : w(id);
    const [, vid, act] = path.match(/^POST \/voice\/(\w+)\/(world|realm)$/) || [];
    if (!vid) return {};
    const done = gate();
    asked.push({ id: vid, act, body, done });
    return done.p;
  };
  const make = async () => {
    Object.assign(game(), { st: null, phase: "none" });
    await createWorld({ direction: "", lang: "en", seed: "s" });
    return game().st.id as string;
  };
  return { kept, asked, make };
}

test("names made while the player was away show in the world opened again", async () => {
  const s = namer();
  const id = await s.make();
  await leaveWorld();
  await openWorld(id);
  expect(game().wordsPending).toBe(true);
  s.kept[id].words = { ...PLAIN, province: { name: "Fennmark" } };
  s.asked.find((x) => x.act === "world")!.done.open({ words: { ...PLAIN, province: { name: "older" } } });
  s.kept[id].world = { name: "told" };
  s.asked.find((x) => x.act === "realm")!.done.open({ world: { name: "older" }, left: 3 });
  await settle();
  const g = game() as any;
  expect(g.words.province.name).toBe("Fennmark"); // what the plugins keep, not the answer
  expect(g.world.name).toBe("told");
  expect(g.wordsPending).toBe(false);
  expect(s.asked.filter((x) => x.act === "realm").map((x) => !!x.body.batch)).toEqual([false, true]); // the rest is still named, once
});

test("names of one world never land in another, nor in a new world under a freed id", async () => {
  const s = namer();
  const id = await s.make();
  const late = [...s.asked];
  await deleteWorld(id);
  delete s.kept[id];
  expect(await s.make()).toBe(id);
  for (const x of late) x.done.open({ words: { ...PLAIN, province: { name: "gone" } }, world: { name: "gone" }, left: 2 });
  await settle();
  const g = game() as any;
  expect(g.words.province).toBeNull();
  expect(g.world.name).toBe("plain");
  expect(g.wordsPending).toBe(true); // its own names are still on their way
  expect(s.asked.length).toBe(4);
});

// The talk route may carry a job the giver asks for. The page sends the villages land allows; the model's job is
// kept only against the closed lists, and no number of the model's reaches it.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

function fakeHost() {
  const files = new Map<string, string>();
  files.set("talk-presets.json", JSON.stringify({ active: "classic" })); // these tests read the Classic layout
  return {
    files,
    asked: [] as any[],
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
function call(host: any, method: string, path: string, body?: any, answer?: (req: any) => any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
function setup() {
  const host = fakeHost();
  const r = call(host, "POST", "/land/saves", { seed: "talk-job-voice" });
  const st = r.json.state;
  const master = st.people.find((x: any) => x.role === "guildmaster");
  const places = st.places.filter((p: any) => p.kind === "village").slice(0, 3);
  for (const p of places) p.found = true;
  host.files.set("saves/w1/state.json", JSON.stringify(st));
  return { host, st, master, places };
}
const answer = (job: any, reply = "Aye, I have need of someone.") => () => ({ text: JSON.stringify({ reply, options: ["a", "b", "c"], tone: "none", job }), model: "fake" });
const good = (placeId: string) => ({ title: "Ore before the frost", trouble: "The passes close soon and the forges need ore.", truth: "The ore lies in the old shaft, guarded by a hermit.", task: "fetch", place: placeId });

describe("the talk route and a job", () => {
  test("an offer puts the villages and the rules for the ask into the prompt; no offer leaves them out", () => {
    const { host, master, places } = setup();
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Any work?", seek: true, job: { places: places.map((p: any) => p.id) } }, answer(null));
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain(`${places[0].id} (`);
    expect(p).toContain("fetch, deliver, find, guard, settle, investigate");
    expect(p).toContain('"job": null');
    expect(p).toContain("Name no sum");
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Any work?" }, answer(null));
    const q = host.asked.at(-1).messages[1].content;
    expect(q).not.toContain("fetch, deliver");
    expect(q).not.toContain('"job"');
  });
  test("a job that passes the closed lists comes back; the model's own extras do not", () => {
    const { host, master, places } = setup();
    const r = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Any work?", seek: true, job: { places: places.map((p: any) => p.id) } }, answer({ ...good(places[1].id), reward: 5000, due: 3, size: "matter" }));
    expect(r.json.reply).toBeTruthy();
    expect(r.json.job).toEqual(good(places[1].id));
  });
  test("a village by its name is read; a village not offered, an unknown task or a missing text drop the job but not the reply", () => {
    const { host, master, places, st } = setup();
    const body = { person: master.id, text: "Any work?", seek: true, job: { places: [places[0].id, places[1].id] } };
    const words = { v: 1, places: { [places[0].id]: { name: "Highwall" } }, people: {}, province: null, band: null };
    host.files.set("saves/w1/words.json", JSON.stringify(words));
    expect(call(host, "POST", "/voice/w1/talk", body, answer({ ...good("highwall") })).json.job.place).toBe(places[0].id);
    for (const bad of [{ ...good(places[2].id) }, { ...good(places[0].id), task: "conquer" }, { ...good(places[0].id), truth: "" }, { ...good("nowhere") }, "a job", 5]) {
      const r = call(host, "POST", "/voice/w1/talk", body, answer(bad));
      expect(r.json.reply).toBeTruthy();
      expect(r.json.job).toBeUndefined();
    }
    // the page's list is checked against the world: a place that is not a village, or not found, is not offered
    const other = st.places.find((p: any) => p.kind !== "village");
    const none = call(host, "POST", "/voice/w1/talk", { ...body, seek: true, job: { places: [other.id, "nowhere"] } }, answer(good(places[0].id)));
    expect(none.json.job).toBeUndefined();
    expect(host.asked.at(-1).messages[1].content).not.toContain('"job"');
  });
  test("a job the model offers where none was invited is ignored", () => {
    const { host, master, places } = setup();
    const r = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Any work?" }, answer(good(places[0].id)));
    expect(r.json.reply).toBeTruthy();
    expect(r.json.job).toBeUndefined();
  });
  test("a giver whose job is open is told so and offered no new one", () => {
    const { host, master, places, st } = setup();
    st.job = { id: "j9", giver: master.id, place: places[0].id, task: "fetch", size: "adventure", title: "Ore before the frost", trouble: "t", truth: "u", reward: 8, t: 0, due: 1e6 };
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    const r = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "About that ore", seek: true, job: { places: [places[0].id] } }, answer(good(places[0].id)));
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain("Do not ask for another job");
    expect(p).toContain("Ore before the frost");
    expect(p).not.toContain('"job"');
    expect(r.json.job).toBeUndefined();
  });
  test("the prompt with an offer stays in the talk budget, and the context setting widens it", () => {
    const { host, master, places } = setup();
    const history = Array.from({ length: 6 }, (_, i) => ({ who: i % 2 ? "them" : "me", text: "x".repeat(280) }));
    const body = { person: master.id, text: "Any work?", history, seek: true, job: { places: places.map((p: any) => p.id) } };
    call(host, "POST", "/voice/w1/talk", body, answer(null));
    const a = host.asked.at(-1).messages[1].content.length;
    expect(a).toBeLessThanOrEqual(V.BUDGET.talk + 80);
    call(host, "PUT", "/voice/models", { tune: { context: 4 } });
    call(host, "POST", "/voice/w1/talk", body, answer(null));
    const b = host.asked.at(-1).messages[1].content.length;
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThanOrEqual(V.BUDGET.talk * 4 + 80);
  });
  test("an ordinary talk asks for no job, steers to no trouble, and drops any job the model sends", () => {
    const { host, master, places } = setup();
    const r = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Tell me of your home town", job: { places: places.map((p: any) => p.id) } }, answer(good(places[0].id)));
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain("ordinary talk");
    expect(p).not.toContain("fetch, deliver");
    expect(p).not.toContain('"job"');
    expect(r.json.reply).toBeTruthy();
    expect(r.json.job).toBeUndefined();
  });
  test("looking for work before a job may be asked: the person is told to wait; with little time left they show it", () => {
    const { host, master } = setup();
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Any trouble?", seek: true }, answer(null));
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain("Name no new errand in this reply");
    expect(p).not.toContain("ordinary talk");
    expect(p).not.toContain("time left today");
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "And then?", patience: "low" }, answer(null));
    expect(host.asked.at(-1).messages[1].content).toContain("little time left for this talk");
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Well?", patience: "last" }, answer(null));
    expect(host.asked.at(-1).messages[1].content).toContain("take your leave");
  });
  test("the reply is asked as first-person roleplay prose, and the speaker is told their sex", () => {
    const { host, master, st } = setup();
    for (const sex of ["f", "m", undefined]) {
      const pe = st.people.find((x: any) => x.id === master.id);
      pe.sex = sex;
      host.files.set("saves/w1/state.json", JSON.stringify(st));
      call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Good day" }, answer(null));
      const p = host.asked.at(-1).messages[1].content;
      expect(p).toContain("roleplay prose");
      expect(p).toContain("first person");
      expect(p).not.toContain("no stage directions");
      expect(p).toContain(sex === "f" ? "You are a woman." : sex === "m" ? "You are a man." : "Your sex is unknown");
    }
  });
});

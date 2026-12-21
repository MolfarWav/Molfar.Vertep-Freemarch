// Second slice: a layered job's quest done goes back to the giver, who pays at the hand-in with a reward
// code offers; a fail pays nothing, a dark ending or a missed day breaks the promise; a job's item is a real catalogue
// item that cannot be sold or thrown away while the job is open. The voice words the hand-in and picks the reward.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import * as M from "../plugins/memory/plugin.js";

const clone = (x: any) => JSON.parse(JSON.stringify(x));
function world(seed = "handin-1") {
  const w: any = L.newWorld({ seed });
  const st = w.state;
  for (const p of st.places) p.found = true;
  st.guild.board = []; st.guild.nextPostDay = 1e6;
  const town = L.placeById(st, st.guild.place);
  st.party.at = [town.x, town.y];
  const master = st.people.find((x: any) => x.role === "guildmaster");
  for (const k of ["trust", "respect", "affection"]) master.bond[k] = 20;
  return { ...w, st, master, town };
}
// a layered job of `task`, its quest begun in its village (`design` names the thing to bring)
function begun(task = "find", seed?: string, design: any = { layers: [], final: {}, bring: "spear" }) {
  const w = world(seed);
  const place = L.jobPlaces(w.st, w.master.id)[0];
  const o = { title: "Grandfather's spear", trouble: "My grandfather's spear went missing while I was away.", truth: "The neighbour's boy took it and lost it.", task, place: place.id };
  expect(L.takeJob(w.st, w.master.id, o, false, "layered").ok).toBe(true);
  expect(L.setJobDesign(w.st, w.st.job.id, design).ok).toBe(true);
  w.st.party.at = [place.x, place.y];
  expect(L.startJob(w.st).ok).toBe(true);
  expect(L.resolve(w.st, w.grid, "accept", { frame: "gen", size: w.st.job.size }).ok).toBe(true);
  return { ...w, place, job: w.st.job };
}
const home = (w: any) => w.st.party.at = [w.town.x, w.town.y];
const bag = (st: any) => st.party.kit.bag;

describe("a layered job done goes back to the giver", () => {
  test("won: no pay yet, the thing to find in the bag, tagged, and the village does not ask again", () => {
    const w = begun();
    const purse = w.st.party.purse;
    const out: any = L.settleQuest(w.st, w.grid, {}, { finish: "win" });
    expect(out.ok).toBe(true);
    expect(out.result.jobPaid).toBe(0);
    expect(out.result.jobBack).toBe(true);
    expect(w.st.party.purse).toBe(purse);
    expect(w.st.job).toMatchObject({ stage: "back", ending: "win", bring: "spear" });
    const it = bag(w.st).find((x: any) => x.id === w.st.job.item);
    expect(it).toMatchObject({ base: "spear", quest: w.st.job.id, known: true });
    expect(out.events.some((e: any) => e.k === "jobback")).toBe(true);
    expect(L.startJob(w.st).error).toBe("done");
  });
  test("the job's item cannot be thrown away; it survives the page's snapshot, even over a full bag", () => {
    const w = begun();
    L.settleQuest(w.st, w.grid, {}, { finish: "win" });
    const id = w.st.job.item;
    expect(L.discardItem(w.st, id).error).toBe("quest_item");
    const raw = clone(w.st);
    while (raw.party.kit.bag.length < L.RULES.items.bagMax + 1) raw.party.kit.bag.push({ id: `x${raw.party.kit.bag.length}`, base: "wool", q: 1, known: true });
    const back: any = L.mergeSnapshot(w.st, raw, w.grid);
    expect(back.party.kit.bag.find((x: any) => x.id === id)).toMatchObject({ quest: w.st.job.id });
    expect(back.job).toMatchObject({ stage: "back", ending: "win", item: id, bring: "spear" });
  });
  test("a design's thing that is not in the catalogue gives way to code's pick", () => {
    const w = begun("find", "handin-odd", { layers: [], final: {}, bring: "dragon" });
    L.settleQuest(w.st, w.grid, {}, { finish: "part" });
    const it = bag(w.st).find((x: any) => x.id === w.st.job.item);
    expect(L.jobBringList()).toContain(it.base);
    expect(w.st.job.ending).toBe("part");
  });
  test("a delivery's goods are given when it is taken and handed over when it is done", () => {
    const w = begun("deliver", "handin-deliver");
    const goods = w.st.job.item;
    expect(L.ITEMS[bag(w.st).find((x: any) => x.id === goods).base].slot).toBe("goods");
    L.settleQuest(w.st, w.grid, {}, { finish: "win" });
    expect(bag(w.st).some((x: any) => x.id === goods)).toBe(false);
    expect(w.st.job.item).toBeUndefined();
    expect(w.st.job.stage).toBe("back");
  });
});

describe("the hand-in", () => {
  test("only to the giver, in the giver's place; the offer has the coins first and every reward with its coins", () => {
    const w = begun();
    L.settleQuest(w.st, w.grid, {}, { finish: "win" });
    expect(L.handInOffer(w.st, w.master.id)).toBeNull(); // still in the job's village
    home(w);
    const offer: any = L.handInOffer(w.st, w.master.id);
    expect(offer).toMatchObject({ ending: "win", item: "spear" });
    expect(offer.rewards[0]).toEqual({ id: "coins", coins: w.st.job.reward });
    for (const r of offer.rewards.slice(1)) expect(r.coins).toBe(Math.ceil(w.st.job.reward * L.RULES.payCoinFraction));
    expect(L.handInOffer(w.st, "nobody")).toBeNull();
  });
  test("the giver's pick is paid, the item goes, the promise counts as kept; an unknown pick is the coins", () => {
    const w = begun();
    L.settleQuest(w.st, w.grid, {}, { finish: "win" });
    home(w);
    const reward = w.st.job.reward, purse = w.st.party.purse, item = w.st.job.item, trust = w.master.bond.trust;
    const r: any = L.handInJob(w.st, w.master.id, "item");
    expect(r).toMatchObject({ ok: true, reward: "item", coins: Math.ceil(reward * L.RULES.payCoinFraction) });
    expect(w.st.party.purse).toBe(purse + r.coins);
    expect(bag(w.st).some((x: any) => x.id === item)).toBe(false);
    expect(r.events.some((e: any) => e.k === "itemgot")).toBe(true);
    expect(r.events.some((e: any) => e.k === "jobdone" && e.b === "item")).toBe(true);
    expect(w.st.job).toBeNull();
    expect(w.master.bond.trust).toBeGreaterThanOrEqual(trust);

    const v = begun("find", "handin-2");
    L.settleQuest(v.st, v.grid, {}, { finish: "part" });
    home(v);
    const full = Math.round(v.st.job.reward * L.RULES.job.part);
    expect(L.handInJob(v.st, v.master.id, "gold bars")).toMatchObject({ ok: true, reward: "coins", coins: full });
  });
});

describe("what breaks the promise", () => {
  test("a fail or a refusal pays nothing and closes the job (an assembled job's fail too)", () => {
    for (const finish of ["fail", "refused"]) {
      const w = begun("deliver", `handin-${finish}`);
      const goods = w.st.job.item, purse = w.st.party.purse;
      const out: any = L.settleQuest(w.st, w.grid, {}, { finish });
      expect(out.result.jobPaid).toBe(0);
      expect(w.st.job).toBeNull();
      expect(w.st.party.purse).toBe(purse);
      expect(bag(w.st).some((x: any) => x.id === goods)).toBe(false);
      expect(out.events.some((e: any) => e.k === "joblost")).toBe(true);
    }
  });
  test("dark: the party keeps the goods, untagged, and the giver's trust falls", () => {
    const w = begun("deliver", "handin-dark");
    const goods = w.st.job.item, trust = w.master.bond.trust;
    const out: any = L.settleQuest(w.st, w.grid, {}, { finish: "dark" });
    expect(w.st.job).toBeNull();
    const it = bag(w.st).find((x: any) => x.id === goods);
    expect(it).toBeTruthy();
    expect(it.quest).toBeUndefined();
    expect(w.master.bond.trust).toBeLessThan(trust);
    expect(out.events.some((e: any) => e.k === "jobbetrayed")).toBe(true);
  });
  test("a job done but not handed in by its day breaks the promise harder; the item stays, untagged", () => {
    const late = begun("find", "handin-late");
    L.settleQuest(late.st, late.grid, {}, { finish: "win" });
    const item = late.st.job.item;
    const early = begun("find", "handin-late");
    const t0 = early.master.bond.trust, t1 = late.master.bond.trust;
    for (const w of [late, early]) {
      w.st.pause = null;
      w.st.clock.t = Math.ceil((w.st.job.due + 1) / 1440) * 1440 - L.RULES.substep;
      w.st.party.path = []; w.st.party.dest = null;
      L.advance(w.st, w.grid, L.RULES.substep * 2);
      expect(w.st.job).toBeNull();
      expect(w.st.log.some((e: any) => e.k === "jobexpired")).toBe(true);
    }
    expect(t1 - late.master.bond.trust).toBeGreaterThan(t0 - early.master.bond.trust);
    expect(bag(late.st).find((x: any) => x.id === item).quest).toBeUndefined();
  });
  test("the giver remembers: each end of a job is a deed with the giver in it", () => {
    const w = begun("find", "handin-mem");
    for (const k of ["jobdone", "joblost", "jobexpired", "jobbetrayed", "jobdropped"]) {
      const d: any = M.deedOf(w.st, {}, { t: 10, k, a: w.master.id });
      expect(d.who).toContain(w.master.id);
      expect(d.text).not.toContain("undefined");
    }
  });
});

describe("the voice at the hand-in", () => {
  test("the talk prompt asks the giver to pay with one of the offered rewards; the pick is kept only when offered", () => {
    const w = begun();
    L.settleQuest(w.st, w.grid, {}, { finish: "win" });
    home(w);
    const offer: any = L.handInOffer(w.st, w.master.id);
    expect(V.handInOf(w.st, offer)).toMatchObject({ ending: "win", item: "spear" });
    expect(V.handInOf(w.st, { rewards: [{ id: "castle", coins: 5 }] })).toBeNull();
    const files = new Map<string, string>([["saves/w1/state.json", JSON.stringify(w.st)], ["saves/w1/grid.json", JSON.stringify(w.grid)], ["talk-presets.json", JSON.stringify({ active: "classic" })]]); // the Classic layout
    const host: any = {
      fs: { read: (p: string) => { if (!files.has(p)) throw new Error("missing"); return files.get(p); }, write: (p: string, v: string) => void files.set(p, v), remove: () => {} },
      llm: { results: {}, pending: null as any, request(key: string, req: any) { this.pending = { key, req }; } },
    };
    const body = { person: w.master.id, text: "We found it.", history: [], handin: offer };
    let req: any = { method: "POST", path: "/voice/w1/talk", body, query: {} };
    const out: any = V.handleRoute(req, host);
    expect(out?.__llmPending).toBe(true);
    const prompt = host.llm.pending.req.messages[1].content;
    expect(prompt).toContain('Fill "reward" with its id');
    for (const r of offer.rewards) expect(prompt).toContain(r.id);
    host.llm.results = { [host.llm.pending.key]: { text: JSON.stringify({ reply: "Thank you. Take this.", options: [], tone: "warm", land: "well", reward: "item" }) } };
    const done: any = V.handleRoute({ ...req, stash: out.stash }, host);
    expect(done.json.reward).toBe("item");
  });
});

// The live play: back with a townsman's errand, the talk offered their own help quest ("Start
// quest") and no way to hand the errand in. While their errand is open the help waits; once it is back it waits for the
// hand-in, which closes the errand and frees the help again.
describe("a townsman's errand and their help quest", () => {
  function folkJob() {
    const w: any = L.newWorld({ seed: "handin-folk", lang: "en" });
    const st = w.state;
    for (const p of st.places) p.found = true;
    st.guild.board = []; st.guild.nextPostDay = 1e6;
    const town = L.placeById(st, st.guild.place);
    st.party.at = [town.x, town.y];
    const r: any = L.meetFolk(st, town.id, "market:3", "smith");
    const p = L.personById(st, r.id);
    for (const k of ["trust", "respect", "affection"]) p.bond[k] = 20;
    expect(L.helpBlock(st, p.id)).toBeNull();
    const place = L.jobPlaces(st, p.id)[0];
    const o = { title: "The lost hammer", trouble: "My hammer went missing at the fair.", truth: "A pedlar took it by mistake.", task: "find", place: place.id };
    expect(L.takeJob(st, p.id, o, false, "layered").ok).toBe(true);
    return { st, grid: w.grid, p, town, place };
  }
  test("the help waits while their errand is on hand, and waits for the hand-in once it is done", () => {
    const { st, grid, p, town, place } = folkJob();
    expect(L.helpBlock(st, p.id)).toBe("errand");
    expect(L.offerHelp(st, p.id).ok).toBe(false);
    L.setJobDesign(st, st.job.id, { layers: [], final: {}, bring: "spear" });
    st.party.at = [place.x, place.y];
    expect(L.startJob(st).ok).toBe(true);
    L.resolve(st, grid, "accept", { frame: "gen", size: st.job.size });
    L.settleQuest(st, grid, {}, { finish: "win" });
    st.party.at = [town.x, town.y];
    expect(L.helpBlock(st, p.id)).toBe("handin");
    expect(L.handInOffer(st, p.id)).not.toBeNull();
    expect(L.handInJob(st, p.id, "coins").ok).toBe(true);
    expect(st.job).toBeNull();
    expect(["errand", "handin"]).not.toContain(L.helpBlock(st, p.id));
  });
  // The live play again: the errand handed in, the talk at once offered the help quest of the same
  // trouble ("The missing dog" after "The Missing Hound"). The errand was that trouble: it is over with the errand.
  test("a handed-in errand closes their trouble: a new one, asked about after a while, and a help done", () => {
    const { st, grid, p, town, place } = folkJob();
    const before = p.folk.premise.id, helps = p.folk.helps;
    L.setJobDesign(st, st.job.id, { layers: [], final: {}, bring: "spear" });
    st.party.at = [place.x, place.y];
    expect(L.startJob(st).ok).toBe(true);
    L.resolve(st, grid, "accept", { frame: "gen", size: st.job.size });
    L.settleQuest(st, grid, {}, { finish: "win" });
    st.party.at = [town.x, town.y];
    expect(L.handInJob(st, p.id, "coins").ok).toBe(true);
    expect(p.folk.premise.id).not.toBe(before);
    expect(p.folk.helps).toBe(helps + 1);
    expect(L.helpBlock(st, p.id)).toBe("later");
    expect(L.offerHelp(st, p.id).ok).toBe(false);
    st.clock.t += L.RULES.folk.helpEvery;
    st.helpAt = null;
    expect(L.helpBlock(st, p.id)).toBeNull();
  });
  test("a dropped errand closes their trouble too, with no help counted", () => {
    const { st, p } = folkJob();
    const before = p.folk.premise.id, helps = p.folk.helps;
    expect(L.dropJob(st).ok).toBe(true);
    expect(st.job).toBeNull();
    expect(p.folk.premise.id).not.toBe(before);
    expect(p.folk.helps).toBe(helps);
    expect(L.helpBlock(st, p.id)).toBe("later");
  });
});

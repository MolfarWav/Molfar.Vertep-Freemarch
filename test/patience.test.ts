// A settled person talks a day's worth of lines, more with a good acquaintance; and a player
// looking for work gets the person's own trouble as an errand when the model names none.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

function world() {
  const { state: st, grid } = L.newWorld({ seed: "patience" });
  const master = st.people.find((x: any) => x.role === "guildmaster");
  return { st, grid, master };
}

describe("patience", () => {
  test("lines run out in a day and come back the next", () => {
    const { st, master } = world();
    const max = L.patienceMax(st, master.id)!;
    expect(max).toBeGreaterThanOrEqual(L.RULES.patience.min);
    for (let i = 0; i < max; i++) L.spendPatience(st, master.id);
    expect(L.patienceLeft(st, master.id)).toBe(0);
    st.clock.t += 1440;
    expect(L.patienceLeft(st, master.id)).toBe(max);
  });
  test("a good standing gives more lines, a bad one fewer, never under the floor", () => {
    const { st, master } = world();
    const base = L.patienceMax(st, master.id)!;
    for (const k of ["trust", "respect", "affection"]) master.bond[k] = 60;
    expect(L.patienceMax(st, master.id)).toBeGreaterThan(base);
    for (const k of ["trust", "respect", "affection"]) master.bond[k] = -100;
    expect(L.patienceMax(st, master.id)).toBe(L.RULES.patience.min);
  });
  test("a line that lands well gives one back, up to the day's share", () => {
    const { st, master } = world();
    const max = L.patienceMax(st, master.id)!;
    for (let i = 0; i < max; i++) L.spendPatience(st, master.id);
    expect(L.refundPatience(st, master.id, "flat")).toBe(0);
    for (let i = 0; i < max; i++) L.refundPatience(st, master.id, "well");
    expect(L.patienceLeft(st, master.id)).toBe(Math.floor(max * L.RULES.patience.refundShare));
  });
  test("nobody outside a place's people is held to it", () => {
    const { st } = world();
    expect(L.patienceLeft(st, "nobody")).toBeNull();
    expect(L.spendPatience(st, "nobody")).toBeNull();
  });
  test("a snapshot keeps today's count and drops an old one", () => {
    const { st, grid, master } = world();
    L.spendPatience(st, master.id);
    const loaded = L.mergeSnapshot(structuredClone(st), structuredClone(st), grid);
    expect((loaded.state || loaded).patience[master.id].used).toBe(1);
  });
});

describe("a companion's patience", () => {
  test("15 lines, then none until half a day after the first; standing does not change it", () => {
    const { st } = world();
    const mate = st.party.mates[0];
    expect(mate).toBeTruthy();
    const P = L.RULES.patience.mate;
    expect(P.lines).toBe(15);
    expect(P.recover).toBe(720);
    for (const k of ["trust", "respect", "affection"]) L.personById(st, mate.id).bond[k] = 60;
    expect(L.patienceMax(st, mate.id)).toBe(15);
    for (let i = 0; i < 15; i++) L.spendPatience(st, mate.id);
    expect(L.patienceLeft(st, mate.id)).toBe(0);
    st.clock.t += P.recover - 1;
    expect(L.patienceLeft(st, mate.id)).toBe(0);
    st.clock.t += 1;
    expect(L.patienceLeft(st, mate.id)).toBe(15);
  });
  test("the window survives a snapshot while it lasts and is dropped after", () => {
    const { st, grid } = world();
    const mate = st.party.mates[0];
    for (let i = 0; i < 3; i++) L.spendPatience(st, mate.id);
    const kept = L.mergeSnapshot(structuredClone(st), structuredClone(st), grid);
    expect(L.patienceLeft((kept.state || kept), mate.id)).toBe(12);
    const late = structuredClone(st);
    late.clock.t += L.RULES.patience.mate.recover;
    const gone = L.mergeSnapshot(structuredClone(late), structuredClone(late), grid);
    expect((gone.state || gone).patience[mate.id]).toBeUndefined();
  });
});

describe("the errand code asks for", () => {
  test("a townsman's own trouble, to a village offered; nothing for someone with no trouble", () => {
    const { st, grid, master } = world();
    for (const p of st.places) p.found = true;
    const town = L.placeById(st, st.guild.place);
    st.party.at = [town.x, town.y];
    const id = L.meetFolk(st, town.id, "market:3", "smith").id;
    const man = L.personById(st, id);
    for (const k of ["trust", "respect", "affection"]) man.bond[k] = 20;
    const offer = L.jobOffer(st, id, L.RULES.talk.vibe.jobFrom, L.RULES.talk.vibe.jobAfter)!;
    const job = L.troubleJob(st, id, offer)!;
    expect(job.trouble).toBe(man.folk.premise.trouble);
    expect(job.place).toBe(offer.places[0]);
    expect(L.takeJob(st, id, job, false, "layered").ok).toBe(true);
    for (const k of ["trust", "respect", "affection"]) master.bond[k] = 20;
    st.job = null;
    expect(L.troubleJob(st, master.id, offer)).toBeNull();
  });
  test("only those who may give errands show the toggle", () => {
    const { st, master } = world();
    expect(L.givesJobs(master)).toBe(true);
    expect(L.givesJobs({ role: "traveller" })).toBe(false);
  });
});

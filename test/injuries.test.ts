// Injuries (CHARACTER-SHEET section 4,  step 6) and the four perks that lean on them: Steady hands, Surgeon,
// Pull them back and Cover the fallen.
import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const I = L.RULES.injury;

function world(seed = "wounds") {
  const w = L.newWorld({ seed });
  w.state.band.cooldown = 1e7;
  const m = w.state.party.mates[0];
  const rec = (w.state.fighters || []).concat(w.state.people || []).find((x: any) => x.id === m.id);
  rec.fighter.sheet = rec.fighter.sheet || L.newSheet("hunter", { attrs: false });
  return { ...w, m, rec };
}
const wound = (sev: string, attr = "mig", extra: any = {}) => ({ id: `w${Math.floor(Math.random() * 1e6)}`, sev, attr, n: I.loss[sev], left: sev === "grave" ? null : I.days[sev], care: 0, treated: false, scar: false, ...extra });

test("land and battle count what injuries take off the same way", () => {
  const sheet: any = L.newSheet("sellsword", { attrs: false });
  sheet.injuries = [wound("serious", "agi"), wound("light", "agi"), wound("grave", "end")];
  sheet.scars = [{ attr: "wil" }];
  expect(B.woundLoss(sheet)).toEqual(L.woundLoss(sheet));
  expect(L.woundLoss(sheet)).toEqual({ agi: 3, end: 2, wil: 1 });
  // the stored attribute stays; checks read what is left, never below the least
  expect(L.attrOf(sheet, "agi")).toBe(3);
  expect(L.attrNow(sheet, "agi")).toBe(1);
  expect(L.checkMod(sheet, "stealth")).toBe(L.checkMod(L.newSheet("sellsword", { attrs: false }), "stealth") - 1);
});

test("an injured figure is weaker on the grid", () => {
  const sheet: any = L.newSheet("sellsword", { attrs: false });
  sheet.attrs.end = 6;
  const make = () => B.createBattle({ seed: "w", foe: { kind: "band", size: 6, strength: 6 }, party: { mod: 1, sheet }, deploy: false });
  const whole = B.unitById(make(), "hero").pool;
  sheet.injuries = [wound("serious", "end")];
  expect(B.unitById(make(), "hero").pool).toBeLessThan(whole);
});

test("whoever falls rolls an injury; Endurance and cover make it lighter", () => {
  const base = world().state;
  const sevs = (end: number, lighter: number) => {
    const out: Record<string, number> = { light: 0, serious: 0, grave: 0 };
    for (let n = 0; n < 300; n++) {
      const state = clone(base);
      state.party.sheet.attrs.end = end;
      state.rngN = n;
      const [hurt] = L.woundFallen(state, [], [{ who: "hero", lighter }]);
      out[hurt.sev] += 1;
      const x = state.party.sheet.injuries[0];
      expect(x.n).toBe(I.loss[x.sev]);
      expect(x.left).toBe(x.sev === "grave" ? null : I.days[x.sev]);
    }
    return out;
  };
  const plain = sevs(3, 0), tough = sevs(9, 0), covered = sevs(3, 1);
  expect(plain.grave).toBeGreaterThan(0);
  expect(tough.grave).toBeLessThan(plain.grave);
  expect(tough.light).toBeGreaterThan(plain.light);
  expect(covered.grave).toBe(0);
  expect(covered.light).toBeGreaterThan(plain.light);
});

test("a companion who falls is injured on their own sheet; the spare step goes to the worst roll", () => {
  const { state, m, rec } = world();
  const events: any[] = [];
  const hurt = L.woundFallen(state, events, [{ who: "hero" }, { who: m.who }]);
  expect(hurt.map((x: any) => x.who)).toEqual(["hero", m.who]);
  expect(rec.fighter.sheet.injuries.length).toBe(1);
  expect(events.filter((e) => e.k === "injured").map((e) => e.a)).toEqual(["hero", m.id]);
  // the same falls with one spare step: the worst is a step lighter, the other the same
  const again = world();
  const spared = L.woundFallen(again.state, [], [{ who: "hero" }, { who: m.who }], 1);
  const step = (s: string) => L.INJURY_SEVS.indexOf(s);
  const worst = hurt.reduce((a: any, x: any) => (step(x.sev) > step(a.sev) ? x : a), hurt[0]);
  if (step(worst.sev) > 0) expect(step(spared.find((x: any) => x.who === worst.who).sev)).toBe(step(worst.sev) - 1);
});

test("time heals a light injury; a grave one waits for a healer", () => {
  const { state } = world();
  state.party.sheet.injuries = [wound("light"), wound("grave", "agi")];
  for (const m of state.party.mates) m.away = 0; // no companion's Healing
  state.party.sheet.skills.healing = { rank: 0, marks: 0 };
  for (let d = 0; d < I.days.light; d++) L.woundsDay(state, []);
  expect(state.party.sheet.injuries.map((x: any) => x.sev)).toEqual(["grave"]);
  for (let d = 0; d < 30; d++) L.woundsDay(state, []);
  expect(state.party.sheet.injuries.map((x: any) => x.sev)).toEqual(["grave"]);
});

function careDays(perks: string[], sev: string) {
  const { state } = world();
  for (const m of state.party.mates) m.away = 0;
  state.party.sheet.skills.healing = { rank: 2, marks: 8 };
  state.party.sheet.perks = perks;
  state.party.sheet.injuries = [wound(sev)];
  let days = 0;
  while (!state.party.sheet.injuries[0].treated && days < 20) { L.woundsDay(state, []); days += 1; }
  return { days, x: state.party.sheet.injuries[0], state };
}
test("a healer treats a grave injury into a serious one, with half its time left", () => {
  const { days, x } = careDays(["field_dressing"], "grave");
  expect(days).toBe(Math.ceil(I.care.grave / (2 * I.careDay)));
  expect(x.sev).toBe("serious");
  expect(x.n).toBe(I.loss.serious);
  expect(x.left).toBeLessThanOrEqual(I.days.serious / 2);
});

test("Steady hands halves the hours an injury needs", () => {
  const plain = careDays(["field_dressing"], "grave"), steady = careDays(["steady_hands"], "grave");
  expect(steady.days).toBeLessThan(plain.days);
  expect(L.hasPerk({ ...L.newSheet("sellsword", { attrs: false }), skills: { healing: { rank: 2, marks: 8 } }, perks: ["steady_hands"] }, "steady_hands")).toBe(true);
});

test("Surgeon makes a serious injury light when it is treated", () => {
  const plain = careDays([], "serious");
  expect(plain.x.sev).toBe("serious");
  const { state } = world();
  for (const m of state.party.mates) m.away = 0;
  state.party.sheet.skills.healing = { rank: 4, marks: 25 };
  state.party.sheet.perks = ["steady_hands", "surgeon"];
  state.party.sheet.injuries = [wound("serious")];
  const events: any[] = [];
  L.woundsDay(state, events);
  // treated light, with half of a light injury's time left: it may close the same day
  expect(events.some((e) => e.k === "treated" && e.b === "light")).toBe(true);
  for (const x of state.party.sheet.injuries) expect(x).toMatchObject({ sev: "light", n: I.loss.light });
});

test("a grave injury with a scar leaves a point off for good", () => {
  const { state } = world();
  state.party.sheet.injuries = [wound("serious", "pre", { scar: true, left: 1, treated: true })];
  const events: any[] = [];
  L.woundsDay(state, events);
  expect(state.party.sheet.injuries).toEqual([]);
  expect(state.party.sheet.scars).toEqual([{ attr: "pre" }]);
  expect(L.attrNow(state.party.sheet, "pre")).toBe(L.attrOf(state.party.sheet, "pre") - 1);
  expect(events.map((e) => e.k)).toContain("scarred");
});

test("a page's sheet keeps its injuries clamped, and an older page keeps the stored ones", () => {
  const sheet: any = L.newSheet("sellsword", { attrs: false });
  sheet.injuries = [{ id: "w1", sev: "serious", attr: "mig", n: 9, left: 99, care: -3, treated: true }, { id: "bad", sev: "light", attr: "mig" }, { id: "w2", sev: "grave", attr: "xx" }];
  const clean: any = L.cleanSheet(sheet);
  expect(clean.injuries).toEqual([{ id: "w1", sev: "serious", attr: "mig", n: I.loss.serious, left: I.days.serious, care: 0, treated: true, scar: false }]);
  expect(L.cleanSheet(L.newSheet("sellsword", { attrs: false }))).not.toHaveProperty("injuries");
});

test("a fight's fallen are injured when the grid battle is settled", () => {
  const { state, grid, m, rec } = world();
  state.pause = { kind: "beasts", family: "wolves", strength: 3, count: 2, t: state.clock.t };
  const out: any = L.resolveBattle(state, grid, { band: "yesbut", hero: 0.6, fled: false, allies: { [m.who]: 0 }, fallen: { [m.who]: { cover: true }, hero: { pulled: true } } }, {});
  expect(out.ok).toBe(true);
  expect(out.result.fight.injuries.map((x: any) => x.who).sort()).toEqual(["hero", m.who].sort());
  expect(state.party.sheet.injuries.length).toBe(1);
  expect(rec.fighter.sheet.injuries.length).toBe(1);
  expect(rec.fighter.sheet.injuries[0].sev).not.toBe("grave"); // covered: a step lighter
  // a won fight with nobody fallen hurts nobody
  const calm = world();
  calm.state.pause = { kind: "beasts", family: "wolves", strength: 3, count: 2, t: calm.state.clock.t };
  L.resolveBattle(calm.state, calm.grid, { band: "full", hero: 1, fled: false }, {});
  expect(calm.state.party.sheet.injuries || []).toEqual([]);
});

test("the one-roll fight injures a downed hero", () => {
  const { state, grid } = world();
  state.pause = { kind: "beasts", family: "wolves", strength: 12, count: 3, t: state.clock.t };
  state.party.hp = 1;
  state.party.sheet.attrs.mig = state.party.sheet.attrs.agi = -80;
  const out: any = L.resolve(state, grid, "fight", {});
  expect(out.result.fight.downed).toBe(true);
  expect(state.party.sheet.injuries.length).toBe(1);
});

// ---------- the grid ----------
function field() {
  const b: any = B.createBattle({ seed: "pull", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [{ who: "a", type: "line" }, { who: "b", type: "mage" }] }, deploy: false });
  b.blockers = {}; b.mud = []; b.holy = [];
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  const hero = B.unitById(b, "hero"), shield = B.unitById(b, "ally1"), mage = B.unitById(b, "ally2"), foe = B.unitById(b, "foe1");
  Object.assign(hero, { gone: null, c: 3, r: 3 });
  Object.assign(shield, { gone: null, c: 2, r: 3 });
  Object.assign(mage, { gone: null, c: 1, r: 2 });
  Object.assign(foe, { gone: null, c: 4, r: 3 });
  b.order = ["foe1", "hero", "ally1", "ally2"]; b.turn = 0; b.phase = "fight"; b.round = 1;
  return { b, hero, shield, mage, foe };
}
function fell(b: any, id: string) {
  const u = B.unitById(b, id);
  for (let n = 0; n < 50 && !u.gone; n++) { u.pool = 1; b.rngN = n; b.turn = 0; B.act(b, { k: "strike", target: id }); }
  expect(u.gone).toBe("fell");
}

test("Cover the fallen: a shield beside the hero when they fall makes the injury a step lighter", () => {
  const plain = field();
  fell(plain.b, "hero");
  expect(B.outcomeOf(plain.b).fallen).toEqual({ hero: {} });
  const { b, shield } = field();
  shield.perks = ["cover_the_fallen"];
  fell(b, "hero");
  expect(B.outcomeOf(b).fallen).toEqual({ hero: { cover: true } });
  expect(B.LONE_PERKS).not.toContain("unbreakable"); // the shield's rank 4 is a pick between two now
});

test("Pull them back stands a fallen ally up beside the healer, and the fall still counts", () => {
  const { b, mage } = field();
  mage.skills = { pull_them_back: 1 };
  expect(B.skillTargets(b, mage, "pull_them_back")).toEqual([]); // nobody has fallen
  fell(b, "hero");
  b.order = ["ally2", "foe1", "hero", "ally1"]; b.turn = 0;
  expect(B.skillTargets(b, mage, "pull_them_back")).toBeNull();
  const r = B.act(b, { k: "skill", id: "pull_them_back" });
  expect(r.ok).toBe(true);
  const hero = B.unitById(b, "hero");
  expect(hero.gone).toBeNull();
  expect(B.dist(hero, mage)).toBe(1);
  expect(hero.pool).toBeGreaterThan(0);
  expect(hero.pool).toBeLessThan(hero.per);
  expect(r.events.some((e: any) => e.k === "pulled" && e.id === "hero")).toBe(true);
  expect(mage.skills.pull_them_back).toBe(0);
  const out = B.outcomeOf(b);
  expect(out.fallen).toEqual({ hero: { pulled: true } });
  expect(out.hero).toBeGreaterThan(0);
});

test("a companion the game steers uses Pull them back on a fallen friend", () => {
  const { b, mage } = field();
  mage.skills = { pull_them_back: 1 };
  Object.assign(B.unitById(b, "ally1"), { gone: "fell", fell: true });
  b.order = ["ally2", "foe1", "hero", "ally1"]; b.turn = 0;
  const plan: any = B.planTurn(b);
  expect(plan.action).toMatchObject({ k: "skill", id: "pull_them_back" });
});

test("the quick fight and the grid list the same injury perks and actives", () => {
  expect(L.QUICK_BATTLE_PERKS.cover_the_fallen).toEqual(B.BATTLE_PERKS.cover_the_fallen);
  expect(L.QUICK_BATTLE_ACTIVES.pull_them_back).toEqual({ skill: B.BATTLE_ACTIVES.pull_them_back.skill, rank: B.BATTLE_ACTIVES.pull_them_back.rank, types: B.BATTLE_ACTIVES.pull_them_back.types });
  for (const id of ["cover_the_fallen", "pull_them_back", "steady_hands", "surgeon"]) expect(L.PERKS.find((p: any) => p.id === id).ready).toBe(true);
});

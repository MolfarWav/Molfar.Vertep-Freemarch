// The talk's vibe: one talk's mood, opened at the standing and moved by closed words only, weighed by the
// person's temperament. It shifts the persuade check, gates the job a giver may offer, and at its bottom the person
// ends the talk.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const V = L.RULES.talk.vibe;
function town(seed = "vibe-1") {
  const w = L.newWorld({ seed, lang: "en" });
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const r = L.meetFolk(st, place.id, "market:3", "smith");
  return { st, id: r.id as string, p: L.personById(st, r.id) };
}
function guild(seed = "vibe-job-1") {
  const w: any = L.newWorld({ seed });
  const st = w.state;
  for (const p of st.places) p.found = true;
  st.guild.board = []; st.guild.nextPostDay = 1e6;
  const town = L.placeById(st, st.guild.place);
  st.party.at = [town.x, town.y];
  const master = st.people.find((x: any) => x.role === "guildmaster");
  for (const k of ["trust", "respect", "affection"]) master.bond[k] = 20;
  return { st, master };
}

const soul = (spectra: Record<string, number> = {}, traits: Record<string, number> = {}, cues: any[] = []) => ({ spectra, traits, triggers: [], values: cues });

describe("the vibe scale", () => {
  test("-5..5, read in whole levels and words, the same both ways", () => {
    expect([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map(L.vibeWord)).toEqual(["offended", "cold", "cold", "cool", "cool", "neutral", "warm", "warm", "fond", "fond", "charmed"]);
    expect([V.min, V.max]).toEqual([-5, 5]);
    expect(L.vibeOf(9)).toBe(V.max);
    expect(L.vibeOf(-9)).toBe(V.min);
    expect(L.vibeOf("x")).toBe(0);
    expect(L.vibeOf(1.25)).toBe(1.25);
    expect([L.vibeLevel(0.4), L.vibeLevel(0.5), L.vibeLevel(-0.5), L.vibeLevel(-0.4)]).toEqual([0, 1, -1, 0]);
    expect(L.vibeEnds(-4.5)).toBe(true);
    expect(L.vibeEnds(-4.4)).toBe(false);
    expect(Object.keys(V.mod).sort()).toEqual(["charmed", "cold", "cool", "fond", "neutral", "offended", "warm"]);
  });
  test("one line moves it by a fraction, never a whole step for a plain kind word", () => {
    expect(L.vibeStep(0, { tone: "warm" })).toBe(V.tone.warm);
    expect(L.vibeStep(0, { tone: "honest" })).toBe(V.tone.honest);
    expect(L.vibeStep(0, { tone: "rude" })).toBe(V.tone.rude);
    for (const t of ["warm", "honest", "interest"]) expect(Math.abs(L.vibeStep(0, { tone: t }))).toBeLessThan(1);
    expect(L.vibeStep(0, { topic: "work" })).toBe(V.topic.work);
    expect(L.vibeStep(0, { band: "full" })).toBe(V.band.full);
    expect(L.vibeStep(0, { band: "miss" })).toBe(V.band.miss);
    expect(L.vibeStep(0, { tone: "constructor", topic: "toString", band: "__proto__", land: "valueOf" })).toBe(0);
    expect(L.vibeStep(0)).toBe(0);
  });
  test("one exchange rises at most `rise` and falls at most `fall`", () => {
    expect(L.vibeStep(0, { tone: "interest", taste: 2, land: "well", topic: "work", band: "full" })).toBe(V.rise);
    expect(L.vibeStep(0, { tone: "threat", taste: 2, land: "badly", band: "miss" })).toBe(-V.fall);
    expect(L.vibeStep(5, { tone: "warm" })).toBe(5);
    expect(L.vibeStep(-4, { tone: "threat" })).toBe(V.min);
  });
  test("a kind tone said again counts `fade` times less; a harsh one keeps hurting", () => {
    const step = (tone: string, seen: number) => L.vibeStep(0, { tone, seen });
    expect(step("warm", 1)).toBeCloseTo(V.tone.warm * V.fade, 2);
    expect(step("warm", 2)).toBeLessThan(step("warm", 1));
    expect(step("rude", 3)).toBe(step("rude", 0));
  });
  test("how the line landed weighs the tone: well more, flat less, badly turns a kind word sour", () => {
    const at = (land?: string) => L.vibeStep(0, { tone: "warm", land });
    expect(at("well")).toBeGreaterThan(at());
    expect(at("flat")).toBeLessThan(at());
    expect(at("flat")).toBeGreaterThanOrEqual(0);
    expect(at("badly")).toBeLessThan(0);
    expect(L.vibeStep(0, { land: "well" })).toBe(V.land.well[1]);
  });
});

describe("the same words land differently on different people", () => {
  test("warmth moves an open, trusting person and backfires on a reserved, suspicious one", () => {
    const open = L.toneTaste(soul({ reserved_emotional: 80, suspicious_trusting: 80 }), "warm");
    const plain = L.toneTaste(soul(), "warm");
    const shut = L.toneTaste(soul({ reserved_emotional: 15, suspicious_trusting: 15 }), "warm");
    expect(plain).toBe(1);
    expect(open).toBeGreaterThan(plain);
    expect(shut).toBeLessThan(0);
    expect(L.vibeStep(0, { tone: "warm", taste: open })).toBeGreaterThan(L.vibeStep(0, { tone: "warm", taste: plain }));
    expect(L.vibeStep(0, { tone: "warm", taste: shut })).toBeLessThan(0);
  });
  test("each person has a way in: the curious like being asked, the lawful and confident like a hard truth", () => {
    const curious = soul({ introvert_extrovert: 60 }, { curiosity: 85 });
    const lawful = soul({ lawful_rebellious: 20 }, { confidence: 75 });
    expect(L.toneTaste(curious, "interest")).toBeGreaterThan(L.toneTaste(curious, "honest"));
    expect(L.toneTaste(lawful, "honest")).toBeGreaterThan(L.toneTaste(lawful, "interest"));
    expect(L.toneTaste(soul({}, { shyness: 90 }), "interest")).toBeLessThan(1);
  });
  test("a card's cue on the tone's deed weighs in, as in the bond", () => {
    const asked = soul({}, {}, [{ cue: "being asked", event: "asked_her_advice", stat: "respect", x: 1.5 }]);
    expect(L.toneTaste(asked, "interest")).toBe(1.5);
    expect(L.toneTaste(asked, "warm")).toBe(1);
  });
  test("a harsh tone always hurts, at least `harsh` of its weight; taste stays inside `taste`", () => {
    const bold = soul({ pessimist_optimist: 100 }, { confidence: 100, dominance: 100 });
    expect(L.toneTaste(bold, "threat")).toBe(V.harsh);
    expect(L.vibeStep(0, { tone: "threat", taste: -5 })).toBeLessThan(0);
    expect(L.toneTaste(soul({ reserved_emotional: 100, suspicious_trusting: 100 }), "warm")).toBe(V.taste[1]);
    expect(L.toneTaste(soul({ reserved_emotional: 0, suspicious_trusting: 0 }), "warm")).toBe(V.taste[0]);
    expect(L.toneTaste(null, "none")).toBe(1);
  });
  test("rolled people differ: some warm to kind words, some barely, and their best way in differs", () => {
    const { st } = town("vibe-crowd");
    const souls = Array.from({ length: 60 }, (_, i) => L.rollSoul(`crowd-${i}`, { id: `p${i}`, role: "townsfolk", name: "x", traits: [["kind", "cold", "curious", "honest", "bitter", "jovial"][i % 6]] }));
    const warm = souls.map((s) => L.toneTaste(s, "warm"));
    expect(Math.max(...warm) - Math.min(...warm)).toBeGreaterThan(1);
    const best = new Set(souls.map((s) => ["warm", "honest", "interest"].sort((a, b) => L.toneTaste(s, b) - L.toneTaste(s, a))[0]));
    expect(best.size).toBe(3);
    expect(st).toBeTruthy();
  });
  test("a talk's tally: a tone fades with repeats, a topic chip counts once", () => {
    const { st, id } = town();
    let v = 0;
    let said: any = {};
    const steps: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r: any = L.talkVibe(st, id, v, said, { tone: "warm", topic: "work" });
      steps.push(Math.round((r.vibe - v) * 100) / 100);
      v = r.vibe;
      said = r.said;
    }
    expect(said.warm).toBe(4);
    expect(said["topic:work"]).toBe(1);
    expect(steps[1]).toBeLessThan(steps[0]);
    expect(steps[3]).toBeLessThan(steps[1]);
    expect(L.talkVibe(st, "nobody", 0, null, { tone: "warm" }).vibe).toBe(V.tone.warm);
  });
  test("spamming one kind word stays short of fond; varied good lines go higher", () => {
    let spam = 0;
    for (let i = 0; i < 10; i++) spam = L.vibeStep(spam, { tone: "warm", seen: i, land: "well" });
    expect(L.vibeLevel(spam)).toBeLessThan(3);
    let varied = 0;
    const seen: any = {};
    for (let i = 0; i < 10; i++) {
      const tone = ["warm", "interest", "honest"][i % 3];
      varied = L.vibeStep(varied, { tone, seen: seen[tone] || 0, land: "well" });
      seen[tone] = (seen[tone] || 0) + 1;
    }
    expect(varied).toBeGreaterThan(spam);
  });
});

describe("a talk opens at the standing", () => {
  test("a stranger starts neutral, a friend warmer, a foe cooler, held to `startMax`", () => {
    const { st, id, p } = town();
    for (const k of ["trust", "respect", "affection", "comfort", "attraction"]) p.bond[k] = 0;
    expect(L.vibeStart(st, id)).toBe(0);
    for (const k of ["trust", "respect", "affection", "comfort"]) p.bond[k] = 60;
    expect(L.vibeStart(st, id)).toBeGreaterThan(0);
    expect(L.vibeStart(st, id)).toBeLessThanOrEqual(V.startMax);
    for (const k of ["trust", "respect", "affection", "comfort"]) p.bond[k] = -100;
    expect(L.vibeStart(st, id)).toBe(-V.startMax);
    expect(L.vibeStart(st, "nobody")).toBe(0);
  });
});

describe("the vibe in a persuade check", () => {
  test("the modifier follows the vibe's word, neutral changes nothing", () => {
    const { st, id } = town();
    const base = L.talkMod(st, id, "persuade");
    expect(L.talkMod(st, id, "persuade", 0)).toBe(base);
    for (let v = V.min; v <= V.max; v += 0.5) expect(L.talkMod(st, id, "persuade", v)).toBe(base + V.mod[L.vibeWord(v)]);
    expect(L.talkMod(st, id, "persuade", 2)).toBeGreaterThan(base);
    expect(L.talkMod(st, id, "persuade", -2)).toBeLessThan(base);
    expect(L.talkOdds(st, id, "persuade", 5).odds.full).toBeGreaterThan(L.talkOdds(st, id, "persuade", -3).odds.full);
  });
  test("a check rolled with a warm vibe adds its modifier to the same dice", () => {
    const a = town("vibe-roll");
    const b = town("vibe-roll");
    const ra: any = L.talkCheck(a.st, a.id, "persuade", 0);
    const rb: any = L.talkCheck(b.st, b.id, "persuade", 5);
    expect(rb.roll.total - ra.roll.total).toBe(V.mod.charmed - V.mod.neutral);
  });
});

describe("the vibe gates a job", () => {
  test("a talk below warm offers none, a warm one the plain offer, a fond or charmed one a rich offer", () => {
    const { st, master } = guild();
    const after = L.RULES.talk.vibe.jobAfter;
    expect(L.jobOffer(st, master.id, -1, after)).toBeNull();
    expect(L.jobOffer(st, master.id, 0, after)).toBeNull();
    expect(L.jobOffer(st, master.id, 1, after)).toBeNull();
    const plain: any = L.jobOffer(st, master.id, 2, after);
    expect(plain).not.toBeNull();
    expect(plain.rich).toBeUndefined();
    expect((L.jobOffer(st, master.id, 1.5, after) as any).rich).toBeUndefined();
    expect((L.jobOffer(st, master.id, 3, after) as any).rich).toBeUndefined();
    expect((L.jobOffer(st, master.id, 3.5, after) as any).rich).toBe(true);
    expect((L.jobOffer(st, master.id, 5, after) as any).rich).toBe(true);
  });
  // A stranger does not trust an errand at the third line
  test("no job before a few exchanges of the talk, however warm, and none by default", () => {
    const { st, master } = guild();
    const after = L.RULES.talk.vibe.jobAfter;
    expect(after).toBeGreaterThanOrEqual(4);
    expect(L.jobOffer(st, master.id, 5, after - 1)).toBeNull();
    expect(L.jobOffer(st, master.id, 5, 0)).toBeNull();
    expect(L.jobOffer(st, master.id)).toBeNull();
    expect(L.jobOffer(st, master.id, 5, after)).not.toBeNull();
  });
  test("a rich job pays `job.rich` times the plain pay, and survives a save", () => {
    const a = guild("vibe-rich");
    const b = guild("vibe-rich");
    const offer = (w: any) => ({ title: "Ore before the frost", trouble: "We need ore.", truth: "A hermit guards the shaft.", task: "fetch", place: L.jobPlaces(w.st, w.master.id)[0].id });
    const plain: any = L.takeJob(a.st, a.master.id, offer(a));
    const rich: any = L.takeJob(b.st, b.master.id, offer(b), true);
    expect(rich.ok).toBe(true);
    expect(rich.job.rich).toBe(true);
    expect(plain.job.rich).toBeUndefined();
    expect(rich.job.reward).toBe(Math.round(plain.job.reward * L.RULES.job.rich));
    const raw = JSON.parse(JSON.stringify(b.st));
    const prev = JSON.parse(JSON.stringify(b.st));
    prev.job = null;
    const merged: any = L.mergeSnapshot(prev, raw, L.newWorld({ seed: "vibe-rich" }).grid);
    const m = merged.state || merged;
    expect(m.job.reward).toBe(rich.job.reward);
    expect(m.job.rich).toBe(true);
  });
});

describe("an offended person ends the talk", () => {
  test("the offence is a deed that lowers the bond and a line in the log, in both languages", () => {
    const { st, id, p } = town();
    const before = { ...p.bond };
    const r: any = L.talkOffended(st, id);
    expect(r.ok).toBe(true);
    expect(r.events[0]).toMatchObject({ k: "offended", a: id });
    expect(p.bond.comfort).toBeLessThan(before.comfort);
    expect(st.log.some((e: any) => e.k === "offended" && e.a === id)).toBe(true);
    for (const lang of ["en", "uk"]) {
      const line = L.eventText(st, r.events[0], lang);
      expect(line).toBeTruthy();
      expect(line).not.toContain("undefined");
    }
    expect(L.talkOffended(st, "nobody")).toMatchObject({ ok: false, error: "no_one" });
  });
});

// The campaign as a Roleplay world package (plugins/export): a package built from a small save is checked
// against the contract (Molfar.Vertep-Roleplay docs/WORLD-PACKAGE.md; the fixture test/fixtures/world-package-v1.json is
// a copy of Roleplay 57dd4de and must pass the same checker), and against the decisions: only met people,
// secrets only in the lorebook, no number of the sheet in a card's text, the attitude carried as the soul's start.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import * as E from "../plugins/export/plugin.js";
import * as L from "../plugins/land/plugin.js";

const KEY = /^[A-Za-z0-9_-]{1,40}$/;
const AVATAR = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/;
const RELATIONS = ["ally", "family", "rival", "enemy", "neutral"];
/** Everything the contract says of a package, as a list of what is wrong (empty: it holds). `strict` adds what the doc
 *  says since Roleplay d45803c (the closed `relation` words); the fixture is of 57dd4de, before them. */
function contractProblems(pkg: any, strict = true): string[] {
  const bad: string[] = [];
  const no = (ok: unknown, why: string) => void (ok ? 0 : bad.push(why));
  no(pkg.format === "vertep.world-package" && pkg.v === 1, "format and v");
  no(!pkg.source || (String(pkg.source.app || "").length <= 40 && String(pkg.source.title || "").length <= 120), "source limits");
  const keys = (list: any[], what: string) => {
    const ks = list.map((x) => x.key).filter((k) => k !== undefined);
    no(ks.every((k) => KEY.test(k)), `${what} keys match the pattern`);
    no(new Set(ks).size === ks.length, `${what} keys unique`);
    return new Set(ks);
  };
  if (pkg.persona) {
    no(KEY.test(pkg.persona.key) && String(pkg.persona.name || "").length <= 80, "persona key and name");
    no(!pkg.persona.avatar || AVATAR.test(pkg.persona.avatar), "persona avatar is a data URL");
  }
  const cards = keys(pkg.cards || [], "card");
  no((pkg.cards || []).length <= 24, "at most 24 cards");
  for (const c of pkg.cards || []) {
    no(c.card && typeof c.card.name === "string" && c.card.name, "a card has a name");
    no(!c.avatar || AVATAR.test(c.avatar), "card avatar is a data URL");
  }
  const books = keys(pkg.lorebooks || [], "lorebook");
  no((pkg.lorebooks || []).length <= 8, "at most 8 books");
  for (const b of pkg.lorebooks || []) {
    no(Array.isArray(b.book.entries) && b.book.entries.length <= 600, "at most 600 entries");
    for (const e of b.book.entries) no(Number.isInteger(e.uid) && Array.isArray(e.keys) && typeof e.content === "string", "entry shape");
  }
  const w = pkg.world;
  if (w) {
    no(String(w.name || "").length <= 60 && String(w.description || "").length <= 300, "world name and description limits (d45803c)");
    const ents = w.entities || [];
    no(ents.length <= 300, "at most 300 entities");
    const ek = keys(ents, "entity");
    const kindOf = new Map(ents.filter((e: any) => e.key).map((e: any) => [e.key, e.kind]));
    for (const e of ents) {
      no(["person", "place", "group", "thing"].includes(e.kind), `entity kind ${e.kind}`);
      no(String(e.name).length <= 80 && String(e.text || "").length <= 3000, `entity limits ${e.key}`);
      no(!e.aliases || (e.aliases.length <= 6 && e.aliases.every((a: string) => a.length <= 80)), `aliases ${e.key}`);
      no(!strict || !e.relation || RELATIONS.includes(e.relation), `relation word ${e.relation}`);
      for (const m of e.members || []) no(kindOf.get(m) === "person", `member ${m} of ${e.key} is a person entity`);
      if (e.inside) no(kindOf.get(e.inside) === "place", `inside of ${e.key}`);
      if (e.place) no(kindOf.get(e.place) === "place", `place of ${e.key}`);
      if (e.holder) no(kindOf.get(e.holder) === "person", `holder of ${e.key}`);
    }
    no(ek.size <= 300, "entity keys");
    no((w.fronts || []).length <= 8, "at most 8 fronts");
    for (const f of w.fronts || []) no([4, 6, 8].includes(f.size) && Number.isInteger(f.clock) && f.clock >= 0 && f.clock <= f.size && f.name.length <= 80 && f.goal.length <= 300, `front ${f.name}`);
    no((w.deck || []).length <= 24, "deck");
    for (const k of w.lorebooks || []) no(books.has(k), `world lorebook ${k} resolves`);
    if (w.opening) no(String(w.opening.scenario || "").length <= 4000 && String(w.opening.firstMessage || "").length <= 6000, "opening limits (d45803c)");
  }
  if (pkg.group) {
    no(pkg.group.members.length <= 12 && pkg.group.members.every((m: string) => cards.has(m)), "group members are card keys");
    no(["narrator", "swap", "append"].includes(pkg.group.generationMode), "generation mode");
  }
  if (pkg.chat) {
    no(!pkg.chat.persona || (pkg.persona && pkg.chat.persona === pkg.persona.key), "chat persona resolves");
    no(!pkg.chat.with || (pkg.chat.with === "group" ? !!pkg.group : cards.has(pkg.chat.with)), "chat with resolves");
  }
  no(JSON.stringify(pkg).length <= 20 * 1024 * 1024, "at most 20 MB");
  return bad;
}

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const long = (n: number, word: string) => Array.from({ length: n }, () => word).join(" ");
/** A small save: a named hero with a profile and a sheet, two companions (one with a secret), one person met and one
 *  not (both with secrets), a front, a memory of six weeks and a world book. */
function save(lang: "en" | "uk" = "en") {
  const w = L.newWorld({ seed: "export-test", lang });
  const st: any = w.state;
  st.id = "w1";
  const p = st.party;
  p.name = "Tarn";
  p.sex = "m";
  p.profile = { look: "Tall, a scar over the left brow.", manner: "Quiet until it matters.", wants: "To see the band paid in full.", backstory: "Left the city watch after a bribe." };
  p.sheet = { ...p.sheet, calling: "deserter", attrs: { mig: 8, agi: 3, end: 3, wit: 2, pre: 3, wil: 3 }, skills: { polearms: { rank: 3, marks: 40 }, stealth: { rank: 1, marks: 3 } }, injuries: [{ id: "w1", sev: "grave", attr: "end", n: 2, left: null, care: 0, treated: false, scar: false }], scars: [{ attr: "agi" }] };
  const [m1, m2] = p.mates;
  const f1 = st.fighters.find((x: any) => x.id === m1.id);
  const f2 = st.fighters.find((x: any) => x.id === m2.id);
  f1.bond = { trust: 60, comfort: 20, attraction: 0, respect: 40, affection: 5 };
  f1.fighter.sheet = { v: 1, calling: "hunter", attrs: { mig: 3, agi: 7, end: 3, wit: 3, pre: 3, wil: 3 }, free: 0, skills: { bows: { rank: 2, marks: 12 } } };
  m2.away = 100; // not with the party now
  const met = st.people[0];
  const unmet = st.people[1];
  met.met = true;
  met.bond = { trust: 50, comfort: 30, attraction: 0, respect: 50, affection: 40 };
  unmet.met = false;
  delete unmet.seen;
  st.dm.fronts = [{ id: "f1", owner: met.id, goal: "tax", target: met.id, place: met.place, size: 4, clock: 3, since: 0, half: false, status: "active" }, { id: "f2", owner: unmet.id, goal: "feud", target: met.id, place: null, size: 8, clock: 9, since: 0, half: false, status: "active" }];
  const words: any = {
    province: { name: "The Salt March", blurb: "A cold march of salt flats and walled towns." },
    people: {
      [met.id]: { name: "Magistrate Vey", line: "", card: { look: "Grey and careful.", manner: "Weighs every word.", wants: "Quiet until harvest.", secret: "Owes the guild 300 crowns.", speech: "dry" } },
      [unmet.id]: { name: "Lady Unseen", card: { look: "Never seen.", manner: "-", wants: "-", secret: "UNMET SECRET", speech: "-" } },
    },
    party: {
      [m1.who]: { name: f1.name, type: "arch", card: { look: "Lean, sun-dark, a hunter's squint.", manner: "Short words, dry jokes.", wants: "A roof before winter.", secret: "Deserted the same levy as the hero.", speech: "clipped, dry", fears: "Being left behind; deep water.", backstory: "Grew up on the salt flats." } },
    },
  };
  const chapter = (i: number, size: number) => ({ id: `c${i}`, from: i * 10080, to: i * 10080 + 9000, week: i + 1, day: i * 7 + 1, last: i * 7 + 7, label: `Week ${i + 1}`, text: `Chapter ${i + 1}. ${long(size, "road")}` });
  const memory = { v: 1, n: 0, deeds: [], notes: [], people: { [met.id]: { story: "Vey paid the party late and said nothing of it.", week: 2 } }, chapters: [0, 1, 2, 3, 4, 5].map((i) => chapter(i, 230)) };
  const town = st.places.find((x: any) => x.kind === "town");
  const book = { v: 1, cursor: 0, records: {
    [met.id]: { id: met.id, kind: "person", name: "Magistrate Vey", keys: ["magistrate vey", "magistrate"], text: "lord", lines: [{ d: "d1", day: 2, text: "Vey raised the tax." }] },
    [unmet.id]: { id: unmet.id, kind: "person", name: "Lady Unseen", keys: [], text: "lord", lines: [] },
    [town.id]: { id: town.id, kind: "place", name: "Westmere", keys: ["westmere"], text: "town", lines: [{ d: "d2", day: 3, text: "A caravan bound for Westmere was lost." }], econ: { pop: 120 }, ref: "place:town" },
    [`h${met.id}`]: { id: `h${met.id}`, kind: "group", name: "House of Vey", keys: ["house of vey"], text: "a lord's household", lines: [] },
  } };
  const portraits = { hero: PNG, [f1.id]: PNG, c9: "not a picture" };
  return { w, st, words, memory, book, portraits, f1, f2, met, unmet };
}
const build = (s: ReturnType<typeof save>) => E.buildPackage({ st: s.st, words: s.words, memory: s.memory, book: s.book, portraits: s.portraits, grid: s.w.grid }, Date.UTC(2026, 11, 21, 12));

describe("the contract", () => {
  test("Roleplay's own fixture passes the checker", () => {
    const fixture = JSON.parse(readFileSync("test/fixtures/world-package-v1.json", "utf8"));
    expect(contractProblems(fixture, false)).toEqual([]);
  });
  for (const lang of ["en", "uk"] as const) {
    test(`a package from a save holds the contract (${lang})`, () => {
      const pkg: any = build(save(lang));
      expect(contractProblems(pkg)).toEqual([]);
      expect(pkg.source.app).toBe("freemarch");
      expect(pkg.lang).toBe(lang);
      expect(pkg.chat).toEqual({ persona: "hero", with: "group" });
      expect(pkg.group.generationMode).toBe("narrator");
      expect(pkg.group.members).toEqual(pkg.cards.map((c: any) => c.key));
    });
  }
  test("a save with no book, memory or words still exports", () => {
    const s = save();
    const pkg: any = E.buildPackage({ st: s.st, words: null, memory: null, book: null, portraits: null, grid: null }, 0);
    expect(contractProblems(pkg)).toEqual([]);
    expect(pkg.world.entities.some((e: any) => e.kind === "place")).toBe(true);
    expect(pkg.world.opening.scenario).toContain("only begun");
  });
});

describe("what goes in", () => {
  const s = save();
  const pkg: any = build(s);
  const all = JSON.stringify(pkg);
  test("only the companions are cards; the people met are entities, nobody unmet is", () => {
    expect(pkg.cards.map((c: any) => c.card.name)).toEqual([s.f1.name, s.f2.name]);
    const people = pkg.world.entities.filter((e: any) => e.kind === "person").map((e: any) => e.name);
    expect(people).toContain("Magistrate Vey");
    expect(people).not.toContain("Lady Unseen");
    expect(people).not.toContain(s.f1.name); // a card character is never an NPC record
    expect(all).not.toContain("UNMET SECRET");
  });
  test("secrets are lorebook entries known only to their keeper, never card text", () => {
    const entries = pkg.lorebooks[0].book.entries;
    const mine = entries.find((e: any) => e.content.includes("Deserted the same levy"));
    expect(mine.secret).toEqual({ knownBy: [s.f1.name], cover: "" });
    expect(entries.find((e: any) => e.content.includes("300 crowns")).secret.knownBy).toEqual(["Magistrate Vey"]);
    expect(pkg.world.lorebooks).toEqual(["secrets"]);
    for (const c of pkg.cards) expect(`${c.card.description}${c.card.personality}`).not.toContain("Deserted");
    for (const e of pkg.world.entities) expect(e.text).not.toContain("300 crowns");
  });
  test("no number of the sheet reaches a card's or the persona's text", () => {
    const texts = [pkg.persona.description, ...pkg.cards.flatMap((c: any) => [c.card.description, c.card.personality])];
    for (const t of texts) expect(t).not.toMatch(/\d/);
    expect(pkg.persona.description).toContain("very strong"); // might 8
    expect(pkg.persona.description).toContain("slow to see through a trick"); // wits 2
    expect(pkg.persona.description).toContain("Polearms: skilled");
    expect(pkg.persona.description).toContain("Left a lord's levy"); // the calling, first in the backstory
    expect(pkg.persona.profile.appearance.marks).toContain("a grave wound");
    expect(pkg.persona.profile.trauma.experiences).toEqual(["a grave wound"]);
    expect(pkg.cards[0].card.personality).toContain("quick and nimble");
    expect(pkg.persona.description).not.toMatch(/Abilit/);
  });
  test("the profile writes the card's text and stamps it as its own", () => {
    for (const c of pkg.cards) {
      const p = c.card.extensions.molfar_profile;
      const { compiled, ...rest } = p;
      const back = E.compileProfile(rest);
      expect(back.description).toBe(c.card.description);
      expect(compiled.hash).toBe(E.textHash(c.card.description, c.card.personality));
    }
    const c = pkg.cards[0].card.extensions.molfar_profile;
    expect(c.appearance.other).toBe("Lean, sun-dark, a hunter's squint.");
    expect(c.behaviors).toEqual({ social: "Short words, dry jokes.", speech: "clipped, dry" });
    expect(c.goals.shortTerm).toBe("A roof before winter.");
    expect(c.lists.fears).toEqual(["Being left behind", "deep water"]);
    expect(c.background.summary).toBe("Once a hunter of the woods, now on the road with a bow. Grew up on the salt flats.");
    expect(c.relationships[0]).toEqual({ name: "Tarn", relation: "the leader of the party they travel with", notes: "" });
    expect(pkg.persona.profile.identity).toMatchObject({ first: "Tarn", gender: "male", pronouns: "he/him" });
  });
  test("the soul goes as it is, its start the attitude now", () => {
    const soul = pkg.cards[0].card.extensions.molfar_soul.characters[s.f1.name];
    expect(soul.start).toEqual({ trust: 16, comfort: 11, attraction: 0, respect: 13, affection: 5 });
    expect(soul.pronouns).toBe(s.f1.sex === "f" ? "she" : "he");
    for (const c of [...soul.triggers, ...soul.values]) expect(E.ROLEPLAY_EVENTS).toContain(c.event);
  });
  test("pictures the player gave travel as data URLs", () => {
    expect(pkg.persona.avatar).toBe(PNG);
    expect(pkg.cards[0].avatar).toBe(PNG);
    expect(pkg.cards[1].avatar).toBeUndefined();
  });
  test("the world: places and groups of the book, members, fronts in words, no economy", () => {
    const by = (n: string) => pkg.world.entities.find((e: any) => e.name === n);
    expect(pkg.world.name).toBe("The Salt March");
    expect(by("Westmere").text).toContain("A caravan bound for Westmere was lost.");
    expect(by("House of Vey").members).toEqual([by("Magistrate Vey").key]);
    expect(by("Magistrate Vey").relation).toBe("ally");
    expect(by("Magistrate Vey").text).toContain("Vey paid the party late");
    expect(all).not.toContain('"econ"');
    expect(all).not.toContain("place:town");
    expect(pkg.world.fronts).toEqual([
      { name: "Magistrate Vey: A new tax", goal: "Magistrate Vey wants a higher tax from their lands", clock: 3, size: 4 },
      { name: "Lady Unseen: A feud", goal: "Lady Unseen wants to strike at Magistrate Vey", clock: 8, size: 8 },
    ]);
  });
  test("the story so far keeps whole chapters, the newest, in order", () => {
    const sc = pkg.world.opening.scenario;
    expect(sc.length).toBeLessThanOrEqual(4000);
    expect(sc).toContain("Chapter 6.");
    expect(sc).not.toContain("Chapter 1.");
    expect(sc.indexOf("Chapter 4.")).toBeLessThan(sc.indexOf("Chapter 6."));
    for (const para of sc.split("\n\n").slice(1)) expect(para.endsWith("road")).toBe(true);
  });
  test("the first message: when, where and who is with the hero", () => {
    const fm = pkg.world.opening.firstMessage;
    expect(fm).toMatch(/^Day \d+, (morning|day|evening|night)\./);
    expect(fm).toContain(`With you: ${s.f1.name}.`);
    expect(fm).not.toContain(s.f2.name); // away
  });
});

describe("the attitude as a start", () => {
  test("small numbers stay, the far end is pressed into 20, the order holds", () => {
    const at = (v: number) => E.startOf({ trust: v, comfort: 0, attraction: 0, respect: 0, affection: 0 }).trust;
    expect([0, 5, 10, 20, 40, 70, 100].map(at)).toEqual([0, 5, 10, 11, 13, 17, 20]);
    expect([-5, -10, -40, -100].map(at)).toEqual([-5, -10, -13, -20]);
    expect(E.startOf({ trust: 0, hostility: 55 }, "hostile").hostility).toBe(55);
    expect(E.startOf({ trust: 0, hostility: 55 }, "neutral").hostility).toBeUndefined();
  });
});

describe("the route", () => {
  const host = () => {
    const files = new Map<string, string>();
    return { files, fs: { read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; }, write: (p: string, v: string) => void files.set(p, v), remove: () => undefined } };
  };
  test("GET /export/<save>/roleplay answers the package and writes nothing", () => {
    const s = save();
    const h = host();
    h.files.set("saves/w1/state.json", JSON.stringify(s.st));
    h.files.set("saves/w1/words.json", JSON.stringify(s.words));
    const before = JSON.stringify([...h.files.entries()]);
    const out: any = E.handleRoute({ method: "GET", path: "/export/w1/roleplay", query: {} }, h);
    expect(out.status).toBe(200);
    expect(contractProblems(out.json)).toEqual([]);
    expect(JSON.stringify([...h.files.entries()])).toBe(before);
    expect(E.fileName(out.json)).toBe("The Salt March.vertep-world.json");
    expect((E.handleRoute({ method: "GET", path: "/export/w2/roleplay", query: {} }, h) as any).status).toBe(404);
    expect((E.handleRoute({ method: "GET", path: "/export/../roleplay", query: {} }, h) as any).status).toBe(400);
    expect((E.handleRoute({ method: "POST", path: "/export/w1/roleplay", query: {} }, h) as any).status).toBe(405);
    expect(E.handleRoute({ method: "GET", path: "/land/saves", query: {} }, h)).toBeNull();
  });
});

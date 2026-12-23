// A caravan guarded for pay as the page shows it: the terms before the job is taken, the strip and the quest row
// on the way, the guild's scroll, the attack's window, and what the page refuses meanwhile. The rules are in test/escort.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import * as L from "@/shared/land.js";
import { camp, chooseEncounter, closeEncounter, crossBorder, game, goTo, leaveEscort, placeName, previewTo, setOutEscort, stopParty } from "@/game/store";
import { lookOf } from "@/lib/journal";
import { strings } from "@/lib/strings";
import { Encounter } from "@/ui/Encounter";
import { EscortStrip, LeaveEscort, escortMinutes, escortTerms } from "@/ui/Escort";
import { GuildWindow } from "@/ui/guild/GuildWindow";
import { MoverChip } from "@/ui/MapLife";
import { QuestsTab } from "@/ui/quests/Quests";

const en = strings.en as Record<string, string>;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const g = game();
const realFetch = globalThis.fetch;
beforeAll(() => { globalThis.fetch = (async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })) as any; });
afterAll(() => {
  globalThis.fetch = realFetch;
  g.st = g.grid = g.encounter = null;
  g.phase = "boot";
});
/** A world where the party stands beside a caravan on the road whose offer `fits`. */
function meet(fits: (o: any) => boolean): { st: any; grid: any; id: string; offer: any } {
  for (const seed of ["wagon", "wagon2", "wagon3"]) {
    const { state, grid } = L.newWorld({ seed }) as any;
    for (const p of state.places) p.found = true;
    for (let i = 0; i < 400; i++) {
      const st = clone(state);
      st.clock.t = 60 + i * 97;
      for (const m of (L.travellers(st, grid) as any[]).filter((x) => x.kind === "caravan")) {
        st.party.at = [Math.round(m.at[0]), Math.round(m.at[1])];
        const offer: any = L.escortOffer(st, grid, m.id);
        if (fits(offer)) return { st, grid, id: m.id, offer };
      }
    }
  }
  throw new Error("no such caravan");
}
const hired = meet((o) => !o.error);
/** The same world with a contract of the guild, taken, the party in the guild's town. */
function contracted() {
  const w = clone(hired) as any;
  const town: any = L.placeById(w.st, w.st.guild.place);
  w.st.party.at = [town.x, town.y];
  for (let i = 0; i < 40; i++) for (const p of w.st.places) {
    if (!["town", "village"].includes(p.kind) || p.id === town.id) continue;
    w.st.guild.board = [{ id: "g900", kind: "escort", target: p.id, road: `cv${i}`, rank: "F", reward: 25, due: w.st.clock.t + 5 * 1440, taken: true, done: false, refused: null, pay: { kind: "coins", coins: 25 } }];
    w.st.party.active = ["g900"];
    if (!(L.escortOffer(w.st, w.grid, "g900") as any).error) return { ...w, to: p.id };
  }
  throw new Error("no caravan leaves the guild's town");
}
const show = (w: any) => {
  g.st = clone(w.st);
  g.grid = w.grid;
};
beforeEach(() => {
  g.phase = "ready";
  g.saveState = "saved";
  g.encounter = null;
  g.talk = null;
  g.preview = null;
  g.campOpen = false;
  g.guildOpen = false;
  g.toasts = [];
});
const said = () => g.toasts.map((x) => x.text);

describe("a caravan beside the party", () => {
  test("says where to, for how long and for how much before the button is pressed", () => {
    show(hired);
    const html = renderToStaticMarkup(<MoverChip id={hired.id} onClose={() => {}} />);
    expect(html).toContain(en["escort.guard"]);
    expect(html).toContain(escortTerms(hired.offer));
    expect(escortTerms(hired.offer)).toContain(placeName(hired.offer.to));
    expect(escortTerms(hired.offer)).toContain(`${hired.offer.reward} coin`);
    expect(html).toContain(en["road.talk"]);
  });
  test("one with guards enough says so, and so does one that knows an ill name; no other reason is shown", () => {
    const w = meet((o) => o.error === "no_need");
    show(w);
    const html = renderToStaticMarkup(<MoverChip id={w.id} onClose={() => {}} />);
    expect(html).toContain(en["escort.err.no_need"]);
    expect(html).not.toContain(en["escort.guard"]);
    const near = meet((o) => o.error === "too_near");
    show(near);
    const quiet = renderToStaticMarkup(<MoverChip id={near.id} onClose={() => {}} />);
    expect(quiet).toContain(en["road.talk"]);
    expect(quiet).not.toContain("km-chipnote");
  });
});

describe("on the way", () => {
  const start = () => {
    show(hired);
    g.st.speed = 0;
    g.lastSpeed = 2;
    g.night = { how: "provisions", ok: true, saw: false };
    setOutEscort(hired.id);
  };
  test("setting out starts the clock and the strip names the place and the time left, never the attacks", () => {
    start();
    expect(g.st.escort.to).toBe(hired.offer.to);
    expect(g.st.speed).toBe(2);
    expect(g.night).toBeNull();
    expect(said().length).toBe(1);
    const html = renderToStaticMarkup(<EscortStrip />);
    expect(html).toContain(placeName(hired.offer.to));
    expect(html).toContain(L.durationWords(escortMinutes(g.st, g.grid), "en"));
    expect(html).toContain(en["escort.leave"]);
    expect(html).not.toContain(en["escort.sure"]);
    for (const f of ["src/ui/Escort.tsx", "src/ui/MapLife.tsx", "src/ui/quests/Quests.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/\.spots\b/);
  });
  test("the time left is the time the way takes, its nights included, and no night opens the camp's cards", () => {
    start();
    g.st.escort.spots = [];
    const left = escortMinutes(g.st, g.grid), t0 = g.st.clock.t;
    for (let i = 0; i < 2000 && g.st.escort; i++) L.advance(g.st, g.grid, 10);
    expect(g.st.escort).toBeNull();
    expect(Math.abs(g.st.clock.t - t0 - left)).toBeLessThanOrEqual(30);
  });
  test("to leave asks first, and says what it costs", () => {
    start();
    const html = renderToStaticMarkup(<LeaveEscort ask />);
    expect(html).toContain(en["escort.sure"]);
    expect(html).toContain(en["escort.leaveYes"]);
    expect(html).toContain(en["escort.stay"]);
    expect(html).not.toContain(en["escort.sureGuild"]);
    leaveEscort();
    expect(g.st.escort).toBeNull();
    expect(renderToStaticMarkup(<EscortStrip />)).toBe("");
  });
  test("the party goes nowhere else: one notice, however often it is asked", async () => {
    start();
    g.toasts = [];
    const path = clone(g.st.party.path);
    expect(previewTo(1, 1)).toBe(false);
    goTo(1, 1);
    stopParty();
    camp();
    expect(g.campOpen).toBe(false);
    expect(g.st.party.path).toEqual(path);
    expect(said()).toEqual([en["escort.err.escorting"]]);
    await crossBorder("p2");
    expect(said()[1]).toContain(placeName(g.st.escort.to));
  });
  test("the guarded caravan can be talked to, not robbed, hired or caught up with", () => {
    start();
    const html = renderToStaticMarkup(<MoverChip id={hired.id} onClose={() => {}} />);
    expect(html).toContain(en["map.who.caravanOurs"]);
    expect(html).toContain(en["road.talk"]);
    for (const k of ["road.rob", "road.catch", "escort.guard"]) expect(html).not.toContain(`>${en[k]}<`);
  });
});

describe("the quests page and the guild", () => {
  const w = contracted();
  test("a taken contract sets out from the guild's town; elsewhere the caravan waits there", () => {
    show(w);
    expect(renderToStaticMarkup(<QuestsTab paged={false} />)).toContain(`>${en["escort.setOut"]}<`);
    g.st.party.at = hired.st.party.at;
    const away = renderToStaticMarkup(<QuestsTab paged={false} />);
    expect(away).not.toContain(`>${en["escort.setOut"]}<`);
    expect(away).toContain(`the caravan waits in ${placeName(w.st.guild.place)}`);
  });
  test("a reason against it stands beside the button", () => {
    show(w);
    L.placeById(g.st, w.to).trouble = g.st.clock.t + 1000;
    const html = renderToStaticMarkup(<QuestsTab paged={false} />);
    expect(html).toContain(`<span class="qs-meta">${en["escort.err.troubled"]}</span>`);
    expect(html).toMatch(/<button class="btn qs-begin" disabled=""/);
  });
  test("under way it stands once, with its pay and the way out, and cannot be dropped", () => {
    show(w);
    setOutEscort("g900");
    const html = renderToStaticMarkup(<QuestsTab paged={false} />);
    expect(html.match(/data-kind="escort"/g)).toHaveLength(1);
    expect(html).toContain(`See the caravan safely to ${placeName(w.to)}`);
    expect(html).toContain(L.contractPayText(g.st.guild.board[0], "en"));
    expect(html).toContain(en["escort.leave"]);
    expect(renderToStaticMarkup(<LeaveEscort ask />)).toContain(en["escort.sureGuild"]);
  });
  test("one met on the road stands there too", () => {
    show(hired);
    g.st.guild.board = [];
    setOutEscort(hired.id);
    const html = renderToStaticMarkup(<QuestsTab paged={false} />);
    expect(html.match(/data-kind="escort"/g)).toHaveLength(1);
    expect(html).toContain(`pay: ${hired.offer.reward} coin`);
  });
  test("the guild's board knows the kind", () => {
    show(w);
    const html = renderToStaticMarkup(<GuildWindow atDoor />);
    expect(html).toContain(`>${en["guild.kind.escort"]}<`);
  });
});

describe("an attack on the caravan", () => {
  const attacked = (kind: "robbers" | "beasts") => {
    g.encounter = null;
    show(hired);
    setOutEscort(hired.id);
    g.st.escort.spots = [];
    g.st.pause = { kind, t: g.st.clock.t, strength: 3, terrain: ".", count: 2, escort: 1, ...(kind === "beasts" ? { family: "goblins" } : {}) };
    g.encounter = { kind, t: g.st.clock.t, phase: "choose", text: L.plainEncounter(g.st, "en"), line: "", toEnd: false };
  };
  test("is named as one, and says what a flight or a loss costs", () => {
    attacked("robbers");
    const men = renderToStaticMarkup(<Encounter />);
    expect(men).toContain(en["enc.escort.men"]);
    expect(men).toContain(en["enc.escort.note"]);
    expect(men).toContain(en["enc.escort.flee"]);
    expect(men).not.toContain(`>${en["enc.flee"]}<`);
    attacked("beasts");
    expect(renderToStaticMarkup(<Encounter />)).toContain("The caravan is attacked: Goblins");
  });
  test("the outcome tells once whether the caravan is safe", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60 && seen.size < 2; i++) {
      attacked("robbers");
      g.st.pause.t = g.st.clock.t = hired.st.clock.t + i * 10;
      g.st.party.hp = g.st.party.hpMax;
      g.toasts = [];
      chooseEncounter(i % 2 ? "flee" : "fight");
      const held = !!g.st.escort;
      seen.add(held ? "held" : "lost");
      const lines = g.encounter!.outcome!.lines;
      expect(lines).toContain(en[held ? "enc.escortHeld" : "enc.escortLost"]);
      expect(lines).not.toContain(en[held ? "enc.escortLost" : "enc.escortHeld"]);
      expect(said()).toEqual([]);
      closeEncounter();
    }
    expect([...seen].sort()).toEqual(["held", "lost"]);
  });
});

test("every reason and every event of land's escort has its words and its place in the Journal", () => {
  const src = readFileSync("src/shared/land.js", "utf8");
  const part = src.slice(src.indexOf("---------- escorting a caravan ----------"), src.indexOf("function cleanEscort"));
  const errors = [...part.matchAll(/(?:error: |fail\()"([a-z_]+)"/g)].map((m) => m[1]);
  const road = src.slice(src.indexOf("export function roadBlock"), src.indexOf("export function meetTraveller"));
  errors.push(...[...road.matchAll(/return "([a-z_]+)"/g)].map((m) => m[1]));
  expect(errors.length).toBeGreaterThan(8);
  for (const e of errors) for (const l of ["en", "uk"] as const) expect(strings[l][`escort.err.${e}`], `${l} ${e}`).toBeDefined();
  for (const k of ["rest.err.escorting", "dg.enter.escorting"]) expect(en[k]).toBeDefined();
  for (const k of ["escortgo", "escortnight", "escortheld", "escorthome", "escortlost", "escortleft"]) expect(lookOf(k).cat).not.toBe("other");
});

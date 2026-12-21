// The start screen (src/ui/NewWorld.tsx): the hero made there lands on the server as a calling, points and a profile;
// several worlds sit side by side in saves/, each with its own entry; and the map the screen draws is the map the
// server makes from the same seed and province.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as L from "../plugins/land/plugin.js";
import { strings } from "@/lib/strings";
import { freeWorldId } from "@/game/store";
import { emptyHero, emptyProv, heroSpec, pointsLeft, previewCounts, previewWorld, provSpec, randomHero, WorldCard } from "@/ui/NewWorld";

function fakeHost() {
  const files = new Map<string, string>();
  return {
    files,
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
// The world's words are asked separately (voice plugin), so creating a save never waits on a model.
const call = (host: any, method: string, path: string, body?: any) => L.handleRoute({ method, path, body, query: {} }, host) as any;

describe("the hero spec", () => {
  const S = L.RULES.sheet;
  test("keeps a known calling, trims the name and caps the points", () => {
    const spec = L.cleanHeroSpec({ name: `  ${"A".repeat(60)}  `, sex: "f", calling: "hunter", points: { agi: 9, wit: 9, bogus: 3 } });
    expect(spec.name.length).toBe(40);
    expect(spec.sex).toBe("f");
    expect(spec.calling).toBe("hunter");
    const spent = Object.values(spec.points as Record<string, number>).reduce((n, v) => n + v, 0);
    expect(spent).toBeLessThanOrEqual(S.startPoints);
    const base = L.newSheet("hunter", { free: 0 }).attrs as Record<string, number>;
    for (const [a, n] of Object.entries(spec.points as Record<string, number>)) expect(base[a] + n).toBeLessThanOrEqual(S.startAttrMax);
    expect(spec.points.bogus).toBeUndefined();
  });
  test("an unknown calling and a bad sex fall back to nothing", () => {
    const spec = L.cleanHeroSpec({ calling: "king", sex: "x", points: { mig: 2 } });
    expect(spec.calling).toBeNull();
    expect(spec.sex).toBe("");
  });
  test("a save made with a hero starts with that calling, its kit and the points on top", () => {
    const host = fakeHost();
    const hero = { name: "Ola", sex: "f", calling: "hunter", points: { wil: 2 }, profile: { look: "Tall, freckled." } };
    const st = call(host, "POST", "/land/saves", { seed: "hero", lang: "en", hero }).json.state;
    const sheet = L.newSheet("hunter", { free: 0 });
    expect(st.party.name).toBe("Ola");
    expect(st.party.sex).toBe("f");
    expect(st.party.sheet.calling).toBe("hunter");
    expect(st.party.sheet.attrs.wil).toBe(sheet.attrs.wil + 2);
    expect(st.party.sheet.attrs.agi).toBe(sheet.attrs.agi);
    expect(st.party.kit.worn.weapon.base).toBe(L.startKit("hunter").worn.weapon.base);
    expect(st.party.profile.look).toBe("Tall, freckled.");
  });
  test("a save made without a hero is today's save", () => {
    const a = call(fakeHost(), "POST", "/land/saves", { seed: "same", lang: "en" }).json.state;
    const b = call(fakeHost(), "POST", "/land/saves", { seed: "same", lang: "en", hero: null }).json.state;
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(a.party.sheet.calling).toBe("sellsword"); // today's hero: a sellsword's skills on plain attributes
    for (const n of Object.values(a.party.sheet.attrs as Record<string, number>)) expect(n).toBe(L.RULES.sheet.attrStart);
  });
});

describe("worlds side by side", () => {
  test("two saves keep their own state, and the list carries what a card shows", () => {
    const host = fakeHost();
    call(host, "POST", "/land/saves", { id: "w1", seed: "first", lang: "en", hero: { name: "Ola", sex: "f", calling: "witch" } });
    call(host, "POST", "/land/saves", { id: "w2", seed: "second", lang: "uk", province: { archetype: "mining", warm: 0 } });
    const saves = call(host, "GET", "/land/saves").json.saves;
    expect(saves.map((s: any) => s.id)).toEqual(["w2", "w1"]); // the newest first
    expect(saves[1]).toMatchObject({ id: "w1", hero: "Ola", calling: "witch", lang: "en", rank: "F", level: 1 });
    expect(saves[0]).toMatchObject({ id: "w2", lang: "uk", archetype: "mining" });
    const one = call(host, "GET", "/land/saves/w1").json.state;
    const two = call(host, "GET", "/land/saves/w2").json.state;
    expect(one.seed).toBe("first");
    expect(two.seed).toBe("second");
    // playing one world moves only its own save
    one.clock.t += 600;
    expect(call(host, "PUT", "/land/saves/w1/state", { state: one }).status).toBe(200);
    expect(call(host, "GET", "/land/saves/w2").json.state.clock.t).toBe(two.clock.t);
    expect(call(host, "GET", "/land/saves").json.saves[0].id).toBe("w1");
    // deleting one leaves the other
    expect(call(host, "DELETE", "/land/saves/w1").status).toBe(200);
    expect(call(host, "GET", "/land/saves").json.saves.map((s: any) => s.id)).toEqual(["w2"]);
    expect(call(host, "GET", "/land/saves/w2").status).toBe(200);
  });
  test("a new world takes the first free id", () => {
    expect(freeWorldId([])).toBe("w1");
    expect(freeWorldId(["w1", "w2"])).toBe("w3");
    expect(freeWorldId(["w2"])).toBe("w1");
  });
  test("the card shows the hero, the day and the kind of land", () => {
    const html = renderToStaticMarkup(<WorldCard w={{ id: "w2", name: "Greyfen", t: 3 * 1440, lang: "en", hero: "Ola", calling: "witch", rank: "E", level: 2, archetype: "wild", dead: true }} />);
    const en = strings.en as Record<string, string>;
    expect(html).toContain("Greyfen");
    expect(html).toContain("Ola");
    expect(html).toContain(en["hero.calling.witch"]);
    expect(html).toContain(en["start.kind.wild"]);
    expect(html).toContain(en["start.fallen"]);
    expect(html).toContain(`Day ${L.clockOf(3 * 1440).day}`);
  });
  test("the title screen's words are in both languages, and the last world's card is marked", () => {
    for (const k of ["start.continue", "start.tagline", "start.yourWorld"]) {
      expect((strings.en as Record<string, string>)[k]).toBeTruthy();
      expect((strings.uk as Record<string, string>)[k]).toBeTruthy();
    }
    const html = renderToStaticMarkup(<WorldCard w={{ id: "w3", name: "Barleymoor", t: 150 * 1440, lang: "en" }} last />);
    expect(html).toContain("km-worldcard last");
    expect(html).toContain((strings.en as Record<string, string>)["start.lastPlayed"]);
    expect(html).not.toContain("km-world ");
  });
});

describe("the form", () => {
  test("the classic kind with nothing changed sends no province", () => {
    expect(provSpec(emptyProv())).toBeNull();
    expect(provSpec({ ...emptyProv(), kind: "border" })).toMatchObject({ archetype: "border" });
    expect(provSpec({ ...emptyProv(), counts: { towns: 2, castles: null, villages: null, fortresses: null } })).toMatchObject({ towns: 2 });
  });
  test("a random hero spends exactly the start points and has a name", () => {
    for (let i = 0; i < 20; i++) {
      const h = randomHero(i % 2 ? "uk" : "en");
      expect(pointsLeft(h)).toBe(0);
      expect(h.name.length).toBeGreaterThan(0);
      const spec = L.cleanHeroSpec(heroSpec(h));
      expect(spec.points).toEqual(h.points);
    }
    expect(pointsLeft(emptyHero())).toBe(L.RULES.sheet.startPoints);
  });
  for (const kind of ["classic", ...L.ECON_ARCHETYPES]) {
    test(`the preview of a ${kind} province is the map the server makes`, () => {
      const prov = provSpec({ ...emptyProv(), kind });
      const shown = previewWorld("preview", "en", prov)!;
      const made = call(fakeHost(), "POST", "/land/saves", { seed: "preview", lang: "en", ...(prov ? { province: prov } : {}) }).json;
      expect(shown.grid.rows).toEqual(made.grid.rows);
      expect(shown.st.places.map((p: any) => [p.kind, p.x, p.y])).toEqual(made.state.places.map((p: any) => [p.kind, p.x, p.y]));
      expect(previewCounts(shown.st).lords).toBe(made.state.people.filter((p: any) => p.role === "lord").length);
    });
  }
});

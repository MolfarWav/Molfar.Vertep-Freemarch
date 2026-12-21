// The encyclopedia's base (the design notes): the built-in pack fills every slot of the
// engine's closed lists with an entry read from the rules, and every world book record points at its kind's entry.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as D from "../plugins/dm/plugin.js";

const core = L.dexCore();
const byId = new Map(core.entries.map((e: any) => [e.id, e]));

describe("the encyclopedia's base", () => {
  test("every slot of every kind has one entry, with a unique id and both names", () => {
    const slots: Record<string, string[]> = {
      place: L.KINDS, site: Object.keys(L.SITE_KINDS), role: L.DEX_ROLES, group: L.DEX_GROUPS, good: L.ECON_GOODS,
      building: L.ECON_WORKS, province: L.ECON_ARCHETYPES,
    };
    for (const [kind, list] of Object.entries(slots)) for (const s of list) {
      const e: any = byId.get(L.dexRef(kind, s));
      expect(e).toBeDefined();
      expect(e.kind).toBe(kind);
      expect(e.slot).toBe(s);
      expect(e.name.en && e.name.uk).toBeTruthy();
    }
    expect(byId.size).toBe(core.entries.length);
    expect(L.dexRef("place", "spaceport")).toBeNull();
    expect(L.dexRef("monster", "town")).toBeNull();
  });

  test("the entries say what the rules do", () => {
    const E = L.RULES.econ;
    for (const [w, list] of Object.entries(E.crafts) as any) {
      const b: any = byId.get(L.dexRef("building", w));
      expect(b.crafts).toEqual(list.map((c: any) => L.dexRef("craft", `${w}.${c.out}`)));
      for (const c of list) {
        const e: any = byId.get(L.dexRef("craft", `${w}.${c.out}`));
        expect(e.share).toBe(c.share);
        expect(e.out).toBe(L.dexRef("good", c.out));
        expect(Object.keys(e.in).length).toBe(Object.keys(c.in).length);
      }
    }
    expect((byId.get("core:building.mill") as any).boost).toEqual({ "core:good.grain": E.workBoost.mill.grain });
    expect((byId.get("core:place.town") as any).works).toContain("core:building.market");
    expect((byId.get("core:province.border") as any).counts.fortresses).toEqual(L.RULES.prov.counts.border.fortresses);
    // every reference inside the pack names an entry of the pack
    const refs = (e: any) => [...(e.works || []), ...(e.at || []), ...(e.crafts || []), ...Object.keys(e.boost || {}), ...Object.keys(e.in || {}), e.building, e.out].filter(Boolean);
    for (const e of core.entries) for (const r of refs(e)) expect(byId.has(r)).toBe(true);
  });

  test("an entry comes back unchanged through the clean function; a bad one is refused or clamped", () => {
    for (const e of core.entries) expect(L.cleanDexEntry(e)).toEqual(e);
    expect(L.cleanDexEntry({ id: "core:x", kind: "dragon", slot: "town" })).toBeNull();
    expect(L.cleanDexEntry({ id: "no colon", kind: "place", slot: "town" })).toBeNull();
    expect(L.cleanDexEntry({ id: "mine:place.inn", kind: "place", slot: "inn" })).toBeNull(); // no such slot in the engine
    const c: any = L.cleanDexEntry({ id: "mine:craft.big", kind: "craft", slot: "smithy.tools", share: 9, in: { "core:good.ore": 99, junk: 1 }, note: "kept" });
    expect(c.share).toBe(1);
    expect(c.in).toEqual({ "core:good.ore": 10 });
    expect(c.by).toBe("player");
    expect(c.note).toBe("kept"); // a field the engine does not read rides along
  });

  test("the dm plugin's copy of the ids is the land plugin's", () => {
    for (const [kind, list] of Object.entries(D.DEX_SLOTS) as any) {
      expect(list).toEqual(L.dexCore().entries.filter((e: any) => e.kind === kind).map((e: any) => e.slot));
      for (const s of list) expect(D.dexRef(kind, s)).toBe(L.dexRef(kind, s));
    }
  });

  test("every world book record points at an entry, and a place's works are buildings", () => {
    for (const province of [null, { id: "v01", archetype: "trade_crossing" }]) {
      const { state: st } = L.newWorld({ seed: "dex", province });
      const book = D.seedBook(null, st, {});
      for (const r of Object.values(book.records) as any[]) {
        expect(byId.has(r.ref)).toBe(true);
        if (r.econ) for (const w of r.econ.works) expect((byId.get(w) as any).kind).toBe("building");
      }
      const lord = st.people.find((p: any) => p.role === "lord");
      expect(book.records[lord.id].ref).toBe("core:role.lord");
    }
  });

  test("the route serves the built-in pack", () => {
    const res: any = L.handleRoute({ method: "GET", path: "/land/dex", body: {}, query: {} }, { fs: { read: () => { throw new Error("no"); }, write() {}, remove() {} } });
    expect(res.status).toBe(200);
    expect(res.json.entries.length).toBe(core.entries.length);
  });
});

// The full catalogue: creatures, families, items, peoples and figure types, and the player's own pack.
describe("the full catalogue", () => {
  test("every creature, family, item, people and figure type has its entry, with the rules' numbers", () => {
    const slots: Record<string, string[]> = {
      creature: Object.keys(L.CREATURES), family: L.FAMILIES, item: Object.keys(L.ITEMS), race: L.RACES, figure: Object.keys(L.FIGHTER_CALLINGS),
    };
    for (const [kind, list] of Object.entries(slots)) for (const s of list) {
      const e: any = byId.get(L.dexRef(kind, s));
      expect(e).toBeDefined();
      expect(e.name.en && e.name.uk).toBeTruthy();
      expect(e.name.en).not.toBe(s); // a real word, not the slot
    }
    const wolf: any = byId.get("core:creature.wolf");
    expect(wolf.attrs).toEqual(L.CREATURES.wolf.attrs);
    expect(wolf.hp).toBe(L.CREATURES.wolf.hp);
    expect(wolf.family).toBe("core:family.wolves");
    expect(wolf.trophy).toEqual(["core:item.hide", "core:item.fang"]);
    const orcs: any = byId.get("core:family.orcs");
    expect([orcs.many, orcs.big]).toEqual(["core:creature.orc", "core:creature.orc-chief"]);
    expect(orcs.strength).toEqual(L.RULES.family.packs.orcs.slice(0, 2));
    expect((byId.get("core:family.dead") as any).night).toBe(true);
    const mail: any = byId.get("core:item.mail");
    expect([mail.wear, mail.rank, mail.value, mail.effects.armour, mail.cls]).toEqual(["armour", "D", 60, 5, "heavy"]);
    expect((byId.get("core:item.bow") as any).hands).toBe(2);
    expect((byId.get("core:figure.arch") as any).skills).toEqual(["bows", "crossbows"]);
    // the new references name entries of the pack too
    for (const e of core.entries as any[]) for (const r of [e.family, e.many, e.big, ...(e.trophy || []), ...(e.settles || [])].filter(Boolean)) expect(byId.has(r)).toBe(true);
  });

  test("a creature or an item may be new; numbers are clamped and health follows the attributes", () => {
    const troll: any = L.cleanDexEntry({
      id: "player:creature.troll", kind: "creature", slot: "troll", rank: "Z", attrs: { mig: 40, end: 6 }, armour: 99,
      resist: { fire: -9, cut: 0, junk: 2 }, skills: ["maul", "fly", "maul"], trophy: ["core:item.hide", "bad ref"],
      hp: 50, text: { look: { en: "Big.", uk: "Великий." }, nonsense: { en: "x" } },
    });
    expect(troll.rank).toBe("F");
    expect(troll.attrs.mig).toBe(10);
    expect(troll.attrs.agi).toBe(3);
    expect(troll.armour).toBe(10);
    expect(troll.resist).toEqual({ fire: -3 });
    expect(troll.skills).toEqual(["maul"]);
    expect(troll.trophy).toEqual(["core:item.hide"]);
    expect(troll.hp).toBe(Math.round((1 + L.RULES.beastAttr * 3) * 1000) / 1000);
    expect(troll.text).toEqual({ look: { en: "Big.", uk: "Великий." } });
    expect(L.cleanDexEntry({ id: "player:race.gnome", kind: "race", slot: "gnome" })).toBeNull(); // peoples are a closed list
    expect(L.cleanDexEntry({ id: "player:creature.x", kind: "creature", slot: "../x" })).toBeNull();
    const blade: any = L.cleanDexEntry({ id: "player:item.rapier", kind: "item", slot: "rapier", wear: "weapon", skill: "nope", value: -5, effects: { atk: 9, active: "boom" } });
    expect([blade.skill, blade.hands, blade.value, blade.effects]).toEqual(["blades", 1, 0, { atk: 3 }]);
  });

  test("the player's pack layers over the built-in one and lives in one file", () => {
    const files: Record<string, string> = {};
    const host = { fs: { read: (p: string) => { if (!(p in files)) throw new Error("none"); return files[p]; }, write: (p: string, v: string) => { files[p] = v; }, remove() {} } };
    const route = (method: string, path: string, body: any = {}) => L.handleRoute({ method, path, body, query: {} } as any, host as any) as any;
    expect(route("GET", "/land/dex/player").json.entries).toEqual([]);
    const wolf = { ...(byId.get("core:creature.wolf") as any), name: { en: "Grey wolf", uk: "Сірий вовк" } };
    const put = route("PUT", "/land/dex/player", { entries: [wolf, { id: "player:creature.troll", kind: "creature", slot: "troll" }, { kind: "junk" }, wolf] });
    expect(put.status).toBe(200);
    expect(put.json.entries.length).toBe(2);
    expect(put.json.refused).toBe(2);
    expect(put.json.entries[0].by).toBe("player");
    expect(JSON.parse(files["packs/player.json"]).entries.length).toBe(2);
    const all = route("GET", "/land/dex/all").json;
    const w = all.entries.find((e: any) => e.id === "core:creature.wolf");
    expect([w.name.en, w.layer, w.over]).toEqual(["Grey wolf", "player", true]);
    expect(all.entries.length).toBe(core.entries.length + 1);
    expect(all.packs.map((p: any) => p.count)).toEqual([core.entries.length, 2]);
    expect(route("PUT", "/land/dex/player", { nothing: 1 }).status).toBe(400);
  });
});

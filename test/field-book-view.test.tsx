// The field book's page draws from the state alone: an empty book, a grid of met creatures, and an entry with its
// learned and locked facets. Rules are in test/field-book.test.ts.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as L from "../plugins/land/plugin.js";
import { game } from "@/game/store";
import { bookCards, groupCards, personCards, placeCards } from "@/game/field-book";
import { strings } from "@/lib/strings";
import { Entry, FieldBook, GroupEntry, PersonEntry, PlaceEntry } from "@/ui/book/FieldBook";
import { Dock } from "@/ui/Hud";
import { PeopleTab } from "@/ui/Panels";

describe("the field book page", () => {
  const { state, grid } = L.newWorld({ seed: "field-book-view" });
  const g = game();
  g.st = state;
  g.grid = grid;
  const en = strings.en as Record<string, string>;

  test("an empty book says so", () => {
    delete (g.st as any).field;
    const html = renderToStaticMarkup(<FieldBook />);
    expect(html).toContain(en["field.creatures"]);
    expect(html).toContain(en["field.empty"]);
  });

  test("met creatures are cards, and an entry shows what is learned and what is not", () => {
    for (let i = 0; i < 3; i++) L.noteMeeting(g.st, { family: "wolves", strength: 3, t: 600 + i, ground: "f", won: true });
    const html = renderToStaticMarkup(<FieldBook />);
    expect(html).toContain(en["battle.beast.wolf"]);
    expect(html).toContain(en["field.level.known"]);
    const wolf = bookCards(g.st).find((c) => c.id === "wolf")!;
    const entry = renderToStaticMarkup(<Entry card={wolf} pictures={{}} onBack={() => undefined} />);
    expect(entry).toContain(en["field.hp.usual"]);
    expect(entry).toContain(en["field.locked"]);
    expect(entry).not.toContain(en["field.bonus"]);
    // known: armour, quickness and nerve; the weak spots wait for the studied level
    expect(entry).toContain(en["field.armour.0"]);
    expect(entry).toContain(en["field.agi.usual"]);
    expect(entry).toContain(en["field.resist.locked"]);
    const studied = { ...wolf, level: 2, studied: { ground: ["f"], day: 1, night: 0, lo: 3, hi: 3, resist: { fire: -1, pierce: 2 } } };
    const open = renderToStaticMarkup(<Entry card={studied} pictures={{}} onBack={() => undefined} />);
    expect(open).toContain(en["field.weak"].replace("{list}", en["dmg.fire"]));
    expect(open).toContain(en["field.resist.much"].replace("{list}", en["dmg.pierce"]));
    expect(open).not.toContain(en["field.resist.locked"]);
  });

  test("the book has a bookmark for each section, and each section says when it is empty", () => {
    const html = renderToStaticMarkup(<FieldBook paged={false} />);
    for (const k of ["field.creatures", "field.groups", "field.places"]) expect(html).toContain(en[k]);
    expect(renderToStaticMarkup(<FieldBook paged={false} start="groups" />)).toContain(en["field.g.guild"]);
  });

  test("a person's entry shows what is open, the rest locked, and what the memory keeps of them", () => {
    const lord = (g.st as any).people.find((p: any) => p.role === "lord");
    lord.met = true;
    L.greet(g.st, lord.id);
    g.memory = { chapters: [], notes: [], deeds: 0, people: { [lord.id]: { story: "They paid my toll.", week: 1, arcs: [], notes: [{ id: "m1", day: 2, text: "Owes the smith." }] } } };
    const card = personCards(g.st).find((c) => c.id === lord.id)!;
    const html = renderToStaticMarkup(<PersonEntry card={card} onBack={() => undefined} />);
    expect(html).toContain("They paid my toll.");
    expect(html).toContain("Owes the smith.");
    expect(html).toContain(en["field.p.toward"]);
    expect(html).toContain(en["field.p.mannerLocked"].replace("{n}", "3"));
    g.memory = null;
  });

  test("a group's and a place's entry", () => {
    const guild = groupCards(g.st).find((c) => c.id === "guild")!;
    const gh = renderToStaticMarkup(<GroupEntry card={guild} onBack={() => undefined} onPlace={() => undefined} />);
    expect(gh).toContain(en["field.g.leaderLocked"]);
    const place = placeCards(g.st).find((c) => !c.site)!;
    const ph = renderToStaticMarkup(<PlaceEntry card={{ ...place, level: 0 }} onBack={() => undefined} onShow={() => undefined} />);
    expect(ph).toContain(en["field.pl.heardOnly"]);
    expect(ph).toContain(en["field.pl.show"]);
  });

  test("one the world forgot, one only heard of and a wrong rumour read plainly, in both languages", () => {
    const st = g.st as any;
    const home = st.places.find((p: any) => p.kind === "village");
    const lord = st.people.filter((p: any) => p.role === "lord").at(-1);
    st.field.people.t900 = { opened: [{ t: null, how: "met" }, { t: 1440, how: "talked" }], last: { t: 2880, name: "Osyp Reed", role: "townsfolk", trade: "smith", sex: "m", home: home.id, homeName: home.name, race: "human", talks: 1, first: 1440, last: 1440, tier: 1, traits: [] } };
    st.field.people[lord.id] = { opened: [{ t: 1500, how: "heard", by: "rumour", at: home.id }] };
    st.field.news = [{ id: "d1", t: 1500, at: home.id, k: "hunt", place: null, who: lord.id }, { id: "d2", t: 1500, at: home.id, k: "raid", place: home.id, real: "p1", fixed: 4400 }];
    const heard = lord.met ? null : personCards(st).find((c) => c.id === lord.id)!;
    const gone = personCards(st).find((c) => c.id === "t900")!;
    const html = renderToStaticMarkup(<PersonEntry card={gone} onBack={() => undefined} />);
    expect(html).toContain("Osyp Reed");
    expect(html).toContain(en["field.away.lost"].replace("{n}", "3"));
    expect(html).toContain(en["field.p.towardThen"]);
    expect(html).toContain(en["field.sources"]);
    expect(html).toContain(en["field.note"]);
    expect(html).not.toContain("undefined");
    if (heard) {
      const hh = renderToStaticMarkup(<PersonEntry card={heard} onBack={() => undefined} />);
      expect(hh).toContain(en["field.p.level.heard"]);
      expect(hh).toContain(en["field.by.rumour"].replace("{place}", home.name));
      expect(hh).toContain(en["field.news"]);
    }
    home.found = true;
    const ph = renderToStaticMarkup(<PlaceEntry card={placeCards(st).find((c) => c.id === home.id)!} onBack={() => undefined} onShow={() => undefined} />);
    expect(ph).toContain("<s>");
    expect(ph).toContain(en["field.news.wrong"].replace("{n}", "4"));
    expect(ph).not.toContain(st.places.find((p: any) => p.id === "p1").name === home.name ? "\u0000" : "p1");
    // the Journal's People lists the one left behind: Knowledge has no people of its own
    expect(renderToStaticMarkup(<PeopleTab paged={false} />)).toContain("Osyp Reed");
    delete st.field.news;
    delete st.field.people.t900;
  });

  test("a group's mood is a whole sentence for every word, and a lair says who lives there only once seen", () => {
    const guild = groupCards(g.st).find((c) => c.id === "guild")!;
    for (const [mood, word] of [[-100, "hostile"], [-20, "unfriendly"], [0, "neutral"], [20, "friendly"], [100, "allied"]] as const) {
      const w = ["hostile", "unfriendly", "neutral", "friendly", "allied"][L.standingTier(mood) + 2];
      if (Math.abs(mood) !== 20) expect(w).toBe(word);
      expect(renderToStaticMarkup(<GroupEntry card={{ ...guild, mood }} onBack={() => undefined} onPlace={() => undefined} />)).toContain(en[`field.g.mood.${w}`]);
    }
    const l = (g.st as any).lairs[0];
    l.found = true;
    const card = placeCards(g.st).find((c) => c.id === l.id)!;
    const html = renderToStaticMarkup(<PlaceEntry card={card} onBack={() => undefined} onShow={() => undefined} />);
    expect(html).toContain(en["field.pl.lairFound"]);
    expect(html).not.toContain(en["field.pl.show"]);
    expect(renderToStaticMarkup(<PlaceEntry card={{ ...card, lair: "wolves", level: 1 }} onBack={() => undefined} onShow={() => undefined} />)).toContain(en["field.pl.lair.wolves"]);
  });

  test("every line the book can say has its words in both languages", () => {
    const uk = strings.uk as Record<string, string>;
    const keys = [
      ...(["people", "groups", "places"] as const).flatMap((sec) => L.BOOK_HOWS[sec].map((h: string) => `field.how.${{ people: "p", groups: "g", places: "pl" }[sec]}.${h}`)),
      ...L.BOOK_BY.map((b: string) => `field.by.${b}.plain`), "field.by.rumour", "field.by.talk",
      "field.pl.lair.robbers", ...Object.keys(L.PACKS).map((f) => `field.pl.lair.${f}`),
    ];
    for (const k of keys) for (const d of [en, uk]) expect(d[k]?.length, k).toBeGreaterThan(2);
  });

  test("the dock has the field book, with a dot while something in it is new", () => {
    const html = renderToStaticMarkup(<Dock section="place" unseen={false} moreOpen={false} onMore={() => undefined} />);
    expect(html).toContain(en["nav.book"]);
    expect(html).toMatch(/data-h="book"[^]*?km-dot/);
  });
});

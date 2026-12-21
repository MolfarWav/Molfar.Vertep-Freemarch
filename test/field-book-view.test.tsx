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
    for (const k of ["field.creatures", "field.people", "field.groups", "field.places"]) expect(html).toContain(en[k]);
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

  test("the dock has the field book, with a dot while something in it is new", () => {
    const html = renderToStaticMarkup(<Dock section="place" unseen={false} moreOpen={false} onMore={() => undefined} />);
    expect(html).toContain(en["nav.book"]);
    expect(html).toMatch(/data-h="book"[^]*?km-dot/);
  });
});

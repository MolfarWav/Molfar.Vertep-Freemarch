// The field book: what the page shows of each creature, person, group and place the party has met. The
// Creatures section is written by the rules (plugins/land, `noteMeeting`, `bookLevel`); People, Groups and
// Places are read from the book's own record (`st.field`, written by land as things happen), from what the world
// holds now, and from what the memory keeps of each person. This file decides which facets are open; it writes nothing of
// the world.
// The plain words of every creature are here, in both languages: three short parts, opened one by one (look when met,
// habits when studied, weakness when full). A model may later word a card once; these stay as the fallback.
import * as B from "@/shared/battle.js";
import * as L from "@/shared/land.js";

type Words = { look: string; habits: string; weakness: string };
export const BOOK_TEXT: Record<"en" | "uk", Record<string, Words>> = {
  en: {
    wolf: { look: "A grey hunter of the woods, lean and long in the leg.", habits: "Runs in packs and tries to get behind its prey; bolder at night and in hard winters.", weakness: "A pack breaks once its strongest falls; it fears fire and a steady line of spears." },
    bear: { look: "A brown giant, heavy in the shoulder, with claws as long as fingers.", habits: "Walks alone or at the head of wolves; slow to anger, terrible once it charges.", weakness: "Slow to turn: strike it from the side while someone holds its front." },
    boar: { look: "A bristled wild pig with tusks that can open a horse.", habits: "Lives in thickets and charges straight at whatever comes near.", weakness: "It charges in a line: step aside and it overruns, open to a spear's point." },
    vermin: { look: "Rats, polecats and worse, grown big on the refuse of the roads.", habits: "Swarm out of holes and ditches, bite and flee, then come back.", weakness: "Each one is weak; keep together and they lose heart fast." },
    dead: { look: "Corpses that walk, in grave rags, with nothing behind their eyes.", habits: "Rise at night near old graves and battlefields; they do not tire and do not flee.", weakness: "Slow and clumsy, they cannot dodge; arrows pass through bare bones, but a hammer breaks them." },
    monster: { look: "Something wrong-shaped: too many teeth, too much hide.", habits: "Haunts the deep wild and comes to roads only when hungry.", weakness: "Strong but alone; several blades at once wear it down." },
    goblin: { look: "A small grey-green creature with big ears and a stolen knife.", habits: "Comes in a crowd, steals what it can carry and runs when the fight turns.", weakness: "Cowardly and frail: kill a few and the rest scatter." },
    "goblin-chief": { look: "A bigger goblin in scraps of armour, wearing a trinket crown.", habits: "Drives the others ahead and keeps the best loot for itself.", weakness: "Without it the goblins quarrel: bring it down first." },
    spider: { look: "A spider the size of a dog, black and bristled.", habits: "Waits in webs between trees and drops on whoever passes.", weakness: "Its legs are thin: a heavy blow cripples it, and it hates fire." },
    "spider-queen": { look: "A bloated spider, as big as a cart, with a ring of glittering eyes.", habits: "Keeps to the heart of the web and lets the young ones fight first.", weakness: "Heavy and slow on open ground: draw it out of the trees." },
    orc: { look: "A broad green-skinned warrior, scarred, in hide and rough iron.", habits: "Raids in bands and loves a straight fight more than plunder.", weakness: "It charges without thinking: let it break on a wall of shields, then strike." },
    "orc-chief": { look: "A huge orc in a war-mask, with an axe taken from a fallen knight.", habits: "Leads from the front and calls out the strongest foe.", weakness: "Its pride: it will chase the hero and leave its band without orders." },
    golem: { look: "A man-shaped mass of stone and clay with a glowing seam.", habits: "Guards old places on orders no one living remembers.", weakness: "Slow and cannot be frightened, but crumbles under blunt blows at the seam." },
    "golem-big": { look: "A walking hill of stone, taller than a cottage.", habits: "Stands still for years, then wakes when someone crosses its ground.", weakness: "So slow that a quick party can strike and step away before it answers." },
    folk: { look: "A spirit of the wild: a shape of moss, bark or mist with a face in it.", habits: "Was here before the roads; it plays tricks on travellers and punishes rudeness.", weakness: "Bound to its place: leave its ground and it will not follow far." },
    "folk-big": { look: "An elder spirit, a forest lord or a marsh mother, wearing a crown of roots.", habits: "Speaks rarely and gathers the lesser spirits around it.", weakness: "Old rites hold it; iron and salt cut it more deeply than other things." },
    mythic: { look: "A beast out of tales: wings where they should not be, eyes like coals.", habits: "Lives where few people go and hunts whatever it likes.", weakness: "Proud and reckless: it fights alone and does not retreat." },
    "mythic-big": { look: "A legend in the flesh, the kind of beast songs are made about.", habits: "Has one lair and a long memory for those who disturbed it.", weakness: "Even legends bleed: wear it down from many sides at once." },
  },
  uk: {
    wolf: { look: "Сірий лісовий мисливець, худий і довгоногий.", habits: "Ходить зграєю й намагається зайти здобичі в спину; сміливішає вночі й у люті зими.", weakness: "Зграя розпадається, щойно впаде найсильніший; боїться вогню й рівного ряду списів." },
    bear: { look: "Бурий велетень із важкими плечима й пазурами завдовжки з палець.", habits: "Ходить сам або на чолі вовків; гнівається не одразу, але страшний у наскоку.", weakness: "Повільно повертається: бий збоку, поки хтось тримає його спереду." },
    boar: { look: "Щетинистий дикий кабан з іклами, що розпорють і коня.", habits: "Живе в хащах і кидається просто на кожного, хто підійде.", weakness: "Мчить по прямій: відступи вбік, і він проскочить, відкритий для списа." },
    vermin: { look: "Щури, тхори й гірша погань, що розжиріла на придорожніх смітниках.", habits: "Висипають із нір і канав, кусають, тікають і вертаються знову.", weakness: "Кожна тварина слабка; тримайтеся разом, і вони швидко втратять запал." },
    dead: { look: "Мерці, що ходять, у могильному лахмітті, з порожнечею в очах.", habits: "Встають уночі біля старих могил і полів битв; не втомлюються й не тікають.", weakness: "Повільні й незграбні, не ухиляються; стріли проходять крізь голі кістки, а молот їх ламає." },
    monster: { look: "Щось неправильної форми: забагато зубів, забагато шкури.", habits: "Блукає в глибокій глушині й виходить до доріг лише з голоду.", weakness: "Сильне, але саме: кілька клинків разом його виснажують." },
    goblin: { look: "Маленьке сіро-зелене створіння з великими вухами й краденим ножем.", habits: "Нападає юрбою, краде все, що може понести, і тікає, коли бій не на його боці.", weakness: "Боягузливий і кволий: убий кількох, і решта розбіжиться." },
    "goblin-chief": { look: "Більший гоблін у клаптях обладунку, з цяцькою замість корони.", habits: "Жене інших поперед себе й лишає найкращу здобич собі.", weakness: "Без нього гобліни сваряться: вали його першим." },
    spider: { look: "Павук завбільшки з собаку, чорний і щетинистий.", habits: "Чатує в павутинні між деревами й падає на перехожих згори.", weakness: "Ноги тонкі: важкий удар його калічить, і він ненавидить вогонь." },
    "spider-queen": { look: "Роздута павучиха, завбільшки з віз, з колом блискучих очей.", habits: "Сидить у серці павутиння й пускає в бій спершу молодь.", weakness: "На відкритому місці важка й повільна: виманюй її з-поміж дерев." },
    orc: { look: "Широкий зеленошкірий воїн, весь у шрамах, у шкурах і грубому залізі.", habits: "Ходить у набіги ватагою й любить чесну бійку більше за здобич.", weakness: "Кидається не думаючи: хай розіб’ється об стіну щитів, тоді бий." },
    "orc-chief": { look: "Величезний орк у бойовій масці, з сокирою, знятою з полеглого лицаря.", habits: "Веде своїх попереду й викликає на бій найсильнішого ворога.", weakness: "Гордість: він ганятиметься за героєм і лишить ватагу без наказів." },
    golem: { look: "Людиноподібна брила каменю й глини зі швом, що світиться.", habits: "Стереже старі місця за наказом, якого ніхто з живих не пам’ятає.", weakness: "Повільний і не знає страху, але кришиться від тупих ударів по шву." },
    "golem-big": { look: "Кам’яний пагорб, що ходить, вищий за хату.", habits: "Роками стоїть нерухомо й прокидається, коли хтось ступить на його землю.", weakness: "Такий повільний, що спритний загін встигає вдарити й відступити, перш ніж він відповість." },
    folk: { look: "Дух дикої землі: постать із моху, кори чи туману з обличчям усередині.", habits: "Жив тут ще до доріг; жартує з подорожніх і карає за нешанобу.", weakness: "Прив’язаний до свого місця: зійди з його землі, і він не піде далеко." },
    "folk-big": { look: "Старший дух, лісовий пан чи болотяна мати, у вінці з коріння.", habits: "Говорить рідко й збирає довкола себе менших духів.", weakness: "Його тримають старі обряди; залізо й сіль ранять його глибше за інше." },
    mythic: { look: "Звір із казок: крила там, де їх не мало б бути, очі як жарини.", habits: "Живе там, куди мало хто ходить, і полює на кого заманеться.", weakness: "Гордий і безрозсудний: б’ється сам і не відступає." },
    "mythic-big": { look: "Легенда в плоті, той звір, про якого складають пісні.", habits: "Має одне лігво й довгу пам’ять на тих, хто його потривожив.", weakness: "Навіть легенди кровлять: виснажуй його з багатьох боків одразу." },
  },
};

export type BookCard = {
  id: string;
  level: number; // 0 met, 1 known, 2 studied, 3 full (L.BOOK_LEVELS)
  rank: string;
  family: string;
  wins: number;
  next: number | null; // the wins the next level needs, or null when full
  named: { id: string; met: number; won: number | null; lair: boolean }[]; // the named ones met, the first met first; `lair`: its lair is on the map
  known: { hp: number; atk: number; type: "line" | "skirm"; armour: number; agi: number; wil: number } | null;
  // `resist`: levels on the battle's damage kinds, -1 a weak spot, 1 and 2 resistances
  studied: { ground: string[]; day: number; night: number; lo: number; hi: number; resist: Record<string, number> } | null;
  full: boolean;
  met: number;
  // what it does in a fight: the skills seen used in a fight, and every one of them once it is studied;
  // `hidden` how many it has that the party has not seen yet
  skills: { shown: string[]; hidden: number };
};

// the creature's pack (its family in the book), and whether it is the big one of it
const familyOf = (id: string): { family: string; big: boolean } => {
  for (const [family, [many, big]] of Object.entries(L.PACKS as unknown as Record<string, [string, string]>)) {
    if (many === id) return { family, big: false };
    if (big === id) return { family, big: true };
  }
  return { family: "wolves", big: false };
};

/** The cards of every creature the party has met, newest meeting first. */
export function bookCards(st: any): BookCard[] {
  const book = (st && st.field && st.field.creatures) || {};
  const out: BookCard[] = [];
  for (const id of Object.keys(L.CREATURES)) {
    const level = L.bookLevel(st, id);
    if (level < 0) continue;
    const e = book[id];
    const c = (L.CREATURES as any)[id];
    const need = L.bookNeeds(id, st.party.sheet);
    const { family, big } = familyOf(id);
    out.push({
      id,
      level,
      rank: c.rank,
      family,
      wins: e.wins,
      next: level + 1 < need.length ? need[level + 1] : null,
      // a big one stands as a line fighter, the many as skirmishers (plugins/battle, `beastFigures`)
      // armour, Agility and Will show once it is known; its weak spots and resistances once it is studied
      known: level >= 1 ? { hp: c.hp, atk: c.atk, type: big ? "line" : "skirm", armour: c.armour, agi: c.attrs.agi, wil: c.attrs.wil } : null,
      studied: level >= 2 ? { ground: e.ground.slice(), day: e.day, night: e.night, lo: e.lo, hi: e.hi, resist: { ...c.resist } } : null,
      full: level >= 3,
      met: e.met,
      named: Object.entries((e.named || {}) as Record<string, { met: number; won?: number }>).sort((a, b) => a[1].met - b[1].met)
        .map(([n, x]) => ({ id: n, met: x.met, won: x.won ?? null, lair: (st.lairs || []).some((l: any) => L.lairBossKnown(st, l) === n) })),
      skills: skillsShown(c.skills || [], e.skills || [], level),
    });
  }
  return out.sort((a, b) => b.met - a.met || a.id.localeCompare(b.id));
}

/** A creature's skills as the book shows them: those seen in a fight, all of them from "studied" (a
 * known kind shows its skills, an unknown one only once seen), in the creature's own order. */
export function skillsShown(all: string[], seen: string[], level: number): { shown: string[]; hidden: number } {
  const shown = all.filter((id) => level >= 2 || seen.includes(id));
  return { shown, hidden: all.length - shown.length };
}

/** What a creature on the board can do, as far as the party knows: the book's rule, counting also what it has
 * done in this very fight (`seen`, the battle's own list), which the book learns only when the fight is over. */
export function creatureSkillsKnown(st: any, id: string, seen: string[] = []): { shown: string[]; hidden: number } {
  const all: string[] = (L.CREATURES as Record<string, any>)[id]?.skills || [];
  return skillsShown(all, [...(st.field?.creatures?.[id]?.skills || []), ...seen], L.bookLevel(st, id));
}

/** An attribute (3 the usual man) as a word. */
export const attrWord = (n: number): "weak" | "usual" | "strong" => (n < 3 ? "weak" : n >= 5 ? "strong" : "usual");
/** An armour tier as a word: none, light (1), medium (2), heavy (3 and up). */
export const armourWord = (tier: number): number => Math.max(0, Math.min(3, Math.round(tier)));
/** Weak spots, resistances and strong resistances, each a list of damage kinds in the battle's order. */
export function resistLists(resist: Record<string, number>): { weak: string[]; resist: string[]; much: string[] } {
  const of = (lv: number) => (B.DAMAGE_KINDS as string[]).filter((k) => resist[k] === lv);
  return { weak: of(-1), resist: of(1), much: of(2) };
}

/** A multiplier as a word: weaker, usual or stronger than the common run of its kind. */
export const strengthWord = (m: number): "weak" | "usual" | "strong" => (m < 0.95 ? "weak" : m > 1.05 ? "strong" : "usual");

// What the page has shown of the book, kept on the device (as the Journal's dot is): the level each entry was last seen
// at, so a new entry or a new level is marked until the player opens it. A creature is keyed by its id (as before the
// other sections), a person, group or place by `person:`, `group:` or `place:` and its id (`entryKey`).
export type Seen = { key: string; level: number };
const SEEN_KEY = "km.book.seen";
export function seenLevels(save: string): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
    const mine = all && typeof all === "object" ? all[save] : null;
    return mine && typeof mine === "object" ? mine : {};
  } catch {
    return {};
  }
}
export function markSeen(save: string, entries: Seen[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") || {};
    all[save] = { ...(all[save] && typeof all[save] === "object" ? all[save] : {}), ...Object.fromEntries(entries.map((c) => [c.key, c.level])) };
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {
    // no storage: nothing is marked as seen, the marks stay
  }
}
const MARKS = 2; // the marks' version: 2 knows People, Groups and Places, lairs among them
const seeded = new Set<string>(); // the worlds looked at since the page opened
const SECTION_KEY = /^(person|group|place):/;
/**
 * The first time a world is opened on this device with the sections in the book, what is already in them is marked as seen
 * without a word: an old save would show every place and companion as "New" at once, and a new world its own
 * start. Marks kept from before the lairs get only the lairs found so far. Once per world; later entries are new.
 */
export function seedSeen(save: string, entries: Seen[]): void {
  if (seeded.has(save)) return;
  seeded.add(save);
  const seen = seenLevels(save);
  if ((seen._v || 0) >= MARKS) return;
  const had = Object.keys(seen).some((k) => SECTION_KEY.test(k));
  const quiet = entries.filter((e) => SECTION_KEY.test(e.key) && seen[e.key] === undefined && (!had || /^place:l\d+$/.test(e.key)));
  markSeen(save, [...quiet, { key: "_v", level: MARKS }]);
}
/** Whether an entry is newer than the page has shown (a person only heard of is at level -1). */
export const isUnseen = (seen: Record<string, number>, key: string, level: number): boolean => (seen[key] ?? -2) < level;
/** Whether anything in the book is newer than the page has shown. */
export const bookUnseen = (entries: Seen[], seen: Record<string, number>): boolean => entries.some((c) => isUnseen(seen, c.key, c.level));

// ---------- People, Groups and Places ----------
// Facets open one by one, as the issue proposes: a person heard of shows a name and a trade; met, a face and a home; then,
// once the party has talked with them, how they regard the party and the days of the talks; then, after a few talks or
// once they walk with the party, their manner. A group shows a name; then its leader, once met; then its mood toward the
// party, as a word, once the party has dealt with it or spoken with the leader. A place shows a name and a kind once found;
// the rest once the party has been there. A lair shows what it is once found, and who lives there once the party has stood
// before them. The thresholds are first guesses.
// The book's own record (land, `st.field`) comes first: an entry in it stays when the world holds the thing no
// more, with what the party last knew (`last`). What is current is read from the state while the thing is in it.
export const KNOWN_TALKS = L.KNOWN_TALKS; // talks before a person's manner is written down
export const PERSON_LEVELS = ["met", "talked", "known"] as const;
export const GROUP_LEVELS = ["heard", "known", "close"] as const;
export const PLACE_LEVELS = ["heard", "visited"] as const;
/** A person's level as a word: -1 is one only heard of (the three below keep the numbers the "New" marks were kept at). */
export const personLevel = (n: number): string => PERSON_LEVELS[n] || "heard";

/** One way an entry opened: `t` null when the day is not known (a save from before the record). */
export type Opened = { t: number | null; how: string; by?: string; who?: string; at?: string };
/** A rumour kept in the book; `wrong` since the party found out that the talk had it wrong. */
export type News = { id: string; t: number; at: string; k: string; place: string | null; who?: string; good?: string; co?: string; wrong: number | null };
/** Where a thing of the book is when the state does not hold it: past a border, or lost sight of for good. */
export type Away = { how: "far" | "lost"; pv: string | null; land: string; t: number };
type Kept = {
  opened: Opened[];
  news: News[];
  away: Away | null;
  name: string | null; // the name the book kept, for a thing the state holds no more
};
export type PersonCard = Kept & {
  id: string;
  key: string;
  level: number; // index in PERSON_LEVELS, -1 only heard of
  role: string; // the role, "townsfolk" with `trade` its kind
  trade: string | null;
  place: string | null; // home, or null on the road
  placeName: string | null; // the home's name as the book kept it
  mate: boolean; // walks with the party now
  talks: number;
  first: number | null; // the first and the last talk's world time
  last: number | null;
  tier: number | null; // how they regard the party (land `standingOf`), from the first talk
  traits: string[] | null; // their manner, once known
  face: { person: any; people: string } | null; // what their face is drawn from, when the state holds them no more
};
export type GroupCard = Kept & {
  id: string; // "band", "guild", a lord's person id, or `people.<race>`; another province's `band.<province>`, `guild.<province>`
  key: string;
  kind: "band" | "guild" | "lord" | "people";
  level: number; // index in GROUP_LEVELS
  leader: string | null; // the leader's person id, once met
  leaderName: string | null; // their name as the book kept it
  mood: number | null; // the standing number, shown only as its word (land `standingTier`)
  places: string[]; // found places of theirs
};
export type PlaceCard = Kept & {
  id: string;
  key: string;
  site: boolean; // a place of interest (`st.sites`) or a lair rather than a place of the map's list
  boss?: string | null; // a lair: the named monster it belongs to, once the party has stood before it
  lair: string | null; // a lair: who lives there ("robbers" or a pack's family), "" while the party has not seen them
  kind: string;
  level: number; // index in PLACE_LEVELS
  lord: string | null; // whose it is, once visited
  lordName: string | null;
  attitude: number | null; // how a settlement regards the party, once visited
  people: string[]; // people met who live there
  cleared: boolean;
  gone: boolean; // a site or lair that is there no more
};

const SETTLEMENTS = ["town", "village"];
const homeOf = (p: any): string | null => p.place || (p.folk && p.folk.home) || null;
const everyone = (st: any): any[] => [...(st.people || []), ...(st.fighters || []), ...(st.folk || [])];
const record = (st: any, sec: string): Record<string, any> => (st.field && st.field[sec]) || {};
const has = (e: any, how: string): boolean => !!e && (e.opened || []).some((o: Opened) => o.how === how);
const awayOf = (st: any, last: any): Away => {
  const here = (st.province && st.province.id) || null;
  const pv = (last && last.pv) || null;
  return { how: pv !== here ? "far" : "lost", pv, land: (last && last.land) || "", t: Number(last && last.t) || 0 };
};
// the rumours that name this thing, oldest first; one that turned out wrong says since when, and never what the truth is
const newsWhere = (st: any, hit: (n: any) => boolean): News[] =>
  ((st.field && st.field.news) || []).filter(hit).map((n: any) => ({ id: n.id, t: n.t, at: n.at, k: n.k, place: n.place || null, ...(n.who ? { who: n.who } : {}), ...(n.good ? { good: n.good } : {}), ...(n.co ? { co: n.co } : {}), wrong: n.real && n.fixed != null ? n.fixed : null }));
const kept = (e: any): Opened[] => (e ? e.opened.slice().sort((a: Opened, b: Opened) => (a.t ?? -1) - (b.t ?? -1)) : []);

/** Everyone the party has met or heard of, the latest talk first, those only heard of last, then by id. */
export function personCards(st: any): PersonCard[] {
  if (!st) return [];
  const mates = new Set(((st.party && st.party.mates) || []).map((m: any) => m.id));
  const rec = record(st, "people");
  const out: PersonCard[] = [];
  const live = new Set<string>();
  for (const p of everyone(st)) {
    if (!p || !(p.met || rec[p.id])) continue;
    live.add(p.id);
    const e = rec[p.id];
    const seen = p.seen && Number(p.seen.n) > 0 ? p.seen : null;
    const talks = seen ? Number(seen.n) : 0;
    const mate = mates.has(p.id);
    const level = talks >= KNOWN_TALKS || mate || has(e, "known") ? 2 : talks > 0 || has(e, "talked") ? 1 : p.met || has(e, "met") ? 0 : -1;
    out.push({
      id: p.id,
      key: `person:${p.id}`,
      level,
      role: p.role,
      trade: p.role === "townsfolk" && p.folk ? p.folk.kind : null,
      place: mate || level < 0 ? null : homeOf(p),
      placeName: null,
      mate,
      talks,
      first: seen ? Number(seen.first) : null,
      last: seen ? Number(seen.last) : null,
      tier: level >= 1 ? L.standingOf(p.bond).tier : null,
      traits: level >= 2 ? (p.traits || []).slice() : null,
      face: null,
      opened: kept(e), news: newsWhere(st, (n) => n.who === p.id), away: null, name: null,
    });
  }
  for (const [id, e] of Object.entries(rec)) {
    const w = e.last;
    if (live.has(id) || !w) continue;
    const level = has(e, "known") ? 2 : has(e, "talked") ? 1 : has(e, "met") ? 0 : -1;
    out.push({
      id,
      key: `person:${id}`,
      level,
      role: w.role || "townsfolk",
      trade: w.trade || null,
      place: level < 0 ? null : w.home || null,
      placeName: w.homeName || null,
      mate: false,
      talks: w.talks || 0,
      first: w.first ?? null,
      last: w.last ?? null,
      tier: level >= 1 && w.tier != null ? w.tier : null,
      traits: level >= 2 ? (w.traits || []).slice() : null,
      face: { person: { id, role: w.role, sex: w.sex, place: w.home || null, traits: w.traits || [], ...(w.look ? { look: w.look } : {}), ...(w.trade ? { folk: { kind: w.trade, home: w.home, ...(w.fig ? { fig: w.fig } : {}), ...(w.old ? { old: 1 } : {}) } } : {}) }, people: L.raceOf(w.race) },
      opened: kept(e), news: newsWhere(st, (n) => n.who === id), away: awayOf(st, w), name: w.name || null,
    });
  }
  return out.sort((a, b) => Number(b.level >= 0) - Number(a.level >= 0) || (b.last ?? -1) - (a.last ?? -1) || a.id.localeCompare(b.id));
}

const metPerson = (st: any, id: string | null | undefined): boolean => !!id && !!(L.personById(st, id) || {}).met;
const hasMood = (st: any, key: string): boolean => !!(st.standing && st.standing.f && Object.prototype.hasOwnProperty.call(st.standing.f, key));
const groupLevel = (leader: boolean, mood: boolean): number => (leader && mood ? 2 : leader || mood ? 1 : 0);
// the found places a lord holds: a settlement whose node names them its liege, or the castle they sit in
const heldBy = (st: any, lordId: string): string[] =>
  (st.places || []).filter((p: any) => p.found && ((st.econ && st.econ.nodes && st.econ.nodes[p.id] && st.econ.nodes[p.id].liege === lordId) || ((p.kind === "castle" || p.kind === "fortress") && (L.personById(st, lordId) || {}).place === p.id))).map((p: any) => p.id);
const BAND_NEWS = ["raid", "recruit", "swell"];

/** The groups the party knows of: the guild (the party is of it), the band once met, dealt with or talked about by name, a
 *  lord's house once the lord is met or heard of or one of their places found, and a people once one of its settlements is
 *  visited. One left behind a border, or whose number has drifted back to 0, stays. */
export function groupCards(st: any): GroupCard[] {
  if (!st) return [];
  const out: GroupCard[] = [];
  const rec = record(st, "groups");
  const far = Object.entries(record(st, "places")).filter(([id, e]) => e.last && !L.bookLive(st, "places", id));
  const put = (id: string, kind: GroupCard["kind"], leaderId: string | null, moodKey: string | null, places: string[]) => {
    const e = rec[id];
    const leader = metPerson(st, leaderId);
    const mood = moodKey !== null && (hasMood(st, moodKey) || leader || has(e, "dealt"));
    const about = kind === "band" ? (n: any) => BAND_NEWS.includes(n.k) : kind === "lord" ? (n: any) => n.who === id : () => false;
    out.push({
      id, key: `group:${id}`, kind, level: moodKey === null ? (places.length ? 1 : 0) : groupLevel(leader, mood), leader: leader ? leaderId : null, leaderName: null, mood: mood && moodKey !== null ? L.factionStanding(st, moodKey) : null, places,
      opened: kept(e), news: newsWhere(st, about).filter((n) => kind !== "band" || !n.place || !!L.placeById(st, n.place)), away: null, name: null,
    });
  };
  const guild = st.guild || {};
  const master = (st.people || []).find((p: any) => p.role === "guildmaster");
  const hall = guild.place ? L.placeById(st, guild.place) : null;
  put(L.bookKey(st, "guild"), "guild", master ? master.id : null, "guild", hall && hall.found ? [hall.id] : []);
  const band = st.band;
  const bandId = L.bookKey(st, "band");
  if (band && (rec[bandId] || metPerson(st, band.leader) || hasMood(st, "band"))) put(bandId, "band", band.leader || null, "band", []);
  for (const lord of (st.people || []).filter((p: any) => p.role === "lord")) {
    const places = heldBy(st, lord.id);
    if (rec[lord.id] || lord.met || places.length || hasMood(st, lord.id)) put(lord.id, "lord", lord.id, lord.id, places);
  }
  // left behind: another province's band and guild hall, a lord of another land
  for (const [id, e] of Object.entries(rec)) {
    const w = e.last;
    if (!w || id.startsWith("people.") || L.bookLive(st, "groups", id)) continue;
    const kind = (["band", "guild"] as const).find((k) => id === k || id.startsWith(`${k}.`)) || "lord";
    const leader = has(e, "leader");
    const mood = leader || has(e, "dealt");
    out.push({
      id, key: `group:${id}`, kind, level: groupLevel(leader, mood), leader: leader ? w.leader || null : null, leaderName: w.leaderName || null, mood: mood ? Number(w.mood) || 0 : null,
      places: kind === "guild" ? (w.home ? [w.home] : []) : kind === "band" ? [] : far.filter(([, x]) => x.last.lord === id).map(([pid]) => pid),
      opened: kept(e), news: kind !== "lord" ? [] : newsWhere(st, (n) => n.who === id), away: awayOf(st, w), name: (kind === "guild" ? w.homeName : w.name) || null,
    });
  }
  const visited = new Set<string>((st.party && st.party.visited) || []);
  for (const race of L.RACES as string[]) {
    const places = (st.places || []).filter((p: any) => SETTLEMENTS.includes(p.kind) && L.raceOf(p.race) === race && p.found);
    const old = far.filter(([, x]) => x.last.race === race).map(([pid]) => pid);
    if (rec[`people.${race}`] || places.some((p: any) => visited.has(p.id))) put(`people.${race}`, "people", null, null, [...places.map((p: any) => p.id), ...old]);
  }
  return out;
}

/** The places found on the map, the places of interest and the lairs seen, those the party has been to first; then what the
 *  world holds no more, and other provinces' places. */
export function placeCards(st: any): PlaceCard[] {
  if (!st) return [];
  const visited = new Set<string>((st.party && st.party.visited) || []);
  const people = everyone(st).filter((p: any) => p && p.met);
  const rec = record(st, "places");
  const book = record(st, "people");
  const out: PlaceCard[] = [];
  const base = (id: string) => ({ id, key: `place:${id}`, lair: null, lord: null, lordName: null, attitude: null, people: [] as string[], cleared: false, gone: false, opened: kept(rec[id]), news: newsWhere(st, (n) => n.place === id), away: null, name: null });
  for (const p of st.places || []) {
    if (!p.found) continue;
    const been = visited.has(p.id) || has(rec[p.id], "visited");
    const plate: any = been ? L.placePlate(st, p.id) : null;
    const gone = been ? Object.keys(book).filter((id) => book[id].last && book[id].last.home === p.id && has(book[id], "met") && !L.personById(st, id)) : [];
    out.push({
      ...base(p.id),
      site: false,
      kind: p.kind,
      level: been ? 1 : 0,
      lord: plate && plate.lord ? plate.lord : been && (p.kind === "castle" || p.kind === "fortress") ? ((st.people || []).find((x: any) => x.role === "lord" && x.place === p.id) || {}).id || null : null,
      attitude: been && SETTLEMENTS.includes(p.kind) ? L.placeAttitude(st, p.id) : null,
      people: been ? [...people.filter((x: any) => homeOf(x) === p.id).map((x: any) => x.id), ...gone] : [],
      cleared: !!p.cleared,
    });
  }
  for (const s of st.sites || []) {
    if (!s.found) continue;
    // `gone` without a search: a cart left on the road that was there only for a while
    out.push({ ...base(s.id), site: true, kind: s.kind, level: s.used || has(rec[s.id], "searched") ? 1 : 0, name: s.name || null, gone: !!s.gone });
  }
  for (const l of st.lairs || []) {
    if (!l.found) continue;
    const seen = has(rec[l.id], "seen");
    out.push({ ...base(l.id), site: true, kind: "lair", lair: seen ? lairOf(l.foe) : "", boss: L.lairBossKnown(st, l), level: seen ? 1 : 0 });
  }
  for (const [id, e] of Object.entries(rec)) {
    const w = e.last;
    if (!w || L.bookLive(st, "places", id)) continue;
    const lair = w.kind === "lair";
    const been = has(e, lair ? "seen" : w.site ? "searched" : "visited");
    const away = awayOf(st, w);
    out.push({
      ...base(id),
      site: lair || !!w.site,
      kind: w.kind || "ruins",
      level: been ? 1 : 0,
      lair: lair ? (been ? w.foe || "" : "") : null,
      boss: lair && been ? w.boss || null : null,
      lord: been ? w.lord || null : null,
      lordName: been ? w.lordName || null : null,
      attitude: been && w.att != null ? w.att : null,
      people: been ? Object.keys(book).filter((x) => book[x].last && book[x].last.home === id && has(book[x], "met")) : [],
      cleared: !!w.cleared || has(e, "cleared"),
      gone: has(e, "gone") || (away.how === "lost" && !has(e, "cleared")),
      away,
      name: lair ? null : w.name || null,
    });
  }
  return out.sort((a, b) => Number(!!a.away) - Number(!!b.away) || b.level - a.level || Number(a.site) - Number(b.site) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}
const lairOf = (foe: any): string => (foe && foe.kind === "robbers" ? "robbers" : (foe && foe.family) || "wolves");

/** Every entry of the book with its level, for the new marks and the dock's dot. */
export function bookEntries(st: any): Seen[] {
  if (!st) return [];
  return [...bookCards(st).map((c) => ({ key: c.id, level: c.level })), ...personCards(st), ...groupCards(st), ...placeCards(st)].map((c) => ({ key: c.key, level: c.level }));
}

/** An entry about a person: their page is in the Journal's People, the rest is in Knowledge. */
export const isPersonKey = (key: string): boolean => key.startsWith("person:");

/** The key of the player's note on an entry (land `setNote`): the entry's own, a creature's with its section before it. */
export const noteKey = (key: string): string => (key.includes(":") ? key : `creature:${key}`);
export const noteOf = (st: any, key: string): string => (st && st.field && st.field.notes && st.field.notes[noteKey(key)]) || "";

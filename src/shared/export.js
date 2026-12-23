// Freemarch, the export plugin: the campaign as one Roleplay world package (the export).
// `GET /export/<save>/roleplay` reads the save's files and answers one `vertep.world-package` v1 JSON, which the page
// downloads as a file; the player imports it in Roleplay to go on with the story as text. Nothing is written, no model is
// called, nothing links back: the package is a one-time copy (no bridge). Code decides every word that goes in: the
// model's words are only those already in the save (`words.json`, `memory.json`, `book.json`).
//
// The contract: Molfar.Vertep-Roleplay `docs/WORLD-PACKAGE.md` at 57dd4de (the fixture, kept as
// `test/fixtures/world-package-v1.json`), with the tighter limits and the closed `relation` words of the same doc at
// d45803c (the commit that built Roleplay's importer). Decisions:
// - only the party's companions become cards, in a group with `generationMode: "narrator"`; the chat opens with the
//   group and the hero as the persona;
// - everyone else the party met becomes a person of the world; people never met are left out;
// - a secret goes into the package's lorebook as an entry known only to its keeper, never into a card's text;
// - the story so far is the memory's weekly chapters, put together by code; the first message is a plain scene by code;
// - portraits the player gave (`portraits.json`) travel inside as data URLs;
// - the sheet reaches a card only as words of closed tables (the design notes section 0), never as a number,
//   and there is no "Abilities" section;
// - money, prices, dice, danger, code clocks and the encyclopedia stay out.
//
// Copies (plugins are ES modules without imports; a fix at the source is made here by hand):
// - `compileProfile`, `textHash` and the field tables: Molfar.Vertep-Roleplay 57dd4de, src/lib/profile.ts (to plain JS).
// - The Roleplay event ids: Molfar.Vertep-Roleplay 57dd4de, plugins/relations/plugin.js, EVENT_ROWS (ids only).
// - From this repository, plugins/land/plugin.js at a4cb6a7: `profileOf` (as `profileOfPerson`, names through
//   `words.json`), `TIE_WORDS`, the role, trait and place-kind words of `T`, `termOf`, `SKILL_NAMES`, `CALLINGS` (skills
//   only), `FIGHTER_CALLINGS`, `standingOf` and `TIER_WORDS`, `clockOf`, the terrain words.

export const FORMAT = "vertep.world-package";
export const VERSION = 1;
// What Roleplay keeps (WORLD-PACKAGE.md at d45803c, tighter than 57dd4de where they differ) and the profile's own limits
// (DATA-FORMATS.md, "The profile": text 1500, backstory 3000, lists 12 x 120).
export const LIMITS = {
  sourceApp: 40, sourceTitle: 120, personaName: 80, cards: 24, entries: 600, worldName: 60, worldDescription: 300,
  entities: 300, entityName: 80, aliases: 6, alias: 80, entityText: 3000, fronts: 8, frontName: 80, frontGoal: 300,
  scenario: 4000, firstMessage: 6000, groupName: 80, members: 12, bytes: 20 * 1024 * 1024,
  profileText: 1500, backstory: 3000, listItems: 12, listItem: 120,
};
export const KEY = /^[A-Za-z0-9_-]{1,40}$/;
const SAVE_ID = /^[a-z][a-z0-9]{0,19}$/;
export const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/; // as the battle plugin keeps them
const DAY = 1440;

const text = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, num(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const langOf = (l) => (l === "uk" ? "uk" : "en");
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const bad = (status, error) => ({ status, json: { error } });
/** A list item of the profile: one line, at most 120 characters, cut at a word when it must be cut. */
function item(s) {
  const t = text(s, 1000);
  if (t.length <= LIMITS.listItem) return t;
  const cut = t.slice(0, LIMITS.listItem - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > 60 ? cut.slice(0, sp) : cut).replace(/[,;:.\s]+$/, "")}…`;
}

// ---------- compileProfile (copied from Molfar.Vertep-Roleplay 57dd4de, src/lib/profile.ts) ----------
const APPEARANCE = [
  ["face", "Face"], ["eyes", "Eyes"], ["hair", "Hair"], ["body", "Body"], ["height", "Height"], ["weight", "Weight"],
  ["measurements", "Measurements"], ["skin", "Skin"],
  ["marks", "Marks and scars"], ["attire", "Attire"], ["voice", "Voice"], ["scent", "Scent"], ["other", "Other"],
];
const LISTS = [
  ["strengths", "Strengths"], ["flaws", "Flaws"], ["traits", "Traits"], ["values", "Values"],
  ["fears", "Fears"], ["wishes", "Wishes"], ["secrets", "Secrets"],
  ["petPeeves", "Pet peeves"], ["guiltyPleasures", "Guilty pleasures"], ["coreBeliefs", "Core beliefs"],
];
const BEHAVIORS = [
  ["speech", "Speech"], ["quirks", "Quirks"], ["habits", "Habits"], ["motivations", "Motivations"], ["social", "Socially"],
  ["underStress", "Under stress"], ["bodyLanguage", "Body language"], ["hobbies", "Hobbies"],
];
const GOALS = [
  ["life", "Life goal"], ["shortTerm", "Short-term goal"], ["career", "Career goal"], ["growth", "Wants to grow"],
  ["relationships", "Relationship goal"], ["unfinished", "Unfinished business"],
];
const BACKGROUND = [
  ["birthplace", "Birthplace"], ["nationality", "Nationality"], ["ethnicity", "Ethnicity"], ["culture", "Culture"],
  ["socialClass", "Social class"], ["location", "Lives in"], ["living", "Living conditions"], ["neighborhood", "Neighborhood"],
];
const CIRCLES = [["circle", "Social circle"], ["politics", "Political views"], ["religion", "Religious beliefs"]];
const SEXUALITY = [
  ["orientation", "Orientation"], ["romantic", "Romantic orientation"], ["relationshipStyle", "Relationship style"],
  ["libido", "Libido"], ["position", "Position"], ["experience", "Experience"],
];
const str = (v) => (typeof v === "string" ? v : "");
const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const filled = (v) => str(v).trim();
const joined = (v) => list(v).map((x) => x.trim()).filter(Boolean).join(", ");
function lines(rows, bag, value) {
  const b = isObj(bag) ? bag : {};
  return rows.map(([id, label]) => [label, value(b[id])]).filter(([, v]) => v).map(([label, v]) => `${label}: ${v}`);
}
const block = (...groups) => groups.map((g) => g.join("\n")).filter(Boolean).join("\n\n");
const hasAny = (bag, keys) => {
  const b = isObj(bag) ? bag : {};
  return keys.some((k) => (Array.isArray(b[k]) ? joined(b[k]) : filled(b[k])) !== "");
};
const CIRCLE_KEYS = ["affiliations", ...CIRCLES.map(([k]) => k)];
function sectionOn(p, id) {
  const set = isObj(p.sections) ? p.sections[id] : undefined;
  if (typeof set === "boolean") return set;
  if (id === "sexuality") return isObj(p.sexuality) && p.sexuality.enabled === true;
  if (id === "trauma") return hasAny(p.trauma, ["experiences", "triggers", "coping"]);
  if (id === "circles") return hasAny(p.background, CIRCLE_KEYS);
  return true;
}
function profileName(p, index = 0) {
  const id = isObj(p.identity) ? p.identity : {};
  const name = [filled(id.title), filled(id.first), filled(id.family)].filter(Boolean).join(" ");
  return name || list(id.nicknames).map((x) => x.trim()).find(Boolean) || `Character ${index + 1}`;
}
const castOf = (p) => (Array.isArray(p.cast) ? p.cast.filter(isObj) : []);
export function compileProfile(p) {
  const cast = castOf(p)
    .map((m, i) => ({ name: profileName(m, i + 1), ...compileOne(m) }))
    .filter((m) => m.description || m.personality);
  if (!cast.length) return compileOne(p);
  const all = [{ name: profileName(p), ...compileOne({ ...p, notes: {} }) }, ...cast];
  const notes = isObj(p.notes) ? p.notes : {};
  const join = (key) => [...all.filter((m) => m[key]).map((m) => `### ${m.name}\n${m[key]}`), filled(notes[key])].filter(Boolean).join("\n\n");
  return { description: join("description"), personality: join("personality") };
}
function partsOf(p) {
  const id = isObj(p.identity) ? p.identity : {};
  const name = [filled(id.title), filled(id.first), filled(id.family)].filter(Boolean).join(" ");
  const gender = [filled(id.gender), filled(id.pronouns) && `(${filled(id.pronouns)})`].filter(Boolean).join(" ");
  const identity = [
    name && `Full name: ${name}`,
    joined(id.nicknames) && `Also called: ${joined(id.nicknames)}`,
    filled(id.occupation) && `Occupation: ${filled(id.occupation)}`,
    filled(id.age) && `Age: ${filled(id.age)}`,
    filled(id.birthday) && `Birthday: ${filled(id.birthday)}`,
    gender && `Gender: ${gender}`,
  ].filter(Boolean);
  const on = (s) => sectionOn(p, s);
  const bg = isObj(p.background) ? p.background : {};
  const background = on("background") ? [...lines(BACKGROUND, bg, filled), filled(bg.summary) && `Backstory: ${filled(bg.summary)}`].filter(Boolean) : [];
  const circles = on("circles") ? [joined(bg.affiliations) && `Affiliations: ${joined(bg.affiliations)}`, ...lines(CIRCLES, bg, filled)].filter(Boolean) : [];
  const tr = isObj(p.trauma) ? p.trauma : {};
  const trauma = on("trauma")
    ? [joined(tr.experiences) && `Trauma: ${joined(tr.experiences)}`, joined(tr.triggers) && `Triggered by: ${joined(tr.triggers)}`, filled(tr.coping) && `Copes by: ${filled(tr.coping)}`].filter(Boolean)
    : [];
  const rel = !on("relationships") ? [] : (p.relationships || [])
    .filter((r) => str(r.name).trim())
    .map((r) => `- ${str(r.name).trim()}${str(r.relation).trim() ? ` (${str(r.relation).trim()})` : ""}${str(r.notes).trim() ? `: ${str(r.notes).trim()}` : ""}`);
  const sx = isObj(p.sexuality) ? p.sexuality : {};
  const sexuality = on("sexuality")
    ? [
        ...lines(SEXUALITY, sx, filled),
        joined(sx.turnOns) && `Turn-ons: ${joined(sx.turnOns)}`,
        joined(sx.turnOffs) && `Turn-offs: ${joined(sx.turnOffs)}`,
        joined(sx.kinks) && `Kinks: ${joined(sx.kinks)}`,
        filled(sx.boundaries) && `Boundaries: ${filled(sx.boundaries)}`,
        filled(sx.notes) && `Intimacy notes: ${filled(sx.notes)}`,
      ].filter(Boolean)
    : [];
  const notes = isObj(p.notes) ? p.notes : {};
  const part = (s, rows, bag, value) => (on(s) ? lines(rows, bag, value) : []);
  return {
    description: [
      { title: "Identity", lines: identity },
      { title: "Appearance", lines: part("appearance", APPEARANCE, p.appearance, filled) },
      { title: "Background", lines: background },
      { title: "Circles", lines: circles },
      { title: "Relationships", lines: rel.length ? ["Relationships:", ...rel] : [] },
      { title: "Notes", lines: [filled(notes.description)].filter(Boolean) },
    ],
    personality: [
      { title: "Personality", lines: part("personality", LISTS, p.lists, joined) },
      { title: "Behaviors", lines: part("behaviors", BEHAVIORS, p.behaviors, filled) },
      { title: "Goals", lines: part("goals", GOALS, p.goals, filled) },
      { title: "Trauma", lines: trauma },
      { title: "Sexuality", lines: sexuality },
      { title: "Notes", lines: [filled(notes.personality)].filter(Boolean) },
    ],
  };
}
const plain = (parts) => block(...parts.map((x) => x.lines));
function compileOne(p) {
  const parts = partsOf(p);
  return { description: plain(parts.description), personality: plain(parts.personality) };
}
/** One text for a persona: both halves of the profile (Roleplay's `compileProfileText`). */
export const compileProfileText = (p) => {
  const c = compileProfile(p);
  return [c.description, c.personality].filter(Boolean).join("\n\n");
};
/** FNV-1a over both texts, as Roleplay stamps a profile that wrote the card (`compiled.hash`). */
export function textHash(description, personality) {
  let h = 0x811c9dc5;
  const t = `${description}\u0000${personality}`;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

// ---------- the soul's events Roleplay knows (ids of EVENT_ROWS, copied, see above) ----------
// A trigger or value of this game's own event (`went_hungry`, the heart's `flirted` ...) is left out of the card.
export const ROLEPLAY_EVENTS = ["kept_promise", "broke_promise", "told_truth", "caught_lying", "shared_secret", "kept_her_secret", "betrayed_secret", "manipulated_her", "abandoned_her", "respected_limit", "pushed_limit", "introduced_self", "shared_vulnerability", "owned_mistake", "compliment", "shared_laughter", "remembered_detail", "gift", "cold_shoulder", "teased_her", "confessed_feelings", "shared_meal", "shared_victory", "checked_on_her", "thanked_her", "invited_her", "shared_interest", "long_talk", "surprise_gesture", "inside_joke", "pet_name", "shared_routine", "promised_future", "gave_order", "asked_her_advice", "deferred_to_her", "overruled_her", "protected_her_standing", "humiliated_her", "impressed_her", "taught_her", "acted_cowardly", "stood_ground", "trusted_task", "took_blame", "boasted", "gentle_touch", "unwanted_touch", "flirt", "kiss", "tender_kiss", "hug", "intimacy", "rejected_advance", "held_hands", "lingering_look", "danced_together", "cuddled", "gave_massage", "slept_beside", "raised_voice", "insult", "threat", "fair_argument", "apology", "attacked_her", "jealous_scene", "forgave_her", "ultimatum", "hinted_leverage", "silent_treatment", "made_up", "unfaithful", "broke_up", "protected_her", "cared_for_kin", "tended_her", "ignored_her_need", "comforted_her", "kept_company", "nursed_her", "shared_grief", "sacrificed_for_her", "met_family", "moved_in", "novelty", "danger", "other"];
const DISPOSITION = ["trust", "comfort", "attraction", "respect", "affection"];
const SOUL_STATS = [...DISPOSITION, "excitement", "arousal", "hostility"];

/**
 * The live attitude (`bond`, Roleplay's play scale -100..100) as the soul's `start` (-20..20). Roleplay seeds a new
 * chat's state from `start` one to one, so a small number is kept as it is and only the far end is pressed in: up to
 * 10 either way unchanged, and 10..100 squeezed into 10..20 (a ninth of each point past 10), rounded. A stranger stays
 * a stranger, a bond of 20 (where steady contracts take a guild master in two months) starts at 11, the routine cap of
 * 40 at 13, a sworn friend at 100 at the ceiling of 20; the order between two people is never turned around.
 * `hostility` (0..100, a hostile class only) is the same scale in both and goes as it is.
 */
export function startOf(bond, cls) {
  const b = isObj(bond) ? bond : {};
  const press = (v) => {
    const a = Math.abs(clamp(v, -100, 100));
    const out = a <= 10 ? a : 10 + (a - 10) / 9;
    return Math.round(Math.sign(num(v)) * out) || 0;
  };
  const out = Object.fromEntries(DISPOSITION.map((k) => [k, clamp(press(b[k]), -20, 20)]));
  if (cls === "hostile") out.hostility = Math.round(clamp(b.hostility, 0, 100));
  return out;
}

// A soul with no bond yet (an old save): its own seed, already on the start scale.
const seedOf = (s) => {
  const st = isObj(s.start) ? s.start : {};
  const out = Object.fromEntries(DISPOSITION.map((k) => [k, Math.round(clamp(st[k], -20, 20))]));
  if (s.class === "hostile") out.hostility = Math.round(clamp(st.hostility, 0, 100));
  return out;
};

// ---------- words (copied from land at a4cb6a7 where named, see above; the rest are this plugin's closed tables) ----------
const T = {
  en: {
    kind: { town: "town", village: "village", castle: "castle", fortress: "border fort", ruins: "ruins", dungeon: "dungeon entrance", camp: "camp" },
    role: { lord: "lord", guildmaster: "guild master", head: "village head", bandit: "band leader", traveller: "traveller", fighter: "fighter", townsfolk: "townsfolk" },
    trait: { greedy: "greedy", honest: "honest", proud: "proud", fearful: "fearful", cunning: "cunning", kind: "kind", stubborn: "stubborn", bitter: "bitter", jovial: "jovial", devout: "devout", curious: "curious", cold: "cold" },
    land: { ".": "open fields", f: "forest", h: "hills", s: "marsh", m: "mountains", "^": "rock", w: "water" },
  },
  uk: {
    kind: { town: "містечко", village: "село", castle: "замок", fortress: "прикордонний форт", ruins: "руїни", dungeon: "вхід до підземелля", camp: "табір" },
    role: { lord: "лорд", guildmaster: "голова гільдії", head: "староста", bandit: "ватажок", traveller: "мандрівник", fighter: "боєць", townsfolk: "містянин" },
    trait: { greedy: "жадібний", honest: "чесний", proud: "гордий", fearful: "боязкий", cunning: "хитрий", kind: "добрий", stubborn: "впертий", bitter: "озлоблений", jovial: "життєрадісний", devout: "побожний", curious: "допитливий", cold: "холодний" },
    land: { ".": "поля", f: "ліс", h: "пагорби", s: "болота", m: "гори", "^": "скелі", w: "вода" },
  },
};
const termOf = (st, group, key) => {
  const t = st && st.terms && st.terms[langOf(st.lang)];
  const v = t && t[group] && t[group][key];
  return typeof v === "string" && v ? v : null;
};
const roleName = (st, role) => termOf(st, "role", role) || T[langOf(st.lang)].role[role] || role || "";
const traitName = (st, trait) => termOf(st, "trait", trait) || T[langOf(st.lang)].trait[trait] || trait;
const kindName = (st, kind) => termOf(st, "kind", kind) || T[langOf(st.lang)].kind[kind] || kind || "";
const TIE_WORDS = {
  en: { rival: "rival", pact: "ally", kin: "kin", patron: "patron", client: "protégé", vassal: "liege lord", liege: "vassal", guild: "the Adventurers' Guild", household: "the household of {name}", band: "{name}", rank: "the Adventurers' Guild, rank {rank}" },
  uk: { rival: "суперник", pact: "союзник", kin: "родич", patron: "покровитель", client: "підопічний", vassal: "сюзерен", liege: "васал", guild: "Гільдія шукачів пригод", household: "двір {name}", band: "{name}", rank: "Гільдія шукачів пригод, ранг {rank}" },
};
const TIER_WORDS = {
  en: ["sworn enemy", "hostile", "unfriendly", "cold", "wary", "neutral", "friendly", "warm", "trusted", "devoted", "sworn friend"],
  uk: ["заклятий ворог", "ворожий", "неприязний", "холодний", "насторожений", "нейтральний", "приязний", "теплий", "довірений", "відданий", "побратим"],
};
// land's `standingOf` (RULES.soul tiers 5, tierStep 20): (trust + respect + affection) / 3 in sections of 20 each way
export function tierOf(bond) {
  const w = (num(bond && bond.trust) + num(bond && bond.respect) + num(bond && bond.affection)) / 3;
  const tier = Math.min(5, Math.floor(Math.min(Math.abs(w), 100) / 20));
  return w < 0 ? -tier : tier;
}
// land's SKILL_NAMES (a4cb6a7)
const SKILL_NAMES = {"blades": {"en": "Swords", "uk": "Мечі"}, "axes": {"en": "Axes", "uk": "Сокири"}, "maces": {"en": "Maces and hammers", "uk": "Булави й молоти"}, "twohanded": {"en": "Two-handed weapons", "uk": "Дворучна зброя"}, "polearms": {"en": "Polearms", "uk": "Древкова зброя"}, "knives": {"en": "Knives", "uk": "Ножі"}, "brawl": {"en": "Brawling", "uk": "Кулачний бій і боротьба"}, "bows": {"en": "Bows", "uk": "Луки"}, "crossbows": {"en": "Crossbows", "uk": "Арбалети"}, "thrown": {"en": "Thrown weapons", "uk": "Метальна зброя"}, "shields": {"en": "Shields", "uk": "Щити"}, "armour": {"en": "Heavy armour", "uk": "Важка броня"}, "evasion": {"en": "Evasion", "uk": "Ухиляння"}, "fire": {"en": "Fire", "uk": "Вогонь"}, "water": {"en": "Water and frost", "uk": "Вода й холод"}, "earth": {"en": "Earth", "uk": "Земля"}, "air": {"en": "Air and storm", "uk": "Повітря й буря"}, "arcana": {"en": "Wards", "uk": "Обереги"}, "curses": {"en": "Curses", "uk": "Прокляття"}, "leadership": {"en": "Leadership", "uk": "Проводир"}, "tactics": {"en": "Tactics", "uk": "Тактика"}, "scouting": {"en": "Scouting", "uk": "Розвідка"}, "survival": {"en": "Survival", "uk": "Виживання"}, "hunting": {"en": "Hunting", "uk": "Полювання"}, "cooking": {"en": "Cooking", "uk": "Куховарство"}, "taming": {"en": "Animal handling", "uk": "Дресирування"}, "healing": {"en": "Healing", "uk": "Лікування"}, "herbalism": {"en": "Herbalism", "uk": "Травництво"}, "alchemy": {"en": "Alchemy", "uk": "Алхімія"}, "smithing": {"en": "Smithing", "uk": "Ковальство"}, "tailoring": {"en": "Leather and cloth", "uk": "Чинбарство й шиття"}, "haggling": {"en": "Haggling", "uk": "Торг"}, "oratory": {"en": "Oratory", "uk": "Красномовство"}, "intimidation": {"en": "Intimidation", "uk": "Залякування"}, "deceit": {"en": "Deceit", "uk": "Обман"}, "music": {"en": "Music and tales", "uk": "Музика й оповідь"}, "stealth": {"en": "Stealth", "uk": "Скрадання"}, "thievery": {"en": "Thievery", "uk": "Злодійство"}, "lore": {"en": "Antiquity", "uk": "Старовина"}, "bestiary": {"en": "Bestiary", "uk": "Бестіарій"}, "rites": {"en": "Rites", "uk": "Обряди"}};
// land's CALLINGS, the skills only, and FIGHTER_CALLINGS (a4cb6a7): a companion with no sheet yet has the start one
const CALLING_SKILLS = { farmhand: { survival: 1 }, hunter: { bows: 1, scouting: 1 }, deserter: { polearms: 1, stealth: 1 }, novice: { healing: 1, lore: 1 }, peddler: { haggling: 1 }, sellsword: { blades: 1, shields: 1 }, bastard: { leadership: 1 }, witch: { arcana: 1 } };
const FIGHTER_CALLINGS = { line: "sellsword", spear: "deserter", arch: "hunter", mage: "witch", skirm: "peddler" };

// The sheet in words (CHARACTER-SHEET.md section 0, "The sheet, translated into the profile on export"): the same value
// always gives the same phrase. Ukrainian phrases are nouns or impersonal, so no word marks a gender.
const ATTR_WORDS = {
  en: { mig: ["very strong", "weak of arm"], agi: ["quick and nimble", "clumsy"], end: ["tireless, hard to wear down", "tires quickly"], wit: ["sharp-witted", "slow to see through a trick"], pre: ["a commanding presence", "easily overlooked"], wil: ["iron-willed", "easily shaken"] },
  uk: { mig: ["велика сила", "слабкі руки"], agi: ["спритність і швидкість", "незграбність"], end: ["невтомність", "швидка втома"], wit: ["гострий розум", "хитрощі розгадує повільно"], pre: ["владна постава", "непримітність"], wil: ["залізна воля", "хитка воля"] },
};
export const ATTR_HIGH = 7; // an attribute at 7 or more is a strength
export const ATTR_LOW = 2; // at 2 or less a flaw
const RANK_WORDS = { en: ["", "some training", "practised", "skilled", "expert", "a master"], uk: ["", "трохи навчання", "практика", "вправність", "майстерність", "досконалість"] };
const CALLING_WORDS = {
  en: {
    farmhand: ["Farmhand", "labourer", "Once a hired hand on other people's fields, now on the road."],
    hunter: ["Hunter", "woodsfolk", "Once a hunter of the woods, now on the road with a bow."],
    deserter: ["Deserter", "former levy soldier", "Left a lord's levy and never went back."],
    novice: ["Novice of a shrine", "former novice", "Once a novice of a shrine, now out in the world."],
    peddler: ["Peddler", "trader", "Once a peddler going from village to village."],
    sellsword: ["Sellsword", "sellsword", "A sword for hire, and has been for years."],
    bastard: ["Lord's bastard", "noble-born, unacknowledged", "A lord's child born out of wedlock, with no inheritance and no place at court."],
    witch: ["Hedge witch", "village healer", "Learned charms and cures in the backwoods."],
  },
  uk: {
    farmhand: ["Наймит", "наймити", "Колись наймит на чужих полях, тепер у дорозі."],
    hunter: ["Мисливець", "лісовий люд", "Колись лісовий мисливець, тепер у дорозі з луком."],
    deserter: ["Дезертир", "колишнє ополчення", "Утеча з лордового ополчення, і дороги назад немає."],
    novice: ["Послушник", "колишні послушники", "Колись послух при святині, тепер мандри світом."],
    peddler: ["Крамар", "торговий люд", "Колись мандрівна торгівля від села до села."],
    sellsword: ["Найманець", "наймані мечі", "Меч за плату, і вже не перший рік."],
    bastard: ["Бастард", "панська кров без визнання", "Позашлюбна дитина лорда, без спадку й без місця при дворі."],
    witch: ["Знахар", "сільські знахарі", "Замовляння й ліки з лісової глушини."],
  },
};
const WOUND_WORDS = {
  en: { light: "a fresh light wound", serious: "a serious wound, still healing", grave: "a grave wound", scars: "old scars that never fully healed", trauma: "a grave wound" },
  uk: { light: "свіжа легка рана", serious: "тяжка рана, що ще гоїться", grave: "небезпечна рана", scars: "старі шрами, що так і не загоїлися до кінця", trauma: "небезпечна рана" },
};
const SEX_WORDS = { en: { f: ["female", "she/her", "she"], m: ["male", "he/him", "he"] }, uk: { f: ["жінка", "вона", "she"], m: ["чоловік", "він", "he"] } };
const LEADER_WORDS = { en: "the leader of the party they travel with", uk: "ватажок загону, з яким у дорозі" };

// ---------- names (as the page shows them: the model's words over the plain ones) ----------
const peopleOf = (st) => [...(st.people || []), ...(st.fighters || []), ...(st.folk || [])];
const personById = (st, id) => peopleOf(st).find((p) => p && p.id === id) || null;
const placeById = (st, id) => (st.places || []).find((p) => p.id === id) || null;
const siteById = (st, id) => (st.sites || []).find((p) => p.id === id) || null;
const wordsOf = (words, group, id) => (words && isObj(words[group]) && isObj(words[group][id]) ? words[group][id] : null);
const personName = (words, p) => text((wordsOf(words, "people", p.id) || {}).name || p.name, 80);
const placeName = (words, p) => text((wordsOf(words, "places", p.id) || {}).name || p.name, 80);
// the model's band words name the start province's band; another province's goes by its own (as the page's)
const startBand = (st) => { const pv = st.province || {}; return !(pv.id && pv.world && pv.id !== pv.world.start); };
const bandName = (st, words) => text((startBand(st) && words && words.band && words.band.name) || (st.band && st.band.name), 80);
const heroName = (st) => text(st.party && st.party.name, 40) || (langOf(st.lang) === "uk" ? "Герой" : "The hero");
function nameOfId(st, words, id) {
  const p = personById(st, id);
  if (p) return personName(words, p);
  const pl = placeById(st, id);
  if (pl) return placeName(words, pl);
  const s = siteById(st, id);
  if (s) return text(s.name, 80);
  if (st.band && st.band.id === id) return bandName(st, words);
  return "";
}
/** The name of the world: the province the party stands in, as the model named it (the start province) or plainly. */
export function worldName(st, words) {
  const away = !!(st.province && st.province.world && st.province.world.start && st.province.id && st.province.id !== st.province.world.start);
  const named = !away && words && words.province && typeof words.province.name === "string" ? words.province.name : "";
  return text(named || (st.province && st.province.name) || "Freemarch", LIMITS.worldName);
}
const worldBlurb = (st, words) => {
  const away = !!(st.province && st.province.world && st.province.world.start && st.province.id && st.province.id !== st.province.world.start);
  return away ? "" : text(words && words.province && words.province.blurb, LIMITS.worldDescription);
};

// ---------- profiles ----------
// land's `profileOf` (a4cb6a7), with the names the page shows: the name, the occupation from the role, where they live,
// their groups and their ties, the card traits as words.
export function profileOfPerson(st, words, person) {
  const l = langOf(st.lang);
  const W = TIE_WORDS[l];
  const nm = (id) => text(nameOfId(st, words, id), 120);
  const fill = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] || "");
  const out = { v: 1, identity: { first: item(personName(words, person)), occupation: item(roleName(st, person.role)) } };
  const background = {};
  if (person.place) background.location = item(nm(person.place));
  if (person.place && person.role !== "traveller") background.birthplace = background.location;
  const groups = [];
  if (person.faction === "guild") groups.push(W.guild);
  if (person.faction === "band") groups.push(fill(W.band, { name: bandName(st, words) }));
  const liege = (person.ties || []).find((t) => t.kind === "vassal");
  if (person.role === "lord" && person.place) groups.push(fill(W.household, { name: nm(person.id) }));
  if (liege) groups.push(fill(W.household, { name: nm(liege.to) }));
  if (person.fighter && person.fighter.rank) groups.push(fill(W.rank, { rank: person.fighter.rank }));
  if (groups.length) background.affiliations = groups.map(item).slice(0, LIMITS.listItems);
  if (Object.keys(background).length) out.background = background;
  const rows = (person.ties || []).map((t) => ({ name: nm(t.to), relation: W[t.kind] || t.kind }));
  for (const o of st.people || []) for (const t of o.ties || []) if (t.to === person.id && !["rival", "pact", "kin"].includes(t.kind)) rows.push({ name: nm(o.id), relation: t.kind === "patron" ? W.client : t.kind === "vassal" ? W.liege : t.kind });
  const named = rows.filter((r) => r.name);
  if (named.length) out.relationships = named.slice(0, LIMITS.listItems).map((r) => ({ name: item(r.name), relation: item(r.relation), notes: "" }));
  if ((person.traits || []).length) out.lists = { traits: person.traits.map((t) => item(traitName(st, t))).slice(0, LIMITS.listItems) };
  return out;
}
const put = (bag, key, v, max) => {
  const t = text(v, max || LIMITS.profileText);
  if (t) bag[key] = t;
};
const pushList = (p, key, items) => {
  p.lists = p.lists || {};
  const have = Array.isArray(p.lists[key]) ? p.lists[key] : [];
  const next = [...have, ...items.map(item).filter(Boolean)].filter((x, i, a) => a.indexOf(x) === i).slice(0, LIMITS.listItems);
  if (next.length) p.lists[key] = next;
};
/** A sentence or two as list items: split at sentence ends and semicolons, each item one line. */
const asItems = (s) => text(s, 1000).replace(/([.!?;])\s+/g, "$1\n").split("\n").map((x) => x.replace(/[;.]+$/, "").trim()).filter(Boolean);
/** The voice card's words (`look`, `manner`, `wants`, `speech`, `fears`, `backstory`) into their profile fields. The
 *  secret is never here: it goes to the package's lorebook. Look and manner are kept whole, not split by guess. */
export function addCard(p, card) {
  if (!isObj(card)) return p;
  const ap = isObj(p.appearance) ? p.appearance : {};
  put(ap, "other", card.look);
  if (Object.keys(ap).length) p.appearance = ap;
  const be = isObj(p.behaviors) ? p.behaviors : {};
  put(be, "social", card.manner);
  put(be, "speech", card.speech);
  if (Object.keys(be).length) p.behaviors = be;
  const go = isObj(p.goals) ? p.goals : {};
  put(go, "shortTerm", card.wants);
  if (Object.keys(go).length) p.goals = go;
  if (text(card.fears, 1000)) pushList(p, "fears", asItems(card.fears));
  if (text(card.backstory, 10)) {
    p.background = isObj(p.background) ? p.background : {};
    const was = text(p.background.summary, LIMITS.backstory);
    p.background.summary = text([was, text(card.backstory, LIMITS.backstory)].filter(Boolean).join(" "), LIMITS.backstory);
  }
  return p;
}
/** The sheet as words of closed tables: attributes at 7+ / 2- as strengths and flaws, skills at rank 1+ as strengths
 *  ("Bows: skilled"), the calling as the backstory's first line and the social class, wounds and scars as marks (a grave
 *  wound also as trauma). No number goes in. Perks and spells stay out (no Abilities section). */
export function addSheet(p, sheet, lang) {
  if (!isObj(sheet)) return p;
  const l = langOf(lang);
  const attrs = isObj(sheet.attrs) ? sheet.attrs : {};
  const hi = [], lo = [];
  for (const a of Object.keys(ATTR_WORDS[l])) {
    const v = num(attrs[a]);
    if (v >= ATTR_HIGH) hi.push(ATTR_WORDS[l][a][0]);
    else if (Number.isFinite(Number(attrs[a])) && v <= ATTR_LOW) lo.push(ATTR_WORDS[l][a][1]);
  }
  const skills = isObj(sheet.skills) ? sheet.skills : {};
  const ranked = Object.entries(skills)
    .map(([k, s]) => [k, Math.floor(clamp(isObj(s) ? s.rank : s, 0, 5))])
    .filter(([k, r]) => r >= 1 && SKILL_NAMES[k])
    .sort((a, b) => b[1] - a[1] || Object.keys(SKILL_NAMES).indexOf(a[0]) - Object.keys(SKILL_NAMES).indexOf(b[0]));
  pushList(p, "strengths", [...hi, ...ranked.map(([k, r]) => `${SKILL_NAMES[k][l]}: ${RANK_WORDS[l][r]}`)]);
  if (lo.length) pushList(p, "flaws", lo);
  const cw = CALLING_WORDS[l][sheet.calling];
  if (cw) {
    p.background = isObj(p.background) ? p.background : {};
    if (!p.background.socialClass) p.background.socialClass = item(cw[1]);
    const was = text(p.background.summary, LIMITS.backstory);
    p.background.summary = text([cw[2], was].filter(Boolean).join(" "), LIMITS.backstory);
  }
  const W = WOUND_WORDS[l];
  const wounds = (Array.isArray(sheet.injuries) ? sheet.injuries : []).filter((x) => isObj(x) && W[x.sev]);
  const marks = wounds.map((x) => W[x.sev]);
  if ((Array.isArray(sheet.scars) ? sheet.scars : []).length) marks.push(W.scars);
  if (marks.length) {
    p.appearance = isObj(p.appearance) ? p.appearance : {};
    p.appearance.marks = text([...new Set(marks)].join("; "), LIMITS.profileText);
  }
  if (wounds.some((x) => x.sev === "grave")) p.trauma = { ...(isObj(p.trauma) ? p.trauma : {}), experiences: [item(W.trauma)] };
  return p;
}
const callingName = (calling, lang) => (CALLING_WORDS[langOf(lang)][calling] || [""])[0];
function sexFields(p, sex, lang) {
  const w = SEX_WORDS[langOf(lang)][sex];
  if (!w) return p;
  p.identity = { ...(isObj(p.identity) ? p.identity : {}), gender: w[0], pronouns: w[1] };
  return p;
}
/** Stamp a profile as the one that wrote the card's text, so Roleplay's Profile tab reads the text as its own. */
function stamped(p, now) {
  const c = compileProfile(p);
  return { profile: { ...p, compiled: { at: now, hash: textHash(c.description, c.personality) } }, ...c };
}

// ---------- the parts of the package ----------
const keyOf = (raw, used) => {
  let k = String(raw || "x").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 36) || "x";
  if (used.has(k)) {
    let n = 2;
    while (used.has(`${k}_${n}`)) n++;
    k = `${k}_${n}`;
  }
  used.add(k);
  return k;
};
const avatarOf = (portraits, ...ids) => {
  for (const id of ids) {
    const v = portraits && portraits[id];
    if (typeof v === "string" && PICTURE.test(v)) return v;
  }
  return "";
};
/** The hero as the persona (CHARACTER-SHEET.md section 0, "The hero is the persona"). */
export function heroPersona(st, portraits, now) {
  const l = langOf(st.lang);
  const p = st.party || {};
  const name = heroName(st);
  const sheet = isObj(p.sheet) ? p.sheet : null;
  const rank = text(p.rank, 2) || "F";
  const prof = { v: 1, identity: text(p.name, 40) ? { first: item(p.name) } : {}, background: { affiliations: [item(TIE_WORDS[l].rank.replace("{rank}", rank))] } };
  if (sheet && callingName(sheet.calling, l)) prof.identity.occupation = item(callingName(sheet.calling, l));
  sexFields(prof, p.sex, l);
  const own = isObj(p.profile) ? p.profile : {};
  // the player's own words on the Profile tab, kept whole: look, manner, wants, backstory
  addCard(prof, { look: own.look, manner: own.manner, wants: own.wants });
  if (text(own.backstory, 10)) prof.background.summary = text(own.backstory, LIMITS.backstory);
  if (sheet) addSheet(prof, sheet, l);
  const c = stamped(prof, now);
  const out = { key: "hero", name: text(name, LIMITS.personaName), description: [c.description, c.personality].filter(Boolean).join("\n\n"), title: text(TIE_WORDS[l].rank.replace("{rank}", rank), 120), pronouns: (SEX_WORDS[l][p.sex] || ["", ""])[1], profile: c.profile };
  const av = avatarOf(portraits, "hero");
  if (av) out.avatar = av;
  return out;
}
/** The companions walking with the hero now, with their person records. */
export function companionsOf(st) {
  return (st.party && Array.isArray(st.party.mates) ? st.party.mates : [])
    .map((m) => ({ m, p: personById(st, m.id) }))
    .filter((x) => x.p)
    .slice(0, LIMITS.cards);
}
const voiceCard = (words, m, p) => {
  const a = wordsOf(words, "party", m.who);
  const b = wordsOf(words, "people", p.id);
  return (a && isObj(a.card) && a.card) || (b && isObj(b.card) && b.card) || null;
};
const companionSheet = (p) => {
  if (!p.fighter) return null;
  if (isObj(p.fighter.sheet)) return p.fighter.sheet;
  const calling = FIGHTER_CALLINGS[p.fighter.type];
  if (!calling) return null;
  return { calling, attrs: {}, skills: Object.fromEntries(Object.entries(CALLING_SKILLS[calling] || {}).map(([k, r]) => [k, { rank: r }])) };
};
/** The soul as it is (Roleplay's soul v1), its start the attitude now (`startOf`), the game's own events left out. */
export function soulOf(person, name, lang) {
  const s = isObj(person.soul) ? person.soul : null;
  if (!s) return null;
  const sexP = (SEX_WORDS[langOf(lang)][person.sex] || [])[2];
  const cues = (v) => (Array.isArray(v) ? v : []).filter((c) => isObj(c) && ROLEPLAY_EVENTS.includes(c.event) && SOUL_STATS.includes(c.stat)).slice(0, 12).map((c) => ({ cue: text(c.cue, 80), event: c.event, stat: c.stat, x: num(c.x) >= 2 ? 2 : 1.5 }));
  const scale = (o) => (isObj(o) ? Object.fromEntries(Object.entries(o).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, Math.round(clamp(v, 0, 100))])) : undefined);
  const soul = {
    class: ["romantic", "ally", "neutral", "hostile"].includes(s.class) ? s.class : "neutral",
    pronouns: sexP || (["she", "he", "they"].includes(s.pronouns) ? s.pronouns : "they"),
    aliases: [...new Set([name, ...(Array.isArray(s.aliases) ? s.aliases : [])].map((x) => text(x, 60)).filter(Boolean))].slice(0, 16),
    start: isObj(person.bond) ? startOf(person.bond, s.class) : seedOf(s),
    ratedBy: "auto",
  };
  const traits = scale(s.traits);
  const spectra = scale(s.spectra);
  if (traits) soul.traits = traits;
  if (spectra) soul.spectra = spectra;
  soul.triggers = cues(s.triggers);
  soul.values = cues(s.values);
  if (text(s.coping, 300)) soul.coping = text(s.coping, 300);
  return soul;
}
/** One companion as a Roleplay card: the profile compiled into the text, the soul, the player's picture. */
export function companionCard(st, words, portraits, m, p, key, now) {
  const l = langOf(st.lang);
  const name = personName(words, p);
  const prof = profileOfPerson(st, words, p);
  const sheet = companionSheet(p);
  if (sheet && callingName(sheet.calling, l)) prof.identity.occupation = item(callingName(sheet.calling, l));
  sexFields(prof, p.sex, l);
  addCard(prof, voiceCard(words, m, p));
  if (sheet) addSheet(prof, sheet, l);
  prof.relationships = [{ name: item(heroName(st)), relation: item(LEADER_WORDS[l]), notes: "" }, ...(prof.relationships || [])].slice(0, LIMITS.listItems);
  const c = stamped(prof, now);
  const ext = { molfar_card_type: "single", molfar_profile: c.profile };
  const soul = soulOf(p, name, l);
  if (soul) ext.molfar_soul = { v: 1, characters: { [name]: soul } };
  const card = {
    spec: "chara_card_v2", name, description: c.description, personality: c.personality, scenario: "", first_mes: "",
    alternate_greetings: [], mes_example: "", tags: ["freemarch"],
    creator_notes: l === "uk" ? "З Фрімаршу: супутник загону." : "From Freemarch: a companion of the party.",
    extensions: ext,
  };
  const out = { key, card };
  const av = avatarOf(portraits, p.id, m.who);
  if (av) out.avatar = av;
  return out;
}
/** Everyone the party has met: a talk counted (`seen`), a `met` mark, or a townsman (made on the first talk). */
export const metPeople = (st) => peopleOf(st).filter((p) => p && p.id && (p.met === true || (p.seen && num(p.seen.n) > 0) || p.role === "townsfolk"));

const LORE_SETTINGS = { scanDepth: 4, contextPercent: 25, budgetCap: 0, minActivations: 0, maxRecursion: 2, insertionStrategy: "character_first", caseSensitive: false, wholeWords: true, groupScoring: false, recursiveScan: true, includeNames: true, overflowAlert: true };
/** A secret as a lorebook entry only its keeper knows (Roleplay's `secret: { knownBy, cover }`). */
function secretEntry(uid, name, secret, lang) {
  return {
    uid, title: langOf(lang) === "uk" ? `Таємниця: ${name}` : `${name}: a secret`, memo: "", keys: [name], secondaryKeys: [], selectiveLogic: "AND_ANY",
    status: "normal", content: text(secret, 1000), enabled: true, position: "after_char", order: 100,
    secret: { knownBy: [name], cover: "" },
  };
}

const ENTITY_WORDS = {
  en: { toward: (w) => `Toward the party: ${w}.`, story: "With the party", chronicle: "Chronicle", wants: "Wants" },
  uk: { toward: (w) => `Ставлення до загону: ${w}.`, story: "Із загоном", chronicle: "Хроніка", wants: "Хоче" },
};
const sentence = (s) => {
  const t = text(s, 600);
  const up = t.charAt(0).toUpperCase() + t.slice(1);
  return up && !/[.!?…]$/.test(up) ? `${up}.` : up;
};
const fitText = (parts, max) => {
  let out = "";
  for (const p of parts.filter(Boolean)) {
    const next = out ? `${out}\n${p}` : p;
    if (next.length > max) {
      if (!out) out = p.slice(0, max);
      break;
    }
    out = next;
  }
  return out;
};
const linesOf = (rec) => (rec && Array.isArray(rec.lines) ? rec.lines.filter((x) => isObj(x) && text(x.text, 300)) : []);
/** The record's newest lines first, as one line of the chronicle. */
const chronicle = (rec, l) => {
  const ls = linesOf(rec).slice().reverse().map((x) => text(x.text, 300));
  return ls.length ? `${ENTITY_WORDS[l].chronicle}: ${ls.join(" ")}` : "";
};
/** Who a person is to the party, in one of Roleplay's closed words. */
const relationOf = (p) => {
  if (p.soul && p.soul.class === "hostile") return "enemy";
  const t = tierOf(p.bond);
  return t >= 2 ? "ally" : t <= -2 ? "enemy" : "neutral";
};
function personEntity(st, words, memory, book, p, key) {
  const l = langOf(st.lang);
  const E = ENTITY_WORDS[l];
  const card = (wordsOf(words, "people", p.id) || {}).card || {};
  const home = p.place ? nameOfId(st, words, p.place) : "";
  const who = `${roleName(st, p.role)}${home ? `, ${home}` : ""}`;
  const mem = memory && isObj(memory.people) && isObj(memory.people[p.id]) ? memory.people[p.id] : null;
  const arcs = mem && Array.isArray(mem.arcs) ? mem.arcs.filter((a) => isObj(a) && Array.isArray(a.facts)).map((a) => a.facts.map((f) => text(f, 200)).filter(Boolean).join(" ")) : [];
  const story = [...arcs, text(mem && mem.story, 2000)].filter(Boolean).join(" ");
  const rec = book && isObj(book.records) ? book.records[p.id] : null;
  const body = fitText([
    sentence(who),
    [sentence(card.look), sentence(card.manner), card.wants ? `${E.wants}: ${sentence(card.wants)}` : ""].filter(Boolean).join(" "),
    p.bond ? E.toward(TIER_WORDS[l][tierOf(p.bond) + 5]) : "",
    story ? `${E.story}: ${story}` : "",
    chronicle(rec, l),
  ], LIMITS.entityText);
  return { key, kind: "person", name: personName(words, p), aliases: [], text: body, relation: relationOf(p) };
}
const BOOK_PLACES = ["town", "village", "castle", "fortress"];
/** The places and groups of the world book, or, with no book yet, the settlements and the found spots of the state. */
function bookRecords(st, words, book) {
  const l = langOf(st.lang);
  if (book && book.v === 1 && isObj(book.records)) return Object.values(book.records).filter((r) => isObj(r) && (r.kind === "place" || r.kind === "group") && text(r.name, 80));
  const out = [];
  for (const p of st.places || []) {
    if (!BOOK_PLACES.includes(p.kind) || !p.name) continue;
    const seen = (wordsOf(words, "places", p.id) || {}).words;
    out.push({ id: p.id, kind: "place", name: placeName(words, p), text: `${kindName(st, p.kind)}${seen ? `. ${text(seen, 400)}` : ""}`, lines: [] });
  }
  for (const q of st.sites || []) if (q.found && q.name) out.push({ id: q.id, kind: "place", name: text(q.name, 80), text: l === "uk" ? "місце, яке бачив загін" : "a spot the party has seen", lines: [] });
  if (st.band && st.band.id) out.push({ id: st.band.id, kind: "group", name: bandName(st, words), text: l === "uk" ? "розбійники провінції" : "the raiders of the province", lines: [] });
  const town = st.guild && placeById(st, st.guild.place);
  if (town) out.push({ id: "guild", kind: "group", name: l === "uk" ? `Гільдія (${placeName(words, town)})` : `The guild of ${placeName(words, town)}`, text: l === "uk" ? "гільдія найманців і шукачів" : "the guild of sellswords and seekers", lines: [] });
  return out;
}
/** A group's members among the people of the world: the band's men, the guild's, a lord's household. */
function groupMembers(st, rec, persons) {
  const id = String(rec.id || "");
  return persons.filter(({ p }) => {
    if (st.band && id === st.band.id) return p.faction === "band" || p.role === "bandit";
    if (id === "guild") return p.role === "guildmaster" || p.faction === "guild";
    if (/^h/.test(id)) {
      const lord = id.slice(1);
      return p.id === lord || (p.ties || []).some((t) => t.kind === "vassal" && t.to === lord);
    }
    return false;
  });
}

// The fronts in words: who wants what, of the game's own names; the size is the game's own (4, 6 or 8 already).
const FRONT_WORDS = {
  en: {
    swell: ["The band grows", "{owner} wants {band} bigger and bolder"],
    hunt: ["The hunt", "{owner} wants {target} driven back to their camp"],
    feud: ["A feud", "{owner} wants to strike at {target}"],
    prospect: ["The search", "{owner} wants {target} found"],
    protect: ["Relief", "{owner} wants hungry {target} fed"],
    tax: ["A new tax", "{owner} wants a higher tax from their lands"],
    extort: ["Extortion", "{owner} wants to squeeze {target} for more than is owed"],
    trade_pact: ["A trade pact", "{owner} wants a trade pact for {target}"],
  },
  uk: {
    swell: ["Розбійники ростуть", "{owner}: хоче, щоб {band} стали більшими й сміливішими"],
    hunt: ["Облава", "{owner}: хоче відігнати {target} назад до табору"],
    feud: ["Ворожнеча", "{owner}: хоче вдарити по суперникові ({target})"],
    prospect: ["Пошуки", "{owner}: хоче знайти місце ({target})"],
    protect: ["Допомога", "{owner}: хоче нагодувати голодних ({target})"],
    tax: ["Новий податок", "{owner}: хоче вищого податку зі своїх земель"],
    extort: ["Здирство", "{owner}: хоче видушити з ({target}) більше, ніж належить"],
    trade_pact: ["Торговий союз", "{owner}: хоче торгового союзу для ({target})"],
  },
};
export function frontsOf(st, words) {
  const l = langOf(st.lang);
  const fronts = st.dm && Array.isArray(st.dm.fronts) ? st.dm.fronts : [];
  return fronts
    .filter((f) => isObj(f) && (f.status || "active") === "active" && FRONT_WORDS[l][f.goal])
    .slice(0, LIMITS.fronts)
    .map((f) => {
      const [title, goal] = FRONT_WORDS[l][f.goal];
      const owner = nameOfId(st, words, f.owner) || roleName(st, (personById(st, f.owner) || {}).role) || "?";
      const target = nameOfId(st, words, f.target) || nameOfId(st, words, f.place) || "";
      const fill = (s) => s.replace("{owner}", owner).replace("{band}", bandName(st, words) || target).replace("{target}", target).replace(/\s*\(\)/, "").replace(/\s+/g, " ").trim();
      const size0 = num(f.size) || 6;
      const size = [4, 6, 8].reduce((a, b) => (Math.abs(b - size0) < Math.abs(a - size0) ? b : a), 6);
      const clock = Math.round(clamp(Math.round((clamp(f.clock, 0, size0) * size) / size0), 0, size));
      return { name: text(`${owner}: ${title}`, LIMITS.frontName), goal: text(fill(goal), LIMITS.frontGoal), clock, size };
    });
}

// ---------- the opening ----------
const OPEN_WORDS = {
  en: {
    story: "Story so far", none: "The party's road has only begun.",
    part: ["night", "morning", "day", "evening"], day: (d, part) => `Day ${d}, ${part}.`,
    at: (name, kind) => `You are at ${name}${kind ? `, a ${kind}` : ""}.`, near: (land, name) => `You are on the road, in the ${land}${name ? `, not far from ${name}` : ""}.`,
    road: (land) => `You are on the road, in the ${land}.`, camp: "The party has made camp.", inn: "The party has taken rooms at the inn.",
    with: (names) => `With you: ${names}.`, alone: "You travel alone.",
  },
  uk: {
    story: "Що було досі", none: "Дорога загону тільки почалася.",
    part: ["ніч", "ранок", "день", "вечір"], day: (d, part) => `День ${d}, ${part}.`,
    at: (name, kind) => `Ви тут: ${name}${kind ? ` (${kind})` : ""}.`, near: (land, name) => `Ви в дорозі: ${land}${name ? `, неподалік — ${name}` : ""}.`,
    road: (land) => `Ви в дорозі: ${land}.`, camp: "Загін отаборився.", inn: "Загін зупинився в корчмі.",
    with: (names) => `З вами: ${names}.`, alone: "Ви мандруєте самі.",
  },
};
// land's `clockOf` (a4cb6a7): t = 0 is day 1 at 06:00
export const clockOf = (t) => {
  const m = Math.max(0, Math.floor(num(t)));
  return { day: Math.floor((m + 360) / DAY) + 1, hour: (6 + Math.floor((m % DAY) / 60)) % 24 };
};
const partOf = (hour) => (hour >= 5 && hour < 12 ? 1 : hour >= 12 && hour < 17 ? 2 : hour >= 17 && hour < 22 ? 3 : 0);
/** The story so far: the memory's weekly chapters in order, the newest kept first when they do not all fit, whole. */
export function storySoFar(st, memory, max = LIMITS.scenario) {
  const l = langOf(st.lang);
  const W = OPEN_WORDS[l];
  const chapters = (memory && Array.isArray(memory.chapters) ? memory.chapters : [])
    .filter((c) => isObj(c) && text(c.text, 10))
    .slice()
    .sort((a, b) => num(a.from) - num(b.from));
  const head = `${W.story}:`;
  const kept = [];
  let size = head.length;
  for (let i = chapters.length - 1; i >= 0; i--) {
    const c = chapters[i];
    const label = text(c.label, 60);
    const para = `${label ? `${label}. ` : ""}${String(c.text).replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim()}`;
    if (size + 2 + para.length > max) {
      if (!kept.length) kept.unshift(para.slice(0, max - size - 2));
      break;
    }
    kept.unshift(para);
    size += 2 + para.length;
  }
  return kept.length ? [head, ...kept].join("\n\n") : `${head}\n\n${W.none}`;
}
/** The first message: where the party is, the time of day and who is with the hero, plain and short. */
export function firstScene(st, words, grid) {
  const l = langOf(st.lang);
  const W = OPEN_WORDS[l];
  const p = st.party || {};
  const [x, y] = Array.isArray(p.at) ? p.at : [0, 0];
  const c = clockOf(st.clock && st.clock.t);
  const out = [W.day(c.day, W.part[partOf(c.hour)])];
  const here = (st.places || []).find((q) => q.x === x && q.y === y && q.name);
  const land = grid && Array.isArray(grid.rows) && grid.rows[y] ? T[l].land[grid.rows[y][x]] || "" : "";
  if (here) out.push(W.at(placeName(words, here), kindName(st, here.kind)));
  else {
    const known = (st.places || []).filter((q) => q.name && (q.found || BOOK_PLACES.includes(q.kind)) && Number.isFinite(q.x));
    const near = known.sort((a, b) => Math.max(Math.abs(a.x - x), Math.abs(a.y - y)) - Math.max(Math.abs(b.x - x), Math.abs(b.y - y)))[0];
    out.push(land ? W.near(land, near ? placeName(words, near) : "") : near ? W.near(l === "uk" ? "дорога" : "open country", placeName(words, near)) : W.road(l === "uk" ? "дорога" : "open country"));
  }
  if (p.rest && p.rest.kind === "camp") out.push(W.camp);
  if (p.rest && p.rest.kind === "inn") out.push(W.inn);
  const near = companionsOf(st).filter(({ m }) => m.away == null).map(({ p: q }) => personName(words, q));
  out.push(near.length ? W.with(near.join(", ")) : W.alone);
  return text(out.join(" "), LIMITS.firstMessage);
}

/**
 * The whole package from the save's files. Pure: `files` holds the parsed `state.json` (`st`), `words.json`,
 * `memory.json`, `book.json`, `portraits.json` and `grid.json` (any but the state may be null); `now` is the time stamp.
 */
export function buildPackage(files, now) {
  const st = files.st;
  const words = isObj(files.words) ? files.words : {};
  const memory = isObj(files.memory) ? files.memory : null;
  const book = isObj(files.book) ? files.book : null;
  const portraits = isObj(files.portraits) ? files.portraits : {};
  const at = Number.isFinite(now) ? now : 0;
  const l = langOf(st.lang);
  const used = new Set(["hero", "group", "secrets"]);
  const name = worldName(st, words);
  const pkg = { format: FORMAT, v: VERSION, source: { app: "freemarch", title: text(`${name}: ${heroName(st)}`, LIMITS.sourceTitle), exportedAt: new Date(at).toISOString() }, lang: l };
  pkg.persona = heroPersona(st, portraits, at);

  // the companions: cards in one narrator group
  const mates = companionsOf(st);
  const mateIds = new Set(mates.map(({ p }) => p.id));
  const secrets = [];
  pkg.cards = mates.map(({ m, p }) => {
    const card = companionCard(st, words, portraits, m, p, keyOf(m.who, used), at);
    const secret = text((voiceCard(words, m, p) || {}).secret, 1000);
    if (secret) secrets.push([card.card.name, secret]);
    return card;
  });

  // the people met, the places and the groups: the world's records
  const persons = metPeople(st).filter((p) => !mateIds.has(p.id)).slice(0, LIMITS.entities).map((p) => ({ p, key: keyOf(p.id, used) }));
  const entities = persons.map(({ p, key }) => personEntity(st, words, memory, book, p, key));
  for (const { p } of persons) {
    const secret = text(((wordsOf(words, "people", p.id) || {}).card || {}).secret, 1000);
    if (secret) secrets.push([personName(words, p), secret]);
  }
  for (const rec of bookRecords(st, words, book)) {
    if (entities.length >= LIMITS.entities) break;
    const e = { key: keyOf(rec.id, used), kind: rec.kind, name: text(rec.name, LIMITS.entityName), aliases: (Array.isArray(rec.keys) ? rec.keys : []).map((k) => text(k, LIMITS.alias)).filter((k) => k && k.toLowerCase() !== text(rec.name, 80).toLowerCase()).slice(0, LIMITS.aliases), text: fitText([sentence(text(rec.text, 600)), chronicle(rec, l)], LIMITS.entityText) };
    if (rec.kind === "group") {
      const members = groupMembers(st, rec, persons).map((x) => x.key);
      if (members.length) e.members = members;
    }
    entities.push(e);
  }
  pkg.world = { name, description: worldBlurb(st, words), settings: { level: "living" }, entities: entities.slice(0, LIMITS.entities), fronts: frontsOf(st, words) };

  // the secrets: one book of entries, each known only to its keeper
  if (secrets.length) {
    pkg.lorebooks = [{ key: "secrets", book: { name: text(l === "uk" ? `${name}: таємниці` : `${name}: secrets`, 120), globalActive: false, settings: { ...LORE_SETTINGS }, entries: secrets.slice(0, LIMITS.entries).map(([who, s], i) => secretEntry(i + 1, who, s, l)) } }];
    pkg.world.lorebooks = ["secrets"];
  }
  pkg.world.opening = { scenario: storySoFar(st, memory), firstMessage: firstScene(st, words, files.grid) };
  if (pkg.cards.length) {
    pkg.group = { name: text(l === "uk" ? `Загін: ${heroName(st)}` : `${heroName(st)}'s party`, LIMITS.groupName), members: pkg.cards.slice(0, LIMITS.members).map((c) => c.key), generationMode: "narrator" };
    pkg.chat = { persona: "hero", with: "group" };
  } else pkg.chat = { persona: "hero" };
  return pkg;
}

/** The file name the page gives the download: the world's name, safe on every system. */
export const fileName = (pkg) => `${String((pkg.world && pkg.world.name) || "freemarch").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "freemarch"}.vertep-world.json`;

// ---------- routes ----------
// GET /export/<save>/roleplay -> the package (a JSON object; the page saves it as `fileName(pkg)`).
export function handleRoute(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "").replace(/\?.*$/, "")}`;
  const m = /^\/export\/([^/]+)\/roleplay$/.exec(path);
  if (!m) return null;
  if (req.method !== "GET") return bad(405, "method not allowed");
  const id = m[1];
  if (!SAVE_ID.test(id)) return bad(400, "bad save id");
  const st = readJson(host, `saves/${id}/state.json`);
  if (!st || !st.party) return bad(404, "no such world");
  const read = (f) => readJson(host, `saves/${id}/${f}.json`);
  const pkg = buildPackage({ st, words: read("words"), memory: read("memory"), book: read("book"), portraits: read("portraits"), grid: read("grid") }, Date.now());
  if (JSON.stringify(pkg).length > LIMITS.bytes) return bad(413, "the package is larger than Roleplay takes");
  return { status: 200, json: pkg };
}

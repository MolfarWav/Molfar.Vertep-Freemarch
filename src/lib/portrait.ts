// How a person looks while the hero talks to them. Code picks the look, never the model: the standing (a number from
// the bond), how the hero's last line landed (the closed `tone` list of the voice plugin) and whether the person has a
// trouble the hero could help with. Four looks, none of them neutral; a person with a plain bond
// who has nothing on their mind is "warm", a polite smile.
import * as L from "../shared/land.js";

export const MOODS = ["warm", "wary", "troubled", "angry"] as const;
export type Mood = (typeof MOODS)[number];

// the voice plugin's `tone` words (TONES in the land plugin) and what each does to the face
const TONE_MOOD: Record<string, Mood> = { warm: "warm", honest: "warm", interest: "warm", rude: "wary", threat: "angry" };
const TONE_MOOD_COLD = ["rude", "threat"];

export interface MoodInput {
  /** `standingOf(bond).tier`, -5..5 */
  tier: number;
  /** the last tone word the model gave for the hero's line, if any */
  tone?: string;
  /** the person has a trouble the hero may help with now (a townsman with `helpBlock` null) */
  trouble?: boolean;
  /** the last topic: "work" turns a person with a trouble toward it */
  topic?: string;
  /** a lover, or drawn to the hero: a flirt warms them, never puts them on guard */
  drawn?: boolean;
}

export function moodOf({ tier, tone, trouble, topic, drawn }: MoodInput): Mood {
  if (tier <= -3) return "angry";
  // a flirt: those drawn to the hero light up, a stranger or a cool acquaintance is put on guard
  if (tone === "flirt") return drawn || tier >= 1 ? "warm" : "wary";
  if (drawn && tier >= 0 && !TONE_MOOD_COLD.includes(tone || "") && !(trouble && topic === "work")) return "warm";
  const said = tone ? TONE_MOOD[tone] : undefined;
  if (said === "angry") return "angry";
  if (said === "wary" && tier < 3) return "wary";
  if (tier <= -1) return "wary";
  if (trouble && (topic === "work" || tier < 2)) return "troubled";
  return "warm";
}

/** The art key of a person: their trade for a townsman, their role for anyone else. */
export const portraitKey = (p: { role?: string; folk?: { kind?: string } }): string => (p.role === "townsfolk" ? `folk-${p.folk?.kind || "man"}` : p.role || "man");

// ---------- which painted set a person gets ----------
export type Sex = "f" | "m";
/** One painted person in four looks (src/ui/art/talk/sets.json, cut by scripts/portrait-cut.py). */
export interface PortraitSet {
  id: string;
  people: string;
  sex: Sex;
  age?: string;
  /** the age the set shows, in years (`ageFrom`..`ageTo`); none means the `age` word below (`adult` 18-50, `child` 0-17, `old` 51-120) or adult */
  ageFrom?: number;
  ageTo?: number;
  /** the finish of the art (`base`, `ideal`, `anime`): the picker keeps to the chosen one while it has sets of it; none means `base` */
  style?: string;
  /** trades (`folk-smith`) or roles (`guildmaster`) the set suits; none means any */
  kinds?: string[];
  /** figures of the encyclopedia (`<sheet>:<row>,<col>`) this person stands as; a person who stands as one gets the set */
  figures?: string[];
  looks: Partial<Record<Mood, string>>;
}

export const hashOf = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

// Everyone of the world carries a saved `sex` (townsmen: the sex of their figurine, the rest: the table name's).
// A person of a save from before that has none until it loads (`ensureSexes`), so the portrait still reads it where it is: the name tables of the land plugin, then a name the model wrote (the lists below, its ending),
// then a stable guess from the id.
const UK_MALE_A = new Set(["микола", "сава", "лука", "хома", "кузьма", "ілля", "гаврило", "єрема", "данило", "никифор", "савва", "ярема"]);
const UK_FEMALE = new Set(["гільде", "еловен", "ліріель"]);
const EN_FEMALE = new Set(["mara", "edda", "wynne", "isolde", "hilda", "nell", "petra", "brenna", "maud", "agnes", "sylvae", "ilyra", "liriel", "elowen", "ysolde", "veronica", "hilde"]);
// the given names of the land plugin's closed lists that are a man's; a name from elsewhere still falls through
const EN_MALE = new Set(["aldric", "joren", "corin", "bram", "tobias", "garrick", "osric", "silas", "hugh", "rafe", "caelan", "vaelin", "durgan", "gromm", "ulfar", "torvald", "harnek", "olgrim", "varn", "kethrix", "azzurel", "zorvath", "draxen", "belrath", "orthak", "grenn", "haskar", "tobb", "kael", "ruk"]);
export function sexOf(person: { id: string; name?: string; role?: string; sex?: string; look?: { face?: string; sex?: string }; folk?: { kind?: string } }): Sex {
  if (person.sex === "f" || person.sex === "m") return person.sex;
  // the face the player has already seen on them (saved at the first talk) is their sex
  if (person.look?.face && (person.look.sex === "f" || person.look.sex === "m")) return person.look.sex;
  const kind = person.folk?.kind;
  if (kind === "woman") return "f";
  if (kind === "man") return "m";
  const known = L.sexOfName(person.name);
  if (known) return known as Sex;
  const given = (person.name || "").trim().split(/\s+/)[0].toLowerCase();
  if (/^[а-яіїєґ'’-]+$/.test(given)) {
    if (UK_FEMALE.has(given)) return "f";
    if (/[ая]$/.test(given)) return UK_MALE_A.has(given) ? "m" : "f";
    return "m";
  }
  if (EN_FEMALE.has(given)) return "f";
  if (EN_MALE.has(given)) return "m";
  if (/^[a-z'-]+$/.test(given) && /[a]$/.test(given)) return "f";
  return hashOf(`${person.id}:sex`) % 2 ? "f" : "m";
}

// ---------- binding a face to a person ----------
// A person's face is chosen once, at the first talk, and saved on them (`look` in the land plugin); after that nothing
// that changes the pool (a new set, a removed one, a bigger pack) changes it. The face is saved as a key without the
// finish, so the same person shows the same painted person in whichever finish the player has chosen.
export const faceKey = (s: { id: string; style?: string }): string => (s.style && s.id.startsWith(`${s.style}-`) ? s.id.slice(s.style.length + 1) : s.id);

const BANDS: Record<string, [number, number]> = { child: [0, 17], adult: [18, 50], old: [51, 120] };
const setAges = (s: PortraitSet): [number, number] => (s.ageFrom != null || s.ageTo != null ? [s.ageFrom ?? 0, s.ageTo ?? 120] : BANDS[s.age || "adult"] || BANDS.adult);
/** A person's age, made by code from the trade and the id: a child, an elder, or a grown person of 18 to 50. */
export function ageOf(p: { id: string; role?: string; folk?: { kind?: string; old?: number } }): number {
  const h = hashOf(`${p.id}:age`);
  const kind = p.role === "townsfolk" ? p.folk?.kind : "";
  if (kind === "child") return 6 + (h % 9);
  if (kind === "elder" || p.folk?.old) return 60 + (h % 26);
  return 18 + (h % 33);
}

export interface FaceQuery {
  people: string;
  sex: Sex;
  key: string;
  id: string;
  age: number;
  figure?: string;
  style?: string;
  /** how many people of this save wear each face key; the faces worn least are taken first */
  used?: Map<string, number>;
}
/**
 * The face for a person who has none: the sets of their age (a hard rule: a child never gets an adult face; none left
 * means the plain placeholder). A person who stands as a figure of a set gets that set; else the pool is narrowed by
 * people, sex and trade, each step only if something is left, then the key worn least in this save is taken, ties broken
 * by the person's id.
 */
export function bindFace<T extends PortraitSet>(sets: T[], q: FaceQuery): T | null {
  const aged = sets.filter((s) => {
    const [from, to] = setAges(s);
    return q.age >= from && q.age <= to;
  });
  if (!aged.length) return null;
  if (q.figure) {
    const own = aged.find((s) => s.figures?.includes(q.figure!));
    if (own) return own;
  }
  let pool = aged;
  const narrow = (f: (s: T) => boolean) => {
    const next = pool.filter(f);
    if (next.length) pool = next;
  };
  if (q.style) narrow((s) => (s.style || "base") === q.style);
  narrow((s) => s.people === q.people);
  narrow((s) => s.sex === q.sex);
  narrow((s) => !!s.kinds && s.kinds.includes(q.key));
  const worn = (s: T) => q.used?.get(faceKey(s)) || 0;
  const least = Math.min(...pool.map(worn));
  const open = pool.filter((s) => worn(s) === least);
  return open[hashOf(q.id) % open.length];
}

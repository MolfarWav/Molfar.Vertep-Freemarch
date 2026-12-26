// Balance of the grid battle: many battles with code on both sides, next to the chance the one-roll fight gives for
// the same strength and party. Run after any change to `RULES` in plugins/battle:
//   bun scripts/simulate-battle.ts [battles per row]
import * as B from "../plugins/battle/plugin.js";
import { bandOdds, battleMod, creaturesOf, foeFightParts, gearFightParts, gearOf, newSheet, perkFightParts, quickCountAdjustment, sheetMod, startKit } from "../plugins/land/plugin.js";

const N = Number(process.argv[2] || 400);
const GROUNDS = [".", "f", "h", "s"];
// the companions land gives today: start sheets of a hunter and a hedge witch, every attribute at 3
const COMPANIONS = [
  { who: "n1", name: "A", type: "arch", sheet: newSheet("hunter", { attrs: false }) },
  { who: "n2", name: "B", type: "mage", sheet: newSheet("witch", { attrs: false }) },
];

// A player who uses the battle actives (the code that steers a side never does): a few plain habits, so the grid can
// show what an active is worth for the quick fight's perk modifier. Foes and our figures without an active
// play as `autoTurn` does.
function skilledTurn(b: any): any[] {
  const u = B.activeUnit(b);
  if (!u || u.side !== "us" || !u.skills || !Object.values(u.skills).some((n: any) => n > 0)) return B.autoTurn(b);
  const has = (id: string) => (u.skills[id] || 0) > 0;
  const use = (id: string, target?: string) => {
    const r = B.act(b, { k: "skill", id, target });
    return r.ok ? r.events : null;
  };
  const foes = B.standing(b).filter((x: any) => x.side !== u.side);
  const ours = B.standing(b, u.side);
  const near = (x: any, n: number) => foes.filter((f: any) => B.dist(f, x) <= n).length;
  const engaged = ours.some((x: any) => near(x, 3) > 0);
  let done: any[] | null = null;
  // before moving: the orders that need no blow
  if (has("last_stand") && B.hpShare(u) < 0.5 && near(u, 1)) done = use("last_stand");
  if (!done && has("whirlwind") && near(u, 1) >= 2) done = use("whirlwind");
  if (!done && has("hold_the_line") && engaged && ours.some((x: any) => x.morale < 40)) done = use("hold_the_line");
  if (!done && has("hedge_of_points") && near(u, 3)) done = use("hedge_of_points");
  if (!done && has("orders") && engaged) {
    const best = ours.filter((x: any) => x.id !== u.id).sort((x: any, y: any) => y.pool - x.pool)[0];
    if (best) done = use("orders", best.id);
  }
  if (!done && has("ward") && engaged) {
    const t = (B.skillTargets(b, u, "ward") || []).map((id: string) => B.unitById(b, id)).filter((x: any) => near(x, 1) >= 2 || (near(x, 1) && B.hpShare(x) < 0.5)).sort((x: any, y: any) => B.hpShare(x) - B.hpShare(y))[0];
    if (t) done = use("ward", t.id);
  }
  if (!done && has("bind_wounds")) {
    const t = (B.skillTargets(b, u, "bind_wounds") || []).map((id: string) => B.unitById(b, id)).filter((x: any) => B.hpShare(x) < 0.7)[0];
    if (t) done = use("bind_wounds", t.id);
  }
  if (done) return done;
  // a blow: where the code would strike, with an active that strikes that foe harder
  const plan = B.planTurn(b);
  let events: any[] = [];
  if (plan?.move) {
    events = B.act(b, { k: "move", c: plan.move[0], r: plan.move[1] }).events;
    if (B.activeUnit(b) !== u) return events;
  }
  const target = plan?.action?.target;
  const foe = target ? B.unitById(b, target) : null;
  if (foe && foe.side !== u.side) {
    for (const id of ["rain_of_arrows", "flame_wall", "aimed_shot", "lunge", "pin"]) {
      if (!has(id) || !(B.skillTargets(b, u, id) || []).includes(foe.id)) continue;
      if ((id === "rain_of_arrows" || id === "flame_wall") && B.neighbours(foe.c, foe.r).every(([c, r]: number[]) => B.unitAt(b, c, r)?.side !== foe.side) && foes.length > 1) continue;
      const r = use(id, foe.id);
      if (r) return events.concat(r);
    }
    if (has("shield_bash") && foe.morale < 15 && (B.skillTargets(b, u, "shield_bash") || []).includes(foe.id)) {
      const r = use("shield_bash", foe.id);
      if (r) return events.concat(r);
    }
  }
  const r = plan ? B.act(b, plan.action) : { ok: false, events: [] };
  return events.concat(r.ok ? r.events : B.act(b, { k: "wait" }).events);
}

// `quick`: the one-roll fight's modifier when it differs from the grid's `mod` (a sheet's attributes count there)
type Row = { mod: number; quick?: number; strength: number; size?: number; count?: number; kind?: string; family?: string; plain?: boolean; sheet?: unknown; companions?: unknown[]; gear?: unknown; foeSheets?: unknown; skilled?: boolean; creatures?: unknown; named?: boolean };
function run(row: Row, casts?: Record<string, number>) {
  const t = { won: 0, rounds: 0, heroFell: 0, clean: 0, foes: 0, routed: 0, capped: 0, heroLeft: 0, damage: 0, morale: 0, heals: 0, reactions: 0, rallies: 0, guards: 0, braces: 0, supports: 0, skillsUs: 0, skillsThem: 0 };
  for (let i = 0; i < N; i++) {
    const b = B.createBattle({
      seed: `sim|${i}`,
      ground: GROUNDS[i % GROUNDS.length],
      // a pack is sent as land sends it, with its creatures' numbers; `plain` leaves them out
      foe: { kind: row.kind || "band", size: row.size ?? 6 + (i % 5), count: row.count, strength: row.strength, family: row.family, ...(row.kind === "beasts" && !row.plain ? { creatures: row.creatures ?? creaturesOf(row.family || "wolves") } : {}), ...(row.named ? { named: true } : {}), ...(row.foeSheets ? { sheets: row.foeSheets } : {}) },
      party: { mod: row.mod, hpShare: 1, sheet: row.sheet, gear: row.gear, companions: row.companions ?? COMPANIONS },
    });
    if (b.phase === "deploy") { B.autoDeploy(b); B.startBattle(b); }
    for (let turn = 0; turn < 2000 && b.phase === "fight"; turn++) for (const e of row.skilled ? skilledTurn(b) : B.autoTurn(b)) {
      if (e.k === "hit") { t.damage += e.dmg; t.morale += e.morale; }
      if (e.k === "heal") t.heals += e.n;
      if (e.k === "counter") t.reactions++;
      if (e.k === "rally") t.rallies++;
      if (e.k === "guard") t.guards++;
      if (e.k === "ability" && e.ability === "brace") t.braces++;
      if (e.k === "ability" && e.ability === "support") t.supports++;
      if (e.k === "skill") { if (B.unitById(b, e.id)?.side === "us") { t.skillsUs++; if (casts) casts[e.skill] = (casts[e.skill] || 0) + 1; } else t.skillsThem++; }
    }
    const o = B.outcomeOf(b);
    if (b.winner === "us") t.won++;
    if (o.band === "full") t.clean++;
    if (o.hero === 0) t.heroFell++;
    t.heroLeft += o.hero;
    t.rounds += b.round;
    if (b.round > B.RULES.roundCap) t.capped++;
    for (const u of b.units) {
      if (u.side !== "them" || !u.gone) continue;
      t.foes++;
      if (u.gone === "rout") t.routed++;
    }
  }
  return t;
}

const pct = (n: number, of = N) => `${Math.round((n / Math.max(1, of)) * 100)}%`.padStart(4);
// The quick fight's perk modifier for a row (land's `perkFightParts`): the hero's sheet and gear as the line
// figure, the companions as their type.
const figuresOf = (row: Row) => [{ sheet: row.sheet, gear: row.gear, type: "line" }, ...((row.companions ?? COMPANIONS) as any[]).map((x) => ({ sheet: x.sheet, gear: x.gear, type: x.type }))];
const perkModOf = (row: Row) => perkFightParts(figuresOf(row), row.kind || "band").mod;
// The quick fight's foe modifier for a row (land's `foeFightParts`): the pack's family against the figures' damage.
const foeModOf = (row: Row) => foeFightParts(figuresOf(row), { kind: row.kind || "band", family: row.family || "wolves", strength: row.strength, count: row.count, named: row.named }).mod;
// The quick fight's gear modifier for a row (land's `gearFightParts`).
const gearModOf = (row: Row) => gearFightParts(figuresOf(row)).mod;
// The one-roll fight's win chance for a row, averaged over the same band sizes as run(); `perks`: with the perk modifier.
function quickWin(row: Row, perks = true) {
  const allies = 1 + (row.companions ?? COMPANIONS).length;
  const add = (perks ? perkModOf(row) : 0) + foeModOf(row) + gearModOf(row);
  let wins = 0;
  for (let i = 0; i < N; i++) {
    const foes = row.count ?? (row.kind === "beasts" ? (row.strength >= 6 ? 4 : 3) : (row.size ?? 6 + (i % 5)));
    const odds = bandOdds((row.quick ?? row.mod) + add - (row.strength - 6) + quickCountAdjustment(foes, allies));
    wins += odds.yesbut + odds.full;
  }
  return wins;
}
function line(label: string, row: Parameters<typeof run>[0]) {
  const t = run(row);
  const add = perkModOf(row);
  const quick = add ? `quick ${pct(quickWin(row, false))}, ${pct(quickWin(row))} with perks +${add}` : `quick ${pct(quickWin(row))}`;
  console.log(
    `${label.padEnd(32)} win ${pct(t.won)} (${quick})  clean ${pct(t.clean)}  rounds ${(t.rounds / N).toFixed(1).padStart(4)}  hero fell ${pct(t.heroFell)}  foes who ran ${pct(t.routed, t.foes)}  capped ${pct(t.capped)}`,
  );
}

// Foes against kits: every family and the band against parties that differ only in the damage they deal,
// so armour, resistances and weak spots show as a spread between the columns. `bun scripts/simulate-battle.ts 300 --foes`
if (process.argv.includes("--foes")) {
  const weapon = (base: string) => gearOf({ ...(startKit("sellsword") as any), worn: { ...(startKit("sellsword") as any).worn, weapon: { id: "simw", base, q: 1, known: true } } });
  const school = (skill: string) => ({ skill, atk: 1, armour: 0, attr: {} });
  const witch = (skill: string) => ({ ...COMPANIONS[1], gear: school(skill) });
  // `--parties=sword,mace` keeps those columns; `--mod=3` and `--strengths=8,9,10` measure a stronger party where the
  // strong families live; by default mod 1 at strengths 4 and 7
  const keep = process.argv.find((arg) => arg.startsWith("--parties="))?.slice(10).split(",");
  const MOD = Number(process.argv.find((arg) => arg.startsWith("--mod="))?.slice(6) ?? 1);
  const STRENGTHS = (process.argv.find((arg) => arg.startsWith("--strengths="))?.slice(12).split(",") ?? ["4", "7"]).map(Number);
  const PARTIES = ([
    ["sword", weapon("sword"), COMPANIONS],
    ["mace", weapon("mace"), COMPANIONS],
    ["spear", weapon("spear"), COMPANIONS],
    ["fire", weapon("sword"), [COMPANIONS[0], witch("fire")]],
    ["curse", weapon("sword"), [COMPANIONS[0], witch("curses")]],
  ] as [string, any, unknown[]][]).filter(([l]) => !keep || keep.includes(l));
  console.log(`${N} battles per cell, mod ${MOD}, hero (weapon) + archer + mage (arcana, or the school named)${process.argv.includes("--quick") ? "; grid/quick" : ""}\n`);
  console.log(`${"".padEnd(22)}${PARTIES.map(([l]) => l.padStart(process.argv.includes("--quick") ? 9 : 7)).join("")}`);
  // `--quick`: each cell as the grid's win and then the one-roll fight's for the same party and foe
  const withQuick = process.argv.includes("--quick");
  const cells = (row: Partial<Row>) => PARTIES.map(([, gear, companions]) => {
    const full = { mod: MOD, strength: 6, ...row, sheet: newSheet("sellsword", { attrs: false }), gear, companions } as Row;
    return (withQuick ? `${pct(run(full).won).trim()}/${pct(quickWin(full)).trim()}` : pct(run(full).won)).padStart(withQuick ? 9 : 7);
  }).join("");
  // `--only=band,wolves`: the rows of those foes alone
  const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7).split(",");
  if (!only || only.includes("band")) for (const strength of [4, 6, 8]) console.log(`${`band, strength ${strength}`.padEnd(22)}${cells({ strength })}`);
  for (const family of ["wolves", "boars", "vermin", "dead", "monsters", "goblins", "spiders", "orcs", "golems", "folk", "mythic"].filter((f) => !only || only.includes(f))) {
    for (const strength of STRENGTHS) console.log(`${`${family}, strength ${strength}`.padEnd(22)}${cells({ kind: "beasts", family, strength })}`);
  }
  process.exit(0);
}

// What the quick fight counts besides perks and families, each against the same party and seeds without it, in
// points of the grid's win chance. `--gear`: the attack and the armour points of the hero's kit and of the companions';
// `--mates`: a companion of each type whose blows meet a weak spot or a resistance (the pack's own resistances are taken
// out and one is put in, so nothing but the damage kind changes); `--named`: a pack led by a named monster. `--only=` keeps
// some rows, so that parts can run side by side. `bun scripts/simulate-battle.ts 1000 --gear --only=lead-atk`
{
  const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7).split(",");
  const start = () => newSheet("sellsword", { attrs: false });
  const won = new Map<Row, number>(); // the row the others are held against is played once
  const points = (row: Row, base: Row) => {
    if (!won.has(base)) won.set(base, run(base).won);
    return ((run(row).won - won.get(base)!) / N) * 100;
  };
  const show = (label: string, list: [string, number][]) => console.log(`${label.padEnd(34)}${list.map(([l, n]) => `${l}: ${n >= 0 ? "+" : ""}${n.toFixed(1)}`).join("   ")}`);
  if (process.argv.includes("--gear")) {
    const kit = (atk: number, armour: number, skill: string | null = null) => ({ skill, atk, armour, attr: {} });
    const mates = (atk: number, armour: number) => COMPANIONS.map((x) => ({ ...x, gear: kit(atk, armour) }));
    for (const [foe, more] of [["band 6, mod 1", { mod: 1, strength: 6 }], ["band 9, mod 3", { mod: 3, strength: 9 }], ["wolves 8, mod 3", { mod: 3, strength: 8, kind: "beasts", family: "wolves" }]] as [string, any][]) {
      const row = (lead: unknown, company: unknown[]): Row => ({ ...more, sheet: start(), gear: lead, companions: company });
      const base = row(kit(1, 0, "blades"), mates(1, 0));
      const parts: [string, string, number[], (n: number) => Row][] = [
        ["lead-atk", "hero's attack x", [0.7, 0.85, 1.2, 1.4], (n) => row(kit(n, 0, "blades"), mates(1, 0))],
        ["lead-armour", "hero's armour", [3, 6, 9, 12], (n) => row(kit(1, n, "blades"), mates(1, 0))],
        ["mates-atk", "both companions' attack x", [0.7, 0.85, 1.2, 1.4], (n) => row(kit(1, 0, "blades"), mates(n, 0))],
        ["mates-armour", "both companions' armour", [3, 6, 9, 12], (n) => row(kit(1, 0, "blades"), mates(1, n))],
      ];
      for (const [id, label, steps, of] of parts) if (!only || only.includes(id)) show(`${foe}: ${label}`, steps.map((n) => [String(n), points(of(n), base)]));
    }
    process.exit(0);
  }
  if (process.argv.includes("--mates")) {
    const held: [string, string, string][] = [["arch", "bows", "pierce"], ["spear", "polearms", "pierce"], ["skirm", "knives", "pierce"], ["line", "blades", "cut"], ["mage", "fire", "fire"]];
    const pack = (kind: string, level: number) => {
      const c: any = creaturesOf("wolves");
      for (const x of [c.many, c.big]) x.resist = level ? { [kind]: level } : {};
      return c;
    };
    for (const [type, skill, kind] of held) {
      if (only && !only.includes(type)) continue;
      for (const [foe, more] of [["6, mod 1", { mod: 1, strength: 6 }], ["8, mod 3", { mod: 3, strength: 8 }]] as [string, any][]) {
        // the hero strikes with a mace and the other companion with arcana, which no level here touches
        const row = (level: number): Row => ({ ...more, kind: "beasts", family: "wolves", sheet: start(), gear: { skill: "maces", atk: 1, armour: 0, attr: {} }, creatures: pack(kind, level),
          companions: [{ who: "x", type, sheet: start(), gear: { skill, atk: 1, armour: 0, attr: {} } }, COMPANIONS[1]] });
        const base = row(0);
        show(`${type} (${skill}), strength ${foe}`, ([["weak", -1], ["resist", 1], ["much", 2]] as [string, number][]).map(([l, n]) => [l, points(row(n), base)]));
      }
    }
    process.exit(0);
  }
  if (process.argv.includes("--named")) {
    for (const family of ["wolves", "boars", "vermin", "dead", "monsters", "goblins", "spiders", "orcs", "golems", "folk", "mythic"]) {
      if (only && !only.includes(family)) continue;
      const row = (strength: number, named: boolean): Row => ({ mod: 3, strength, kind: "beasts", family, sheet: start(), named });
      console.log(`${family.padEnd(10)}${[8, 9, 10].map((n) => { const a = run(row(n, false)).won, b = run(row(n, true)).won; return `strength ${n}: ${pct(a)} -> ${pct(b)} (${(((b - a) / N) * 100).toFixed(1)})`; }).join("   ")}`);
    }
    process.exit(0);
  }
}

// Schools of magic by rank: the same party, whose mage holds a staff and knows one school at ranks 0 to 5, so
// each step is what that rank's spell gives in the code's hands. `--only=fire,air` keeps those schools; `casts` how
// often each spell was used a battle at rank 5. `bun scripts/simulate-battle.ts 300 --spells`
if (process.argv.includes("--spells")) {
  const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7).split(",");
  // `--ranks=3,4,5` and `--foe=1` (0 to 4) keep a run short; run schools side by side in processes of their own
  const ranks = (process.argv.find((arg) => arg.startsWith("--ranks="))?.slice(8).split(",") ?? ["0", "1", "2", "3", "4", "5"]).map(Number);
  const which = process.argv.find((arg) => arg.startsWith("--foe="))?.slice(6);
  const willed = (wil: number) => {
    const c: any = creaturesOf("wolves");
    for (const x of [c.many, c.big]) { x.resist = {}; x.attrs = { ...x.attrs, wil }; }
    return c;
  };
  const FOES: [string, Partial<Row>][] = [["band 6, mod 1", { mod: 1, strength: 6 }], ["band 9, mod 3", { mod: 3, strength: 9 }], ["orcs 8, mod 3", { mod: 3, strength: 8, kind: "beasts", family: "orcs" }],
    // the same pack with a weak and a strong Will: what Will alone takes from a school's spells
    ...([1, 6].map((wil) => [`Will ${wil}, wolves 8`, { mod: 3, strength: 8, kind: "beasts", family: "wolves", creatures: willed(wil) }]) as [string, Partial<Row>][])];
  for (const school of B.MAGIC_KINDS as string[]) {
    if (only && !only.includes(school)) continue;
    for (const [i, [label, foe]] of FOES.entries()) {
      if (which && Number(which) !== i) continue;
      const cells: string[] = [];
      let casts: Record<string, number> = {};
      for (const rank of ranks) {
        const sheet = newSheet("sellsword", { attrs: false });
        sheet.skills[school] = { rank, marks: 0 };
        casts = {};
        const t = run({ mod: 1, strength: 6, sheet: newSheet("sellsword", { attrs: false }), ...foe, companions: [COMPANIONS[0], { who: "caster", type: "mage", sheet, gear: { skill: "arcana", atk: 1, armour: 0, attr: {} } }] } as Row, casts);
        cells.push(pct(t.won));
      }
      console.log(`${school.padEnd(7)} ${label.padEnd(14)} ranks ${ranks.join("/")}: ${cells.join(" ")}   casts ${Object.entries(casts).map(([id, n]) => `${id} ${(n / N).toFixed(2)}`).join(", ")}`);
    }
  }
  process.exit(0);
}

if (!process.argv.includes("--perks-only")) {
console.log(`${N} battles per row, code on both sides, hero + archer + mage\n`);
console.log("A band of 6 to 10, the start of the game and after:");
for (const strength of [5, 6, 7]) line(`  mod 1, strength ${strength}`, { mod: 1, strength });
for (const mod of [2, 3, 5]) line(`  mod ${mod}, strength 7`, { mod, strength: 7 });
console.log("\nBand size (mod 1, strength 6):");
for (const size of [2, 4, 6, 10, 16, 30]) line(`  size ${size}`, { mod: 1, strength: 6, size });
console.log("\nBeasts (mod 1):");
for (const strength of [3, 4, 5, 6, 7]) line(`  strength ${strength}`, { mod: 1, strength, kind: "beasts" });
// each family as land sends it: its pace (BEAST_MOVE) and its creatures' numbers (CREATURES in land)
console.log("\nBeasts by family, strength 6 (mod 1):");
for (const family of ["wolves", "boars", "dead", "spiders", "golems", "goblins"]) line(`  ${family}`, { mod: 1, strength: 6, kind: "beasts", family });
console.log("\nThe hero alone (mod 1):");
for (const strength of [5, 6]) line(`  strength ${strength}`, { mod: 1, strength, companions: [] });

// Hero sheets (the design notes): the grid's modifier is land's `battleMod` (no attributes), the figure comes
// from the battle's `unitFromSheet`; "quick" is the one-roll fight with land's `sheetMod`. A row's points are spent by
// hand on top of the calling.
const sheetRow = (sheet: any, rank: string, level: number, strength: number, companions?: unknown[]) =>
  ({ mod: battleMod(sheet, rank, level), quick: sheetMod(sheet, rank, level), strength, sheet, companions });
const spend = (sheet: any, points: Record<string, number>) => {
  for (const [a, n] of Object.entries(points)) sheet.attrs[a] = Math.min(10, sheet.attrs[a] + n);
  return sheet;
};
const SHEETS: [string, any, string, number][] = [
  ["start sheet (all 3, Blades 1)", newSheet("sellsword", { attrs: false }), "F", 1],
  ["sellsword, calling only", newSheet("sellsword"), "F", 1],
  ["sellsword +3 END", spend(newSheet("sellsword"), { end: 3 }), "F", 1],
  ["sellsword +2 MIG +1 WIL", spend(newSheet("sellsword"), { mig: 2, wil: 1 }), "F", 1],
  ["deserter +3 END", spend(newSheet("deserter"), { end: 3 }), "F", 1],
  ["peddler +3 PRE", spend(newSheet("peddler"), { pre: 3 }), "F", 1],
  ["sellsword E1, +8 spread", spend(newSheet("sellsword"), { mig: 3, end: 3, agi: 1, wil: 1 }), "E", 1],
];
for (const strength of [6, 7]) {
  console.log(`\nHero sheets, a band of strength ${strength}, hero + archer + mage:`);
  for (const [label, sheet, rank, level] of SHEETS) line(`  ${label}`, sheetRow(sheet, rank, level, strength));
}
console.log("\nHero sheets, alone, strength 5:");
for (const [label, sheet, rank, level] of SHEETS) line(`  ${label}`, sheetRow(sheet, rank, level, 5, []));

console.log("\nSmall groups (rank F start sheet, mod 1; code on both sides):");
for (const strength of [3, 4, 5]) for (const kind of ["beasts", "band"]) for (const count of [1, 2, 3]) {
  for (const [company, companions] of [["alone", []], ["archer", [COMPANIONS[0]]], ["mage", [COMPANIONS[1]]]] as [string, unknown[]][]) {
    const t = run({ mod: 1, strength, kind, count, sheet: SHEETS[0][1], companions });
    console.log(`  strength ${strength} ${kind.padEnd(6)} ${count} ${company.padEnd(6)} win ${pct(t.won)}`);
  }
}

console.log("\nWeapon rank, a band of strength 6:");
for (let rank = 1; rank <= 5; rank++) {
  const sheet = newSheet("sellsword", { attrs: false });
  sheet.skills.blades.rank = rank;
  line(`  blades ${rank}`, sheetRow(sheet, "F", 1, 6));
}

// Kits: the rank F start sheet alone, with what it wears. The commander's modifier is the rank of the weapon
// in hand, so a weapon the sheet has no rank in (spear, bow, knife) loses that point, as in play.
const kitOf = (worn: Record<string, string>) => {
  const kit: any = startKit("sellsword");
  for (const [slot, base] of Object.entries(worn)) kit.worn[slot] = { id: `sim${slot}`, base, q: 1, known: true };
  return kit;
};
const KITS: [string, Record<string, string>][] = [
  ["start kit (sword, clothes)", {}],
  ["sword, shield, padded coat", { offhand: "shield", armour: "gambeson" }],
  ["sword, shield, mail", { offhand: "shield", armour: "mail" }],
  ["spear", { weapon: "spear" }],
  ["bow", { weapon: "bow" }],
  ["knife", { weapon: "knife" }],
];
console.log("\nKits, the rank F start sheet alone:");
for (const [label, worn] of KITS) {
  const sheet = newSheet("sellsword", { attrs: false });
  const kit = gearOf(kitOf(worn));
  const row = { mod: battleMod(sheet, "F", 1, kit.skill), sheet, gear: kit, companions: [] };
  console.log(`  ${label}`);
  for (const kind of ["beasts", "band"]) {
    const cells = [1, 2, 3].map((count) => `${count}: ${pct(run({ ...row, strength: 4, kind, count }).won)}`);
    console.log(`    strength 4 ${kind.padEnd(6)} ${cells.join("  ")}`);
  }
  for (const strength of [5, 6]) {
    const t = run({ ...row, strength });
    console.log(`    a band, strength ${strength}: win ${pct(t.won)}  clean ${pct(t.clean)}  hero fell ${pct(t.heroFell)}  rounds ${(t.rounds / N).toFixed(1)}`);
  }
}

}
console.log("\nEnabled battle perks, same sheet and seed with and without each perk:");
for (const [id, spec] of Object.entries(B.BATTLE_PERKS) as [string, any][]) {
  const requested = process.argv.find((arg) => arg.startsWith("--perk="))?.slice(7).split(",");
  if (requested && !requested.includes(id)) continue;
  const type = spec.types.includes("line") ? "line" : spec.types[0];
  const sheet = newSheet("sellsword", { attrs: false });
  sheet.skills[spec.skill] = { rank: spec.rank, marks: 25 };
  const companions: any[] = type === "line" ? COMPANIONS.map((x) => ({ ...x })) : [{ who: "perk", type, sheet }, { who: "other", type: id === "phalanx" ? "spear" : "mage" }];
  const hero = type === "line" ? sheet : newSheet("sellsword", { attrs: false });
  const row: Row = { mod: 1, strength: 6, kind: id === "beast_lore" ? "beasts" : "band", sheet: hero, companions };
  // a rank lower and no pick: a lone perk would otherwise already work in the "before" run
  sheet.skills[spec.skill].rank = spec.rank - 1;
  const before = run(row);
  sheet.skills[spec.skill].rank = spec.rank;
  sheet.perks = [id];
  const after = run(row);
  console.log(`  ${id.padEnd(18)} win ${before.won}/${after.won} (${((after.won - before.won) / N * 100).toFixed(1)} points) clean ${before.clean}/${after.clean} damage ${before.damage}/${after.damage} morale ${before.morale}/${after.morale} reactions ${before.reactions}/${after.reactions} rallies ${before.rallies}/${after.rallies} rounds ${before.rounds}/${after.rounds} guards ${before.guards}/${after.guards} braces ${before.braces}/${after.braces} supports ${before.supports}/${after.supports}`);
}

// Battle actives: the same sheet a rank short of the active and at its rank; every figure is steered by
// code, so this is what the code makes of each. Buy them off is left out: the code never spends the party's purse.
if (!process.argv.includes("--perks-only")) {
console.log("\nBattle actives, same sheet and seed a rank short of each active and at its rank (uses: actives used by ours):");
for (const [id, spec] of Object.entries(B.BATTLE_ACTIVES) as [string, any][]) {
  if (id === "buy_them_off") continue;
  const type = spec.types.includes("line") ? "line" : spec.types[0];
  const sheet = newSheet("sellsword", { attrs: false });
  sheet.skills[spec.skill] = { rank: spec.rank - 1, marks: 25 };
  const companions: any[] = type === "line" ? COMPANIONS.map((x) => ({ ...x })) : [{ who: "act", type, sheet }, { who: "other", type: "mage" }];
  const hero = type === "line" ? sheet : newSheet("sellsword", { attrs: false });
  const row: Row = { mod: 1, strength: 6, sheet: hero, companions };
  const before = run(row);
  sheet.skills[spec.skill].rank = spec.rank;
  const after = run(row);
  console.log(`  ${id.padEnd(18)} win ${pct(before.won)} /${pct(after.won)}  clean ${pct(before.clean)} /${pct(after.clean)}  hero fell ${pct(before.heroFell)} /${pct(after.heroFell)}  rounds ${(before.rounds / N).toFixed(1)}/${(after.rounds / N).toFixed(1)}  uses ${(after.skillsUs / N).toFixed(2)} a battle`);
}
// A named band: every foe has a sheet at rank 5 in the weapon, shield, leadership and arcana skills and Healing 3.
const named = newSheet("sellsword", { attrs: false });
for (const [k, r] of Object.entries({ blades: 5, polearms: 5, bows: 5, shields: 5, leadership: 5, arcana: 5, healing: 3 })) named.skills[k] = { rank: r, marks: 25 };
const foeSheets = Object.fromEntries(["foe0", "foe1", "foe2", "foe3"].map((id) => [id, named]));
console.log("\nA named band, every foe with a rank 5 sheet (mod 1, hero + archer + mage):");
for (const strength of [5, 6]) {
  const t = run({ mod: 1, strength, foeSheets });
  console.log(`  strength ${strength}: win ${pct(t.won)}  clean ${pct(t.clean)}  hero fell ${pct(t.heroFell)}  rounds ${(t.rounds / N).toFixed(1)}  foes' actives ${(t.skillsThem / N).toFixed(2)} a battle`);
}
}

// The actives, with a player who uses them (`skilledTurn`): a rank below the active and the active's rank, same seeds.
// Buy them off needs coins and Slip away leaves the field, so neither wins a fight.
if (process.argv.includes("--actives")) {
  console.log("\nBattle actives, used by a simple player, same sheet and seed with and without each active:");
  const requested = process.argv.find((arg) => arg.startsWith("--active="))?.slice(9).split(",");
  for (const [id, spec] of Object.entries(B.BATTLE_ACTIVES) as [string, any][]) {
    if (id === "buy_them_off" || id === "slip_away" || (requested && !requested.includes(id))) continue;
    // an active every figure may use sits with the mage companion, whose own blow is the weakest to give up
    const type = spec.types.length === 5 ? "mage" : spec.types.includes("line") ? "line" : spec.types[0];
    const sheet = newSheet("sellsword", { attrs: false });
    sheet.skills[spec.skill] = { rank: spec.rank - 1, marks: 25 };
    const companions: any[] = type === "line" ? COMPANIONS.map((x) => ({ ...x })) : [{ who: "skill", type, sheet }, { who: "other", type: type === "mage" ? "arch" : "mage" }];
    const hero = type === "line" ? sheet : newSheet("sellsword", { attrs: false });
    const row: Row = { mod: 1, strength: 6, kind: "band", sheet: hero, companions, skilled: true };
    const before = run(row);
    sheet.skills[spec.skill].rank = spec.rank;
    const after = run(row);
    console.log(`  ${id.padEnd(18)} win ${before.won}/${after.won} (${((after.won - before.won) / N * 100).toFixed(1)} points) clean ${before.clean}/${after.clean} rounds ${before.rounds}/${after.rounds}`);
  }
}

// Perk builds: the grid with a player who uses the actives next to the quick fight before and with the perk
// modifier. "same ranks, no picks" keeps the ranks (so the lone perks and the actives) and drops the picks.
if (process.argv.includes("--builds") || !process.argv.includes("--perks-only")) {
  const build = (picks: boolean, party: boolean) => {
    const hero = newSheet("sellsword", { attrs: false });
    hero.skills.blades.rank = 4;
    hero.skills.leadership = { rank: 5, marks: 0 };
    if (picks) hero.perks = ["duellist", "iron_discipline"];
    if (!party) return { hero, companions: COMPANIONS.map((x) => ({ ...x })) };
    const spear = newSheet("sellsword", { attrs: false });
    spear.skills.polearms = { rank: 4, marks: 0 };
    if (picks) spear.perks = ["long_guard", "hook"];
    const mage = newSheet("witch", { attrs: false });
    mage.skills.arcana = { rank: 5, marks: 0 };
    if (picks) mage.perks = ["warm_hearth"];
    return { hero, companions: [{ who: "s", type: "spear", sheet: spear }, { who: "m", type: "mage", sheet: mage }] };
  };
  const BUILDS: [string, any][] = [
    ["start sheet, no perks", { hero: newSheet("sellsword", { attrs: false }), companions: COMPANIONS }],
    ["hero B4 L5, no picks", build(false, false)],
    ["hero B4 L5, duellist + iron", build(true, false)],
    ["party, same ranks, no picks", build(false, true)],
    ["party, all picks", build(true, true)],
  ];
  for (const strength of [7, 9]) {
    console.log(`\nPerk builds, a band of strength ${strength}, actives used:`);
    for (const [label, x] of BUILDS) line(`  ${label}`, { mod: battleMod(x.hero, "F", 1), quick: sheetMod(x.hero, "F", 1), strength, sheet: x.hero, companions: x.companions, skilled: true });
  }
}

// The start screen: the saved worlds, side by side, and the form that makes a new one. The form
// builds the province (its kind, settlements, households, wealth and the days it has lived before the start) with a
// map drawn from the same seeded code the server runs, and the hero the player starts as (name, sex, calling, a few
// attribute points, the profile). The land plugin checks both (`cleanProvSpec`, `cleanHeroSpec`); the page only offers.
// A world of many provinces adds the World panel: the number of provinces and kingdoms, climates,
// peoples, a background and figures, and the start province picked on the world map. The province panel then draws the
// start province from its record (`makeWorld`, `drawSpecOf`), as the server will.
// Two steps: the hero first, the world and the province behind a second tab, already filled in; Begin
// stays at the foot of the screen in both.
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { createWorld, deleteWorld, draftHero, openWorld, showStart, useGame, type HeroSpec, type WorldEntry } from "@/game/store";
import { currentLang, useT } from "@/lib/i18n";
import { Icon } from "@/ui/icons";
import humanArt from "@/ui/art/town-portraits/human.webp";
import portraitGrid from "@/ui/art/town-portraits.json";
import { drawWorldMap, kingdomColour, provinceAt, rasterOf, type WorldRaster } from "@/ui/worldMap";

const validJson = (s: string): boolean => {
  if (!s.trim()) return true;
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
};
const randomSeed = (): string => Math.random().toString(36).slice(2, 8);
const pickOf = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

export const KINDS = ["classic", ...(L.ECON_ARCHETYPES as string[])];
const COUNTS = ["towns", "castles", "villages", "fortresses"] as const;
type CountKey = (typeof COUNTS)[number];
export interface ProvForm { kind: string; counts: Record<CountKey, number | null>; pop: number | null; wealth: number; warm: number; name: string }
const noCounts = (): Record<CountKey, number | null> => ({ towns: null, castles: null, villages: null, fortresses: null });
export const emptyProv = (): ProvForm => ({ kind: "classic", counts: noCounts(), pop: null, wealth: 50, warm: L.RULES.prov.warmDays, name: "" });
/** The province record the form sends; null keeps today's province (the classic kind with nothing changed). */
export function provSpec(f: ProvForm): Record<string, unknown> | null {
  const counts = Object.fromEntries(COUNTS.filter((k) => f.counts[k] != null).map((k) => [k, f.counts[k]]));
  const plain = f.kind === "classic" && !Object.keys(counts).length && f.pop == null && f.wealth === 50 && !f.name.trim() && f.warm === L.RULES.prov.warmDays;
  if (plain) return null;
  return { ...(f.kind !== "classic" ? { archetype: f.kind } : {}), ...counts, ...(f.pop != null ? { pop: f.pop } : {}), ...(f.wealth !== 50 ? { wealth: f.wealth } : {}), warm: f.warm, ...(f.name.trim() ? { name: f.name.trim() } : {}) };
}

// ---------- the world of many provinces ----------
const WR = L.RULES.world;
export interface WorldForm { on: boolean; provinces: number; kingdoms: number; climates: string[]; peoples: string[]; towns: string; premise: string; figures: string; start: string }
export const emptyWorldForm = (): WorldForm => ({ on: true, provinces: WR.provinces.def, kingdoms: WR.kingdoms.def, climates: [...(L.CLIMATES as string[])], peoples: ["human"], towns: "normal", premise: "", figures: "", start: "" });
/** The world setup the form sends (`cleanWorldSpec` checks it); null keeps one province, as before. */
export function worldSpec(f: WorldForm): Record<string, unknown> | null {
  if (!f.on) return null;
  return {
    provinces: f.provinces,
    kingdoms: Math.min(f.kingdoms, f.provinces),
    climates: f.climates,
    peoples: f.peoples,
    towns: f.towns,
    ...(f.premise.trim() ? { premise: f.premise.trim() } : {}),
    ...(f.figures.trim() ? { figures: f.figures.trim() } : {}),
    ...(f.start ? { start: f.start } : {}),
  };
}
/** What the player changed for the start province of a world: the kind "world" keeps the record's own. */
export function worldOver(f: ProvForm): Record<string, unknown> {
  const counts = Object.fromEntries(COUNTS.filter((k) => f.counts[k] != null).map((k) => [k, f.counts[k]]));
  return { ...(f.kind !== "world" ? { archetype: f.kind } : {}), ...counts, ...(f.pop != null ? { pop: f.pop } : {}), ...(f.wealth !== 50 ? { wealth: f.wealth } : {}), warm: f.warm, ...(f.name.trim() ? { name: f.name.trim() } : {}) };
}
/** The world's skeleton from the same seeded code the server runs; null if the setup cannot be made. */
export function previewSkeleton(seed: string, lang: string, spec: Record<string, unknown> | null): any | null {
  if (!spec) return null;
  try {
    return L.makeWorld(seed, spec, lang);
  } catch {
    return null;
  }
}

export const CALLING_IDS = Object.keys(L.CALLINGS) as string[];
export interface HeroForm { name: string; sex: "" | "f" | "m"; calling: string; points: Record<string, number>; profile: { look: string; manner: string; wants: string; backstory: string } }
export const emptyHero = (): HeroForm => ({ name: "", sex: "m", calling: "sellsword", points: {}, profile: { look: "", manner: "", wants: "", backstory: "" } });
const baseAttr = (calling: string, a: string): number => L.RULES.sheet.attrStart + ((L.CALLINGS as any)[calling]?.attrs?.[a] || 0);
export const pointsLeft = (h: HeroForm): number => L.RULES.sheet.startPoints - Object.values(h.points).reduce((n, v) => n + v, 0);
/** A hero drawn at random: a sex, a name of the world's language, a calling and its points; the profile is kept. */
export function randomHero(lang: string, keep?: HeroForm): HeroForm {
  const sex: "f" | "m" = Math.random() < 0.5 ? "f" : "m";
  const calling = pickOf(CALLING_IDS);
  const points: Record<string, number> = {};
  for (let i = 0; i < L.RULES.sheet.startPoints; i++) {
    const open = (L.ATTRS as string[]).filter((a) => baseAttr(calling, a) + (points[a] || 0) < L.RULES.sheet.startAttrMax);
    if (!open.length) break;
    const a = pickOf(open);
    points[a] = (points[a] || 0) + 1;
  }
  return { name: pickOf(L.namesBySex("human", lang, sex) as string[]), sex, calling, points, profile: keep?.profile || emptyHero().profile };
}
export function heroSpec(h: HeroForm): HeroSpec {
  const profile = Object.fromEntries(Object.entries(h.profile).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  return { name: h.name.trim(), sex: h.sex, calling: h.calling, points: h.points, ...(Object.keys(profile).length ? { profile } : {}) };
}

// ---------- the map preview: the same newWorld the server runs, without the warm-up (it moves prices, not the land) ----------
const GROUND: Record<string, string> = { ".": "#87a05a", f: "#44703e", h: "#a3925f", s: "#5f6e4c", m: "#7f766a", "^": "#ddd8cf", w: "#3d6c97" };
const MARK: Record<string, string> = { town: "#f1c24a", castle: "#d9534f", village: "#f4efe3", fortress: "#8e2f2b" };
const CELL = 6;
interface Preview { st: any; grid: any }
export function previewWorld(seed: string, lang: string, province: Record<string, unknown> | null, terms?: unknown): Preview | null {
  try {
    const w = L.newWorld({ seed, lang, terms, province: province ? { ...province, warm: 0 } : null }) as unknown as { grid: any; state: any };
    return w.grid ? { st: w.state, grid: w.grid } : null;
  } catch {
    return null;
  }
}
function drawPreview(canvas: HTMLCanvasElement, w: Preview): void {
  const { grid, st } = w;
  canvas.width = grid.w * CELL;
  canvas.height = grid.h * CELL;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  grid.rows.forEach((row: string, y: number) => {
    for (let x = 0; x < row.length; x++) {
      ctx.fillStyle = GROUND[row[x]] || GROUND["."];
      ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  });
  const mid = (v: number) => v * CELL + CELL / 2;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#5c9bd1";
  ctx.lineWidth = 2;
  for (const river of grid.rivers || []) {
    ctx.beginPath();
    river.forEach(([x, y]: number[], i: number) => (i ? ctx.lineTo(mid(x), mid(y)) : ctx.moveTo(mid(x), mid(y))));
    ctx.stroke();
  }
  ctx.strokeStyle = "#d8b77a";
  ctx.lineWidth = 1.6;
  for (const road of grid.roads || []) {
    ctx.beginPath();
    road.forEach((i: number, k: number) => {
      const x = mid(i % grid.w), y = mid(Math.floor(i / grid.w));
      if (k) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
  for (const p of st.places) {
    const big = p.kind === "town" || p.kind === "castle" || p.kind === "fortress";
    ctx.beginPath();
    ctx.arc(mid(p.x), mid(p.y), big ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = MARK[p.kind] || "#b9b2a6";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.stroke();
  }
  ctx.font = "bold 11px Georgia, serif";
  ctx.textAlign = "center";
  for (const p of st.places.filter((q: any) => q.kind === "town" || q.kind === "castle" || q.kind === "fortress")) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.strokeText(p.name, mid(p.x), mid(p.y) - 8);
    ctx.fillStyle = "#fff";
    ctx.fillText(p.name, mid(p.x), mid(p.y) - 8);
  }
}
/** The start province of a world drawn from its record, as the server will draw it. */
export function previewStart(world: any, seed: string, lang: string, over: Record<string, unknown>, terms?: unknown): Preview | null {
  try {
    const d = L.drawSpecOf(world, world.start, over) as any;
    if (!d) return null;
    const w = L.newWorld({ seed, lang, terms, province: { ...d.province, warm: 0 }, races: d.races, seat: d.seat, capital: d.capital, danger: d.danger } as any) as unknown as { grid: any; state: any };
    return w.grid ? { st: w.state, grid: w.grid } : null;
  } catch {
    return null;
  }
}
/** What a drawn province holds, counted from its places and people. */
export function previewCounts(st: any): Record<CountKey | "lords", number> {
  const n = (kind: string) => st.places.filter((p: any) => p.kind === kind).length;
  return { towns: n("town"), castles: n("castle"), villages: n("village"), fortresses: n("fortress"), lords: st.people.filter((p: any) => p.role === "lord").length };
}

function Stepper({ label, value, drawn, min, max, onChange, disabled }: { label: string; value: number | null; drawn: number; min: number; max: number; onChange: (v: number | null) => void; disabled?: boolean }) {
  const shown = value ?? drawn;
  return (
    <div className="km-step">
      <span>{label}</span>
      <div className="km-stepbox">
        <button type="button" className="btn" disabled={disabled || shown <= min} onClick={() => onChange(Math.max(min, shown - 1))} aria-label={`${label} −`}>−</button>
        <strong className={value == null ? "auto" : ""}>{shown}</strong>
        <button type="button" className="btn" disabled={disabled || shown >= max} onClick={() => onChange(Math.min(max, shown + 1))} aria-label={`${label} +`}>+</button>
      </div>
    </div>
  );
}

/** The start province the form would make, drawn again a moment after the last change. */
function usePreview(prov: ProvForm, seed: string, lang: string, terms: unknown, world: any | null): Preview | null {
  const spec = world ? worldOver(prov) : provSpec(prov);
  const [preview, setPreview] = useState<Preview | null>(null);
  const key = JSON.stringify([seed, lang, spec, terms ?? null, world ? [world.seed, world.provinces.length, world.start] : null]);
  useEffect(() => {
    const timer = setTimeout(() => setPreview(world ? previewStart(world, seed, lang, spec as Record<string, unknown>, terms) : previewWorld(seed, lang, spec, terms)), 200);
    return () => clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return preview;
}
function PreviewMap({ preview }: { preview: Preview | null }) {
  const tr = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (preview && canvas.current) drawPreview(canvas.current, preview);
  }, [preview]);
  return <canvas ref={canvas} aria-label={tr("start.mapLabel")} />;
}

function ProvincePanel({ prov, setProv, setSeed, making, direction, world, preview }: { prov: ProvForm; setProv: (f: ProvForm) => void; setSeed: (s: string) => void; making: boolean; direction: string; world: any | null; preview: Preview | null }) {
  const tr = useT();
  const rec = world ? world.provinces.find((p: any) => p.id === world.start) : null;
  const kinds = world ? ["world", ...KINDS] : KINDS;
  const drawn = preview ? previewCounts(preview.st) : null;
  const P = L.RULES.prov;
  const setCount = (k: CountKey, v: number | null) => setProv({ ...prov, counts: { ...prov.counts, [k]: v } });
  const wealthWord = prov.wealth < 35 ? "poor" : prov.wealth > 65 ? "rich" : "plain";
  return (
    <section className="km-start-panel km-glass">
      <h2>{tr("start.province")}</h2>
      <div className="km-prev">
        <PreviewMap preview={preview} />
        <button type="button" className="btn km-prev-roll" onClick={() => setSeed(randomSeed())} disabled={making} title={tr("start.reroll")}>
          <Icon name="dice" size={18} line />
          <span>{tr("start.reroll")}</span>
        </button>
      </div>
      {preview && drawn && (
        <p className="km-prev-line">
          <strong>{preview.st.province.name}</strong>
          {" · "}
          {tr("start.holds", { towns: drawn.towns, castles: drawn.castles, villages: drawn.villages, fortresses: drawn.fortresses, lords: drawn.lords })}
        </p>
      )}
      {direction.trim() && <p className="km-note">{tr("start.directionMap")}</p>}
      <div className="km-field">
        <span>{tr("start.kind")}</span>
        <div className="km-seg">
          {kinds.map((k) => (
            <button key={k} type="button" className={`btn${prov.kind === k ? " on" : ""}`} aria-pressed={prov.kind === k} disabled={making} onClick={() => setProv({ ...prov, kind: k, counts: noCounts() })}>
              {tr(`start.kind.${k}`)}
            </button>
          ))}
        </div>
        <span className="km-note">{prov.kind === "world" && rec ? tr("start.kindLine.world", { kind: tr(`start.kind.${rec.archetype}`), climate: tr(`start.climate.${rec.climate}`) }) : tr(`start.kindLine.${prov.kind}`)}</span>
      </div>
      <div className="km-field">
        <span>{tr("start.settlements")}</span>
        <div className="km-steps">
          {COUNTS.map((k) => (
            <Stepper key={k} label={tr(`start.count.${k}`)} value={prov.counts[k]} drawn={drawn ? drawn[k] : P.min[k]} min={P.min[k]} max={P.max[k]} disabled={making} onChange={(v) => setCount(k, v)} />
          ))}
        </div>
        <span className="km-note">
          {tr("start.countsNote")}
          {COUNTS.some((k) => prov.counts[k] != null) && (
            <>
              {" "}
              <button type="button" className="km-link" onClick={() => setProv({ ...prov, counts: noCounts() })}>{tr("start.countsAuto")}</button>
            </>
          )}
        </span>
      </div>
      <label className="km-field">
        <span>{tr("start.wealth")}: {tr(`start.wealth.${wealthWord}`)}</span>
        <input type="range" min={0} max={100} step={5} value={prov.wealth} disabled={making} onChange={(e) => setProv({ ...prov, wealth: Number(e.target.value) })} />
      </label>
      <label className="km-field">
        <span>{tr("start.warm", { n: prov.warm })}</span>
        <input type="range" min={0} max={60} step={1} value={prov.warm} disabled={making} onChange={(e) => setProv({ ...prov, warm: Number(e.target.value) })} />
        <span className="km-note">{tr("start.warmNote")}</span>
      </label>
      <div className="km-row2">
        <label className="km-field">
          <span>{tr("start.pop")}</span>
          <input type="number" min={20} max={20000} value={prov.pop ?? ""} placeholder={tr("start.auto")} disabled={making} onChange={(e) => setProv({ ...prov, pop: e.target.value === "" ? null : Math.max(20, Math.min(20000, Number(e.target.value) || 20)) })} />
        </label>
        <label className="km-field">
          <span>{tr("start.name")}</span>
          <input value={prov.name} maxLength={60} placeholder={tr("start.auto")} disabled={making} onChange={(e) => setProv({ ...prov, name: e.target.value })} />
        </label>
      </div>
    </section>
  );
}

/** The hero step's word on where the game starts: the province as drawn, and the way to change it. */
function PlaceCard({ preview, world, making, onChange }: { preview: Preview | null; world: any | null; making: boolean; onChange: () => void }) {
  const tr = useT();
  const rec = world ? world.provinces.find((p: any) => p.id === world.start) : null;
  const king = rec ? world.kingdoms.find((k: any) => k.id === rec.kingdom) : null;
  return (
    <section className="km-start-panel km-glass km-start-place">
      <div className="km-start-panelhead">
        <h2>{tr("start.where")}</h2>
        <button type="button" className="btn" disabled={making} onClick={onChange}>{tr("start.change")}</button>
      </div>
      <div className="km-prev"><PreviewMap preview={preview} /></div>
      {preview && (
        <p>
          <strong>{preview.st.province.name}</strong>
          {king && <span className="km-note">{king.name}</span>}
        </p>
      )}
    </section>
  );
}

type ProfileKey = keyof HeroForm["profile"];
const PROFILE_KEYS: ProfileKey[] = ["look", "manner", "wants", "backstory"];
/** The hero panel: on the start screen and after the hero falls. Random hero and the pen ask the model for the
 *  profile fields left empty; what the model wrote is replaced by the next draw, what the player typed is kept. */
export function HeroPanel({ hero, setHero, lang, making, direction = "", title }: { hero: HeroForm; setHero: (h: HeroForm) => void; lang: string; making: boolean; direction?: string; title?: string }) {
  const tr = useT();
  const left = pointsLeft(hero);
  const S = L.RULES.sheet;
  const calling = (L.CALLINGS as any)[hero.calling];
  const fight = L.callingFight(hero.calling) as { weapon: string; skill: string; rank: number };
  const weapon = fight.weapon;
  const setPoint = (a: string, d: number) => setHero({ ...hero, points: { ...hero.points, [a]: Math.max(0, (hero.points[a] || 0) + d) } });
  const latest = useRef(hero);
  latest.current = hero;
  const auto = useRef<Set<ProfileKey>>(new Set());
  const [drafting, setDrafting] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = making || drafting;
  const write = async (h: HeroForm) => {
    setDrafting(true);
    setFailed(false);
    const got = await draftHero(heroSpec(h), lang, direction.trim());
    setDrafting(false);
    if (!got) return setFailed(true);
    const now = latest.current;
    const profile = { ...now.profile };
    for (const k of PROFILE_KEYS) {
      if (got[k] && !profile[k].trim()) {
        profile[k] = got[k];
        auto.current.add(k);
      }
    }
    setHero({ ...now, profile });
  };
  const drawHero = () => {
    // the model's fields of the last draw go with it; the player's own stay
    const profile = { ...hero.profile };
    for (const k of auto.current) profile[k] = "";
    auto.current.clear();
    const next = randomHero(lang, { ...hero, profile });
    setHero(next);
    void write(next);
  };
  return (
    <section className="km-start-panel km-glass">
      <div className="km-start-panelhead">
        <h2>{title || tr("start.hero")}</h2>
        <button type="button" className="btn" disabled={busy} onClick={drawHero}>
          <Icon name="dice" size={18} line />
          <span>{tr("start.randomHero")}</span>
        </button>
      </div>
      <div className="km-row2">
        <label className="km-field">
          <span>{tr("new.heroName")}</span>
          <div className="km-inline">
            <input value={hero.name} onChange={(e) => setHero({ ...hero, name: e.target.value })} maxLength={40} placeholder={tr("new.heroNameHint")} disabled={making} />
            <button type="button" className="btn ib" disabled={making} title={tr("start.randomName")} aria-label={tr("start.randomName")} onClick={() => setHero({ ...hero, name: pickOf(L.namesBySex("human", lang, hero.sex === "f" ? "f" : "m") as string[]) })}>
              <Icon name="dice" size={18} line />
            </button>
          </div>
        </label>
        <label className="km-field">
          <span>{tr("new.heroSex")}</span>
          <select value={hero.sex} onChange={(e) => setHero({ ...hero, sex: e.target.value as "" | "f" | "m" })} disabled={making}>
            <option value="m">{tr("new.heroSex.m")}</option>
            <option value="f">{tr("new.heroSex.f")}</option>
            <option value="">{tr("new.heroSex.none")}</option>
          </select>
        </label>
      </div>
      <div className="km-field">
        <span>{tr("start.calling")}</span>
        <div className="km-callings">
          {CALLING_IDS.map((c) => {
            const cl = (L.CALLINGS as any)[c];
            return (
              <button key={c} type="button" className={`km-calling${hero.calling === c ? " on" : ""}`} aria-pressed={hero.calling === c} disabled={making} onClick={() => setHero({ ...hero, calling: c, points: {} })}>
                <strong>{tr(`hero.calling.${c}`)}</strong>
                <span>{Object.entries(cl.attrs).map(([a, n]) => `${(n as number) > 0 ? "+" : "−"}${Math.abs(n as number)} ${tr(`hero.attr.${a}`)}`).join(", ")}</span>
              </button>
            );
          })}
        </div>
        <p className="km-note">
          {tr("start.callingSkills", { skills: Object.entries(calling.skills).map(([k, r]) => `${(L.SKILL_NAMES as any)[k]?.[currentLang()] || k} ${r}`).join(", "), weapon: weapon ? L.itemName(weapon, currentLang()) : "—" })}
        </p>
        <p className="km-note">{tr(`start.quirk.${hero.calling}`, { days: L.RULES.calling.farmhandDays, coins: L.RULES.calling.peddlerCoins })}</p>
        {!fight.rank && <p className="km-note warn">{tr("start.noWeaponSkill", { weapon: L.itemName(weapon, currentLang()) })}</p>}
      </div>
      <div className="km-field">
        <span>{tr("start.attrs", { n: left })}</span>
        <div className="km-attrs">
          {(L.ATTRS as string[]).map((a) => {
            const base = baseAttr(hero.calling, a);
            const add = hero.points[a] || 0;
            return (
              <div key={a} className="km-step">
                <span>{tr(`hero.attr.${a}`)}</span>
                <div className="km-stepbox">
                  <button type="button" className="btn" disabled={making || add <= 0} onClick={() => setPoint(a, -1)} aria-label={`${tr(`hero.attr.${a}`)} −`}>−</button>
                  <strong className={add ? "up" : ""}>{base + add}</strong>
                  <button type="button" className="btn" disabled={making || left <= 0 || base + add >= S.startAttrMax} onClick={() => setPoint(a, 1)} aria-label={`${tr(`hero.attr.${a}`)} +`}>+</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <details className="km-field">
        <summary>{tr("start.profile")}</summary>
        <div className="km-inline">
          <button type="button" className="btn" disabled={busy || PROFILE_KEYS.every((k) => hero.profile[k].trim())} onClick={() => void write(hero)}>
            <Icon name="quill" size={18} line />
            <span>{drafting ? tr("start.profileWriting") : tr("start.profileWrite")}</span>
          </button>
        </div>
        {failed && <p className="km-note">{tr("start.profileFailed")}</p>}
        {PROFILE_KEYS.map((k) => (
          <label key={k} className="km-field">
            <span>{tr(`start.profile.${k}`)}</span>
            <textarea rows={k === "backstory" ? 3 : 2} maxLength={k === "backstory" ? 3000 : 1500} value={hero.profile[k]} disabled={making} onChange={(e) => { auto.current.delete(k); setHero({ ...hero, profile: { ...hero.profile, [k]: e.target.value } }); }} />
          </label>
        ))}
      </details>
    </section>
  );
}

function WorldPanel({ wf, setWf, world, making, onMode }: { wf: WorldForm; setWf: (f: WorldForm) => void; world: any | null; making: boolean; onMode: (on: boolean) => void }) {
  const tr = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const raster = useMemo<WorldRaster | null>(() => (world ? rasterOf(world) : null), [world]);
  useEffect(() => {
    if (world && raster && canvas.current) drawWorldMap(canvas.current, world, raster, world.start);
  }, [world, raster]);
  const rec = world ? world.provinces.find((p: any) => p.id === world.start) : null;
  const king = rec ? world.kingdoms.find((k: any) => k.id === rec.kingdom) : null;
  const toggle = (list: string[], x: string): string[] => (list.includes(x) ? (list.length > 1 ? list.filter((y) => y !== x) : list) : [...list, x]);
  const num = (v: string, min: number, max: number, def: number): number => Math.max(min, Math.min(max, Math.round(Number(v)) || def));
  return (
    <section className="km-start-panel km-glass">
      <div className="km-start-panelhead">
        <h2>{tr("start.world")}</h2>
        <div className="km-seg">
          <button type="button" className={`btn${!wf.on ? " on" : ""}`} aria-pressed={!wf.on} disabled={making} onClick={() => onMode(false)}>{tr("start.worldOff")}</button>
          <button type="button" className={`btn${wf.on ? " on" : ""}`} aria-pressed={wf.on} disabled={making} onClick={() => onMode(true)}>{tr("start.worldOn")}</button>
        </div>
      </div>
      {wf.on && (
        <>
          {world && raster && (
            <div className="km-prev km-wmap">
              <canvas
                ref={canvas}
                aria-label={tr("start.worldMapLabel")}
                onClick={(e) => {
                  if (making || !canvas.current) return;
                  const id = provinceAt(canvas.current, world, raster, e.clientX, e.clientY);
                  if (id) setWf({ ...wf, start: id });
                }}
              />
              {rec && king && (
                <p className="km-prev-line">
                  <span className="km-dot" style={{ background: kingdomColour(world, king.id) }} />
                  {tr("start.startAt", { name: rec.name, kingdom: king.name })}
                  {rec.capital ? ` · ${tr("start.capital")}` : ""}
                  {" · "}
                  {tr("start.worldLine", { p: world.provinces.length, k: world.kingdoms.length })}
                </p>
              )}
            </div>
          )}
          <span className="km-note">
            {tr("start.startPick")}
            {wf.start && (
              <>
                {" "}
                <button type="button" className="km-link" onClick={() => setWf({ ...wf, start: "" })}>{tr("start.startAuto")}</button>
              </>
            )}
          </span>
          <div className="km-row2">
            <label className="km-field">
              <span>{tr("start.provinces")}</span>
              <input type="number" min={WR.provinces.min} max={WR.provinces.max} value={wf.provinces} disabled={making} onChange={(e) => setWf({ ...wf, provinces: num(e.target.value, WR.provinces.min, WR.provinces.max, WR.provinces.def), start: "" })} />
            </label>
            <label className="km-field">
              <span>{tr("start.kingdoms")}</span>
              <input type="number" min={WR.kingdoms.min} max={WR.kingdoms.max} value={wf.kingdoms} disabled={making} onChange={(e) => setWf({ ...wf, kingdoms: num(e.target.value, WR.kingdoms.min, WR.kingdoms.max, WR.kingdoms.def), start: "" })} />
            </label>
          </div>
          <div className="km-field">
            <span>{tr("start.climates")}</span>
            <div className="km-seg">
              {(L.CLIMATES as string[]).map((c) => (
                <button key={c} type="button" className={`btn${wf.climates.includes(c) ? " on" : ""}`} aria-pressed={wf.climates.includes(c)} disabled={making} onClick={() => setWf({ ...wf, climates: toggle(wf.climates, c), start: "" })}>{tr(`start.climate.${c}`)}</button>
              ))}
            </div>
          </div>
          <div className="km-field">
            <span>{tr("start.peoples")}</span>
            <div className="km-seg">
              {(L.RACES as string[]).map((r) => (
                <button key={r} type="button" className={`btn${wf.peoples.includes(r) ? " on" : ""}`} aria-pressed={wf.peoples.includes(r)} disabled={making} onClick={() => setWf({ ...wf, peoples: toggle(wf.peoples, r) })}>{tr(`start.people.${r}`)}</button>
              ))}
            </div>
          </div>
          <div className="km-field">
            <span>{tr("start.towns")}</span>
            <div className="km-seg">
              {(L.TOWNS_WORDS as string[]).map((t) => (
                <button key={t} type="button" className={`btn${wf.towns === t ? " on" : ""}`} aria-pressed={wf.towns === t} disabled={making} onClick={() => setWf({ ...wf, towns: t })}>{tr(`start.towns.${t}`)}</button>
              ))}
            </div>
          </div>
          <label className="km-field">
            <span>{tr("start.premise")}</span>
            <textarea rows={2} maxLength={WR.textMax} value={wf.premise} placeholder={tr("start.premiseHint")} disabled={making} onChange={(e) => setWf({ ...wf, premise: e.target.value })} />
          </label>
          <label className="km-field">
            <span>{tr("start.figures")}</span>
            <textarea rows={2} maxLength={WR.textMax} value={wf.figures} placeholder={tr("start.figuresHint")} disabled={making} onChange={(e) => setWf({ ...wf, figures: e.target.value })} />
          </label>
          <span className="km-note">{tr("start.worldNote")}</span>
        </>
      )}
    </section>
  );
}

function NewWorldForm() {
  const g = useGame();
  const tr = useT();
  const [direction, setDirection] = useState("");
  const [lang, setLang] = useState(currentLang());
  const [seed, setSeed] = useState(randomSeed);
  const [words, setWords] = useState("");
  const [prov, setProv] = useState<ProvForm>(() => ({ ...emptyProv(), kind: "world" }));
  const [hero, setHero] = useState(emptyHero);
  const [wf, setWf] = useState(emptyWorldForm);
  const wspec = worldSpec(wf);
  const shownSeed = seed.trim() || "kingmaker";
  // the skeleton is made after a pause, so typing a number of provinces does not redraw the world on every key
  const [world, setWorld] = useState<any | null>(null);
  const wkey = JSON.stringify([shownSeed, lang, wspec]);
  useEffect(() => {
    if (!wspec) return setWorld(null);
    const timer = setTimeout(() => setWorld(previewSkeleton(shownSeed, lang, wspec)), 250);
    return () => clearTimeout(timer);
  }, [wkey]); // eslint-disable-line react-hooks/exhaustive-deps
  const setMode = (on: boolean) => {
    setWf({ ...wf, on });
    if (on && prov.kind === "classic") setProv({ ...prov, kind: "world" });
    if (!on && prov.kind === "world") setProv({ ...prov, kind: "classic" });
  };
  const making = g.phase === "making";
  const [step, setStep] = useState<"hero" | "world">("hero");
  const form = useRef<HTMLFormElement>(null);
  const goStep = (to: "hero" | "world") => {
    setStep(to);
    form.current?.closest(".km-start")?.scrollTo(0, 0);
  };
  const terms = useMemo(() => {
    try {
      return words.trim() ? JSON.parse(words) : undefined;
    } catch {
      return undefined;
    }
  }, [words]);
  const shownWorld = wf.on ? world : null;
  const preview = usePreview(prov, shownSeed, lang, terms, shownWorld);
  const begin = (h: HeroForm) => {
    if (making) return;
    if (!validJson(words)) {
      // a broken words file makes no world: its field is on the world step, under Advanced
      goStep("world");
      return void setTimeout(() => {
        const field = form.current?.querySelector<HTMLTextAreaElement>("textarea[aria-invalid=true]");
        field?.closest("details")?.setAttribute("open", "");
        field?.focus();
      });
    }
    void createWorld({ direction: direction.trim(), lang, seed: seed.trim(), terms, hero: heroSpec(h), ...(wspec ? { world: wspec, province: worldOver(prov) } : { province: provSpec(prov) }) });
  };
  const beginRandom = () => {
    const h = randomHero(lang, hero);
    setHero(h);
    begin(h);
  };
  const place = preview?.st.province.name;
  return (
    <form
      ref={form}
      className="km-start-form"
      onSubmit={(e) => {
        e.preventDefault();
        begin(hero);
      }}
    >
      <p className="km-words">{tr(step === "hero" ? "start.introHero" : "start.introWorld")}</p>
      <div className="km-seg km-start-steps">
        <button type="button" className={`btn${step === "hero" ? " on" : ""}`} aria-pressed={step === "hero"} onClick={() => goStep("hero")}>{tr("start.stepHero")}</button>
        <button type="button" className={`btn${step === "world" ? " on" : ""}`} aria-pressed={step === "world"} onClick={() => goStep("world")}>{tr("start.stepWorld")}</button>
      </div>
      {/* the hero step stays mounted: the model may still be writing the profile */}
      <div className="km-start-grid hero" hidden={step !== "hero"}>
        <HeroPanel hero={hero} setHero={setHero} lang={lang} making={making} direction={direction} />
        <PlaceCard preview={preview} world={shownWorld} making={making} onChange={() => goStep("world")} />
      </div>
      {step === "world" && (
      <>
      <div className="km-start-grid">
        <WorldPanel wf={wf} setWf={setWf} world={world} making={making} onMode={setMode} />
        <ProvincePanel prov={prov} setProv={setProv} setSeed={setSeed} making={making} direction={direction} world={shownWorld} preview={preview} />
      </div>
      <section className="km-start-panel km-glass">
        <label className="km-field">
          <span>{tr("new.direction")}</span>
          <textarea value={direction} onChange={(e) => setDirection(e.target.value)} maxLength={300} rows={2} placeholder={tr("new.directionHint")} disabled={making} />
        </label>
        <label className="km-field">
          <span>{tr("new.language")}</span>
          <select value={lang} onChange={(e) => setLang(e.target.value as "en" | "uk")} disabled={making}>
            <option value="en">English</option>
            <option value="uk">Українська</option>
          </select>
        </label>
        <details>
          <summary>{tr("new.advanced")}</summary>
          <label className="km-field">
            <span>{tr("new.seed")}</span>
            <input value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={60} placeholder={tr("new.seedHint")} disabled={making} />
          </label>
          <label className="km-field">
            <span>{tr("new.terms")}</span>
            <textarea value={words} onChange={(e) => setWords(e.target.value)} rows={3} placeholder={tr("new.termsHint")} disabled={making} aria-invalid={!validJson(words)} />
          </label>
        </details>
        <p className="km-note">{tr("new.note")}</p>
      </section>
      </>
      )}
      <div className="km-start-go">
        <p className="km-note">{place ? (shownWorld ? tr("start.ready", { name: place, p: shownWorld.provinces.length }) : tr("start.readyOne", { name: place })) : ""}</p>
        {step === "hero" && (
          <button type="button" className="btn" disabled={making} onClick={beginRandom}>
            <Icon name="dice" size={18} line />
            <span className="wide">{tr("start.beginRandom")}</span>
            <span className="narrow">{tr("start.beginRandomShort")}</span>
          </button>
        )}
        <button className="btn cta" type="submit" disabled={making}>
          {!making && <Icon name="play" size={18} line />}
          <span>{making ? tr("new.making") : tr("new.begin")}</span>
        </button>
      </div>
    </form>
  );
}

const dayOf = (w: WorldEntry): number => L.clockOf(w.t || 0).day;
export function WorldCard({ w, last }: { w: WorldEntry; last?: boolean }) {
  const tr = useT();
  const [ask, setAsk] = useState(false);
  const hero = [w.hero || tr("start.noName"), w.calling ? tr(`hero.calling.${w.calling}`) : ""].filter(Boolean).join(" · ");
  const chips = [tr("start.day", { n: dayOf(w) }), w.rank ? tr("top.rank", { rank: w.rank, level: w.level || 1 }) : "", w.archetype ? tr(`start.kind.${w.archetype}`) : "", w.lang ? (w.lang === "uk" ? "Українська" : "English") : ""].filter(Boolean);
  return (
    <li className={`km-worldcard${w.dead ? " dead" : ""}${last ? " last" : ""}`}>
      <span className="ls-seal" aria-hidden="true"><Icon name={w.dead ? "loss" : "hero"} size={26} /></span>
      <div className="km-world-text">
        <strong>{w.name}</strong>
        <span>{hero}</span>
        <span className="ls-chips">
          {chips.map((c) => <span key={c} className="ls-chip">{c}</span>)}
          {w.dead && <span className="ls-chip bad">{tr("start.fallen")}</span>}
          {last && <span className="ls-chip gold">{tr("start.lastPlayed")}</span>}
        </span>
      </div>
      {ask ? (
        <div className="km-actions">
          <span className="km-note">{tr("start.deleteAsk")}</span>
          <button type="button" className="btn" onClick={() => setAsk(false)}>{tr("common.cancel")}</button>
          <button type="button" className="btn danger" onClick={() => void deleteWorld(w.id)}>{tr("start.deleteYes")}</button>
        </div>
      ) : (
        <div className="km-actions">
          <button type="button" className="btn" onClick={() => setAsk(true)}>{tr("start.delete")}</button>
          <button type="button" className="btn cta" onClick={() => void openWorld(w.id)}>{tr("start.play")}</button>
        </div>
      )}
    </li>
  );
}

// The title screen's backdrop ("a proper first launch screen"): a painted capital from the town
// portraits atlas (3 columns by size, `rows` rows of light and weather; scripts/portrait-atlas.py), the row picked by the
// world's id so each world keeps its own sky.
function backdropRow(id: string): number {
  let h = 2166136261;
  for (const ch of `title${id}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % portraitGrid.rows;
}
function backdrop(id: string): CSSProperties {
  const row = backdropRow(id);
  return { backgroundImage: `url(${humanArt})`, backgroundSize: `${portraitGrid.cols * 100}% ${portraitGrid.rows * 100}%`, backgroundPosition: `100% ${(row / (portraitGrid.rows - 1)) * 100}%` };
}

/** The title screen: the game's name over a painted town, the world played last with its hero and a Continue, then the
 *  other worlds and a way to start a new one. */
function TitleScreen() {
  const g = useGame();
  const tr = useT();
  const making = g.phase === "making";
  const last = g.worlds.find((w) => w.id === g.back) || g.worlds[0];
  const others = g.worlds.filter((w) => w !== last);
  const hero = last ? [last.hero || tr("start.noName"), last.calling ? tr(`hero.calling.${last.calling}`) : "", last.rank ? tr("top.rank", { rank: last.rank, level: last.level || 1 }) : ""].filter(Boolean).join(" · ") : "";
  return (
    <main className="km-start ls">
      <section className="ls-hero" style={backdrop(last ? last.id : "freemarch")}>
        <div className="ls-shade" />
        <div className="ls-brand">
          <h1 className="ls-name">{tr("new.title")}</h1>
          <p className="ls-tag">{tr("start.tagline")}</p>
        </div>
        {last && (
          <div className="ls-continue km-glass">
            <span className="ls-kicker">{tr(g.back ? "start.lastPlayed" : "start.yourWorld")}</span>
            <strong className="ls-world">{last.name}</strong>
            <span className="ls-herol">{hero}</span>
            <span className="km-note">{tr("start.day", { n: dayOf(last) })}{last.dead ? ` · ${tr("start.fallen")}` : ""}</span>
            <button type="button" className="btn cta ls-go" disabled={making} onClick={() => void openWorld(last.id)}>
              <Icon name="play" size={18} line />
              <span>{tr(last.dead ? "start.play" : "start.continue")}</span>
            </button>
          </div>
        )}
      </section>
      <section className="ls-list">
        <header className="ls-listhead">
          <h2>{tr("start.worlds", { n: g.worlds.length })}</h2>
          <button type="button" className="btn" disabled={making} onClick={() => showStart("new")}>
            <Icon name="newworld" size={18} line />
            <span>{tr("log.newWorld")}</span>
          </button>
        </header>
        <p className="km-words">{tr("start.introList")}</p>
        <ul className="km-worlds">
          {last && <WorldCard key={last.id} w={last} last={!!g.back} />}
          {others.map((w) => <WorldCard key={w.id} w={w} />)}
        </ul>
      </section>
    </main>
  );
}

export function NewWorld() {
  const g = useGame();
  const tr = useT();
  const page = g.worlds.length ? g.start : "new";
  const making = g.phase === "making";
  if (page === "list") return <TitleScreen />;
  return (
    <main className="km-start new">
      <header className="km-start-head">
        <h1>{tr("new.title")}</h1>
        <div className="km-start-tabs">
          {g.back && (
            <button type="button" className="btn" disabled={making} onClick={() => void openWorld(g.back)}>
              <Icon name="leave" size={18} line />
              <span>{tr("start.back")}</span>
            </button>
          )}
          {g.worlds.length > 0 && (
            <div className="km-seg" role="tablist">
              <button type="button" role="tab" aria-selected={false} className="btn" disabled={making} onClick={() => showStart("list")}>{tr("start.worlds", { n: g.worlds.length })}</button>
              <button type="button" role="tab" aria-selected className="btn on" disabled={making}>{tr("log.newWorld")}</button>
            </div>
          )}
        </div>
      </header>
      <NewWorldForm />
    </main>
  );
}

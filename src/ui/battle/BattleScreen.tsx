// The battle screen: variant B (tabletop) of the design mock, on the rules of plugins/battle.
// Phone first (the board a quarter turn round, own side at the bottom), a rail and a side column on a desktop.
import { Component, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import * as B from "@/shared/battle.js";
import { GLIDE_MS, STEPS, between, centeredView, clampView, follow, isDrag, startZoom, zoomAt, type Rect } from "@/ui/battle/camera";
import {
  active, beginBattle, cancel, closeTutorial, confirmMove, confirmTarget, draughts, drink, endTurn, guard, myTurn, nameOf, pickFigure,
  placeAll, retreatBattle, selectFigure, setMode, steers, tap, toFigure, toggleAuto,
  toggleControl, toggleLayer, toggleMenu, orderAbility, orderSkill, partingWarning, carefulStep, openBook, closeBook, perkLine, perkName, setsOf, skillsOf, swapSet, whyNot, TYPES, useBattle, type BattleUi,
} from "@/game/battle";
import { currentLang, translate as t } from "@/lib/i18n";
import * as L from "@/shared/land.js";
import { useGame } from "@/game/store";
import { retreatCost } from "@/game/stakes";
import { tally } from "@/game/battle-end";
import { Costs, Why } from "@/ui/Price";
import { creatureSkillsKnown } from "@/game/field-book";
import { isSpell } from "@/game/spellbook";
import { SheetIcon } from "@/ui/hero/art";
import { SpellBook } from "@/ui/battle/SpellBook";
import { useDialog } from "@/lib/use-dialog";
import { useIsPhone } from "@/lib/use-phone";
import { useHoldHint } from "@/lib/use-hold-hint";
import { defsSvg, geo, groundSvg, loadBattleArt, miniSvg, mood, sceneSvg, type Figure } from "@/ui/battle/art";
import { ABILITY_ICON, ICON_ATLAS, MOOD_ICON, WEAPON_ICON, iconAt } from "@/ui/battle/icons";

/** A painted emblem on a button or a chip; the stylesheet sizes it. */
function Emblem({ id }: { id: string }) {
  const { url, cols, rows } = ICON_ATLAS;
  const [col, row] = iconAt(id);
  return <span className="emb" aria-hidden="true" style={{ backgroundImage: `url(${url})`, backgroundSize: `${cols * 100}% ${rows * 100}%`, backgroundPosition: `${(col / (cols - 1)) * 100}% ${(row / (rows - 1)) * 100}%` }} />;
}
const Mini = ({ x, size, ui }: { x: Figure; size: number; ui: BattleUi }) => <span className="mini" dangerouslySetInnerHTML={{ __html: miniSvg(x, size, ui.pictures) }} />;

// ---------- the board ----------
function Board({ ui, turn }: { ui: BattleUi; turn: boolean }) {
  const b = ui.b;
  const G = useMemo(() => geo(turn), [turn]);
  const [art, setArt] = useState(false);
  const [over, setOver] = useState<string | null>(null); // the mud or holy cell under the mouse: its name shows
  useEffect(() => { let live = true; loadBattleArt().then((ok) => { if (live) setArt(ok); }); return () => { live = false; }; }, []);
  const ground = useMemo(() => ({ __html: groundSvg(G, b.terrain, art) }), [G, b.terrain, art]);
  const a = active();
  const mine = myTurn();
  const sel = ui.sel ? b.units.find((u: any) => u.id === ui.sel && u.c >= 0 && !u.gone) : null;
  const target = ui.target ? b.units.find((u: any) => u.id === ui.target && !u.gone) : null;
  const fighting = b.phase === "fight";

  let moves: string[] = [];
  let range: string[] = [];
  let marked: string[] = [];
  if (fighting && sel) {
    const isActive = a && sel.id === a.id;
    // the figure the code is moving shows no marks of its own: they would only flash past
    if (!(isActive && (sel.moved || !mine)) && (ui.mode === "move" || !isActive) && !target) moves = Object.keys(B.reachCells(b, sel));
    if (isActive && ui.mode === "ability") {
      marked = B.abilityTargets(b, sel) || [];
      range = B.rangeCells(sel);
    } else if (isActive && ui.mode === "skill" && ui.skill) {
      marked = B.skillTargets(b, sel, ui.skill) || [];
    } else if (!(isActive && ui.mode === "move" && !target && TYPES[sel.type].range < 2)) range = B.rangeCells(sel);
  }
  const zone: string[] = [];
  if (b.phase === "deploy") for (let c = 0; c < B.RULES.zone; c++) for (let r = 0; r < B.RULES.rows; r++) if (!b.blockers[B.key(c, r)]) zone.push(B.key(c, r));
  const helpers = target && a && mine && ui.mode !== "ability" && ui.mode !== "skill" ? B.preview(b, a, target).friends : [];

  const html = sceneSvg(G, {
    figures: b.units.filter((u: any) => !u.gone && u.c >= 0).map(toFigure),
    pictures: ui.pictures,
    art,
    blockers: b.blockers,
    mud: b.mud,
    holy: b.holy,
    conditionNames: { mud: t("battle.mud"), holy: t("battle.holy") },
    fire: Object.keys(b.fire || {}).filter((k) => { const [c, r] = B.unkey(k); return B.fireAt(b, c, r); }),
    layer: ui.layer,
    named: over || ui.at,
    zone: b.phase === "deploy" ? zone : null,
    selected: sel ? toFigure(sel) : null,
    moves,
    range,
    aura: !!sel?.cmd && fighting,
    marked,
    ghost: mine ? ui.ghost : null,
    target: mine && target ? toFigure(target) : null,
    actor: a ? toFigure(a) : null,
    ranged: !!a && TYPES[a.type].range > 2,
    helpers: b.units.filter((u: any) => helpers.includes(u.id)).map(toFigure),
    flankLabel: `+${B.RULES.hit.flank}`,
    fx: ui.fx,
    now: ui.now,
  });

  const pad = turn ? 3 : 14;
  const top = Math.max(pad, 34); // the back row's figurines stand over the table's edge
  const bounds = useMemo(() => ({ x: -pad, y: -top, w: G.w + pad * 2, h: G.h + top + pad }), [G, pad, top]);
  const svg = useRef<SVGSVGElement>(null);
  const [area, setArea] = useState({ w: 1, h: 1 });
  const [zoom, setZoom] = useState<number | null>(null);
  const [view, setView] = useState<Rect | null>(null);
  const drag = useRef<{ x: number; y: number; view: Rect; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  // follow glides the view to the active unit; any drag, zoom or resize stops the glide where it is
  const glide = useRef(0);
  const stopGlide = () => cancelAnimationFrame(glide.current);
  useEffect(() => stopGlide, []);
  useEffect(() => {
    const el = svg.current;
    if (!el || turn) return;
    const observer = new ResizeObserver(([entry]) => { const { width, height } = entry.contentRect; if (width && height) setArea({ w: width, h: height }); });
    observer.observe(el); return () => observer.disconnect();
  }, [turn]);
  const currentZoom = zoom ?? startZoom(bounds, area, G.w);
  const current = view ?? centeredView(bounds, area, currentZoom);
  useEffect(() => { stopGlide(); if (!turn) setView((v) => v ? zoomAt(v, bounds, area, currentZoom, .5, .5) : null); }, [area, bounds, turn]);
  useEffect(() => {
    if (turn || !a || a.c < 0 || a.r < 0) return;
    const [x, y] = G.pos(a.c, a.r);
    const from = current, to = follow(from, bounds, x, y);
    if (to.x === from.x && to.y === from.y) return;
    stopGlide();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setView(to); return; }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = (now - t0) / GLIDE_MS;
      setView(between(from, to, k));
      if (k < 1) glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  }, [turn, a?.id, a?.side, G, bounds]);
  const changeZoom = (direction: number, px = .5, py = .5) => {
    const next = direction > 0 ? STEPS.find((v) => v > currentZoom + .001) ?? 2 : [...STEPS].reverse().find((v) => v < currentZoom - .001) ?? 1;
    stopGlide(); setView(zoomAt(current, bounds, area, next, px, py)); setZoom(next);
  };
  useEffect(() => {
    const el = svg.current; if (!el || turn) return;
    const wheel = (event: WheelEvent) => { event.preventDefault(); const rect = el.getBoundingClientRect(); changeZoom(event.deltaY < 0 ? 1 : -1, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height); };
    el.addEventListener("wheel", wheel, { passive: false }); return () => el.removeEventListener("wheel", wheel);
  });
  const click = (e: MouseEvent<SVGSVGElement>) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const k = (e.target as Element).closest("[data-cell]")?.getAttribute("data-cell");
    if (!k) return;
    const [c, r] = B.unkey(k);
    tap(c, r);
  };
  return (
    <>
      <svg ref={svg} viewBox={turn ? `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}` : `${current.x} ${current.y} ${current.w} ${current.h}`} preserveAspectRatio="xMidYMid meet" onClick={click} aria-label={t("battle.board")} role="img"
        onPointerDown={(e) => { if (!turn && e.button === 0) { stopGlide(); suppressClick.current = false; drag.current = { x: e.clientX, y: e.clientY, view: current, moved: false }; } }}
        onPointerLeave={() => setOver(null)}
        onPointerMove={(e) => { if (e.pointerType === "mouse" && !drag.current) { const k = (e.target as Element).closest("[data-cell]")?.getAttribute("data-cell") || null; setOver(k && ui.layer && (b.mud.includes(k) || b.holy.includes(k)) ? k : null); } const d = drag.current; if (!d || turn) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (isDrag(dx, dy)) { d.moved = true; if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId); } if (d.moved) setView(clampView({ ...d.view, x: d.view.x - dx * d.view.w / area.w, y: d.view.y - dy * d.view.h / area.h }, bounds)); }}
        onPointerUp={(e) => { if (drag.current?.moved) suppressClick.current = true; drag.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
        onPointerCancel={() => { if (drag.current?.moved) suppressClick.current = true; drag.current = null; }}>
        <g style={b.dungeon ? { filter: "grayscale(0.85) brightness(0.62) sepia(0.2)" } : b.night ? { filter: "brightness(0.6) saturate(0.55)" } : undefined} dangerouslySetInnerHTML={ground} /><g dangerouslySetInnerHTML={{ __html: html }} />
      </svg>
      {!turn && <div className="camera-controls"><button onClick={() => changeZoom(1)} aria-label={t("map.zoomIn")}>+</button><button onClick={() => changeZoom(-1)} aria-label={t("map.zoomOut")}>−</button><button onClick={() => { stopGlide(); setZoom(1); setView(centeredView(bounds, area, 1)); }} aria-label={t("battle.fit")}>⛶</button></div>}
    </>
  );
}

// ---------- panels ----------
type Tag = [tone: string, text: string, icon?: string, hint?: string];
const Tags = ({ list }: { list: Tag[] }) => (
  <div className="tags">{list.map(([k, text, icon, hint]) => <span key={text} className={`tag ${k}`} title={hint}>{icon && <Emblem id={icon} />}{text}</span>)}</div>
);
// What a button or a chip does, said once, with the numbers read from the rules so the words cannot drift from them.
const RU = B.RULES;
const tipNums = (uses: number) => ({ hit: RU.hit.guard, share: Math.round(RU.volleyShare * 100), flank: RU.flankStrike, range: RU.support.range, heal: Math.round(RU.support.heal * 100), morale: RU.support.morale, guard: RU.morale.guard, u: uses });
const abilityTip = (ability: string, uses: number) => t(`battle.tip.ability.${ability}`, tipNums(uses));
const weaponTip = (type: string) => t(`battle.tip.weapon.${type}`, { n: TYPES[type].range });
function tagsOf(b: any, u: any, st: any): Tag[] {
  const m = mood(u.morale);
  const num = tipNums(u.uses);
  const out: Tag[] = [[u.side, t(`battle.side.${u.side}`), u.side === "us" ? "ally" : "enemy", t(`battle.tip.side.${u.side}`)], [["bad", "warn", "good"][m], t(`battle.mood.${m}`), MOOD_ICON[m], t(`battle.tip.mood.${m}`)]];
  if (u.cmd) out.push(["gold", t("battle.tag.aura"), "aura", t("battle.tip.aura", { n: RU.morale.aura })]);
  if (u.guard) out.push(["good", t("battle.tag.guard"), "guard", t("battle.tip.guard", num)]);
  if (u.braced) out.push(["good", t("battle.tag.braced"), "brace", t("battle.tip.braced")]);
  if (u.c >= 0) {
    const ground = B.terrainOf(b, u.c, u.r);
    if (ground === "f") out.push(["good", t("battle.tag.forest"), "forest", t("battle.tip.forest", { n: RU.hit.cover, c: RU.terrain.forestCost })]);
    if (ground === "h") out.push(["good", t("battle.tag.hill"), "hill", t("battle.tip.hill", { n: RU.hit.height })]);
    if (B.mudAt(b, u.c, u.r)) out.push(["warn", t("battle.tag.mud"), "mud", t("battle.tip.mud", { n: RU.terrain.mudCost })]);
    if (B.holyAt(b, u.c, u.r)) out.push(["good", t("battle.tag.holy"), "holy", t("battle.tip.holy", { n: RU.morale.holy })]);
    if (B.fireAt(b, u.c, u.r)) out.push(["bad", t("battle.tag.fire"), undefined, t("battle.tip.fire", { d: RU.fire.dmg, n: RU.fire.morale })]);
  }
  // armour shows on anyone; a foe's weak spots and resistances only once the field book knows it in full, else the blow's
  // preview tells them by trying
  const cut = u.armour ? Math.round(RU.armour.cut[u.armour] * 100) : 0;
  if (cut) out.push(["", t("battle.tag.armour", { n: cut }), undefined, t("battle.tip.armour", { n: cut })]);
  if (u.res && (u.side === "us" || (b.known || []).includes(u.beast))) {
    const kinds = (lv: number[]) => (B.DAMAGE_KINDS as string[]).filter((k) => lv.includes(u.res[k])).map((k) => t(`dmg.${k}`)).join(", ");
    const pc = (lv: "-1" | "1" | "2") => Math.round(Math.abs(RU.resist.mul[lv] - 1) * 100);
    if (kinds([-1])) out.push(["good", t("battle.tag.weak", { list: kinds([-1]) }), undefined, t("battle.tip.weak", { n: pc("-1") })]);
    if (kinds([1, 2])) out.push(["warn", t("battle.tag.resist", { list: kinds([1, 2]) }), undefined, t("battle.tip.resist", { n: pc("1"), m: pc("2") })]);
  }
  // what a creature does by its nature, as far as the party has seen or studied it
  const known = u.side === "them" && u.beast ? creatureSkillsKnown(st, u.beast, b.seen?.[u.beast]) : { shown: [], hidden: 0 };
  for (const id of known.shown) out.push(["skill", perkName(id), "aura", perkLine(id)]);
  if (known.hidden) out.push(["", t("battle.tag.unseen"), undefined, t(known.shown.length ? "field.skills.more" : "field.skills.locked")]);
  const ability = TYPES[u.type].ability;
  out.push([u.uses > 0 ? "skill" : "warn", `${t(`battle.ability.${ability}`)} ×${u.uses}`, ABILITY_ICON[ability], abilityTip(ability, u.uses)]);
  return out;
}
const rankOf = (u: any) => (u.cmd ? "commander" : u.max > 1 ? "squad" : "fighter");
const rankText = (u: any) => t(`battle.kind.${rankOf(u)}`);
const typeText = (u: any) => t(u.beast ? `battle.beast.${u.beast}` : `battle.type.${u.type}`);
const kindText = (u: any) => `${rankText(u)} · ${typeText(u)}`;
// the titles a figure wears, by name; a named monster's own name is its title
const titleList = (u: any): { id: string; name: string; fx: string }[] => (u.titles || []).filter((id: string) => id !== "named").map((id: string) => ({ id, name: L.titleName(id, currentLang()), fx: titleFx(id) }));
// what a title does on the board, from the table the rules use (kind titles such as a slayer's are said by name only)
const FX_KEYS = ["hit", "dmg", "hp", "morale", "init", "agi", "fear"];
function titleFx(id: string): string {
  const e = (B.TITLE_EFFECTS as Record<string, Record<string, number>>)[id] || {};
  return FX_KEYS.filter((k) => e[k] !== undefined).map((k) => {
    const factor = k === "dmg" || k === "hp";
    const v = factor ? Math.round((e[k] - 1) * 100) : e[k];
    return t(`battle.fx.${k}`, { n: `${v < 0 ? "−" : k === "fear" ? "" : "+"}${Math.abs(v)}` });
  }).join(", ");
}

function Card({ ui, u }: { ui: BattleUi; u: any }) {
  const T = TYPES[u.type];
  const x = toFigure(u);
  const own = u.cmd && u.side === "us" && !!u.who;
  const hp = Math.round(x.hp * 100);
  // the same points the blows are counted in ("−4"): what is left of what the figure had, or the men of a squad
  const hpText = u.max > 1 ? `${u.count}/${u.max}` : `${Math.max(0, Math.ceil(u.pool))}/${u.per}`;
  // the hero's health on the map is counted in other, smaller points: the same share, said in them (the design notes)
  const { st } = useGame();
  const mapMax: number = st.party.hpMax;
  const mapText = u.hero && u.side === "us" ? t("battle.onMap", { a: Math.max(u.pool > 0 ? 1 : 0, Math.round(x.hp * mapMax)), b: mapMax }) : "";
  const [expanded, setExpanded] = useState(false);
  const [showTitles, setShowTitles] = useState(false);
  const titles = titleList(u);
  return (
    <div className={`ucard${expanded ? " expanded" : ""}`}>
      <button className="compact-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Mini x={x} size={40} ui={ui} />
        <span className="compact-name"><b>{x.name}</b><small>{kindText(u)}</small></span>
        <span className="compact-bars"><span>{t("battle.health")} <b>{hpText}</b><i><em style={{ width: `${hp}%` }} /></i></span><span>{t("battle.morale")} <b>{x.morale}</b><i><em style={{ width: `${x.morale}%` }} /></i></span></span>
        <span aria-hidden="true">{expanded ? "⌃" : "⌄"}</span>
      </button>
      <div className="who">
        <div>
          <h2>{x.name}</h2>
          <div className="roles">
            <span className={`role${u.cmd ? " gold" : ""}`}><Emblem id={rankOf(u)} />{rankText(u)}</span>
            <span className={`role type-${u.type}`}><Emblem id={WEAPON_ICON[u.type]} />{typeText(u)}</span>
            {titles.length > 0 && <button className={`role titles-btn${showTitles ? " on" : ""}`} aria-expanded={showTitles} onClick={() => setShowTitles(!showTitles)} title={titles.map((x) => x.name).join(" · ")}>★ {titles.length}<span className="sr">{t("battle.titles")}</span></button>}
          </div>
          {showTitles && <ul className="titles">{titles.map((x) => <li key={x.id}><b>{x.name}</b>{x.fx && <small>{x.fx}</small>}</li>)}</ul>}
        </div>
        <span className="portrait">
          <span className="frame"><Mini x={x} size={104} ui={ui} /></span>
          {!own && x.max > 1 && <span className="seal" title={t("battle.count")}>{x.count}</span>}
        </span>
      </div>
      <div className="pips">
        <span><Emblem id="health" />{t("battle.health")}</span>
        <span className="row10">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < Math.round(x.hp * 10) ? "on hp" : ""} />)}</span>
        <b title={mapText ? `${hp}% · ${mapText}` : `${hp}%`}>{hpText}</b>
        <span><Emblem id={MOOD_ICON[mood(x.morale)]} />{t("battle.morale")}</span>
        <span className="row10">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < Math.round(x.morale / 10) ? "on mo" : ""} />)}</span>
        <b>{x.morale}</b>
      </div>
      {mapText && <p className="line">{mapText}</p>}
      <p className="line">
        {t("battle.stat.move")} <b>{B.moveOf(u)}</b> · {t(T.range > 1 ? "battle.stat.range" : "battle.stat.reach")} <b>{T.range}</b> · {t("battle.stat.init")} <b>{u.init}</b>
      </p>
      <Tags list={tagsOf(ui.b, u, st)} />
    </div>
  );
}

function Preview({ ui }: { ui: BattleUi }) {
  const b = ui.b;
  const a = active();
  const u = b.units.find((x: any) => x.id === ui.target);
  const ability = ui.mode === "ability" ? TYPES[a.type].ability : null;
  // a learned skill aimed at someone: a blow at a foe shows its odds, help for a friend shows what it does
  const skill = ui.mode === "skill" ? ui.skill : null;
  // a skill that lands no blow (fire wall, orders, a bribe) shows what it does, not odds
  const onFriend = !!skill && (u.side === a.side || !(B.BATTLE_ACTIVES as Record<string, { blow?: boolean }>)[skill]?.blow);
  const support = ability === "support" || onFriend;
  const mode = skill === "aimed_shot" ? "aimed" : skill === "rain_of_arrows" ? "rain" : ability === "volley" ? "volley" : ability === "flank" ? "flank" : "strike";
  // a spell shows its own numbers: its kind of damage and its factor
  const p = support ? null : skill ? B.skillPreview(b, a, u, skill, mode) : B.preview(b, a, u, null, mode);
  const give = ability === "support" ? B.supportOf(a, u) : null;
  const squad = u.max > 1;
  const weapon = skill ? perkName(skill) : ability ? t(`battle.ability.${ability}`) : t(`battle.weapon.${a.type}`);
  const mods: Tag[] = p ? p.mods.map((m: any) => [m.v > 0 ? "good" : "warn", `${t(`battle.mod.${m.k}`)} ${m.v > 0 ? "+" : "−"}${Math.abs(m.v)}`]) : [];
  if (p && !mods.length) mods.push(["", t("battle.mod.none")]);
  if (ability === "volley") mods.push(["", t("battle.mod.volley")]);
  const stat = (label: string, value: string) => (
    <div className="stat"><span>{label}</span><b className="pv-big">{value}</b></div>
  );
  // a plain blow at an adjacent foe: the off hand's second strike, or a ranged figure's close blow
  const plain = !ability && !skill && B.dist(a, u) === 1;
  const off = plain && a.off && TYPES[a.type].range === 1 ? B.preview(b, a, u, null, "off") : null;
  const close = plain && B.closeBlow(a) ? B.preview(b, a, u, null, "close") : null;
  const line = (label: string, q: any) => <p className="pv-line">{t("battle.pv.second", { what: label, hit: q.hit, lo: q.lo, hi: q.hi })}</p>;
  return (
    <div className="pv">
      <div className="pv-head">
        <Mini x={toFigure(a)} size={34} ui={ui} />
        <span className="arrow">→</span>
        <Mini x={toFigure(u)} size={34} ui={ui} />
        <div className="pv-names"><b>{nameOf(a)}</b><span>{weapon}: {nameOf(u)}</span></div>
      </div>
      {p ? (
        <>
          <div className="pv-nums">
            {stat(t("battle.pv.hit"), `${p.hit}%`)}
            {stat(t("battle.pv.damage"), `${p.lo}–${p.hi}`)}
            {squad ? stat(t("battle.pv.losses"), `≈${p.losses}`) : stat(t("battle.morale"), `−${p.morale}`)}
          </div>
          <Tags list={mods} />
          {off && line(t("battle.pv.offhand"), off)}
          {close && line(t("battle.act.close"), close)}
        </>
      ) : skill ? (
        <p className="pv-line">{perkLine(skill)}{skill === "buy_them_off" ? ` · ${t("battle.price", { n: B.buyPrice(u) })}` : ""}</p>
      ) : (
        <div className="pv-nums">
          {stat(t("battle.health"), `+${Math.round(give!.heal)}`)}
          {stat(t("battle.morale"), `+${Math.round(give!.morale)}`)}
        </div>
      )}
      <div className="pv-btns">
        <button className="act go" onClick={() => confirmTarget()}>
          {skill ? <SheetIcon id={ui.skill!} size={30} /> : <Emblem id={support ? ABILITY_ICON.support : WEAPON_ICON[a.type]} />}
          {support || skill ? weapon : t(TYPES[a.type].range > 2 ? "battle.act.shoot" : "battle.act.hit")}
        </button>
        {close && (
          <button className="act go" onClick={() => confirmTarget(true)} title={t("battle.tip.close")}>
            <Emblem id={WEAPON_ICON.line} />
            {t("battle.act.close")}
          </button>
        )}
        <button className="act" onClick={cancel}>{t("common.cancel")}</button>
      </div>
    </div>
  );
}

function Actions({ ui }: { ui: BattleUi }) {
  const mine = myTurn();
  // while others act the bar keeps the hero's own words, greyed out
  const a = mine ? active() : B.unitById(ui.b, "hero");
  if (ui.ghost && mine) {
    const parting = partingWarning();
    return (
      <>
        {parting && <p className="line parting" role="status">{t("battle.parting", { list: parting.names.join(", ") })}</p>}
        <div className={`acts two${parting?.step ? " step" : ""}`}>
          <button className="act go" onClick={confirmMove}><Emblem id="move" />{t("battle.act.go")}</button>
          {parting?.step && <button className="act" onClick={carefulStep} title={t("battle.tip.step")}><Emblem id="guard" />{t("battle.act.step")}</button>}
          <button className="act" onClick={cancel}>{t("common.cancel")}</button>
        </div>
      </>
    );
  }
  const type = a?.type ?? "line";
  const ability = TYPES[type].ability;
  const act = (label: string, icon: string, run: () => void, on: boolean, off: boolean, hint?: string) => (
    <button className={`act${on ? " on" : ""}`} onClick={run} disabled={off} aria-pressed={on} title={hint}><Emblem id={icon} /><span>{label}</span></button>
  );
  const over = ui.b.phase !== "fight";
  const sips = draughts();
  const learned = mine ? skillsOf(a) : [];
  // the spells lie in a book of their own; the one being aimed shows on its button
  const spells = learned.filter((s) => isSpell(s.id)), skills = learned.filter((s) => !isSpell(s.id));
  const aimed = ui.mode === "skill" ? spells.find((s) => s.id === ui.skill) : undefined;
  const sets = mine ? setsOf(a) : [];
  const why = whyNot();
  return (
    <>
    {why && <p className="whynot" role="status"><Why>{why}</Why></p>}
    {sets.length > 0 && (
      <div className="sips sets" aria-label={t("battle.sets")}>
        {sets.map((s) => (
          <button key={s.i} className="act" onClick={() => swapSet(s.i)} disabled={!!a.moved} title={t("battle.tip.swap")}>
            <Emblem id={WEAPON_ICON[s.type]} /><span>{t("battle.act.swap", { n: s.n, w: t(`battle.weapon.${s.type}`) })}</span>
          </button>
        ))}
      </div>
    )}
    {sips.length > 0 && (
      <div className="sips">
        {sips.map((s) => <button key={s.id} className="act" onClick={() => drink(s.id)}><Emblem id="drink" /><span>{t("battle.act.drink", { item: s.name })}</span></button>)}
      </div>
    )}
    {learned.length > 0 && (
      <div className="sips skills" aria-label={t("battle.skills")}>
        {spells.length > 0 && (
          <button className={`act bookbtn${aimed ? " on" : ""}`} onClick={openBook} disabled={!spells.some((s) => s.left > 0)} aria-haspopup="dialog" title={t("battle.tip.book")}>
            <SheetIcon id={aimed ? aimed.id : "lore"} size={34} /><span>{aimed ? `${aimed.name} ×${aimed.left}` : t("battle.book")}</span>
          </button>
        )}
        {skills.map((s) => {
          const on = ui.mode === "skill" && ui.skill === s.id;
          return <button key={s.id} className={`act${on ? " on" : ""}`} onClick={() => orderSkill(s.id)} disabled={s.left <= 0} aria-pressed={on} title={perkLine(s.id)}><SheetIcon id={s.id} size={30} /><span>{s.name} ×{s.left}</span></button>;
        })}
      </div>
    )}
    <div className="acts">
      {act(t("battle.act.move"), "move", () => setMode("move"), mine && ui.mode === "move" && !a?.moved, !mine || !!a?.moved, t("battle.tip.move"))}
      {act(t(`battle.weapon.${type}`), WEAPON_ICON[type], () => setMode("strike"), mine && ui.mode === "strike", !mine, weaponTip(type))}
      {act(t(`battle.ability.${ability}`), ABILITY_ICON[ability], orderAbility, mine && ui.mode === "ability", !mine || a.uses <= 0, abilityTip(ability, a?.uses ?? 0))}
      {act(t("battle.act.guard"), "guard", guard, false, !mine, t("battle.tip.guardAct", tipNums(0)))}
      {act(t("battle.act.end"), "end", endTurn, false, !mine, t("battle.tip.end"))}
      {act(t("battle.act.auto"), "auto", toggleAuto, ui.auto, over, t("battle.tip.auto"))}
    </div>
    </>
  );
}

function Queue({ ui, vert }: { ui: BattleUi; vert?: boolean }) {
  const b = ui.b;
  const a = active();
  const units = b.order.map((_: string, i: number) => B.unitById(b, b.order[(b.turn + i) % b.order.length])).filter((u: any) => !u.gone);
  return (
    <div className={`queue${vert ? " vert" : ""}`} aria-label={t("battle.queue")}>
      {units.map((u: any, i: number) => (
        <button key={u.id} className={`q ${u.side}${u.id === a?.id ? " now" : ""}${u.id === ui.sel ? " sel" : ""}`} onClick={() => selectFigure(u.id)} aria-label={`${nameOf(u)}, ${t(`battle.side.${u.side}`)}`}>
          <Mini x={toFigure(u)} size={i ? 38 : 46} ui={ui} />
          {u.max > 1 && <em>{u.count}</em>}
        </button>
      ))}
    </div>
  );
}

function DeployPanel({ ui }: { ui: BattleUi }) {
  const own = ui.b.units.filter((u: any) => u.side === "us");
  const left = own.filter((u: any) => u.c < 0).length;
  return (
    <div className="dep">
      <div className="tray">
        {own.map((u: any) => (
          <button key={u.id} className={`tfig${ui.pick === u.id ? " on" : ""}${u.c >= 0 ? " placed" : ""}`} onClick={() => pickFigure(u.id)}>
            <Mini x={toFigure(u)} size={38} ui={ui} />
            <span>{nameOf(u).split(" ")[0]}</span>
          </button>
        ))}
      </div>
      <div className="acts two">
        <button className="act" onClick={placeAll} disabled={!left}><Emblem id="auto" />{t("battle.act.autoplace")}</button>
        <button className="act go" onClick={beginBattle} disabled={!!left}>{left ? t("battle.act.left", { n: left }) : t("battle.act.begin")}</button>
      </div>
    </div>
  );
}

// what leaving the field takes, shown with the armed button
function RetreatCost() {
  const c = retreatCost(useGame().st);
  return (
    <div className="retreat-cost" role="status">
      <Costs lead={t("battle.retreat.cost")} tone="bad" list={[
        c.coins > 0 && { icon: "coin", text: t("quest.lostCoins", { n: c.coins }) },
        c.cargo && { icon: "bag", text: t("battle.retreat.cargo") },
        c.wagon && { icon: "loss", text: t("price.wagon"), tone: "bad" },
        { icon: "heart", text: t("battle.retreat.wounds") },
      ]} />
    </div>
  );
}

// one name for who gives the companions their orders, on the switch, on the phone's button and in the first fight's hint
const steerKey = (ui: BattleUi) => (ui.controlAll ? "battle.steer.all" : "battle.steer.hero") as "battle.steer.all";

// the switches that are not a turn's order: the condition layer, who the player steers, retreat
function Switches({ ui }: { ui: BattleUi }) {
  return (
    <>
      <button className={`chip${ui.layer ? " on" : ""}`} onClick={toggleLayer} aria-pressed={ui.layer}><Emblem id="layer" />{t("battle.layer")}</button>
      <button className={`chip${ui.controlAll ? " on" : ""}`} onClick={toggleControl} aria-pressed={ui.controlAll}><Emblem id="steer" />{t(steerKey(ui))}</button>
      {ui.b.phase === "fight" && <button className={`chip warn${ui.retreatArmed ? " on" : ""}`} onClick={retreatBattle}><Emblem id="retreat" />{t(ui.retreatArmed ? "battle.retreatSure" : "battle.retreat")}</button>}
      {ui.b.phase === "fight" && ui.retreatArmed && <RetreatCost />}
    </>
  );
}

// On a phone the card sits in the sheet, in the flow, so it never covers the top rows of the board.
function Tutorial({ ui, inline }: { ui: BattleUi; inline?: boolean }) {
  if (ui.tutorial === null || ui.b.phase === "over") return null;
  // the placing hint is about figures still off the board: once every one of ours stands, or the fight has begun, it is stale
  if (ui.tutorial === 0 && (ui.b.phase !== "deploy" || !ui.b.units.some((x: any) => x.side === "us" && x.c < 0))) return null;
  if (ui.b.phase === "fight" && ui.tutorial < 3 && !myTurn()) return null;
  return (
    <div className={`coach${inline ? " inline" : ""}`} role="note">
      <p>{t(`battle.tutorial.${ui.tutorial}`, { switch: t("battle.steer.hero") })}</p>
      <button className="act go" onClick={closeTutorial}>{t("battle.tutorial.ok")}</button>
    </div>
  );
}

// how each of ours came out of it, and what became of the enemy by kind
function Tally({ b }: { b: any }) {
  const { ours, theirs } = tally(b, nameOf);
  return (
    <div className="tally">
      <section>
        <h3>{t("battle.over.ours")}</h3>
        <ul>{ours.map((u) => <li key={u.id} className={u.end}><b>{u.name}</b><span>{t(`battle.end.${u.end}`, { a: u.left, b: u.of })}</span></li>)}</ul>
      </section>
      <section>
        <h3>{t("battle.over.theirs")}</h3>
        <ul>{theirs.map((u) => <li key={u.name}><b>{u.name}{u.n > 1 ? ` ×${u.n}` : ""}</b><span>{[u.fell && t("battle.end.nFell", { n: u.fell }), u.fled && t("battle.end.nFled", { n: u.fled }), u.left && t("battle.end.nLeft", { n: u.left })].filter(Boolean).join(", ")}</span></li>)}</ul>
      </section>
    </div>
  );
}

function Over({ ui, onDone }: { ui: BattleUi; onDone: () => void }) {
  const b = ui.b;
  const ref = useRef<HTMLButtonElement>(null);
  const over = b.phase === "over";
  useEffect(() => {
    if (over) ref.current?.focus();
  }, [over]);
  if (!over) return null;
  const key = b.winner === "us" ? "win" : b.fled ? "fled" : "lose";
  return (
    <div className="over" role="alert">
      <div>
        <h2>{t(`battle.over.${key}`)}</h2>
        <p>{t(`battle.over.${key}.text`)} {t("battle.over.rounds", { n: b.round })}</p>
        <Tally b={b} />
        <button ref={ref} className="act go" onClick={onDone}>{t("common.continue")}</button>
      </div>
    </div>
  );
}

// the fight's log on a wide screen: every act, the newest on top, under the orders where the column has room
function Past({ ui }: { ui: BattleUi }) {
  return (
    <section className="past" aria-label={t("battle.past")}>
      <h3>{t("battle.past")}</h3>
      <ol role="log" tabIndex={0} aria-label={t("battle.past")}>
        {ui.past.map((x, i) => (
          <li key={x.n} className={x.side || undefined}>
            {x.round !== ui.past[i - 1]?.round && <small>{t("battle.past.round", { n: x.round })}</small>}
            {x.text}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------- the screen ----------
function Screen({ ui, onDone }: { ui: BattleUi; onDone: () => void }) {
  const phone = useIsPhone();
  const b = ui.b;
  const dep = b.phase === "deploy";
  const a = active();
  // the back gesture and Escape drop what is picked; they never leave the battle
  const drop = (): false => {
    if (ui.book) closeBook();
    else if (ui.menu) toggleMenu(false);
    else cancel();
    return false;
  };
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, drop);
  const hint = useHoldHint(box); // a phone's hold on a chip or an order reads its hint

  const title = (
    <div className="title">
      <strong>{ui.title}</strong>
      <span>{dep ? t("battle.zoneHint") : b.phase === "over" ? t("battle.ended") : t("battle.round", { n: b.round, name: nameOf(a) }) + (b.night ? ` · ${t("battle.night")}` : "")}</span>
    </div>
  );
  const [logOpen, setLogOpen] = useState(false);
  const log = phone ? <button className={`logline logbutton${logOpen ? " open" : ""}`} onClick={() => setLogOpen(!logOpen)} aria-expanded={logOpen}>{logOpen && ui.past.length ? ui.past.map((x) => <span key={x.n} className={x.side || undefined}>{x.text}</span>) : ui.log}</button> : ui.past.length ? null : <div className="logline" role="status">{ui.log}</div>;
  const target = ui.target && myTurn() && b.units.find((u: any) => u.id === ui.target && !u.gone);
  const shown = b.units.find((u: any) => u.id === ui.sel) || a || b.units[0];
  const info = target ? <Preview ui={ui} /> : <Card ui={ui} u={shown} />;
  const board = (
    <div className="board">
      <Board ui={ui} turn={phone} />
      {!phone && <Tutorial ui={ui} />}
      <Over ui={ui} onDone={onDone} />
    </div>
  );
  return (
    <div
      ref={box}
      tabIndex={-1}
      className={`km-battle ${phone ? "phone" : "desk"}`}
      role="dialog"
      aria-modal="true"
      aria-label={ui.title}
    >
      <span dangerouslySetInnerHTML={{ __html: defsSvg }} />
      {hint && <div className="hold-hint" role="tooltip" style={{ left: hint.x, top: hint.y }}>{hint.text}</div>}
      {phone ? (
        <div className="screen">
          <header className="top">
            {dep ? title : <Queue ui={ui} />}
            {!dep && (
              <button className={`hbtn who-steers${ui.controlAll ? " on" : ""}`} onClick={toggleControl} aria-pressed={ui.controlAll} >
                {t(steerKey(ui))}
              </button>
            )}
            <button className="hbtn more" onClick={() => toggleMenu()} aria-expanded={ui.menu} aria-label={t("battle.menu")}>⋯</button>
          </header>
          {ui.menu && <div className="menu"><Switches ui={ui} /></div>}
          {board}
          <div className="sheet">
            <Tutorial ui={ui} inline />
            {log}
            <div className={`info${dep ? " short" : ""}`}>{info}</div>
            {dep ? <DeployPanel ui={ui} /> : <Actions ui={ui} />}
          </div>
        </div>
      ) : (
        <div className="screen deskb">
          <nav className="rail">{!dep && <><span className="railcap">{t("battle.queue")}</span><Queue ui={ui} vert /></>}</nav>
          <main>
            {board}
          </main>
          <aside className="col">
            {title}
            <div className="chips"><Switches ui={ui} /></div>
            <div className="pcard">{info}</div>
            <div className="traybar">{log}{dep ? <DeployPanel ui={ui} /> : <Actions ui={ui} />}</div>
            {ui.past.length > 0 && <Past ui={ui} />}
          </aside>
        </div>
      )}
      <SpellBook ui={ui} />
    </div>
  );
}

/** A broken battle must not stop the world: it gives way to the one-roll fight. */
class Guard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error("freemarch: the battle screen failed", e);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function BattleScreen({ onDone, onFail }: { onDone: () => void; onFail: () => void }) {
  const ui = useBattle();
  if (!ui) return null;
  return (
    <Guard onFail={onFail}>
      <Screen ui={ui} onDone={onDone} />
    </Guard>
  );
}

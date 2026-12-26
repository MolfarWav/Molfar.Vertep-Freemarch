// The Hero section (the design notes, the design mock): on a wide screen the sheet and the inventory
// side by side in one window, on a phone two tabs of the bottom sheet. It shows the hero, a companion or a person of
// the world; items move through the land plugin's own moves (`kitMove`), nothing here decides a rule.
import { useCallback, useEffect, useState } from "react";
import * as L from "@/shared/land.js";
import { attrRows, companionOf, derivedOf, fameView, kindOf, kitOf, perkById, perkTiles, rankOf, sheetOf, skillRows, titleRows, type Kind, type Kit } from "@/game/hero";
import { loadPictures, usePictures } from "@/game/pictures";
import { SAVE_ID, closeSheetView, openSheet, personName, placeName, setSheetTab, useGame, type SheetTab } from "@/game/store";
import { currentLang, useT } from "@/lib/i18n";
import { useBackClose } from "@/lib/use-back-close";
import { xpView } from "@/lib/xp";
import { bustSvg, defsSvg, faceOf, standeeSvg } from "@/ui/battle/art";
import { standee } from "@/ui/hero/standee";
import { GameWindow } from "@/ui/GameWindow";
import { InfoPopup } from "@/ui/InfoPopup";
import { PlateButton } from "@/ui/PlateButton";
import { Icon } from "@/ui/icons";
import { SheetIcon } from "@/ui/hero/art";
import { isSpell, spellPages } from "@/game/spellbook";
import { Card } from "@/ui/hero/Card";
import { Bag, Belt, Doll, type Figure3, type Sel } from "@/ui/hero/Doll";
import { BondsTab, ProfileTab, SoulTab } from "@/ui/hero/Story";
import { MateCard } from "@/ui/party/Mates";

// The attribute's hue colours its medallion and its skills' tiles (the mock's).
const HUE: Record<string, string> = { mig: "#f97316", agi: "#34d399", end: "#fbbf24", wit: "#38bdf8", pre: "#f472b6", wil: "#a78bfa" };
const hueOf = (skill: string) => HUE[(L.SKILL_ATTR as any)[skill]] || "#a9b1c4";

const FIGURES = "freemarch:doll";
const readFigures = (): Record<string, Figure3> => {
  try {
    return JSON.parse(localStorage.getItem(FIGURES) || "{}") || {};
  } catch {
    return {};
  }
};
// The figure is a choice of the player's, kept in this browser for each world (several live side by side); until one is
// made, the hero's follows the sex picked on the start screen. Entries from before worlds were keyed by id still count.
function useFigure(who: string): [Figure3, (f: Figure3) => void] {
  const g = useGame();
  const [all, setAll] = useState(readFigures);
  const key = `${SAVE_ID}:${who}`;
  const mine = all[key] ?? all[who];
  const sex = mine?.sex ?? (who === "hero" && g.st?.party?.sex === "m" ? "m" : "f");
  const figure: Figure3 = { sex: sex === "m" ? "m" : "f", look: mine?.look === "mini" ? "mini" : "sil" };
  return [
    figure,
    (f) => {
      const next = { ...all, [key]: f };
      setAll(next);
      try {
        localStorage.setItem(FIGURES, JSON.stringify(next));
      } catch {
        // the choice then lasts for this window only
      }
    },
  ];
}

interface Who { who: string; kind: Kind; name: string; nick?: string; line: string; chips: { text: string; tone?: string }[] }
type Section = "hero" | "party";
/** Null in the Party section while nobody walks with the hero. */
function useWho(section: Section, person?: string): Who | null {
  const t = useT();
  const g = useGame();
  const st = g.st;
  const lang = currentLang();
  // a person who is no longer in the world (a new world, an old id) falls back to the hero, or in the Party section
  // to the first companion
  const first = (L.companionsOf(st) as { who: string }[])[0]?.who;
  const asked = person ?? (section === "party" ? g.sheetOf : "hero");
  let who = asked === "hero" || companionOf(st, asked) || L.personById(st, asked) ? asked : "hero";
  if (!person && section === "party") who = companionOf(st, asked) ? asked : first ?? "";
  if (!who) return null;
  const kind = kindOf(st, who);
  if (kind === "hero") {
    const sheet = st.party.sheet;
    const xp = xpView(st.party.xp ?? 0);
    const chips = [{ text: t("hero.past", { calling: t(`hero.calling.${sheet.calling}`) }), tone: "gold" }];
    if (sheet.free > 0) chips.push({ text: t("hero.freePoints", { n: sheet.free }), tone: "cta" });
    if (sheet.injuries?.length) chips.push({ text: t("hero.injured", { n: sheet.injuries.length }), tone: "hurt" });
    const fame = fameView(st, lang, placeName); // pass P31: the fame tier, and the nickname in place of the top title once anyone has heard of the hero
    chips.push({ text: t(`fame.tier.${fame.tier}`), tone: `fame f${fame.tier}` });
    const top = titleRows(st, "hero", lang, placeName)[0]; // the most telling title by the name
    if (top && !fame.nick) chips.push({ text: top.name, tone: "gold" });
    return { who, kind, name: st.party.name || t("battle.hero"), nick: fame.nick ? fame.nickName : "", line: t("top.rank", { rank: xp.rank, level: xp.level }), chips };
  }
  if (kind === "companion") {
    const c = companionOf(st, who)! as ReturnType<typeof companionOf> & { rank: string; level: number };
    const top = titleRows(st, who, lang)[0];
    const chips = [{ text: t("hero.past", { calling: t(`hero.calling.${c.sheet.calling}`) }), tone: "gold" }];
    if (c.sheet.free > 0) chips.push({ text: t("hero.freePoints", { n: c.sheet.free }), tone: "cta" });
    if ((c.sheet as any).injuries?.length) chips.push({ text: t("hero.injured", { n: (c.sheet as any).injuries.length }), tone: "hurt" });
    if (top) chips.push({ text: top.name, tone: "gold" });
    return { who, kind, name: c.name, line: `${t("hero.companion")} · ${t("top.rank", { rank: c.rank, level: c.level })}`, chips };
  }
  const p = L.personById(st, who);
  return { who, kind, name: personName(who), line: L.roleName(p.role, lang), chips: p.traits.map((x: string) => ({ text: L.traitName(x, lang) })) };
}


function Head({ me, onPick }: { me: Who; onPick: (s: Sel) => void }) {
  const t = useT();
  const g = useGame();
  const pictures = usePictures();
  const person = me.kind === "person";
  const avatar = !person && faceOf({ cmd: true, side: "us", who: me.who }, pictures) ? pictures[me.who] : "";
  const bust = person ? null : bustSvg(standee(g.st, me.who, me.name), pictures);
  const mate = me.kind === "companion" ? (companionOf(g.st, me.who) as { xp?: number } | null) : null;
  const xp = me.kind === "hero" ? xpView(g.st.party.xp ?? 0) : mate ? xpView(mate.xp ?? 0) : null;
  return (
    <div className="hs-head">
      <button type="button" className="hs-ava" disabled={person} onClick={() => onPick({ k: "ava" })} aria-label={t("hero.avatar")}>
        {avatar ? <img src={avatar} alt="" /> : bust ? <span className="hs-bust" dangerouslySetInnerHTML={{ __html: bust }} /> : <span className="hs-initial">{me.name.slice(0, 1)}</span>}
        <span className="hs-lbl">{t("hero.avatar")}</span>
      </button>
      <button type="button" className="hs-mini" disabled={person} onClick={() => onPick({ k: "mini" })} aria-label={t("hero.mini")}>
        {person ? <span className="hs-q">?</span> : <span className="hs-standee" dangerouslySetInnerHTML={{ __html: standeeSvg(standee(g.st, me.who, me.name), 72, pictures) }} />}
        <span className="hs-lbl">{t("hero.mini")}</span>
      </button>
      <div className="hs-who">
        <h2>{me.name}{me.nick && <span className="hs-nick">{me.nick}</span>}</h2>
        <div className="km-sub">{me.line}</div>
        {xp ? (
          <div className="hs-xp">
            <span>XP</span>
            <span className="hs-track" role="progressbar" aria-label="XP" aria-valuemin={0} aria-valuemax={100} aria-valuenow={xp.pct}><i style={{ width: `${xp.pct}%` }} /></span>
            <span>{xp.max ? t("top.xpMax") : `${xp.into}/${xp.need}`}</span>
          </div>
        ) : (
          person && <div className="km-sub">{t("hero.seenOnly")}</div>
        )}
        {me.kind === "hero" && xp && <LevelTable rank={xp.rank} />}
        <div className="hs-chips">{me.chips.map((c) => c.tone === "hurt" ? <button key={c.text} type="button" className="hs-chip hurt" onClick={() => onPick({ k: "wounds" })}>{c.text}</button> : <span key={c.text} className={`hs-chip ${c.tone || ""}`}>{c.text}</span>)}</div>
      </div>
    </div>
  );
}

/** The hero's fame (pass P31, sheet ideas A11 + B60): a ladder of five tiers, the points toward the next, the name the
 *  land calls them by and what it does to a band's toll, and what this tier opens next to what the next one would. */
function Fame() {
  const t = useT();
  const g = useGame();
  const f = fameView(g.st, currentLang(), placeName);
  const span = f.next == null ? 1 : Math.max(1, f.next - f.from);
  const into = f.next == null ? 100 : Math.round((100 * Math.max(0, f.pts - f.from)) / span);
  const fx = (r: { k: string; v: string }) => t(`fame.fx.${r.k}`, { v: r.v });
  const toll = f.tone === "dread" ? L.RULES.fame.dreadNick : f.tone === "laugh" ? L.RULES.fame.laughNick : 0;
  return (
    <section className="hs-blk hs-fame" data-tier={f.tier}>
      <h3>{t("hero.fame")}</h3>
      <ol className="hs-fame-steps" aria-label={t("hero.fame")}>
        {[0, 1, 2, 3, 4].map((i) => (
          <li key={i} className={i < f.tier ? "past" : i === f.tier ? "now" : ""} aria-current={i === f.tier ? "step" : undefined}>
            <i />
            <span>{t(`fame.tier.${i}`)}</span>
          </li>
        ))}
      </ol>
      <div className="hs-xp hs-fame-pts">
        <span className="hs-track" role="progressbar" aria-label={t("hero.fame")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={into}><i style={{ width: `${into}%` }} /></span>
        <span>{f.next == null ? t("fame.max", { pts: f.pts }) : t("fame.pts", { pts: f.pts, next: f.next, word: t(`fame.tier.${f.tier + 1}`) })}</span>
      </div>
      {f.held && <p className="km-note">{t("fame.held", { rank: f.held })}</p>}
      <p className="km-note">{t("fame.how")}</p>
      {f.bad && <p className="km-note hs-fame-bad">{t("fame.bad")}</p>}
      {f.nick ? (
        <div className={`hs-fame-nick ${f.tone}`}>
          <small>{t("fame.callsYou")}</small>
          <b>{f.phrase}</b>
          <small>{t("fame.fromTitle", { title: f.nickName })}{toll ? ` · ${t(`fame.tone.${f.tone}`, { v: `${toll > 0 ? "+" : "−"}${Math.abs(toll)}%` })}` : ""}</small>
        </div>
      ) : (
        <p className="km-note">{t("fame.noNick")}</p>
      )}
      <h4>{t("fame.now")}</h4>
      {f.now.length === 0 && <p className="km-note">{t("fame.nothing")}</p>}
      <ul className="hs-titles hs-fame-fx">
        {f.now.map((r) => <li key={r.k}><b>{fx(r)}</b></li>)}
      </ul>
      {f.ahead.length > 0 && (
        <div className="hs-fame-ahead">
          <small>{t("fame.ahead", { word: t(`fame.tier.${f.tier + 1}`) })}</small>
          <span>{f.ahead.map(fx).join(" · ")}</span>
        </div>
      )}
    </section>
  );
}

/** The titles a figure has earned by its deeds (the design notes), each with what it does. */
function Titles({ me }: { me: Who }) {
  const t = useT();
  const g = useGame();
  const [open, setOpen] = useState(false);
  const rows = titleRows(g.st, me.who, currentLang(), placeName);
  // all of them behind one button, so the sheet stays short however many a hero earns
  return (
    <section className="hs-blk">
      {rows.length === 0 ? (
        <><h3>{t("hero.titles")}</h3><p className="km-note">{t("hero.noTitles")}</p></>
      ) : (
        <div className="km-actions hs-titles-open">
          <PlateButton icon="win" label={`${t("hero.titles")} · ${rows.length}`} onClick={() => setOpen(true)} />
        </div>
      )}
      {open && (
        <InfoPopup title={t("hero.titles")} onClose={() => setOpen(false)}>
          <ul className="hs-titles">
            {rows.map((r) => (
              <li key={r.id}>
                <b>{r.mark && <SheetIcon id={r.mark} size={18} />}{r.name}</b>
                <small>{r.fx.map((f) => t(`title.fx.${f.k}`, { v: f.v })).join(" · ")}{r.against ? ` · ${t("title.fx.against")}` : ""}</small>
              </li>
            ))}
          </ul>
        </InfoPopup>
      )}
    </section>
  );
}

/** The growth of levels as the rules have it, so a reward in XP can be weighed: one line a rank, the hero's own marked. */
function LevelTable({ rank }: { rank: string }) {
  const t = useT();
  const R = L.RULES;
  const n = R.levelsPerRank;
  const rows = R.ranks.map((r: string) => {
    const from = L.xpToNext(r, 1), to = L.xpToNext(r, n);
    let total = 0;
    for (let lv = 1; lv <= n; lv++) total += L.xpToNext(r, lv);
    return { r, from, to, total };
  });
  return (
    <details className="hs-levels">
      <summary>{t("hero.levels")}</summary>
      <p>{t("hero.levels.head", { n })}</p>
      <ul>
        {rows.map((x: any) => (
          <li key={x.r} className={x.r === rank ? "me" : ""}><b>{x.r}</b><span>{t("hero.levels.row", { from: x.from, to: x.to, total: x.total })}</span></li>
        ))}
      </ul>
      <p>{t("hero.levels.src", { a: R.xpQuest.trifle, b: R.xpQuest.adventure, c: R.xpQuest.matter, d: R.xpFight, e: R.xpClear, f: R.xpFloor, g: R.xpFound, h: R.xpFoundRare, i: R.xpMet })}</p>
    </details>
  );
}

/** The people who walk with the hero (the Party section): a tap opens that sheet. */
function Members({ me }: { me: Who }) {
  const t = useT();
  const g = useGame();
  const members = L.companionsOf(g.st) as { who: string; name: string; titles: string[] }[];
  const lang = currentLang();
  const pictures = usePictures();
  return (
    <div className="hs-party" role="group" aria-label={t("hero.members")}>
      {members.map((m) => (
        <button key={m.who} type="button" className={m.who === me.who ? "on" : ""} aria-pressed={m.who === me.who} onClick={() => openSheet(m.who)}>
          <span className="hs-pp" aria-hidden="true">{pictures[m.who] ? <img src={pictures[m.who]} alt="" /> : m.name.slice(0, 1)}</span>
          <span>{m.name}{m.titles[0] && <small className="hs-ttl">{L.titleName(m.titles[0], lang)}</small>}</span>
        </button>
      ))}
    </div>
  );
}

function Attributes({ me, onPick }: { me: Who; onPick: (s: Sel) => void }) {
  const t = useT();
  const g = useGame();
  const free: number = me.kind === "person" ? 0 : sheetOf(g.st, me.who)?.free || 0;
  return (
    <section className="hs-blk">
      <h3>{t("hero.attributes")}</h3>
      <div className="hs-attrs">
        {attrRows(g.st, me.who).map((a) => (
          <button key={a.id} type="button" className="hs-at" style={{ ["--c" as string]: HUE[a.id] }} onClick={() => onPick({ k: "attr", id: a.id })}>
            <span className="hs-md"><SheetIcon id={a.id} /></span>
            <span className="hs-tx">
              <b className={a.bonus > 0 ? "up" : a.bonus < 0 ? "dn" : a.value === null ? "unknown" : ""}>{a.value === null ? "?" : a.value}</b>
              <span>{t(`hero.attr.${a.id}`)}</span>
            </span>
            {a.wound > 0 && <span className="hs-wound" title={t("hero.wounds")}>−{a.wound}</span>}
            {free > 0 && a.base < L.RULES.sheet.attrMax && <span className="hs-plus" aria-hidden="true">+</span>}
          </button>
        ))}
      </div>
    </section>
  );
}

function Numbers({ me, onPick }: { me: Who; onPick: (s: Sel) => void }) {
  const t = useT();
  const g = useGame();
  const d = derivedOf(g.st, me.who);
  const show = (v: number | null) => (me.kind === "person" ? "?" : v === null ? "—" : String(v));
  const rows: [string, string][] = [
    // two counts, each under its own name: health on the map, the hero's alone, and vigour in a battle
    ...(me.kind === "hero" ? [["hp", d.hp ? `${d.hp[0]}/${d.hp[1]}` : show(null)] as [string, string]] : []),
    ["fight", ((v) => (v ? `${Math.max(0, Math.ceil(v[0]))}/${v[1]}` : show(null)))(me.kind === "hero" ? d.fight : d.hp)],
    ["morale", show(d.morale)],
    ["init", show(d.init)],
    ["armour", show(d.armour)],
    ["sight", show(d.sight)],
    ["load", d.load ? `${d.load[0]}/${d.load[1]}` : show(null)],
  ];
  return (
    <div className="hs-der">
      {rows.map(([id, v]) => (
        <button key={id} type="button" onClick={() => onPick({ k: "derived", id })}>
          <SheetIcon id={id === "fight" ? "hp" : id} size={26} />
          <span><b>{v}</b><small>{t(`hero.der.${id}`)}</small></span>
        </button>
      ))}
    </div>
  );
}

function Skills({ me, onPick }: { me: Who; onPick: (s: Sel) => void }) {
  const t = useT();
  const g = useGame();
  const lang = currentLang();
  const [open, setOpen] = useState(false);
  const { shown, rest } = skillRows(g.st, me.who);
  const rank = rankOf(g.st, me.who);
  const cap: number = L.skillCap(rank);
  return (
    <section className="hs-blk">
      <h3>
        {t("hero.skills")}
        {me.kind !== "person" && <span className="hs-r">{t("hero.skillCap", { rank, n: cap })}</span>}
      </h3>
      {me.kind === "person" && <p className="km-note">{t("hero.noDeeds")}</p>}
      <div className="hs-skills">
        {shown.map((s) => (
          <button key={s.id} type="button" className="hs-sk" style={{ ["--c" as string]: hueOf(s.id) }} onClick={() => onPick({ k: "skill", id: s.id })}>
            <span className="hs-ico"><SheetIcon id={s.id} /></span>
            <span className="hs-t">
              <b>{(L.SKILL_NAMES as any)[s.id][lang]}</b>
              <small>{t(`hero.rank.${s.rank}`)}</small>
              <span className="hs-pips" aria-hidden="true">
                {Array.from({ length: L.RULES.sheet.skillMax }, (_, i) => <i key={i} className={`${i < s.rank ? "on" : ""}${me.kind !== "person" && i >= s.cap ? " cap" : ""}`} />)}
              </span>
            </span>
            {s.next !== null && <span className="hs-mk">{s.marks}/{s.next}<br />{t("hero.marks")}</span>}
          </button>
        ))}
      </div>
      {rest.length > 0 && (
        <>
          <button type="button" className="btn hs-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t("hero.less") : t("hero.more", { n: rest.length })}</button>
          {open && (
            <div className="hs-skills">
              {rest.map((id) => (
                <button key={id} type="button" className="hs-sk none" style={{ ["--c" as string]: hueOf(id) }} onClick={() => onPick({ k: "skill", id })}>
                  <span className="hs-ico"><SheetIcon id={id} /></span>
                  <span className="hs-t"><b>{(L.SKILL_NAMES as any)[id][lang]}</b><small>{t("hero.rank.0")}</small></span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Perks({ me, onPick }: { me: Who; onPick: (s: Sel) => void }) {
  const t = useT();
  const g = useGame();
  const lang = currentLang();
  const tiles = perkTiles(g.st, me.who).filter((p) => p.kind === "pick" || !isSpell(p.id)); // the spells have a book of their own
  // the world actives that wait for their day or week are drawn dimmer
  const cooling = new Set(me.kind === "person" ? [] : (L.worldActives(g.st) as { id: string; ready: boolean }[]).filter((a) => !a.ready).map((a) => a.id));
  return (
    <section className="hs-blk">
      <h3>
        {t("hero.perks")}
        <span className="hs-r">{t("hero.badges")}</span>
      </h3>
      {tiles.length === 0 && <p className="km-note">{t(me.kind === "person" ? "hero.noDeeds" : "hero.noPerks")}</p>}
      <div className="hs-perks">
        {tiles.map((p) =>
          p.kind === "pick" ? (
            <button key={`${p.skill}${p.rank}`} type="button" className="hs-pk pick" onClick={() => onPick({ k: "pick", skill: p.skill, rank: p.rank })} aria-label={t("hero.perk.pick")} title={t("hero.perk.pick")}>
              <span className="hs-ico"><span className="hs-q">?</span></span>
            </button>
          ) : (
            <button key={p.id} type="button" className={`hs-pk ${p.kind}${p.resting || (p.kind === "active" && !perkById(p.id).ready) ? " resting" : ""}${cooling.has(p.id) ? " cooling" : ""}`} style={{ ["--c" as string]: hueOf(p.skill) }} onClick={() => onPick({ k: "perk", id: p.id })} aria-label={perkById(p.id).name[lang]} title={perkById(p.id).name[lang]}>
              <span className="hs-ico"><SheetIcon id={p.id} /></span>
              <span className="hs-bd" aria-hidden="true">{t(p.kind === "active" ? "hero.badge.active" : "hero.badge.passive")}</span>
            </button>
          ),
        )}
      </div>
    </section>
  );
}

/** The spell book: a page for every school the hero knows a spell of, what is still to learn drawn dim. */
function Spells({ me, onPick }: { me: Who; onPick: (s: Sel) => void }) {
  const t = useT();
  const g = useGame();
  const lang = currentLang();
  const learned = perkTiles(g.st, me.who).flatMap((p) => (p.kind === "active" ? [p] : []));
  const pages = spellPages(learned.map((p) => p.id), true);
  if (!pages.length) return null;
  const resting = new Set(learned.filter((p) => p.resting).map((p) => p.id));
  return (
    <section className="hs-blk hs-book">
      <h3>{t("battle.book")}</h3>
      {pages.map((page) => (
        <div key={page.school} className="hs-page" style={{ ["--c" as string]: hueOf(page.school) }}>
          <span className="hs-school"><SheetIcon id={page.school} size={26} />{(L.SKILL_NAMES as any)[page.school][lang]}</span>
          <div className="hs-perks">
            {page.spells.map((s) => {
              const name = perkById(s.id).name[lang];
              return (
                <button key={s.id} type="button" className={`hs-pk active${s.known ? (resting.has(s.id) ? " resting" : "") : " unlearned"}`} onClick={() => onPick({ k: "perk", id: s.id })} aria-label={s.known ? name : t("hero.spell.later", { name, n: s.rank })} title={s.known ? name : t("hero.spell.later", { name, n: s.rank })}>
                  <span className="hs-ico"><SheetIcon id={s.id} size={40} /></span>
                  <span className="hs-bd" aria-hidden="true">{s.rank}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

function Inventory({ me, phone, onPick, drag, setDrag }: { me: Who; phone: boolean; onPick: (s: Sel) => void; drag: string | null; setDrag: (id: string | null) => void }) {
  const t = useT();
  const g = useGame();
  const [figure, setFigure] = useFigure(me.who);
  // a companion wears and belts their own, out of the party's one bag, which the hero carries
  const kit: Kit | null = me.kind === "person" ? null : kitOf(g.st, me.who);
  // dragging is a wide screen's way; a phone taps and uses the card's buttons
  const dnd = phone || !kit ? null : { id: drag, set: setDrag };
  const d = kit ? derivedOf(g.st, me.who) : null;
  const atk: number = kit ? L.gearOf(kit).atk : 1;
  const totals = d && d.load ? [t("hero.total.armour", { n: d.armour ?? 0 }), t("hero.total.atk", { n: atk.toFixed(2) }), t("hero.total.load", { a: d.load[0], b: d.load[1] })] : [];
  return (
    <>
      <Doll kit={kit} who={me.who} mode={me.kind} figure={figure} onFigure={setFigure} drag={dnd} onPick={onPick} belt={!phone} totals={totals} />
      {kit && phone && (
        <section className="hs-blk">
          <h3>{t("hero.belt")}</h3>
          <Belt kit={kit} who={me.who} drag={null} onPick={onPick} />
        </section>
      )}
      {kit ? (
        <Bag kit={kit} who={me.who} purse={g.st.party.purse} load={derivedOf(g.st, "hero").load!} drag={dnd} onPick={onPick} />
      ) : (
        <section className="hs-blk">
          <h3>{t("hero.bag")}</h3>
          <p className="km-note">{t("hero.personBag")}</p>
        </section>
      )}
    </>
  );
}

const TAB_ICON = { sheet: "sheet", bag: "bag", profile: "profile", soul: "bonds" } as const;

/** The open tab and its setter: a window of someone else's keeps its own, so closing it leaves the section's alone. */
function useTab(window: boolean, phone: boolean): [SheetTab, (t: SheetTab) => void] {
  const g = useGame();
  const asked = window ? g.viewTab : g.sheetTab;
  // the wide screen shows the inventory beside the sheet, so it has no tab of its own
  return [asked === "bag" && !phone ? "sheet" : asked, (tab) => setSheetTab(tab, window)];
}

/** `person`: the sheet of someone outside the party, alone in its window (no party tabs). */
export function HeroView({ phone, onClose, person, section = "hero" }: { phone: boolean; onClose?: () => void; person?: string; section?: Section }) {
  const t = useT();
  const me = useWho(section, person);
  const [tab, setTab] = useTab(!!person, phone);
  const [sel, setSel] = useState<Sel | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const close = useCallback(() => setSel(null), []);
  useEffect(() => void loadPictures(SAVE_ID).catch(() => undefined), []);
  useEffect(() => setSel(null), [me?.who]);
  useBackClose(!!sel, close);

  const title = person ? t("hero.tab.sheet") : t(section === "party" ? "nav.party" : "nav.hero");
  const titleIcon = person ? "sheet" : section === "party" ? "party" : "hero";
  const x = (
    <button type="button" className="km-x" onClick={onClose} aria-label={t("town.close")}><Icon name="close" size={18} /></button>
  );
  if (!me) {
    return (
      <div className={`hs${phone ? " phone" : ""}${person ? " other" : section === "party" ? " party" : ""}`}>
        <div className="hs-bar">
          <h2 className="hs-title"><Icon name={titleIcon} />{title}</h2>
          {x}
        </div>
        <p className="km-empty hs-none">{t("mate.alone")}</p>
      </div>
    );
  }

  const tabs: SheetTab[] = phone ? ["sheet", "bag", "profile", "soul"] : ["sheet", "profile", "soul"];
  const label = (k: SheetTab) => t(k === "sheet" ? "hero.tab.sheet" : k === "bag" ? "hero.tab.bag" : k === "profile" ? "hero.tab.profile" : me.kind === "hero" ? "hero.tab.bonds" : "hero.tab.soul");
  const strip = (
    <div className="hs-tabs" role="tablist">
      {tabs.map((k) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} className={`${k}${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
          <Icon name={TAB_ICON[k]} size={22} />
          {label(k)}
        </button>
      ))}
    </div>
  );
  const terms = me.kind === "companion" && <MateCard who={me.who} />;
  const sheet = (
    <>
      {terms}
      <Attributes me={me} onPick={setSel} />
      <Numbers me={me} onPick={setSel} />
      <Skills me={me} onPick={setSel} />
      <Perks me={me} onPick={setSel} />
      <Spells me={me} onPick={setSel} />
      {me.kind === "hero" && <Fame />}
      {me.kind !== "person" && <Titles me={me} />}
    </>
  );
  const inventory = <Inventory me={me} phone={phone} onPick={setSel} drag={drag} setDrag={setDrag} />;
  const story = tab === "profile" ? <ProfileTab who={me.who} kind={me.kind} /> : me.kind === "hero" ? <BondsTab /> : <SoulTab who={me.who} kind={me.kind} />;
  const card = sel && <Card sel={sel} who={me.who} kind={me.kind} onClose={close} />;

  return (
    <div className={`hs${phone ? " phone" : ""}${person ? " other" : section === "party" ? " party" : ""}`}>
      {/* the gradients the miniature's drawing refers to */}
      <span dangerouslySetInnerHTML={{ __html: defsSvg }} />
      {phone ? (
        <>
          {(person || section === "party") && (
            <div className="hs-bar">
              <h2 className="hs-title"><Icon name={titleIcon} />{title}</h2>
              {x}
            </div>
          )}
          <Head me={me} onPick={setSel} />
          {!person && section === "party" && <Members me={me} />}
          {strip}
          <div className="hs-scroll" role="tabpanel" key={tab}>{tab === "sheet" ? sheet : tab === "bag" ? inventory : story}</div>
        </>
      ) : (
        <>
          <div className="hs-bar">
            <h2 className="hs-title"><Icon name={titleIcon} />{title}</h2>
            {!person && section === "party" && <Members me={me} />}
            {x}
          </div>
          {strip}
          {tab === "sheet" ? (
            <div className="hs-grid" role="tabpanel">
              <div className="hs-col">
                <Head me={me} onPick={setSel} />
                {sheet}
              </div>
              <div className="hs-col">{inventory}</div>
            </div>
          ) : (
            <div className="hs-grid one" role="tabpanel" key={tab}>
              <div className="hs-col">
                <Head me={me} onPick={setSel} />
                {story}
              </div>
            </div>
          )}
        </>
      )}
      {card}
    </div>
  );
}

export function PersonWindow({ who, phone }: { who: string; phone: boolean }) {
  const t = useT();
  return (
    <GameWindow label={`${t("hero.tab.sheet")}: ${personName(who)}`} className="hs-pop wood" onClose={closeSheetView}>
      <HeroView phone={phone} person={who} onClose={closeSheetView} />
    </GameWindow>
  );
}

// The field book: Creatures, People, Groups and Places. It opens as the painted book the Journal
// uses: a bookmark per section and turning pages. Each section is a grid of cards, newest or best
// known first; a tap opens what the party has learned. The rules and the memory write what it shows (src/game/field-book.ts
// decides which facets are open); this page only reads. Locked facets say so plainly instead of hiding, so the player sees
// what more play will teach.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import * as L from "@/shared/land.js";
import { SAVE_ID, bandName, loadMemory, personName, placeName, placeWords, select, useGame, type BookPerson } from "@/game/store";
import { usePictures } from "@/game/pictures";
import { perkLine, perkName } from "@/game/battle";
import {
  armourWord, attrWord, BOOK_TEXT, bookCards, bookEntries, GROUP_LEVELS, groupCards, KNOWN_TALKS, markSeen, PERSON_LEVELS, personCards, PLACE_LEVELS, placeCards,
  resistLists, seenLevels, strengthWord, type BookCard, type GroupCard, type PersonCard, type PlaceCard,
} from "@/game/field-book";
import { currentLang, translate, useT } from "@/lib/i18n";
import { PlaceIcon } from "@/lib/icons";
import { defsSvg, loadBattleArt, standeeSvg, type Figure } from "@/ui/battle/art";
import { peopleOf } from "@/ui/faces";
import { Icon, type IconName } from "@/ui/icons";
import { Arcs } from "@/ui/journal/WorldBook";
import { Pages } from "@/ui/journal/Pages";
import { Avatar, TraitChips } from "@/ui/PersonBits";
import { PlateButton } from "@/ui/PlateButton";

const SEARCH_FROM = 7; // the search box shows once a section holds this many entries

/** Where the page keeps what it has shown: per save and per world, so a new world starts with fresh marks. */
export const seenKey = (st: any) => `${SAVE_ID}:${st && st.seed ? st.seed : ""}`;

const figureOf = (c: BookCard): Figure => ({
  id: c.id, side: "them", type: c.known ? c.known.type : "skirm", name: c.id, cmd: false, hero: false, beast: c.id, who: null, v: 0,
  count: 1, max: 1, hp: 1, morale: 70, guard: false, braced: false, c: 0, r: 0,
});

type Tab = "creatures" | "people" | "groups" | "places";
const TABS: [Tab, string, IconName, string][] = [
  ["creatures", "field.creatures", "book", "field"],
  ["people", "field.people", "people", "fb-people"],
  ["groups", "field.groups", "guild", "fb-groups"],
  ["places", "field.places", "map", "fb-places"],
];

export function FieldBook({ paged, onClose, start = "creatures" }: { paged: boolean; onClose?: () => void; start?: Tab }) {
  const t = useT();
  const g = useGame();
  const pictures = usePictures();
  const cards = useMemo(() => bookCards(g.st), [g.st, g.st.field]);
  // read from the world as it is now: cheap, and the world changes under the open book
  const people = personCards(g.st);
  const groups = groupCards(g.st);
  const places = placeCards(g.st);
  const entries = bookEntries(g.st);
  const levels = entries.map((e) => `${e.key}=${e.level}`).join(",");
  const key = seenKey(g.st);
  // what was new when the page opened stays marked while it is open; the dock's dot goes at once
  const [seen] = useState(() => seenLevels(key));
  const [tab, setTab] = useState<Tab>(start);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [, setArt] = useState(false);
  useEffect(() => { let live = true; loadBattleArt().then((ok) => { if (live) setArt(ok); }); return () => { live = false; }; }, []);
  useEffect(() => markSeen(key, entries), [key, levels]);
  // what the memory keeps of each person: read once when the book opens (the Journal reads it the same way)
  useEffect(() => { void loadMemory(); }, []);

  const go = (next: Tab) => { setTab(next); setOpen(null); setQuery(""); };
  const fresh = (k: string, level: number) => (seen[k] ?? -1) < level;
  const q = query.trim().toLowerCase();
  const hit = (name: string) => !q || name.toLowerCase().includes(q);
  const count = { creatures: cards.length, people: people.length, groups: groups.length, places: places.length }[tab];
  const search = !open && count >= SEARCH_FROM
    ? <input className="fb-search" type="search" value={query} placeholder={t("field.search")} aria-label={t("field.search")} onChange={(e) => setQuery(e.target.value)} />
    : undefined;

  let body: ReactNode;
  if (tab === "creatures") {
    const card = open ? cards.find((c) => c.id === open) : undefined;
    const shown = cards.filter((c) => hit(t(`battle.beast.${c.id}`)));
    body = card ? <Entry card={card} pictures={pictures} onBack={() => setOpen(null)} /> : (
      <section className="fb">
        <span dangerouslySetInnerHTML={{ __html: defsSvg }} />
        {cards.length === 0 && <p className="km-empty">{t("field.empty")}</p>}
        {q && shown.length === 0 && <p className="km-sub fb-empty">{t("field.none")}</p>}
        <div className="fb-grid">
          {shown.map((c) => (
            <button key={c.id} type="button" className={`fb-card lv${c.level}`} onClick={() => setOpen(c.id)}>
              <span className="fb-pic" dangerouslySetInnerHTML={{ __html: standeeSvg(figureOf(c), 64, pictures) }} />
              <b>{t(`battle.beast.${c.id}`)}</b>
              <span className="km-sub">{t(`field.level.${L.BOOK_LEVELS[c.level]}`)}</span>
              {fresh(c.id, c.level) && <i className="fb-new">{t("field.new")}</i>}
            </button>
          ))}
        </div>
      </section>
    );
  } else if (tab === "people") {
    const card = open ? people.find((c) => c.id === open) : undefined;
    const shown = people.filter((c) => hit(personName(c.id)));
    body = card ? <PersonEntry card={card} onBack={() => setOpen(null)} /> : (
      <Grid empty={people.length === 0 ? t("field.p.empty") : ""} none={q && shown.length === 0 ? t("field.p.none") : ""}>
        {shown.map((c) => (
          <button key={c.id} type="button" className={`fb-card lv${c.level}`} onClick={() => setOpen(c.id)}>
            <PersonFace id={c.id} />
            <b>{personName(c.id)}</b>
            <span className="km-sub">{t(`field.p.level.${PERSON_LEVELS[c.level]}`)}</span>
            {fresh(c.key, c.level) && <i className="fb-new">{t("field.new")}</i>}
          </button>
        ))}
      </Grid>
    );
  } else if (tab === "groups") {
    const card = open ? groups.find((c) => c.id === open) : undefined;
    const shown = groups.filter((c) => hit(groupName(c)));
    body = card ? <GroupEntry card={card} onBack={() => setOpen(null)} onPlace={(id) => { setTab("places"); setOpen(id); }} /> : (
      <Grid empty={groups.length === 0 ? t("field.g.empty") : ""} none={q && shown.length === 0 ? t("field.g.none") : ""}>
        {shown.map((c) => (
          <button key={c.id} type="button" className={`fb-card lv${c.level}`} onClick={() => setOpen(c.id)}>
            <span className="fb-pic"><Icon name={GROUP_ICON[c.kind]} size={44} /></span>
            <b>{groupName(c)}</b>
            <span className="km-sub">{t(`field.g.level.${GROUP_LEVELS[c.level]}`)}</span>
            {fresh(c.key, c.level) && <i className="fb-new">{t("field.new")}</i>}
          </button>
        ))}
      </Grid>
    );
  } else {
    const card = open ? places.find((c) => c.id === open) : undefined;
    const shown = places.filter((c) => hit(placeCardName(c)));
    body = card ? <PlaceEntry card={card} onBack={() => setOpen(null)} onShow={() => { select(card.id); onClose?.(); }} /> : (
      <Grid empty={places.length === 0 ? t("field.pl.empty") : ""} none={q && shown.length === 0 ? t("field.pl.none") : ""}>
        {shown.map((c) => (
          <button key={c.id} type="button" className={`fb-card lv${c.level}`} onClick={() => setOpen(c.id)}>
            <span className="fb-pic">{c.site ? <Icon name="map" size={44} /> : <PlaceIcon kind={c.kind} id={c.id} className="fb-place" />}</span>
            <b>{placeCardName(c)}</b>
            <span className="km-sub">{t(`field.pl.level.${PLACE_LEVELS[c.level]}`)}</span>
            {fresh(c.key, c.level) && <i className="fb-new">{t("field.new")}</i>}
          </button>
        ))}
      </Grid>
    );
  }
  return (
    <div className="bk">
      <header className="bk-head">
        <div className="bk-tabs" role="tablist" aria-label={t("nav.book")}>
          {TABS.map(([id, label, icon, data]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} data-tab={data} title={t(label)} onClick={() => go(id)}>
              <Icon name={icon} size={18} line />
              <span>{t(label)}</span>
            </button>
          ))}
        </div>
        {onClose && <button type="button" className="bk-x" onClick={onClose} aria-label={t("town.close")}><Icon name="close" size={18} /></button>}
      </header>
      <div className="bk-cover">
        <Pages key={`${tab}:${open || "list"}`} paged={paged} bar={search}>
          {body}
        </Pages>
      </div>
    </div>
  );
}

function Grid({ empty, none, children }: { empty: string; none: string; children: ReactNode }) {
  return (
    <section className="fb">
      {empty && <p className="km-empty">{empty}</p>}
      {none && <p className="km-sub fb-empty">{none}</p>}
      <div className="fb-grid">{children}</div>
    </section>
  );
}

const GROUP_ICON: Record<GroupCard["kind"], IconName> = { guild: "guild", band: "fight", lord: "hero", people: "people" };
/** A group's name: the guild, the band by its (model's) name, a lord's house, a people. */
export function groupName(c: GroupCard): string {
  if (c.kind === "guild") return translate("field.g.guild");
  if (c.kind === "band") return bandName();
  if (c.kind === "lord") return translate("field.g.house", { name: personName(c.id) });
  return translate(`start.people.${c.id.slice("people.".length)}`);
}
const placeCardName = (c: PlaceCard): string => (c.site ? c.name || translate(`field.pl.site.${c.kind}`) : placeName(c.id));
const kindLine = (c: PlaceCard): string => (c.site ? translate(`field.pl.site.${c.kind}`) : L.kindName(c.kind, currentLang()));

function PersonFace({ id, big }: { id: string; big?: boolean }) {
  const g = useGame();
  const p = L.personById(g.st, id);
  if (!p) return <span className={`fb-pic${big ? " big" : ""}`} />;
  return <span className={`fb-pic fb-face${big ? " big" : ""}`}><Avatar person={p} name={personName(id)} people={peopleOf(g.st, p)} /></span>;
}

const Locked = ({ text }: { text?: string }) => <p className="km-sub fb-locked"><Icon name="lock" size={14} />{text || translate("field.locked")}</p>;
const Back = ({ onBack }: { onBack: () => void }) => <button type="button" className="fb-back" onClick={onBack}><Icon name="next" size={16} />{translate("field.back")}</button>;
const dayOf = (tt: number) => L.clockOf(tt).day;

export function PersonEntry({ card: c, onBack }: { card: PersonCard; onBack: () => void }) {
  const t = useT();
  const g = useGame();
  const lang = currentLang();
  const kept = g.memory?.people?.[c.id];
  const what = c.role === "townsfolk" ? L.folkTrade(c.trade, lang) : L.roleName(c.role, lang);
  return (
    <section className="fb fb-entry">
      <Back onBack={onBack} />
      <header className="fb-head">
        <PersonFace id={c.id} big />
        <div>
          <h2>{personName(c.id)}</h2>
          <div className="km-sub">{what} · {c.mate ? t("field.p.mate") : c.place ? placeName(c.place) : t("people.road")}</div>
          <div className="fb-level">{t(`field.p.level.${PERSON_LEVELS[c.level]}`)}</div>
          {c.talks > 0 && c.first !== null && c.last !== null && <div className="km-sub">{t("field.p.talks", { n: c.talks, a: dayOf(c.first), b: dayOf(c.last) })}</div>}
        </div>
      </header>
      <h3>{t("field.p.toward")}</h3>
      {c.tier !== null ? <p>{L.tierName(c.tier, lang)}</p> : <Locked text={t("field.p.towardLocked")} />}
      <h3>{t("field.p.manner")}</h3>
      {c.traits ? <div className="km-chips"><TraitChips traits={c.traits} /></div> : <Locked text={t("field.p.mannerLocked", { n: KNOWN_TALKS })} />}
      <h3>{t("field.p.between")}</h3>
      <BetweenYou kept={kept} talked={c.level >= 1} />
    </section>
  );
}

// what passed between the party and a person, as the memory keeps it: their story with the party, the closed arcs of it,
// and the notes about them; the whole of it, as the player has set the memory's size
function BetweenYou({ kept, talked }: { kept: BookPerson | undefined; talked: boolean }) {
  const t = useT();
  if (!kept) return talked ? <p className="km-sub">{t("field.p.nothing")}</p> : <Locked text={t("field.p.towardLocked")} />;
  return (
    <>
      {kept.arcs.length > 0 && <Arcs arcs={kept.arcs} />}
      {kept.story && (
        <p className="fb-story">
          <span className="km-sub">{t("field.p.story", { n: kept.week })}{kept.plain ? ` · ${t("book.plain")}` : ""}: </span>
          {kept.story}
        </p>
      )}
      {kept.notes.length > 0 && (
        <ul className="fb-facts">
          {kept.notes.map((n) => <li key={n.id}>{t("memory.day", { n: n.day })}: {n.text}</li>)}
        </ul>
      )}
    </>
  );
}

export function GroupEntry({ card: c, onBack, onPlace }: { card: GroupCard; onBack: () => void; onPlace: (id: string) => void }) {
  const t = useT();
  const lang = currentLang();
  const people = c.kind === "people";
  return (
    <section className="fb fb-entry">
      <Back onBack={onBack} />
      <header className="fb-head">
        <span className="fb-pic big"><Icon name={GROUP_ICON[c.kind]} size={64} /></span>
        <div>
          <h2>{groupName(c)}</h2>
          <div className="km-sub">{t(`field.g.kind.${c.kind}`)}</div>
          <div className="fb-level">{t(`field.g.level.${GROUP_LEVELS[c.level]}`)}</div>
        </div>
      </header>
      {!people && (
        <>
          <h3>{t("field.g.leader")}</h3>
          {c.leader ? <p>{personName(c.leader)}</p> : <Locked text={t("field.g.leaderLocked")} />}
          <h3>{t("field.g.toward")}</h3>
          {c.mood !== null ? <p>{t("field.g.mood", { word: L.standingWord(c.mood, lang) })}</p> : <Locked text={t("field.g.towardLocked")} />}
        </>
      )}
      {(people || c.places.length > 0) && (
        <>
          <h3>{t(people ? "field.g.homes" : "field.g.places")}</h3>
          <ul className="fb-facts">
            {c.places.map((id) => <li key={id}><button type="button" className="link" onClick={() => onPlace(id)}>{placeName(id)}</button></li>)}
          </ul>
        </>
      )}
    </section>
  );
}

export function PlaceEntry({ card: c, onBack, onShow }: { card: PlaceCard; onBack: () => void; onShow: () => void }) {
  const t = useT();
  const visited = c.level >= 1;
  return (
    <section className="fb fb-entry">
      <Back onBack={onBack} />
      <header className="fb-head">
        <span className="fb-pic big">{c.site ? <Icon name="map" size={64} /> : <PlaceIcon kind={c.kind} id={c.id} className="fb-place" />}</span>
        <div>
          <h2>{placeCardName(c)}</h2>
          <div className="km-sub">{kindLine(c)}</div>
          <div className="fb-level">{t(`field.pl.level.${PLACE_LEVELS[c.level]}`)}</div>
        </div>
      </header>
      {!c.site && <div className="km-actions"><PlateButton icon="map" label={t("field.pl.show")} onClick={onShow} /></div>}
      <h3>{t("field.pl.what")}</h3>
      {c.site ? <p>{t(c.gone ? "field.pl.siteGone" : visited ? "field.pl.siteUsed" : "field.pl.siteSeen")}</p> : visited ? <p>{placeWords(c.id)}</p> : <Locked text={t("field.pl.heardOnly")} />}
      {!c.site && (
        <>
          {c.cleared && <p className="fb-bonus">{t("field.pl.cleared")}</p>}
          {visited && c.lord && (
            <>
              <h3>{t("field.pl.whose")}</h3>
              <p>{personName(c.lord)}</p>
            </>
          )}
          {visited && c.attitude !== null && (
            <>
              <h3>{t("field.pl.toward")}</h3>
              <p>{t(`town.att.${c.attitude}`)}</p>
            </>
          )}
          <h3>{t("field.pl.people")}</h3>
          {!visited ? <Locked text={t("field.pl.heardOnly")} /> : c.people.length ? <p>{c.people.map((id) => personName(id)).join(", ")}</p> : <p className="km-sub">{t("field.pl.nobody")}</p>}
        </>
      )}
    </section>
  );
}

// a studied creature's weak spots and resistances, one line for each that it has
function resistLines(t: ReturnType<typeof useT>, resist: Record<string, number>) {
  const r = resistLists(resist);
  const list = (kinds: string[]) => kinds.map((k) => t(`dmg.${k}`)).join(", ");
  const lines = [["field.weak", r.weak], ["field.resist", r.resist], ["field.resist.much", r.much]] as const;
  const shown = lines.filter(([, kinds]) => kinds.length > 0);
  if (!shown.length) return <li>{t("field.resist.none")}</li>;
  return <>{shown.map(([key, kinds]) => <li key={key}>{t(key, { list: list(kinds as string[]) })}</li>)}</>;
}

export function Entry({ card: c, pictures, onBack }: { card: BookCard; pictures: Record<string, string>; onBack: () => void }) {
  const t = useT();
  const words = BOOK_TEXT[currentLang()][c.id] || BOOK_TEXT.en[c.id];
  const locked = <p className="km-sub fb-locked"><Icon name="lock" size={14} />{t("field.locked")}</p>;
  const ground = (letter: string) => t(`field.ground.${letter === "d" ? "dungeon" : (L.TERRAIN as Record<string, string>)[letter] || "plain"}`);
  const s = c.studied;
  const when = s ? (s.day && s.night ? "both" : s.day ? "day" : s.night ? "night" : "under") : "";
  return (
    <section className="fb fb-entry">
      <button type="button" className="fb-back" onClick={onBack}><Icon name="next" size={16} />{t("field.back")}</button>
      <header className="fb-head">
        <span className="fb-pic big" dangerouslySetInnerHTML={{ __html: standeeSvg(figureOf(c), 96, pictures) }} />
        <div>
          <h2>{t(`battle.beast.${c.id}`)}</h2>
          <div className="km-sub">{t(`field.family.${c.family}`)} · {t("field.rank", { r: c.rank })}</div>
          <div className="fb-level">{t(`field.level.${L.BOOK_LEVELS[c.level]}`)}</div>
          <div className="km-sub">{t("field.won", { n: c.wins })} · {c.next === null ? t("field.done") : t("field.next", { n: Math.max(1, c.next - c.wins) })}</div>
        </div>
      </header>
      <h3>{t("field.look")}</h3>
      <p>{words.look}</p>
      <h3>{t("field.fight")}</h3>
      {c.known ? (
        <ul className="fb-facts">
          <li>{t(`field.hp.${strengthWord(c.known.hp)}`)}</li>
          <li>{t(`field.atk.${strengthWord(c.known.atk)}`)}</li>
          <li>{t(`field.armour.${armourWord(c.known.armour)}`)}</li>
          <li>{t(`field.agi.${attrWord(c.known.agi)}`)}</li>
          <li>{t(`field.wil.${attrWord(c.known.wil)}`)}</li>
          <li>{t("field.as", { type: t(`battle.type.${c.known.type}`) })}</li>
          {s ? resistLines(t, s.resist) : <li className="fb-locked">{t("field.resist.locked")}</li>}
        </ul>
      ) : locked}
      <h3>{t("field.skills")}</h3>
      <ul className="fb-facts">
        {c.skills.shown.map((id) => <li key={id}><b>{perkName(id)}</b>: {perkLine(id)}</li>)}
        {c.skills.shown.length === 0 && c.skills.hidden === 0 && <li>{t("field.skills.none")}</li>}
        {c.skills.hidden > 0 && <li className="fb-locked">{t(c.skills.shown.length ? "field.skills.more" : "field.skills.locked")}</li>}
      </ul>
      <h3>{t("field.where")}</h3>
      {s ? (
        <>
          <ul className="fb-facts">
            {s.ground.length > 0 && <li>{t("field.ground", { list: s.ground.map(ground).join(", ") })}</li>}
            <li>{t(`field.when.${when}`)}</li>
            <li>{t("field.group", { n: s.lo === s.hi ? String(s.lo) : `${s.lo}–${s.hi}` })}</li>
          </ul>
          <h3>{t("field.habits")}</h3>
          <p>{words.habits}</p>
        </>
      ) : locked}
      <h3>{t("field.weakness")}</h3>
      {c.full ? (
        <>
          <p>{words.weakness}</p>
          <p className="fb-bonus">{t("field.bonus")}</p>
        </>
      ) : locked}
    </section>
  );
}

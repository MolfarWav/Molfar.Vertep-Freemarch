// The sections of the panel and the sheet: the place card (and its peek), the talk window, and the pages of the
// Journal's book (the events, the chronicle, the people the party has met).
import { useEffect, useRef, useState } from "react";
import { LotMarket, Stakes, SettlementPlate } from "@/ui/econ/Province";
import * as L from "@/shared/land.js";
import { enterTown, settlementKind } from "@/game/town";
import { enterDungeon } from "@/game/dungeon";
import { PARTY_TALK, askTogether, endTogether, giveGift, setPetName, flirtInfo, setFlirt, togetherInfo, bandName, camp, canTalk, closeTalk, eventLine, goToPlace, innHere, editMemory, loadMemory, lodge, mateByPerson, openPeople, openSheet, openTalk, personCard, personName, intentInfo, asksNow, setAsk, vowInfo, vowText, payVow, type TalkIntent, placeName, placeWords, select, sendTalk, setIntent, setSeek, linesLeft, talkDone, takeTalkJob, handInTalk, useGame } from "@/game/store";
import { hasOwnPicture, usePictures } from "@/game/pictures";
import { mateCard } from "@/game/party";
import { peopleOf } from "@/ui/faces";
import { currentLang, translate as t, refusal } from "@/lib/i18n";
import { PlaceIcon } from "@/lib/icons";
import { PartyTalk } from "@/ui/PartyTalk";
import { Figurine } from "@/ui/Figurine";
import { Avatar, Chip, TraitChips, roleIcon } from "@/ui/PersonBits";
import { GameFact } from "@/ui/GameFact";
import { PlateButton } from "@/ui/PlateButton";
import { Costs } from "@/ui/Price";
import { TripCosts, useTrip } from "@/ui/TripCosts";
import { Pages } from "@/ui/journal/Pages";
import { CATS, byDay, countCats, filterLog, lookOf, squash, type Cat } from "@/lib/journal";
import { Icon, type IconName } from "@/ui/icons";
import { Portrait } from "@/ui/talk/Portrait";
import { VibeBar } from "@/ui/talk/VibeBar";
import { setFor, useBoundFace, usePortraitStyle } from "@/ui/talk/art";

import { Trade } from "@/ui/talk/Trade";
import { FolkActions } from "@/ui/town/FolkActions";
import { helpFolk } from "@/game/folk";
import { questMode } from "@/game/quest";
import { Remembers } from "@/ui/talk/Remembers";
import { WorldBook } from "@/ui/journal/WorldBook";
import { PersonEntry, PersonFace, personTitle, seenKey } from "@/ui/book/FieldBook";
import { isUnseen, markSeen, personCards, personLevel, seenLevels } from "@/game/field-book";
import { Said } from "@/ui/Said";

const cheb = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
export const clockText = (tt: number) => {
  const c = L.clockOf(tt);
  return t("clock", { d: c.day, h: String(c.hour).padStart(2, "0"), m: String(c.minute).padStart(2, "0") });
};

// One person: used by the town's cards and by People, so the two cannot drift. `where` adds the place and always shows
// the traits (People lists people the party has met).
// `onEntry`: the button to what is written of them; `fresh`: something new is.
export function PersonRow({ n, where, focus, onEntry, fresh }: { n: any; where?: boolean; focus?: boolean; onEntry?: () => void; fresh?: boolean }) {
  const g = useGame();
  const near = canTalk(n.id);
  const lang = currentLang();
  const line = personCard(n.id);
  const name = personName(n.id);
  return (
    <li className={`km-person${focus ? " focus" : ""}`}>
      <Avatar person={n} name={name} people={peopleOf(g.st, n)} />
      <div className="km-who">
        <strong>{name}</strong>
        <div className="km-chips">
          <Chip tone="role" icon={roleIcon(n.role)}>{n.role === "townsfolk" ? L.folkTrade(n.folk.kind, lang) : L.roleName(n.role, lang)}</Chip>
          {where && <Chip tone="place" icon="map">{n.place ? placeName(n.place) : t("people.road")}</Chip>}
          {!n.met && <Chip tone="gold">{t("people.unmet")}</Chip>}
          {(where || line) && <TraitChips traits={n.traits} />}
        </div>
        {where && !near && (
          <div className="km-sub">
            {t("people.tooFar")} {n.place && <button className="link" onClick={() => select(n.place)}>{t("people.show")}</button>}
          </div>
        )}
      </div>
      <div className="km-rowbtns">
        <PlateButton icon="talk" label={t("people.talk")} disabled={!near} title={near ? "" : t("people.far")} onClick={() => openTalk(n.id)} />
        {n.met && <PlateButton icon="about" label={t("people.sheet")} onClick={() => openSheet(n.id)} />}
        {onEntry && <span className="pp-entry"><PlateButton icon="book" label={t("people.entry")} onClick={onEntry} />{fresh && <i className="fb-new">{t("field.new")}</i>}</span>}
      </div>
    </li>
  );
}

// What a settlement the party has been in offers a traveller, as chips: a bed and its price, the guild.
function PlaceHas({ place, here }: { place: any; here: boolean }) {
  const st = useGame().st;
  if (!settlementKind(place.kind) || !(here || (st.party.visited || []).includes(place.id))) return null; // the town a life begins in is not in `visited`
  const inn: number | null = L.innPrice(st, place);
  return (
    <Costs chips list={[
      inn != null && { icon: "moon", text: inn ? t("place.has.inn", { n: t("top.coins", { n: inn }) }) : t("place.has.innFree") },
      st.guild.place === place.id && { icon: "guild", text: t("place.has.guild") },
    ]} />
  );
}

export function PlaceCard() {
  const g = useGame();
  const st = g.st;
  const trip = useTrip(g.selected);
  const p = g.selected ? L.placeById(st, g.selected) : null;
  const [strangersOf, setStrangersOf] = useState<string | null>(null); // the place whose strangers were asked for
  if (!p) return <p className="km-empty">{t("place.none")}</p>;
  const lang = currentLang();
  const here = cheb(st.party.at, [p.x, p.y]) === 0;
  // a village or town is looked into from inside: its people, its inn and its guild are in the town view
  const settlement = settlementKind(p.kind);
  // the card names only people the party knows. A village or town is where strangers are met inside
  // it; any other place has no inside, so its strangers wait behind a button, offered only when they are in reach
  const residents = p.residents.map((id: string) => L.personById(st, id)).filter(Boolean);
  // townsfolk and fighters the party has talked to here are known too, though they are not the place's residents
  const metHere = [...(st.folk || []), ...(st.fighters || [])].filter((n: any) => n.met && n.place === p.id);
  const known = [...residents.filter((n: any) => n.met), ...metHere];
  const strangers = settlement ? [] : residents.filter((n: any) => !n.met && canTalk(n.id));
  const everyone = strangersOf === p.id ? [...known, ...strangers] : known;
  // one row of figurines; when more people are known, the last slot is a "more" tile that opens the page of people
  const SLOTS = 4;
  const shown = everyone.length > SLOTS ? everyone.slice(0, SLOTS - 1) : everyone;
  const hidden = everyone.length - shown.length;
  const inn = innHere();
  return (
    <div className="km-card pl">
      <div className="km-cardhead">
        <PlaceIcon kind={p.kind} id={p.id} className="km-cardicon" />
        <div>
          <h2 className="en-title"><span>{placeName(p.id)}</span></h2>
          <div className="km-sub">{L.kindName(p.kind, lang)}{here ? ` · ${t("place.youAreHere")}` : ""}{p.trouble > st.clock.t ? ` · ${t("place.trouble")}` : ""}</div>
        </div>
      </div>
      <section className="en-words"><p>{placeWords(p.id)}</p></section>
      {!here && !st.escort && <TripCosts trip={trip} chips />}
      <PlaceHas place={p} here={!!here} />
      <SettlementPlate placeId={p.id} />
      {here && !settlement && <LotMarket placeId={p.id} />}
      {here && !settlement && <Stakes placeId={p.id} />}
      {p.kind === "dungeon" && <p className="km-note">{t("place.dungeonNote")}</p>}
      <div className="km-actions">
        {!here && <PlateButton icon="next" label={t("place.goHere")} cta disabled={!trip && !st.escort} onClick={() => goToPlace(p.id)} />}
        {here && settlement && <PlateButton icon="gate" label={t("town.enter")} cta disabled={!!st.pause || st.party.path.length > 0} onClick={() => enterTown(p)} />}
        {here && p.kind === "dungeon" && !p.cleared && <PlateButton icon="gate" label={t("dg.enter")} cta disabled={!!st.pause || st.party.path.length > 0 || st.party.hp <= 0} onClick={() => enterDungeon(p)} />}
      </div>
      {here && !settlement && !st.party.rest && !st.pause && (
        <div className="km-actions">
          {inn && inn.place === p.id && <PlateButton icon="coin" label={p.kind === "castle" ? t("rest.castle") : inn.cost ? t("rest.lodge", { n: inn.cost }) : t("rest.lodgeFree")} disabled={st.party.purse < inn.cost} onClick={lodge} />}
          <PlateButton icon="camp" label={t("rest.camp")} onClick={camp} />
        </div>
      )}
      {here && !settlement && !st.party.rest && !st.pause && (
        <>
          {inn && inn.place === p.id && (
            <GameFact
              icon="moon"
              title={t("rest.lodgeHint")}
              facts={[{ icon: "heart", text: t("fact.full") }, { icon: "moon", text: t("fact.safe") }]}
              line={p.kind === "castle" ? t("rest.castleHint") : inn.cost ? undefined : t("rest.lodgeFreeHint")}
              warn={p.kind !== "castle" && st.party.purse < inn.cost ? t("rest.err.no_coins") : undefined}
            />
          )}
          <GameFact icon="camp" line={t("rest.campHint")} />
        </>
      )}
      {everyone.length > 0 && (
        <section className="pl-folk">
          <h3>{t("place.known")}<button type="button" className="link" onClick={() => openPeople()}>{t("place.all")}</button></h3>
          {/* only their figurines and names; a tap opens the Journal's page of people, this one first. A stranger, shown
              because they are in reach, is spoken to straight away */}
          <ul>
            {shown.map((n: any) => (
              <li key={n.id}>
                <button type="button" onClick={() => (n.met ? openPeople(n.id) : openTalk(n.id))} title={L.roleName(n.role, lang)}>
                  <Figurine person={n} name={personName(n.id)} people={peopleOf(st, n)} height={64} />
                  <span>{personName(n.id)}</span>
                </button>
              </li>
            ))}
            {hidden > 0 && (
              <li key="more">
                <button type="button" className="more" onClick={() => openPeople()} title={t("place.all")}>
                  <span className="dots" aria-hidden="true"><i /><i /><i /></span>
                  <span>{t("place.more")} ({hidden})</span>
                </button>
              </li>
            )}
          </ul>
        </section>
      )}
      {strangers.length > 0 && strangersOf !== p.id && (
        <div className="km-actions"><PlateButton icon="people" label={t("place.strangers", { n: strangers.length })} onClick={() => setStrangersOf(p.id)} /></div>
      )}
    </div>
  );
}

// The people the party has met (a person appears once met, not because their place was found). The one tapped on a
// place's card (`g.focus`) comes first.
// Who to show: the kinds, one place, and a search of names, trades, places and traits.
const PEOPLE_KINDS = ["all", "near", "fighters", "locals", "notables"] as const;
type PeopleKind = (typeof PEOPLE_KINDS)[number];
const KIND_ICON: Record<PeopleKind, IconName> = { all: "people", near: "talk", fighters: "fight", locals: "map", notables: "guild" };
const ofKind = (p: any, k: PeopleKind): boolean =>
  k === "all" ? true : k === "near" ? canTalk(p.id) : k === "fighters" ? p.role === "fighter" : k === "locals" ? p.role === "townsfolk" : p.role !== "fighter" && p.role !== "townsfolk";
export function PeopleTab({ paged }: { paged: boolean }) {
  const g = useGame();
  const [kind, setKind] = useState<PeopleKind>("all");
  const [place, setPlace] = useState("");
  const [query, setQuery] = useState("");
  // what is written of each person (the field book's entries): marked seen once this page has been open
  const [open, setOpen] = useState<string | null>(null);
  const cards = personCards(g.st);
  const key = seenKey(g.st);
  const [seen] = useState(() => seenLevels(key));
  const levels = cards.map((c) => `${c.key}=${c.level}`).join(",");
  useEffect(() => markSeen(key, cards.map((c) => ({ key: c.key, level: c.level }))), [key, levels]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void loadMemory(); }, []);
  useEffect(() => setOpen(null), [g.focus]); // sent to a person: the list with them first, not another one's entry
  // the townsfolk and fighters the party has talked to are people too; those walking with it are in the party's block
  const others = [...(g.st.folk || []), ...(g.st.fighters || [])].filter((p: any) => p.met && p.place);
  const rank = (p: any) => (p.id === g.focus ? 2 : Number(canTalk(p.id)));
  const met = g.st.people.filter((p: any) => p.met).concat(others).sort((a: any, b: any) => rank(b) - rank(a) || personName(a.id).localeCompare(personName(b.id)));
  const lang = currentLang();
  const words = (p: any) => [personName(p.id), p.role === "townsfolk" ? L.folkTrade(p.folk.kind, lang) : L.roleName(p.role, lang), p.place ? placeName(p.place) : t("people.road"), ...(p.traits || []).map((x: string) => L.traitName(x, lang))].join(" ").toLowerCase();
  const places: string[] = [...new Set<string>(met.map((p: any) => p.place).filter(Boolean))].sort((a, b) => placeName(a).localeCompare(placeName(b)));
  const at = places.includes(place) ? place : "";
  const q = query.trim().toLowerCase();
  // a person the page was sent to stays in sight whatever is filtered
  const shown = met.filter((p: any) => p.id === g.focus || (ofKind(p, kind) && (!at || p.place === at) && (!q || words(p).includes(q))));
  // those with an entry who are not on the list: walking with the party, left behind a border, or only heard of
  const listed = new Set(met.map((p: any) => p.id));
  const rest = kind === "all" && !at ? cards.filter((c) => !listed.has(c.id) && (!q || personTitle(c).toLowerCase().includes(q))) : [];
  const entry = open ? cards.find((c) => c.id === open) : undefined;
  const fresh = (c: { key: string; level: number } | undefined): boolean => !!c && isUnseen(seen, c.key, c.level);
  const cardOf = (id: string) => cards.find((c) => c.id === id);
  if (entry) return <Pages key={`entry:${entry.id}`} paged={paged}><PersonEntry card={entry} onBack={() => setOpen(null)} /></Pages>;
  const bar = met.length === 0 ? undefined : (
    <div className="pp-bar">
      <div className="jr-filters" role="group" aria-label={t("people.filter")}>
        {PEOPLE_KINDS.map((k) => {
          const n = met.filter((p: any) => ofKind(p, k)).length;
          if (!n && kind !== k) return null;
          return (
            <button key={k} type="button" className={`jr-chip${kind === k ? " on" : ""}`} data-kind={k} title={t(`people.f.${k}`)} aria-pressed={kind === k} onClick={() => setKind(k)}>
              <Icon name={KIND_ICON[k]} size={16} line /><span>{t(`people.f.${k}`)}</span><b>{n}</b>
            </button>
          );
        })}
      </div>
      <div className="pp-find">
        <input className="pp-search" type="search" value={query} placeholder={t("people.search")} aria-label={t("people.search")} onChange={(e) => setQuery(e.target.value)} />
        <select className="pp-place" value={at} aria-label={t("people.where")} onChange={(e) => setPlace(e.target.value)}>
          <option value="">{t("people.anywhere")}</option>
          {places.map((id) => <option key={id} value={id}>{placeName(id)}</option>)}
        </select>
      </div>
    </div>
  );
  return (
    <Pages paged={paged} bar={bar} reset={`${kind}|${at}|${q}`}>
      {met.length + rest.length === 0 && !q ? <p className="km-empty">{t("people.empty")}</p> : shown.length + rest.length === 0 ? <p className="km-note">{t("people.none")}</p> : (
        <ul className="km-people">{shown.map((n: any) => <PersonRow key={n.id} n={n} where focus={n.id === g.focus} onEntry={cardOf(n.id) && (() => setOpen(n.id))} fresh={fresh(cardOf(n.id))} />)}</ul>
      )}
      {rest.length > 0 && (
        <section className="fb pp-rest">
          <h3>{t("people.rest")}</h3>
          <div className="fb-grid">
            {rest.map((c) => (
              <button key={c.id} type="button" className={`fb-card lv${Math.max(0, c.level)}${c.away ? " away" : ""}`} onClick={() => setOpen(c.id)}>
                <PersonFace card={c} />
                <b>{personTitle(c)}</b>
                <span className="km-sub">{c.mate ? t("field.p.mate") : t(`field.p.level.${personLevel(c.level)}`)}</span>
                {fresh(c) && <i className="fb-new">{t("field.new")}</i>}
              </button>
            ))}
          </div>
        </section>
      )}
      {g.wordsPending && <p className="km-note">{t("top.words")}</p>}
    </Pages>
  );
}

// The phone sheet's peek: the selected place's name and the Go button, one row.
export function PlacePeek({ onOpen }: { onOpen: () => void }) {
  const g = useGame();
  const p = g.selected ? L.placeById(g.st, g.selected) : null;
  const trip = useTrip(g.selected);
  if (!p) return null;
  const here = cheb(g.st.party.at, [p.x, p.y]) === 0;
  return (
    <div className="km-peek">
      <button className="km-peekmain" onClick={onOpen} aria-label={t("sheet.open")}>
        <PlaceIcon kind={p.kind} id={p.id} className="km-cardicon" />
        <span>
          <strong>{placeName(p.id)}</strong>
          <span className="km-sub km-block">{L.kindName(p.kind, currentLang())}</span>
          {!here && !g.st.escort && <TripCosts trip={trip} />}
        </span>
      </button>
      {!here && <button className="btn cta" disabled={!trip && !g.st.escort} onClick={() => goToPlace(p.id)}>{t("place.goHere")}</button>}
      {here && settlementKind(p.kind) && <button className="btn cta" disabled={!!g.st.pause || g.st.party.path.length > 0} onClick={() => enterTown(p)}>{t("town.enter")}</button>}
      {here && p.kind === "dungeon" && !p.cleared && <button className="btn cta" disabled={!!g.st.pause || g.st.party.path.length > 0} onClick={() => enterDungeon(p)}>{t("dg.enter")}</button>}
    </div>
  );
}

// The first things to ask, before the model has offered its own: what suits the person (nobody asks a bandit for work).
const openers = (role: string): [string, "talk.askWork" | "talk.askRoad" | "talk.askWant" | "talk.askToll" | "talk.askGround" | "talk.askMe"][] =>
  role === "bandit" ? [["want", "talk.askWant"], ["toll", "talk.askToll"], ["road", "talk.askGround"]] : [["work", "talk.askWork"], ["road", "talk.askRoad"], ["me", "talk.askMe"]];
type TalkTab = "talk" | "trade" | "about" | "deeds";
const TAB_ICON = { talk: "talk", trade: "coin", about: "about", deeds: "help" } as const;

// The social checks (threats and lies, passes B13 and B49): one is armed before the line is sent, with the
// chance of a yes; code rolls on send. One row of three under the line to send, lit while armed; the armed one says below
// what it risks and what weighs in the odds. One try a person a day, whichever it is, so one reason covers the row.
const INTENTS: TalkIntent[] = ["persuade", "intimidate", "deceive"];
function IntentRow({ armed, ask, busy }: { armed?: TalkIntent; ask?: string; busy: boolean }) {
  const wants = asksNow();
  const all = INTENTS.map((k) => ({ k, ...intentInfo(k) })).filter((x) => x.block !== "minor"); // a child is never threatened: no button
  const block = all[0]?.block;
  const on = all.find((x) => x.k === armed);
  return (
    <div className="tk-intents">
      <div className="tk-intent-row" role="group" aria-label={t("talk.intents")}>
        {all.map((x) => (
          <button key={x.k} type="button" className={`tk-toggle${armed === x.k ? " on" : ""}${x.block ? " off" : ""}`} aria-pressed={armed === x.k} title={t(`talk.${x.k}Hint` as "talk.persuadeHint")} disabled={busy || !!x.block} onClick={() => setIntent(armed === x.k ? undefined : x.k)}>
            <span className="tk-toggle-name">{t(`talk.${x.k}` as "talk.persuade")}</span>
            {!x.block && <span className="tk-toggle-note">{t("talk.intentOdds", { n: x.tenths })}</span>}
          </button>
        ))}
      </div>
      {block && <p className="tk-intent-note">{refusal("talk.persuade.err", block)}</p>}
      {on && wants.length > 0 && (
        <div className="tk-asks" role="group" aria-label={t("talk.asks")}>
          <button type="button" className={`tk-ask${ask ? "" : " on"}`} aria-pressed={!ask} disabled={busy} onClick={() => setAsk(undefined)}>{t("talk.ask.none")}</button>
          {wants.map((x) => (
            <button key={x.k} type="button" className={`tk-ask${ask === x.k ? " on" : ""}`} aria-pressed={ask === x.k} disabled={busy} onClick={() => setAsk(ask === x.k ? undefined : x.k)}>
              {t(`talk.ask.${x.k}` as "talk.ask.item", { n: x.n || 0, what: x.base ? L.itemName(x.base, currentLang()).toLowerCase() : "" })}
            </button>
          ))}
        </div>
      )}
      {on && (
        <p className="tk-intent-note">
          {t(`talk.${on.k}Hint` as "talk.persuadeHint")}
          {on.parts.length > 0 && <> <span className="tk-intent-parts">{on.parts.map((x) => `${t(`talk.part.${x.k === "skill" ? on.k : x.k}` as "talk.part.vibe")} ${x.n > 0 ? "+" : "−"}${Math.abs(x.n)}`).join(" · ")}</span></>}
        </p>
      )}
    </div>
  );
}

// What the hero promised this person (pass A4): said in the talk, with a button when it can be handed over here.
function VowRow({ id, busy }: { id: string; busy: boolean }) {
  const g = useGame();
  const x = vowInfo(id);
  if (!x) return null;
  const left = t("vow.left", { n: Math.max(1, Math.ceil((x.v.due - g.st.clock.t) / 1440)) });
  if (x.v.k === "back") return <p className="tk-vow">{t("vow.owe", { what: vowText(x.v) })} · {left}</p>;
  return (
    <button className="btn tk-help" disabled={busy || !!x.block} title={x.block ? refusal("vow.err", x.block) : undefined} onClick={() => payVow(id)}>
      <Icon name={x.v.k === "pay" ? "coin" : "bag"} size={18} line />
      <span>{t("vow.give", { what: vowText(x.v) })} · {x.block ? refusal("vow.err", x.block) : left}</span>
    </button>
  );
}
// Flirt: a toggle like persuade, armed before the line; code rolls on send and the person may turn it
// aside. Shown for anyone, a companion and a traveller on the road too.
function FlirtToggle({ armed, busy }: { armed: boolean; busy: boolean }) {
  const { block, tenths } = flirtInfo();
  if (block === "minor") return null; // a child is never flirted with: no button at all
  const why = block === "today" ? t("talk.flirtToday") : block ? refusal("talk.persuade.err", block) : t("talk.flirtHint");
  return (
    <button type="button" className={`tk-toggle${armed ? " on" : ""}${block ? " off" : ""}`} aria-pressed={armed} title={why} disabled={busy || !!block} onClick={() => setFlirt(!armed)}>
      <span className="tk-toggle-dot" aria-hidden="true" />
      <span className="tk-toggle-name">{t("talk.flirt")}</span>
      <span className="tk-toggle-note">{block ? why : t("talk.persuadeOdds", { n: tenths })}</span>
    </button>
  );
}
// Lovers: asked when the two are drawn to each other; ended by the hero, which hurts.
function HeartRow({ id }: { id: string }) {
  const { block, tenths, lover } = togetherInfo(id);
  if (lover) return (
    <><dt>{t("heart.title")}</dt><dd>{t("heart.lovers")} <button className="btn" onClick={() => { if (window.confirm(t("heart.endAsk"))) endTogether(id); }}>{t("heart.end")}</button></dd></>
  );
  if (block === "not_ready" || block === "no_one" || block === "dead" || block === "minor") return null;
  return (
    <><dt>{t("heart.title")}</dt><dd><button className="btn" disabled={!!block} title={block ? refusal("heart.err", block) : t("heart.askHint")} onClick={() => askTogether(id)}>{t("heart.ask")}</button> <span className="km-note">{block ? refusal("heart.err", block) : t("talk.persuadeOdds", { n: tenths })}</span></dd></>
  );
}

// A gift from the bag: the person's taste decides how it lands; the item is gone either way.
function GiftRow({ id }: { id: string }) {
  const g = useGame();
  const [pick, setPick] = useState("");
  const lang = currentLang();
  if (L.giftBlock(g.st, id)) return null;
  const bag = (g.st.party.kit?.bag || []).filter((i: any) => !i.quest);
  if (!bag.length) return null;
  const chosen = bag.find((i: any) => i.id === pick) ? pick : bag[0].id;
  return (
    <><dt>{t("heart.gift")}</dt><dd>
      <select value={chosen} onChange={(e) => setPick(e.target.value)}>
        {bag.map((i: any) => <option key={i.id} value={i.id}>{i.known ? L.itemTitle(i.base, i.q, lang, i.look) : L.itemName(i.base, lang)}</option>)}
      </select>{" "}
      <button className="btn" title={t("heart.giftHint")} onClick={() => giveGift(id, chosen)}>{t("heart.give")}</button>
    </dd></>
  );
}
// Pet names: what they call the hero (picked by them once) and what the hero calls them (typed here).
function PetRow({ id }: { id: string }) {
  const g = useGame();
  const p = L.personById(g.st, id);
  const [word, setWord] = useState(p?.pet?.they || "");
  if (!p || !L.petOk(p)) return null;
  return (
    <><dt>{t("heart.pet")}</dt><dd>
      {p.pet?.me ? <span className="km-note">{t("heart.petMe", { word: p.pet.me })} </span> : null}
      <input value={word} maxLength={24} placeholder={t("heart.petHint")} onChange={(e) => setWord(e.target.value)} />{" "}
      <button className="btn" onClick={() => setPetName(id, word)}>{t("heart.petSet")}</button>
    </dd></>
  );
}

// "Any trouble?": off, a talk is just a talk; on, the person leads to their trouble. The note says what still stands
// between the player and an errand, so nobody has to guess the right question.
function SeekToggle({ on, busy, note }: { on: boolean; busy: boolean; note: string }) {
  return (
    <button type="button" className={`tk-toggle${on ? " on" : ""}`} aria-pressed={on} title={t("talk.seekHint")} disabled={busy} onClick={() => setSeek(!on)}>
      <span className="tk-toggle-dot" aria-hidden="true" />
      <span className="tk-toggle-name">{t("talk.seek")}</span>
      <span className="tk-toggle-note">{note}</span>
    </button>
  );
}

// The talk window: the person's picture beside the talk (a centered window on a wide screen, the whole screen on a
// phone, a banner on top in an encounter on a phone), and the talk, who they are and what may be done for them in tabs.
export function TalkView({ inEncounter = false, onBack }: { inEncounter?: boolean; onBack?: () => void }) {
  const g = useGame();
  const tk = g.talk;
  const [text, setText] = useState("");
  // the topic of the chip that filled the box: it carries code (a found place, the guild's facts, a bandit's toll), so it
  // goes out with the line the player sends, edited or not; typing it away drops it
  const [chip, setChip] = useState("");
  const [tab, setTab] = useState<TalkTab>("talk");
  const [held, setHeld] = useState(false);
  const pictures = usePictures();
  usePortraitStyle(); // a new finish in Settings redraws the face
  useBoundFace(g.st, tk?.person, (x) => peopleOf(g.st, x), (id) => personName(id)); // the face of a person is chosen at the first talk and kept
  const end = useRef<HTMLDivElement>(null);
  const person = tk?.person;
  // a new person opens on the talk
  useEffect(() => (setTab("talk"), setHeld(false)), [person]);
  useEffect(() => {
    if (tab === "talk") end.current?.scrollIntoView({ block: "end" });
  }, [tk?.lines.length, tk?.busy, tab]);
  if (!tk) return <p className="km-empty">{t("talk.none")}</p>;
  if (tk.person === PARTY_TALK) return <PartyTalk />;
  const p = L.personById(g.st, tk.person);
  const lang = currentLang();
  // one of the party talks here as anyone does, with the card, the face and the openers of a companion
  const mate = mateByPerson(tk.person);
  const card = mate ? mateCard(mate.who) : personCard(tk.person);
  const done = talkDone(tk);
  const left = linesLeft(tk);
  const submit = (topic: string, said: string) => {
    if (!said.trim()) return;
    // asking for work by its own chip is looking for work: the toggle goes on with it
    if (topic === "work" && L.givesJobs(p)) setSeek(true);
    setText("");
    setChip("");
    setTab("talk");
    void sendTalk(said, topic);
  };
  const bandLead = p.id === g.st.band.leader;
  const folk = p.role === "townsfolk";
  const role = mate ? t("talk.mateRole", { type: t(`battle.type.${mate.type}` as "battle.type.arch") }) : folk ? L.folkTrade(p.folk.kind, lang) : L.roleName(p.role, lang);
  const trades = !mate && L.hasShop(p) && !inEncounter;
  // Their trouble as a quest of code's blocks is the old way only: with quests designed by a model (the
  // default) the trouble comes to the player as the errand the person asks for in a long, warm talk, and no button offers
  // it. In the old way the button waits for the same long, warm talk as an errand; before, the greeting alone opened it
  // ("a quest from the first word").
  const help = folk && !inEncounter && !!tk.seek && questMode() === "assembled" && L.talkRipe(tk.vibe || 0, tk.exchanges) && !L.helpBlock(g.st, p.id);
  const tabs: TalkTab[] = folk && !mate && !inEncounter ? ["talk", ...(trades ? (["trade"] as TalkTab[]) : []), "about", "deeds"] : ["talk", "about"];
  const seekNote = (): string => {
    if (!tk.seek) return t("talk.seek.off");
    if (tk.job || tk.offered || help) return t("talk.seek.asked");
    const block = L.jobBlock(g.st, p.id);
    if (block === "open") return t("talk.seek.open");
    if (block === "later") return t("talk.seek.later");
    if (block === "trust") return t("talk.seek.trust");
    if (!L.talkRipe(tk.vibe || 0, tk.exchanges)) return t("talk.seek.warm");
    return L.jobPlaces(g.st, p.id).length ? t("talk.seek.ready") : t("talk.seek.nowhere");
  };
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = tabs[(i + d + tabs.length) % tabs.length];
    setTab(next);
    document.getElementById(`tk-tab-${next}`)?.focus();
  };
  return (
    <div className={`tk${inEncounter ? " tk-enc" : ""}`}>
      <div className="tk-side">
        {/* the talk's mood: the bar over the portrait, moved after each answer */}
        <VibeBar vibe={tk.vibe || 0} />
        <Portrait set={setFor({ ...p, name: personName(p.id) }, peopleOf(g.st, p))} picture={mate && hasOwnPicture(mate.who) ? pictures[mate.who] : undefined} name={personName(p.id)} mood={tk.mood || "warm"} />
      </div>
      <div className="tk-main">
        <header className="tk-head">
          <div className="tk-title">
            <h2 className="tk-name"><span>{personName(p.id)}</span></h2>
            <span className="tk-role">{role}{bandLead ? ` · ${bandName()}` : ""}</span>
          </div>
          {inEncounter ? (
            <button className="btn tk-leave" onClick={onBack}>{t("talk.back")}</button>
          ) : (
            <button className="tk-x" onClick={closeTalk} aria-label={t("talk.leave")} title={t("talk.leave")}><Icon name="close" size={18} line /></button>
          )}
        </header>
        <div className="tk-tabs" role="tablist" aria-label={t("talk.tabs")}>
          {tabs.map((k, i) => (
            <button key={k} id={`tk-tab-${k}`} role="tab" aria-selected={tab === k} aria-controls="tk-panel" tabIndex={tab === k ? 0 : -1} className={`tk-tab${tab === k ? " on" : ""}`} data-tab={k} onClick={() => setTab(k)} onKeyDown={(e) => move(e, i)}>
              <Icon name={TAB_ICON[k]} size={18} line />
              <span>{t(`talk.tab.${k}`)}</span>
            </button>
          ))}
        </div>
        <div className="tk-panel" id="tk-panel" role="tabpanel" aria-labelledby={`tk-tab-${tab}`}>
          {tab === "talk" && (
            <div className="km-lines" role="log" aria-live="polite">
              {tk.lines.map((l, i) => (
                <div key={i} className={`km-line ${l.who}`}><Said text={l.text} /></div>
              ))}
              {tk.busy && <div className="km-line them km-dots" aria-label={t("talk.thinking")}><span /><span /><span /></div>}
              {help && (
                <button className="btn tk-help" disabled={tk.busy} onClick={() => helpFolk(p.id)}>
                  <Icon name="help" size={18} line />
                  <span>{t("talk.help", { what: p.folk.premise?.title || t(`quest.title.${p.folk.trouble}` as "quest.title.strays") })}</span>
                </button>
              )}
              {/* a layered errand brought back: the hand-in is one press, not a line to guess */}
              {!tk.busy && L.handInOffer(g.st, p.id) && (
                <button className="btn tk-help" onClick={handInTalk}>
                  <Icon name="coin" size={18} line />
                  <span>{t("talk.handIn", { what: g.st.job.title })}</span>
                </button>
              )}
              {!inEncounter && !mate && <VowRow id={p.id} busy={tk.busy} />}
              {tk.job && !tk.busy && !L.jobBlock(g.st, p.id) && (
                <button className="btn tk-help" onClick={takeTalkJob}>
                  <Icon name="help" size={18} line />
                  <span>{t("talk.job", { what: tk.job.title })}</span>
                </button>
              )}
              <div ref={end} />
            </div>
          )}
          {tab === "trade" && trades && <Trade id={p.id} say={tk.say} />}
          {tab === "about" && (
            <dl className="tk-about">
              <dt>{t("talk.about.role")}</dt>
              <dd>{role}{bandLead ? ` · ${t("talk.about.band")}: ${bandName()}` : ""}</dd>
              <dt>{t("talk.about.traits")}</dt>
              <dd>{p.traits.map((x: string) => L.traitName(x, lang)).join(", ")}</dd>
              <dt>{t("talk.about.standing")}</dt>
              <dd>{L.tierName(L.standingOf(p.bond).tier, lang)}{folk && p.folk.helps > 0 ? `. ${t("folk.helps", { n: p.folk.helps })}` : ""}</dd>
              {card && <><dt>{t("talk.about.manner")}</dt><dd className="km-cardline">{card.manner}</dd></>}
              <HeartRow id={p.id} />
              <GiftRow id={p.id} />
              {g.st.words?.[p.id]?.q && <><dt>{t("vow.words")}</dt><dd className="km-cardline">«{g.st.words[p.id].q}»</dd></>}
              <PetRow id={p.id} />
              <dt />
              <dd><button className="btn" onClick={() => setHeld(true)}>{t("talk.remembers")}</button></dd>
            </dl>
          )}
          {tab === "deeds" && <FolkActions p={p} />}
          {held && <Remembers id={p.id} name={personName(p.id)} onClose={() => setHeld(false)} />}
        </div>
        {tab === "talk" && (done ? (
          <p className="km-note">{tk.ended ? t("talk.ended") : left != null ? t(mate ? "talk.busyMate" : "talk.busyToday", { who: personName(p.id) }) : t("talk.done")}</p>
        ) : (
          <div className="tk-foot">
            {left != null && left <= L.RULES.patience.low && <p className="km-note">{t("talk.hurry", { who: personName(p.id) })}</p>}
            <div className="km-chips">
              {/* the two topics carry code (a found place, guild facts); after them, the model's choices for this moment */}
              {tk.options && tk.options.length ? tk.options.map((o) => (
                <button key={o} className="btn" disabled={tk.busy} onClick={() => { setText(o); setChip(""); }}>{o}</button>
              )) : mate ? (
                [t("party.askPlan"), t("party.askHow"), t("party.askStory")].map((o) => (
                  <button key={o} className="btn" disabled={tk.busy} onClick={() => { setText(o); setChip(""); }}>{o}</button>
                ))
              ) : (
                openers(p.role).map(([topic, key]) => (
                  <button key={topic} className="btn" disabled={tk.busy} onClick={() => { setText(t(key)); setChip(topic); }}>{t(key)}</button>
                ))
              )}
            </div>
            <form className="km-say" onSubmit={(e) => { e.preventDefault(); submit(chip, text); }}>
              <textarea
                value={text}
                onChange={(e) => { setText(e.target.value); if (!e.target.value) setChip(""); }}
                maxLength={300}
                placeholder={t("talk.placeholder")}
                aria-label={t("talk.placeholder")}
                disabled={tk.busy}
                rows={1}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(chip, text); } }}
              />
              <button className="btn cta" disabled={tk.busy || !text.trim()} type="submit" aria-label={t("talk.send")}><Icon name="send" size={18} line /><span>{t("talk.send")}</span></button>
            </form>
            {!inEncounter && !mate && <IntentRow armed={tk.intent} ask={tk.ask} busy={tk.busy} />}
            <div className="tk-toggles">
              <FlirtToggle armed={!!tk.flirt} busy={tk.busy} />
              {!inEncounter && !mate && L.givesJobs(p) && <SeekToggle on={!!tk.seek} busy={tk.busy} note={seekNote()} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// The jobs taken, wherever the party is: the board itself stands in the guild hall of its town.
// The party's chronicle (the design notes): the memory plugin's weekly stories, newest first, and the notes the
// leader knows. A chapter written before the weeks (one a day) shows its day. Read when the Journal opens; the store reads it again after a new chapter.
const CHAPTERS_SHOWN = 4;
const chapterWhen = (c: { week?: number; day: number; last?: number }) =>
  !c.week ? t("memory.day", { n: c.day }) : c.last && c.last !== c.day ? t("memory.week", { n: c.week, a: c.day, b: c.last }) : t("memory.weekDay", { n: c.week, a: c.day });
// Chapters written before townsfolk had names in the chronicle hold their ids ("t2"): the page shows the names.
const named = (st: any, s: string) => s.replace(/(?<![\p{L}\p{N}])[tfn]\d+(?![\p{L}\p{N}])/gu, (id) => (L.personById(st, id) ? personName(id) : id));
function Chronicle() {
  const g = useGame();
  const [all, setAll] = useState(false);
  const [book, setBook] = useState(false);
  useEffect(() => void loadMemory(), []);
  const m = g.memory;
  if (!m) return null;
  const chapters = all ? m.chapters : m.chapters.slice(0, CHAPTERS_SHOWN);
  return (
    <section className="km-chronicle" aria-label={t("memory.title")}>
      <h3>{t("memory.title")}</h3>
      {!m.chapters.length ? <p className="km-empty">{t("memory.empty")}</p> : (
        <ol className="km-chapters">
          {chapters.map((c) => (
            <li key={c.id}>
              <span className="km-sub">{chapterWhen(c)}{c.label ? ` · ${c.label}` : ""}</span>
              <span className="km-story">{named(g.st, c.text)}</span>
            </li>
          ))}
        </ol>
      )}
      {m.chapters.length > CHAPTERS_SHOWN && <button className="link" onClick={() => setAll(!all)}>{t(all ? "memory.less" : "memory.more")}</button>}
      <button className="link" onClick={() => setBook(true)}>{t("book.open")}</button>
      {book && <WorldBook onClose={() => setBook(false)} />}
      {m.notes.length > 0 && (
        <>
          <h3>{t("memory.notes")}</h3>
          <ul className="km-notes">
            {m.notes.slice(0, 10).map((n) => (
              <li key={n.id} className={n.kind === "promise" ? "km-promise" : undefined}>
                {n.pinned && <span className="km-sub">{t("held.pinned")} · </span>}
                {named(g.st, n.text)}{" "}
                <button type="button" className="link" onClick={() => editMemory({ note: n.id, op: n.pinned ? "unpin" : "pin" }).catch(() => undefined)}>{t(n.pinned ? "held.unpin" : "held.pin")}</button>
                <button type="button" className="link" onClick={() => editMemory({ note: n.id, op: "retire" }).catch(() => undefined)}>{t("held.forget")}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// The Journal, on a scroll: the jobs taken and the chronicle at the top, then the events by day, each with an icon of its
// kind. The filter chips (several at once; none on is All) keep to the events; the jobs and the chronicle show with All.
const CAT_ICON: Record<Cat, IconName> = { travel: "map", fights: "fight", jobs: "guild", people: "party", growth: "win", goods: "bag" };
const LOG_SHOWN = 60;
const FILTER_KEY = "km.journal.filters";
const savedFilters = (): Set<Cat> => {
  try {
    const raw = JSON.parse(localStorage.getItem(FILTER_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((c: unknown): c is Cat => (CATS as readonly string[]).includes(c as string)) : []);
  } catch {
    return new Set();
  }
};
export function EventsTab({ paged }: { paged: boolean }) {
  const g = useGame();
  const [on, setOn] = useState<Set<Cat>>(savedFilters);
  const [more, setMore] = useState(false);
  // older saves still hold routine moves (gear, traps, loot); the Journal leaves them out
  const all: any[] = g.st.log.filter((e: any) => !L.QUIET_KINDS.includes(e.k)).reverse();
  const counts = countCats(all);
  const shown = filterLog(all, on);
  const list = more ? shown : shown.slice(0, LOG_SHOWN);
  const days = byDay(list, (e: any) => L.clockOf(e.t).day);
  const toggle = (c: Cat | null) => {
    const next = new Set(c ? on : []);
    if (c) next.has(c) ? next.delete(c) : next.add(c);
    setOn(next);
    setMore(false);
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify([...next]));
    } catch {
      // a private window keeps the choice for this visit only
    }
  };
  const filters = (
    <div className="jr-filters" role="group" aria-label={t("log.filter")}>
      <button className={`jr-chip${on.size === 0 ? " on" : ""}`} title={t("log.f.all")} aria-pressed={on.size === 0} onClick={() => toggle(null)}><Icon name="journal" size={16} line /><span>{t("log.f.all")}</span><b>{all.length}</b></button>
      {CATS.filter((c) => counts[c] > 0 || on.has(c)).map((c) => (
        <button key={c} className={`jr-chip${on.has(c) ? " on" : ""}`} data-cat={c} title={t(`log.f.${c}`)} aria-pressed={on.has(c)} onClick={() => toggle(c)}>
          <Icon name={CAT_ICON[c]} size={16} line /><span>{t(`log.f.${c}`)}</span><b>{counts[c]}</b>
        </button>
      ))}
    </div>
  );
  return (
    <Pages paged={paged} bar={filters}>
      {shown.length === 0 ? <p className="km-empty">{all.length === 0 ? t("log.empty") : t("log.emptyFilter")}</p> : (
        <>
          {days.map((d) => (
            <section key={d.day} className="jr-day">
              <h3>{t("log.day", { n: d.day })}</h3>
              <ul className="jr-log">
                {squash(d.items, eventLine).map(({ e, line, n }, i) => {
                  const look = lookOf(e.k);
                  return (
                    <li key={`${e.t}-${i}`} className={`jr-ev${look.big ? " big" : ""}`} data-cat={look.cat}>
                      <span className="jr-ico"><Icon name={look.icon} size={look.big ? 22 : 18} line /></span>
                      <span className="jr-text">
                        <span className="jr-line">{line}{n > 1 && <b className="jr-times"> ×{n}</b>}</span>
                        <span className="jr-time">{clockText(e.t)}</span>
                      </span>
                      {e.k === "found" && <button className="link" onClick={() => select(e.a)}>{t("log.show")}</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {!more && shown.length > LOG_SHOWN && <button className="link" onClick={() => setMore(true)}>{t("log.more", { n: shown.length - LOG_SHOWN })}</button>}
        </>
      )}
    </Pages>
  );
}

export function ChronicleTab({ paged }: { paged: boolean }) {
  return (
    <Pages paged={paged}>
      <Chronicle />
    </Pages>
  );
}

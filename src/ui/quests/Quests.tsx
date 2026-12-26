// The Quests page of the Journal's book: what the party has on its hands. Taken jobs with the days they have left, done ones waiting for the guild's pay (and the refused ones), the IOUs
// owed to the party, and the last finished matters from the chronicle of events. A road quest is played in its own pause
// and leaves only a line in the log, so it shows up under "Finished". The numbers are land's (`st.guild.board`, `st.debts`).
import { useState } from "react";
import * as L from "@/shared/land.js";
import { dropTalkJob, eventLine, partWithGuest, personName, placeName, select, setOutEscort, startTalkJob, useGame, vowText } from "@/game/store";
import { currentLang, translate as t, refusal } from "@/lib/i18n";
import { lookOf } from "@/lib/journal";
import { Icon, type IconName } from "@/ui/icons";
import { REFUSED_SEAL, SEALS } from "@/ui/guild/art";
import { clockText } from "@/ui/Panels";
import { LeaveEscort, escortTime } from "@/ui/Escort";
import { Pages } from "@/ui/journal/Pages";

const KIND_ICON: Record<string, IconName> = { carry: "send", scout: "aim", clear: "fight", remove: "fight", hunt: "fight", survey: "aim", delve: "fight", haul: "coin", tax: "coin", escort: "defend" };
const FINISHED_SHOWN = 8;
const days = (due: number, now: number) => Math.max(0, Math.ceil((due - now) / 1440));

/** One job on the scroll: its rank seal, what it asks, the days left and the pay; "Show" selects the place on the map. */
function Job({ c, world, now, state }: { c: any; world: any; now: number; state: "taken" | "report" | "refused" }) {
  const refused = state === "refused";
  const seal = refused ? REFUSED_SEAL : SEALS[c.rank || "F"];
  const left = days(c.due, now);
  // a caravan waits in the guild's town until the party says "Set out"
  const g = useGame();
  const go: any = state === "taken" && c.kind === "escort" ? L.escortOffer(g.st, g.grid, c.id) : null;
  const away = ["not_here", "escorting"].includes(go?.error);
  const sub =
    state === "taken"
      ? [...(away ? [t("escort.waits", { place: placeName(world.guild.place) })] : go && !go.error ? [t("escort.days", { n: go.days })] : []), t("guild.left", { n: left }), L.contractPayText(c, currentLang())]
      : [t(refused ? "quests.refused" : "quests.report"), L.contractPayText(c, currentLang())];
  return (
    <li className={`qs-job ${state}${state === "taken" && left <= 1 ? " late" : ""}`} data-kind={c.kind}>
      <span className="qs-seal">{seal ? <img src={seal} alt="" draggable={false} /> : <b>{c.rank || "F"}</b>}</span>
      <span className="qs-text">
        <span className="qs-line">{L.contractText(world, c, currentLang())}</span>
        <span className="qs-meta">
          <Icon name={KIND_ICON[c.kind] || "quill"} size={14} line />
          {sub.join(" · ")}
        </span>
        {go?.error && !away && <span className="qs-meta">{refusal("escort.err", go.error)}</span>}
      </span>
      {go && !away && <button className="btn qs-begin" disabled={!!go.error} title={go.error ? refusal("escort.err", go.error) : undefined} onClick={() => setOutEscort(c.id)}>{t("escort.setOut")}</button>}
      {state === "taken" && c.kind === "scout" && !L.placeById(world, c.target)?.found ? null : state === "taken" && !away ? (
        <button className="link qs-go" onClick={() => select(c.target)} title={t("log.show")} aria-label={`${t("log.show")}: ${placeName(c.target)}`}><Icon name="map" size={18} line /></button>
      ) : (
        <button className="link qs-go" onClick={() => select(world.guild.place)} title={t("quests.toGuild")} aria-label={`${t("quests.toGuild")}: ${placeName(world.guild.place)}`}><Icon name="gate" size={18} line /></button>
      )}
    </li>
  );
}

/** The errand asked for in a talk: who asked, where it waits, the days left and the pay; "Begin" when the party
 *  already stands in the village. */
function Errand({ j, st }: { j: any; st: any }) {
  const left = days(j.due, st.clock.t);
  const here = L.placeAtCell(st, st.party.at[0], st.party.at[1])?.id === j.place && !st.pause && !st.escort; // a caravan on its way does not wait for it
  // a layered job done goes back to the giver's own place to be handed in
  const gp: any = L.personById(st, j.giver);
  const back = j.stage === "back";
  const goTo = back ? (gp?.role === "townsfolk" ? gp?.folk?.home : gp?.place) || j.place : j.place;
  return (
    <li className={`qs-job taken${left <= 1 ? " late" : ""}`} data-kind="errand">
      <span className="qs-seal"><Icon name="help" size={26} line /></span>
      <span className="qs-text">
        <span className="qs-line">{back ? t("quests.errandBack", { title: j.title, who: personName(j.giver), place: placeName(goTo) }) : t("quests.errand", { title: j.title, who: personName(j.giver), place: placeName(j.place) })}</span>
        <span className="qs-meta">
          <Icon name="quill" size={14} line />
          {[t("guild.left", { n: left }), t("quests.errandPay", { n: j.reward })].join(" · ")}
        </span>
      </span>
      {here && !back && <button className="btn qs-begin" onClick={startTalkJob}>{t("quests.errandBegin")}</button>}
      <button className="link qs-go" onClick={() => select(goTo)} title={t("log.show")} aria-label={`${t("log.show")}: ${placeName(goTo)}`}><Icon name="map" size={18} line /></button>
      <button className="link qs-go" onClick={dropTalkJob} title={t("quests.errandDrop")} aria-label={t("quests.errandDrop")}><Icon name="close" size={18} line /></button>
    </li>
  );
}

/** Somebody the party sees to a place: who, where to, the days left and what they will pay. */
function Guest({ who, st }: { who: any; st: any }) {
  const left = days(who.due, st.clock.t);
  return (
    <li className={`qs-job taken${left <= 1 ? " late" : ""}`} data-kind="guest">
      <span className="qs-seal"><Icon name="join" size={26} line /></span>
      <span className="qs-text">
        <span className="qs-line">{t("quests.guest", { name: who.name, who: L.guestTitle(who, currentLang()), place: placeName(who.to) })}</span>
        <span className="qs-meta">
          <Icon name="quill" size={14} line />
          {[t("guild.left", { n: left }), t("quests.errandPay", { n: L.guestPay(who) }), ...(who.hurt ? [t("quests.guestHurt")] : [])].join(" · ")}
        </span>
      </span>
      <button className="link qs-go" onClick={() => select(who.to)} title={t("log.show")} aria-label={`${t("log.show")}: ${placeName(who.to)}`}><Icon name="map" size={18} line /></button>
      <button className="link qs-go" onClick={partWithGuest} title={t("quests.guestDrop")} aria-label={t("quests.guestDrop")}><Icon name="close" size={18} line /></button>
    </li>
  );
}

/** The caravan the party walks with, from the guild's board (`c`) or met on the road: where to, how long yet, the
 *  pay; to give it up asks twice. */
function Escorted({ e, c, st, grid }: { e: any; c: any; st: any; grid: any }) {
  return (
    <li className="qs-job taken qs-escort" data-kind="escort">
      <span className="qs-seal">{c && SEALS[c.rank] ? <img src={SEALS[c.rank]} alt="" draggable={false} /> : <Icon name="defend" size={26} line />}</span>
      <span className="qs-text">
        <span className="qs-line">{t("quests.escort", { place: placeName(e.to) })}</span>
        <span className="qs-meta">
          <Icon name="quill" size={14} line />
          {[t("quests.escortOn"), t("escort.left", { time: escortTime(st, grid) }), c ? L.contractPayText(c, currentLang()) : t("quests.errandPay", { n: e.reward })].join(" · ")}
        </span>
      </span>
      <button className="link qs-go" onClick={() => select(e.to)} title={t("log.show")} aria-label={`${t("log.show")}: ${placeName(e.to)}`}><Icon name="map" size={18} line /></button>
      <LeaveEscort />
    </li>
  );
}

export function QuestsTab({ paged }: { paged: boolean }) {
  const g = useGame();
  const st = g.st;
  const [more, setMore] = useState(false);
  const world = { ...st, places: st.places.map((p: any) => ({ ...p, name: placeName(p.id) })) };
  const board: any[] = st.guild?.board || [];
  const taken = board.filter((c) => c.taken && !c.done);
  const report = board.filter((c) => c.done && !c.refused);
  const refused = board.filter((c) => c.done && c.refused);
  const debts: any[] = (st.debts || []).filter((d: any) => !d.defaulted);
  const vows: any[] = st.vows || [];
  const finished = st.log.filter((e: any) => lookOf(e.k).cat === "jobs" && e.k !== "questoffer" && e.k !== "escortgo").slice().reverse();
  const shown = more ? finished : finished.slice(0, FINISHED_SHOWN);
  const errand = st.job || null;
  const guest = st.guest || null;
  // the caravan on its way has a row of its own, so its contract does not stand among the taken ones
  const escort = st.escort || null;
  const onRoad = escort?.contract ? board.find((c) => c.id === escort.contract) : null;
  const hand = taken.length > 0 || !!errand || !!guest || !!escort;
  const empty = !hand && !report.length && !refused.length && !debts.length && !vows.length && !finished.length;
  return (
    <Pages paged={paged}>
      {empty && <p className="km-empty">{t("quests.empty")}</p>}
      {(hand || !empty) && (
        <section className="qs-block">
          <h3>{t("quests.active")}<b>{taken.length}/{L.RULES.maxActive}</b></h3>
          {hand ? (
            <ul className="qs-list">
              {errand && <Errand j={errand} st={st} />}
              {guest && <Guest who={guest} st={st} />}
              {escort && <Escorted e={escort} c={onRoad} st={st} grid={g.grid} />}
              {taken.filter((c) => c !== onRoad).map((c) => <Job key={c.id} c={c} world={world} now={st.clock.t} state="taken" />)}
            </ul>
          ) : (
            <p className="qs-none">{t("quests.noneActive")}</p>
          )}
        </section>
      )}
      {(report.length > 0 || refused.length > 0) && (
        <section className="qs-block">
          <h3>{t("quests.waiting")}<b>{report.length + refused.length}</b></h3>
          <ul className="qs-list">
            {report.map((c) => <Job key={c.id} c={c} world={world} now={st.clock.t} state="report" />)}
            {refused.map((c) => <Job key={c.id} c={c} world={world} now={st.clock.t} state="refused" />)}
          </ul>
        </section>
      )}
      {vows.length > 0 && (
        <section className="qs-block">
          <h3>{t("vow.title")}<b>{vows.length}/{L.RULES.vow.max}</b></h3>
          <ul className="qs-list">
            {vows.map((v) => {
              const place = L.personById(st, v.who)?.place;
              return (
                <li key={v.who} className="qs-job debt">
                  <span className="qs-seal"><Icon name={v.k === "pay" ? "coin" : v.k === "bring" ? "bag" : "quill"} size={26} line /></span>
                  <span className="qs-text">
                    <span className="qs-line">{personName(v.who)}: {vowText(v)}</span>
                    <span className="qs-meta">{[t("vow.left", { n: Math.max(1, Math.ceil((v.due - st.clock.t) / 1440)) }), place ? placeName(place) : "", v.q ? `«${v.q}»` : ""].filter(Boolean).join(" · ")}</span>
                  </span>
                  {place && <button className="link qs-go" onClick={() => select(place)} title={t("log.show")} aria-label={`${t("log.show")}: ${placeName(place)}`}><Icon name="map" size={18} line /></button>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {debts.length > 0 && (
        <section className="qs-block">
          <h3>{t("quests.debts")}<b>{debts.length}</b></h3>
          <ul className="qs-list">
            {debts.map((d) => (
              <li key={d.id} className="qs-job debt">
                <span className="qs-seal"><Icon name="coin" size={26} line /></span>
                <span className="qs-text">
                  <span className="qs-line">{t("quests.owed", { n: d.amount, place: placeName(d.place) })}</span>
                  <span className="qs-meta">{d.due > st.clock.t ? t("quests.owedIn", { n: days(d.due, st.clock.t) }) : t("quests.owedNow")}</span>
                </span>
                <button className="link qs-go" onClick={() => select(d.place)} title={t("log.show")} aria-label={`${t("log.show")}: ${placeName(d.place)}`}><Icon name="map" size={18} line /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {finished.length > 0 && (
        <section className="qs-block">
          <h3>{t("quests.finished")}<b>{finished.length}</b></h3>
          <ul className="jr-log">
            {shown.map((e: any, i: number) => {
              const look = lookOf(e.k);
              return (
                <li key={`${e.t}-${i}`} className="jr-ev" data-cat={look.cat}>
                  <span className="jr-ico"><Icon name={look.icon} size={18} line /></span>
                  <span className="jr-text">
                    <span className="jr-line">{eventLine(e)}</span>
                    <span className="jr-time">{clockText(e.t)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {!more && finished.length > FINISHED_SHOWN && <button className="link" onClick={() => setMore(true)}>{t("log.more", { n: finished.length - FINISHED_SHOWN })}</button>}
        </section>
      )}
    </Pages>
  );
}

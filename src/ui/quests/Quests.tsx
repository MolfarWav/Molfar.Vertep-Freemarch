// The Quests page of the Journal's book: what the party has on its hands. Taken jobs with the days they have left, done ones waiting for the guild's pay (and the refused ones), the IOUs
// owed to the party, and the last finished matters from the chronicle of events. A road quest is played in its own pause
// and leaves only a line in the log, so it shows up under "Finished". The numbers are land's (`st.guild.board`, `st.debts`).
import { useState } from "react";
import * as L from "@/shared/land.js";
import { dropTalkJob, eventLine, personName, placeName, select, startTalkJob, useGame } from "@/game/store";
import { currentLang, translate as t } from "@/lib/i18n";
import { lookOf } from "@/lib/journal";
import { Icon, type IconName } from "@/ui/icons";
import { REFUSED_SEAL, SEALS } from "@/ui/guild/art";
import { clockText } from "@/ui/Panels";
import { Pages } from "@/ui/journal/Pages";

const KIND_ICON: Record<string, IconName> = { carry: "send", scout: "aim", clear: "fight", remove: "fight", hunt: "fight", survey: "aim", delve: "fight", haul: "coin", tax: "coin" };
const FINISHED_SHOWN = 8;
const days = (due: number, now: number) => Math.max(0, Math.ceil((due - now) / 1440));

/** One job on the scroll: its rank seal, what it asks, the days left and the pay; "Show" selects the place on the map. */
function Job({ c, world, now, state }: { c: any; world: any; now: number; state: "taken" | "report" | "refused" }) {
  const refused = state === "refused";
  const seal = refused ? REFUSED_SEAL : SEALS[c.rank || "F"];
  const left = days(c.due, now);
  const sub =
    state === "taken"
      ? [t("guild.left", { n: left }), L.contractPayText(c, currentLang())]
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
      </span>
      {state === "taken" && c.kind === "scout" && !L.placeById(world, c.target)?.found ? null : state === "taken" ? (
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
  const here = L.placeAtCell(st, st.party.at[0], st.party.at[1])?.id === j.place && !st.pause;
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
  const finished = st.log.filter((e: any) => lookOf(e.k).cat === "jobs" && e.k !== "questoffer").slice().reverse();
  const shown = more ? finished : finished.slice(0, FINISHED_SHOWN);
  const errand = st.job || null;
  const empty = !taken.length && !errand && !report.length && !refused.length && !debts.length && !finished.length;
  return (
    <Pages paged={paged}>
      {empty && <p className="km-empty">{t("quests.empty")}</p>}
      {(taken.length > 0 || errand || !empty) && (
        <section className="qs-block">
          <h3>{t("quests.active")}<b>{taken.length}/{L.RULES.maxActive}</b></h3>
          {taken.length || errand ? (
            <ul className="qs-list">
              {errand && <Errand j={errand} st={st} />}
              {taken.map((c) => <Job key={c.id} c={c} world={world} now={st.clock.t} state="taken" />)}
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

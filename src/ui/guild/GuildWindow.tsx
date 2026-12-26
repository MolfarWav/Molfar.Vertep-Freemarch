// The guild's board as a window: the jobs hang on it as notes, a tap unrolls one. The rules are the land plugin's;
// work is taken and dropped only at the door of the hall, as before. The pictures are in art.ts.
import { useEffect, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { canTakeWork, closeGuild, dropContract, personName, placeName, setOutEscort, settleJob, takeContract, useGame } from "@/game/store";
import { currentLang, translate as t, refusal } from "@/lib/i18n";
import { GameWindow } from "@/ui/GameWindow";
import { Icon } from "@/ui/icons";
import { REFUSED_SEAL, SEALS, boardUrl, frameUrl, noteArt, sceneArt, scrollArt } from "./art";
import "./guild.css";

type State = "taken" | "done" | "open" | "unpaid";
// a finished job waits to be handed in at the guild; the client may then refuse to pay
const stateOf = (c: any): State => (c.done ? (c.refused ? "unpaid" : "done") : c.taken ? "taken" : "open");
const ORDER: Record<State, number> = { unpaid: 0, taken: 1, done: 1, open: 2 };

export function GuildWindow({ atDoor }: { atDoor: boolean }) {
  const g = useGame();
  const st = g.st;
  const [openId, setOpenId] = useState<string | null>(null);
  // what came of an answered refusal: the job is off the board by then
  const [outcome, setOutcome] = useState<{ kind: string; title: string; lines: string[] } | null>(null);
  // dropping a job is asked about once, with what it breaks
  const [dropping, setDropping] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  // the unrolled scroll takes the focus, so Escape rolls it up; without scrolling past its first words
  useEffect(() => text.current?.focus({ preventScroll: true }), [openId, outcome]);
  useEffect(() => setDropping(false), [openId]);
  const town = L.placeById(st, st.guild.place);
  const lang = currentLang();
  const world = { ...st, places: st.places.map((p: any) => ({ ...p, name: placeName(p.id) })) };
  const canAct = atDoor && canTakeWork();
  const full = st.guild.board.filter((c: any) => c.taken).length >= L.RULES.maxActive;
  const jobs = [...st.guild.board].sort((a: any, b: any) => ORDER[stateOf(a)] - ORDER[stateOf(b)]);
  const chosen = jobs.find((c: any) => c.id === openId);
  const daysLeft = (c: any) => Math.max(0, Math.ceil((c.due - st.clock.t) / 1440));
  const coins = (c: any) => c.pay?.coins ?? c.reward;
  const pay = (c: any) => t("guild.reward", { n: coins(c) }) + (c.pay && c.pay.kind !== "coins" ? t(`guild.extra.${c.pay.kind}`) : "");
  const stamp = (s: State) => s !== "open" && <span className={`gb-stamp ${s}`}>{t(`guild.stamp.${s}`)}</span>;
  const rollUp = () => {
    setOpenId(null);
    setOutcome(null);
  };
  const settle = (c: any, choice: "half" | "press" | "leave") => {
    const said = { kind: c.kind, title: placeName(c.target) };
    const lines = settleJob(c.id, choice);
    if (lines.length) setOutcome({ ...said, lines });
  };
  // a caravan taken on waits in this town until the party says so
  const leaving: any = chosen?.kind === "escort" && stateOf(chosen) === "taken" ? L.escortOffer(st, g.grid, chosen.id) : null;
  const under = !!chosen && st.escort?.contract === chosen.id;
  const terms = chosen && stateOf(chosen) === "unpaid" ? L.settleTerms(st, chosen) : null;
  const shown = outcome || (chosen && { kind: chosen.kind, title: placeName(chosen.target) });
  const master = personName(st.people.find((p: any) => p.role === "guildmaster")?.id) || t("guild.master");
  const title = t("guild.title", { town: placeName(town.id) });

  return (
    <GameWindow label={title} className="gb" onClose={closeGuild}>
      <header className="gb-bar">
        <div>
          <h2>{title}</h2>
          <div className="km-sub">{t("guild.rank", { rank: st.party.rank, level: st.party.level })} · {t("guild.done", { n: st.party.pts })}</div>
        </div>
        <button type="button" className="km-x" onClick={closeGuild} aria-label={t("town.close")}><Icon name="close" size={18} /></button>
      </header>
      {!atDoor && <p className="km-note gb-away">{t("guild.atDoor")}</p>}
      <div className="gb-wood" style={{ backgroundImage: `url(${boardUrl})`, borderImageSource: `url(${frameUrl})` }}>
        {jobs.length === 0 ? (
          <p className="gb-empty">{L.emptyBoardText(st, lang)}</p>
        ) : (
          <ul className="gb-notes">
            {jobs.map((c: any) => (
              <li key={c.id}>
                <button type="button" className="gb-note" data-kind={c.kind} data-state={stateOf(c)} style={{ ["--note" as string]: `url(${noteArt(c.kind, c.id)})` }} onClick={() => setOpenId(c.id)}>
                  <span className="gb-kind">{t(`guild.kind.${c.kind}`)}</span>
                  <strong>{placeName(c.target)}</strong>
                  <span className="gb-reward">{t("guild.reward", { n: coins(c) })}</span>
                  <span className="gb-left">{t("guild.left", { n: daysLeft(c) })}</span>
                  {stateOf(c) === "unpaid"
                    ? <span className="gb-seal" role="img" aria-label={t("guild.stamp.unpaid")} style={{ backgroundImage: `url(${REFUSED_SEAL})` }} />
                    : <span className="gb-seal" role="img" aria-label={t("guild.cRank", { rank: c.rank })} style={SEALS[c.rank] ? { backgroundImage: `url(${SEALS[c.rank]})` } : undefined}>{SEALS[c.rank] ? "" : c.rank}</span>}
                  {stamp(stateOf(c))}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {shown && (
        <div className="gb-shade" onClick={(e) => { if (e.target === e.currentTarget) rollUp(); }}>
          <article className="gb-scroll" style={{ ["--scroll" as string]: `url(${scrollArt(shown.kind, !!terms || !!outcome)})` }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); rollUp(); } }}>
            <div className="gb-text" ref={text} tabIndex={-1}>
              <span className="gb-kind">{t(`guild.kind.${shown.kind}`)}</span>
              <h3>{shown.title}</h3>
              {outcome ? (
                outcome.lines.map((line, i) => <p key={i}>{line}</p>)
              ) : terms ? (
                <>
                  {/* a painted scene, one of three per reason (the art notes) */}
                  <div className="gb-scene" data-why={chosen.refused} style={{ backgroundImage: `url(${sceneArt(chosen.refused, chosen.id)})` }} aria-hidden="true" />
                  <p>{t("guild.unpaid")} {t(`guild.why.${chosen.refused}`)}</p>
                  <div className="gb-choices">
                    <button type="button" className="gb-choice" disabled={!canAct} onClick={() => settle(chosen, "half")}>
                      <strong>{t("guild.settle.half", { n: terms.half })}</strong>
                    </button>
                    <button type="button" className="gb-choice" disabled={!canAct} onClick={() => settle(chosen, "press")}>
                      <strong>{t("guild.settle.press")}</strong>
                      <span>{t("guild.settle.pressHint", { p: Math.round(terms.press * 100), what: pay(chosen) })}</span>
                    </button>
                    <button type="button" className="gb-choice" disabled={!canAct || !terms.room} onClick={() => settle(chosen, "leave")}>
                      <strong>{t("guild.settle.leave")}</strong>
                      <span>{t(terms.room ? "guild.settle.leaveHint" : "guild.err.debt_full", { n: terms.iou, d: terms.days, place: placeName(terms.place) })}</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>{L.contractText(world, chosen, lang)}</p>
                  <ul className="gb-facts">
                    <li>{t("guild.cRank", { rank: chosen.rank })}</li>
                    <li>{t("guild.pay", { what: pay(chosen) })}</li>
                    <li>{t("guild.left", { n: daysLeft(chosen) })}</li>
                    {leaving && !leaving.error && <li>{t("escort.days", { n: leaving.days })}</li>}
                  </ul>
                  {leaving?.error && <p className="gb-why">{refusal("escort.err", leaving.error)}</p>}
                  {stateOf(chosen) === "open" && canAct && full && <p className="gb-why">{t("guild.err.too_many")}</p>}
                </>
              )}
              {!outcome && !canAct && <p className="gb-why">{t("guild.atDoor")}</p>}
              {dropping && <p className="gb-warn" role="alert"><Icon name="loss" size={18} line /><span>{t("guild.dropCost", { who: master })}</span></p>}
              <div className="km-actions">
                {!outcome && leaving && !under && <button type="button" className="btn cta" disabled={!!leaving.error} onClick={() => setOutEscort(chosen.id)}>{t("escort.setOut")}</button>}
                {!outcome && !terms && !chosen.done && !under && (chosen.taken
                  ? dropping
                    ? <button type="button" className="btn danger" disabled={!canAct} onClick={() => { setDropping(false); dropContract(chosen.id); }}>{t("guild.dropSure")}</button>
                    : <button type="button" className="btn" disabled={!canAct} onClick={() => setDropping(true)}>{t("guild.drop")}</button>
                  : <button type="button" className="btn cta" disabled={!canAct || full} onClick={() => takeContract(chosen.id)}>{t("guild.take")}</button>)}
                <button type="button" className="btn" onClick={dropping ? () => setDropping(false) : rollUp}>{t(dropping ? "guild.keep" : "guild.back")}</button>
              </div>
            </div>
          </article>
        </div>
      )}
    </GameWindow>
  );
}

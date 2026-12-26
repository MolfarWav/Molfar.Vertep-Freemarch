// Companions on screen: the fighters waiting at the guild town (shown in the guild and the tavern), what
// each one with the party costs and may be asked, and the parting after the first fight. The rules are land's; this
// only shows them.
import { useEffect, useRef } from "react";
import * as L from "@/shared/land.js";
import { askJoin, haggleMate, hireMate, keepFirst, partWays, takeMate } from "@/game/mates";
import { openParty, openTalk, pauseGame, personName, play, useGame } from "@/game/store";
import { getChatter, setChatter, useBarks, type Chatter } from "@/game/party";
import { useDialog } from "@/lib/use-dialog";
import { Icon } from "@/ui/icons";
import { currentLang, translate as t, refusal } from "@/lib/i18n";
import { Avatar, Chip, RankSeal, TraitChips, WeaponChip } from "@/ui/PersonBits";
import { PlateButton } from "@/ui/PlateButton";
import "./mates.css";

const bondWords = (p: any): string => `${L.tierName(L.standingOf(p.bond).tier, currentLang())} · ${t("mate.jobs", { n: p.fighter.jobs })}`;

/** "Ask to stay": offered once there is a job behind them; the title says what is still missing. */
function AskJoin({ id, p }: { id: string; p: any }) {
  const g = useGame();
  if (!p.fighter.jobs && !p.fighter.wants) return null;
  const block: string | null = L.joinBlock(g.st, id);
  return (
    <>
      <button className="btn" disabled={!!block} onClick={() => askJoin(id)}>{t(p.fighter.wants ? "mate.accept" : "mate.ask")}</button>
      {block && <span className="km-sub km-why">{refusal("mate.err", block)}</span>}
    </>
  );
}

function Recruit({ p }: { p: any }) {
  const g = useGame();
  const st = g.st;
  const offer: { w: number } | null = L.mateOffer(st, p.id);
  const full = st.party.mates.length >= L.mateSlots(st);
  const sameRank = p.fighter.rank === st.party.rank;
  const above = (L.RULES.ranks as string[]).indexOf(p.fighter.rank) > (L.RULES.ranks as string[]).indexOf(st.party.rank);
  const fee = L.mateFee(p, st);
  const name = personName(p.id);
  const home = L.placeById(st, p.place || p.folk?.home || st.guild.place);
  return (
    <li className="km-person">
      <Avatar person={p} name={name} people={L.raceOf(home?.race)} />
      <div className="km-who">
        <strong>{name}</strong>
        <div className="km-chips">
          <RankSeal rank={p.fighter.rank} />
          <WeaponChip type={p.fighter.type} />
          <TraitChips traits={p.traits} />
          {p.fighter.jobs > 0 && <Chip tone="gold" icon="bonds">{bondWords(p)}</Chip>}
          {offer && <Chip tone="gold" icon="coin">{t("mate.offer", { n: L.sharePercent(offer.w) })}</Chip>}
        </div>
      </div>
      <div className="km-rowbtns">
        <PlateButton icon="talk" label={t("people.talk")} onClick={() => openTalk(p.id)} />
        {offer && sameRank && <PlateButton icon="join" label={t("mate.take", { n: L.sharePercent(offer.w) })} cta disabled={full} onClick={() => takeMate(p.id)} />}
        {!offer && sameRank && <PlateButton icon="pay" label={t("mate.talk")} onClick={() => haggleMate(p.id)} />}
        {!above && <PlateButton icon="coin" label={t("mate.hire", { fee, wage: L.mateWage(p, st) })} disabled={full || st.party.purse < fee} onClick={() => hireMate(p.id)} />}
        <AskJoin id={p.id} p={p} />
      </div>
    </li>
  );
}

/** The fighters to take along; only in the guild town. */
export function Recruits() {
  const g = useGame();
  const st = g.st;
  if (!L.atGuild(st)) return null;
  const list: any[] = L.recruitsOf(st);
  const full = st.party.mates.length >= L.mateSlots(st);
  return (
    <>
      <h3>{t("mate.recruits")}</h3>
      <p className="km-note">
        {st.party.mates.some((m: any) => m.terms === "first") ? t("mate.pair") : `${t("mate.slots", { n: st.party.mates.length, max: L.mateSlots(st) })}${full ? ` ${t("mate.err.full")}` : ""}`}
      </p>
      <ul className="km-people">{list.map((p) => <Recruit key={p.id} p={p} />)}</ul>
    </>
  );
}

const CHATTER: Chatter[] = ["often", "rare", "off"];

/** The block of one companion on their sheet: how they are and on what terms, the two talks, what may be asked and how
 *  often the party talks on the road on its own. */
export function MateCard({ who }: { who: string }) {
  const g = useGame();
  const st = g.st;
  const { chatter } = useBarks();
  const m = st.party.mates.find((x: any) => x.who === who);
  const p = m ? L.personById(st, m.id) : null;
  if (!m || !p) return null;
  const busy = !!g.encounter || !!st.pause || !!st.dead;
  const hp = Math.round(m.hp * 100);
  const tier: number = L.standingOf(p.bond).tier;
  const terms = m.terms === "hired" ? t("mate.short.hired", { n: m.wage }) : m.terms === "first" ? t("mate.short.first") : t(`mate.short.${m.terms}` as "mate.short.trial", { n: L.sharePercent(m.w) });
  const said = chatter || getChatter();
  return (
    <section className="hs-blk mt" aria-label={t("mate.card")}>
      <dl className="mt-stats">
        <div className="mt-stat">
          <dt>{t("mate.stat.health")}</dt>
          <dd>{hp}%</dd>
          <span className="mt-bar" aria-hidden="true"><i className={hp < 35 ? "low" : hp < 70 ? "mid" : ""} style={{ width: `${hp}%` }} /></span>
        </div>
        <div className="mt-stat">
          <dt>{t("mate.stat.terms")}</dt>
          <dd className="coin">{terms}</dd>
        </div>
        <div className="mt-stat">
          <dt>{t("mate.stat.standing")}</dt>
          <dd className={tier > 0 ? "good" : tier < 0 ? "bad" : ""}>{L.tierName(tier, currentLang())}</dd>
        </div>
        <div className="mt-stat">
          <dt>{t("mate.stat.jobs")}</dt>
          <dd>{p.fighter.jobs}</dd>
        </div>
      </dl>
      <div className="mt-talk">
        <button type="button" className="btn cta" disabled={busy} onClick={() => openTalk(m.id)}><Icon name="talk" size={18} line />{t("mate.talkOne")}</button>
        <button type="button" className="btn" disabled={busy} onClick={openParty}><Icon name="party" size={18} line />{t("party.talk")}</button>
      </div>
      <div className="mt-road">
        <span className="mt-label">{t("party.chatter")}</span>
        <div className="mt-seg" role="radiogroup" aria-label={t("party.chatter")}>
          {CHATTER.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={said === v} className={said === v ? "on" : ""} onClick={() => setChatter(v)}>{t(`party.${v}` as "party.often")}</button>
          ))}
        </div>
        <p className="mt-hint">{t("party.chatterHint")}</p>
      </div>
      {m.terms !== "first" && (
        <div className="mt-deal">
          {m.terms !== "member" && <AskJoin id={m.id} p={p} />}
          <button type="button" className="mt-part" disabled={busy} onClick={() => partWays(who)}>{t("mate.part")}</button>
        </div>
      )}
    </section>
  );
}

/** After the first fight: one of the two may stay for a wage, or both go their way. The clock waits for the answer. */
export function Parting() {
  const g = useGame();
  const due = !!g.st && !g.encounter && !g.st.dead && L.partingDue(g.st);
  useEffect(() => {
    if (!due) return;
    const running = g.st.speed > 0;
    pauseGame();
    return () => {
      if (running) play();
    };
  }, [due]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, () => false, due); // the choice is the player's: nothing dismisses it
  if (!due) return null;
  const first: any[] = g.st.party.mates.filter((m: any) => m.terms === "first");
  return (
    <div className="km-modal" role="dialog" aria-modal="true" aria-labelledby="km-parting">
      <div className="km-dialog wood km-parting" ref={box} tabIndex={-1}>
        <h2 id="km-parting">{t("mate.parting")}</h2>
        <p>{t("mate.partingText")}</p>
        {first.map((m) => {
          const p = L.personById(g.st, m.id);
          return (
            <button key={m.who} className="btn cta" onClick={() => keepFirst(m.who)}>
              {t("mate.keep", { name: personName(m.id), type: t(`battle.type.${p.fighter.type}`), wage: L.mateWage(p, g.st) })}
            </button>
          );
        })}
        <button className="btn" onClick={() => keepFirst(null)}>{t("mate.bothGo")}</button>
      </div>
    </div>
  );
}

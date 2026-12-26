// The town's side of the panel (and of a phone's sheet): the settlement with its portrait, facts and what is heard at
// the gate, or the card of the building or gate that was tapped. The card's words and buttons follow the
// mock (the design mock); the inn, the guild board and the residents are the game's own.
import { useEffect } from "react";
import * as L from "@/shared/land.js";
import { campOutside, goThrough, goToDoor, goToPlace, hearRumours, leaveTown, showCard, showInfo, useTown, type Town } from "@/game/town";
import { bathe, buyRations, doWork, innHere, isWorking, lodge, openGuild, personName, placeName, rationsInfo, useGame, workErr } from "@/game/store";
import { currentLang, refusal, translate as t } from "@/lib/i18n";
import { Icon } from "@/ui/icons";
import { GameFact } from "@/ui/GameFact";
import { TraitChips } from "@/ui/PersonBits";
import { PlateButton } from "@/ui/PlateButton";
import { PersonRow } from "@/ui/Panels";
import { GuestAsk } from "@/ui/Guest";
import { buildingLine, buildingName, gateName } from "./names";
import { Places } from "./Places";
import { Recruits } from "@/ui/party/Mates";
import { extortHere, knock, talkToFolk, talkToKeeper } from "@/game/folk";
import { HOMES, KEEPERS } from "@/game/keepers";
import { FolkActions } from "./FolkActions";
import { LotMarket, Stakes, SettlementPlate } from "@/ui/econ/Province";
import portraits from "@/ui/art/town-portraits.json";
import humanUrl from "@/ui/art/town-portraits/human.webp";
import elfUrl from "@/ui/art/town-portraits/elf.webp";
import dwarfUrl from "@/ui/art/town-portraits/dwarf.webp";
import demonUrl from "@/ui/art/town-portraits/demon.webp";
import beastfolkUrl from "@/ui/art/town-portraits/beastfolk.webp";

// Party rations at the inn or the tavern (`RULES.rations` in plugins/land): one ration a person a
// day on the road. Two buttons: a day for everyone, and as many as the party can still carry and pay for.
function RationsRow() {
  const st = useGame().st;
  const info = rationsInfo();
  if (!info) return null;
  const room = Math.max(0, info.cap - info.have);
  const afford = Math.floor(st.party.purse / info.price);
  const day = Math.min(info.heads, room, afford);
  const fill = Math.min(room, afford);
  return (
    <>
      <div className="km-actions">
        <PlateButton icon="coin" label={t("rations.buyDay", { n: day || info.heads, c: (day || info.heads) * info.price })} disabled={!day || !!st.pause} onClick={() => buyRations(info.heads)} />
        <PlateButton icon="coin" label={t("rations.fill", { n: fill, c: fill * info.price })} disabled={!fill || fill === day || !!st.pause} onClick={() => buyRations(fill)} />
      </div>
      <GameFact
        icon="bag"
        title={t("rations.note", { have: info.have, cap: info.cap, days: info.days, heads: info.heads, price: info.price })}
        facts={[
          { icon: "bag", text: t("fact.rations", { have: info.have, cap: info.cap }) },
          { icon: "sun", text: t("fact.food", { days: info.days }) },
          { icon: "people", text: t("fact.eaters", { heads: info.heads }) },
          { icon: "coin", text: t("fact.price", { price: info.price }) },
        ]}
        warn={room <= 0 ? t("rations.err.rations_full") : afford <= 0 ? t("rations.err.no_coins") : undefined}
      />
    </>
  );
}

// An odd job at the keeper's (`RULES.work` in plugins/land): a stint of a few hours once a day, the
// pay set by a die roll; asking for more raises the pay and the chance of nothing. The skill it trains is named.
function WorkRow({ job }: { job: string }) {
  const st = useGame().st;
  const offer: any = L.workOffer(st, job);
  if (!offer) return null;
  const lang = currentLang();
  const off = !offer.ready || isWorking() || !!st.pause;
  const range = (side: any) => ({ lo: side.pay.nobut[0], hi: side.pay.full[1] });
  const miss = (side: any) => Math.round(side.odds.miss * 100);
  return (
    <>
      <div className="km-actions">
        <PlateButton icon="pay" label={t("work.do", { h: offer.hours })} disabled={off} onClick={() => void doWork(job, false)} />
        <PlateButton icon="talk" label={t("work.ask")} disabled={off} onClick={() => void doWork(job, true)} />
      </div>
      <GameFact
        icon="pay"
        title={t("work.note", { trade: L.folkTrade(job, lang), h: offer.hours, from: L.RULES.work.open[0], to: L.RULES.work.open[1] })}
        facts={[
          { icon: "quick", text: t("work.skill", { skill: (L.SKILL_NAMES as Record<string, Record<string, string>>)[offer.skill]?.[lang] ?? offer.skill }) },
          { icon: "coin", text: t("work.pay", range(offer.plain)) },
          { icon: "dice", text: t("work.miss", { p: miss(offer.plain) }) },
          { icon: "coin", text: t("work.payAsk", range(offer.ask)) },
          { icon: "dice", text: t("work.missAsk", { p: miss(offer.ask) }) },
        ]}
        warn={offer.ready ? undefined : workErr(offer.why)}
      />
    </>
  );
}

// The settlement's portrait: a painted picture of the people and the size, one of eight that the place's id picks, so it keeps
// its own. The atlases (scripts/portrait-atlas.py) hold 3 columns (village, town, capital) by 8 rows (light and weather) of
// 512 x 372 cells; the card shows the middle of a cell at 16:10, so the road and the roofs stay and a little sky goes.
const PORTRAITS: Record<string, string> = { human: humanUrl, elf: elfUrl, dwarf: dwarfUrl, demon: demonUrl, beastfolk: beastfolkUrl };
const SIZE_COLUMN: Record<string, number> = { village: 0, town: 1, capital: 2 };
const SHOW = 1 / 1.6; // the shown height over the width
const CELL = portraits.h / portraits.w; // a cell's height over its width
function portraitRow(id: string): number {
  let h = 2166136261;
  for (const ch of `portrait${id}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % portraits.rows;
}
function Portrait({ people, size, placeId, label }: { people: string; size: string; placeId: string; label: string }) {
  const col = SIZE_COLUMN[size] ?? 1, row = portraitRow(placeId);
  // a percentage position puts the same fraction of the image on the same fraction of the box: solved for the row's middle
  const y = ((row * CELL + (CELL - SHOW) / 2) / (portraits.rows * CELL - SHOW)) * 100;
  return (
    <span
      className="town-portrait"
      role="img"
      aria-label={label}
      style={{
        backgroundImage: `url(${PORTRAITS[people] || humanUrl})`,
        backgroundSize: `${portraits.cols * 100}% auto`,
        backgroundPosition: `${(col / (portraits.cols - 1)) * 100}% ${y}%`,
      }}
    />
  );
}

const near = (t_: Town, b: any): boolean => !t_.walk.path.length && Math.hypot(t_.walk.at[0] - b.door[0], t_.walk.at[1] - b.door[1]) < 1.5;

/** Work is taken and dropped at the door of the guild's hall. */
export const atGuildDoor = (town: Town): boolean => town.plan.buildings.some((b: any) => b.kind === "guild" && near(town, b));

function Head({ title, line, children }: { title: string; line: string; children?: React.ReactNode }) {
  return (
    <header className="tw-head">
      <button className="town-close" onClick={() => { showCard(null); showInfo(false); }} aria-label={t("town.close")}>×</button>
      <h2 className="en-title"><span>{title}</span></h2>
      <div className="tw-sub">
        <p className="tw-line">{line}</p>
        {children}
      </div>
    </header>
  );
}

export function TownPanel() {
  const town = useTown();
  const g = useGame();
  const day = g.st ? L.clockOf(g.st.clock.t).day : 0;
  useEffect(() => {
    if (town) void hearRumours();
  }, [day, town?.place.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!town || !g.st) return null;
  const st = g.st;
  const card = town.card;
  if (town.places) return <Places />;
  const resting = !!st.party.rest || !!st.pause;

  if (card && "gate" in card) {
    const gate = town.plan.gates.find((item: any) => item.side === card.gate);
    if (gate) {
      const to = gateName(town, gate);
      return (
        <div className="km-card tw">
          <Head title={gate.quarter ? t("town.gateTo", { to }) : to} line={t("town.watch")} />
          <div className="km-actions">
            <PlateButton icon="leave" label={t(gate.quarter ? "town.goThrough" : "town.leaveRoad")} cta disabled={resting} onClick={() => { showCard(null); goThrough(gate.side); }} />
            {!gate.quarter && <PlateButton icon="camp" label={t("town.campOutside")} disabled={resting} onClick={campOutside} />}
          </div>
        </div>
      );
    }
  }
  if (card && "folk" in card) {
    const key = `${town.quarter}:${card.folk}`;
    const man: any = L.folkAt(st, town.place.id, key);
    const trade: string = L.folkTrade(card.kind, currentLang());
    return (
      <div className="km-card tw">
        <Head title={man ? personName(man.id) : trade} line={man ? trade : t("folk.stranger")}>
          {man && <div className="km-chips"><TraitChips traits={man.traits} /></div>}
        </Head>
        <div className="km-actions">
          <PlateButton icon="talk" label={t("people.talk")} cta disabled={!!st.pause} onClick={() => talkToFolk(town.place.id, key, card.kind, card.fig, { sexes: card.sexes, old: card.old })} />
        </div>
        {man && <FolkActions p={man} />}
      </div>
    );
  }
  const b = card && "building" in card ? town.plan.buildings.find((item: any) => item.id === card.building) : null;
  if (b) {
    const people = b.residents.map((id: string) => L.personById(st, id)).filter(Boolean);
    const here = near(town, b);
    const inn = innHere();
    const walking = !!town.walk.path.length;
    const unpaid = st.guild.board.filter((c: any) => c.done && c.refused).length;
    return (
      <div className="km-card tw">
        <Head title={buildingName(b.kind)} line={people.length ? t("town.inside", { who: people.map((p: any) => personName(p.id)).join(", ") }) : buildingLine(b.kind)} />
        {/* the building's day: a daily state picked by code and worded by the model, later */}
        <div className="town-day" />
        {!here && b.kind !== "guild" && (
          <div className="km-actions">
            <PlateButton icon="next" label={t(walking ? "town.walkingDoor" : "town.goDoor")} cta disabled={resting || walking} title={resting && !walking ? t("town.noWalk") : undefined} onClick={() => goToDoor(b.id)} />
          </div>
        )}
        {b.kind === "guild" && (
          <button type="button" className="tw-board" disabled={walking} onClick={() => (here || resting ? openGuild() : goToPlace(town.quarter, b.id, "board"))}>
            <Icon name="quests" size={44} />
            <span>
              <strong>{t("guild.open")}</strong>
              <span className="km-sub">{walking ? t("town.walkingDoor") : t("guild.waiting", { n: st.guild.board.filter((c: any) => !c.taken && !c.done).length })}</span>
            </span>
            {unpaid > 0 && <span className="town-unpaid">{t("guild.unpaidCount", { n: unpaid })}</span>}
          </button>
        )}
        {here && KEEPERS[b.kind] && (
          <div className="km-actions">
            <PlateButton icon="talk" label={t("town.keeper", { trade: L.folkTrade(KEEPERS[b.kind], currentLang()) })} cta disabled={!!st.pause} onClick={() => talkToKeeper(town.place.id, town.quarter, town.plan, b)} />
          </div>
        )}
        {here && KEEPERS[b.kind] && L.WORK_JOBS.includes(KEEPERS[b.kind]) && <WorkRow job={KEEPERS[b.kind]} />}
        {here && HOMES.has(b.kind) && !people.length && (
          <>
            <div className="km-actions">
              <PlateButton icon="talk" label={t("town.knock")} cta disabled={!!st.pause} onClick={() => knock(town.place.id, town.quarter, town.plan, b)} />
            </div>
            <GameFact icon="people" line={t("town.knockHint")} />
          </>
        )}
        {here && b.kind === "bathhouse" && inn && (
          <>
            <div className="km-actions">
              <PlateButton icon="coin" label={t("rest.bathe", { n: L.RULES.bath.cost })} cta disabled={st.party.purse < L.RULES.bath.cost || resting} onClick={bathe} />
            </div>
            <GameFact icon="heart" title={t("rest.batheHint")} facts={[{ icon: "heart", text: t("fact.bathHeal") }, { icon: "clock", text: t("fact.bathTime") }]} warn={st.party.purse < L.RULES.bath.cost ? t("rest.err.no_coins") : undefined} />
          </>
        )}
        {here && b.kind === "inn" && inn && (
          <>
            <div className="km-actions">
              <PlateButton icon="coin" label={inn.cost ? t("rest.lodge", { n: inn.cost }) : t("rest.lodgeFree")} cta disabled={st.party.purse < inn.cost || resting} onClick={lodge} />
            </div>
            <GameFact icon="moon" title={t("rest.lodgeHint")} facts={[{ icon: "heart", text: t("fact.full") }, { icon: "moon", text: t("fact.safe") }]} line={inn.cost ? undefined : t("rest.lodgeFreeHint")} warn={st.party.purse < inn.cost ? t("rest.err.no_coins") : undefined} />
          </>
        )}
        {here && (b.kind === "inn" || b.kind === "tavern") && inn && <RationsRow />}
        {people.length > 0 && <ul className="km-people">{people.map((p: any) => <PersonRow key={p.id} n={p} />)}</ul>}
        {here && (b.kind === "guild" || b.kind === "tavern") && <Recruits />}
      </div>
    );
  }

  const p = town.place;
  const size = p.kind === "village" ? "village" : town.graph.capital ? "capital" : "town";
  const n = town.graph.quarters.length;
  const att: number = L.placeAttitude(st, p.id);
  const facts = [town.graph.capital ? t("town.capital") : L.kindName(p.kind, currentLang()), t("town.quarters", { n }), t(`town.people.${town.people}`)];
  return (
    <div className="km-card tw">
      <Head title={placeName(p.id)} line={t(`town.att.${att}`)}>
        <div className="km-chips">{facts.map((f) => <span key={f} className="km-chip gold">{f}</span>)}</div>
      </Head>
      <Portrait people={town.people} size={size} placeId={p.id} label={t("town.portrait", { name: placeName(p.id) })} />
      {p.trouble > st.clock.t && <p className="town-trouble">{t("place.trouble")}</p>}
      <GuestAsk />
      <SettlementPlate placeId={p.id} />
      <LotMarket placeId={p.id} />
      <Stakes placeId={p.id} />
      <h3>{t("town.heard")}</h3>
      <ul className="town-heard">{town.rumours.map((line, i) => <li key={i}>{line}</li>)}</ul>
      <div className="km-actions">
        <PlateButton icon="leave" label={t("town.leave")} cta onClick={leaveTown} />
        {p.kind === "village" && <PlateButton icon="coin" label={t("folk.extortVillage")} disabled={!!L.extortBlock(st, p.id)} title={L.extortBlock(st, p.id) ? refusal("folk.err", L.extortBlock(st, p.id)) : t("folk.extortNote")} onClick={() => extortHere(p.id)} />}
      </div>
    </div>
  );
}

// The pause: the world stops, the plain scene text shows at once, and the model's text replaces it if it arrives.
import { useEffect, useRef } from "react";
import * as L from "@/shared/land.js";
import { backToChoices, bandName, chooseEncounter, closeEncounter, encounterOdds, escortTitle, failBattle, finishBattle, personName, placeName, setToEnd, useGame } from "@/game/store";
import { currentLang, translate as t } from "@/lib/i18n";
import { useDialog } from "@/lib/use-dialog";
import { TalkView } from "@/ui/Panels";
import { BattleScreen } from "@/ui/battle/BattleScreen";
import { QuestView } from "@/ui/QuestView";
import { FoeScene } from "@/ui/enc/FoeScene";
import { QuestScene } from "@/ui/enc/QuestScene";
import { SitePicture } from "@/ui/MapSites";
import { countryHere } from "@/ui/map-country";
import { Icon, type IconName } from "@/ui/icons";
import { Costs, Why, type Cost } from "@/ui/Price";
import type { Change } from "@/game/aftermath";
import { inTen, stakesOf, type Stake } from "@/game/stakes";
import { inviteOf } from "@/game/quest";
import { GuestTerms } from "@/ui/Guest";

// One thing the stop changed, as a chip.
function changeChip(c: Change): Cost {
  const signed = `${c.n > 0 ? "+" : "−"}${Math.abs(c.n)}`;
  const tone = c.n > 0 ? "good" : "bad";
  if (c.k === "time") return { icon: "clock", text: t("after.time", { time: L.durationWords(c.n, currentLang()) }), tone: c.n >= 1440 ? "warn" : undefined };
  if (c.k === "hurt") return { icon: "loss", text: t("after.hurt"), tone: "bad" };
  if (c.k === "mateHurt") return { icon: "party", text: t("after.mateHurt", { who: c.who! }), tone: "bad" };
  if (c.k === "mate") return { icon: "party", text: t("after.mate", { who: c.who!, n: signed }), tone };
  if (c.k === "skills") return { icon: "book", text: t("after.skills", { list: c.skills!.map((k) => (L.SKILL_NAMES as any)[k][currentLang()]).join(", ") }) };
  if (c.k === "hp") return { icon: "heart", text: t("after.hp", { a: c.was!, b: c.now! }), tone };
  const icon = ({ coins: "coin", rations: "food", xp: "win" } as const)[c.k];
  return { icon, text: t(`after.${c.k}`, { n: signed }), tone };
}

// What a choice rolls and what going badly takes, in rows under its words (the chance itself stands beside them).
function StakeRows({ id, s }: { id: string; s?: Stake }) {
  if (!s) return null;
  const wagon: Cost | false = !!s.wagon && { icon: "loss", text: t("price.wagon"), tone: "bad" };
  const run = id === "flee"; // the caravan is lost by the run itself, whether it works or not
  return (
    <>
      <Costs list={[run && wagon, !!s.night && { icon: "moon", text: t("price.night"), tone: "warn" }]} />
      <Costs lead={t(s.fight ? "price.ifNot" : id === "hide" ? "price.ifFound" : "price.ifLost")} list={[
        !!s.fight && { icon: "fight", text: t("price.fight") },
        !!s.death && { icon: "loss", text: t("price.death"), tone: "bad" },
        !!s.hp && { icon: "heart", text: t("quest.loss.hp", { n: s.hp }) },
        !!s.coins && { icon: "coin", text: t("quest.lostCoins", { n: s.coins }) },
        !!s.jail && { icon: "lock", text: t("price.jail"), tone: "bad" },
        !run && wagon,
      ]} />
    </>
  );
}

export function Encounter() {
  const g = useGame();
  const enc = g.encounter;
  const box = useRef<HTMLDivElement>(null);
  // What "leave this" means in each phase. While the encounter waits for a choice nothing leaves it: back and Escape do
  // nothing (the back hook keeps the layer when its close answers false).
  const leave = (): void | false => {
    if (!enc || enc.phase === "choose" || enc.phase === "battle" || enc.phase === "wait" || enc.phase === "quest") return false;
    if (enc.phase === "outcome") return closeEncounter();
    if (enc.kind !== "band") return closeEncounter();
    backToChoices();
    return false; // the encounter goes on (back to its choices), so its layer stays
  };
  const open = !!enc;
  useDialog(box, leave, open);
  // a phase swaps the buttons, so the one that had focus is gone: keep focus (and Escape) inside the dialog
  const phase = enc?.phase;
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open, phase]);
  if (!enc) return null;
  if (enc.phase === "battle") return <BattleScreen onDone={finishBattle} onFail={failBattle} />;
  const st = g.st;
  const kind = enc.kind;
  const odds = encounterOdds();
  const toll = L.tollOf(st);
  const broken = L.brokenWorn(st, currentLang()); // a broken piece is named before the fight
  // the wild things met are named by their family
  const family = st.pause?.kind === "beasts" && st.pause.family && st.pause.family !== "wolves" ? `.${st.pause.family}` : "";
  // a place to search has no foe; an attack on somebody else may be walked past
  const site = kind === "site" ? L.siteById(st, st.pause?.site || enc.site) : null;
  const rescue = !!st.pause?.rescue;
  // the party's own crime on the road, and a lord's guards who answer an ill name
  const rob = st.pause?.rob ? String(st.pause.victim || "pilgrim") : "";
  const guards = st.pause?.kind === "robbers" && st.pause.guards !== undefined && !rob;
  // a settlement's watch: after an attack, or called by an extortion gone wrong
  const watch = st.pause?.kind === "robbers" && st.pause.town ? (L.placeById(st, st.pause.town)?.kind === "village" ? "militia" : "guards") : "";
  const called = !!watch && !!st.pause?.extort;
  const hunters = guards && !!st.pause?.bounty; // bounty hunters
  const fine = hunters ? Number(st.pause.bounty) : guards ? L.fineOf(st) : 0;
  const huntersName = hunters ? L.companyById(st, st.pause.co)?.name || "" : "";
  const guest = st.pause?.kind === "guest" ? st.pause.guest : null; // somebody asks to be seen to a town
  const wagon = !!st.pause?.escort; // an attack on the caravan the party guards
  const noFoe = kind === "traveller" || kind === "site" || kind === "guest";
  const title = wagon ? escortTitle(st.pause) : guest ? `${guest.name}, ${L.guestTitle(guest, currentLang())}` : watch ? t(`enc.town.${watch}`, { place: placeName(st.pause.town) }) : rob ? t(`enc.rob.${rob}`) : hunters ? t("enc.hunters") : guards ? t("enc.guards") : kind === "site" ? site?.name || "" : rescue ? t(`enc.rescue.${st.pause.victim}`) : kind === "quest" && st.pause?.kind === "quest" ? inviteOf(st.pause).title : kind === "band" ? t("enc.band", { name: bandName() }) : kind === "raid" ? t("enc.raid") : st.pause?.lair && kind === "robbers" ? t("enc.lairRobbers") : st.pause?.lair && kind === "beasts" ? t("enc.lair", { name: t(`enc.beasts.name${family}`) }) : kind === "robbers" ? t("enc.robbers") : kind === "beasts" ? t(`enc.beasts${family}`) : t("enc.traveller");
  const vsBand = kind === "band" || kind === "raid";
  // a named monster leads the pack: its name before its kind
  const monster = kind === "beasts" && st.pause ? L.monsterName(L.namedMonster(st), currentLang()) : null;
  const foeName0 = watch ? t(`enc.town.foe.${watch}`) : rob ? t(`enc.rob.foe.${rob}`) : hunters ? huntersName || t("enc.hunters") : guards ? t("enc.guards.foe") : vsBand ? bandName() : kind === "robbers" ? t("enc.robbers") : t(`enc.beasts.name${family}`);
  const foeName = monster ? `${monster} · ${foeName0}` : foeName0;
  // only the choosing screen shows this line, and only it still has a pause: a settled one is null
  // a roaming party's level, after the count when it is past the first
  const lvl = !st.pause ? 1 : vsBand || st.pause.kind === "raid" ? L.roamLevel(st, st.band) : st.pause.level || 1;
  const foeLine = (lvl > 1 ? (x: string) => `${x} · ${t("map.level", { n: lvl })}` : (x: string) => x)(!st.pause ? "" : vsBand ? t("enc.bandSize", { n: st.band.size }) : kind === "robbers" ? t("enc.robbers.count", { n: st.pause.count ?? st.pause.size }) : `${t(`enc.beasts.str${family}`)} · ${t("enc.beasts.count", { n: st.pause.count ?? (st.pause.strength >= 6 ? 4 : st.pause.strength <= 4 ? 3 : 4) })}`);
  const out = enc.phase === "outcome" && enc.outcome ? enc.outcome : null;
  // one button of the choices: an icon, the words, `cta` for the one the scene leans toward, and what it may cost
  const stakes = enc.phase === "choose" ? stakesOf(st, enc.toEnd, odds.win) : {};
  const choice = (id: string, icon: IconName, label: string, opts: { cta?: boolean; short?: number } = {}) => (
    <button key={id} className={`btn en-choice${opts.cta ? " cta" : ""}`} disabled={!!opts.short} onClick={() => chooseEncounter(id)}>
      <Icon name={icon} size={20} line />
      <span className="btn-price">
        <span className="en-head"><b>{label}</b>{stakes[id]?.chance !== undefined && <Costs list={[{ icon: "dice", text: t("price.chance", { n: inTen(stakes[id].chance!) }) }]} />}</span>
        {!!opts.short && <Why>{t("price.short", { n: opts.short })}</Why>}
        <StakeRows id={id} s={stakes[id]} />
      </span>
    </button>
  );
  return (
    <div className="km-modal" role="dialog" aria-modal="true" aria-label={out ? out.title : title}>
      <div className="km-dialog en" ref={box} tabIndex={-1}>
        {enc.phase === "talk" ? (
          <TalkView inEncounter onBack={kind === "band" ? backToChoices : closeEncounter} />
        ) : kind === "quest" && enc.phase !== "outcome" ? (
          <QuestView />
        ) : (
          <div className="en-body">
            {kind === "site" && site ? <div className="km-sitestage"><SitePicture country={countryHere(g)} kind={site.kind} id={site.id} width={180} /></div> : kind === "quest" || kind === "site" || kind === "guest" ? <QuestScene t={enc.t} tone={out?.tone} /> : <FoeScene kind={kind} family={st.pause?.family} t={enc.t} tone={out?.tone} />}
            <div className="en-main">
              <h2 className="en-title"><span>{out ? out.title : title}</span></h2>
              {enc.phase === "choose" && (
                <>
                  <section className="en-words" aria-label={t("enc.scene")}>
                    <span className="en-label"><Icon name="quill" size={16} line />{t("enc.scene")}</span>
                    <p>{enc.text}</p>
                    {enc.line && <p className="en-quote">“{enc.line}”</p>}
                  </section>
                  {!noFoe && (
                    <div className="en-vs">
                      <div><Icon name="hero" size={20} line /><span><strong>{t("enc.you")}</strong><small>{t("enc.hp", { a: st.party.hp, b: st.party.hpMax })} · {t("enc.coins", { n: st.party.purse })}</small></span></div>
                      <div className="foe"><Icon name="foe" size={20} line /><span><strong>{foeName}</strong><small>{foeLine}</small></span></div>
                    </div>
                  )}
                  {!noFoe && (
                    <div className="km-toend">
                      <label>
                        <input type="checkbox" checked={enc.toEnd} onChange={(e) => setToEnd(e.target.checked)} />
                        <span>{t("enc.toEnd")}</span>
                      </label>
                      <span className="km-sub">{enc.toEnd ? t("enc.toEndOn", { n: Math.round(odds.lose * 100) }) : t("enc.toEndOff")}</span>
                    </div>
                  )}
                  {guest && <GuestTerms guest={guest} />}
                  {wagon && <p className="km-note">{t("enc.escort.note")}</p>}
                  <div className="en-choices">
                    {guest && choice("accept", "help", t("guest.take"), { cta: true })}
                    {guest && choice("pass", "run", t("enc.pass"))}
                    {kind === "band" && choice("talk", "talk", t("enc.talk"))}
                    {kind === "band" && choice("pay", "pay", t("enc.pay", { n: toll }), { short: Math.max(0, toll - st.party.purse) })}
                    {kind === "raid" && choice("hide", "hide", t("enc.hide"))}
                    {rob && choice("threaten", "talk", t("enc.rob.threaten"))}
                    {guards && choice("fine", "pay", t(hunters ? "enc.hunters.pay" : "enc.guards.fine", { n: fine }), { short: Math.max(0, fine - st.party.purse) })}
                    {!noFoe && !rescue && !rob && (!watch || called) && choice("flee", "run", t(wagon ? "enc.escort.flee" : "enc.flee"))}
                    {(rescue || rob || (watch && !called)) && choice("pass", "run", t(rob || watch ? "enc.rob.leave" : "enc.pass"))}
                    {!noFoe && choice("battle", "fight", t(kind === "raid" ? "enc.fieldRaid" : "enc.field"), { cta: true })}
                    {kind === "raid" && choice("defend", "defend", t("enc.defend"))}
                    {!noFoe && kind !== "raid" && choice("fight", "quick", t("enc.fight"))}
                    {kind === "traveller" && choice("talk", "talk", t("enc.speak", { name: enc.talkWith ? personName(enc.talkWith) : "" }), { cta: true })}
                    {kind === "traveller" && choice("pass", "run", t("enc.pass"))}
                    {kind === "site" && choice("explore", "quill", t("enc.site.explore"), { cta: true })}
                    {kind === "site" && choice("pass", "run", t("enc.pass"))}
                  </div>
                  {rob && <p className="km-note">{t("enc.rob.note")}</p>}
                  {watch && <p className="km-note">{t(called ? "enc.town.calledNote" : "enc.town.note")}</p>}
                  {guards && <p className="km-note">{t(hunters ? "enc.hunters.note" : "enc.guards.note")}</p>}
                  {!noFoe && odds.perks > 0 && <p className="km-note">{t("enc.perkEdge", { n: odds.perks })}</p>}
                  {!noFoe && odds.foes !== 0 && <p className="km-note">{t(odds.foes > 0 ? "enc.foeEdge" : "enc.foeHard", { n: Math.abs(odds.foes) })}</p>}
                  {!noFoe && odds.gear !== 0 && <p className="km-note">{t(odds.gear > 0 ? "enc.gearEdge" : "enc.gearHard", { n: Math.abs(odds.gear) })}</p>}
                  {!noFoe && broken.length > 0 && <p className="km-note warn">{t("enc.broken", { list: broken.map((b) => b.name).join(", ") })}</p>}
                  {kind === "band" && <p className="km-note">{t("enc.bandStance", { word: L.standingWord(L.factionStanding(st, "band"), currentLang()) })}</p>}
                </>
              )}
              {out && (
                <>
                  {out.lines.length > 0 && (
                    <section className={`en-words ${out.tone || ""}`} aria-label={t("enc.result")}>
                      <span className="en-label"><Icon name={out.tone === "win" || out.tone === "hard" ? "win" : out.tone === "loss" ? "loss" : out.tone === "flee" ? "run" : "quill"} size={16} line />{t("enc.result")}</span>
                      {out.lines.map((l, i) => <p key={i}>{l}</p>)}
                    </section>
                  )}
                  {!!out.changes?.length && <Costs chips list={out.changes.map(changeChip)} />}
                  <div className="en-vs one"><div><Icon name="hero" size={20} line /><span><strong>{t("enc.you")}</strong><small>{t("enc.hp", { a: st.party.hp, b: st.party.hpMax })} · {t("enc.coins", { n: st.party.purse })}</small></span></div></div>
                  <div className="en-choices"><button className="btn cta" onClick={closeEncounter}>{t("common.continue")}</button></div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

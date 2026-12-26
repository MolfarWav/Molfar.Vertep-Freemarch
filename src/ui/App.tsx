// The shell of the game (the design notes, "the expedition"): the map fills the screen and everything else floats
// over it. The party and the clock on top, the dock at the bottom; a place card, a section or a talk takes screen room
// only while it is wanted (a card beside the place or a drawer on a wide screen, a sheet on a phone). The two
// full-screen states (no world yet, encounter pause) and the toasts are kept from the first slice.
// The phone's sheet and back gesture follow MolfarWav/Molfar.Vertep-Roleplay 3dc6ed0 and
// MolfarWav/Molfar.Vertep-Social d319e90: the ideas, not the code.
import { useEffect, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { PlaceIcon } from "@/lib/icons";
import { TOAST_MS, boot, closeCamp, closeEncounter, dismissMorning, closeGuild, closeSheetView, closeTalk, dismissToast, leaveWorld, eventLine, bandName, placeName, restartAfterDeath, select, setPanelOpen, setTab, useGame } from "@/game/store";
import { useT } from "@/lib/i18n";
import { MoreWindow } from "@/ui/settings/Settings";
import type { SheetRest, SheetStop } from "@/lib/sheet-snap";
import { useBackClose } from "@/lib/use-back-close";
import { dialogOpen, useDialog } from "@/lib/use-dialog";
import { useSectionFocus } from "@/lib/use-section-focus";
import { GameWindow } from "@/ui/GameWindow";
import { useIsPhone } from "@/lib/use-phone";
import { fallenOf } from "@/game/aftermath";
import { DiceRoll } from "@/ui/dice/DiceRoll";
import { Encounter } from "@/ui/Encounter";
import { GuildWindow } from "@/ui/guild/GuildWindow";
import { CampScene } from "@/ui/camp/CampScene";
import { MorningCard } from "@/ui/camp/MorningCard";
import { HeroView, PersonWindow } from "@/ui/hero/HeroView";
import { Icon } from "@/ui/icons";
import { Dock, Hud, dockIcon, sectionOf, type Section } from "@/ui/Hud";
import { MapBoard } from "@/ui/MapBoard";
import { PlacePop } from "@/ui/PlacePop";
import { Book } from "@/ui/journal/Book";
import { FieldBook } from "@/ui/book/FieldBook";
import { isBook } from "@/ui/journal/tabs";
import { leaveTown, showCard, showInfo, useTown } from "@/game/town";
import { TownBoard } from "@/ui/town/TownBoard";
import { closeDungeon, failFight, finishFight, useDungeon } from "@/game/dungeon";
import { DungeonBoard } from "@/ui/dungeon/DungeonBoard";
import { BattleScreen } from "@/ui/battle/BattleScreen";
import { TownPanel, atGuildDoor } from "@/ui/town/TownPanel";
import { Places } from "@/ui/town/Places";
import { FirstSteps } from "@/ui/FirstSteps";
import { HeroPanel, NewWorld, emptyHero, heroSpec, type HeroForm } from "@/ui/NewWorld";
import { Sheet } from "@/ui/Sheet";
import { WindowBoundary } from "@/ui/WindowBoundary";
import { Barks } from "@/ui/Barks";
import { Parting } from "@/ui/party/Mates";
import { PlaceCard, PlacePeek, TalkView, clockText } from "@/ui/Panels";

// The window of a talk with one person or with the party: over the shade on a wide screen, the whole screen on a phone.
function TalkWindow({ phone }: { phone: boolean }) {
  const t = useT();
  return phone ? <PhoneTalk label={t("talk.tab.talk")} /> : (
    <GameWindow label={t("talk.tab.talk")} className="tk-window" shade="tk-shade" onClose={closeTalk}><TalkView /></GameWindow>
  );
}
function PhoneTalk({ label }: { label: string }) {
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, closeTalk);
  return (
    <div className="km-talksheet" role="dialog" aria-modal="true" aria-label={label} ref={box} tabIndex={-1}><div className="km-body"><TalkView /></div></div>
  );
}

// A notice on a parchment tag (the plain box looked soft). One that points at a place (a find) wears that
// place's own icon in a medallion and a "Show" button that selects it on the map; the thin line at the foot runs down with
// the time the notice stays (TOAST_MS).
function Toasts() {
  const t = useT();
  const g = useGame();
  if (!g.toasts.length) return null;
  return (
    <div className="km-toasts" role="status" aria-live="polite">
      {g.toasts.map((x) => {
        const place = x.place && g.st ? L.placeById(g.st, x.place) : null;
        return (
          <div key={x.id} className={`km-toast${place ? " find" : ""}`} style={{ ["--life" as string]: `${TOAST_MS}ms` }}>
            <span className="km-toast-ico" aria-hidden="true">{place ? <PlaceIcon kind={place.kind} id={place.id} /> : <Icon name="quill" size={20} line />}</span>
            <span className="km-toast-text">{x.text}</span>
            {place && (
              <button className="km-toast-go" onClick={() => { select(x.place!); dismissToast(x.id); }}>
                <Icon name="aim" size={15} line />
                <span>{t("log.show")}</span>
              </button>
            )}
            <button className="km-toast-x" onClick={() => dismissToast(x.id)} aria-label={t("town.close")}><Icon name="close" size={14} line /></button>
            <i className="km-toast-life" aria-hidden="true" />
          </div>
        );
      })}
    </div>
  );
}

function SectionBody({ section }: { section: Section }) {
  if (isBook(section)) return <Book tab={section} paged={false} />;
  if (section === "hero" || section === "party") return <HeroView phone section={section} />;
  if (section === "field") return <FieldBook paged={false} />;
  return <PlaceCard />;
}

// The party has died (only after a fight fought to the end): the world stays, the player picks what comes next. A new
// party in the same world opens the hero panel of the start screen; land builds that hero on the server.
function Fallen() {
  const t = useT();
  const g = useGame();
  const box = useRef<HTMLDivElement>(null);
  const [hero, setHero] = useState<HeroForm | null>(null);
  const [going, setGoing] = useState(false);
  useDialog(box, () => false); // the choice is the player's: nothing dismisses it
  useEffect(() => box.current?.focus(), [hero === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = fallenOf(g.st);
  const lang = g.st?.lang || "en";
  const go = async () => {
    if (!hero) return;
    setGoing(true);
    await restartAfterDeath(heroSpec(hero));
    setGoing(false);
  };
  return (
    <div className="km-modal" role="dialog" aria-modal="true" aria-label={t("dead.title")}>
      <div className={`km-dialog${hero ? " km-fallen-hero" : " wood"}`} ref={box} tabIndex={-1}>
        <h2>{t("dead.title")}</h2>
        {!hero ? (
          <>
            {last && (
              <ul className="km-epitaph">
                {last.days !== null && <li><Icon name="clock" size={20} line /><span>{t("dead.days", { n: last.days })}</span></li>}
                <li><Icon name="loss" size={20} line /><span>{t(`dead.by.${last.by === "band" ? "band" : last.by === "beasts" ? "beasts" : last.by === "robbers" ? "robbers" : "other"}`, { name: bandName() })}{last.at ? ` · ${t("dead.near", { place: placeName(last.at) })}` : ""}</span></li>
                <li><Icon name="next" size={20} line /><span>{t("dead.stays")}</span></li>
              </ul>
            )}
            <p className="km-words">{t("dead.text")}</p>
            <div className="km-choices">
              <button className="btn cta" onClick={() => setHero(emptyHero())}>{t("dead.restart")}</button>
              <button className="btn" onClick={() => void leaveWorld("new")}>{t("dead.newWorld")}</button>
            </div>
          </>
        ) : (
          <>
            <HeroPanel hero={hero} setHero={setHero} lang={lang} making={going} title={t("dead.hero")} />
            <div className="km-choices">
              <button className="btn cta" disabled={going} onClick={() => void go()}>{t("dead.go")}</button>
              <button className="btn" disabled={going} onClick={() => setHero(null)}>{t("dead.back")}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function App() {
  const t = useT();
  const g = useGame();
  const phone = useIsPhone();
  const town = useTown();
  const dungeon = useDungeon();
  const [size, setSize] = useState<SheetStop>("peek");
  const [moreOpen, setMoreOpen] = useState(false);
  const [seenT, setSeenT] = useState<number | null>(null);
  const playing = g.phase === "ready" && !!g.st;
  const section: Section = g.tab;
  const talkOpen = playing && !!g.talk && !g.encounter;
  const sheetOpen = !town && size !== "peek" && section === "place" && !!g.selected;
  // in a town the phone's sheet comes up for a tapped card or the settlement's own name, and the board stays behind it
  const townSheet = !!town && (!!town.card || town.info || town.places);
  const log: any[] = playing ? g.st.log : [];
  const last = log.length ? log[log.length - 1] : null;
  const lastT = last ? last.t : 0;

  // the Journal's dot: entries since the Journal was last open (kept in the page, not saved)
  useEffect(() => {
    if (!playing) return setSeenT(null);
    if (seenT === null || section === "log") setSeenT(lastT);
  }, [playing, section, lastT, seenT]);
  const unseen = seenT !== null && lastT > seenT;

  // anything open over the map slows the world (store.ts, PANEL_SLOW): a section, a talk, a person's sheet, the board, a town card, the menu
  const panelOpen = playing && (section !== "place" || talkOpen || !!g.viewing || g.guildOpen || moreOpen || townSheet);
  useEffect(() => {
    setPanelOpen(panelOpen);
    return () => setPanelOpen(false);
  }, [panelOpen]);

  const closeTownSheet = () => {
    showCard(null);
    showInfo(false);
  };
  // the town closes when the party is no longer there: it left, it died or the world was dropped
  useEffect(() => {
    if (town && (!playing || g.st.dead || g.st.party.at[0] !== town.place.x || g.st.party.at[1] !== town.place.y)) leaveTown();
  }, [town, playing, g.st?.dead, g.st?.party.at[0], g.st?.party.at[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  // the dungeon closes when the party is no longer at its entrance place: it was carried out, it died or the world was dropped
  useEffect(() => {
    if (dungeon && (!playing || g.st.dead || g.st.party.at[0] !== dungeon.place.x || g.st.party.at[1] !== dungeon.place.y)) closeDungeon();
  }, [dungeon, playing, g.st?.dead, g.st?.party.at[0], g.st?.party.at[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  // the board hangs in the guild town: leaving it closes the window
  useEffect(() => {
    if (!town && g.guildOpen) closeGuild();
  }, [!!town, g.guildOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // the phone's back gesture closes the newest layer (an encounter that waits for a choice is a layer in Encounter.tsx)
  useBackClose(!!town, leaveTown);
  useBackClose(!!dungeon && !dungeon.fight, closeDungeon);
  useBackClose(townSheet, closeTownSheet);
  useBackClose(playing && section !== "place", () => setTab("place"));
  useBackClose(sheetOpen, () => setSize("peek"));

  // Escape closes the newest thing: a section, then the town's card and the town, or the chosen place's card. A window over
  // the game and the encounter take it for themselves
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || dialogOpen() || g.encounter) return;
      if (section !== "place") setTab("place");
      else if (townSheet) closeTownSheet();
      else if (town) leaveTown();
      else if (!phone && g.selected) select(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [phone, !!town, townSheet, section, g.selected, !!g.encounter]); // eslint-disable-line react-hooks/exhaustive-deps
  useSectionFocus(section, isBook, dockIcon);

  if (g.phase === "boot") return <div className="km-root"><p className="km-state">{t("boot.loading")}</p></div>;
  if (g.phase === "error") {
    return (
      <div className="km-root">
        <div className="km-state">
          <p>{t("boot.error")}</p>
          <p className="km-sub">{g.error}</p>
          <button className="btn cta" onClick={() => void boot()}>{t("boot.retry")}</button>
        </div>
      </div>
    );
  }
  if (!playing) return <div className="km-root"><WindowBoundary><NewWorld /></WindowBoundary></div>;

  const mode: SheetStop | null = section !== "place" ? "full" : town ? (townSheet ? (size === "full" ? "full" : "half") : null) : g.selected ? (sheetOpen ? size : "peek") : null;
  // a tap on the grip: a section closes back to the map, the place sheet goes peek <-> half (full -> peek)
  const grip = () => (section !== "place" ? setTab("place") : town ? closeTownSheet() : setSize(sheetOpen ? "peek" : "half"));
  const rest = (r: SheetRest) => {
    if (section !== "place") {
      if (r === "close") setTab("place");
      return;
    }
    if (town && (r === "close" || r === "peek")) {
      closeTownSheet();
      return setSize("peek");
    }
    if (r === "close") {
      setSize("peek");
      select(null);
    } else setSize(r);
  };
  // what a wide screen shows in the drawer; nothing there means the map keeps the whole width
  // the Hero and Party sections are a window of their own on a wide screen: the sheet and the inventory side by side
  const sheets = section === "hero" || section === "party";
  const heroWindow = !phone && sheets;
  // the Journal is a book in the middle of a wide screen
  const bookWindow = !phone && (isBook(section) || section === "field");
  // a tapped building, gate or townsman, and the town's own facts, open a window in the middle of a wide screen
  const townWindow = !phone && !!town && (!!town.card || town.info) && section === "place" && !talkOpen;
  const drawer = talkOpen ? null : section !== "place" && !sheets && !bookWindow ? "section" : townSheet && !town?.card && !town?.places && !townWindow && !heroWindow && !bookWindow ? "town" : null;
  const closeSection = () => setTab("place");
  const sectionName = t(sectionOf(section).label);
  const closeDrawer = () => (drawer === "section" ? closeSection() : closeTownSheet());
  const closeSheet = () => rest("close");
  const closeMore = () => setMoreOpen(false);

  return (
    <div className="km-root">
      <div className={`km-mid${phone ? " phone" : ""}${mode ? ` has-${mode}` : ""}${!phone && drawer ? " has-drawer" : ""}${sheets ? " has-hero" : ""}`}>
        {dungeon ? <DungeonBoard /> : town ? <TownBoard covered={phone && mode === "half"} phone={phone} /> : <MapBoard />}
        <Barks />
        <Hud phone={phone} hideMates={!!town || !!dungeon} />
        {phone && !town && section === "place" && !talkOpen && last && (
          <button className={`km-strip${unseen ? " new" : ""}`} onClick={() => setTab("log")} aria-label={t("log.open")}>
            <span className="km-sub">{clockText(last.t)}</span> {eventLine(last)}
          </button>
        )}
        {!phone && !town && !drawer && !heroWindow && !bookWindow && g.selected && (
          <WindowBoundary key={g.selected} onClose={() => select(null)}><PlacePop /></WindowBoundary>
        )}
        {bookWindow && (
          <WindowBoundary key={section} onClose={closeSection}>
            <aside className="bk-window" data-section="" tabIndex={-1} aria-label={sectionName}>
              {isBook(section) ? <Book tab={section} paged onClose={closeSection} /> : <FieldBook paged onClose={closeSection} />}
            </aside>
          </WindowBoundary>
        )}
        {!phone && town?.places && section === "place" && !talkOpen && (
          <WindowBoundary onClose={closeTownSheet}><aside className="tw-places"><Places /></aside></WindowBoundary>
        )}
        {section === "place" && !talkOpen && !dungeon && !townSheet && (!!town || !g.selected) && !g.guildOpen && <FirstSteps phone={phone} />}
        {townWindow && (
          <WindowBoundary onClose={closeTownSheet}>
            <aside className="tw-window">
              <div className={`tw-plate${town && town.card && "building" in town.card && (town.plan.buildings.find((b: any) => b.id === (town.card as any).building)?.residents.length ?? 0) >= 3 ? "" : " small"}`}>
                <div className="tw-scroll"><TownPanel /></div>
              </div>
            </aside>
          </WindowBoundary>
        )}
        {heroWindow && (
          <WindowBoundary key={section} onClose={closeSection}>
            <aside className="hs-window wood" data-section="" tabIndex={-1} aria-label={sectionName}>
              <HeroView phone={false} section={section === "party" ? "party" : "hero"} onClose={closeSection} />
            </aside>
          </WindowBoundary>
        )}
        {!phone && drawer && (
          <WindowBoundary onClose={closeDrawer}>
            <aside className="km-drawer wood">
              <button className="km-x" onClick={closeDrawer} aria-label={t("town.close")}><Icon name="close" size={18} /></button>
              <div className="km-body">{drawer === "town" ? <TownPanel /> : <SectionBody section={section} />}</div>
            </aside>
          </WindowBoundary>
        )}
        {phone && mode && (
          <WindowBoundary key={section} onClose={closeSheet}>
            <Sheet
              mode={mode}
              stops={section === "place" ? ["peek", "half", "full"] : ["full"]}
              label={sectionName}
              gripLabel={mode === "peek" ? t("sheet.open") : t("sheet.close")}
              expanded={mode !== "peek"}
              onTap={grip}
              onRest={rest}
              peek={<PlacePeek onOpen={() => setSize("half")} />}
              body={town && section === "place" ? <TownPanel /> : <SectionBody section={section} />}
            />
          </WindowBoundary>
        )}
        {!(phone && talkOpen) && <Dock section={section} unseen={unseen} moreOpen={moreOpen} onMore={() => setMoreOpen(true)} />}
      </div>
      {talkOpen && <WindowBoundary onClose={closeTalk}><TalkWindow phone={phone} /></WindowBoundary>}
      {town && g.guildOpen && (
        <WindowBoundary onClose={closeGuild}><GuildWindow atDoor={atGuildDoor(town)} /></WindowBoundary>
      )}
      {g.campOpen && !g.st.party.rest && <WindowBoundary onClose={closeCamp}><CampScene /></WindowBoundary>}
      {g.morning && !g.encounter && <WindowBoundary onClose={dismissMorning}><MorningCard /></WindowBoundary>}
      {g.viewing && (
        <WindowBoundary onClose={closeSheetView}><PersonWindow who={g.viewing} phone={phone} /></WindowBoundary>
      )}
      <Toasts />
      <DiceRoll />
      {moreOpen && <WindowBoundary onClose={closeMore}><MoreWindow phone={phone} onClose={closeMore} /></WindowBoundary>}
      {g.encounter && (
        <WindowBoundary onClose={g.encounter.phase === "outcome" ? closeEncounter : undefined}>
          <Encounter />
        </WindowBoundary>
      )}
      {dungeon?.fight && !g.encounter && (
        <WindowBoundary><BattleScreen onDone={finishFight} onFail={failFight} /></WindowBoundary>
      )}
      <WindowBoundary><Parting /></WindowBoundary>
      {g.st.dead && !g.encounter && <WindowBoundary><Fallen /></WindowBoundary>}
    </div>
  );
}

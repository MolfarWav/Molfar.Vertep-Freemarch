// The shell of the game (the design notes, "the expedition"): the map fills the screen and everything else floats
// over it. The party and the clock on top, the dock at the bottom; a place card, a section or a talk takes screen room
// only while it is wanted (a card beside the place or a drawer on a wide screen, a sheet on a phone). The two
// full-screen states (no world yet, encounter pause) and the toasts are kept from the first slice.
// The phone's sheet and back gesture follow MolfarWav/Molfar.Vertep-Roleplay 3dc6ed0 and
// MolfarWav/Molfar.Vertep-Social d319e90: the ideas, not the code.
import { useEffect, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { PlaceIcon } from "@/lib/icons";
import { TOAST_MS, boot, closeCamp, closeEncounter, dismissMorning, closeGuild, closeSheetView, closeTalk, dismissToast, leaveWorld, eventLine, restartAfterDeath, select, setPanelOpen, setTab, useGame } from "@/game/store";
import { langPinned, setLangChoice, useLangChoice, useT, type LangChoice } from "@/lib/i18n";
import { Models } from "@/ui/ModelSettings";
import { TalkStyle } from "@/ui/TalkStyle";
import { DexAdmin } from "@/ui/dex/DexAdmin";
import type { SheetRest, SheetStop } from "@/lib/sheet-snap";
import { setThemeChoice, themePinned, useThemeChoice, type ThemeChoice } from "@/lib/theme";
import { useBackClose } from "@/lib/use-back-close";
import { useIsPhone } from "@/lib/use-phone";
import { setDice, showDice, useDiceOn } from "@/game/dice";
import { STYLES, setPortraitStyle, usePortraitStyle } from "@/ui/talk/art";
import { DiceRoll } from "@/ui/dice/DiceRoll";
import { Encounter } from "@/ui/Encounter";
import { GuildWindow } from "@/ui/guild/GuildWindow";
import { CampScene } from "@/ui/camp/CampScene";
import { MorningCard } from "@/ui/camp/MorningCard";
import { HeroView, PersonWindow } from "@/ui/hero/HeroView";
import { Icon } from "@/ui/icons";
import { downloadRoleplayPackage } from "@/ui/export-roleplay";
import { Dock, Hud, type Section } from "@/ui/Hud";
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
import { HeroPanel, NewWorld, emptyHero, heroSpec, type HeroForm } from "@/ui/NewWorld";
import { Sheet } from "@/ui/Sheet";
import { WindowBoundary } from "@/ui/WindowBoundary";
import { Barks } from "@/ui/Barks";
import { Parting } from "@/ui/party/Mates";
import { PlaceCard, PlacePeek, TalkView, clockText } from "@/ui/Panels";

// The window of a talk with one person. Escape and the back gesture are the shell's own (`talkOpen` below); a tap on the
// shade leaves the talk, and focus returns to what was focused before.
function TalkWindow() {
  const t = useT();
  const g = useGame();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className="km-modal tk-shade" onClick={(e) => { if (e.target === e.currentTarget) closeTalk(); }}>
      <div className="tk-window" role="dialog" aria-modal="true" aria-label={t("talk.tab.talk")} ref={box} tabIndex={-1}>
        <TalkView />
      </div>
    </div>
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

// One row of Settings: a label and a group of choices, the current one pressed. `pinned`: the page address fixes it.
function Choice<T extends string>({ label, value, options, pinned, onPick }: { label: string; value: T; options: { id: T; text: string }[]; pinned: boolean; onPick: (v: T) => void }) {
  const t = useT();
  return (
    <div className="km-setting">
      <span className="km-sub">{label}</span>
      <div className="km-seg" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} className={`btn${value === o.id ? " on" : ""}`} aria-pressed={value === o.id} disabled={pinned} onClick={() => onPick(o.id)}>
            {o.text}
          </button>
        ))}
      </div>
      {pinned && <span className="km-note">{t("settings.pinned")}</span>}
    </div>
  );
}

// The dice of a roll can be turned off; "try" throws a pair that decides nothing, to see how they look.
function DiceSetting() {
  const t = useT();
  const on = useDiceOn();
  return (
    <>
      <Choice<"on" | "off">
        label={t("settings.dice")}
        value={on ? "on" : "off"}
        pinned={false}
        onPick={(v) => setDice(v === "on")}
        options={[
          { id: "on", text: t("settings.dice.on") },
          { id: "off", text: t("settings.dice.off") },
        ]}
      />
      {on && <button type="button" className="btn" onClick={() => {
        const dice = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
        showDice({ what: "try", dice, mod: 0, total: dice[0] + dice[1] });
      }}>{t("settings.dice.try")}</button>}
    </>
  );
}

// The finish of the talk portraits, while two are under test: the original, 1 idealised, 2 anime.
function PortraitSetting() {
  const t = useT();
  const now = usePortraitStyle();
  if (STYLES.length < 2) return null;
  return (
    <Choice<string>
      label={t("settings.portraits")}
      value={now}
      pinned={false}
      onPick={setPortraitStyle}
      options={STYLES.map((id) => ({ id, text: t(`settings.portraits.${id}`) }))}
    />
  );
}

// The encyclopedia's admin screen: a quiet button at the end of Settings. Its Escape closes it alone, not
// the More card around it.
function DexButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="km-dex" onKeyDown={(e) => { if (open && e.key === "Escape") e.stopPropagation(); }}>
      <button type="button" className="btn" onClick={() => setOpen(true)}>{t("dex.open")}</button>
      {open && <DexAdmin onClose={() => setOpen(false)} />}
    </div>
  );
}

// Settings: theme and language. "Auto" follows the engine's shell, as before a choice was made.
function Settings() {
  const t = useT();
  const theme = useThemeChoice();
  const lang = useLangChoice();
  // a value fixed by the page address shows as the pressed one
  const themeFixed = themePinned();
  const langFixed = langPinned();
  return (
    <div className="km-settings">
      <Choice<ThemeChoice>
        label={t("settings.theme")}
        value={themeFixed ?? theme}
        pinned={!!themeFixed}
        onPick={setThemeChoice}
        options={[
          { id: "auto", text: t("settings.auto") },
          { id: "vertep", text: t("settings.vertep") },
          { id: "dark", text: t("settings.dark") },
          { id: "light", text: t("settings.light") },
        ]}
      />
      <Choice<LangChoice>
        label={t("settings.lang")}
        value={langFixed ?? lang}
        pinned={!!langFixed}
        onPick={setLangChoice}
        options={[
          { id: "auto", text: t("settings.auto") },
          { id: "en", text: "English" },
          { id: "uk", text: "Українська" },
        ]}
      />
      <DiceSetting />
      <PortraitSetting />
      <Models />
      <TalkStyle />
      <DexButton />
    </div>
  );
}

// More: Settings, the saved worlds, a new world and the export to Roleplay. Leaving for either saves this world and keeps it (several worlds side by side), so nothing asks first. A bottom sheet on a phone, a small card above the dock on desktop.
function MoreMenu({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [settings, setSettings] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const exportNow = async () => {
    setExporting(true);
    setExportNote("");
    try {
      await downloadRoleplayPackage();
    } catch (e) {
      setExportNote(t("hero.export.failed", { why: String((e as Error)?.message || e) }));
    } finally {
      setExporting(false);
    }
  };
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className="km-modal km-more" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className={`km-dialog${settings ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={t("nav.more")} ref={box} tabIndex={-1}>
        <h2>{t("nav.more")}</h2>
        <div className="km-tiles">
          <button className="km-tile" data-h="settings" onClick={() => setSettings(!settings)} aria-expanded={settings}>
            <span className="km-ico"><Icon name="settings" /></span>
            <span>{t("nav.settings")}</span>
          </button>
          <button className="km-tile" data-h="worlds" onClick={() => { onClose(); void leaveWorld("list"); }}>
            <span className="km-ico"><Icon name="map" /></span>
            <span>{t("log.worlds")}</span>
          </button>
          <button className="km-tile" data-h="newworld" onClick={() => { onClose(); void leaveWorld("new"); }}>
            <span className="km-ico"><Icon name="newworld" /></span>
            <span>{t("log.newWorld")}</span>
          </button>
          <button className="km-tile" data-h="export" disabled={exporting} title={t("hero.export.how")} onClick={() => void exportNow()}>
            <span className="km-ico"><Icon name="export" /></span>
            <span>{exporting ? t("hero.export.busy") : t("hero.export.go")}</span>
          </button>
        </div>
        {exportNote && <p className="km-note">{exportNote}</p>}
        {settings && <Settings />}
      </div>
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
  useEffect(() => box.current?.focus(), [hero === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const lang = g.st?.lang || "en";
  const go = async () => {
    if (!hero) return;
    setGoing(true);
    await restartAfterDeath(heroSpec(hero));
    setGoing(false);
  };
  return (
    <div className="km-modal" role="dialog" aria-modal="true" aria-label={t("dead.title")}>
      <div className={`km-dialog${hero ? " km-fallen-hero" : ""}`} ref={box} tabIndex={-1}>
        <h2>{t("dead.title")}</h2>
        {!hero ? (
          <>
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
  // a window of its own over the game takes Escape for itself
  const windowOpen = !!g.viewing || g.guildOpen || g.campOpen || !!g.morning;
  const sheetOpen = !town && size !== "peek" && section === "place" && !!g.selected;
  // in a town the phone's sheet comes up for a tapped card or the settlement's own name, and the board stays behind it
  const townSheet = !!town && (!!town.card || town.info);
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
  useEffect(() => {
    if (!town) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || g.talk || g.encounter || windowOpen) return;
      if (townSheet) closeTownSheet();
      else leaveTown();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [!!town, townSheet, !!g.talk, !!g.encounter, windowOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // the phone's back gesture closes the newest layer (an encounter that waits for a choice is a layer in Encounter.tsx)
  useBackClose(!!town, leaveTown);
  useBackClose(!!dungeon && !dungeon.fight, closeDungeon);
  useBackClose(townSheet, closeTownSheet);
  useBackClose(talkOpen, closeTalk);
  useBackClose(moreOpen, () => setMoreOpen(false));
  useBackClose(playing && section !== "place", () => setTab("place"));
  useBackClose(sheetOpen, () => setSize("peek"));

  // Escape closes what the wide screen opened over the map (the town and the encounter have their own)
  useEffect(() => {
    if (phone || town) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || g.encounter || moreOpen || windowOpen) return;
      if (talkOpen) closeTalk();
      else if (section !== "place") setTab("place");
      else if (g.selected) select(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [phone, !!town, talkOpen, section, g.selected, !!g.encounter, moreOpen, windowOpen]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // a talk, with one person or with the whole party, is a window in the middle of a wide screen
  const talkWindow = talkOpen && !phone;
  // the Journal is a book in the middle of a wide screen
  const bookWindow = !phone && (isBook(section) || section === "field");
  // a tapped building, gate or townsman, and the town's own facts, open a window in the middle of a wide screen
  const townWindow = !phone && !!town && (!!town.card || town.info) && section === "place" && !talkOpen;
  const drawer = talkWindow ? null : talkOpen ? "talk" : section !== "place" && !sheets && !bookWindow ? "section" : townSheet && !town?.card && !townWindow && !heroWindow && !bookWindow ? "town" : null;
  const closeSection = () => setTab("place");
  const closeDrawer = () => (drawer === "section" ? closeSection() : closeTownSheet());
  const closeSheet = () => rest("close");
  const closeMore = () => setMoreOpen(false);

  return (
    <div className="km-root">
      <div className={`km-mid${phone ? " phone" : ""}${mode ? ` has-${mode}` : ""}${!phone && drawer ? " has-drawer" : ""}${sheets ? " has-hero" : ""}`}>
        {dungeon ? <DungeonBoard /> : town ? <TownBoard covered={phone && mode === "half"} /> : <MapBoard />}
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
            <aside className="bk-window">
              {isBook(section) ? <Book tab={section} paged onClose={closeSection} /> : <FieldBook paged onClose={closeSection} />}
            </aside>
          </WindowBoundary>
        )}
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
            <aside className="hs-window km-glass">
              <HeroView phone={false} section={section === "party" ? "party" : "hero"} onClose={closeSection} />
            </aside>
          </WindowBoundary>
        )}
        {!phone && drawer && (
          <WindowBoundary onClose={drawer === "talk" ? closeTalk : closeDrawer}>
            <aside className="km-drawer km-glass">
              {drawer !== "talk" && <button className="km-x" onClick={closeDrawer} aria-label={t("town.close")}><Icon name="close" size={18} /></button>}
              <div className="km-body">{drawer === "talk" ? <TalkView /> : drawer === "town" ? <TownPanel /> : <SectionBody section={section} />}</div>
            </aside>
          </WindowBoundary>
        )}
        {phone && mode && (
          <WindowBoundary key={section} onClose={closeSheet}>
            <Sheet
              mode={mode}
              stops={section === "place" ? ["peek", "half", "full"] : ["full"]}
              label={t("nav.sections")}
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
      {talkWindow && <WindowBoundary onClose={closeTalk}><TalkWindow /></WindowBoundary>}
      {phone && talkOpen && (
        <WindowBoundary onClose={closeTalk}>
          <div className="km-talksheet"><div className="km-body"><TalkView /></div></div>
        </WindowBoundary>
      )}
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
      {moreOpen && <WindowBoundary onClose={closeMore}><MoreMenu onClose={closeMore} /></WindowBoundary>}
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

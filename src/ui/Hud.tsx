// What floats over the map (UI plan 003, "the expedition"): who the party is (top left), the clock (top centre) and
// the dock (bottom). On a phone the first two are one pill. Nothing here takes a strip of the screen to itself.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import * as L from "@/shared/land.js";
import { loadPictures, usePictures } from "@/game/pictures";
import { heroTodo } from "@/game/hero";
import { SAVE_ID, camp, isNight, openSheet, pauseGame, play, provinceName, retrySave, setSpeed, setTab, skipRest, useGame, wake } from "@/game/store";
import { useT } from "@/lib/i18n";
import { xpView } from "@/lib/xp";
import { bustSvg, faceOf } from "@/ui/battle/art";
import { standee } from "@/ui/hero/standee";
import { PartyCard } from "@/ui/PartyCard";
import { useMateFaces } from "@/ui/faces";
import { Icon, type IconName } from "@/ui/icons";
import { CampIcon } from "@/ui/camp/CampIcon";
import { isBook, type BookTab } from "@/ui/journal/tabs";
import { bookEntries, bookUnseen, isPersonKey, seedSeen, seenLevels } from "@/game/field-book";
import { seenKey } from "@/ui/book/FieldBook";

export type Section = "place" | "hero" | "party" | "field" | BookTab;
// The sections, in dock order. A new one is one more entry here.
export const SECTIONS: { id: Section; label: string; icon: IconName; title?: string }[] = [
  { id: "place", label: "nav.map", icon: "map" },
  { id: "hero", label: "nav.hero", icon: "hero" },
  { id: "party", label: "nav.party", icon: "party" },
  { id: "log", label: "nav.journal", icon: "journal" },
  { id: "field", label: "nav.book", icon: "book" },
];

/** The dock's button of a section; the Journal's pages share one. */
export const sectionOf = (s: string) => SECTIONS.find((x) => x.id === s) ?? SECTIONS.find((x) => x.id === (isBook(s) ? "log" : "place"))!;
export const dockIcon = (s: string): string => sectionOf(s).icon;

const two = (n: number) => String(n).padStart(2, "0");

/** The pictures the player gave the party; read again when an encounter (and so the battle screen) ends. */
function useHudPictures(busy: boolean): Record<string, string> {
  useEffect(() => {
    if (!busy) void loadPictures(SAVE_ID).catch(() => undefined); // the initials stand in
  }, [busy]);
  return usePictures();
}

/** A round portrait: the battle screen's own picture of this person, else the first letter of the name. */
export function Face({ who, name, pictures, bust }: { who: string; name: string; pictures: Record<string, string>; bust?: string | null }) {
  const art = faceOf({ cmd: true, side: "us", who }, pictures);
  if (!art && bust) return <span className="km-face bust" aria-hidden="true" dangerouslySetInnerHTML={{ __html: bust }} />;
  return art ? (
    <svg className="km-face" viewBox="-13 -27 26 26" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />
  ) : (
    <span className="km-face" aria-hidden="true">{name.slice(0, 1)}</span>
  );
}

function useClock() {
  const t = useT();
  const g = useGame();
  const st = g.st;
  const c = L.clockOf(st.clock.t, L.RULES.clockSteps[st.speed] || L.RULES.clockStep); // the shown clock moves in steps (by speed), so its digits do not race
  const running = st.speed > 0 && !st.pause && !g.encounter;
  const blocked = !!g.encounter || g.saveState === "error";
  const rest = st.party.rest;
  const until = rest ? L.clockOf(rest.until) : null;
  const notes = [
    rest && until ? t(rest.kind === "inn" ? "rest.atInn" : "rest.camping", { h: `${two(until.hour)}:${two(until.minute)}` }) : "",
    isNight(st.clock.t) ? t("top.night") : "",
    g.wordsPending ? t("top.words") : "",
    g.saveState === "saving" ? t("top.saving") : "",
  ].filter(Boolean);
  return { t, g, st, c, running, blocked, notes, time: `${two(c.hour)}:${two(c.minute)}`, night: isNight(st.clock.t) };
}

// Play or pause and the three speeds, in one capsule: every choice in sight, one tap each.
function ClockButtons() {
  const { t, g, st, running, blocked } = useClock();
  return (
    <div className="km-clockbtns" role="group" aria-label={t("top.speeds")}>
      <button className="km-round km-play" disabled={blocked} onClick={running ? pauseGame : play} aria-pressed={running} aria-label={running ? t("top.pause") : t("top.play")}>
        <Icon name={running ? "pause" : "play"} />
      </button>
      {st.party.rest && (
        <button className={`km-round km-speed km-skip${g.fastRest ? " on" : ""}`} disabled={blocked || g.fastRest} onClick={skipRest} title={t("rest.skipHint")} aria-label={t("rest.skip")}>⏭</button>
      )}
      {[1, 2, 3].map((n) => (
        <button key={n} className={`km-round km-speed${st.speed === n ? " on" : ""}`} disabled={blocked} onClick={() => setSpeed(n)} aria-label={t("top.speed", { n })} aria-pressed={st.speed === n}>{n}×</button>
      ))}
    </div>
  );
}

function SaveFailed() {
  const t = useT();
  const g = useGame();
  if (g.saveState !== "error") return null;
  return <button className="km-warn" onClick={() => void retrySave()}>{t("top.saveFailed")} · {t("top.retry")}</button>;
}

function Vitals({ short }: { short?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const cap = (key: "vitals.hp") => !short && <small>{t(key)}</small>;
  const { party } = useGame().st;
  // below zero the bar fills again, red, from the other end
  const sta: number = party.stamina ?? L.RULES.stamina.max;
  return (
    <>
    <button type="button" className={`km-vitals${short ? "" : " capped"}`} onClick={() => setOpen(true)} aria-label={t("vitals.open")}>
      <span className="km-hp" title={t("top.hp", { a: party.hp, b: party.hpMax })}><Icon name="heart" size={15} />{party.hp}/{party.hpMax}{cap("vitals.hp")}</span>
      <span className={`km-sta${sta <= 0 ? " spent" : sta <= L.RULES.stamina.warn ? " warn" : ""}${sta < 0 ? " over" : ""}${party.rested ? " rested" : ""}`} title={t("top.sta", { a: Math.round(sta), b: L.RULES.stamina.max }) + (party.hungry ? ` · ${t("top.hungry")}` : "") + (party.rested ? ` · ${t("top.rested")}` : "")}>
        <CampIcon id="stamina" size={16} />
        <i aria-hidden="true"><b style={{ width: `${Math.round((Math.abs(sta) / L.RULES.stamina.max) * 100)}%` }} /></i>
        {party.hungry && <span className="km-hungry" role="img" aria-label={t("top.hungry")}><CampIcon id="hunger" size={18} /></span>}
        {cap("vitals.sta" as "vitals.hp")}
      </span>
      <Rations cap={cap("vitals.rations" as "vitals.hp")} />
      <span className="km-coins" title={t("top.coins", { n: party.purse })}><Icon name="coin" size={15} />{party.purse}{cap("vitals.coins" as "vitals.hp")}</span>
    </button>
    {open && <PartyCard onClose={() => setOpen(false)} />}
    </>
  );
}

// The party's rations: the count, amber when they cover fewer than `RULES.rations.low` days.
function Rations({ cap }: { cap: ReactNode }) {
  const t = useT();
  const st = useGame().st;
  const n: number = L.rationsOf(st), d: number = L.rationDays(st);
  return (
    <span className={`km-rations${d < L.RULES.rations.low ? " warn" : ""}`} title={t("top.rations", { n, d })}>
      <CampIcon id="provisions" size={16} />{n}{cap}
    </span>
  );
}

function HeroRing({ pictures }: { pictures: Record<string, string> }) {
  const t = useT();
  const g = useGame();
  const { party } = g.st;
  // no portrait yet: the bust of the figure the hero stands as, never the province's letter
  const mini = pictures["mini:hero"];
  const bust = useMemo(() => bustSvg(standee(g.st, "hero", party.name || ""), pictures), [party.sheet?.calling, party.kit?.worn?.weapon?.base, party.sex, mini]); // eslint-disable-line react-hooks/exhaustive-deps
  const pct = party.hpMax ? Math.round((party.hp / party.hpMax) * 100) : 0;
  return (
    <span className="km-ring" style={{ ["--hp" as string]: `${pct}%` }}>
      <Face who="hero" name={party.name || t("battle.hero")} pictures={pictures} bust={bust} />
    </span>
  );
}

export function Hud({ phone, hideMates }: { phone: boolean; hideMates: boolean }) {
  const { t, g, st, c, notes, time, night } = useClock();
  useMateFaces(); // a companion's painted face stands wherever their picture does
  const pictures = useHudPictures(!!g.encounter);
  const xp = xpView(st.party.xp ?? 0);
  const rank = t("top.rank", { rank: xp.rank, level: xp.level });
  const bar = (
    <i className="km-xpbar" role="progressbar" title={xp.max ? t("top.xpMax") : t("top.xp", { a: xp.into, b: xp.need })} aria-label={t("top.xp", { a: xp.into, b: xp.need })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={xp.pct}><b style={{ width: `${xp.pct}%` }} /></i>
  );

  if (phone) {
    return (
      <header className="km-hud phone">
        <div className="km-glass km-pill">
          <HeroRing pictures={pictures} />
          <div className="km-pilltext" aria-live="polite">
            <strong>{t("clock", { d: c.day, h: two(c.hour), m: two(c.minute) })}</strong>
            <span className="km-pillrow">
              <Vitals short />
              <span className="km-sub km-pillrank" title={rank}>{xp.rank} · {xp.level}</span>
            </span>
            {bar}
            {notes.length > 0 && <span className="km-sub km-ellipsis">{notes.join(" · ")}</span>}
          </div>
          <SaveFailed />
          <ClockButtons />
        </div>
      </header>
    );
  }

  return (
    <>
      <header className="km-hud">
        <div className="km-glass km-hero">
          <HeroRing pictures={pictures} />
          <div className="km-herotext">
            <strong>{rank}</strong>
            {bar}
            <Vitals />
          </div>
        </div>
        <div className="km-glass km-dial">
          <span className="km-sun"><Icon name={night ? "moon" : "sun"} size={26} /></span>
          <div className="km-dialtext" aria-live="polite">
            <strong>{t("top.day", { d: c.day })}</strong>
            <span className="km-sub" title={[time, provinceName(), ...notes].filter(Boolean).join(" · ")}>{[time, provinceName(), ...notes].filter(Boolean).join(" · ")}</span>
          </div>
          <SaveFailed />
          <ClockButtons />
        </div>
      </header>
      {!hideMates && (
        <div className="km-mates">
          {(L.companionsOf(st) as { who: string; name: string; type: string }[]).map((m) => (
            <button key={m.who} className="km-ring small" onClick={() => openSheet(m.who)} aria-label={m.name} title={m.name}>
              <Face who={m.who} name={m.name} pictures={pictures} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function Dock({ section, unseen, moreOpen, onMore }: { section: Section; unseen: boolean; moreOpen: boolean; onMore: () => void }) {
  const t = useT();
  const g = useGame();
  const resting = !!g.st.party.rest;
  const blocked = !!g.encounter || g.saveState === "error";
  const jobs = g.st.guild?.board.filter((c: any) => c.taken && !c.done).length ?? 0; // the Journal's count: jobs on hand
  const todo = heroTodo(g.st); // the Hero's count: points to spend and perks to choose
  const bookKey = seenKey(g.st);
  const written = bookEntries(g.st);
  seedSeen(bookKey, written); // before the first dot: what an old save already has is not news
  const shown = seenLevels(bookKey);
  const fresh = section !== "field" && bookUnseen(written.filter((e) => !isPersonKey(e.key)), shown); // Knowledge's dot: a new entry or level in any section
  const freshPeople = !isBook(section) && bookUnseen(written.filter((e) => isPersonKey(e.key)), shown); // the people's are the Journal's
  const item = (key: string, icon: IconName, label: string, on: boolean, onClick: () => void, extra: { dot?: boolean; count?: number; disabled?: boolean; title?: string } = {}) => (
    <button key={key} title={extra.title} data-h={icon === "wake" ? "camp" : icon} className={on ? "on" : ""} aria-current={on ? "page" : undefined} disabled={extra.disabled} onClick={onClick}>
      <span className="km-ico">
        <Icon name={icon} size={32} />
        {extra.dot && <i className="km-dot" aria-hidden="true" />}
        {!!extra.count && <i className="km-count" aria-hidden="true">{extra.count}</i>}
      </span>
      <span>{label}</span>
    </button>
  );
  return (
    <nav className="km-dock km-glass" aria-label={t("nav.sections")}>
      {SECTIONS.map((s) => item(s.id, s.icon, t(s.label), !moreOpen && (section === s.id || (s.id === "log" && isBook(section))), () => setTab(s.id), { dot: (s.id === "log" && ((section !== "log" && unseen) || freshPeople)) || (s.id === "field" && fresh), count: s.id === "log" ? jobs : s.id === "hero" ? todo : 0, title: s.title ? t(s.title as any) : undefined }))}
      {resting ? item("wake", "wake", t("rest.wake"), false, wake) : item("camp", "camp", t("rest.camp"), false, camp, { disabled: blocked })}
      {item("more", "more", t("nav.more"), moreOpen, onMore)}
    </nav>
  );
}

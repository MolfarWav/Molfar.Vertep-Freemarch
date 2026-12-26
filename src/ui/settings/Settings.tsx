// More: the settings and the worlds. A flat window with its sections on the left; on a phone the
// sections are a list and each opens over it. The words are the player's; what only a tinkerer needs is under "Advanced".
// It is the game's system, not its world, so it keeps the theme's plain surfaces (the design notes).
import { useEffect, useState, type ReactNode } from "react";
import { leaveWorld } from "@/game/store";
import { setDice, showDice, useDiceOn } from "@/game/dice";
import { setSpice, spice, type Spice } from "@/game/heart";
import { questMode, setQuestMode, type QuestMode } from "@/game/quest";
import { langPinned, setLangChoice, useLangChoice, useT, type LangChoice } from "@/lib/i18n";
import { getModels, putTune, type ModelTune } from "@/lib/models";
import { TEXT_SIZES, setTextSize, useTextSize } from "@/lib/text-size";
import { setThemeChoice, themePinned, useThemeChoice, type ThemeChoice } from "@/lib/theme";
import { useBackClose } from "@/lib/use-back-close";
import { DexAdmin } from "@/ui/dex/DexAdmin";
import { downloadRoleplayPackage } from "@/ui/export-roleplay";
import { GameWindow } from "@/ui/GameWindow";
import { Icon, type IconName } from "@/ui/icons";
import { Models } from "@/ui/ModelSettings";
import { STYLES, setPortraitStyle, usePortraitStyle } from "@/ui/talk/art";
import { TalkStyle } from "@/ui/TalkStyle";
import { Row, Seg } from "./Row";
import { RICH, richOf, withRich } from "./tune";
import "./settings.css";

const SECTIONS = ["game", "look", "talk", "models", "worlds"] as const;
type Part = (typeof SECTIONS)[number];
const ICON: Record<Part, IconName> = { game: "settings", look: "sun", talk: "talk", models: "sheet", worlds: "map" };

export function MoreWindow({ phone, onClose }: { phone: boolean; onClose: () => void }) {
  const t = useT();
  const [part, setPart] = useState<Part | null>(phone ? null : "game");
  const [style, setStyle] = useState(false); // the talk style, a screen of its own inside Talks
  const inner = style || (phone && part !== null);
  const back = () => (style ? setStyle(false) : setPart(null));
  const pick = (p: Part) => { setStyle(false); setPart(p); };
  const at = part ?? (phone ? null : "game");
  const title = style ? t("talk.title") : at ? t(`set.${at}`) : t("nav.more");
  return (
    <GameWindow label={title} className={`km-dialog st${phone ? " phone" : ""}`} shade="km-more" onClose={() => (inner ? back() : onClose())}>
      {phone && part && <BackLayer key="part" back={() => setPart(null)} />}
      {style && <BackLayer key="style" back={() => setStyle(false)} />}
      {!phone && (
        <nav className="st-nav" aria-label={t("nav.settings")}>
          {SECTIONS.map((p) => (
            <button key={p} type="button" className={at === p ? "on" : ""} aria-current={at === p ? "page" : undefined} onClick={() => pick(p)}>
              <Icon name={ICON[p]} size={20} line />{t(`set.${p}`)}
            </button>
          ))}
        </nav>
      )}
      <section className="st-page">
        <header className="st-head">
          {inner && <button type="button" className="btn ib st-back" onClick={back} aria-label={t("set.back")}><Icon name="next" size={18} /></button>}
          <h2>{title}</h2>
          <button type="button" className="st-x" onClick={onClose} aria-label={t("town.close")}><Icon name="close" size={18} /></button>
        </header>
        <div className="st-body" key={style ? "style" : at ?? "list"}>
          {style ? <TalkStyle />
            : at === null ? <PhoneList onPick={pick} onClose={onClose} />
            : at === "game" ? <GamePart />
            : at === "look" ? <LookPart />
            : at === "talk" ? <TalkPart onStyle={() => setStyle(true)} />
            : at === "models" ? <Models />
            : <WorldsPart onClose={onClose} />}
        </div>
      </section>
    </GameWindow>
  );
}

/** A screen inside the window has its own step of the phone's back gesture. */
function BackLayer({ back }: { back: () => void }) {
  useBackClose(true, back);
  return null;
}

function Advanced({ children }: { children: ReactNode }) {
  const t = useT();
  return <details className="st-adv"><summary>{t("set.advanced")}</summary>{children}</details>;
}

/** The phone's first screen: every section, and the worlds' own steps, one tap away. */
function PhoneList({ onPick, onClose }: { onPick: (p: Part) => void; onClose: () => void }) {
  const t = useT();
  const ex = useExport();
  const line = (key: string, icon: IconName, title: string, note: string, run: () => void, disabled = false) => (
    <button key={key} type="button" className="st-line" disabled={disabled} onClick={run}>
      <Icon name={icon} size={24} line />
      <span><strong>{title}</strong><small className="km-sub">{note}</small></span>
      <Icon name="next" size={16} />
    </button>
  );
  return (
    <>
      {SECTIONS.filter((p) => p !== "worlds").map((p) => line(p, ICON[p], t(`set.${p}`), t(`set.${p}.sub`), () => onPick(p)))}
      {line("list", "map", t("log.worlds"), t("set.worldsNote"), () => { onClose(); void leaveWorld("list"); })}
      {line("new", "gate", t("log.newWorld"), t("set.newNote"), () => { onClose(); void leaveWorld("new"); })}
      {line("export", "export", t("hero.export.go"), ex.busy ? t("hero.export.busy") : t("set.exportNote"), ex.run, ex.busy)}
      {ex.note && <p className="km-note" role="status">{ex.note}</p>}
    </>
  );
}

function useExport(): { busy: boolean; note: string; run: () => void } {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const go = async () => {
    setBusy(true);
    setNote("");
    try {
      await downloadRoleplayPackage();
    } catch (e) {
      setNote(t("hero.export.failed", { why: String((e as Error)?.message || e) }));
    } finally {
      setBusy(false);
    }
  };
  return { busy, note, run: () => void go() };
}

function GamePart() {
  const t = useT();
  const dice = useDiceOn();
  const portrait = usePortraitStyle();
  const [dex, setDex] = useState(false);
  return (
    <>
      <Row title={t("settings.dice")} note={t("set.diceNote")}>
        <Seg<"on" | "off"> label={t("settings.dice")} value={dice ? "on" : "off"} onPick={(v) => setDice(v === "on")} options={(["on", "off"] as const).map((id) => ({ id, text: t(`settings.dice.${id}`) }))} />
        {/* a pair that decides nothing, to see how they look */}
        {dice && <button type="button" className="link" onClick={() => {
          const d = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
          showDice({ what: "try", dice: d, mod: 0, total: d[0] + d[1] });
        }}>{t("settings.dice.try")}</button>}
      </Row>
      {STYLES.length > 1 && (
        <Row title={t("settings.portraits")} note={t("set.portraitsNote")}>
          <Seg<string> label={t("settings.portraits")} value={portrait} onPick={setPortraitStyle} options={STYLES.map((id) => ({ id, text: t(`settings.portraits.${id}`) }))} />
        </Row>
      )}
      <Advanced>
        <Row title={t("dex.open")} note={t("set.dexNote")}><button type="button" className="btn" onClick={() => setDex(true)}>{t("set.open")}</button></Row>
      </Advanced>
      {dex && <DexAdmin onClose={() => setDex(false)} />}
    </>
  );
}

// "Auto" follows the engine's shell, as before a choice was made. A value the page's address fixes shows pressed.
function LookPart() {
  const t = useT();
  const theme = useThemeChoice();
  const lang = useLangChoice();
  const text = useTextSize();
  const themeFixed = themePinned();
  const langFixed = langPinned();
  return (
    <>
      <Row title={t("settings.theme")} note={themeFixed ? t("settings.pinned") : t("set.themeNote")}>
        <Seg<ThemeChoice> label={t("settings.theme")} value={themeFixed ?? theme} disabled={!!themeFixed} onPick={setThemeChoice} options={(["auto", "vertep", "dark", "light"] as const).map((id) => ({ id, text: t(`settings.${id}`) }))} />
      </Row>
      <Row title={t("settings.lang")} note={langFixed ? t("settings.pinned") : t("set.langNote")}>
        <Seg<LangChoice> label={t("settings.lang")} value={langFixed ?? lang} disabled={!!langFixed} onPick={setLangChoice} options={[{ id: "auto", text: t("settings.auto") }, { id: "en", text: "English" }, { id: "uk", text: "Українська" }]} />
      </Row>
      <Row title={t("set.text")} note={t("set.textNote")}>
        <Seg label={t("set.text")} value={text} onPick={setTextSize} options={TEXT_SIZES.map((id) => ({ id, text: t(`set.text.${id}`) }))} />
      </Row>
    </>
  );
}

function TalkPart({ onStyle }: { onStyle: () => void }) {
  const t = useT();
  const [tune, setTune] = useState<ModelTune | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<QuestMode>(questMode()); // read when a job is taken
  const [heat, setHeat] = useState<Spice>(spice());
  useEffect(() => {
    let live = true;
    getModels().then((m) => live && setTune(m.tune ?? { think: "off", room: 1, context: 1, keep: 0 })).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, []);
  const save = (next: ModelTune) => {
    setTune(next);
    setFailed(false);
    putTune(next).then((r) => r.tune && setTune(r.tune)).catch(() => setFailed(true));
  };
  const rich = tune && richOf(tune);
  const times = ([1, 2, 4] as const).map((id) => ({ id, text: `×${id}` }));
  return (
    <>
      {failed && <p className="km-note" role="status">{t("set.failed")}</p>}
      {tune && (
        <>
          <Row title={t("set.rich")} note={rich ? t("set.richNote") : t("set.richOwn")}>
            <Seg label={t("set.rich")} value={rich} onPick={(r) => save(withRich(tune, r))} options={RICH.map((id) => ({ id, text: t(`set.rich.${id}`) }))} />
          </Row>
          <Row title={t("settings.think")} note={t("settings.thinkHint")}>
            <Seg<ModelTune["think"]> label={t("settings.think")} value={tune.think} onPick={(think) => save({ ...tune, think })} options={(["off", "low", "medium"] as const).map((id) => ({ id, text: t(`settings.think.${id}`) }))} />
          </Row>
        </>
      )}
      <Row title={t("settings.questMode")} note={t("settings.questModeHint")}>
        <Seg<QuestMode> label={t("settings.questMode")} value={mode} onPick={(m) => { setQuestMode(m); setMode(m); }} options={(["assembled", "layered"] as const).map((id) => ({ id, text: t(`settings.questMode.${id}`) }))} />
      </Row>
      <Row title={t("settings.spice")} note={t("settings.spiceHint")}>
        <Seg<Spice> label={t("settings.spice")} value={heat} onPick={(v) => { setSpice(v); setHeat(v); }} options={(["fade", "hint", "open"] as const).map((id) => ({ id, text: t(`settings.spice.${id}`) }))} />
      </Row>
      <Row title={t("set.style")} note={t("set.styleNote")}><button type="button" className="btn" onClick={onStyle}>{t("set.styleOpen")}</button></Row>
      {tune && (
        <Advanced>
          <Row title={t("settings.room")} note={t("settings.roomHint")}><Seg<ModelTune["room"]> label={t("settings.room")} value={tune.room} onPick={(room) => save({ ...tune, room })} options={times} /></Row>
          <Row title={t("settings.context")} note={t("settings.contextHint")}><Seg<ModelTune["context"]> label={t("settings.context")} value={tune.context} onPick={(context) => save({ ...tune, context })} options={times} /></Row>
          <Row title={t("settings.keep")} note={t("settings.keepHint")}><Seg<ModelTune["keep"]> label={t("settings.keep")} value={tune.keep ?? 0} onPick={(keep) => save({ ...tune, keep })} options={([0, 4, 2, 1] as const).map((id) => ({ id, text: id ? `×${id}` : t("settings.keep.all") }))} /></Row>
        </Advanced>
      )}
    </>
  );
}

// Leaving for another world saves this one and keeps it, so nothing asks first.
function WorldsPart({ onClose }: { onClose: () => void }) {
  const t = useT();
  const ex = useExport();
  return (
    <>
      <Row title={t("log.worlds")} note={t("set.worldsNote")}><button type="button" className="btn" onClick={() => { onClose(); void leaveWorld("list"); }}>{t("set.open")}</button></Row>
      <Row title={t("log.newWorld")} note={t("set.newNote")}><button type="button" className="btn" onClick={() => { onClose(); void leaveWorld("new"); }}>{t("set.start")}</button></Row>
      <Row title={t("hero.export.go")} note={t("hero.export.how")}><button type="button" className="btn" disabled={ex.busy} onClick={ex.run}>{ex.busy ? t("hero.export.busy") : t("set.save")}</button></Row>
      {ex.note && <p className="km-note" role="status">{ex.note}</p>}
    </>
  );
}

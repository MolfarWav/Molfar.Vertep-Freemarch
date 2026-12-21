// Settings > Models (a model per kind of call; kinds grouped in categories, one model
// for a whole category). A category is only a grouping on this screen: what is saved is still one ref per kind, and a
// category picker writes the same ref to every kind of its group in one save (see `groupBase` in lib/models.ts).
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { getModels, groupBase, groupKinds, listImageModels, listModels, listVisionModels, ownKinds, putModels, putTune, withModel, type ModelChoice, type ModelGroup, type ModelTune } from "@/lib/models";
import { ModelPicker } from "@/ui/ModelPicker";
import { questMode, setQuestMode, type QuestMode } from "@/game/quest";
import { setSpice, spice, type Spice } from "@/game/heart";

export function Models() {
  const t = useT();
  const [kinds, setKinds] = useState<Record<string, string> | null>(null);
  const [list, setList] = useState<string[]>([]);
  const [models, setModels] = useState<ModelChoice[]>([]);
  // the kinds that are not text calls list their own models: pictures read, pictures drawn
  const [vision, setVision] = useState<ModelChoice[]>([]);
  const [image, setImage] = useState<ModelChoice[]>([]);
  const [failed, setFailed] = useState(false);
  const [tune, setTune] = useState<ModelTune>({ think: "off", room: 1, context: 1, keep: 0 });
  // which quest a job taken in a talk gets: kept in this browser, read when the job is taken
  const [mode, setMode] = useState<QuestMode>(questMode());
  const [heat, setHeat] = useState<Spice>(spice());
  // what the player opened or closed; a group never touched starts open only when it holds an own model
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [seen, setSeen] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([getModels(), listModels(), listVisionModels(), listImageModels()])
      .then(([m, all, v, im]) => {
        if (!live) return;
        setKinds(m.kinds);
        setSeen(m.kinds);
        if (m.tune) setTune(m.tune);
        setList(m.list);
        setModels(all);
        setVision(v);
        setImage(im);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);
  if (!kinds) return failed ? <span className="km-note">{t("settings.modelsFailed")}</span> : null;
  const save = (next: Record<string, string>) => {
    setKinds(next);
    setFailed(false);
    putModels(next).then((r) => setKinds(r.kinds)).catch(() => setFailed(true));
  };
  const saveTune = (next: ModelTune) => {
    setTune(next);
    setFailed(false);
    putTune(next).then((r) => r.tune && setTune(r.tune)).catch(() => setFailed(true));
  };
  const seg = <T extends string | number>(label: string, value: T, options: { id: T; text: string }[], pick: (v: T) => void) => (
    <>
      <span className="km-sub">{label}</span>
      <div className="km-seg" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" className={`btn${value === o.id ? " on" : ""}`} aria-pressed={value === o.id} onClick={() => pick(o.id)}>
            {o.text}
          </button>
        ))}
      </div>
    </>
  );
  const name = (kind: string) => {
    const s = t(`model.${kind}`);
    return s === `model.${kind}` ? kind : s; // a kind the screen has no words for yet shows its own id
  };
  const poolOf = (kind: string) => (kind === "vision" ? vision : kind === "image" ? image : models);
  const hasOwn = (g: ModelGroup, k: Record<string, string>) => (g.shared ? ownKinds(k, g.kinds).length > 0 || groupBase(k, g.kinds) === null : g.kinds.some((x) => k[x]));
  return (
    <div className="km-setting km-models">
      <span className="km-sub">{t("settings.models")}</span>
      <span className="km-note">{t(models.length ? "settings.modelsHint" : "settings.modelsNone")}</span>
      {groupKinds(list).map((g) => {
        const own = g.shared ? ownKinds(kinds, g.kinds) : g.kinds.filter((k) => kinds[k]);
        const base = g.shared ? groupBase(kinds, g.kinds) : null;
        const open = opened[g.id] ?? (seen ? hasOwn(g, seen) : false);
        const title = t(`settings.mg${g.id[0].toUpperCase()}${g.id.slice(1)}`);
        const body = `km-mrows-${g.id}`;
        return (
          <section key={g.id} className={`km-mgroup${open ? " open" : ""}`}>
            <div className="km-mhead">
              <button type="button" className="km-mtoggle" aria-expanded={open} aria-controls={body} onClick={() => setOpened({ ...opened, [g.id]: !open })}>
                <i aria-hidden="true" />
                <b>{title}</b>
                <small>{g.kinds.length}</small>
                {g.shared && own.length > 0 && <em>{t("settings.mgOwn", { n: own.length })}</em>}
              </button>
              {g.shared ? (
                <ModelPicker strong value={base ?? ""} mixed={base === null} models={models} label={title} onPick={(ref) => save(withModel(kinds, g.kinds, ref))} />
              ) : (
                <span className="km-msum">{own.length ? t("settings.mgSet", { n: own.length }) : t("settings.mgNone")}</span>
              )}
            </div>
            {open && (
              <div className="km-mrows" id={body}>
                {g.kinds.map((kind) => {
                  const mine = g.shared && own.includes(kind);
                  return (
                    <div key={kind} className={`km-model${mine ? " own" : ""}`}>
                      <span className="km-mkind">
                        {mine && <i className="km-mdot" title={t("settings.mgOwnTip")} aria-label={t("settings.mgOwnTip")} role="img" />}
                        <span>{name(kind)}</span>
                        {mine && (
                          <button type="button" className="km-mreset" aria-label={`${t("settings.mgFollow")}: ${name(kind)}`} onClick={() => save(withModel(kinds, [kind], base ?? ""))}>
                            {t("settings.mgFollow")}
                          </button>
                        )}
                      </span>
                      <ModelPicker value={kinds[kind] || ""} models={poolOf(kind)} label={name(kind)} onPick={(ref) => save(withModel(kinds, [kind], ref))} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      {seg<ModelTune["think"]>(t("settings.think"), tune.think, (["off", "low", "medium"] as const).map((id) => ({ id, text: t(`settings.think.${id}`) })), (think) => saveTune({ ...tune, think }))}
      <span className="km-note">{t("settings.thinkHint")}</span>
      {seg<ModelTune["room"]>(t("settings.room"), tune.room, ([1, 2, 4] as const).map((id) => ({ id, text: `×${id}` })), (room) => saveTune({ ...tune, room }))}
      <span className="km-note">{t("settings.roomHint")}</span>
      {seg<ModelTune["context"]>(t("settings.context"), tune.context, ([1, 2, 4] as const).map((id) => ({ id, text: `×${id}` })), (context) => saveTune({ ...tune, context }))}
      <span className="km-note">{t("settings.contextHint")}</span>
      {seg<ModelTune["keep"]>(t("settings.keep"), tune.keep ?? 0, ([0, 4, 2, 1] as const).map((id) => ({ id, text: id ? `×${id}` : t("settings.keep.all") })), (keep) => saveTune({ ...tune, keep }))}
      <span className="km-note">{t("settings.keepHint")}</span>
      {seg<QuestMode>(t("settings.questMode"), mode, (["layered", "assembled"] as const).map((id) => ({ id, text: t(`settings.questMode.${id}`) })), (m) => {
        setQuestMode(m);
        setMode(m);
      })}
      <span className="km-note">{t("settings.questModeHint")}</span>
      {seg<Spice>(t("settings.spice"), heat, (["fade", "hint", "open"] as const).map((id) => ({ id, text: t(`settings.spice.${id}`) })), (v) => {
        setSpice(v);
        setHeat(v);
      })}
      <span className="km-note">{t("settings.spiceHint")}</span>
      {failed && <span className="km-note">{t("settings.modelsFailed")}</span>}
    </div>
  );
}

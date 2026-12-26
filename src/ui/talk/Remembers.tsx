// What a person holds of the hero, as a memory editor ("like the lorebook or the memory
// editor of the main app"): how they stand with the hero and how often they talked, then the parts of their
// memory as folds of entries (the story and its weeks, the note on the player, the long-term notes, the last talks, what
// the world book lets them know, what a talk would recall now, the line the voice gets). Each fold says how many entries
// it holds and about how much of a prompt they weigh. An entry shows its chips (pinned, yours, known to many, forgotten),
// its day and its text, and is corrected in place (`POST /memory/<id>/edit`).
// The look follows the lorebook of Molfar.Vertep-Roleplay (src/components/lore/entry-row-head.tsx and entry-tree.tsx at
// 6db9308): a row with status chips, title and a size, folds with a count. Only the layout is copied, written here in
// the game's own CSS.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as L from "@/shared/land.js";
import { SAVE_ID, editMemory, useGame } from "@/game/store";
import { call } from "@/lib/api";
import { currentLang, translate as t } from "@/lib/i18n";
import { GameWindow } from "@/ui/GameWindow";

type Line = { day: number; text: string };
type Note = Line & { id?: string; weight?: string; mine?: boolean; pinned?: boolean; gone?: boolean; player?: boolean };
type Arc = { from: number; to: number; label: string; facts: string[]; feel: string };
type Held = { story?: string; arcs?: Arc[]; known: string; talks: Line[]; notes: Note[]; lore?: string[]; recall?: string[]; relation?: string; mate?: boolean };
type Tone = "gold" | "sky" | "violet" | "muted";
type Chip = [string, Tone];

/** About how many tokens a text weighs in a prompt: four characters a token, the usual rough measure. */
const tokensOf = (...texts: string[]) => Math.ceil(texts.join("\n").length / 4);
const dayOf = (t: number) => Math.floor(t / 1440) + 1;

/** A box with Save and Cancel; Save waits for the correction to land. */
function EditBox({ value, rows, hint, onSave, onDone }: { value: string; rows: number; hint?: string; onSave: (v: string) => Promise<void>; onDone: () => void }) {
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  return (
    <div className="km-held-edit">
      {hint && <span className="km-sub">{hint}</span>}
      <textarea rows={rows} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
      <div className="km-actions">
        <button type="button" className="btn cta" disabled={busy} onClick={() => { setBusy(true); onSave(draft).then(onDone, () => undefined).finally(() => setBusy(false)); }}>{t("held.save")}</button>
        <button type="button" className="btn" disabled={busy} onClick={onDone}>{t("held.cancel")}</button>
      </div>
    </div>
  );
}

/** One entry of a memory: chips and the day on top, the text below, small actions on the right. */
function Entry({ chips = [], day, text, dim, edit, rows = 3, hint, actions }: { chips?: Chip[]; day?: number; text: string; dim?: boolean; edit?: (v: string) => Promise<void>; rows?: number; hint?: string; actions?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  return (
    <li className={`hm-entry${dim ? " dim" : ""}`}>
      <div className="hm-head">
        {day != null && <span className="hm-day">{t("memory.day", { n: day })}</span>}
        {chips.map(([label, tone]) => <span key={label} className={`hm-chip ${tone}`}>{label}</span>)}
        <span className="hm-tools">
          {actions}
          {edit && !editing && <button type="button" className="link" onClick={() => setEditing(true)}>{t("held.edit")}</button>}
        </span>
      </div>
      {editing && edit ? <EditBox value={text} rows={rows} hint={hint} onSave={edit} onDone={() => setEditing(false)} /> : <p className="hm-text">{text || <span className="km-sub">{t("held.section.empty")}</span>}</p>}
    </li>
  );
}

/** A part of the memory: a fold with its title, how many entries it holds and their weight in a prompt. */
function Fold({ title, hint, count, tokens, open, children }: { title: string; hint?: string; count: number; tokens: number; open?: boolean; children: ReactNode }) {
  return (
    <details className="hm-fold" open={open}>
      <summary>
        <span className="hm-caret" aria-hidden="true">›</span>
        <span className="hm-title">{title}</span>
        <span className="hm-count">{count}</span>
        {tokens > 0 && <span className="hm-tok">{t("held.tokens", { n: tokens })}</span>}
      </summary>
      {hint && <p className="km-sub hm-hint">{hint}</p>}
      {count === 0 && <p className="km-sub hm-hint">{t("held.section.empty")}</p>}
      {children}
    </details>
  );
}

/** A bond number from -100 to 100 as a bar that grows left or right of the middle. */
function Meter({ label, value }: { label: string; value: number }) {
  const v = Math.max(-100, Math.min(100, Math.round(value)));
  const style = v >= 0 ? { left: "50%", width: `${v / 2}%` } : { left: `${50 + v / 2}%`, width: `${-v / 2}%` };
  return (
    <div className="hm-meter" title={`${label} ${v}`}>
      <span>{label}</span>
      <span className="hm-bar"><i className={v < 0 ? "neg" : ""} style={style} /></span>
      <strong>{v}</strong>
    </div>
  );
}

export function Remembers({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const g = useGame();
  const [held, setHeld] = useState<Held | null>(null);
  const [failed, setFailed] = useState(false);
  const [editFailed, setEditFailed] = useState(false);
  const [fact, setFact] = useState("");
  const load = useCallback(() => call<Held>("POST", `/voice/${SAVE_ID}/recap`, { person: id, view: true }).then(setHeld, () => setFailed(true)), [id]);
  useEffect(() => {
    load();
  }, [load]);
  // one correction, then the window reads what the person holds again
  const fix = (body: Record<string, unknown>) =>
    editMemory(body).then(
      () => { setEditFailed(false); return load(); },
      (e) => { setEditFailed(true); throw e; },
    );
  const p: any = L.personById(g.st, id);
  const lang = currentLang();
  const seen = p?.seen;
  const bond = p?.bond || {};
  const arcs = held?.arcs || [];
  const notes = held?.notes || [];
  const live = notes.filter((x) => !x.gone);
  const noteChips = (x: Note): Chip[] => [
    ...(x.pinned ? [[t("held.pinned"), "gold"] as Chip] : []),
    ...(x.player ? [[t("held.yours"), "sky"] as Chip] : []),
    ...(x.mine === false ? [[t("held.shared"), "violet"] as Chip] : []),
    ...(x.weight && x.weight !== "everyday" ? [[x.weight, "gold"] as Chip] : []),
    ...(x.gone ? [[t("held.forgotten"), "muted"] as Chip] : []),
  ];
  return createPortal(
    <GameWindow label={t("talk.remembers")} className="km-dialog wood km-held hm" onClose={onClose}>
      <header className="hm-top">
        <h2>{t("talk.remembers")}: {name}</h2>
        {p && (
          <div className="hm-bond">
            <div className="hm-tags">
              <span className="hm-chip gold">{L.tierName(L.standingOf(bond).tier, lang)}</span>
              <span className="hm-chip sky">{L.bondName(L.bondOf(bond, p.soul?.class), lang)}</span>
              <span className="km-sub">{seen?.n ? t("held.seen", { n: seen.n, a: dayOf(seen.first), b: dayOf(seen.last) }) : t("held.unseen")}</span>
            </div>
            <div className="hm-meters">
              {L.DISPOSITION.map((k: string) => <Meter key={k} label={t(`held.stat.${k}` as "held.stat.trust")} value={Number(bond[k]) || 0} />)}
            </div>
          </div>
        )}
      </header>
      {!held && <p className="km-sub">{failed ? t("held.failed") : t("talk.thinking")}</p>}
      {held?.mate && <p className="km-sub">{t("held.mate")}</p>}
      {editFailed && <p className="km-note warn">{t("held.editFailed")}</p>}
      {held && (
        <div className="hm-folds">
          <Fold title={t("held.storyShort")} hint={t("held.storyHint")} count={(held.story ? 1 : 0) + arcs.length} tokens={tokensOf(held.story || "", ...arcs.map((a) => a.facts.join(" ")))} open>
            <ul className="hm-list">
              <Entry chips={[[t("held.storyNow"), "sky"]]} text={held.story || ""} rows={5} edit={(v) => fix({ person: id, story: v })} />
              {arcs.map((a, i) => (
                <Entry
                  key={i}
                  chips={[[t("book.arc", { a: a.from, b: a.to }), "violet"], ...(a.label ? [[a.label, "muted"] as Chip] : [])]}
                  text={a.facts.join("\n")}
                  rows={4}
                  hint={t("held.arcFacts")}
                  edit={(v) => fix({ person: id, arc: { i, facts: v.split("\n") } })}
                  actions={<button type="button" className="link" onClick={() => fix({ person: id, arc: { i, drop: true } }).catch(() => undefined)}>{t("held.dropArc")}</button>}
                />
              ))}
            </ul>
          </Fold>
          <Fold title={t("held.known")} count={held.known ? 1 : 0} tokens={tokensOf(held.known || "")} open>
            <ul className="hm-list">
              <Entry text={held.known || ""} rows={4} edit={(v) => fix({ person: id, known: v })} />
            </ul>
          </Fold>
          <Fold title={t("held.notes")} hint={t("held.addHint")} count={live.length} tokens={tokensOf(...live.map((x) => x.text))} open>
            <ul className="hm-list">
              {notes.map((x, i) => (
                <Entry
                  key={x.id ?? i}
                  day={x.day}
                  chips={noteChips(x)}
                  text={x.text}
                  dim={x.gone}
                  edit={x.id ? (v) => fix({ note: x.id, op: "text", text: v }) : undefined}
                  actions={x.id ? (
                    <>
                      <button type="button" className="link" onClick={() => fix({ note: x.id, op: x.pinned ? "unpin" : "pin" }).catch(() => undefined)}>{t(x.pinned ? "held.unpin" : "held.pin")}</button>
                      <button type="button" className="link" onClick={() => fix({ note: x.id, op: x.gone ? "restore" : "retire" }).catch(() => undefined)}>{t(x.gone ? "held.restore" : "held.forget")}</button>
                    </>
                  ) : undefined}
                />
              ))}
            </ul>
            <div className="hm-new">
              <textarea rows={2} value={fact} placeholder={t("held.newFact")} onChange={(e) => setFact(e.target.value)} />
              <button type="button" className="btn" disabled={fact.trim().length < 3} onClick={() => fix({ add: { about: id, text: fact } }).then(() => setFact(""), () => undefined)}>{t("held.addFact")}</button>
            </div>
          </Fold>
          <Fold title={t("held.talks")} hint={t("held.later")} count={held.talks.length} tokens={tokensOf(...held.talks.map((x) => x.text))}>
            <ul className="hm-list">{held.talks.map((x, i) => <Entry key={i} day={x.day} text={x.text} />)}</ul>
          </Fold>
          <Fold title={t("held.lore")} count={held.lore?.length || 0} tokens={tokensOf(...(held.lore || []))}>
            <ul className="hm-list">{(held.lore || []).map((x, i) => <Entry key={i} chips={[[t("held.chip.book"), "violet"]]} text={x} />)}</ul>
          </Fold>
          <Fold title={t("held.recall")} count={held.recall?.length || 0} tokens={tokensOf(...(held.recall || []))}>
            <ul className="hm-list">{(held.recall || []).map((x, i) => <Entry key={i} text={x} />)}</ul>
          </Fold>
          {held.relation && (
            <Fold title={t("held.prompt")} hint={t("held.promptHint")} count={1} tokens={tokensOf(held.relation)}>
              <pre className="hm-pre">{held.relation}</pre>
            </Fold>
          )}
        </div>
      )}
      <div className="km-actions">
        <button className="btn cta" onClick={onClose}>{t("talk.back")}</button>
      </div>
    </GameWindow>,
    document.body,
  );
}

// The encyclopedia's admin screen (the design notes section 3, the design notes): a quiet
// button in Settings opens it. Every entry of the built-in pack and of the player's own pack (`packs/player.json`,
// beside the saves), by kind, with a search; an entry shows its numbers and links by name. The player changes a
// built-in entry by copying it into their pack (same id, so it wins), makes a new creature, family or item from an
// existing one, edits names, text and numbers (as JSON: the plugin clamps them again), and exports or imports the
// pack as a JSON file. Play does not read the player's pack yet (STATE.md).
import { useEffect, useMemo, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { call } from "@/lib/api";
import { currentLang, useT } from "@/lib/i18n";
import { fieldLines, freshSlot, importPack, kindsOf, nameOf, numbersOf, textParts, withEntry, withoutEntry, type Entry, type Pack } from "@/game/dex";
import { GameWindow } from "@/ui/GameWindow";
import { Icon } from "@/ui/icons";

type All = { packs: { id: string; name: Record<string, string>; count: number }[]; entries: Entry[] };

export function DexAdmin({ onClose }: { onClose: () => void }) {
  const t = useT();
  const lang = currentLang();
  const [all, setAll] = useState<All | null>(null);
  const [mine, setMine] = useState<Pack | null>(null);
  const [kind, setKind] = useState("creature");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [note, setNote] = useState("");
  const file = useRef<HTMLInputElement>(null);

  const load = async () => {
    const [a, p] = await Promise.all([call<All>("GET", "/land/dex/all"), call<Pack>("GET", "/land/dex/player")]);
    setAll(a);
    setMine(p);
  };
  useEffect(() => { load().catch((e) => setNote(String(e?.message || e))); }, []);

  const byId = useMemo(() => new Map((all?.entries || []).map((e) => [e.id, e])), [all]);
  const q = query.trim().toLowerCase();
  const list = (all?.entries || []).filter((e) => e.kind === kind && (!q || `${nameOf(e, lang)} ${e.slot}`.toLowerCase().includes(q)));
  const entry = open ? byId.get(open) : undefined;

  const save = async (pack: Pack, shown: string | null) => {
    const out = await call<Pack>("PUT", "/land/dex/player", { entries: pack.entries });
    setNote(out.refused ? t("dex.refused", { n: out.refused }) : t("dex.saved"));
    await load();
    setOpen(shown);
    setEditing(null);
  };
  const run = (p: Promise<unknown>) => { p.catch((e) => setNote(String(e?.message || e))); };

  const exportPack = () => {
    if (!mine) return;
    const blob = new Blob([JSON.stringify({ v: mine.v, id: mine.id, name: mine.name, entries: mine.entries }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "freemarch-encyclopedia.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importFile = async (f: File) => {
    if (!mine) return;
    let raw: unknown = null;
    try { raw = JSON.parse(await f.text()); } catch { raw = null; }
    const merged = importPack(mine, raw);
    if (!merged) return setNote(t("dex.badFile"));
    await save(merged, open);
  };

  return (
    <GameWindow label={t("dex.title")} className="km-dialog wide dx" onClose={onClose}>
      <header className="dx-head">
        <h2>{t("dex.title")}</h2>
        <button type="button" className="bk-x" onClick={onClose} aria-label={t("town.close")}><Icon name="close" size={18} /></button>
      </header>
      <p className="km-sub dx-sub">{t("dex.sub", { core: all?.packs[0]?.count ?? 0, mine: mine?.entries.length ?? 0 })}</p>
      <div className="dx-tools">
        <button type="button" className="btn" onClick={exportPack} disabled={!mine || !mine.entries.length}>{t("dex.export")}</button>
        <button type="button" className="btn" onClick={() => file.current?.click()} disabled={!mine}>{t("dex.import")}</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) run(importFile(f)); }} />
        {note && <span className="dx-note" role="status">{note}</span>}
      </div>
      {!all ? <p>{t("dex.loading")}</p> : (
        <div className="dx-body">
          <nav className="dx-kinds" aria-label={t("dex.kinds")}>
            {kindsOf(all.entries).map(([k, n]) => (
              <button key={k} type="button" className={k === kind ? "on" : ""} aria-pressed={k === kind} onClick={() => { setKind(k); setOpen(null); setEditing(null); }}>
                {t(`dex.kind.${k}`)} <small>{n}</small>
              </button>
            ))}
          </nav>
          <div className="dx-list">
            <input className="fb-search" type="search" value={query} placeholder={t("field.search")} aria-label={t("field.search")} onChange={(e) => setQuery(e.target.value)} />
            <ul>
              {list.map((e) => (
                <li key={e.id}>
                  <button type="button" className={e.id === open ? "on" : ""} onClick={() => { setOpen(e.id); setEditing(null); }}>
                    <b>{nameOf(e, lang)}</b>
                    {e.layer === "player" && <em>{t(e.over ? "dex.changed" : "dex.mine")}</em>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="dx-entry">
            {editing ? (
              <Editor entry={editing} isNew={!byId.has(editing.id)} onCancel={() => setEditing(null)} onSave={(e) => mine && run(save(withEntry(mine, e), e.id))} />
            ) : entry ? (
              <section>
                <h3>{nameOf(entry, lang)}</h3>
                <p className="km-sub">{entry.id} · {t(entry.layer === "player" ? (entry.over ? "dex.changed" : "dex.mine") : "dex.core")}</p>
                {entry.text && (Object.entries(entry.text) as [string, { en?: string; uk?: string }][]).map(([k, v]) => <p key={k}><b>{t(`dex.text.${k}`)}:</b> {v[lang] || v.en || v.uk}</p>)}
                <dl className="dx-fields">
                  {fieldLines(entry, byId, lang).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                </dl>
                <div className="dx-actions">
                  {entry.layer === "player"
                    ? <button type="button" className="btn cta" onClick={() => setEditing(entry)}>{t("dex.edit")}</button>
                    : <button type="button" className="btn cta" onClick={() => setEditing({ ...entry, by: "player" })}>{t("dex.change")}</button>}
                  {(L.DEX_OPEN as string[]).includes(entry.kind) && (
                    <button type="button" className="btn" onClick={() => {
                      const slot = freshSlot(entry, new Set(byId.keys()));
                      setEditing({ ...entry, id: `player:${entry.kind}.${slot}`, slot, by: "player", name: { en: `${entry.name.en || slot} (2)`, uk: `${entry.name.uk || slot} (2)` } });
                    }}>{t("dex.copy")}</button>
                  )}
                  {entry.layer === "player" && mine && (
                    <button type="button" className="btn" onClick={() => run(save(withoutEntry(mine, entry.id), entry.over ? entry.id : null))}>{t(entry.over ? "dex.restore" : "dex.delete")}</button>
                  )}
                </div>
              </section>
            ) : <p className="km-sub">{t("dex.pick")}</p>}
          </div>
        </div>
      )}
    </GameWindow>
  );
}

function Editor({ entry, isNew, onSave, onCancel }: { entry: Entry; isNew: boolean; onSave: (e: Entry) => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState({ en: entry.name.en || "", uk: entry.name.uk || "" });
  const [slot, setSlot] = useState(entry.slot);
  const [text, setText] = useState<Record<string, { en: string; uk: string }>>(() => Object.fromEntries(textParts(entry.kind).map((k) => [k, { en: entry.text?.[k]?.en || "", uk: entry.text?.[k]?.uk || "" }])));
  const [numbers, setNumbers] = useState(() => JSON.stringify(numbersOf(entry), null, 2));
  const [bad, setBad] = useState(false);
  const submit = () => {
    let nums: Record<string, any>;
    try {
      nums = JSON.parse(numbers || "{}");
      if (!nums || typeof nums !== "object" || Array.isArray(nums)) throw new Error("not an object");
    } catch {
      setBad(true);
      return;
    }
    const s = isNew ? slot.trim().toLowerCase() : entry.slot;
    onSave({ ...nums, id: isNew ? `player:${entry.kind}.${s}` : entry.id, kind: entry.kind, slot: s, by: "player", name, text } as Entry);
  };
  return (
    <form className="dx-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h3>{t(isNew ? "dex.new" : "dex.edit")}</h3>
      {isNew && <label>{t("dex.slot")}<input value={slot} onChange={(e) => setSlot(e.target.value)} pattern="[a-z0-9][a-z0-9_.\-]{0,39}" required /></label>}
      <label>{t("dex.name.en")}<input value={name.en} maxLength={60} onChange={(e) => setName({ ...name, en: e.target.value })} /></label>
      <label>{t("dex.name.uk")}<input value={name.uk} maxLength={60} onChange={(e) => setName({ ...name, uk: e.target.value })} /></label>
      {(Object.entries(text) as [string, { en: string; uk: string }][]).map(([k, v]) => (
        <fieldset key={k}>
          <legend>{t(`dex.text.${k}`)}</legend>
          <textarea rows={2} maxLength={400} value={v.en} placeholder="English" onChange={(e) => setText({ ...text, [k]: { ...v, en: e.target.value } })} />
          <textarea rows={2} maxLength={400} value={v.uk} placeholder="Українська" onChange={(e) => setText({ ...text, [k]: { ...v, uk: e.target.value } })} />
        </fieldset>
      ))}
      <label>{t("dex.numbers")}<textarea className="dx-json" rows={10} value={numbers} spellCheck={false} onChange={(e) => { setNumbers(e.target.value); setBad(false); }} /></label>
      {bad && <p className="dx-bad" role="alert">{t("dex.badJson")}</p>}
      <p className="km-sub">{t("dex.clampNote")}</p>
      <div className="dx-actions">
        <button type="submit" className="btn cta">{t("dex.save")}</button>
        <button type="button" className="btn" onClick={onCancel}>{t("dex.cancel")}</button>
      </div>
    </form>
  );
}

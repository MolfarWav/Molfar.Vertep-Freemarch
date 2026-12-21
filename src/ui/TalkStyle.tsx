// Settings > Talk style: which preset lays out a talk with a person, and the person's own
// copies of it. Shown like the main app's preset studio (Molfar.Vertep at bf15559, .fork/handbook/roleplay-presets.md):
// variables as buttons with a hint under each choice, the sections as an ordered list of cards, the locked ones greyed
// with a lock, and a dry preview of the call. A stock preset is read-only: the first change makes a copy.
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { copyOf, CUSTOM_CAP, dryTalk, getTalkPresets, importPreset, putTalkPresets, stockTalk, TALK_SAMPLERS, TALK_SECTIONS, TALK_VARS, type DryRun, type TalkPreset, type TalkPresets } from "@/lib/talk-presets";
import { game, personName, SAVE_ID } from "@/game/store";

export type Tab = "simple" | "sections" | "preview";

/** `initial` skips the first read (the view test renders it on the server side). */
export function TalkStyle({ initial, startTab = "simple" }: { initial?: TalkPresets; startTab?: Tab } = {}) {
  const t = useT();
  const [all, setAll] = useState<TalkPreset[] | null>(initial ? initial.presets : null);
  const [active, setActive] = useState(initial ? initial.active : "souls");
  const [tab, setTab] = useState<Tab>(startTab);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    let live = true;
    if (initial) return;
    getTalkPresets()
      .then((r) => {
        if (!live) return;
        setAll(r.presets);
        setActive(r.active);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  if (!all) return failed ? <span className="km-note">{t("talk.failed")}</span> : null;
  const cur = all.find((p) => p.id === active) || all[0];
  const persist = (list: TalkPreset[], act: string, soon = false) => {
    setAll(list);
    setActive(act);
    setFailed(false);
    if (timer.current) clearTimeout(timer.current);
    const go = () => putTalkPresets(act, list).catch(() => setFailed(true));
    if (soon) timer.current = setTimeout(go, 600);
    else void go();
  };
  // every change goes to the person's own copy; a stock preset is copied first
  const change = (edit: (p: TalkPreset) => TalkPreset, soon = false) => {
    if (cur.stock) {
      const copy = edit(copyOf(cur, t("talk.copyName", { name: cur.name }), all.map((p) => p.id)));
      setNote(t("talk.copied", { name: copy.name }));
      persist([...all, copy], copy.id);
      return;
    }
    persist(all.map((p) => (p.id === cur.id ? edit(p) : p)), cur.id, soon);
  };
  const duplicate = () => {
    const copy = copyOf(cur, t("talk.copyName", { name: cur.name }), all.map((p) => p.id));
    setNote("");
    persist([...all, copy], copy.id);
  };
  const remove = () => {
    if (cur.stock) return;
    setNote("");
    persist(all.filter((p) => p.id !== cur.id), "souls");
  };
  const exportIt = () => {
    const { id: _id, stock: _s, ...rest } = cur;
    const url = URL.createObjectURL(new Blob([JSON.stringify(rest, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `freemarch-talk-${cur.name.replace(/[^\w-]+/g, "-").toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const importIt = (file: File | undefined) => {
    if (!file) return;
    void file.text().then((txt) => {
      let raw: unknown = null;
      try {
        raw = JSON.parse(txt);
      } catch {
        raw = null;
      }
      const p = importPreset(raw, all.map((x) => x.id));
      if (!p) return setNote(t("talk.importBad"));
      setNote(t("talk.imported", { name: p.name }));
      persist([...all, p], p.id);
    });
  };
  const classic = cur.base === "classic";
  const seg = (id: string, value: string | string[], choices: { id: string }[], pick: (c: string) => void, multi = false) => {
    const picked = (c: string) => (multi ? (value as string[]).includes(c) : value === c);
    const hintOf = multi ? "" : t(`talk.var.${id}.${value}.hint`);
    return (
      <div key={id} className="km-tvar">
        <span className="km-sub">{t(`talk.var.${id}`)}</span>
        <div className="km-seg" role="group" aria-label={t(`talk.var.${id}`)}>
          {choices.map((c) => (
            <button key={c.id} type="button" className={`btn${picked(c.id) ? " on" : ""}`} aria-pressed={picked(c.id)} title={t(`talk.var.${id}.${c.id}.hint`)} onClick={() => pick(c.id)}>
              {t(`talk.var.${id}.${c.id}`)}
            </button>
          ))}
        </div>
        {hintOf && hintOf !== `talk.var.${id}.${value}.hint` && <span className="km-note">{hintOf}</span>}
      </div>
    );
  };
  const people = (() => {
    const st = game().st;
    if (!st) return [] as { id: string; name: string }[];
    const met = [...(st.people || []), ...(st.folk || [])].filter((p: any) => p.seen && p.seen.n).map((p: any) => p.id);
    const mates = (st.party?.mates || []).map((m: any) => m.id);
    return [...new Set([...mates, ...met])].map((id) => ({ id, name: personName(id) }));
  })();
  return (
    <div className="km-setting km-talkstyle">
      <span className="km-sub">{t("talk.title")}</span>
      <span className="km-note">{t("talk.hint")}</span>
      <div className="km-tbar">
        <select aria-label={t("talk.preset")} value={cur.id} onChange={(e) => { setNote(""); setRenaming(false); persist(all, e.target.value); }}>
          {all.map((p) => (
            <option key={p.id} value={p.id}>
              {p.stock ? `${p.name} · ${t("talk.stock")}` : p.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={duplicate}>{t("talk.duplicate")}</button>
        {!cur.stock && <button type="button" className="btn" onClick={() => setRenaming(!renaming)}>{t("talk.rename")}</button>}
        {!cur.stock && <button type="button" className="btn" onClick={remove}>{t("talk.delete")}</button>}
        {!classic && <button type="button" className="btn" onClick={exportIt}>{t("talk.export")}</button>}
        <label className="btn km-tfile">
          {t("talk.import")}
          <input type="file" accept="application/json,.json" onChange={(e) => { importIt(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
      </div>
      {renaming && !cur.stock && (
        <input className="km-tname" aria-label={t("talk.rename")} maxLength={40} value={cur.name} onChange={(e) => change((p) => ({ ...p, name: e.target.value }), true)} />
      )}
      {note && <span className="km-note km-tnote">{note}</span>}
      <div className="km-seg km-ttabs" role="tablist">
        {(["simple", "sections", "preview"] as const).map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`btn${tab === id ? " on" : ""}`} onClick={() => setTab(id)}>
            {t(`talk.tab.${id}`)}
          </button>
        ))}
      </div>
      {tab === "simple" && (classic ? (
        <span className="km-note">{t("talk.classicNote")}</span>
      ) : (
        <div className="km-tpanel">
          {TALK_VARS.map((v) =>
            seg(v.id, (cur.vars?.[v.id] ?? (v.multi ? [] : v.choices[0].id)) as string | string[], v.choices, (c) =>
              change((p) => {
                const was = p.vars?.[v.id];
                const next = v.multi ? (Array.isArray(was) && was.includes(c) ? was.filter((x) => x !== c) : [...(Array.isArray(was) ? was : []), c]) : c;
                return { ...p, vars: { ...p.vars, [v.id]: next } };
              }), v.multi),
          )}
          <label className="km-tvar">
            <span className="km-sub">{t("talk.custom")}</span>
            <textarea rows={3} maxLength={CUSTOM_CAP} value={cur.custom || ""} placeholder={t("talk.customHint")} onChange={(e) => change((p) => ({ ...p, custom: e.target.value }), true)} />
            <small className="km-tcount">{(cur.custom || "").length} / {CUSTOM_CAP}</small>
          </label>
          <span className="km-sub">{t("talk.samplers")}</span>
          {Object.entries(TALK_SAMPLERS).map(([k, [lo, hi, d]]) => {
            const s = cur.samplers?.[k] ?? { on: false, value: d };
            const step = hi - lo > 2 ? 0.05 : 0.01;
            return (
              <div key={k} className={`km-tsampler${s.on ? " on" : ""}`}>
                <label>
                  <input type="checkbox" checked={s.on} onChange={(e) => change((p) => ({ ...p, samplers: { ...p.samplers, [k]: { ...s, on: e.target.checked } } }))} />
                  <span>{t(`talk.sampler.${k}`)}</span>
                </label>
                <input type="range" min={lo} max={hi} step={step} value={s.value} disabled={!s.on} aria-label={t(`talk.sampler.${k}`)} onChange={(e) => change((p) => ({ ...p, samplers: { ...p.samplers, [k]: { ...s, value: Number(e.target.value) } } }), true)} />
                <b>{s.value.toFixed(2)}</b>
              </div>
            );
          })}
          <span className="km-note">{t("talk.samplersHint")}</span>
        </div>
      ))}
      {tab === "sections" && (classic ? (
        <span className="km-note">{t("talk.classicNote")}</span>
      ) : (
        <ol className="km-tsections">
          {TALK_SECTIONS.map((s) => {
            const sec = cur.sections?.[s.id];
            const text = sec?.text ?? "";
            const isOpen = open === s.id && s.edit;
            const kind = s.locked ? "locked" : s.var ? "var" : "edit";
            return (
              <li key={s.id} className={`km-tsec ${kind}${sec && sec.on === false ? " off" : ""}${isOpen ? " open" : ""}`}>
                <div className="km-tsechead">
                  {s.edit ? (
                    <input type="checkbox" checked={sec?.on !== false} aria-label={t("talk.sectionOn", { name: t(`talk.sec.${s.id}`) })} onChange={(e) => change((p) => ({ ...p, sections: { ...p.sections, [s.id]: { text, on: e.target.checked } } }))} />
                  ) : (
                    <i className={`km-tlock${s.locked ? "" : " var"}`} aria-hidden="true" />
                  )}
                  <button type="button" className="km-tsecname" disabled={!s.edit} aria-expanded={!!isOpen} onClick={() => setOpen(isOpen ? null : s.id)}>
                    {t(`talk.sec.${s.id}`)}
                  </button>
                  <small className={`km-tat ${s.at}`}>{t(`talk.at.${s.at}`)}</small>
                  {s.edit && s.cap && <small className={`km-tcount${text.length > s.cap * 0.9 ? " near" : ""}`}>{text.length} / {s.cap}</small>}
                </div>
                {!s.edit && <span className="km-note">{t(`talk.sec.${s.id}.hint`)}</span>}
                {isOpen && (
                  <div className="km-tsecbody">
                    <textarea rows={Math.min(12, Math.max(3, text.split("\n").length + 1))} maxLength={s.cap} value={text} onChange={(e) => change((p) => ({ ...p, sections: { ...p.sections, [s.id]: { on: sec?.on !== false, text: e.target.value } } }), true)} />
                    <button type="button" className="km-mreset" onClick={() => change((p) => ({ ...p, sections: { ...p.sections, [s.id]: { on: true, text: stockTalk("souls").sections?.[s.id]?.text ?? "" } } }))}>
                      {t("talk.resetSection")}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      ))}
      {tab === "preview" && <Preview people={people} presetId={cur.id} />}
      {failed && <span className="km-note">{t("talk.failed")}</span>}
    </div>
  );
}

function Preview({ people, presetId }: { people: { id: string; name: string }[]; presetId: string }) {
  const t = useT();
  const [who, setWho] = useState(people[0]?.id || "");
  const [line, setLine] = useState(t("talk.previewLine"));
  const [run, setRun] = useState<DryRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => setRun(null), [presetId]);
  if (!people.length) return <span className="km-note">{t("talk.previewNobody")}</span>;
  const go = () => {
    setBusy(true);
    setErr(false);
    dryTalk(SAVE_ID, who, line || "…")
      .then(setRun)
      .catch(() => setErr(true))
      .finally(() => setBusy(false));
  };
  return (
    <div className="km-tpanel">
      <span className="km-note">{t("talk.previewHint")}</span>
      <div className="km-tbar">
        <select aria-label={t("talk.previewWho")} value={who} onChange={(e) => setWho(e.target.value)}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <input aria-label={t("talk.previewSay")} value={line} maxLength={300} onChange={(e) => setLine(e.target.value)} />
        <button type="button" className="btn" disabled={busy} onClick={go}>{t("talk.previewRun")}</button>
      </div>
      {err && <span className="km-note">{t("talk.failed")}</span>}
      {run && (
        <>
          <span className="km-note">{t("talk.previewTotal", { n: run.total, tokens: Math.round(run.total / 4) })}</span>
          <ol className="km-tmsgs">
            {run.messages.map((m, i) => (
              <li key={i} className={`km-tmsg ${m.role}`}>
                <small>{t(`talk.role.${m.role}`)} · {run.sizes[i]}</small>
                <pre>{m.content}</pre>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

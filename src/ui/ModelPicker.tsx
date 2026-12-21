// A model choice with a search line, for long model lists (a search in the dropdown, built for a
// long tail). The ideas follow MolfarWav/Molfar.Vertep-Roleplay 1f91f1fc, src/components/settings/model-picker.tsx
// (grouped by connection, substring search over id, connection and ref, the default row first, a ref not in the
// list kept and shown, a typed ref when the engine lists nothing); the code is ours, without its UI kit.
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { filterModels, type ModelChoice } from "@/lib/models";

// `mixed`: the kinds a category picker stands for do not share one model, so the button says so instead of naming one.
export function ModelPicker({ value, models, label, onPick, mixed = false, strong = false }: { value: string; models: ModelChoice[]; label: string; onPick: (ref: string) => void; mixed?: boolean; strong?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = models.find((m) => m.ref === value) || null;
  const { rows, matched } = useMemo(() => filterModels(models, query), [models, query]);
  const showDefault = !query.trim() || t("settings.modelDefault").toLowerCase().includes(query.trim().toLowerCase());
  // the rows the keyboard walks: the default (when shown), then the models
  const items = useMemo(() => [...(showDefault ? [""] : []), ...rows.map((r) => r.ref)], [showDefault, rows]);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, items.indexOf(value)));
    input.current?.focus({ preventScroll: true });
    // a picker low in a scrolling dialog: bring its whole list into view
    box.current?.querySelector(".km-mpick-pop")?.scrollIntoView({ block: "nearest" });
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const choose = (ref: string) => {
    onPick(ref);
    close();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((i) => Math.min(items.length - 1, i + 1));
    else if (e.key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
    else if (e.key === "Enter" && items.length) choose(items[active]);
    else if (e.key === "Escape") {
      e.stopPropagation(); // the dialog around it stays open
      close();
    } else return;
    e.preventDefault();
  };
  const shown = mixed ? t("settings.modelMixed") : value === "" ? t("settings.modelDefault") : current ? current.label : t("settings.modelGone", { ref: value });
  let i = showDefault ? 1 : 0;
  let lastGroup = "";

  return (
    <div className={`km-mpick${strong ? " strong" : ""}`} ref={box}>
      <button type="button" className="km-mpick-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${shown}`} title={mixed ? undefined : value || undefined} onClick={() => (open ? close() : setOpen(true))}>
        <span className={mixed || value === "" ? "km-mpick-def" : ""}>{shown}</span>
        {!mixed && current?.provider && <small>{current.provider}</small>}
      </button>
      {open && (
        <div className="km-mpick-pop" onKeyDown={onKey}>
          <input ref={input} type="search" value={query} placeholder={t("settings.modelSearch")} aria-label={t("settings.modelSearch")} onChange={(e) => setQuery(e.target.value)} />
          <ul ref={list} role="listbox" aria-label={label}>
            {showDefault && (
              <li role="option" data-i={0} aria-selected={value === ""} className={active === 0 ? "on" : ""} onMouseEnter={() => setActive(0)} onClick={() => choose("")}>
                {t("settings.modelDefault")}
              </li>
            )}
            {rows.map((r) => {
              const n = i++;
              const head = r.group !== lastGroup ? r.group : "";
              lastGroup = r.group;
              return [
                head && <li key={`g:${head}:${n}`} className="km-mpick-group" role="presentation">{head}</li>,
                <li key={r.ref} role="option" data-i={n} aria-selected={r.ref === value} title={r.ref} className={active === n ? "on" : ""} onMouseEnter={() => setActive(n)} onClick={() => choose(r.ref)}>
                  {r.label}
                </li>,
              ];
            })}
            {!rows.length && !showDefault && <li className="km-mpick-none" role="presentation">{t("settings.modelNone")}</li>}
          </ul>
          {matched > rows.length && <span className="km-note">{t("settings.modelMore", { n: matched - rows.length })}</span>}
          {!models.length && (
            <form className="km-mpick-typed" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) choose(typed.trim()); }}>
              <input value={typed} placeholder="provider/model-id" aria-label={t("settings.modelTyped")} onChange={(e) => setTyped(e.target.value)} />
              <button className="btn" type="submit">{t("settings.modelUse")}</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

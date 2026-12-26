// The DM's world book (the design notes), read as it is stored: a record for every power, person and settlement, its
// short text and its newest lines. A window for the checks: what the DM has written, so a wrong line
// can be named and fixed. Read-only. Each person's story with the party is the chronicle's (memory.json), served beside
// the DM's record: under the record when there is one, and in a list of its own for the people the book has no record of.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SAVE_ID } from "@/game/store";
import { call } from "@/lib/api";
import { translate as t } from "@/lib/i18n";
import { GameWindow } from "@/ui/GameWindow";

type BookLine = { d: string; day: number; text: string };
type BookRecord = { id: string; kind: string; name: string; keys: string[]; text: string; lines: BookLine[] };
type Arc = { from: number; to: number; label: string; facts: string[]; feel: string };
type Story = { name: string; story: string; week: number; plain?: boolean; arcs?: Arc[] };
type Book = { book: { records: Record<string, BookRecord>; cursor?: number }; pending: number; stories?: Record<string, Story> };

const KINDS = ["person", "place", "group", "guild"];

export function WorldBook({ onClose }: { onClose: () => void }) {
  const [book, setBook] = useState<Book | null>(null);
  const [failed, setFailed] = useState(false);
  const [find, setFind] = useState("");
  useEffect(() => {
    call<Book>("GET", `/dm/${SAVE_ID}/book`).then(setBook, () => setFailed(true));
  }, []);
  const q = find.trim().toLowerCase();
  const records = book ? Object.values(book.book.records || {}) : [];
  const stories = book?.stories || {};
  const hit = (...xs: string[]) => !q || xs.some((x) => x.toLowerCase().includes(q));
  const others = Object.entries(stories).filter(([id, s]) => !book?.book.records?.[id] && hit(s.name, s.story, ...(s.arcs || []).flatMap((a) => a.facts)));
  const shown = records
    .filter((r) => hit(r.name, r.text, stories[r.id]?.story || "", ...r.lines.map((l) => l.text)))
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.lines.length - a.lines.length || a.name.localeCompare(b.name));
  return createPortal(
    <GameWindow label={t("book.title")} className="km-dialog wood km-held km-book" onClose={onClose}>
      <h2>{t("book.title")}</h2>
      {!book && <p className="km-sub">{failed ? t("held.failed") : t("talk.thinking")}</p>}
      {book && (
        <>
          <p className="km-sub">{t("book.count", { n: records.length, k: records.reduce((s, r) => s + r.lines.length, 0) })}{book.pending ? ` · ${t("book.pending", { n: book.pending })}` : ""}</p>
          <input className="km-input" type="search" value={find} placeholder={t("book.find")} aria-label={t("book.find")} onChange={(e) => setFind(e.target.value)} />
          {!shown.length && !others.length && <p>{t("held.empty")}</p>}
          {shown.map((r) => (
            <section key={r.id} className="km-book-rec">
              <h3>{r.name} <span className="km-sub">· {t(`book.kind.${r.kind}` as "book.kind.person")} · {r.id}</span></h3>
              {r.text && <p className="km-sub">{r.text}</p>}
              {r.lines.length > 0 && <ul>{r.lines.slice().reverse().map((l, i) => <li key={i}>{t("memory.day", { n: l.day })}: {l.text}</li>)}</ul>}
              {stories[r.id] && <StoryLine s={stories[r.id]} />}
            </section>
          ))}
          {others.length > 0 && <h3>{t("book.others")}</h3>}
          {others.map(([id, s]) => (
            <section key={id} className="km-book-rec">
              <h3>{s.name} <span className="km-sub">· {id}</span></h3>
              <StoryLine s={s} />
            </section>
          ))}
        </>
      )}
      <button className="btn cta" onClick={onClose}>{t("talk.back")}</button>
    </GameWindow>,
    document.body,
  );
}

function StoryLine({ s }: { s: Story }) {
  return (
    <>
      {s.arcs && s.arcs.length > 0 && <Arcs arcs={s.arcs} />}
      {s.story && (
        <p>
          <span className="km-sub">{t("book.story", { n: s.week })}{s.plain ? ` · ${t("book.plain")}` : ""}: </span>
          {s.story}
        </p>
      )}
    </>
  );
}
export function Arcs({ arcs }: { arcs: Arc[] }) {
  return (
    <ul>
      {arcs.map((a, i) => (
        <li key={i}>
          <span className="km-sub">{t("book.arc", { a: a.from, b: a.to })}{a.label ? ` · ${a.label}` : ""}: </span>
          {a.facts.join("; ")}
          {a.feel ? <span className="km-sub"> · {a.feel}</span> : null}
        </li>
      ))}
    </ul>
  );
}

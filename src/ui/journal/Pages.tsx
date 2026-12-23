// Two facing pages that turn: the content flows into columns and the book shows one spread at a time (one column on a
// narrow window). Without `paged` (a phone's sheet) it is one page that scrolls.
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { translate as t } from "@/lib/i18n";
import { Icon } from "@/ui/icons";

// `reset`: what the pages show (a filter, a search); a change turns back to the first spread.
export function Pages({ bar, paged, reset = "", children }: { bar?: ReactNode; paged: boolean; reset?: string; children: ReactNode }) {
  const flow = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [count, setCount] = useState(1);
  useEffect(() => setPage(0), [reset]);
  // one spread and the gutter after it: what a turn moves by
  const step = (el: HTMLElement) => el.clientWidth + (parseFloat(getComputedStyle(el).columnGap) || 0);
  useEffect(() => {
    const el = flow.current;
    if (!el || !paged) return;
    // the columns that do not fit run off to the right, so the scroll width says how many spreads there are
    const measure = () => {
      const s = step(el);
      setCount(el.clientWidth > 0 ? Math.max(1, Math.ceil((el.scrollWidth + s - el.clientWidth - 2) / s)) : 1);
    };
    measure();
    const size = new ResizeObserver(measure);
    size.observe(el);
    const words = new MutationObserver(measure);
    words.observe(el, { subtree: true, childList: true, characterData: true });
    return () => {
      size.disconnect();
      words.disconnect();
    };
  }, [paged]);
  const at = Math.min(page, count - 1);
  const turn = (d: number) => setPage(Math.max(0, Math.min(count - 1, at + d)));
  // focus moved by the keyboard to something on another spread: turn to it
  const follow = (e: FocusEvent) => {
    const el = flow.current;
    if (!el || !paged) return;
    const x = e.target.getBoundingClientRect().left - el.getBoundingClientRect().left;
    setPage(Math.max(0, Math.floor(x / step(el))));
  };
  const keys = (e: KeyboardEvent) => {
    if (!paged || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    if (/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return; // the arrows move the caret there
    e.preventDefault();
    turn(e.key === "ArrowRight" ? 1 : -1);
  };
  return (
    <div className={`bk-body${paged ? " paged" : ""}`} onKeyDown={keys}>
      {bar && <div className="bk-bar">{bar}</div>}
      <div className="bk-window-area" onFocus={follow}>
        <div className="bk-flow" ref={flow} style={paged ? { transform: `translateX(calc(${-at} * (100% + var(--gutter))))` } : undefined}>{children}</div>
      </div>
      {paged && (
        <nav className="bk-turn">
          <button type="button" onClick={() => turn(-1)} disabled={at === 0} aria-label={t("book.prev")} title={t("book.prev")}><Icon name="next" size={18} line /></button>
          <span aria-live="polite">{at + 1} / {count}</span>
          <button type="button" onClick={() => turn(1)} disabled={at >= count - 1} aria-label={t("book.next")} title={t("book.next")}><Icon name="next" size={18} line /></button>
        </nav>
      )}
    </div>
  );
}

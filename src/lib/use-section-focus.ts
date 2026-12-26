// The sections beside the dock (Hero, Party, the Journal, Knowledge) are not windows over the game: the dock stays in
// reach, so nothing traps Tab. But they take the focus when they open and give it back when they close, so a keyboard or
// screen reader player does not lose the place.
import { useEffect, useRef } from "react";
import { dialogOpen } from "@/lib/use-dialog";

/** What gets the focus when the open section goes from `was` to `now`; "place" is the map with no section over it. */
export function focusFor(was: string, now: string, book: (s: string) => boolean): "keep" | "back" | "bookmark" | "panel" {
  if (was === now) return "keep";
  if (now === "place") return "back";
  // a turned bookmark: the book is drawn anew, so the bookmark that was pressed is gone
  return book(was) && book(now) ? "bookmark" : "panel";
}

const adrift = (): boolean => !document.activeElement || document.activeElement === document.body;

/** `dock` names the dock's button of a section (its `data-h`). */
export function useSectionFocus(section: string, book: (s: string) => boolean, dock: (s: string) => string): void {
  const last = useRef(section);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const was = last.current;
    last.current = section;
    const what = focusFor(was, section, book);
    // a window over the game has the focus and gives it back by itself
    if (what === "keep" || dialogOpen()) return;
    const go = (el: HTMLElement | null | undefined) => el?.focus({ preventScroll: true });
    const button = (s: string) => document.querySelector<HTMLElement>(`.km-dock [data-h="${dock(s)}"]`);
    if (what === "back") {
      const from = opener.current;
      opener.current = null;
      // the player may have pressed something else already
      if (adrift()) go(from?.isConnected ? from : button(was));
      return;
    }
    if (was === "place") {
      const el = document.activeElement as HTMLElement | null;
      opener.current = el && el !== document.body && !el.closest(".km-dock") ? el : null;
    }
    if (what === "bookmark" && !adrift()) return;
    go(document.querySelector<HTMLElement>(what === "bookmark" ? '.bk-tabs [aria-selected="true"]' : "[data-section]"));
  }, [section]); // eslint-disable-line react-hooks/exhaustive-deps
}

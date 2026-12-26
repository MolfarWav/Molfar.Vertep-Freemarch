// What every window over the game does the same way: it takes the focus when it opens, keeps Tab
// inside itself, closes by Escape and by the phone's back gesture, and gives the focus back to what opened it. Windows
// stack: only the newest one answers. A handled Escape is marked with `preventDefault`, so the shell's own handlers
// (App.tsx) and a window under this one leave the same key press alone.
import { useEffect, useRef, type RefObject } from "react";
import { useBackClose } from "@/lib/use-back-close";

const stack: symbol[] = [];
/** A window is open: the shell's own Escape handlers stand aside. */
export const dialogOpen = (): boolean => stack.length > 0;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const shown = (el: HTMLElement): boolean => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

/** Where Tab goes next inside a window: a stop of `list`, or null to let the browser move on by itself. `at` is the index of the
 *  focused stop, -1 when the focus is not on one of them. */
export function tabStop(count: number, at: number, back: boolean): number | null {
  if (!count) return null;
  if (at < 0) return back ? count - 1 : 0;
  if (back) return at === 0 ? count - 1 : null;
  return at === count - 1 ? 0 : null;
}

/** `close` may answer `false`: the window stays (an encounter that waits for a choice). `open`: a window whose component stays
 *  mounted while it is shut. */
export function useDialog(box: RefObject<HTMLElement | null>, close: () => void | false, open = true): void {
  const run = useRef(close);
  run.current = close;
  useBackClose(open, () => run.current());
  useEffect(() => {
    if (!open) return;
    const me = Symbol();
    stack.push(me);
    const before = document.activeElement as HTMLElement | null;
    // a control with `autoFocus` inside already has it
    if (!box.current?.contains(before)) box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (stack.at(-1) !== me || e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        run.current();
      } else if (e.key === "Tab" && box.current) {
        const list = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown);
        const next = tabStop(list.length, list.indexOf(document.activeElement as HTMLElement), e.shiftKey);
        if (list.length && next === null) return;
        e.preventDefault();
        if (next !== null) list[next].focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      stack.splice(stack.indexOf(me), 1);
      if (before && !box.current?.contains(before)) before.focus?.();
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

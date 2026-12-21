// Hover hints (`title`) do not exist on a phone: holding a finger on a chip or an order shows its hint in a
// bubble instead. A hold of HOLD_MS on an element with a `title` shows it; the click that ends the hold is swallowed, so
// holding an order to read it does not give the order. A finger that moves, or lifts before HOLD_MS, is a plain tap.
// A mouse keeps the browser's own hover hint. Disabled buttons send no pointer events, so their hints stay out of reach.
import { useEffect, useState, type RefObject } from "react";

export const HOLD_MS = 450;
/** How far (px) a finger may drift and still be holding. */
export const HOLD_SLOP = 10;
/** How long (ms) a shown hint stays when nothing else is touched. */
export const HINT_SHOW_MS = 4000;

export interface HoldHint { text: string; x: number; y: number }

/** The element whose hint a touch on `el` reads: the nearest one with a non-empty `title`, inside `box`. */
export function hintTarget(el: Element | null, box: Element | null): HTMLElement | null {
  const hit = (el && typeof el.closest === "function" ? el.closest("[title]") : null) as HTMLElement | null;
  return hit && box && box.contains(hit) && (hit.getAttribute("title") || "").trim() ? hit : null;
}

/** Where the bubble stands: above the element's middle, kept inside the screen's width. */
export function hintSpot(rect: { left: number; top: number; width: number }, width: number): { x: number; y: number } {
  const margin = 90;
  const x = Math.min(Math.max(rect.left + rect.width / 2, margin), Math.max(margin, width - margin));
  return { x, y: Math.max(rect.top, 48) };
}

/** Hold-to-read hints on the elements inside `box`; returns the hint to show (or null). */
export function useHoldHint(box: RefObject<HTMLElement | null>): HoldHint | null {
  const [hint, setHint] = useState<HoldHint | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let hide: ReturnType<typeof setTimeout> | null = null;
    let start: { x: number; y: number } | null = null;
    let held = false;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      start = null;
    };
    const down = (e: PointerEvent) => {
      setHint(null);
      held = false;
      stop();
      if (e.pointerType === "mouse") return;
      const target = hintTarget(e.target as Element, el);
      if (!target) return;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        timer = null;
        held = true;
        const spot = hintSpot(target.getBoundingClientRect(), window.innerWidth);
        setHint({ text: target.getAttribute("title") || "", ...spot });
        if (hide) clearTimeout(hide);
        hide = setTimeout(() => setHint(null), HINT_SHOW_MS);
      }, HOLD_MS);
    };
    const move = (e: PointerEvent) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > HOLD_SLOP) stop();
    };
    const click = (e: MouseEvent) => {
      if (!held) return;
      held = false; // the hold was a read, not a press
      e.preventDefault();
      e.stopPropagation();
    };
    const menu = (e: Event) => {
      if (held || timer) e.preventDefault(); // the long-press menu of the browser would cover the hint
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", stop);
    el.addEventListener("pointercancel", stop);
    el.addEventListener("click", click, true);
    el.addEventListener("contextmenu", menu);
    return () => {
      stop();
      if (hide) clearTimeout(hide);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", stop);
      el.removeEventListener("pointercancel", stop);
      el.removeEventListener("click", click, true);
      el.removeEventListener("contextmenu", menu);
    };
  }, [box]);
  return hint;
}

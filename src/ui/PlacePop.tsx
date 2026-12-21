// The place card on a wide screen (UI plan 003): it stands beside the selected place and follows it through pan,
// zoom and window changes, to the right of the pin where there is room and to the left where there is not.
import { useEffect, useRef } from "react";
import { select, useGame } from "@/game/store";
import { useT } from "@/lib/i18n";
import { Icon } from "@/ui/icons";
import { PlaceCard } from "@/ui/Panels";

const GAP = 18; // between the pin and the card
const TOP = 90; // under the clock
const BOTTOM = 96; // above the dock

export function PlacePop() {
  const t = useT();
  const g = useGame();
  const box = useRef<HTMLElement>(null);
  const id = g.selected;
  useEffect(() => {
    let raf = 0;
    const place = () => {
      raf = requestAnimationFrame(place);
      const el = box.current;
      const host = el?.parentElement;
      if (!el || !host) return;
      const h = host.getBoundingClientRect();
      const pin = host.querySelector(`.km-pin[data-place="${id}"]`)?.getBoundingClientRect();
      const w = el.offsetWidth;
      const room = Math.max(160, h.height - TOP - BOTTOM);
      el.style.maxHeight = `${room}px`;
      const tall = Math.min(el.offsetHeight, room);
      let x = h.width - w - 12;
      let y = TOP;
      if (pin) {
        const right = pin.right - h.left + GAP;
        x = right + w <= h.width - 60 ? right : pin.left - h.left - GAP - w;
        y = pin.top - h.top + pin.height / 2 - tall / 2;
      }
      el.style.left = `${Math.round(Math.max(12, Math.min(h.width - w - 12, x)))}px`;
      el.style.top = `${Math.round(Math.max(TOP, Math.min(h.height - BOTTOM - tall, y)))}px`;
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [id]);
  if (!id) return null;
  return (
    <aside className="km-pop pl-pop" ref={box}>
      <button className="km-x" onClick={() => select(null)} aria-label={t("town.close")}><Icon name="close" size={18} /></button>
      <PlaceCard />
    </aside>
  );
}

// The party's barks: short lines the companions say on their own, stacked in the lower left corner of the
// map area (over the marker they hid the map), then faded. The stack sits above the toasts, the
// dock where the two meet and, on a phone, the bottom sheet. The town layer, mounted in the same area, shows them in the same place.
// The notices of what came, went and was earned (src/game/haul.ts) stand in a stack of their own
// right above the barks, so the two never cover each other and do not run together.
import { useEffect, useRef, type ReactNode } from "react";
import * as L from "@/shared/land.js";
import { useBarks } from "@/game/party";
import { useHaul, type HaulPop } from "@/game/haul";
import type { HaulRow } from "@/lib/haul";
import { usePictures } from "@/game/pictures";
import { titleNamed } from "@/game/hero";
import { game, placeName } from "@/game/store";
import { currentLang, useT } from "@/lib/i18n";
import { Face } from "@/ui/Hud";
import { Icon } from "@/ui/icons";
import { ItemArt } from "@/ui/hero/art";
import { itemTitle } from "@/ui/hero/Doll";

const heroTitleName = (id: string, lang: "en" | "uk"): string => titleNamed(game().st, id, lang, placeName);
// One row of a notice: a picture, the sign and count (or a star for something earned), the words.
function haulRow(r: HaulRow, t: ReturnType<typeof useT>): { ico: ReactNode; mark: string; up: boolean; what: string; why?: string } {
  const lang = currentLang();
  const sk = (k: string) => (L.SKILL_NAMES as Record<string, Record<string, string>>)[k]?.[lang] || k;
  const pts = (n: number) => (n > 0 ? t("haul.points", { n }) : undefined);
  const sign = (s: number, n: number) => `${s > 0 ? "+" : "\u2212"}${n}`;
  switch (r.kind) {
    case "coin": return { ico: <Icon name="coin" size={18} line />, mark: sign(r.sign, r.n), up: r.sign > 0, what: t("haul.coins", { n: r.n }), why: r.why ? t(`haul.${r.sign > 0 ? "in" : "out"}.${r.why}`) : undefined };
    case "item": return { ico: <ItemArt item={r.item} />, mark: sign(r.sign, r.n), up: r.sign > 0, what: itemTitle(r.item) };
    case "xp": return { ico: <Icon name="win" size={18} line />, mark: sign(1, r.n), up: true, what: t("haul.xp") };
    case "rank": return { ico: <Icon name="guild" size={18} line />, mark: "\u2605", up: true, what: t("haul.rank", { rank: r.rank }), why: pts(r.points) };
    case "level": return { ico: <Icon name="hero" size={18} line />, mark: "\u2605", up: true, what: t("haul.level", { n: r.level }), why: pts(r.points) };
    case "skill": return { ico: <Icon name="book" size={18} line />, mark: "\u2605", up: true, what: t("haul.skill", { skill: sk(r.skill), n: r.rank }) };
    case "perk": return { ico: <Icon name="sheet" size={18} line />, mark: "\u2605", up: true, what: t("haul.perk", { skill: sk(r.skill), n: r.rank }) };
    case "title": return { ico: <Icon name="quill" size={18} line />, mark: "\u2605", up: true, what: t("haul.title", { name: heroTitleName(r.id, lang) }) };
    case "fame": return { ico: <Icon name="people" size={18} line />, mark: "\u2605", up: true, what: t("haul.fame", { tier: t(`fame.tier.${r.tier}`) }) };
  }
}

export function HaulNote({ pop }: { pop: HaulPop }) {
  const t = useT();
  return (
    <div className="km-haul" style={{ ["--life" as string]: `${Math.round(pop.until - pop.shown)}ms` }}>
      {pop.rows.map((r, i) => {
        const x = haulRow(r, t);
        const name = "name" in r && r.name ? r.name : "";
        return (
          <div key={i} className={`km-haul-row ${x.up ? "in" : "out"}${r.kind === "coin" || r.kind === "item" || r.kind === "xp" ? "" : " grow"}`}>
            <span className="km-haul-ico" aria-hidden="true">{x.ico}</span>
            <strong className="km-haul-n">{x.mark}</strong>
            <span className="km-haul-what">
              {name && <b>{name}: </b>}
              {x.what}
              {x.why && <small>{x.why}</small>}
            </span>
          </div>
        );
      })}
      {pop.more > 0 && <div className="km-haul-more">{t("haul.more", { n: pop.more })}</div>}
    </div>
  );
}

export function Barks() {
  const { barks } = useBarks();
  const hauls = useHaul();
  const pictures = usePictures(); // the same faces as the party's rings on top of the map (the Hud loads them)
  const box = useRef<HTMLDivElement>(null);
  const any = barks.length + hauls.length > 0;
  useEffect(() => {
    if (!any) return;
    let raf = 0;
    const place = () => {
      raf = requestAnimationFrame(place);
      const host = box.current;
      if (!host) return;
      const sheet = host.parentElement?.querySelector<HTMLElement>(".km-sheet");
      const hr = host.getBoundingClientRect();
      const sr = sheet?.getBoundingClientRect();
      // above the bottom sheet (a phone) and above the toasts, which share this corner
      const tr = document.querySelector<HTMLElement>(".km-toasts")?.getBoundingClientRect();
      // only what lies in the lower half: on a phone the toasts hang from the top
      const under = (r?: DOMRect) => (r && r.height > 0 && r.top > hr.top + hr.height / 2 && r.top < hr.bottom && r.left < hr.left + 320 && r.right > hr.left ? hr.bottom - r.top + 6 : 0);
      const dr = host.parentElement?.querySelector<HTMLElement>(".km-dock")?.getBoundingClientRect();
      const lift = Math.round(Math.max(under(sr), under(tr), under(dr)));
      host.style.setProperty("--lift", `${lift}px`);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [any]);
  if (!any) return null;
  return (
    <div className="km-barks" ref={box}>
      <div className="km-barkstack" role="log" aria-live="polite">
        {hauls.length > 0 && (
          <div className="km-haulstack">
            {hauls.map((h) => <HaulNote key={h.id} pop={h} />)}
          </div>
        )}
        {barks.map((b) => (
          <div key={b.id} className={`km-bark km-mate-${b.who}`} style={{ ["--life" as string]: `${Math.round(b.until - b.shown)}ms` }}>
            <span className="km-bark-ava" aria-hidden="true"><Face who={b.who} name={b.name} pictures={pictures} /></span>
            <span className="km-bark-body">
              <strong>{b.name}</strong>
              <span>{b.text}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

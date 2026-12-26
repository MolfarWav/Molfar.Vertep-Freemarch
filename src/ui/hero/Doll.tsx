// The paper doll, the belt and the bag (the design notes): `party.kit` as it is, over the painted figure. A tap
// opens the thing's card; on a wide screen an item is also dragged to a slot, the belt or the bag.
import { useState, type DragEvent } from "react";
import * as L from "@/shared/land.js";
import { findItem, type Item, type Kit } from "@/game/hero";
import { kitMove } from "@/game/store";
import { currentLang, useT, translate } from "@/lib/i18n";
import { DOLL_ART, Glyph, ItemArt, SLOT_GLYPH } from "@/ui/hero/art";

export type Sel =
  | { k: "item"; id: string }
  | { k: "slot"; slot: string }
  | { k: "beltSlot"; at: number }
  | { k: "attr"; id: string }
  | { k: "derived"; id: string }
  | { k: "wounds" }
  | { k: "skill"; id: string }
  | { k: "perk"; id: string }
  | { k: "pick"; skill: string; rank: number }
  | { k: "ava" }
  | { k: "mini" };

export interface Figure3 { sex: "f" | "m"; look: "sil" | "mini" }

// where each slot stands on the figure, in per cent of the doll
const SPOTS: Record<string, [number, number]> = {
  helmet: [50, 9], cloak: [15, 20], trinket: [85, 20], armour: [50, 30], gloves: [15, 44], clothes: [85, 44],
  weapon: [15, 66], offhand: [85, 66], boots: [50, 82],
};

export const itemTitle = (item: Item): string => (item.known ? L.itemTitle(item.base, item.q, currentLang(), item.look) : translate("hero.item.unknown"));

/** The condition of a piece that wears (weapon, shield, armour), 0 to 100, or null for one that never wears (the number shows on the item itself, not only in its card). */
export const wearOf = (item: Item | null): number | null => (item && L.wears(item.base) ? Math.round(L.conditionOf(item)) : null);
/** The item's name with its condition, for a tooltip and a screen reader. */
const titled = (item: Item): string => {
  const n = wearOf(item);
  return n === null ? itemTitle(item) : `${itemTitle(item)} · ${translate("hero.wear", { n })}`;
};
/** The bar and the number of a piece's condition, laid over its cell: amber at the warning line, red when broken. */
export function Wear({ item }: { item: Item | null }) {
  const n = wearOf(item);
  if (n === null) return null;
  const tone = n <= 0 ? " broken" : n <= L.RULES.items.wear.warn ? " warn" : n < 100 ? " used" : "";
  return (
    <span className={`hs-wear${tone}`} aria-hidden="true">
      <i style={{ width: `${n}%` }} />
      <b>{n}</b>
    </span>
  );
}

export interface Drag { id: string | null; set: (id: string | null) => void }

const dragProps = (drag: Drag | null, item: Item | null) =>
  drag && item
    ? {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          e.dataTransfer.setData("text/plain", item.id);
          e.dataTransfer.effectAllowed = "move";
          drag.set(item.id);
        },
        onDragEnd: () => drag.set(null),
      }
    : {};
const dropProps = (can: boolean, drop: (id: string) => void) =>
  can
    ? {
        onDragOver: (e: DragEvent) => e.preventDefault(),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          const id = e.dataTransfer.getData("text/plain");
          if (id) drop(id);
        },
      }
    : {};

/** One cell with an item in it, or an empty one: the belt, the bag. */
function Cell({ item, label, drag, onTap, drop, glyph }: { item: Item | null; label: string; drag: Drag | null; onTap: (() => void) | null; drop?: (id: string) => void; glyph?: string }) {
  const title = item ? titled(item) : label;
  const over = drop && drag?.id ? " target" : "";
  return (
    <button
      type="button"
      className={`hs-cell${item ? ` full q${item.known ? item.q : "x"}` : ""}${over}`}
      aria-label={title}
      title={title}
      disabled={!onTap}
      onClick={onTap || undefined}
      {...dragProps(drag, item)}
      {...dropProps(!!drop && !!drag?.id, drop!)}
    >
      {item ? <ItemArt item={item} /> : glyph ? <Glyph id={glyph} /> : null}
      {item && !item.known && <span className="hs-un" aria-hidden="true">?</span>}
      <Wear item={item} />
    </button>
  );
}

export function Belt({ kit, who, drag, onPick }: { kit: Kit; who: string; drag: Drag | null; onPick: (s: Sel) => void }) {
  const t = useT();
  return (
    <div className="hs-belt" role="group" aria-label={t("hero.belt")}>
      {kit.belt.map((item, at) => (
        <Cell
          key={at}
          item={item}
          label={t("hero.beltEmpty", { n: at + 1 })}
          glyph="flask"
          drag={drag}
          onTap={() => onPick(item ? { k: "item", id: item.id } : { k: "beltSlot", at })}
          drop={(id) => kitMove({ kind: "belt", item: id, at }, who)}
        />
      ))}
    </div>
  );
}

export function Doll({ kit, who, mode, figure, onFigure, drag, onPick, belt, totals }: {
  kit: Kit | null; // null: a person of the world (nothing seen)
  who: string; // whose body a thing dropped on a slot goes to
  mode: "hero" | "companion" | "person";
  figure: Figure3;
  onFigure: (f: Figure3) => void;
  drag: Drag | null;
  onPick: (s: Sel) => void;
  belt: boolean;
  totals: string[];
}) {
  const t = useT();
  // the weapon set shown on the weapon and off-hand spots: the first is the one in hand
  const [set, setSet] = useState(1);
  const shown = (kind: string) => (kind === "weapon" || kind === "offhand" ? L.setSlot(kind, set) : kind);
  const held = kit?.worn[shown("weapon")];
  const twoHands = !!held && (L.ITEMS as any)[held.base]?.hands === 2;
  const dragged = kit && drag?.id ? findItem(kit, drag.id) : null;
  const canDrop = (slot: string) =>
    !!dragged && dragged.where !== "worn" && !(L.slotKind(slot) === "offhand" && twoHands) && (!dragged.item.known || (L.slotsOf(dragged.item.base) as string[]).includes(L.slotKind(slot)));
  const filled = (n: number) => !!kit && !!(kit.worn[L.setSlot("weapon", n)] || kit.worn[L.setSlot("offhand", n)]);
  return (
    <div className="hs-doll">
      <img className="hs-figure" src={DOLL_ART[figure.look][figure.sex]} alt="" draggable={false} />
      {(L.SLOTS as string[]).map((kind) => {
        const [x, y] = SPOTS[kind];
        const slot = shown(kind);
        const item = kit?.worn[slot] || null;
        const blocked = kind === "offhand" && twoHands && !item;
        const name = slot === kind ? t(`hero.slot.${kind}`) : `${t(`hero.slot.${kind}`)} · ${t("hero.set", { n: set })}`;
        const title = item ? `${name}: ${titled(item)}` : mode === "person" ? `${name}: ${t("hero.unseen")}` : blocked ? `${name}: ${t("hero.offhandBlocked")}` : name;
        return (
          <div key={slot} className="hs-spot" style={{ left: `${x}%`, top: `${y}%` }}>
            <button
              type="button"
              className={`hs-slot${item ? ` full q${item.known ? item.q : "x"}` : ""}${blocked ? " blocked" : ""}${canDrop(slot) ? " target" : ""}`}
              aria-label={title}
              title={title}
              onClick={() => onPick(item ? { k: "item", id: item.id } : { k: "slot", slot })}
              {...dragProps(drag, item)}
              {...dropProps(canDrop(slot), (id) => kitMove({ kind: "equip", item: id, slot }, who))}
            >
              {item ? <ItemArt item={item} /> : mode === "person" ? <span className="hs-q">?</span> : <Glyph id={blocked ? "lock" : SLOT_GLYPH[kind]} />}
              {item && !item.known && <span className="hs-un" aria-hidden="true">?</span>}
              <Wear item={item} />
            </button>
            <span className="hs-slotname" aria-hidden="true">{name}</span>
          </div>
        );
      })}
      {kit && mode !== "person" && (
        <div className="hs-sets" style={{ left: "15%", top: "78%" }} role="group" aria-label={t("hero.sets")}>
          {Array.from({ length: L.WEAPON_SETS }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" className={`${n === set ? "on" : ""}${filled(n) ? " has" : ""}`} aria-pressed={n === set} title={t(n === 1 ? "hero.setFirst" : "hero.set", { n })} onClick={() => setSet(n)}>
              {["I", "II", "III"][n - 1]}
            </button>
          ))}
          {set > 1 && filled(set) && (
            <button type="button" className="take" title={t("hero.setTake")} aria-label={t("hero.setTake")} onClick={() => { kitMove({ kind: "set", n: set }, who); setSet(1); }}>⇄</button>
          )}
        </div>
      )}
      {belt && kit && (
        <div className="hs-spot hs-beltspot" style={{ left: "50%", top: "56%" }}>
          <Belt kit={kit} who={who} drag={drag} onPick={onPick} />
          <span className="hs-slotname" aria-hidden="true">{t("hero.belt")}</span>
        </div>
      )}
      <button type="button" className="hs-figbtn left" onClick={() => onFigure({ ...figure, sex: figure.sex === "f" ? "m" : "f" })} aria-label={t("hero.figure.sex")} title={t("hero.figure.sex")}>
        {figure.sex === "f" ? "♀" : "♂"}
      </button>
      <button type="button" className="hs-figbtn right" onClick={() => onFigure({ ...figure, look: figure.look === "sil" ? "mini" : "sil" })} aria-label={t("hero.figure.look")} title={t("hero.figure.look")}>
        {figure.look === "sil" ? "◐" : "♟"}
      </button>
      {totals.length > 0 && <div className="hs-totals">{totals.map((x) => <span key={x} className="hs-chip">{x}</span>)}</div>}
    </div>
  );
}

export function Bag({ kit, who, purse, load, drag, onPick }: { kit: Kit; who: string; purse: number; load: [number, number]; drag: Drag | null; onPick: (s: Sel) => void }) {
  const t = useT();
  const drop = (id: string) => {
    const f = findItem(kit, id);
    if (f?.where === "worn") kitMove({ kind: "unequip", slot: f.at }, who);
    else if (f?.where === "belt") kitMove({ kind: "belt", item: id, at: null });
  };
  const [over, setOver] = useState(false);
  return (
    <section className={`hs-blk${over && drag?.id ? " hs-dropping" : ""}`} aria-label={t("hero.bag")} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
      <h3>
        {t(who === "hero" ? "hero.bag" : "hero.partyBag")}
        <span className="hs-r hs-coins"><span className="hs-coinpic" />{t("top.coins", { n: purse })}</span>
      </h3>
      <div className="hs-bag" {...dropProps(!!drag?.id, drop)}>
        {Array.from({ length: L.RULES.items.bagMax }, (_, i) => {
          const item = kit.bag[i] || null;
          return <Cell key={item?.id || `e${i}`} item={item} label={t("hero.empty")} drag={drag} onTap={item ? () => onPick({ k: "item", id: item.id }) : null} />;
        })}
      </div>
      <div className="hs-load">
        <span>{t("hero.load")}</span>
        <span className="hs-track" role="meter" aria-label={t("hero.load")} aria-valuemin={0} aria-valuemax={load[1]} aria-valuenow={load[0]}>
          <i style={{ width: `${Math.min(100, Math.round((load[0] / load[1]) * 100))}%` }} />
        </span>
        <span>{load[0]}/{load[1]}</span>
      </div>
      {drag && <p className="km-note">{t("hero.dragHint")}</p>}
    </section>
  );
}

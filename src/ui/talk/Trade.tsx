// The trade tab of the talk window: what the trader sells this week, what the bag holds that he would take,
// and one haggle. A smith also mends worn gear and sells the camp's whetstone, a priest or a herbalist treats injuries for coins. The deal is land's (`buyOffer`, `sellItem`, `haggleShop`); the trader's lines are plain words of code
// (`trade.say.*`). A model may word them later; nothing here waits for one.
import { useState } from "react";
import * as L from "@/shared/land.js";
import { tradeBuy, tradeHaggle, tradeRepair, tradeSell, tradeTreat, tradeWhetstone, useGame } from "@/game/store";
import { itemFacts } from "@/game/hero";
import { currentLang, translate as t } from "@/lib/i18n";
import { Icon } from "@/ui/icons";
import { ItemArt } from "@/ui/hero/art";

type Side = "buy" | "sell" | "repair" | "treat";
interface Row { key: string; item: { id: string; base: string; q: number; known: boolean; look?: string; hp?: number }; price: number; gone?: boolean; resale?: boolean; run: () => void; blocked: string | null }

// one short line of what an item does
function facts(item: Row["item"]): string {
  const f = itemFacts(item as any);
  const out: string[] = [];
  if (f.atk) out.push(t("hero.fx.atk", { n: f.atk.toFixed(2) }));
  if (f.armour !== null) out.push(t("hero.fx.armour", { n: f.armour }));
  for (const a of f.attrs) out.push(t("hero.fx.attr", { attr: t(`hero.attr.${a.attr}`), n: a.n }));
  if (f.heal !== null) out.push(t("hero.fx.heal", { n: f.heal }));
  if (f.broken) out.push(t("trade.broken"));
  else if (f.cond < 100) out.push(t("trade.cond", { n: f.cond }));
  out.push(t("hero.fx.weight", { w: f.weight }));
  return out.join(" · ");
}

export function Trade({ id, say }: { id: string; say?: string }) {
  const g = useGame();
  const st = g.st;
  const lang = currentLang();
  const [side, setSide] = useState<Side>("buy");
  const kind: string = L.personById(st, id)?.folk?.kind || "";
  const mends = (L.RULES.items.wear.trades as string[]).includes(kind);
  const heals = (L.RULES.healer.trades as string[]).includes(kind);
  const block = L.shopBlock(st, id);
  const mul = L.shopMul(st, id);
  const purse: number = st.party.purse;
  const cash: number = L.shopCash(st, id);
  const mendRows = mends ? (L.repairList(st, id) as any[]) : [];
  const hurt = heals ? (L.healerList(st) as any[]) : [];
  const total = (list: { price: number }[]) => list.reduce((n, x) => n + x.price, 0);
  const W = L.RULES.camp.jobs.whetstone;
  const sellsWheel = (W.trades as string[]).includes(kind);
  const rows: Row[] = side === "repair"
    ? mendRows.map((o) => ({
      key: `m${o.id}`,
      item: { id: o.id, base: o.base, q: o.q, known: o.known, look: o.look, hp: o.hp },
      price: o.price,
      blocked: purse < o.price ? "no_coins" : null,
      run: () => tradeRepair(o.id),
    }))
    : side === "treat" ? []
    : side === "buy"
    ? (L.shopOffers(st, id) as any[]).map((o) => ({
      key: `b${o.i}`,
      item: { id: `offer${o.i}`, base: o.base, q: o.q, known: true, look: o.look },
      price: o.price,
      gone: o.gone,
      resale: o.resale,
      blocked: o.gone ? "gone" : purse < o.price ? "no_coins" : null,
      run: () => tradeBuy(o.i),
    }))
    : (L.shopSells(st, id) as any[]).map((o) => ({
      key: `s${o.id}`,
      item: { id: o.id, base: o.base, q: o.q, known: true, look: o.look },
      price: o.price,
      blocked: o.afford ? null : "no_cash",
      run: () => tradeSell(o.id),
    }));
  return (
    <div className="tk-trade">
      <div className="tk-trade-bar">
        <span className="tk-purse"><Icon name="coin" size={18} line />{t("trade.purse", { n: purse })}</span>
        <span className="tk-purse tk-theirs" title={t("trade.theirsHint")}>{t("trade.theirs", { n: cash })}</span>
        <button className="btn" disabled={!!block || mul.haggled} onClick={tradeHaggle} title={t("trade.haggleHint")} aria-label={t("trade.haggle")}>
          {t("trade.haggle")}
        </button>
      </div>
      {mul.haggled && <p className={`tk-haggled${mul.won ? " won" : ""}`}>{t(mul.won ? "trade.haggleWon" : "trade.haggleLost", { days: L.RULES.shop.haggleDays })}</p>}
      {say && <p className="tk-say">{say}</p>}
      {block && <p className="km-note">{t(`trade.err.${block}`)}</p>}
      <div className="km-seg tk-trade-seg" role="group" aria-label={t("trade.side")}>
        <button className={`btn${side === "buy" ? " on" : ""}`} aria-pressed={side === "buy"} onClick={() => setSide("buy")}>{t("trade.buy")}</button>
        <button className={`btn${side === "sell" ? " on" : ""}`} aria-pressed={side === "sell"} onClick={() => setSide("sell")}>{t("trade.sell")}</button>
        {mends && <button className={`btn${side === "repair" ? " on" : ""}`} aria-pressed={side === "repair"} onClick={() => setSide("repair")}>{t("trade.repair")}</button>}
        {heals && <button className={`btn${side === "treat" ? " on" : ""}`} aria-pressed={side === "treat"} onClick={() => setSide("treat")}>{t("trade.treat")}</button>}
      </div>
      {side === "repair" && sellsWheel && (
        <ul className="tk-goods">
          <li>
            <span className="tk-good-name">
              <strong>{t("trade.whetstone")}</strong>
              <span className="km-sub">{st.party.whetstone ? t("trade.whetstoneHave") : t("trade.whetstoneHint", { cap: W.cap })}</span>
            </span>
            {!st.party.whetstone && <span className="tk-price"><Icon name="coin" size={16} line />{W.price}</span>}
            {!st.party.whetstone && (
              <button className="btn" disabled={!!block || purse < W.price} title={purse < W.price ? t("trade.err.no_coins") : undefined} onClick={tradeWhetstone}>
                {t("trade.whetstoneBuy", { n: W.price })}
              </button>
            )}
          </li>
        </ul>
      )}
      {side === "repair" && mendRows.length > 1 && (
        <button className="btn cta" disabled={!!block || purse < Math.min(...mendRows.map((o) => o.price))} onClick={() => tradeRepair()}>{t("trade.repairAll", { n: total(mendRows) })}</button>
      )}
      {side === "treat" && (hurt.length ? (
        <>
          <ul className="tk-goods">
            {hurt.map((x) => (
              <li key={`h${x.id}`}>
                <span className="tk-good-name">
                  <strong>{t("trade.injury", { who: x.who === "hero" ? st.party.name || t("enc.you") : L.personById(st, x.name)?.name || "?", sev: t(`hero.injury.${x.sev}`), attr: t(`hero.attr.${x.attr}`) })}</strong>
                </span>
                <span className="tk-price"><Icon name="coin" size={16} line />{x.price}</span>
              </li>
            ))}
          </ul>
          <p className="km-sub">{t("trade.treatHint")}</p>
          <button className="btn cta" disabled={!!block || purse < Math.min(...hurt.map((x) => x.price))} onClick={tradeTreat}>{t("trade.treatAll", { n: total(hurt) })}</button>
        </>
      ) : <p className="km-empty">{t("trade.err.no_injury")}</p>)}
      {side !== "treat" && !rows.length && <p className="km-empty">{t(side === "buy" ? "trade.emptyShelf" : side === "repair" ? "trade.err.nothing_worn" : "trade.emptyBag")}</p>}
      <ul className="tk-goods">
        {rows.map((r) => (
          <li key={r.key} className={r.gone ? "gone" : undefined}>
            <span className="tk-good-pic"><ItemArt item={r.item} /></span>
            <span className="tk-good-name">
              <strong>{L.itemTitle(r.item.base, r.item.q, lang, r.item.look)}</strong>
              <span className="km-sub">{r.resale ? `${t("trade.resale")} · ` : ""}{facts(r.item)}</span>
            </span>
            <span className="tk-price"><Icon name="coin" size={16} line />{r.price}</span>
            <button className={`btn${side === "buy" && !r.blocked ? " cta" : ""}`} disabled={!!block || !!r.blocked} title={r.blocked && !r.gone ? t(`trade.err.${r.blocked}`) : undefined} onClick={r.run} aria-label={t(side === "buy" ? "trade.buyOne" : side === "repair" ? "trade.repairOne" : "trade.sellOne", { name: L.itemTitle(r.item.base, r.item.q, lang, r.item.look) })}>
              {r.gone ? t("trade.gone") : t(side === "buy" ? "trade.buy" : side === "repair" ? "trade.repair" : "trade.sell")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

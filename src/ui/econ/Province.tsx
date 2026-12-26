// A settlement's plate and its market of lots. The plate shows what the party can learn of a place
// at a glance, in words and colours, never the economy's numbers (decision 2); the market buys and sells the province's
// goods by the lot, and carts in the town. The rules are land's (`placePlate`, `lotMarket`, `tradeLots`, `tradeCart`).
import { useState } from "react";
import * as L from "@/shared/land.js";
import { investWork, openRoad, payDues, personName, placeName, plotBuild, plotStore, tradeCart, tradeLots, tradePlot, tradeShare, useGame } from "@/game/store";
import { currentLang, translate as t, refusal } from "@/lib/i18n";
import { Icon } from "@/ui/icons";
import { PlateButton } from "@/ui/PlateButton";
import { InfoPopup } from "@/ui/InfoPopup";

type Tone = "good" | "mid" | "bad" | "gold";
const tone5 = (n: number): Tone => (n <= 1 ? "bad" : n === 2 ? "mid" : "good");
const toneTier = (n: number): Tone => (n < 0 ? "bad" : n === 0 ? "mid" : "good");
const PRICE_TONE: Record<string, Tone> = { scarce: "bad", dear: "mid", fair: "gold", cheap: "good", glut: "good" };

const goods = (list: string[]): string => list.map((g) => L.econGoodName(g, currentLang())).join(", ");

/** The place at a glance: people, how it lives, its lord, what is short and cheap, what happened there lately. */
export function SettlementPlate({ placeId }: { placeId: string }) {
  const g = useGame();
  const [open, setOpen] = useState(false);
  const p: any = g.st && L.placePlate(g.st, placeId);
  if (!p) return null;
  const chips: [string, Tone][] = [
    [t(`plate.size.${p.size}`), "gold"],
    [t(`plate.prosper.${p.prosper}`), tone5(p.prosper)],
    [t(`plate.order.${p.order}`), tone5(p.order)],
  ];
  if (p.tax !== null) chips.push([t(`plate.tax.${p.tax}`), p.tax <= 1 ? "good" : p.tax === 2 ? "mid" : "bad"]);
  if (p.loyal !== null) chips.push([t(`plate.loyal.${p.loyal}`), toneTier(p.loyal)]);
  if (p.hungry) chips.push([t("plate.hungry"), "bad"]);
  if (p.owes) chips.push([t("plate.owes"), "mid"]);
  if (p.fair === 0) chips.push([t("plate.fairNow"), "gold"]);
  else if (p.fair != null) chips.push([t("plate.fairIn", { n: p.fair }), "gold"]);
  // all of it sits behind one button, so the card stays short; the words are the same as before
  return (
    <>
      <div className="km-actions pv-plate-open">
        <PlateButton icon="about" label={t("plate.title")} onClick={() => setOpen(true)} />
      </div>
      {open && (
        <InfoPopup title={t("plate.title")} onClose={() => setOpen(false)} className="pv-plate-dialog">
          <section className="pv-plate" aria-label={t("plate.title")}>
            <p className={`pv-att pv-att${p.attitude}`}>{t(`town.att.${p.attitude}`)}</p>
            <div className="km-chips">{chips.map(([w, c]) => <span key={w} className={`km-chip ${c}`}>{w}</span>)}</div>
            {p.lord && (
              <p className="pv-lord">
                <strong>{t("plate.lord", { name: personName(p.lord) })}</strong>
                {p.policy ? `, ${t(`plate.policy.${p.policy}`)}. ` : ". "}
                <span className={`pv-tier ${toneTier(p.lordTier)}`}>{t(`plate.lordTier.${p.lordTier}`)}</span>
              </p>
            )}
            {p.short.length > 0 && <p className="pv-goods bad">{t("plate.short", { list: goods(p.short) })}</p>}
            {p.cheap.length > 0 && <p className="pv-goods good">{t("plate.cheap", { list: goods(p.cheap) })}</p>}
            {!p.short.length && !p.cheap.length && <p className="km-sub">{t("plate.even")}</p>}
            {p.facts.length > 0 && <ul className="pv-facts">{p.facts.map((k: string) => <li key={k}>{t(`plate.fact.${k}`)}</li>)}</ul>}
          </section>
        </InfoPopup>
      )}
    </>
  );
}

const QTY = [1, 5, 20];

/** The market of lots where the party stands: a button opens it, so the card stays short. */
export function LotMarket({ placeId }: { placeId: string }) {
  const g = useGame();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState(1);
  const st = g.st;
  if (!st || !L.econNode(st, placeId)) return null;
  const block: string | null = L.lotBlock(st, placeId);
  if (!open) {
    return (
      <div className="km-actions">
        <PlateButton icon="coin" label={t("lots.open")} disabled={!!block} title={block ? refusal("lots.err", block) : undefined} onClick={() => setOpen(true)} />
      </div>
    );
  }
  const lang = currentLang();
  const cargo = st.party.cargo || { cart: false, lots: {} };
  const load: number = L.cargoLots(cargo);
  const cap: number = L.cargoCap(st);
  const rows: any[] = L.lotMarket(st, placeId);
  const town = L.placeById(st, placeId)?.kind === "town";
  const cartCost: number = L.cartPrice(st, placeId);
  return (
    <section className="pv-market" aria-label={t("lots.title")}>
      <h3>{t("lots.title")}<button type="button" className="link" onClick={() => setOpen(false)}>{t("lots.close")}</button></h3>
      <div className="pv-bar">
        <span className="tk-purse"><Icon name="coin" size={18} line />{t("trade.purse", { n: st.party.purse })}</span>
        <span className="tk-purse"><Icon name="bag" size={18} line />{t("lots.load", { n: load, cap })}</span>
      </div>
      {!cargo.cart && <p className="km-note">{t("lots.noCart")}</p>}
      {block && <p className="km-note">{refusal("lots.err", block)}</p>}
      <div className="km-seg pv-qty" role="group" aria-label={t("lots.qty")}>
        {QTY.map((n) => (
          <button key={n} type="button" className={`btn${qty === n ? " on" : ""}`} aria-pressed={qty === n} onClick={() => setQty(n)}>{n === 20 ? t("lots.all") : n}</button>
        ))}
      </div>
      {!rows.length && <p className="km-empty">{t("lots.empty")}</p>}
      <ul className="pv-lots">
        {rows.map((r) => {
          const name = L.econGoodName(r.good, lang);
          const buy = L.lotQuote(st, placeId, r.good, Math.min(qty, Math.max(0, cap - load)), "buy");
          const sell = L.lotQuote(st, placeId, r.good, Math.min(qty, r.have), "sell");
          const canBuy = !block && buy.n > 0 && st.party.purse >= buy.coins;
          const canSell = !block && sell.n > 0;
          return (
            <li key={r.good}>
              <span className="pv-good">
                <strong>{name}</strong>
                <span className="km-sub">
                  <span className={`km-chip ${PRICE_TONE[r.word]}`}>{t(`price.${r.word}`)}</span>{" "}
                  {r.spare > 0 ? t("lots.spare", { n: r.spare }) : t("lots.none")}
                  {r.have > 0 ? ` · ${t("lots.have", { n: r.have })}` : ""}
                </span>
              </span>
              <button type="button" className={`btn${canBuy ? " cta" : ""}`} disabled={!canBuy} onClick={() => tradeLots(placeId, r.good, buy.n, "buy")} title={buy.n ? t("lots.buyHint", { lots: L.lotWords(r.good, buy.n, lang), coins: buy.coins }) : undefined}>
                {t("lots.buy", { n: buy.n || "" }).trim()} <Icon name="coin" size={14} line />{buy.n ? buy.coins : r.buy}
              </button>
              <button type="button" className="btn" disabled={!canSell} onClick={() => tradeLots(placeId, r.good, sell.n, "sell")} title={sell.n ? t("lots.sellHint", { lots: L.lotWords(r.good, sell.n, lang), coins: sell.coins }) : undefined}>
                {t("lots.sell", { n: sell.n || "" }).trim()} <Icon name="coin" size={14} line />{sell.n ? sell.coins : r.sell}
              </button>
            </li>
          );
        })}
      </ul>
      {town && (
        <>
          <div className="km-actions">
            {!cargo.cart
              ? <PlateButton icon="coin" label={t("lots.cartBuy", { n: cartCost })} disabled={!!block || st.party.purse < cartCost} onClick={() => tradeCart("buy")} />
              : <PlateButton icon="pay" label={t("lots.cartSell", { n: Math.floor(cartCost * L.RULES.econ.lot.cart.back) })} disabled={!!block} onClick={() => tradeCart("sell")} />}
          </div>
          <p className="km-note">{t("lots.cartHint", { n: L.RULES.econ.lot.cart.cap })}</p>
        </>
      )}
    </section>
  );
}

/** The party's money in the province where it stands: fund a work the place lacks, pay what a
 *  village owes its lord, take a share in a road's caravan, buy a plot in the town and build on it, pay for a new road
 * . A button opens it, as the market. */
export function Stakes({ placeId }: { placeId: string }) {
  const g = useGame();
  const [open, setOpen] = useState(false);
  const st = g.st;
  const node: any = st && L.econNode(st, placeId);
  if (!st || !node) return null;
  const block: string | null = L.lotBlock(st, placeId);
  if (!open) {
    return (
      <div className="km-actions">
        <PlateButton icon="pay" label={t("stakes.open")} disabled={!!block} title={block ? refusal("lots.err", block) : undefined} onClick={() => setOpen(true)} />
      </div>
    );
  }
  const lang = currentLang();
  const purse: number = st.party.purse;
  const h: any = st.party.holdings || { works: [], shares: [], plot: null };
  const works: any[] = L.investOptions(st, placeId);
  const roads: any[] = L.shareOptions(st, placeId);
  const S = L.RULES.econ.invest.share;
  const famous = L.fameNow(st).tier >= S.fame;
  const town = L.placeById(st, placeId)?.kind === "town";
  const plotCost: number = L.plotPrice(st, placeId);
  const owes = Math.round(node.owes || 0);
  const here = h.works.filter((w: any) => w.place === placeId);
  const P = L.RULES.econ.invest.plot;
  const buildCost: Record<string, number> = P.build;
  const myPlot = h.plot && h.plot.place === placeId ? h.plot : null;
  const built: Record<string, number> = (myPlot && myPlot.built) || {};
  const stored: Record<string, number> = (myPlot && myPlot.lots) || {};
  const carried: Record<string, number> = (st.party.cargo && st.party.cargo.lots) || {};
  const storeGoods = Object.keys({ ...stored, ...carried }).filter((k) => (stored[k] || 0) + (carried[k] || 0) > 0).sort();
  const newRoads: any[] = g.grid ? L.roadOptions(st, g.grid, placeId) : [];
  const R = L.RULES.econ.road;
  const pending = ((st.econ && st.econ.built) || []).filter((r: any) => !r.opened && (r.a === placeId || r.b === placeId));
  const roadsFull = ((st.econ && st.econ.built) || []).length >= R.max;
  return (
    <section className="pv-market" aria-label={t("stakes.title")}>
      <h3>{t("stakes.title")}<button type="button" className="link" onClick={() => setOpen(false)}>{t("stakes.close")}</button></h3>
      <div className="pv-bar">
        <span className="tk-purse"><Icon name="coin" size={18} line />{t("trade.purse", { n: purse })}</span>
      </div>
      {block && <p className="km-note">{refusal("lots.err", block)}</p>}
      {owes > 0 && node.liege && (
        <div className="km-actions">
          <PlateButton icon="pay" label={t("stakes.dues", { n: owes })} disabled={!!block || purse < owes} onClick={() => payDues(placeId)} />
        </div>
      )}
      <h4>{t("stakes.works")}</h4>
      {here.length > 0 && <p className="km-sub">{t("stakes.have", { list: here.map((w: any) => L.econWorkName(w.work, lang)).join(", ") })}</p>}
      {!works.length && <p className="km-empty">{t("stakes.noWorks")}</p>}
      <ul className="pv-lots">
        {works.map((w) => (
          <li key={w.work}>
            <span className="pv-good"><strong>{L.econWorkName(w.work, lang)}</strong></span>
            <button type="button" className={`btn${!block && purse >= w.cost ? " cta" : ""}`} disabled={!!block || purse < w.cost} onClick={() => investWork(placeId, w.work)}>
              {t("stakes.fund")} <Icon name="coin" size={14} line />{w.cost}
            </button>
          </li>
        ))}
      </ul>
      <p className="km-note">{t("stakes.worksHint")}</p>
      {roads.length > 0 && (
        <>
          <h4>{t("stakes.shares")}</h4>
          {!famous && <p className="km-note">{t("stakes.needFame")}</p>}
          <ul className="pv-lots">
            {roads.map((r) => (
              <li key={r.to}>
                <span className="pv-good">
                  <strong>{placeName(r.to)}</strong>
                  <span className="km-sub">{r.coins ? t("stakes.share", { n: r.coins, max: S.max }) : t("stakes.noShare")}</span>
                </span>
                <button type="button" className="btn" disabled={!!block || !famous || purse < S.step || r.coins + S.step > S.max} onClick={() => tradeShare(placeId, r.to, "in")}>
                  {t("stakes.put")} <Icon name="coin" size={14} line />{S.step}
                </button>
                <button type="button" className="btn" disabled={!!block || !r.coins} onClick={() => tradeShare(placeId, r.to, "out")}>{t("stakes.takeOut")}</button>
              </li>
            ))}
          </ul>
          <p className="km-note">{t("stakes.sharesHint")}</p>
        </>
      )}
      {town && (
        <>
          <h4>{t("stakes.plot")}</h4>
          <div className="km-actions">
            {!h.plot
              ? <PlateButton icon="coin" label={t("stakes.plotBuy", { n: plotCost })} disabled={!!block || purse < plotCost} onClick={() => tradePlot(placeId, "buy")} />
              : myPlot
                ? <PlateButton icon="pay" label={t("stakes.plotSell", { n: Math.round(L.plotWorth(myPlot) * P.back) })} disabled={!!block || L.cargoLots(myPlot) > 0} onClick={() => tradePlot(placeId, "sell")} />
                : null}
          </div>
          {h.plot && !myPlot && <p className="km-note">{t("stakes.plotElsewhere", { place: placeName(h.plot.place) })}</p>}
          {myPlot && (
            <ul className="pv-lots">
              {Object.keys(P.build).map((k) => (
                <li key={k}>
                  <span className="pv-good">
                    <strong>{t(`stakes.build.${k}`)}</strong>
                    <span className="km-sub">{built[k] ? t("stakes.built") : t(`stakes.buildHint.${k}`, { n: P.storeCap })}</span>
                  </span>
                  {!built[k] && (
                    <button type="button" className={`btn${!block && purse >= buildCost[k] ? " cta" : ""}`} disabled={!!block || purse < buildCost[k]} onClick={() => plotBuild(placeId, k)}>
                      {t("stakes.buildDo")} <Icon name="coin" size={14} line />{buildCost[k]}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {myPlot && built.store && (
            <>
              <h4>{t("stakes.store", { n: L.cargoLots(myPlot), cap: P.storeCap })}</h4>
              {!storeGoods.length && <p className="km-empty">{t("stakes.storeEmpty")}</p>}
              <ul className="pv-lots">
                {storeGoods.map((good) => (
                  <li key={good}>
                    <span className="pv-good">
                      <strong>{L.econGoodName(good, lang)}</strong>
                      <span className="km-sub">{t("stakes.storeHave", { kept: stored[good] || 0, carried: carried[good] || 0 })}</span>
                    </span>
                    <button type="button" className="btn" disabled={!!block || !(carried[good] > 0)} onClick={() => plotStore(placeId, good, carried[good] || 0, "put")}>{t("stakes.storePut")}</button>
                    <button type="button" className="btn" disabled={!!block || !(stored[good] > 0)} onClick={() => plotStore(placeId, good, stored[good] || 0, "take")}>{t("stakes.storeTake")}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="km-note">{t(myPlot ? "stakes.plotBuildHint" : "stakes.plotHint")}</p>
        </>
      )}
      {(newRoads.length > 0 || pending.length > 0) && (
        <>
          <h4>{t("stakes.roads")}</h4>
          {pending.map((r: any) => (
            <p key={`${r.a}|${r.b}`} className="km-sub">
              {t("stakes.roadPending", { place: placeName(r.a === placeId ? r.b : r.a), n: Math.max(1, Math.ceil((r.ready - st.clock.t) / 1440)) })}
            </p>
          ))}
          {roadsFull && <p className="km-note">{t("stakes.err.roads_full")}</p>}
          <ul className="pv-lots">
            {newRoads.map((r) => (
              <li key={r.to}>
                <span className="pv-good">
                  <strong>{placeName(r.to)}</strong>
                  <span className="km-sub">{t("stakes.roadInfo", { km: r.km, n: r.days })}</span>
                </span>
                <button type="button" className="btn" disabled={!!block || roadsFull || purse < r.cost} onClick={() => openRoad(placeId, r.to)}>
                  {t("stakes.roadDo")} <Icon name="coin" size={14} line />{r.cost}
                </button>
              </li>
            ))}
          </ul>
          <p className="km-note">{t("stakes.roadsHint")}</p>
        </>
      )}
    </section>
  );
}

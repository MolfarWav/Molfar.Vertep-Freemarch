// The party chat: the leader speaks to the whole party; code picks who answers first (src/game/store.ts
// sendParty, the voice plugin's firstSpeaker) and another companion may add a word. The choices under the talk are
// the model's for this moment (plain ones when it is away); the leader may always type their own line. It is laid out as
// a talk with anyone else: the picture of whoever spoke last beside the talk, in the same window.
import { useEffect, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { hasOwnPicture, usePictures } from "@/game/pictures";
import { PARTY_EXCHANGES, closeTalk, personName, sendParty, useGame } from "@/game/store";
import { mateName, mates } from "@/game/party";
import { translate as t } from "@/lib/i18n";
import { moodOf } from "@/lib/portrait";
import { peopleOf } from "@/ui/faces";
import { Icon } from "@/ui/icons";
import { Said } from "@/ui/Said";
import { setFor, usePortraitStyle } from "@/ui/talk/art";
import { Portrait } from "@/ui/talk/Portrait";

export function PartyTalk() {
  const g = useGame();
  const tk = g.talk;
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const pictures = usePictures();
  usePortraitStyle(); // a new finish in Settings redraws the face
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [tk?.lines.length, tk?.busy]);
  if (!tk) return null;
  const ms = mates() as { who: string; id: string; name: string; type: string }[];
  if (!ms.length) return <p className="km-empty">{t("mate.alone")}</p>;
  const lastBy = [...tk.lines].reverse().find((l) => l.by)?.by;
  const shown = ms.find((m) => m.who === lastBy) || ms[0];
  const p = L.personById(g.st, shown.id);
  const done = tk.exchanges >= PARTY_EXCHANGES;
  const submit = (said: string) => {
    if (!said.trim()) return;
    setText("");
    void sendParty(said);
  };
  return (
    <div className="tk tk-party">
      <div className="tk-side">
        <Portrait set={p ? setFor({ ...p, name: personName(p.id) }, peopleOf(g.st, p)) : null} picture={hasOwnPicture(shown.who) ? pictures[shown.who] : undefined} name={shown.name} mood={moodOf({ tier: p ? L.standingOf(p.bond).tier : 0 })} />
        <ul className="tk-faces" aria-label={t("hero.members")}>
          {ms.map((m) => (
            <li key={m.who} className={m.who === shown.who ? "on" : ""} title={m.name}>
              {pictures[m.who] ? <img src={pictures[m.who]} alt="" /> : <span aria-hidden="true">{m.name.slice(0, 1)}</span>}
            </li>
          ))}
        </ul>
      </div>
      <div className="tk-main">
        <header className="tk-head">
          <div className="tk-title">
            <h2 className="tk-name"><span>{t("party.head")}</span></h2>
            <span className="tk-role">{shown.name} · {t(`battle.type.${shown.type}` as "battle.type.arch")}</span>
          </div>
          <button className="tk-x" onClick={closeTalk} aria-label={t("talk.leave")} title={t("talk.leave")}><Icon name="close" size={18} line /></button>
        </header>
        <div className="tk-panel">
          <div className="km-lines" role="log" aria-live="polite">
            {tk.lines.length === 0 && !tk.busy && <div className="km-line note">{t("party.hint")}</div>}
            {tk.lines.map((l, i) => (
              <div key={i} className={`km-line ${l.who}${l.by ? ` km-mate-${l.by}` : ""}`}>
                {l.by && <span className="km-by">{mateName(l.by)}</span>}
                <Said text={l.text} />
              </div>
            ))}
            {tk.busy && <div className="km-line them km-dots" aria-label={t("talk.thinking")}><span /><span /><span /></div>}
            <div ref={end} />
          </div>
        </div>
        {done ? (
          <p className="km-note">{t("party.done")}</p>
        ) : (
          <div className="tk-foot">
            <div className="km-chips">
              {(tk.options && tk.options.length ? tk.options : [t("party.askPlan"), t("party.askHow"), t("party.askStory")]).map((o) => (
                <button key={o} className="btn" disabled={tk.busy} onClick={() => setText(o)}>{o}</button>
              ))}
            </div>
            <form className="km-say" onSubmit={(e) => { e.preventDefault(); submit(text); }}>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={300}
                placeholder={t("party.placeholder")}
                aria-label={t("party.placeholder")}
                disabled={tk.busy}
                rows={1}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(text); } }}
              />
              <button className="btn cta" disabled={tk.busy || !text.trim()} type="submit" aria-label={t("talk.send")}><Icon name="send" size={18} line /><span>{t("talk.send")}</span></button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

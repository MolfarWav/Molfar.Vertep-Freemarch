// The price of a choice, before it is made, and the reason it cannot be made now: one look for both in the whole game
// (to). `Costs` is a row of small facts with an icon each (time, coins, a chance, what going
// badly takes), under the label of a button or beside it; `Why` is the visible reason beside the thing it shuts.
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/ui/icons";
import "./price.css";

export type Tone = "good" | "warn" | "bad";
export interface Cost { icon: IconName; text: string; tone?: Tone }

/** `lead` opens the row with when it is paid ("on a loss:"), in the colour of its tone. */
export function Costs({ list, chips, lead, tone }: { list: (Cost | null | false | undefined)[]; chips?: boolean; lead?: string; tone?: Tone }) {
  const shown = list.filter((c): c is Cost => !!c);
  if (!shown.length) return null;
  return (
    <small className={`costs${chips ? " chips" : ""}`}>
      {lead && <b className={tone}>{lead}</b>}
      {shown.map((c) => <i key={c.text} className={c.tone}><Icon name={c.icon} size={chips ? 14 : 13} line />{c.text}</i>)}
    </small>
  );
}

export function Why({ children }: { children: ReactNode }) {
  return <small className="why"><Icon name="lock" size={13} line /><span>{children}</span></small>;
}

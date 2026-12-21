// The person's picture in the talk window: the shared backdrop, the painted figure for their look, and a small face
// that names the look for anyone who cannot see the paint. Without art the initial stands in (see ./art.ts).
import type { CSSProperties } from "react";
import { translate as t } from "@/lib/i18n";
import type { Mood, PortraitSet } from "@/lib/portrait";
import { Icon, type IconName } from "@/ui/icons";
import { BACKDROP, portraitArt } from "./art";

const FACE: Record<Mood, IconName> = { warm: "smile", wary: "wary", troubled: "worry", angry: "anger" };

/** `picture`: one the player gave (a companion's avatar), in place of the painted looks. */
export function Portrait({ set, name, mood, picture }: { set: PortraitSet | null; name: string; mood: Mood; picture?: string }) {
  const art = picture || portraitArt(set, mood);
  const back = BACKDROP ? ({ backgroundImage: `url(${BACKDROP})` } as CSSProperties) : undefined;
  return (
    <figure className="tk-portrait" data-mood={mood} role="img" aria-label={`${name}: ${t(`talk.mood.${mood}`)}`}>
      <div className="tk-back" style={back} />
      {art ? <img className="tk-figure" src={art} alt="" draggable={false} /> : <span className="tk-mono" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>}
      <figcaption className="tk-mood"><Icon name={FACE[mood]} size={18} line /><span>{t(`talk.mood.${mood}`)}</span></figcaption>
    </figure>
  );
}

// Places of interest on the province map and the small life over it: finds and lasting spots the
// party has seen (`st.sites`), chimney smoke over settlements, cloud shadows and birds. The pictures of the sites are
// the isometric atlas's own ruins, landmarks, camps and yards.
import type { CSSProperties } from "react";
import { pics } from "@/ui/map-iso-art";
import type { Country, Pic } from "@/ui/map-country";
import { hashId } from "@/lib/icons";

// kind -> the atlas pool and tag that show it, and how wide it stands on the board
const LOOK: Record<string, [string, string, number]> = {
  cache: ["roadside", "milestone", 24],
  wreck: ["yard", "cart", 38],
  fire: ["camp", "abandoned", 40],
  grave: ["yard", "graves", 34],
  tower: ["ruins", "tower", 56],
  shrine: ["landmark", "shrine", 46],
  stones: ["landmark", "stones", 52],
  chapel: ["ruins", "chapel", 58],
  cave: ["dungeon", "cave", 56],
  mine: ["dungeon", "mine", 56],
  barrow: ["dungeon", "mound", 56],
};
const FLAT = 0.6; // the flat map's cells are small: the same pictures, smaller

function pictureStyle(country: Country, pic: Pic, width: number): CSSProperties {
  const k = width / pic.w, { url, w, h } = country.page;
  return {
    width,
    height: pic.h * k,
    marginLeft: -pic.fx * width,
    marginTop: -pic.fy * pic.h * k,
    backgroundImage: `url(${url})`,
    backgroundSize: `${w * k}px ${h * k}px`,
    backgroundPosition: `${-pic.x * k}px ${-pic.y * k}px`,
  };
}

export function MapSites({ sites, country, iso, pt, picked }: { sites: any[]; country: Country; iso: boolean; pt: (x: number, y: number) => [number, number]; picked: string | null }) {
  return (
    <>
      {sites.filter((s) => s.found && !s.gone).map((s) => {
        const [x, y] = pt(s.x, s.y);
        const [pool, tag, wide] = LOOK[s.kind] || LOOK.cache;
        const list = pics(country, pool, [tag]);
        const pic = list[hashId(s.id) % Math.max(1, list.length)];
        const width = iso ? wide : wide * FLAT;
        const top = pic ? pic.fy * pic.h * (width / pic.w) : 20; // how high the picture reaches over its ground point
        const mark = s.foe ? "!" : s.used ? "" : "?";
        return (
          <div key={`${s.id}-${iso}`} className="km-site" style={{ left: x, top: y }}>
            {pic && <div className="km-sitepic" style={pictureStyle(country, pic, width)} />}
            <button className="km-sitehit" data-site={s.id} aria-label={s.name} title={s.name} />
            {mark && <b className={s.foe ? "km-sitemark foe" : "km-sitemark"} style={{ top: -top - 14 }} aria-hidden="true">{mark}</b>}
            {picked === s.id && <span className="km-movername">{s.name}</span>}
          </div>
        );
      })}
    </>
  );
}

/** The picture of one site, `width` pixels wide, for the screen that offers to search it. */
export function SitePicture({ country, kind, id, width }: { country: Country; kind: string; id: string; width: number }) {
  const [pool, tag] = LOOK[kind] || LOOK.cache;
  const list = pics(country, pool, [tag]);
  const pic = list[hashId(id) % Math.max(1, list.length)];
  if (!pic) return null;
  const style = pictureStyle(country, pic, width);
  return <div className="km-siteshot" style={{ ...style, marginLeft: 0, marginTop: 0 }} />;
}

/** Cloud shadows, birds and the smoke of hearths: none of it means anything, it only moves. */
export function Ambient({ places, pt, width, height }: { places: any[]; pt: (x: number, y: number) => [number, number]; width: number; height: number }) {
  const across = { "--w": `${width}px` } as CSSProperties;
  return (
    <div className="km-ambient" aria-hidden="true" style={{ ...across, width, height }}>
      {places.filter((p) => p.found && !p.cleared && ["town", "village", "castle"].includes(p.kind)).map((p) => {
        const [x, y] = pt(p.x, p.y);
        return <div key={p.id} className="km-hearth" style={{ left: x + 10, top: y - 34 }}><i /><i /><i /></div>;
      })}
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className="km-cloud" style={{ top: ((i * 37) % 100) * 0.009 * height, animationDelay: `${-i * 47}s`, animationDuration: `${200 + i * 30}s` }} />)}
      {[0, 1].map((i) => (
        <div key={i} className="km-flock" style={{ top: height * (0.25 + i * 0.4), animationDelay: `${-i * 29}s`, animationDuration: `${55 + i * 20}s` }}>
          {[0, 1, 2, 3].map((b) => <i key={b} style={{ left: b * 11, top: (b % 2) * 9 + b * 2 }} />)}
        </div>
      ))}
    </div>
  );
}

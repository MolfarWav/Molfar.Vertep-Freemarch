// Line icons for the dock and the floating controls (24 px, stroke 1.8). People, Journal and More are copied from
// MolfarWav/Molfar.Vertep-Social d319e90, src/shell/icons.tsx (profiles, journal and the "more" dots); Map and Guild
// (and the Settings gear) are drawn here in the same style. Each icon takes its hue from a CSS variable on the button (--h-<name>).
import type { CSSProperties } from "react";
import atlas from "@/ui/art/dock-icons.json";
import atlasUrl from "@/ui/art/dock-icons.webp";

export type IconName = "wake" | "gate" | "leave" | "hero" | "party" | "profile" | "bonds" | "bag" | "sheet" | "map" | "guild" | "people" | "quests" | "journal" | "more" | "newworld" | "export" | "settings" | "play" | "pause" | "stop" | "coin" | "food" | "heart" | "camp" | "sun" | "moon" | "close" | "aim" | "talk" | "about" | "help" | "join" | "send" | "smile" | "wary" | "worry" | "anger" | "run" | "fight" | "quick" | "pay" | "hide" | "defend" | "quill" | "win" | "loss" | "foe" | "clock" | "dice" | "lock" | "next" | "book";

// Painted emblems (src/ui/art/dock-icons.webp, cut by scripts/dock-art.py from the sheets, prompts in
// the art notes). A painted emblem needs room: below PAINTED_MIN px, or with `line`, the line icon is drawn.
const PAINTED = atlas.icons as Record<string, number>;
const PAINTED_MIN = 20;

export function Icon({ name, size = 22, line: asLine = false }: { name: IconName; size?: number; line?: boolean }) {
  const cell = PAINTED[name];
  if (cell !== undefined && !asLine && size >= PAINTED_MIN) {
    const style = { "--s": `${size}px`, "--ix": cell % atlas.cols, "--iy": Math.floor(cell / atlas.cols), "--cols": atlas.cols, "--rows": atlas.rows, backgroundImage: `url(${atlasUrl})` } as CSSProperties;
    return <span className="km-pic" style={style} aria-hidden="true" />;
  }
  if (name === "wake") name = "sun";
  const p = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true, focusable: false } as const;
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinejoin: "round", strokeLinecap: "round" } as const;
  if (name === "hero") return <svg {...p}><path d="M4 14a8 8 0 0 1 16 0v6h-4v-6h-3v6h-2v-6H8v6H4z" {...line} /><path d="M12 6V3" {...line} /></svg>;
  if (name === "party") return <svg {...p}><circle cx="9" cy="9" r="3.2" {...line} /><path d="M3 20c.7-3.7 3.2-5.2 6-5.2s5.3 1.5 6 5.2" {...line} /><path d="M15 5.8a3.2 3.2 0 0 1 0 6.4M17.5 15.2c2 .7 3.2 2.3 3.6 4.8" {...line} /></svg>;
  if (name === "profile") return <svg {...p}><path d="M4 5h16v14H4z" {...line} /><circle cx="9" cy="10.5" r="2" {...line} /><path d="M6 16c1-2.5 5-2.5 6 0M14.5 9.5h3M14.5 13.5h3" {...line} /></svg>;
  if (name === "bonds") return <svg {...p}><path d="M12 4l2.2 5.8L20 12l-5.8 2.2L12 20l-2.2-5.8L4 12l5.8-2.2z" {...line} /></svg>;
  if (name === "sheet") return <svg {...p}><path d="M6 3h9l4 4v14H6z" {...line} /><path d="M9 11h7M9 15h7M9 7h4" {...line} /></svg>;
  if (name === "bag") return <svg {...p}><path d="M6 8h12l1 13H5z" {...line} /><path d="M9 8V6a3 3 0 0 1 6 0v2" {...line} /></svg>;
  if (name === "map") return <svg {...p}><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" {...line} /><path d="M9 4v14M15 6v14" {...line} /></svg>;
  if (name === "guild") return <svg {...p}><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" {...line} /><path d="M9 12l2 2 4-4" {...line} /></svg>;
  if (name === "people") return <svg {...p}><circle cx="12" cy="9" r="3.5" {...line} /><path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" {...line} /></svg>;
  // a rolled notice with a "!" (the line twin of the painted scroll and sword)
  if (name === "quests") return <svg {...p}><path d="M7 3.5h11a1 1 0 0 1 1 1V17a3.5 3.5 0 0 1-3.5 3.5H7.500A3.500 3.500 0 0 1 4 17v-2h3z" {...line} /><path d="M7 3.5A3.500 3.500 0 0 0 4 7v8M12.500 8v4.500M12.500 15.500v.1" {...line} /></svg>;
  if (name === "journal") return <svg {...p}><path d="M6 4h11a1 1 0 0 1 1 1v15H7a1 1 0 0 1-1-1z" {...line} /><path d="M9.5 9h5M9.5 13h5" {...line} /></svg>;
  if (name === "settings") return <svg {...p}><circle cx="12" cy="12" r="3" {...line} /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" {...line} /></svg>;
  // a tray with an arrow leaving it: the world goes out as a file
  if (name === "export") return <svg {...p}><path d="M12 15V4M8 8l4-4 4 4" {...line} /><path d="M5 13v6h14v-6" {...line} /></svg>;
  if (name === "newworld") return <svg {...p}><circle cx="12" cy="12" r="8" {...line} /><path d="M12 8v8M8 12h8" {...line} /></svg>;
  if (name === "play") return <svg {...p}><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>;
  if (name === "pause") return <svg {...p}><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>;
  if (name === "stop") return <svg {...p}><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" /></svg>;
  if (name === "coin") return <svg {...p}><ellipse cx="12" cy="7" rx="7" ry="3" {...line} /><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" {...line} /></svg>;
  if (name === "heart") return <svg {...p}><path d="M12 20S3 14.5 3 8.8C3 6 5 4 7.6 4c1.9 0 3.5 1 4.4 2.6C12.9 5 14.5 4 16.4 4 19 4 21 6 21 8.800 21 14.5 12 20 12 20z" fill="currentColor" /></svg>;
  if (name === "camp") return <svg {...p}><path d="M12 5L3 20h18zM12 5l1.8-2.5M12 5l-1.8-2.5M9 20l3-6 3 6" {...line} /></svg>;
  if (name === "sun") return <svg {...p}><circle cx="12" cy="12" r="4" {...line} /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" {...line} /></svg>;
  if (name === "moon") return <svg {...p}><path d="M20 14.5A8.5 8.5 0 019.500 4a8.500 8.500 0 1010.500 10.500z" {...line} /></svg>;
  if (name === "aim") return <svg {...p}><circle cx="12" cy="12" r="6" {...line} /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" {...line} /></svg>;
  if (name === "talk") return <svg {...p}><path d="M4 5h16v11H11l-4 4v-4H4z" {...line} /><path d="M8 9.5h8M8 12.5h5" {...line} /></svg>;
  if (name === "about") return <svg {...p}><path d="M6 3h12v18H6z" {...line} /><circle cx="12" cy="9" r="2.4" {...line} /><path d="M8.5 16c.7-2.2 2-3 3.500-3s2.800.8 3.500 3" {...line} /></svg>;
  if (name === "help") return <svg {...p}><path d="M12 20S4 14.800 4 9.300C4 6.600 6 5 8.200 5c1.600 0 2.900.9 3.800 2.300C12.900 5.900 14.200 5 15.800 5 18 5 20 6.600 20 9.300 20 14.800 12 20 12 20z" {...line} /><path d="M12 9v5M9.500 11.500h5" {...line} /></svg>;
  if (name === "join") return <svg {...p}><circle cx="9.500" cy="8.500" r="3.200" {...line} /><path d="M3.500 20c.7-3.700 3-5.200 6-5.200s5.300 1.500 6 5.200M18 6v6M15 9h6" {...line} /></svg>;
  if (name === "send") return <svg {...p}><path d="M4 12l16-8-6 16-2.500-6.500z" {...line} /></svg>;
  if (name === "smile") return <svg {...p}><circle cx="12" cy="12" r="8.500" {...line} /><path d="M8.500 14c1 1.600 2.200 2.300 3.500 2.300s2.500-.7 3.500-2.300" {...line} /><path d="M9 9.500v.5M15 9.500v.5" {...line} /></svg>;
  if (name === "wary") return <svg {...p}><circle cx="12" cy="12" r="8.500" {...line} /><path d="M8.500 15.500h7M7.500 8.500l3 1M16.500 8.500l-3 1" {...line} /><path d="M9.500 11v.5M14.500 11v.5" {...line} /></svg>;
  if (name === "worry") return <svg {...p}><circle cx="12" cy="12" r="8.500" {...line} /><path d="M8.500 16c1-1.300 2.200-1.900 3.500-1.900s2.500.6 3.500 1.900M7.500 9.500l3-1.200M16.500 9.500l-3-1.200" {...line} /><path d="M9.500 11.500v.5M14.500 11.500v.5" {...line} /></svg>;
  if (name === "anger") return <svg {...p}><circle cx="12" cy="12" r="8.500" {...line} /><path d="M8.500 16c1-1.100 2.200-1.600 3.500-1.600s2.500.5 3.500 1.600M7.500 8l3.500 2M16.500 8L13 10" {...line} /><path d="M9.500 12v.5M14.500 12v.5" {...line} /></svg>;
  if (name === "run") return <svg {...p}><circle cx="14.500" cy="5" r="2.200" {...line} /><path d="M9 21l3-6 3 1.500 1.500-5-3.500-2-3 2.500M12 15l-3-2.500-4 .5M16.500 11.500l3.500 1" {...line} /></svg>;
  if (name === "fight") return <svg {...p}><path d="M5 4l12 12M19 4L7 16M4 20l3.500-3.500M20 20l-3.500-3.500M14.500 17l2.500 2.500M9.500 17L7 19.500" {...line} /></svg>;
  if (name === "quick") return <svg {...p}><path d="M13 3L5 13.500h6L10 21l9-11h-6z" {...line} /></svg>;
  if (name === "pay") return <svg {...p}><path d="M8 7c-3 2-5 5-5 8 0 3 2.500 5 6 5h6c3.500 0 6-2 6-5 0-3-2-6-5-8" {...line} /><path d="M8 7l1.500-3h5L16 7M8 7h8M12 11v6M10 12.500c0-1 .8-1.500 2-1.500s2 .5 2 1.500-.8 1.300-2 1.700-2 .7-2 1.800 .8 1.500 2 1.500 2-.5 2-1.500" {...line} /></svg>;
  if (name === "hide") return <svg {...p}><path d="M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6z" {...line} /><circle cx="12" cy="12" r="2.500" {...line} /><path d="M4 20L20 4" {...line} /></svg>;
  if (name === "defend") return <svg {...p}><path d="M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6z" {...line} /><path d="M12 7v10M8 11h8" {...line} /></svg>;
  if (name === "quill") return <svg {...p}><path d="M20 4c-8 0-13 4-14 11l-2 5 5-2c7-1 11-6 11-14zM8 16l7-7M5 20l4-4" {...line} /></svg>;
  if (name === "win") return <svg {...p}><path d="M12 3l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.500 6.800 19.200l1-5.900L3.500 9.200l5.900-.8z" {...line} /></svg>;
  if (name === "loss") return <svg {...p}><path d="M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6z" {...line} /><path d="M9 9.500l6 6M15 9.500l-6 6" {...line} /></svg>;
  if (name === "foe") return <svg {...p}><path d="M5 20c0-6 3-9 7-9s7 3 7 9M8 8.500L6 4l4 2h4l4-2-2 4.500" {...line} /><path d="M9.500 15h.1M14.500 15h.1" {...line} /></svg>;
  if (name === "gate") return <svg {...p}><path d="M4 21V8h3V6h2v2h2V6h2v2h2V6h2v2h3v13M9 21v-6a3 3 0 0 1 6 0v6" {...line} /></svg>;
  if (name === "leave") return <svg {...p}><path d="M10 4H5v16h5M9 12h11M16 8l4 4-4 4" {...line} /></svg>;
  if (name === "clock") return <svg {...p}><circle cx="12" cy="12" r="8.500" {...line} /><path d="M12 7v5l3.500 2" {...line} /></svg>;
  if (name === "dice") return <svg {...p}><rect x="4" y="4" width="16" height="16" rx="3.500" {...line} /><path d="M8.500 8.500h.1M15.500 8.500h.1M12 12h.1M8.500 15.500h.1M15.500 15.500h.1" {...line} strokeWidth={2.600} /></svg>;
  // an open book with a paw print: the field book
  if (name === "book") return <svg {...p}><path d="M3 5.5c3-1 6-1 9 1 3-2 6-2 9-1V19c-3-1-6-1-9 1-3-2-6-2-9-1z" {...line} /><path d="M12 6.5V20" {...line} /><path d="M16.5 10.5h.1M18.500 11.500h.1M15 12.500h.1M17 14.500a1.500 1.500 0 0 1-1.500-1.500" {...line} /></svg>;
  // a loaf: the party's rations
  if (name === "food") return <svg {...p}><path d="M3.5 13c0-4 3.8-6.500 8.500-6.500s8.500 2.500 8.500 6.500v3.500a1.500 1.500 0 0 1-1.500 1.500H5a1.500 1.500 0 0 1-1.500-1.500z" {...line} /><path d="M8.500 8l1.500 3M12.500 7.500l1.500 3M16.500 8.500l1 2" {...line} /></svg>;
  if (name === "lock") return <svg {...p}><rect x="5" y="11" width="14" height="9" rx="1.500" {...line} /><path d="M8 11V8a4 4 0 0 1 8 0v3" {...line} /></svg>;
  if (name === "next") return <svg {...p}><path d="M5 12h13M13 6l6 6-6 6" {...line} /></svg>;
  if (name === "close") return <svg {...p}><path d="M6 6l12 12M18 6L6 18" {...line} /></svg>;
  return <svg {...p}><circle cx="5.5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="18.5" cy="12" r="1.6" fill="currentColor" /></svg>;
}

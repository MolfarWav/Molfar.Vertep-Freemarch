// The heart: how far an intimate moment is written, the player's setting. Fade cuts away, hint only hints,
// open writes it openly between adults. Kept in the browser, sent with each talk line.
export type Spice = "fade" | "hint" | "open";
const SPICE_KEY = "freemarch.spice";
export function spice(): Spice {
  try {
    const v = localStorage.getItem(SPICE_KEY);
    return v === "fade" || v === "open" ? v : "hint";
  } catch {
    return "hint";
  }
}
export function setSpice(v: Spice): void {
  try {
    localStorage.setItem(SPICE_KEY, v);
  } catch {
    /* a browser without storage keeps the default */
  }
}

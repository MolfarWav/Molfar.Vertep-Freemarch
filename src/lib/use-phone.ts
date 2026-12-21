// Copied from MolfarWav/Molfar.Vertep-Social d319e90, src/lib/use-phone.ts.
import { useSyncExternalStore } from "react";

/** Phone layout below 768 px: one column, the panel becomes a bottom sheet. */
const QUERY = "(max-width: 767px)";

function subscribe(cb: () => void): () => void {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}

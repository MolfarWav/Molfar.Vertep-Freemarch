// Which picture of the province the player sees: the flat one or the isometric one. The player's choice is
// kept on this device; until they choose, the device decides (`autoView`).
import { useSyncExternalStore } from "react";
import { autoView, type Device, type MapView } from "@/ui/map-iso";

const KEY = "km.mapView";

function device(): Device {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    return { coarse: matchMedia("(pointer: coarse)").matches, memory: nav.deviceMemory, cores: nav.hardwareConcurrency };
  } catch {
    return { coarse: true };
  }
}
function stored(): MapView | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "iso" || v === "flat" ? v : null;
  } catch {
    return null;
  }
}

let current: MapView | null = null;
const subs = new Set<() => void>();
export const mapView = (): MapView => (current ??= stored() ?? autoView(device()));
export function setMapView(v: MapView): void {
  current = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* a private window keeps the choice only until it closes */
  }
  subs.forEach((s) => s());
}
export const useMapView = (): MapView => useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), mapView);

// The province layer: how the places regard the party, the roads of trade, the lords' ties and the
// troubles, drawn over the map. Off until the player turns it on; the choice is kept on this device.
const LAYER_KEY = "km.provLayer";
let layer: boolean | null = null;
const layerSubs = new Set<() => void>();
export const provLayer = (): boolean => {
  if (layer === null) {
    try {
      layer = localStorage.getItem(LAYER_KEY) === "1";
    } catch {
      layer = false;
    }
  }
  return layer;
};
export function setProvLayer(on: boolean): void {
  layer = on;
  try {
    localStorage.setItem(LAYER_KEY, on ? "1" : "0");
  } catch {
    /* kept only until the window closes */
  }
  layerSubs.forEach((s) => s());
}
export const useProvLayer = (): boolean => useSyncExternalStore((cb) => (layerSubs.add(cb), () => void layerSubs.delete(cb)), provLayer);

// A place the page wants in the middle of the map: the board moves there (MapBoard). `n` makes the same place count again.
let look = { place: "", n: 0 };
const lookSubs = new Set<() => void>();
export function showOnMap(place: string): void {
  look = { place, n: look.n + 1 };
  lookSubs.forEach((s) => s());
}
export const useLook = (): { place: string; n: number } => useSyncExternalStore((cb) => (lookSubs.add(cb), () => void lookSubs.delete(cb)), () => look);

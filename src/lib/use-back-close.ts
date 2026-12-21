// Copied from MolfarWav/Molfar.Vertep-Roleplay 3dc6ed0, src/hooks/use-back-close.ts. Trimmed: `useBackClosable`
// (base-ui popups) is left out, `useIsPhone` replaces `useIsMobile`, and every history call is guarded, so a frame
// that refuses `pushState` or `go` turns the hook into a no-op (not checked inside the engine's app frame).
import { useEffect, useRef } from "react";
import { useIsPhone } from "@/lib/use-phone";

/**
 * The phone's back gesture closes whatever is on top: a sheet, the talk window, the More menu. Every open layer owns
 * exactly one history entry; back pops the newest layer and closes it.
 *
 * A layer closed any other way (its button, a tap outside) hands its entry back, so the history never fills with
 * dead steps that make back do nothing. Those returns are batched into one traversal.
 *
 * A layer whose `close` answers `false` stays open and gets its entry back: that is how an encounter that waits for
 * a choice refuses to be dismissed (back does nothing and the page is not left).
 */
type Layer = { close: () => void | false };

const stack: Layer[] = [];
let listening = false;
let owedBack = 0;
let ownPops = 0;

const push = (): void => {
  try {
    history.pushState({ backLayer: true }, "");
  } catch {
    // a frame without history: the layer just has no back gesture
  }
};

function onPop(): void {
  if (ownPops > 0) {
    ownPops--;
    return;
  }
  const layer = stack.pop();
  if (!layer) return;
  if (layer.close() === false) {
    push();
    stack.push(layer);
  }
}

function giveBack(): void {
  owedBack++;
  if (owedBack > 1) return;
  queueMicrotask(() => {
    const n = owedBack;
    owedBack = 0;
    ownPops++;
    try {
      history.go(-n);
    } catch {
      ownPops--;
    }
  });
}

/** While `open` (on a phone), back runs `close` instead of leaving the page. */
export function useBackClose(open: boolean, close: () => void | false): void {
  const phone = useIsPhone();
  const closeRef = useRef(close);
  closeRef.current = close;
  const active = open && phone;

  useEffect(() => {
    if (!active) return;
    if (!listening) {
      window.addEventListener("popstate", onPop);
      listening = true;
    }
    const layer: Layer = { close: () => closeRef.current() };
    push();
    stack.push(layer);
    return () => {
      const i = stack.indexOf(layer);
      if (i === -1) return; // back already spent this layer's entry
      stack.splice(i, 1);
      giveBack();
    };
  }, [active]);
}

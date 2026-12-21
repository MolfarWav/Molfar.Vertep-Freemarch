// The painted pictures of the dice (cut by scripts/dice-art.py). A cube has six sides and the sheet four faces, so the
// first two come round again.
import face1 from "@/ui/art/dice/face-1.webp";
import face2 from "@/ui/art/dice/face-2.webp";
import face3 from "@/ui/art/dice/face-3.webp";
import face4 from "@/ui/art/dice/face-4.webp";
import pip from "@/ui/art/dice/pip.webp";
import pipRed from "@/ui/art/dice/pip-red.webp";
import tray from "@/ui/art/dice/tray.webp";

export const FACES = [face1, face2, face3, face4, face1, face2];
export const PIP = pip;
export const PIP_RED = pipRed;
export const TRAY = tray;

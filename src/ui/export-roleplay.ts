// The campaign as one Roleplay world package (plugins/export): the world is saved first, the export plugin
// builds the package from the save's files, and the browser downloads it as `<world>.vertep-world.json`, the way the
// encyclopedia's admin screen downloads a pack. Nothing goes anywhere else; the player imports the file in Roleplay.
// Started from More (at the bottom of the Hero sheet it was too far to find).
import { SAVE_ID, saveNow } from "@/game/store";
import { call } from "@/lib/api";
import { fileName } from "@/shared/export.js";

export async function downloadRoleplayPackage(): Promise<void> {
  await saveNow();
  const pkg = await call<Record<string, unknown>>("GET", `/export/${SAVE_ID}/roleplay`);
  const blob = new Blob([JSON.stringify(pkg)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName(pkg);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

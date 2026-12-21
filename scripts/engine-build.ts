// Builds the app with the engine's own builder code (src/builder: the same file jail that hides plugins/, the same
// resolver, esbuild and Tailwind), in Node-side esbuild instead of the browser frame. It answers "does the engine
// compile this app from the files it is allowed to see?", which a plain `bun build` cannot. It does not run the
// browser frame, so a frame problem (a blocked iframe, a proxy) is not covered.
// Run: bun scripts/engine-build.ts <engine checkout> <apps dir> <app id> [out dir]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [ENGINE, APPS, ID, OUT] = process.argv.slice(2);
if (!ENGINE || !APPS || !ID) throw new Error("usage: bun scripts/engine-build.ts <engine checkout> <apps dir> <app id> [out dir]");
const at = (p: string) => pathToFileURL(path.join(ENGINE, p)).href;
const esbuild = await import(at("node_modules/esbuild/lib/main.js"));
const { createContext } = await import(at("src/builder/context.ts"));
const { buildProduction } = await import(at("src/builder/prod.ts"));
const { appFsOps } = await import(at("src/builder/server.ts"));
const sheets = Object.fromEntries(["index.css", "theme.css", "preflight.css", "utilities.css"].map((n) => [n, fs.readFileSync(path.join(ENGINE, "node_modules/tailwindcss", n), "utf8")]));
const t0 = Date.now();
const ctx = await createContext(async (ops: unknown[]) => appFsOps(APPS, ID, ops as never), { esbuild, tailwindSheets: sheets }, "production");
const out = await buildProduction(ctx);
console.log(`ok=${out.ok} in ${Date.now() - t0} ms`);
for (const e of out.errors) console.log("ERROR", e.text, e.file ?? "", e.line ?? "");
for (const w of out.warnings) console.log("warn", w.text, w.file ?? "");
for (const f of out.files) console.log(`  ${f.path}  ${f.contents.length} chars`);
if (out.ok && OUT) {
  for (const f of out.files) {
    const to = path.join(OUT, f.path);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, f.contents);
  }
  for (const copy of out.copies) {
    const to = path.join(OUT, copy.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(APPS, ID, copy.from), to);
  }
  console.log(`written to ${OUT}`);
}
process.exit(out.ok ? 0 : 1);

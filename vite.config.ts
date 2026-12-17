import { createHash } from "node:crypto";
import fs from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const DATA = ["data/network.json", "data/timetable.json", "data/places.json"];
/** Writes the service worker with the exact files this build produced, so the app opens with no signal. */
const offline = (): Plugin => ({
  name: "offline", apply: "build",
  generateBundle(_, bundle) {
    const files = ["./", "icon.svg", "icon-180.png", "icon-512.png", "manifest.webmanifest", ...DATA, ...Object.keys(bundle).filter((f) => !f.endsWith(".map") && f !== "index.html" && !/latin-ext|vietnamese/.test(f))];
    const hash = createHash("sha256").update(files.join());
    for (const f of [...DATA.map((d) => `public/${d}`), "index.html"]) hash.update(fs.readFileSync(f));
    this.emitFile({ type: "asset", fileName: "sw.js", source: fs.readFileSync("src/sw.js", "utf8").replace("__VERSION__", hash.digest("hex").slice(0, 12)).replace("__FILES__", JSON.stringify(files)) });
  },
});
// Relative base: works at any address, including GitHub Pages.
export default defineConfig({ base: "./", plugins: [react(), offline()], worker: { format: "es" }, build: { target: "es2022", chunkSizeWarningLimit: 1600 } });

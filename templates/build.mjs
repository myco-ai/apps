// Builds each template in src/ into dist/official/<name>
// (its page, bundled; its public/ files: myco.json, agent.md, sample.json).
// Release archives are built from source; generated files are never committed.
import { build } from "vite";
import { build as esbuild } from "esbuild";
import react from "@vitejs/plugin-react";
import appThemeCSS from "./theme-css.mjs";
import { readdirSync, existsSync, cpSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// BlockNote's emoji picker ships names in 24 languages (4 MB); the pages
// keep English and Chinese, other languages fall back to English.
const keepEmoji = new Set(["en", "zh", '"zh-hant"']);
const trimEmoji = {
  name: "myco-trim-emoji-locales",
  transform(code, id) {
    if (!id.replace(/\\/g, "/").endsWith("@blocknote/core/dist/emoji-data.js")) return null;
    return code.replace(/^\s*([\w"-]+): \(\) => import\("[^"]+"\),?\n/gm, (line, key) => (keepEmoji.has(key) ? line : ""));
  },
};

const here = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];
for (const name of readdirSync(path.join(here, "src"))) {
  if (only && name !== only) continue;
  const root = path.join(here, "src", name);
  if (!existsSync(path.join(root, "index.html"))) continue;
  await build({
    root,
    base: "./",
    logLevel: "warn",
    plugins: [react(), trimEmoji],
    css: {postcss:{plugins:[appThemeCSS()]}},
    publicDir: path.join(root, "public"),
    build: {
      outDir: path.join(here, "..", "dist", "official", name),
      emptyOutDir: true,
      assetsDir: "assets",
      chunkSizeWarningLimit: 4000,
      // one script and one stylesheet: a page is a few files
      rollupOptions: {
        output: {
          manualChunks: undefined,
          // The app page host derives MIME type from the filename. Serve the
          // PDF worker as ordinary JavaScript on hosts without .mjs MIME.
          assetFileNames: ({ name }) => name === "pdf.worker.min.mjs"
            ? "assets/[name]-[hash].js"
            : "assets/[name]-[hash][extname]",
        },
        onwarn(w, warn) { if (w.code !== "INVALID_ANNOTATION") warn(w); },
      },
    },
  });
  if (name === "reader") {
    // Fixed-layout PDF reading needs upstream CMaps, fonts and image decoders
    // offline too. Keep these as ordinary app assets, not external URLs.
    const pdf = path.join(here, "..", "dist", "official", name, "pdf");
    mkdirSync(pdf, { recursive: true });
    for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) cpSync(path.join(here, "node_modules", "pdfjs-dist", dir), path.join(pdf, dir), { recursive: true });
    cpSync(path.join(here, "node_modules", "pdfjs-dist", "LICENSE"), path.join(pdf, "LICENSE"));
  }
  if (name === "read-later") {
    // Agents' tools: the page's own extractor for any browser (an agent's
    // signed-in one included) and the address rule for Node scripts.
    const tools = path.join(here, "..", "dist", "official", name, "tools");
    const common = { bundle: true, minify: false, legalComments: "none", target: "es2020", logLevel: "warning" };
    await esbuild({ ...common, entryPoints: [path.join(root, "extract.ts")], outfile: path.join(tools, "extract.js"), format: "iife", globalName: "readLaterExtract" });
    await esbuild({ ...common, entryPoints: [path.join(root, "url.ts")], outfile: path.join(tools, "lib.mjs"), format: "esm", platform: "node" });
  }
  console.log(`built ${name}`);
}

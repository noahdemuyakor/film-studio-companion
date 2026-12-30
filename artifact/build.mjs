// Builds the one-page claude.ai artifact version of the app.
// node artifact/build.mjs <path to an esbuild program> <out folder>
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const here = dirname(fileURLToPath(import.meta.url));
const [esbuild, outArg] = process.argv.slice(2);
if (!esbuild || !outArg) throw new Error("Usage: node artifact/build.mjs <esbuild program> <out folder>");
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const next = join(here, "next.tsx");
execFileSync(esbuild, [
  join(here, "main.tsx"), "--bundle", "--minify", "--format=iife", "--target=es2022", "--jsx=automatic", "--charset=ascii",
  `--alias:next/link=${next}`, `--alias:next/navigation=${next}`,
  '--define:process.env.NODE_ENV="production"', '--define:process.env.NEXT_PUBLIC_BASE_PATH="."',
  `--outfile=${join(out, "app.js")}`,
], { stdio: "inherit", cwd: join(here, "..") });
const css = join(here, "../src/app/globals.css");
const done = await postcss([tailwind({ optimize: { minify: true } })]).process(readFileSync(css, "utf8"), { from: css });
writeFileSync(join(out, "app.css"), done.css);
const flow = readFileSync(join(here, "../node_modules/@xyflow/react/dist/style.css"), "utf8");
writeFileSync(join(out, "flow.css"), `@layer xyflow {\n\n${flow}\n}\n`);
copyFileSync(join(here, "index.html"), join(out, "index.html"));

// Build every (framework, fixture) app into benchmark/runtime/out/<framework>/<fixture>/ with the
// same Vite version, the same minifier and the same target, and report the bundle sizes.
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";
import { ripple } from "@ripple-ts/vite-plugin";
import solid from "vite-plugin-solid";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

export const FRAMEWORKS = ["mudara", "react", "solid", "ripple"];
export const FIXTURES = ["hello", "rows", "todo", "dashboard"];
const EXT = { mudara: "js", react: "jsx", solid: "jsx", ripple: "tsrx" };

const page = (entry) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>bench</title></head>
<body><div id="app"></div><script type="module" src="${entry}"></script></body></html>
`;

function plugins(framework) {
  if (framework === "solid") return [solid()];
  if (framework === "ripple") return [ripple({ excludeRippleExternalModules: true })];
  return [];
}

export async function buildApp(framework, fixture, { outRoot = join(here, "out") } = {}) {
  const entry = join(here, "apps", framework, `${fixture}.${EXT[framework]}`);
  const work = join(here, ".work", framework, fixture);
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  await writeFile(join(work, "index.html"), page(`/@fs${entry}`));
  const outDir = join(outRoot, framework, fixture);
  await build({
    root: work,
    configFile: false,
    logLevel: "silent",
    plugins: plugins(framework),
    resolve: { alias: { mudara: join(repo, "dist", "index.js") } },
    build: { outDir, emptyOutDir: true, target: "es2022", minify: true, sourcemap: false, modulePreload: false },
    server: { fs: { allow: [repo] } },
  });
  return outDir;
}

export async function bundleSizes(dir) {
  const files = (await readdir(join(dir, "assets"))).filter((name) => name.endsWith(".js") || name.endsWith(".css"));
  let raw = 0, gzip = 0, brotli = 0;
  for (const name of files) {
    const bytes = await readFile(join(dir, "assets", name));
    raw += bytes.length;
    gzip += gzipSync(bytes, { level: 9 }).length;
    brotli += brotliCompressSync(bytes).length;
  }
  return { files: files.length, raw, gzip, brotli };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv.slice(2);
  for (const framework of FRAMEWORKS) {
    for (const fixture of FIXTURES) {
      if (only.length && !only.includes(`${framework}/${fixture}`)) continue;
      try {
        await stat(join(here, "apps", framework, `${fixture}.${EXT[framework]}`));
      } catch {
        continue;
      }
      const dir = await buildApp(framework, fixture);
      const size = await bundleSizes(dir);
      console.log(`${framework}/${fixture}: ${size.raw} raw, ${size.gzip} gzip, ${size.brotli} brotli`);
    }
  }
}

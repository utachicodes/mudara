// Find and load a team config file for the CLI, the MCP server, and the Vite plugin.

import { access, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ConfigError, validateConfig } from "../config/index.mjs";

export const CONFIG_FILES = ["mudara.config.mjs", "mudara.config.js", "mudara.config.json"];

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load the audit options for a project.
 *
 * `path` names a file (an error if it is missing). Without it, `cwd` is searched for
 * mudara.config.mjs, .js, or .json. With neither found the result is `{ options: undefined,
 * source: null }`, which means the default audit. Throws ConfigError for a file that exists
 * but is wrong.
 */
export async function loadConfig({ cwd = process.cwd(), path, disabled = false } = {}) {
  if (disabled) return { options: undefined, source: null };
  let file = null;
  if (path) {
    file = resolve(cwd, path);
    if (!(await exists(file))) throw new ConfigError([`file not found. Check the --config path.`], path);
  } else {
    for (const name of CONFIG_FILES) {
      if (await exists(resolve(cwd, name))) {
        file = resolve(cwd, name);
        break;
      }
    }
  }
  if (!file) return { options: undefined, source: null };

  let loaded;
  try {
    if (file.endsWith(".json")) {
      loaded = JSON.parse(await readFile(file, "utf8"));
    } else {
      // Node caches modules by URL. The MCP server and the Vite plugin load configs again and again,
      // so tie the URL to the file's modification time: unchanged files are reused, edited ones are re-read.
      const url = pathToFileURL(file);
      url.searchParams.set("v", String((await stat(file)).mtimeMs));
      loaded = (await import(url.href)).default;
    }
  } catch (error) {
    throw new ConfigError([`could not load the file: ${String(error.message).split("\n")[0]}`], file);
  }
  return { options: validateConfig(loaded, { source: file }), source: file };
}

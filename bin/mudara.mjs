#!/usr/bin/env node
import { main } from "../cli/main.mjs";

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // Node would exit 1 here, which means "issues found". A crash is exit 2, "could not run".
  console.error(error);
  process.exitCode = 2;
}

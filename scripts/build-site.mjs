import { cp, mkdir, rm } from "node:fs/promises";

// Assemble the static site: the built library, the playground, and a root index.
await rm("site", { recursive: true, force: true });
await mkdir("site", { recursive: true });
await cp("dist", "site/dist", { recursive: true });
await cp("playground", "site/playground", { recursive: true });
await cp("playground/index.html", "site/index.html");
console.log("Static site written to site/");

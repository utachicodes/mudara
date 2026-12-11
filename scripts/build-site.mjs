import { cp, mkdir, rm } from "node:fs/promises";

// Assemble the static site: the built library, the playground, the example gallery (and the specs it renders), and a root index.
await rm("site", { recursive: true, force: true });
await mkdir("site", { recursive: true });
await cp("dist", "site/dist", { recursive: true });
await cp("playground", "site/playground", { recursive: true });
await cp("gallery", "site/gallery", { recursive: true });
await mkdir("site/examples", { recursive: true });
await cp("examples/specs", "site/examples/specs", { recursive: true });
await cp("examples/ssr", "site/examples/ssr", { recursive: true });
await cp("playground/index.html", "site/index.html");
console.log("Static site written to site/");

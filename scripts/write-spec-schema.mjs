// Write schema/ui-spec.schema.json from the schema object the validator reads,
// so the published file and the validator cannot drift apart.
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { SPEC_SCHEMA } from "../dist/spec.js";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "schema", "ui-spec.schema.json");
await writeFile(out, `${JSON.stringify(SPEC_SCHEMA, null, 2)}\n`);
console.log(`wrote ${out}`);

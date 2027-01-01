// Writes the example plugin `examples/hello`: `pi-roam plugin new`'s output for `acme.hello` against this checkout's
// Pi Roam (writing-plugins.md, step 3), so the example is what an author gets. Run after a version bump, a pin change
// (`src/plugin-kit/pins.ts`) or an edit of `docs/recipes/rc-counter`; `test/plugin-scaffold.test.ts` fails, saying
// so, while the checked-in example differs. The whole `package.json` the guide shows (writing-plugins.md, step 8) gets the
// same version of Pi Roam. Only the checked-in example is replaced; `--out <folder>` writes it into a
// new folder there instead (CI's comparison), refused, as `pi-roam plugin new` refuses it, when that folder exists.
// Run: npm run examples:write [-- --out <folder>]

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { ROOT, version } from "../src/install.ts";
import { scaffoldPlugin } from "../src/plugin-kit/scaffold.ts";
import { HELLO } from "../src/plugin-kit/templates.ts";

const { values } = parseArgs({ options: { out: { type: "string" } } });
const out = values.out === undefined ? join(ROOT, "examples", "hello") : resolve(values.out);
if (values.out === undefined) await rm(out, { recursive: true, force: true });
else await mkdir(dirname(out), { recursive: true });
const roam = { kind: "published", root: ROOT, version: version() } as const;
const made = await scaffoldPlugin({ ...HELLO, folder: out }, homedir(), roam, [], context);
console.log(`wrote ${made.folder}: ${made.files.length} files`);
if (values.out === undefined) {
	const guide = join(ROOT, "docs", "writing-plugins.md");
	const text = await readFile(guide, "utf8");
	// Its peer range and its exact dev dependency, the only lines of the guide naming a version so.
	await writeFile(guide, text.replace(/^(\t+.*"@earendil-works\/pi-roam": "\^?)[\d.]+"/gm, `$1${version()}"`));
}

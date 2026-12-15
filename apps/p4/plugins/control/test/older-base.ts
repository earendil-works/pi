// A copy of p4 (`test/copied.ts`) made to run as the base before the restart check: its `ServerRuntime` at version 4,
// without `startCheck`, `failedStarts` and `log`, while the control plugin is this checkout's. It stands for a Pi
// that pulled this control plugin and applied it before the restart that loads its base.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CopiedApp } from "../../../test/copied.ts";

/** Edits `copy`'s base into the one before the restart check (see the file's head). */
export async function olderBase(copy: CopiedApp): Promise<void> {
	await edited(
		join(copy.app, "src", "api", "v1", "server.ts"),
		'("pi.server-runtime", { version: 5 })',
		'("pi.server-runtime", { version: 4 })',
	);
	await edited(
		join(copy.app, "src", "server.ts"),
		"\t\t\tstartCheck: (ctx) => startCheck(CHECKOUT, ctx),\n\t\t\tfailedStarts: options.failedStarts,\n\t\t\tlog: serverLog(dirs.state),\n",
		"",
	);
}

/** Replaces the one `find` in the file at `path` with `replace`; a `find` not there once fails (the base moved). */
async function edited(path: string, find: string, replace: string): Promise<void> {
	const text = await readFile(path, "utf8");
	assert.equal(text.split(find).length, 2, `${path}: ${JSON.stringify(find)} once`);
	await writeFile(path, text.replace(find, replace));
}

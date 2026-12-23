// What the Policy page's component tests do in the test process: the Pi's own `pi.json`, written as its owner edits it.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { caseServer } from "../../../src/api/v1/testing/in-page/case-server.ts";

/** Writes `text` as the Pi's own `pi.json` (its config folder is its data folder on a test server); answers its path. */
export async function piJson(text: string): Promise<string> {
	const path = join(caseServer().dataDir, "pi.json");
	await writeFile(path, text, { mode: 0o600 });
	return path;
}

/** Puts a folder where the Pi's `pi.json` was: its layer can't be read any more, and what was last read applies. */
export async function piJsonUnreadable(): Promise<void> {
	const path = join(caseServer().dataDir, "pi.json");
	await rm(path);
	await mkdir(path);
}

// What the keys editor's and commands' component tests do in the test process: the Pi's own `keybindings.json`, written as its owner
// edits it. The device policy's is `devicePolicy`'s (`test/component-world.node.ts`), written first: the server is that
// case's alone then.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";

/** The Pi's file (its config folder is its data folder on a test server). */
const piKeysFile = () => join(caseServer().dataDir, "keybindings.json");

/** Writes `text` as the Pi's own `keybindings.json`; answers its path. */
export async function piKeys(text: string): Promise<string> {
	await writeFile(piKeysFile(), text, { mode: 0o600 });
	return piKeysFile();
}

/** Puts a folder where the Pi's `keybindings.json` was: its layer can't be read any more. */
export async function piKeysUnreadable(): Promise<void> {
	await rm(piKeysFile());
	await mkdir(piKeysFile());
}

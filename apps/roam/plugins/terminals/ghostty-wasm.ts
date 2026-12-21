// libghostty-vt for the server's headless terminals: the plugin's own wasm (`vendor/ghostty`), read from its folder.
// A server build can't import a `.wasm` (only a page's build makes it an asset), so the file is found through Chord's
// `pluginFile`, the one name of Chord's plugin runtime a Pi Roam facet imports: it is bound to each plugin's own folder
// by the facet's loader, so no `/v1` module can pass it on.

import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { Ghostty } from "./ghostty.ts";

/** The plugin's wasm, relative to its folder. */
const WASM = "vendor/ghostty/ghostty-vt.wasm";

/** A fresh libghostty-vt module: its terminals share its memory. */
export async function loadGhostty(): Promise<Ghostty> {
	return Ghostty.load(await readFile(pluginFile(WASM)));
}

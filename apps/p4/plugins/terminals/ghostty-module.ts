// libghostty-vt on the page: its wasm fetched and instantiated once per page, when a terminal first shows (its URL from
// the asset import; nothing loads with the plugin's script), shared by every terminal view of the page.

import { Ghostty } from "./ghostty.ts";
import wasm from "./vendor/ghostty/ghostty-vt.wasm?url";

/** The page's module, by its window: a reload of the plugin's script starts its own. */
const loaded = new WeakMap<Window, Promise<Ghostty>>();

/** The page's libghostty-vt, loaded at the first call. */
export function ghosttyOf(page: Window): Promise<Ghostty> {
	let module = loaded.get(page);
	if (module === undefined) {
		module = fetch(wasm)
			.then((response) => {
				if (!response.ok) throw new Error(`terminals: libghostty-vt answered ${response.status}`);
				return response.arrayBuffer();
			})
			.then((bytes) => Ghostty.load(bytes));
		// A failed load is tried again by the next terminal shown.
		module.catch(() => loaded.delete(page));
		loaded.set(page, module);
	}
	return module;
}

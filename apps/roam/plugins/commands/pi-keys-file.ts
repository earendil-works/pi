// How the device policy's and the Pi's `keybindings.json` stand, on the page, for owners only (target §21, "Commands
// and keys"): each layer read (its paths, its entries skipped), absent, or unreadable (its problems, whether its last
// good keys apply) (`PiKeysFile`), which the keys editor shows them. Nobody else holds it: for them it is nothing to
// show.

import { useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import type { KeysLayerStatus } from "./own.ts";
import { PiKeysFile } from "./own.ts";

/** The file's layers as an owner sees them; `none` for anyone else, while it loads, or where it can't be had. */
export type PiKeysFileShown =
	| { readonly kind: "none" }
	| { readonly kind: "file"; readonly admin: KeysLayerStatus; readonly pi: KeysLayerStatus };

/** The file for an owner (see the file's head); one object while its layers stay. */
export function usePiKeysFile(): PiKeysFileShown {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const hold = useHeld(PiKeysFile, owner ? {} : undefined, READ);
	const layers = hold.kind === "ready" ? hold.held.data.layers : undefined;
	return layers === undefined ? NONE : shown(layers);
}

const READ = ["layers"] as const;

const NONE: PiKeysFileShown = { kind: "none" };

/** The shown value of each layers value, held only as long as it is. */
const shownOf = new WeakMap<object, PiKeysFileShown>();

/** `layers` as shown: one object per layers value. */
function shown(layers: { readonly admin: KeysLayerStatus; readonly pi: KeysLayerStatus }): PiKeysFileShown {
	let value = shownOf.get(layers);
	if (value === undefined) {
		value = { kind: "file", admin: layers.admin, pi: layers.pi };
		shownOf.set(layers, value);
	}
	return value;
}

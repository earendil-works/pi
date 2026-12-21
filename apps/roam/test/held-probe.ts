// The page's held objects, for a page test (a built-in plugin's too) that checks what the page still holds once it let
// go: how many references linger, the page's eviction of them (`HeldStore.drain`), and the state of one object's
// reference (`undefined`: the page holds it no more). The store is the page host's own, as the page's hooks take it.

import type { Contract, Host, ParamsOf, Principal, RefState } from "@earendil-works/pi-roam/v1";
import { heldStoreOf, paramsKey } from "../src/api/v1/web/held-store.ts";

/** What the page of `host` holds: `lingering`, `drain()`, and `state(Type, params)` of one object's reference. */
export function heldProbe<P extends Principal>(host: Host<P>) {
	const store = heldStoreOf(host);
	return {
		/** How many references no component uses still linger. */
		get lingering(): number {
			return store.lingering;
		},
		/** Lets every lingering reference go, as the page's eviction does. */
		drain: (): void => store.drain(),
		/** The kind of the state of the reference for `Type` at `params`; `undefined` when the page holds none. */
		state: <C extends Contract>(Type: C, params: ParamsOf<C>): RefState["kind"] | undefined =>
			store.peek(Type, paramsKey(params))?.state.value.kind,
	};
}

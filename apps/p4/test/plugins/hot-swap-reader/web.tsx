// The late-successor reader: a session header part (never reloaded in the control) that draws both registries'
// components, so one reader sees the plain change first and the late one after (`contract.web.ts`). Each commit that
// brought a registry value it had not drawn yet is logged as data, `"plain"` or `"late"`, in
// `globalThis.__hotSwapReaderLog` (the control reads and empties it); the values are remembered weakly, never kept.

import { defineFacet } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { SessionParts } from "@earendil-works/p4/v1/web/transcript";
import { useEffect } from "react";
import { Late, Plain } from "./contract.web.ts";

/** The registry values drawn so far, weakly: a value seen once is no news. */
const drawn = new WeakSet<object>();

/** Logs `name` when `value` is one not drawn before. */
function logNew(name: string, value: object | undefined): void {
	if (value === undefined || drawn.has(value)) return;
	drawn.add(value);
	const held = globalThis as { __hotSwapReaderLog?: string[] };
	held.__hotSwapReaderLog ??= [];
	held.__hotSwapReaderLog.push(name);
}

/** Both registries' components, in the session header. */
function Reader() {
	const plainValue = useRegistry(Plain);
	const lateValue = useRegistry(Late);
	useEffect(() => logNew("plain", plainValue), [plainValue]);
	useEffect(() => logNew("late", lateValue), [lateValue]);
	const plain = plainValue ?? [];
	const late = lateValue ?? [];
	return (
		<span data-hot-swap-reader="">
			{[...plain, ...late].map((Part, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the registries' order is stable; the components have no ids.
				<Part key={index} />
			))}
		</span>
	);
}

export default defineFacet((host, self) => {
	host.serve(Plain, { compose: (table) => table.map((entry) => entry.value) });
	host.serve(Late, { compose: (table) => table.map((entry) => entry.value) });
	self.contribute(SessionParts, [{ slot: "header", part: "hot-swap.reader", component: Reader }]);
});

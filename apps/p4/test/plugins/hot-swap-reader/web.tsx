// The late-successor reader: a session header part (never reloaded in the control) that draws both registries'
// components, so one reader sees the plain change first and the late one after (`contract.web.ts`). Each commit whose
// registry values differ from the last commit's logs, as data, the pair of their numbers (`"<plain>/<late>"`, each value
// numbered the first time it is drawn) in `globalThis.__hotSwapReaderLog`, which the control reads and empties; the
// values are remembered weakly, never kept.

import { defineFacet } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { SessionParts } from "@earendil-works/p4/v1/web/transcript";
import { useEffect } from "react";
import { Late, Plain } from "./contract.web.ts";

/** Each registry value drawn so far, by its number: weakly, a value seen once keeps its number. */
const numbers = new WeakMap<object, number>();
let counted = 0;
/** The pair the last logged commit drew. */
let last = "";

/** `value`'s number (`0` for none yet). */
function numberOf(value: object | undefined): number {
	if (value === undefined) return 0;
	let number = numbers.get(value);
	if (number === undefined) {
		number = ++counted;
		numbers.set(value, number);
	}
	return number;
}

/** Both registries' components, in the session header. */
function Reader() {
	const plainValue = useRegistry(Plain);
	const lateValue = useRegistry(Late);
	// One effect per commit: the pair this commit drew, logged when it differs from the last commit's.
	useEffect(() => {
		const pair = `${numberOf(plainValue)}/${numberOf(lateValue)}`;
		if (pair === last) return;
		last = pair;
		const held = globalThis as { __hotSwapReaderLog?: string[] };
		held.__hotSwapReaderLog ??= [];
		held.__hotSwapReaderLog.push(pair);
	});
	const parts = [...(plainValue ?? []), ...(lateValue ?? [])];
	return (
		<span data-hot-swap-reader="">
			{parts.map((Part, index) => (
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

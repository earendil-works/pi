// The late-successor reader: a session header part (never reloaded in the control) that draws both registries'
// components, so one reader sees the plain change first and the late one after (`contract.web.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { SessionParts } from "@earendil-works/p4/v1/web/transcript";
import { Late, Plain } from "./contract.web.ts";

/** Both registries' components, in the session header. */
function Reader() {
	const plain = useRegistry(Plain) ?? [];
	const late = useRegistry(Late) ?? [];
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

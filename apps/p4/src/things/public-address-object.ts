// The public addresses (`PublicAddresses`, at most one contribution) and the page's view of them (`PublicOrigin`).

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { PublicAddresses } from "./contract.server.ts";
import { PublicOrigin } from "./public-origin.ts";

/** Serves `PublicAddresses` (the first value that is not `null`; a second one reported) and `PublicOrigin` on `host`. */
export function servePublicAddresses(host: FacetHost<P4Principal>): void {
	host.serve(PublicAddresses, {
		compose: (table, { report }) => {
			const named = table.filter(({ value }) => value !== null);
			const [first, ...others] = named;
			for (const other of others)
				report({ message: "a second public address is contributed", plugins: [first!.plugin, other.plugin] });
			return first?.value ?? undefined;
		},
	});
	host.serve(PublicOrigin, (_params, _principal, self) => {
		const addresses = self.registry(PublicAddresses);
		return { origin: self.derive([addresses], ([now]) => now?.origin ?? null) };
	});
}

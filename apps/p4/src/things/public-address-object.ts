// The public addresses (`PublicAddresses`: a relay's, then a host name's) and the page's view of them (`PublicOrigin`).

import { type FacetHost, keyedEntries, type P4Principal } from "@earendil-works/p4/v1";
import { type PublicAddress, PublicAddresses } from "./contract.server.ts";
import { PublicOrigin } from "./public-origin.ts";

/**
 * Serves `PublicAddresses` (the first contribution of each kind that is not `null`, best first; a second of a kind
 * reported) and `PublicOrigin` on `host`.
 */
export function servePublicAddresses(host: FacetHost<P4Principal>): void {
	host.serve(PublicAddresses, {
		compose: (table, { report }) => {
			const byKind = keyedEntries(table, (value) => (value === null ? undefined : { [value.kind]: value }), report);
			return byKind.size === 0 ? NONE : RANK.flatMap((kind) => byKind.get(kind)?.value ?? []);
		},
	});
	host.serve(PublicOrigin, (_params, _principal, self) => {
		const addresses = self.registry(PublicAddresses);
		return {
			base: self.derive([addresses], ([now]) => (now[0] === undefined ? null : baseOf(now[0]))),
			host: self.derive([addresses], ([now]) => now.find((address) => address.kind === "host")?.origin ?? null),
		};
	});
}

/** Where a copied address of a page at `address` starts. */
function baseOf(address: PublicAddress): string {
	return address.kind === "relay" ? address.base : address.origin;
}

/** The kinds of address, best first: a relay reaches the Pi from anywhere, a host name where its name resolves. */
const RANK: readonly PublicAddress["kind"][] = ["relay", "host"];

/** No public address: one value, so a Pi without any composes the same one every time. */
const NONE: readonly PublicAddress[] = [];

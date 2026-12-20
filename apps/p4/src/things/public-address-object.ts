// The public addresses (`PublicAddresses`: a relay's, then a host name's) and the page's view of them (`PublicOrigin`).

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { type PublicAddress, PublicAddresses } from "./contract.server.ts";
import { PublicOrigin } from "./public-origin.ts";

/**
 * Serves `PublicAddresses` (the first contribution of each kind that is not `null`, best first; a second of a kind
 * reported) and `PublicOrigin` on `host`.
 */
export function servePublicAddresses(host: FacetHost<P4Principal>): void {
	host.serve(PublicAddresses, {
		compose: (table, { report }) => {
			const kept = new Map<PublicAddress["kind"], { readonly plugin: string; readonly value: PublicAddress }>();
			for (const { plugin, value } of table) {
				if (value === null) continue;
				const first = kept.get(value.kind);
				if (first === undefined) kept.set(value.kind, { plugin, value });
				else report({ message: `a second ${value.kind} address is contributed`, plugins: [first.plugin, plugin] });
			}
			if (kept.size === 0) return NONE;
			return RANK.flatMap((kind) => {
				const entry = kept.get(kind);
				return entry === undefined ? [] : [entry.value];
			});
		},
	});
	host.serve(PublicOrigin, (_params, _principal, self) => {
		const addresses = self.registry(PublicAddresses);
		const of = (kind: PublicAddress["kind"]) =>
			self.derive([addresses], ([now]) => now.find((address) => address.kind === kind)?.origin ?? null);
		return {
			origin: self.derive([addresses], ([now]) => now[0]?.origin ?? null),
			relay: of("relay"),
			host: of("host"),
		};
	});
}

/** The kinds of address, best first: a relay reaches the Pi from anywhere, a host name where its name resolves. */
const RANK: readonly PublicAddress["kind"][] = ["relay", "host"];

/** No public address: one value, so a Pi without any composes the same one every time. */
const NONE: readonly PublicAddress[] = [];

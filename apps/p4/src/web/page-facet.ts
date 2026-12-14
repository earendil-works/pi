// The base's page facet: the registries every page has (`PageRoot`, `Components`, `PageConnection`, `LinkBase`) and
// the one listener that follows a plain click on a link to an address of the page's own in place (`followLinks`). The
// page's entry loads it with the connection its link reports; a page stand-in (`/v1/testing/page`) with its own.

import { type ConnectionState, contribute, defineFacet } from "@earendil-works/p4/v1";
import { Components, LinkBase, PageConnection } from "@earendil-works/p4/v1/web";
import { PageRoot } from "@earendil-works/p4/v1/web/kit";
import { followLinks } from "../api/v1/web/links.ts";
import { composedComponents } from "./components.ts";

/**
 * The page's connection as its facet reads it: the state now (kept from the first report on: the facet's object may go
 * live after it), and where its later reports go once the object is live.
 */
export type ConnectionFeed = {
	readonly now: () => ConnectionState;
	readonly follow: (set: (state: ConnectionState) => void) => void;
};

/**
 * The base's page facet: `PageRoot` (the first by plugin name; a second is reported), `Components` (each component's
 * declared override, else its first contribution by plugin name: `components.ts`), `PageConnection`, which it
 * contributes itself from `connection`, and `LinkBase` (the first base given: the host bridge's in a framing host). It
 * follows the links to the page's own addresses (`followLinks`, through `/v1/web`: the plugins' history owner) for its
 * life, reading the link base at each click.
 */
export function pageFacet(connection: ConnectionFeed) {
	return defineFacet((host) => {
		host.serve(PageRoot, {
			compose: ([first, ...others], { report }) => {
				for (const other of others) {
					report({ message: "a second page root is contributed", plugins: [first!.plugin, other.plugin] });
				}
				return first?.value;
			},
		});
		host.serve(Components, { compose: (table, { report }) => composedComponents(table, report) });
		host.serve(PageConnection, { compose: ([first]) => first?.value ?? "connecting" });
		contribute(host, "pi.page-connection", (self) => {
			const state = self.writable(connection.now());
			connection.follow((next) => state.set(next));
			self.contribute(PageConnection, state);
		});
		host.serve(LinkBase, { compose: (table) => table.find((entry) => entry.value !== null)?.value ?? null });
		contribute(host, "pi.follow-links", (self) => {
			const base = self.registry(LinkBase);
			self.open(
				async () => followLinks(() => base.value),
				(stop) => stop(),
			);
		});
	});
}

// Owns the separate, rebuildable SQLite index. No other plugin depends on the index.

import { join } from "node:path";
import { defineFacet } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { SearchDatabase } from "./database.ts";
import { SearchIndex } from "./own.server.ts";

export default defineFacet((host) => {
	// Chord starts this parameterless local during host load, before p4 publishes its listening address.
	host.serve(
		SearchIndex,
		(_params, self) => {
			const runtime = self.registry(ServerRuntime);
			const database = self.open(
				async () => {
					const server = runtime.value;
					// A facet reloaded after startup can reopen a compatible index, but must not replace one.
					const phase = server.listening() === undefined ? "startup" : "running";
					return new SearchDatabase(join(server.dataDir, "server", "search.sqlite"), phase);
				},
				(index) => index.close(),
			);
			return {
				bookmark: async ({ session, conversation }) => database.value.bookmark(session, conversation),
				index: async (batch) => database.value.index(batch),
				remove: async ({ session }) => {
					database.value.remove(session);
					return null;
				},
				matches: async (query) => database.value.matches(query),
			};
		},
		{ untraced: true },
	);
});

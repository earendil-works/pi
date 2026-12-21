// Owns the rebuildable SQLite index and purges it as part of permanent session removal.

import { join } from "node:path";
import { allow, constant, defineFacet, deny, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { SearchHistory } from "./contract.ts";
import { SearchDatabase } from "./database.ts";
import { SearchIndex } from "./own.server.ts";
import { SearchFeed } from "./own.ts";
import { serveSessionSearch } from "./session-search.ts";

export default defineFacet((host, self) => {
	serveSessionSearch(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(SearchIndex, {})).remove({ session }, ctx);
	});
	host.serve(
		SearchFeed,
		(_params, _principal, { session }, self) => {
			const index = self.get(SearchIndex, {});
			return {
				bookmark: ({ conversation }, ctx) => index.bookmark({ session, conversation }, ctx),
				index: (batch, ctx) => index.index({ ...batch, session }, ctx),
				trim: (args, ctx) => index.trim({ ...args, session }, ctx),
			};
		},
		{ admit: workerOnly },
	);
	host.serve(
		SearchHistory,
		(_params, _principal, { session }, self) => {
			const index = self.get(SearchIndex, {});
			return { search: (query, ctx) => index.history({ ...query, session }, ctx) };
		},
		{ admit: workerOnly },
	);

	// startServer loads host-lifetime locals before publishing its listening address. A later activation or retry
	// can only reopen an existing compatible index; a missing or incompatible one needs the next server start.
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
				trim: async (args) => database.value.trim(args),
				remove: async ({ session }) => {
					database.value.remove(session);
					return null;
				},
				matches: async (query) => database.value.matches(query),
				matchingSessions: async ({ query }) => database.value.matchingSessions(query),
				visibleMatches: async (query) => database.value.visibleMatches(query),
				history: async (query) => database.value.history(query),
			};
		},
		// Feed calls already have spans; don't add a second method span for each indexed batch.
		{ untraced: true },
	);
});

function workerOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("search: a session's worker only"),
	);
}

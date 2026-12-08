// The session workspace kind on the server (`p4.sessions.session`, target §9): its `making` resolves
// what the form left out from the nearest session defaults (read as the server; an explicit `null` stays), where the
// session starts (R41, `start-location.ts`), what must still hold at its commit (the maker's tick on the start machine,
// a model the new session's agents are offered there), whether it is private, and names the session's agent thing as
// its fixed thing, made with it in one commit with what was resolved as its input; after that commit, its `made` makes
// the session's folder the newest of its maker's recent folders (a person's make only). A session writes no data of its
// own (its agent thing's `making` does), so it has no `deleted`.

import { type FacetHost, type P4Principal, sessionOf } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { AgentKind, SessionWorkspace } from "./contract.ts";
import { nearestDefaults } from "./defaults.ts";
import { startLocation } from "./start-location.ts";
import { AgentStore } from "./store.ts";

/** Serves the session workspace kind on `host`. */
export function serveSessionWorkspace(host: FacetHost<P4Principal>): void {
	workspaceServer(host, SessionWorkspace, {
		making: async ({ parent, input, by }, ctx) => {
			const defaults = await nearestDefaults(parent, ctx);
			const shared = input.shared ?? defaults.shared;
			const opensWith = input.opensWith === undefined ? defaults.opensWith : input.opensWith;
			const model = input.model === undefined ? defaults.model : input.model;
			const start = await startLocation({ parent, asked: input.location, preset: defaults.location, by }, ctx);
			return {
				// A model must be one a new session's agents there are offered, checked just before the commit.
				requires:
					model === null ? start.requires : [...start.requires, { kind: "model", workspace: parent, model }],
				// Unshared: Private from its first commit (rows from above stop there, but Admin's).
				private: !shared,
				...(opensWith === null ? {} : { opensWith: { kind: "view", view: opensWith } }),
				things: [{ kind: AgentKind, name: "Agent", input: { model, location: start.location }, fixed: true }],
			};
		},
		// After the commit: a refused make leaves the maker's recent folders as they were.
		made: async ({ workspace, by }, ctx) => {
			if (by.kind === "person")
				await (await ctx.get(AgentStore, {})).remember({ session: sessionOf(workspace), person: by.person }, ctx);
		},
	});
}

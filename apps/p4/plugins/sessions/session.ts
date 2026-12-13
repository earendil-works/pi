// The session workspace kind on the server (`pi.sessions.session`, target §9): its `making` resolves
// what the form left out from the nearest session defaults (read as the server; an explicit `null` stays), where the
// session starts (R41, `start-location.ts`), what must still hold at its commit (the maker's tick on the start machine,
// a model the new session's agents are offered there), whether it is private, and names the session's agent thing as
// its fixed thing, made with it in one commit with what was resolved as its input, and the make's name as the
// session's stand-in when the form asked its first message to name it. A session writes no data of its own (its agent
// thing's `making` does, and its `made` its maker's recent folder), so it has no `deleted` or `made`.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { modelOfferedCheck } from "./choice-checks.ts";
import { AgentKind, SessionWorkspace } from "./contract.ts";
import { nearestDefaults } from "./defaults-store.ts";
import { startLocation } from "./start-location.ts";

/** Serves the session workspace kind on `host`. */
export function serveSessionWorkspace(host: FacetHost<P4Principal>): void {
	workspaceServer(host, SessionWorkspace, {
		making: async ({ parent, name, input, by }, ctx) => {
			const defaults = await nearestDefaults(parent, ctx);
			const shared = input.shared ?? defaults.shared;
			const opensWith = input.opensWith === undefined ? defaults.opensWith : input.opensWith;
			const model = input.model === undefined ? defaults.model : input.model;
			const start = await startLocation({ parent, asked: input.location, preset: defaults.location, by }, ctx);
			return {
				// A model must be one a new session's agents there are offered, checked just before the commit.
				requires: model === null ? start.requires : [...start.requires, modelOfferedCheck(parent, model)],
				// Unshared: Private from its first commit (rows from above stop there, but Admin's).
				private: !shared,
				...(opensWith === null ? {} : { opensWith: { kind: "view", view: opensWith } }),
				things: [
					{
						kind: AgentKind,
						name: "Agent",
						input: { model, location: start.location, standIn: input.nameFromFirstMessage === true ? name : "" },
						fixed: true,
					},
				],
			};
		},
	});
}

// The session workspace kind on the server (`pi.sessions.session`, target §9).
// Its `making` fills what the form left out from the nearest session defaults (read as the server; an explicit `null`
// stays) and makes the session's agent thing, its fixed thing, in the same commit. What must still hold is checked at
// that commit: the maker's tick on the start machine, a model the new session's agents are offered there. A session
// starting in a scratch folder has it made here, before the commit (`start-location.ts`). A session writes no data of
// its own (its agent thing's `making` does, and its `made` its maker's recent folder), so it has no
// `deleted` or `made`.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { modelOfferedCheck } from "./choice-checks.ts";
import { AgentKind, SessionWorkspace } from "./contract.ts";
import { nearestDefaults } from "./defaults.ts";
import { startLocation } from "./start-location.ts";

/** Serves the session workspace kind on `host`. */
export function serveSessionWorkspace(host: FacetHost<PiRoamPrincipal>): void {
	workspaceServer(host, SessionWorkspace, {
		making: async ({ thing: session, parent, name, input, by }, ctx) => {
			const defaults = await nearestDefaults(parent, ctx);
			const shared = input.shared ?? defaults.shared;
			const opensWith = input.opensWith === undefined ? defaults.opensWith : input.opensWith;
			const model = input.model === undefined ? defaults.model : input.model;
			const start = await startLocation(
				{ parent, session, asked: input.location, preset: defaults.location, by },
				ctx,
			);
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

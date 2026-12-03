// The session workspace kind on the server (`sessions.session`, target §9): its `making` resolves what the form left
// out from the nearest session defaults (read as the server; an explicit `null` stays), where the session starts (R41,
// `start-location.ts`), what must still hold at its commit (the maker's tick on the start machine, a model the new
// session's agents are offered there), whether it is private, and names the session's agent thing as its fixed thing,
// made with it in one commit with what was resolved as its input. A session writes no data of its own (its agent
// thing's `making` does), so it has no `deleted`.

import type { Ctx, FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { Gives } from "../things/contract.server.ts";
import { AgentKind, type SessionDefaults, SessionDefaultsKind, SessionWorkspace } from "./contract.ts";
import { DefaultsStore } from "./defaults.ts";
import { startLocation } from "./start-location.ts";

/** What a session starts with when no defaults are found (none made, or none the server reads at or above). */
const NO_DEFAULTS: SessionDefaults = { model: null, location: null, shared: true, opensWith: null };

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
				...(shared ? {} : { showsPeople: false }),
				...(opensWith === null ? {} : { view: opensWith }),
				fixed: [
					{
						kind: AgentKind,
						name: "Agent",
						input: { model, location: start.location },
						// A private session's agent thing: nobody from above reads or writes to it by default.
						...(shared ? {} : { without: { everyone: ["read", "send"] } }),
					},
				],
			};
		},
	});
}

/**
 * The nearest session defaults at or above `workspace`, read as the server (which every thing there is given to): the
 * defaults thing linked nearest (at one depth, the first by id), its values from its store. Read from the server's
 * answers until the server's `ThingsList` of the kind (nearest last) comes with ERNDL-1410, which replaces this walk.
 */
async function nearestDefaults(workspace: string, ctx: Ctx<P4Principal>): Promise<SessionDefaults> {
	const answers = (await ctx.get(Gives, { workspace, caller: "server" })).answers.value;
	let nearest: { readonly thing: string; readonly depth: number } | undefined;
	for (const [thing, answer] of Object.entries(answers)) {
		if (answer.kind !== SessionDefaultsKind.name) continue;
		const nearer =
			nearest === undefined ||
			answer.depth < nearest.depth ||
			(answer.depth === nearest.depth && thing < nearest.thing);
		if (nearer) nearest = { thing, depth: answer.depth };
	}
	if (nearest === undefined) return NO_DEFAULTS;
	const store = await ctx.get(DefaultsStore, {});
	return (await store.defaults.of.page({ thing: nearest.thing }, 1, ctx)).items[0] ?? NO_DEFAULTS;
}

// Sessions on the session's worker (target §6, "Mentions"): a session's mention, read as the agents. Readable while
// they have a role there (`Locate` finds its path, a session's); else unavailable, its id and why, no name. The model
// reads the session's name, its path and how to list its things. Nothing is held: `Locate` is asked for this call
// alone.

import {
	agentTool,
	type Ctx,
	type FacetSelf,
	isChordError,
	Locate,
	NOT_ASKED,
	type PathRow,
	type PiRoamPrincipal,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type Availability, type Expanded, mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { SessionMention, SessionWorkspace } from "./contract.ts";

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

/** A session the agents have no role in: why, and what would make it readable (no name). */
const NO_ROLE: Expanded = {
	kind: "unavailable",
	reason: "this session's agents have no role in that session; a person can give them one",
};

/** Registers sessions on the worker. */
export function sessionMentionWorker(self: FacetSelf): void {
	mentionExpander(self, SessionMention, {
		ids: ({ session }) => [["session", session]],
		available: async ({ session }, _at, ctx) => ((await pathTo(session, ctx)) === undefined ? UNAVAILABLE : READABLE),
		expand: async ({ session }, _at, _budget, ctx) => {
			const path = await pathTo(session, ctx);
			if (path === undefined) return NO_ROLE;
			// The path's last row is the session itself (`Locate` of a workspace).
			const own = path.at(-1)!;
			const above = path.slice(0, -1).map((row) => row.name);
			const text = [
				`Session "${own.name}" (${session}), in ${above.join(" › ")}.`,
				`Its things: ${agentTool(Workspace.name, "things")}({ workspace: "${session}" }).`,
			].join("\n");
			return {
				kind: "expanded",
				attributes: [
					["name", own.name],
					["path", path.map((row) => row.name).join(" › ")],
				],
				content: [{ type: "text", text }],
			};
		},
	});
}

/**
 * Session `session`'s path from Pi as the agents see it; `undefined` where they have no role, it is gone, or the id
 * names no session (a subject is wire input).
 */
async function pathTo(session: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<readonly PathRow[] | undefined> {
	try {
		const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
		if (located.value.kind !== "ready") return undefined;
		const { path } = located.value;
		return path.at(-1)?.kind === SessionWorkspace.name ? path : undefined;
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

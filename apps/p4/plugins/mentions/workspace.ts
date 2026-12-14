// Workspaces on the session's worker (target §6, "Mentions"): a workspace's mention, read as the session's agents, never
// as the sender. Readable while the agents have a role there (its `Locate` as them answers its path: present at the
// place); else unavailable, saying a person can give them one. Its block carries the workspace's id, kind (in agent
// form), name and path from the root (stored names: the root reads "Root"); its content what a session working there
// gets: the session defaults in effect there (`inEffectAt`: the location as its machine's name and id and its folder,
// the model), how to work in its folder (`pi__sessions__session__edit` with that location) and where its things are
// listed. Nothing is held: each call opens what it reads for its own scope, released when it settles.

import {
	agentKind,
	agentTool,
	type Ctx,
	type FacetSelf,
	isChordError,
	Locate,
	NOT_ASKED,
	type P4Principal,
	type PathRow,
	type Reference,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { Machines } from "@earendil-works/p4/v1/environments";
import type { Location, ModelChoice } from "@earendil-works/p4/v1/harness";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { inEffectAt } from "@earendil-works/p4/v1/worker/harness";
import { WorkspaceMention } from "./contract.ts";
import { type Availability, type Expanded, mentionExpander } from "./contract.worker.ts";

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

/** A workspace the agents have no role in: why, and what would make it readable (no id, no name). */
const NO_ROLE: Expanded = {
	kind: "unavailable",
	reason: "this session's agents have no role in this workspace; a person can give them one",
};

/** Registers workspaces on the worker. */
export function workspaceExpander(self: FacetSelf): void {
	mentionExpander(self, WorkspaceMention, {
		available: async ({ workspace }, _at, ctx) =>
			(await pathTo(workspace, ctx)) === undefined ? UNAVAILABLE : READABLE,
		expand: async ({ workspace }, at, _budget, ctx) => {
			const path = await pathTo(workspace, ctx);
			if (path === undefined) return NO_ROLE;
			// The path's last row is the workspace itself (`Locate` of a workspace).
			const place = path.at(-1)!;
			const defaults = await defaultsAt(at.objects.here, workspace, ctx);
			if (defaults === undefined) return NO_ROLE;
			const text = [
				`Workspace "${place.name}" (${workspace}), a ${agentKind(place.kind)}.`,
				...(await defaultsText(workspace, defaults, ctx)),
				`Its things: ${agentTool(Workspace.name, "things")}({ workspace: "${workspace}" }).`,
			].join("\n");
			return {
				kind: "expanded",
				attributes: [
					["workspace", workspace],
					["kind", agentKind(place.kind)],
					["name", place.name],
					["path", path.map((row) => row.name).join(" › ")],
				],
				content: [{ type: "text", text }],
			};
		},
	});
}

/** Workspace `workspace`'s path from Pi as the agents see it; `undefined` where they have no role (or it is gone). */
async function pathTo(workspace: WorkspaceId, ctx: Ctx<P4Principal>): Promise<readonly PathRow[] | undefined> {
	try {
		const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace });
		return located.value.kind === "ready" ? located.value.path : undefined;
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/** The session defaults the agents read in effect at `workspace` (see `DefaultsAt`); `undefined`: no role there. */
async function defaultsAt(
	here: Reference<typeof Workspace>,
	workspace: WorkspaceId,
	ctx: Ctx<P4Principal>,
): Promise<DefaultsAt | undefined> {
	try {
		const nearest = await inEffectAt(here, workspace, SessionDefaultsKind, ctx);
		if (nearest === undefined) return NONE;
		const read = withTicks(nearest, "read");
		return read === undefined ? UNREAD : { kind: "read", defaults: read.defaults.value };
	} catch (error) {
		// A role taken back since its path was read: `inEffectAt`'s refusal of a place they have no role in.
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/** The session defaults in effect at a place: none there, one the agents may not read, or their values. */
type DefaultsAt =
	| { readonly kind: "none" }
	| { readonly kind: "unread" }
	| { readonly kind: "read"; readonly defaults: SessionDefaultsValue };

/** What the text reads of a session defaults thing's values. */
type SessionDefaultsValue = { readonly location: Location | null; readonly model: ModelChoice | null };

const NONE: DefaultsAt = { kind: "none" };
const UNREAD: DefaultsAt = { kind: "unread" };

/** What the defaults at `workspace` give a session working there, and how to work in their folder: lines of text. */
async function defaultsText(workspace: WorkspaceId, at: DefaultsAt, ctx: Ctx<P4Principal>): Promise<string[]> {
	switch (at.kind) {
		case "none":
			return ["No session defaults are in effect there: a session made there starts in This device's home folder."];
		case "unread":
			return ["Its session defaults are not yours to read."];
		case "read":
			break;
	}
	const { location, model } = at.defaults;
	const chosen =
		model === null ? "no model set" : `model ${model.model} (provider ${model.provider}), thinking ${model.thinking}`;
	if (location === null)
		return [`A session made there starts in This device's home folder, with ${chosen} (its session defaults).`];
	const name = await machineName(workspace, location.machine, ctx);
	const machine = name === undefined ? `machine ${location.machine}` : `"${name}" (machine ${location.machine})`;
	return [
		`A session made there starts in folder ${location.folder} on ${machine}, with ${chosen} (its session defaults).`,
		`To work in its folder: ${agentTool(SessionWorkspace.name, "edit")}({ location: { machine: "${location.machine}", ` +
			`folder: "${location.folder}" } }).`,
	];
}

/** The name of `machine` among the machines the agents are let in on at `workspace`; `undefined` when not among them. */
async function machineName(
	workspace: WorkspaceId,
	machine: string,
	ctx: Ctx<P4Principal>,
): Promise<string | undefined> {
	try {
		// A list: followed for one look, then let go.
		const watch = await (await ctx.get(Machines, { workspace })).machines.watch(ctx);
		await watch.stop();
		return watch.value.rows.find((row) => row.machine === machine)?.name;
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

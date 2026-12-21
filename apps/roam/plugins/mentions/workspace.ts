// Workspaces on the session's worker (target §6, "Mentions"): a workspace's mention, read as the agents.
// Never read as the sender. Readable while the agents have a role there; else unavailable, its id and why (a person
// can give them one), no name. Nothing is held: each call opens what it reads for its own scope, released when it settles.

import {
	agentKind,
	agentTool,
	type Ctx,
	type FacetSelf,
	isChordError,
	Locate,
	NOT_ASKED,
	type PathRow,
	type PiRoamPrincipal,
	type Reference,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Machines } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type LocationChoiceOrNull, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { inEffectAt } from "@earendil-works/pi-roam/v1/worker/harness";
import { WorkspaceMention } from "./contract.ts";
import { type Availability, type Expanded, mentionExpander } from "./contract.worker.ts";

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

/** A workspace the agents have no role in: why, and what would make it readable (no name). */
const NO_ROLE: Expanded = {
	kind: "unavailable",
	reason: "this session's agents have no role in this workspace; a person can give them one",
};

/** Registers workspaces on the worker. */
export function workspaceExpander(self: FacetSelf): void {
	mentionExpander(self, WorkspaceMention, {
		ids: ({ workspace }) => [["workspace", workspace]],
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
async function pathTo(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<readonly PathRow[] | undefined> {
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
	ctx: Ctx<PiRoamPrincipal>,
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
type SessionDefaultsValue = { readonly location: LocationChoiceOrNull; readonly model: ModelChoice | null };

const NONE: DefaultsAt = { kind: "none" };
const UNREAD: DefaultsAt = { kind: "unread" };

/** What the defaults at `workspace` give a session working there, and how to work in their folder: lines of text. */
async function defaultsText(workspace: WorkspaceId, at: DefaultsAt, ctx: Ctx<PiRoamPrincipal>): Promise<string[]> {
	switch (at.kind) {
		case "none":
			return [
				"No session defaults are in effect there: a session made there starts in a new scratch folder on This device.",
			];
		case "unread":
			return ["Its session defaults are not yours to read."];
		case "read":
			break;
	}
	const { location: choice, model } = at.defaults;
	const chosen =
		model === null ? "no model set" : `model ${model.model} (provider ${model.provider}), thinking ${model.thinking}`;
	if (choice === null)
		return [
			`A session made there starts in a new scratch folder on This device, with ${chosen} (its session defaults).`,
		];
	const named = async (id: string) => {
		const name = await machineName(workspace, id, ctx);
		return name === undefined ? `machine ${id}` : `"${name}" (machine ${id})`;
	};
	if (choice.kind === "scratch")
		return [
			`A session made there starts in a new scratch folder on ${await named(choice.machine)}, with ${chosen} (its ` +
				"session defaults).",
		];
	const { location } = choice;
	const machine = await named(location.machine);
	return [
		`A session made there starts in folder ${location.folder} on ${machine}, with ${chosen} (its session defaults).`,
		`To work in its folder: ${agentTool(SessionWorkspace.name, "configure")}({ location: { machine: "${location.machine}", ` +
			`folder: "${location.folder}" } }).`,
	];
}

/**
 * The name of `machine` among the machines the agents are let in on at `workspace`; `undefined` when not among them.
 */
async function machineName(
	workspace: WorkspaceId,
	machine: string,
	ctx: Ctx<PiRoamPrincipal>,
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

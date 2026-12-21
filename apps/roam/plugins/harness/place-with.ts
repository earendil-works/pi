// A place's `Workspace` for one call of the agents' things tools (target §6), held as the agents in the call's scope
// with the tick the tool needs there: Share (Admin) for roles, invites and groups, Hide for what comes down to a place.
// A place they aren't present at is one refusal, existing or not (`noPlace`); a place where their role gives no such
// tick is refused naming the tick and the fix. The write's commit checks the tick again.

import {
	agentTool,
	type Ctx,
	described,
	forbidden,
	opt,
	type PiRoamPrincipal,
	type Reference,
	type WithTicks,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { noPlace } from "./agent-make.ts";
import { unlessNotGiven } from "./get-thing.ts";

/** The `Workspace` ticks the things tools act through here, each with how its refusal names it. */
const TICKS = {
	share: "Share (Admin)",
	hide: "Hide (Admin, for agents)",
} as const;

/** A `Workspace` tick the things tools act through (see `TICKS`). */
export type PlaceTick = keyof typeof TICKS;

/** The place a things tool acts at, as its parameters take it: the session when left out. */
export const PlaceArg = opt(
	described(
		WorkspaceId,
		`The place: a \`${agentTool(Workspace.name, "workspaces")}\` row's \`workspace\`; this session when left out.`,
	),
);

/**
 * Place `at`'s `Workspace` with tick `tick`, held as the agents for this call; else the refusal of a place they have no
 * role in, or of their role there, saying what they may not do (`doing`: "give roles").
 */
export async function placeWith<const T extends PlaceTick>(
	at: WorkspaceId,
	tick: T,
	doing: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<WithTicks<typeof Workspace, [T]>> {
	const granted = withTicks(await presentPlace(at, ctx), tick);
	if (granted === undefined) throw mayNotAt(at, tick, doing);
	return granted;
}

/** Place `at`'s `Workspace`, held as the agents for this call where they are present; else the refusal of no place. */
export async function presentPlace(at: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<Reference<typeof Workspace>> {
	const place = await unlessNotGiven(ctx.get(Workspace, { workspace: at }));
	// Present there (`makes` is a present holder's), else no place for them, whether it exists or not.
	if (place?.makes === undefined) throw noPlace(at);
	return place;
}

/** The refusal of `doing` at `at`, where the agents' role gives no `tick`. */
export function mayNotAt(at: WorkspaceId, tick: PlaceTick, doing: string): Error {
	return forbidden(
		`you may not ${doing} at ${at}: your role there gives no ${TICKS[tick]} (ask a person for that role there; ` +
			`${agentTool(Workspace.name, "ask-elevation")} asks for Admin for your session or a place above it)`,
	);
}

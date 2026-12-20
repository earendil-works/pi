// A place's `Workspace` for one call of the agents' things tools (target §6), held as the agents in the call's scope
// with the tick the tool needs there: Share (Admin) for roles, invites and groups, Hide for what comes down to a place.
// A place they aren't present at is one refusal, existing or not (`noPlace`); a place where their role gives no such
// tick is refused naming the tick and the fix. The write's commit checks the tick again.

import {
	agentTool,
	type Ctx,
	forbidden,
	type P4Principal,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { noPlace } from "./agent-make.ts";
import { unlessNotGiven } from "./get-thing.ts";

/** The `Workspace` ticks the things tools act through here, each with how its refusal names it. */
const TICKS = {
	share: "Share (Admin)",
	hide: "Hide (Admin, for agents)",
} as const;

/** A `Workspace` tick the things tools act through (see `TICKS`). */
export type PlaceTick = keyof typeof TICKS;

/** Where a place's id comes from, as the tools' descriptions say it. */
export const PLACE_FROM = `a \`workspaces\` row's \`workspace\`; this session when left out`;

/**
 * Place `at`'s `Workspace` with tick `tick`, held as the agents for this call; else the refusal of a place they have no
 * role in, or of their role there, saying what they may not do (`doing`: "give roles").
 */
export async function placeWith<const T extends PlaceTick>(
	at: WorkspaceId,
	tick: T,
	doing: string,
	ctx: Ctx<P4Principal>,
): Promise<WithTicks<typeof Workspace, [T]>> {
	const place = await unlessNotGiven(ctx.get(Workspace, { workspace: at }));
	// Present there (`makes` is a present holder's), else no place for them, whether it exists or not.
	if (place?.makes === undefined) throw noPlace(at);
	const granted = withTicks(place, tick);
	if (granted === undefined) throw mayNotAt(at, tick, doing);
	return granted;
}

/** The refusal of `doing` at `at`, where the agents' role gives no `tick`. */
export function mayNotAt(at: WorkspaceId, tick: PlaceTick, doing: string): Error {
	return forbidden(
		`you may not ${doing} at ${at}: your role there gives no ${TICKS[tick]} (ask a person for that role there; ` +
			`${agentTool(Workspace.name, "ask_role")} asks for it at a place above this session)`,
	);
}

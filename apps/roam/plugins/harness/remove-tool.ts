// The agents' `remove` tool (target §6, "What the agent can reach"): deletes a thing at a place, or a workspace, live or
// archived.
// It acts as the agents through the place's `Workspace`: their role decides (the Move tick, as a person's Delete).
// Never the agents' own session or a place on its path. A place or thing they can't reach is one refusal, naming no
// place beyond the id they gave. The name is read before the remove, for its card. Removing is deleting: nothing comes
// back (the `archive` tool keeps a workspace to restore). An archived workspace is deleted as it is, never restored on
// the way: found by its id alone where a restore would find it (`archivedParentWithMove`), refused elsewhere as a place
// they can't reach.

import {
	agentTool,
	type Ctx,
	invalid,
	lit,
	obj,
	opt,
	type PiRoamPrincipal,
	ThingId,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { noPlace } from "./agent-make.ts";
import { notLivingAt, unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { archivedParentWithMove, located, mayNot, offOwnPath, parentWithMove, reachesKind } from "./parent-move.ts";
import { REMOVE_TOOL, type RemovedDetails } from "./remove-card.ts";

/** `remove`: deletes a thing living at a place, or a workspace, live or archived (see the file's head). */
export function removeTool(session: WorkspaceId) {
	return defineTool({
		name: REMOVE_TOOL,
		description:
			"Deletes, for good (nothing comes back): a thing living at a place " +
			'(`thing`, a row with `from: "here"` of ' +
			`${agentTool(Workspace.name, "things")}; \`workspace\` is where it lives, this session by default), or a ` +
			`workspace with everything in it (\`workspace\` alone, a row of ${agentTool(Workspace.name, "workspaces")}, or of ` +
			`${agentTool(Workspace.name, "archived")}: an archived one is deleted without restoring it). ` +
			"Your role decides: removing needs Move where the thing lives (a tool set or a setting: Admin), or in the " +
			"workspace's parent. Never this " +
			"session or a place above it. Answers `{ removed: true }`.",
		parameters: obj({ thing: opt(ThingId), workspace: opt(WorkspaceId) }),
		structuredOutputSchema: obj({ removed: lit(true) }),
		execute: async ({ thing, workspace }, api, context) => {
			const details = await chord(
				async (ctx) =>
					thing === undefined
						? workspace === undefined
							? noTarget()
							: removeWorkspace(workspace, session, ctx)
						: removeThing(thing, workspace ?? session, ctx),
				context,
			);
			await api.details(details, context);
			return { ...answered({ removed: true as const }), details };
		},
	});
}

/** The refusal of a call naming nothing to remove. */
function noTarget(): never {
	throw invalid("args", "give `thing` (with `workspace` where it lives, this session by default) or `workspace`");
}

/** Deletes `thing`, living at `at`, as the agents; its name. */
async function removeThing(thing: ThingId, at: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<RemovedDetails> {
	const place = await unlessNotGiven(ctx.get(Workspace, { workspace: at }));
	// Present there (`makes` is a present holder's), else no place for them, whether it exists or not.
	if (place?.makes === undefined) throw noPlace(at);
	const answer = await located(at, thing, ctx);
	if (answer?.kind !== "ready" || answer.placement !== "here" || !answer.row.letIn) throw notLivingAt(thing, at);
	const move = withTicks(place, "move");
	if (move === undefined) throw mayNot("remove", thing);
	await reachesKind(at, answer.row, "remove", ctx);
	await move.removeThing({ thing }, ctx);
	return { name: answer.row.name, removed: "thing" };
}

/** Deletes workspace `workspace`, archived or live, through its parent, as the agents, never on their path; its name. */
async function removeWorkspace(
	workspace: WorkspaceId,
	session: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<RemovedDetails> {
	await offOwnPath(workspace, session, "remove", ctx);
	// Archived first: what neither finds is then refused as a place they have no role in.
	const { move, name } =
		(await archivedParentWithMove(workspace, "remove", ctx)) ?? (await parentWithMove(workspace, "remove", ctx));
	await move.removeWorkspace({ workspace }, ctx);
	return { name, removed: "workspace" };
}

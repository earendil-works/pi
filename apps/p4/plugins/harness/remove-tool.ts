// The agents' `remove` tool (target §6, "What the agent can reach"): deletes a thing at a place, or a workspace.
// It acts as the agents through the place's `Workspace`: their role decides (the Move tick, as a person's Delete).
// Never the agents' own session or a place on its path. A place or thing they can't reach is one refusal, naming no
// place beyond the id they gave. The name is read before the remove, for its card. Removing is deleting: nothing comes
// back (the `archive` tool keeps a workspace to restore).

import {
	agentTool,
	type Ctx,
	forbidden,
	invalid,
	lit,
	thingsMessages as messages,
	obj,
	opt,
	type P4Principal,
	ThingId,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { noPlace } from "./agent-make.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { located, mayNot, parentMove } from "./parent-move.ts";
import { REMOVE_TOOL, type RemovedDetails } from "./remove-card.ts";

/** `remove`: deletes a thing living at a place, or a workspace (see the file's head). */
export function removeTool(session: WorkspaceId) {
	return defineTool({
		name: REMOVE_TOOL,
		description:
			"Deletes, for good (nothing comes back): a thing living at a place " +
			'(`thing`, a row with `from: "here"` of ' +
			`${agentTool(Workspace.name, "things")}; \`workspace\` is where it lives, this session by default), or a ` +
			`workspace with everything in it (\`workspace\` alone, a row of ${agentTool(Workspace.name, "workspaces")}). ` +
			"Your role decides: removing needs Move where the thing lives, or in the workspace's parent. Never this " +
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
async function removeThing(thing: ThingId, at: WorkspaceId, ctx: Ctx<P4Principal>): Promise<RemovedDetails> {
	const place = await unlessNotGiven(ctx.get(Workspace, { workspace: at }));
	// Present there (`makes` is a present holder's), else no place for them, whether it exists or not.
	if (place?.makes === undefined) throw noPlace(at);
	const answer = await located(at, thing, ctx);
	if (answer?.kind !== "ready" || answer.placement !== "here" || !answer.row.letIn) throw unreachable(thing, at);
	const move = withTicks(place, "move");
	if (move === undefined) throw mayNot("remove", thing);
	await move.removeThing({ thing }, ctx);
	return { name: answer.row.name, removed: "thing" };
}

/** Deletes workspace `workspace` through its parent, as the agents (`parentMove`); its name. */
async function removeWorkspace(
	workspace: WorkspaceId,
	session: WorkspaceId,
	ctx: Ctx<P4Principal>,
): Promise<RemovedDetails> {
	const { move, name } = await parentMove(workspace, session, "remove", ctx);
	await move.removeWorkspace({ workspace }, ctx);
	return { name, removed: "workspace" };
}

/** The refusal of a thing not living at `at` or not reachable there: one for every case. */
function unreachable(thing: ThingId, at: WorkspaceId): Error {
	return forbidden(
		`${thing} is no thing living in ${at} that you can reach (${agentTool(Workspace.name, "things")} lists ` +
			'what lives there: a row with `from: "here"`)',
		{ message: messages.message("notReachable") },
	);
}

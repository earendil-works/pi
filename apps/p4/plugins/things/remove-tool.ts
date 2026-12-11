// The agents' `remove` tool (target §6, "What the agent can reach"), behind code mode beside `rename`: deletes a thing
// living at a place (`thing`; the place `workspace`, the session by default) through that place's
// `Workspace.removeThing`, or a workspace (`workspace` alone) through its parent's `Workspace.removeWorkspace`, as the
// agents: their role decides (the Move tick, as a person's Delete), so a thing a person made goes where their role
// allows it. Never the agents' own session or a place on its path. A place or thing they can't reach is one refusal,
// naming no place beyond the id they gave. The name is read before the remove and written as the call's details, for
// its card. Removing is deleting: nothing comes back (archiving stays a person's choice).

import {
	agentTool,
	type Ctx,
	forbidden,
	invalid,
	lit,
	obj,
	opt,
	type P4Principal,
	ThingId,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { noPlace } from "./agent-make.ts";
import { answered, defineTool } from "./contract.worker.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { Locate, type LocateAnswer, NOT_ASKED } from "./locate.ts";
import { messages } from "./messages.ts";
import { REMOVE_TOOL, type RemovedDetails } from "./remove-card.ts";
import { Workspace } from "./workspace.ts";

/** `remove`: deletes a thing living at a place, or a workspace (see the file's head). */
export function removeTool(session: WorkspaceId) {
	return defineTool({
		name: REMOVE_TOOL,
		description:
			"Deletes, for good (nothing comes back; archiving stays a person's choice): a thing living at a place " +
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
	if (move === undefined) throw mayNotRemove(thing);
	await move.removeThing({ thing }, ctx);
	return { name: answer.row.name, removed: "thing" };
}

/**
 * Deletes workspace `workspace` through its parent, as the agents; its name. Never `session` or a place on its path; a
 * place they aren't present at is no place for them.
 */
async function removeWorkspace(
	workspace: WorkspaceId,
	session: WorkspaceId,
	ctx: Ctx<P4Principal>,
): Promise<RemovedDetails> {
	const own = await located(session, undefined, ctx);
	if (own?.kind === "ready" && own.path.some((row) => row.workspace === workspace)) throw ownPath();
	const answer = await located(workspace, undefined, ctx);
	if (answer?.kind !== "ready" || answer.placement !== "workspace" || !answer.row.present) throw noPlace(workspace);
	const parent = answer.path.at(-2);
	// Pi has no parent: it is on every session's path, refused above.
	const holder =
		parent === undefined ? undefined : await unlessNotGiven(ctx.get(Workspace, { workspace: parent.workspace }));
	const move = holder === undefined ? undefined : withTicks(holder, "move");
	if (move === undefined) throw mayNotRemove(workspace);
	await move.removeWorkspace({ workspace }, ctx);
	return { name: answer.row.name, removed: "workspace" };
}

/** Where `thing` (none: the workspace itself) sits as the agents see it from `at`; `undefined` when not given. */
async function located(
	at: WorkspaceId,
	thing: ThingId | undefined,
	ctx: Ctx<P4Principal>,
): Promise<LocateAnswer | undefined> {
	const params = { ...NOT_ASKED, workspace: at, ...(thing === undefined ? {} : { thing }) };
	return (await unlessNotGiven(ctx.get(Locate, params)))?.located.value;
}

/** The refusal of a thing not living at `at` or not reachable there: one for every case. */
function unreachable(thing: ThingId, at: WorkspaceId): Error {
	return forbidden(
		`${thing} is no thing living in ${at} that you can reach (${agentTool(Workspace.name, "things")} lists ` +
			'what lives there: a row with `from: "here"`)',
		{ message: messages.message("notReachable") },
	);
}

/** The refusal of a remove where the agents' role gives no Move. */
function mayNotRemove(target: string): Error {
	return forbidden(`you may not remove ${target}: your role where it lives gives no Move (ask a person)`);
}

/** The refusal of a remove of the agents' own session or a place on its path. */
function ownPath(): Error {
	return forbidden("you can't remove your own session or a place above it");
}

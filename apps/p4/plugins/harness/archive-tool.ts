// The agents' `archive` and `restore` tools (target §6, "What the agent can reach"): archive a workspace with
// everything in it, or bring an archived one back. Each acts as the agents through the parent's `Workspace`
// (`archiveWorkspace`): their role decides (the Move tick there, as a person's Archive and Restore). Archiving never
// takes the agents' own session or a place on its path (their own work would end in the call); the refusal of their own
// session names the sessions plugin's `archive`, which archives it once their run ends. An archived workspace is no
// place anyone can read, so a restore finds its parent by its id alone (`ArchivedPlace`): only where an archive list
// would show it to the agents, one refusal for every other case. Each name is read before the write, for its card.

import {
	ArchivedPlace,
	agentTool,
	type Ctx,
	forbidden,
	lit,
	thingsMessages as messages,
	obj,
	type P4Principal,
	Workspace,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { ARCHIVE_TOOL, type ArchivedDetails, RESTORE_TOOL } from "./archive-card.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { moveAt, offOwnPath, parentWithMove } from "./parent-move.ts";

/** The tool archiving the agents' own session once their run ends, as the descriptions name it (the sessions plugin's). */
const SESSION_ARCHIVE = "pi__sessions__session__archive";

/** `archive`: archives a workspace with everything in it (see the file's head). */
export function archiveTool(session: WorkspaceId) {
	return defineTool({
		name: ARCHIVE_TOOL,
		description:
			`Archives a workspace and all in it (\`workspace\` from ${agentTool(Workspace.name, "workspaces")}) until ` +
			"restored. Needs Move in its parent; never this session or above it (this session: " +
			`${SESSION_ARCHIVE}, once your run ends). Answers \`{ archived: true }\`.`,
		parameters: obj({ workspace: WorkspaceId }),
		structuredOutputSchema: obj({ archived: lit(true) }),
		execute: async ({ workspace }, api, context) => {
			const details = await chord(async (ctx) => archive(workspace, session, ctx), context);
			await api.details(details, context);
			return { ...answered({ archived: true as const }), details };
		},
	});
}

/** `restore`: brings an archived workspace back (see the file's head). */
export function restoreTool() {
	return defineTool({
		name: RESTORE_TOOL,
		description:
			"Restores an archived workspace by its id (from the `archive` call that archived it, or from a person). Needs " +
			"Move in its parent. Answers `{ restored: true }`.",
		parameters: obj({ workspace: WorkspaceId }),
		structuredOutputSchema: obj({ restored: lit(true) }),
		execute: async ({ workspace }, api, context) => {
			const details = await chord(async (ctx) => restore(workspace, ctx), context);
			await api.details(details, context);
			return { ...answered({ restored: true as const }), details };
		},
	});
}

/** Archives workspace `workspace` through its parent, as the agents, never their own session's path; its name. */
async function archive(workspace: WorkspaceId, session: WorkspaceId, ctx: Ctx<P4Principal>): Promise<ArchivedDetails> {
	if (workspace === session)
		throw forbidden(`you can't archive your own session here: ${SESSION_ARCHIVE} archives it once your run ends`);
	await offOwnPath(workspace, session, "archive", ctx);
	const { move, name } = await parentWithMove(workspace, "archive", ctx);
	await move.archiveWorkspace({ workspace, archived: true }, ctx);
	return { name };
}

/** Restores archived workspace `workspace` through the parent `ArchivedPlace` names, as the agents; its name. */
async function restore(workspace: WorkspaceId, ctx: Ctx<P4Principal>): Promise<ArchivedDetails> {
	const place = await unlessNotGiven(ctx.get(ArchivedPlace, { workspace }));
	if (place === undefined) throw notArchived(workspace);
	const name = place.name.value;
	const move = await moveAt(place.parent.value, workspace, "restore", ctx);
	await move.archiveWorkspace({ workspace, archived: false }, ctx);
	return { name };
}

/** The refusal of a restore the agents can't find: one for every case (gone, live, never theirs). */
function notArchived(workspace: WorkspaceId): Error {
	return forbidden(`${workspace} is no archived workspace you can restore`, {
		message: messages.message("notReachable"),
	});
}

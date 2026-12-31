// The agents' `archive` and `restore` tools (target §6, "What the agent can reach"): archive a workspace with
// everything in it, or bring an archived one back. Each acts as the agents through the parent's `Workspace`
// (`archiveWorkspace`): their role decides (the Move tick there, as a person's Archive and Restore). Archiving never
// takes the agents' own session or a place on its path (their own work would end in the call); the refusal of their own
// session names the sessions plugin's `archive`, which archives it once their run ends. An archived workspace is no
// place anyone can read, so a restore finds its parent by its id alone (`archivedParentWithMove`): only where an archive
// list would show it to the agents, one refusal for every other case. Each name is read before the write, for its card.
// `archived` lists what a restore brings back and the `remove` tool deletes for good: the archived places below a place
// whose parent is live, as its archive list shows them to the agents, the newest first, a page at a time.

import {
	ArchivedList,
	agentKind,
	agentTool,
	arr,
	type Ctx,
	described,
	EpochMs,
	forbidden,
	int,
	lit,
	thingsMessages as messages,
	obj,
	opt,
	type PiRoamPrincipal,
	type Static,
	str,
	uuidv7,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { noPlace } from "./agent-make.ts";
import { ARCHIVE_TOOL, type ArchivedDetails, RESTORE_TOOL } from "./archive-card.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { pageOf } from "./list-reads.ts";
import { archivedParentWithMove, offOwnPath, parentWithMove } from "./parent-move.ts";
import { presentPlace } from "./place-with.ts";
import { REMOVE_TOOL } from "./remove-card.ts";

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
			"Restores an archived workspace by its id (an `archived` row's, the `archive` call's, or a person's). Needs " +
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

/** How many archived places an `archived` page holds. */
const ARCHIVED_PAGE = 50;

/** What `archived` answers. */
const Archived = obj({
	rows: arr(
		obj({
			workspace: described(WorkspaceId, "The archived place's id: what `restore` and `remove` take."),
			kind: described(str(), "Its workspace kind, as code-mode names write it."),
			name: described(str(), "Its name."),
			parent: described(WorkspaceId, "The live place right above it, where `restore` puts it back."),
			archivedAt: described(EpochMs, "When it was archived (epoch ms)."),
		}),
	),
	next: opt(described(int(), "Where the next page starts: pass it as `after`.")),
});

/** `archived`: the archived places below a place that a restore brings back or a remove deletes, a page at a time. */
export function archivedTool() {
	return defineTool({
		name: agentTool(Workspace.name, "archived"),
		description:
			`Archived places anywhere below a place (\`workspace\`: a \`${agentTool(Workspace.name, "workspaces")}\` row's) ` +
			`that \`restore\` brings back and \`${REMOVE_TOOL}\` deletes for good (those inside an archived one go with ` +
			`it either way), the newest first, ${ARCHIVED_PAGE} at a time: pass \`next\` as \`after\` ` +
			"for more. Answers `{ rows, next? }`.",
		parameters: obj({
			workspace: described(WorkspaceId, "The place to look below: one holding places (a session holds none)."),
			after: opt(described(int({ min: 0 }), "A page's `next`: the places from there on.")),
		}),
		structuredOutputSchema: Archived,
		replay: "safe",
		execute: async ({ workspace: at, after = 0 }, _api, context) =>
			answered(
				await chord(async (ctx): Promise<Static<typeof Archived>> => {
					// Present there, as every things tool asks (the list admits a place on the way to theirs too).
					await presentPlace(at, ctx);
					// A screen of its own: the list's window is one per screen, and this call's is the call's alone.
					const list = await unlessNotGiven(ctx.get(ArchivedList, { workspace: at, screen: uuidv7() }));
					if (list === undefined) throw noPlace(at);
					const page = await pageOf(list, after, ARCHIVED_PAGE, ctx);
					const rows = page.rows.map((row) => ({ ...row, kind: agentKind(row.kind) }));
					return page.next === undefined ? { rows } : { rows, next: page.next };
				}, context),
			),
	});
}

/** Archives workspace `workspace` through its parent, as the agents, never their own session's path; its name. */
async function archive(
	workspace: WorkspaceId,
	session: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ArchivedDetails> {
	if (workspace === session)
		throw forbidden(`you can't archive your own session here: ${SESSION_ARCHIVE} archives it once your run ends`);
	await offOwnPath(workspace, session, "archive", ctx);
	const { move, name } = await parentWithMove(workspace, "archive", ctx);
	await move.archiveWorkspace({ workspace, archived: true }, ctx);
	return { name };
}

/** Restores archived workspace `workspace` through its parent, as the agents; its name. */
async function restore(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<ArchivedDetails> {
	const parent = await archivedParentWithMove(workspace, "restore", ctx);
	if (parent === undefined) throw notArchived(workspace);
	await parent.move.archiveWorkspace({ workspace, archived: false }, ctx);
	return { name: parent.name };
}

/** The refusal of a restore the agents can't find: one for every case (gone, live, never theirs). */
function notArchived(workspace: WorkspaceId): Error {
	return forbidden(`${workspace} is no archived workspace you can restore`, {
		message: messages.message("notReachable"),
	});
}

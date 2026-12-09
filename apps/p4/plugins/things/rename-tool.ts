// The agents' `rename` tool (target §6, "What the agent can reach"), behind code mode beside `things`, `workspaces`
// and `remove`: renames the session itself, a place, or a thing living at a place, as the agents, through the place's
// `Workspace` (`setName`, `renameThing`), so their role there decides (the Rename tick) and the name rule is the
// method's. A place they aren't present at and a thing they can't reach living there are one refusal each, naming
// no place beyond the id they gave. A session named from its first message keeps an agent's name: that naming renames
// only while the name is still its stand-in (the sessions plugin's `first-message-name.ts`).

import {
	agentTool,
	type Ctx,
	forbidden,
	obj,
	opt,
	type P4Principal,
	str,
	ThingId,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { noPlace } from "./agent-make.ts";
import { answered, defineTool } from "./contract.worker.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { Locate, NOT_ASKED } from "./locate.ts";
import { messages } from "./messages.ts";
import { RENAME_TOOL } from "./rename-card.ts";
import { NAME_MAX, Workspace } from "./workspace.ts";

/** A name as `Workspace.setName` and `renameThing` take it. */
const Name = str({ min: 1, max: NAME_MAX });

/** `rename`: renames the session (`session`), a place, or a thing living at a place (see the file's head). */
export function renameTool(session: WorkspaceId) {
	return defineTool({
		name: RENAME_TOOL,
		description:
			"Renames the session you are in (no `workspace`, no `thing`), a place (`workspace`), or a thing living at a " +
			"place (`thing`; `workspace` defaults to this session), as you: your role there decides. Answers `{ name }`, " +
			"the name stored. Renaming this session updates your prompt's `where` line (on some models the next request " +
			"then reads the whole conversation again): name the session once, when its topic is clear.",
		parameters: obj({ name: Name, workspace: opt(WorkspaceId), thing: opt(ThingId) }),
		structuredOutputSchema: obj({ name: str() }),
		replay: "safe",
		execute: async ({ name, workspace, thing }, _api, context) => {
			await chord(async (ctx) => renamed(name, workspace ?? session, thing, ctx), context);
			return answered({ name });
		},
	});
}

/** Renames `thing` living at `at`, else `at` itself, to `name`, as the agents. */
async function renamed(name: string, at: WorkspaceId, thing: ThingId | undefined, ctx: Ctx<P4Principal>) {
	const place = await unlessNotGiven(ctx.get(Workspace, { workspace: at }));
	// Present there (`makes` is a present holder's), else no place for them, whether it exists or not.
	if (place?.makes === undefined) throw noPlace(at);
	const rename = withTicks(place, "rename");
	if (rename === undefined) throw mayNotRename(at);
	if (thing === undefined) {
		await rename.setName({ name }, ctx);
		return;
	}
	await livingThere(at, thing, ctx);
	await rename.renameThing({ thing, name }, ctx);
}

/** Refuses `thing` unless it lives at `at` and the agents are let in on it (`Locate` from there). */
async function livingThere(at: WorkspaceId, thing: ThingId, ctx: Ctx<P4Principal>): Promise<void> {
	const answer = (await unlessNotGiven(ctx.get(Locate, { ...NOT_ASKED, workspace: at, thing })))?.located.value;
	if (answer?.kind === "ready" && answer.placement === "here" && answer.row.letIn) return;
	throw forbidden(
		`${thing} is no thing living in ${at} that you can reach (${agentTool(Workspace.name, "things")} lists ` +
			'what lives there: a row with `from: "here"`)',
		{ message: messages.message("notReachable") },
	);
}

/** The refusal of a rename where the agents' role doesn't give Rename. */
function mayNotRename(at: WorkspaceId): Error {
	return forbidden(`you may not rename at ${at}: your role there gives no Rename (ask a person for a role there)`);
}

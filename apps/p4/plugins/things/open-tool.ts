// The agents' `open` tool (ERNDL-1314; target §6, "Looking around"), behind code mode beside `things` and
// `workspaces`: it shows a thing to the person whose message started the turn. On the worker it only checks and
// answers: the agents must be let in on the thing (as `things` lists it: in the session or coming down to it, else at
// its own place, where their role there holds), and the turn must have been started by a person, whom it names. The
// opening itself is the page's: the call's `details` (`OpenDetails`) say what and for whom, the transcript's card shows
// it, and the asker's devices watching the session open it beside the transcript when the result arrives. Nothing is
// stored but the call.

import {
	agentTool,
	type Context,
	type Ctx,
	forbidden,
	inputAuthor,
	lit,
	obj,
	type P4Principal,
	type PersonId,
	str,
	ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { chord, LiveDoc, type ToolExecutionApi } from "@earendil-works/p4/v1/worker";
import { answered, defineTool } from "./contract.worker.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { Locate, NOT_ASKED } from "./locate.ts";
import { messages } from "./messages.ts";
import { OPEN_TOOL, type OpenDetails } from "./open-shown.ts";
import { ThingPlace } from "./thing-place.ts";
import { Workspace } from "./workspace.ts";

/** What `open` answers: shown, to whom (the asker's name as their message carried it). */
const Opened = obj({ opened: lit(true), for: str() });

/** `open`: shows thing `thing` to the person who started the turn (see the file's head). */
export function openTool(session: WorkspaceId) {
	return defineTool({
		name: OPEN_TOOL,
		description:
			"Shows a thing to the person whose message started this turn: it opens beside the conversation on their " +
			"screen (without taking their focus), and the transcript shows a card with Open for everyone. `thing` is a " +
			`row's \`thing\` from ${agentTool(Workspace.name, "things")}. Answers \`{ opened: true, for }\`, \`for\` ` +
			"the person's name; refused when you can't reach the thing, or when no person started this turn.",
		parameters: obj({ thing: ThingId }),
		structuredOutputSchema: Opened,
		replay: "safe",
		execute: async ({ thing }, api, context) => {
			const to = await askerOf(api, context);
			const workspace = await chord(async (ctx) => placeOf(thing, session, ctx), context);
			const details: OpenDetails = { thing, workspace, to };
			// Before the result: the call's live slot carries them too (a script's nested call keeps no result details).
			await api.details(details, context);
			return { ...answered({ opened: true as const, for: to.name }), details };
		},
	});
}

/**
 * The person whose message started the run this call is in: the author of the run's first entry (`pi.live`'s
 * `run.first`, the first input its boundary placed). Refused when that is no person's input (another session's agent,
 * a subagent's report, Durable's own continuation) or the run has none recorded.
 */
async function askerOf(
	api: ToolExecutionApi,
	context: Context,
): Promise<{ readonly person: PersonId; readonly name: string }> {
	const first = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
	// The commit writes nothing and never reaches storage: a tool reads an entry only through one.
	const entry = first === undefined ? undefined : await api.commit((tx) => tx.entry(first), context);
	const author = inputAuthor(entry);
	if (author?.kind !== "person")
		throw forbidden("nobody to show it to: this turn was not started by a person's message");
	return { person: author.person, name: author.name };
}

/**
 * Where `thing` lives, for the agents let in on it: in the session or coming down to it (`Locate` from the session,
 * the rows `things` lists), else at its own place (`ThingPlace`, then `Locate` there). One refusal for every other
 * case, naming no place.
 */
async function placeOf(thing: ThingId, session: WorkspaceId, ctx: Ctx<P4Principal>): Promise<WorkspaceId> {
	const here = await letInFrom(session, thing, ctx);
	if (here !== undefined) return here;
	const place = await unlessNotGiven(ctx.get(ThingPlace, { thing }));
	const at = place === undefined ? undefined : await letInFrom(place.workspace.value, thing, ctx);
	if (at !== undefined) return at;
	throw forbidden(
		`${thing} is no thing you can reach: it is gone, or you have no role where it is ` +
			`(${agentTool(Workspace.name, "things")} lists what you can reach here and above).`,
		{ message: messages.message("notReachable") },
	);
}

/** Where `thing` lives as `Locate` sees it from `workspace`, when the agents are let in on it there; else `undefined`. */
async function letInFrom(
	workspace: WorkspaceId,
	thing: ThingId,
	ctx: Ctx<P4Principal>,
): Promise<WorkspaceId | undefined> {
	const answer = (await unlessNotGiven(ctx.get(Locate, { ...NOT_ASKED, workspace, thing })))?.located.value;
	if (answer === undefined) return undefined;
	if (answer.kind !== "ready" || answer.placement === "people" || answer.placement === "workspace") return undefined;
	if (!answer.row.letIn) return undefined;
	return answer.row.from ?? workspace;
}

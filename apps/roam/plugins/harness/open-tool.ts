// The agents' `open` tool (target §6, "Looking around"): shows a thing on every page viewing the session. On the worker
// it checks (the agents are let in on the thing), then emits the thing to every page showing the session (`Shows`,
// `ShownThings`: an event, whichever conversation a page shows), and answers; each page's session area opens it.
// Nothing is stored but the call, whose card a page opening the session later shows.

import {
	agentTool,
	type Ctx,
	forbidden,
	Locate,
	lit,
	thingsMessages as messages,
	NOT_ASKED,
	obj,
	type PiRoamPrincipal,
	ThingId,
	ThingPlace,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { OPEN_TOOL, type OpenDetails } from "./open-shown.ts";
import { Shows } from "./shown-things.ts";

/** What `open` answers: shown. */
const Opened = obj({ opened: lit(true) });

/** `open`: shows thing `thing` on every page viewing the session (see the file's head). */
export function openTool(session: WorkspaceId) {
	return defineTool({
		name: OPEN_TOOL,
		description:
			"Shows a thing to every page viewing this session: it opens beside the conversation there (without taking the " +
			"focus), and the transcript shows a card with Open for anyone who comes later. `thing` is a row's `thing` " +
			`from ${agentTool(Workspace.name, "things")}. Answers \`{ opened: true }\`; refused when you can't reach the ` +
			"thing.",
		parameters: obj({ thing: ThingId }),
		structuredOutputSchema: Opened,
		// Safe on purpose: a replayed call shows the thing again, without the focus: harmless.
		replay: "safe",
		execute: async ({ thing }, api, context) => {
			await chord(async (ctx) => checkReachable(thing, session, ctx), context);
			const details: OpenDetails = { thing };
			// Before the result: the call's live slot carries them too (a script's nested call keeps no result details).
			await api.details(details, context);
			// The worker's own object: emitted to the pages bound now, nothing kept.
			await chord(async (ctx) => (await ctx.get(Shows, {})).show({ thing }, ctx), context);
			return { ...answered({ opened: true as const }), details };
		},
	});
}

/**
 * Refuses `thing` unless the agents are let in on it where it lives (`ThingPlace`, then `Locate` there), else in the
 * session, coming down to it (`Locate` from the session, the rows `things` lists); hidden there, it doesn't count. One
 * refusal for every other case, naming no place. The page's card and the session's area place a thing by the same rule.
 */
async function checkReachable(thing: ThingId, session: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const place = await unlessNotGiven(ctx.get(ThingPlace, { thing }));
	if (place !== undefined && (await letInFrom(place.workspace.value, thing, ctx))) return;
	if (await letInFrom(session, thing, ctx)) return;
	throw forbidden(
		`${thing} is no thing you can reach: it is gone, or you have no role where it is ` +
			`(${agentTool(Workspace.name, "things")} lists what you can reach here and above).`,
		{ message: messages.message("notReachable") },
	);
}

/**
 * Whether the agents are let in on `thing` as `Locate` sees it from `workspace`: living there or coming down to it. A
 * thing hidden there is not: its row says what a Hide holder would get were it shown, not what they hold there.
 */
async function letInFrom(workspace: WorkspaceId, thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const answer = (await unlessNotGiven(ctx.get(Locate, { ...NOT_ASKED, workspace, thing })))?.located.value;
	if (answer?.kind !== "ready") return false;
	if (answer.placement !== "here" && answer.placement !== "above") return false;
	return answer.row.letIn;
}

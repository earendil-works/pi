// The agents' hide tools (target §6, §8): a thing coming down to a place from above hidden there and below, or shown
// again (`hide`), and whether things from above show at a place at all (`show_things`). Each acts as the agents through
// the place's `Workspace` (the session when no `workspace` is given) with Hide there, Admin for agents (a session's own
// agents don't hide what comes down to it), checked again in the write's commit, as Disable here and Inherit things
// on the page.

import { agentTool, bool, described, obj, opt, ThingId, Workspace, WorkspaceId } from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { answered, defineTool } from "./harness-part.ts";
import { HIDE_TOOL, SHOW_THINGS_TOOL } from "./hide-cards.ts";
import { PLACE_FROM, placeWith } from "./place-with.ts";

/** The place a hide tool acts at (`PLACE_FROM`). */
const PlaceArg = opt(described(WorkspaceId, `The place: ${PLACE_FROM}.`));

/** A change's answer: nothing more. */
const DONE = {};

/** The hide tools of `pi__things__workspace` for session `session`'s agents. */
export function hideTools(session: WorkspaceId) {
	return [hideTool(session), showThingsTool(session)];
}

/** `hide`: a thing from above hidden at a place, or shown again. */
function hideTool(session: WorkspaceId) {
	return defineTool({
		name: HIDE_TOOL,
		description:
			"Hides a thing coming down to a place from above (`shown: false`), there and below, or shows it again (needs " +
			"Hide there: Admin, for agents). Hiding one of a kind where only the nearest applies hides every one of its " +
			"kind from above there. A thing living there is no thing to hide: remove or move it. Answers `{}`.",
		parameters: obj({
			thing: described(
				ThingId,
				`A \`${agentTool(Workspace.name, "things")}\` row of the place with \`from: "above"\` (hidden ones too).`,
			),
			shown: described(bool(), "`false` hides it, `true` shows it again."),
			workspace: PlaceArg,
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ thing, shown, workspace }, _api, context) => {
			await chord(async (ctx) => {
				const hide = await placeWith(workspace ?? session, "hide", "hide things", ctx);
				await hide.hideThing({ thing, shown }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

/** `show_things`: whether things from above show at a place by default. */
function showThingsTool(session: WorkspaceId) {
	return defineTool({
		name: SHOW_THINGS_TOOL,
		description:
			"Whether things coming down from above show at a place by default (needs Hide there: Admin, for agents): " +
			"`false` makes it a quiet place with only what lives there and what `hide` shows one by one. Answers `{}`.",
		parameters: obj({ shown: described(bool(), "`true` shows them, `false` hides them all."), workspace: PlaceArg }),
		structuredOutputSchema: obj({}),
		execute: async ({ shown, workspace }, _api, context) => {
			await chord(async (ctx) => {
				const hide = await placeWith(workspace ?? session, "hide", "hide things", ctx);
				await hide.setShowsThings({ shown }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}
